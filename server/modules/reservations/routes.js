import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import pool from '../../db.js';
import { requireAdmin } from '../../middleware/admin.js';
import { syncPlaceReservationState } from '../availability/service.js';
import { findCoupon, isValidCardExpiry } from '../payments/service.js';
import { normalizeColombianPhone } from '../../shared/validation.js';
import { groupReservationSeries } from './series.js';
import { addDaysToDate, getDailyAppointmentIntervals, getEndDateTime, getNightEndDateTime } from './schedule.js';

const router = Router();
const RESERVATION_MODES = new Set([
  'hour', 'halfDay', 'fullDay', 'day', 'night', 'week', 'fortnight', 'month', 'appointment',
]);
const TIMED_RESERVATION_MODES = new Set(['hour', 'halfDay', 'fullDay', 'night', 'appointment']);
const FIXED_RESERVATION_SCHEDULES = {
  halfDay: { minStartTime: '07:00', maxStartTime: '18:00', minuteStep: 30, durationHours: 4 },
  fullDay: { minStartTime: '07:00', maxStartTime: '09:00', minuteStep: 30, durationHours: 8 },
  night: { startTime: '18:00', durationHours: 14 },
};

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isValidTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function bogotaDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

router.get('/api/reservations', async (req, res) => {
  try {
    const userId = req.header('x-user-id');
    if (!userId) {
      return res.status(400).json({ error: 'Se requiere el header x-user-id' });
    }
    const uid = parseInt(userId, 10);
    if (isNaN(uid)) {
      return res.status(400).json({ error: 'x-user-id inválido' });
    }
    const result = await pool.query(
      `SELECT r.id, r.user_id, r.hotel, r.tipo_alojamiento, r.ubicacion, r.check_in, r.check_out,
              TO_CHAR(r.check_in_time, 'HH24:MI') AS check_in_time,
              TO_CHAR(r.check_out_time, 'HH24:MI') AS check_out_time, r.huespedes,
              r.reservation_quantity,
              r.reservation_mode, r.reservation_series_id,
              r.estado, r.cancellation_reason, r.coupon_code, r.total_amount, r.place_id, r.created_at,
              review.id AS review_id, review.rating AS review_rating, review.comment AS review_comment
       FROM reservations r
       LEFT JOIN place_reviews review ON review.reservation_id = r.id
       WHERE r.user_id = $1
       ORDER BY r.check_in DESC`,
      [uid]
    );
    res.json({ reservations: groupReservationSeries(result.rows) });
  } catch (error) {
    console.error('Error obteniendo reservas:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

router.post('/api/reservations', async (req, res) => {
  let client;
  let inTransaction = false;
  try {
    const userId = req.header('x-user-id');
    if (!userId) {
      return res.status(400).json({ error: 'Se requiere el header x-user-id' });
    }
    const uid = parseInt(userId, 10);
    if (isNaN(uid)) {
      return res.status(400).json({ error: 'x-user-id inválido' });
    }

    const {
      placeId, checkIn, checkOut, checkInTime, checkOutTime, phone,
      huespedes, quantity: requestedQuantity, payment, reservationMode,
    } = req.body || {};
    const couponCode = typeof req.body?.couponCode === 'string'
      ? req.body.couponCode.trim().toUpperCase()
      : null;
    if (!placeId || !checkIn || !checkOut) {
      return res.status(400).json({ error: 'placeId, checkIn y checkOut son requeridos' });
    }
    if (!isValidDate(checkIn) || !isValidDate(checkOut) || checkOut < checkIn) {
      return res.status(400).json({ error: 'Las fechas de la reserva no son válidas.' });
    }
    if (reservationMode !== undefined && !RESERVATION_MODES.has(reservationMode)) {
      return res.status(400).json({ error: 'La modalidad de reserva no es válida.' });
    }
    const isTimeBased = checkInTime !== undefined || checkOutTime !== undefined;
    if (reservationMode !== undefined && TIMED_RESERVATION_MODES.has(reservationMode) !== isTimeBased) {
      return res.status(400).json({ error: 'La modalidad seleccionada requiere un horario específico.' });
    }
    if (isTimeBased && (!isValidTime(checkInTime) || !isValidTime(checkOutTime))) {
      return res.status(400).json({ error: 'Debes seleccionar horas válidas para el inicio y la salida.' });
    }
    const allowsSameDayBooking = reservationMode === 'hour'
      || reservationMode === 'appointment'
      || (reservationMode === undefined && isTimeBased);
    if (!isTimeBased && (checkIn <= bogotaDate() || checkOut <= checkIn)) {
      return res.status(400).json({ error: 'Las reservas por días deben iniciar desde mañana y tener una fecha de salida posterior.' });
    }
    if (isTimeBased && !allowsSameDayBooking && checkIn <= bogotaDate()) {
      return res.status(400).json({ error: 'Esta modalidad debe reservarse desde mañana.' });
    }
    const phoneDigits = typeof phone === 'string' ? phone.replace(/\D/g, '') : '';
    if (phoneDigits.length !== 10 || !phoneDigits.startsWith('3') || !normalizeColombianPhone(phone)) {
      return res.status(400).json({ error: 'Ingresa un celular colombiano válido de 10 dígitos que empiece por 3.' });
    }
    if (payment?.method === 'card' && !isValidCardExpiry(payment.exp)) {
      return res.status(400).json({ error: 'La tarjeta está vencida o la fecha no es válida.' });
    }

    let coupon = null;
    if (couponCode) {
      coupon = await findCoupon(couponCode);
      if (!coupon) {
        return res.status(400).json({ error: 'El cupón no es válido.' });
      }
    }

    if (couponCode) {
      const previousUse = await pool.query('SELECT 1 FROM reservations WHERE user_id = $1 AND coupon_code = $2 LIMIT 1', [uid, couponCode]);
      if (previousUse.rows.length > 0) return res.status(409).json({ error: 'Ya utilizaste este cupón en otra compra.' });
    }

    const pid = parseInt(placeId, 10);
    if (isNaN(pid)) return res.status(400).json({ error: 'placeId inválido' });

    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;

    const placeResult = await client.query(
      `SELECT id, name, tipo, barrio, ciudad, capacidad, precio_hora, owner_active AS active, owner_id FROM places WHERE id = $1 FOR UPDATE`,
      [pid]
    );
    if (placeResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(404).json({ error: 'Espacio no encontrado' });
    }
    if (placeResult.rows[0].active === false) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(409).json({ error: 'El espacio no está disponible para las fechas seleccionadas.' });
    }
    const place = placeResult.rows[0];
    if (Number(place.owner_id) === uid) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(403).json({ error: 'No puedes reservar tu propio espacio.' });
    }
    const hasExplicitQuantity = requestedQuantity !== undefined;
    const quantity = Number(requestedQuantity ?? huespedes ?? 1);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 120) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: 'La cantidad de unidades de la reserva no es válida.' });
    }
    const guestCount = Number(hasExplicitQuantity ? huespedes ?? 1 : 1);
    const capacity = Number(place.capacidad);
    const maxGuests = Number.isSafeInteger(capacity) && capacity > 0 ? Math.min(capacity, 120) : 120;
    if (!Number.isSafeInteger(guestCount) || guestCount < 1 || guestCount > maxGuests) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: `La cantidad de huéspedes debe estar entre 1 y ${maxGuests}.` });
    }
    const isNightReservation = reservationMode === 'night';
    const isAppointmentReservation = reservationMode === 'appointment';
    if ((isNightReservation || isAppointmentReservation) && quantity > 30) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: 'La cantidad de noches o citas no puede superar 30.' });
    }
    if (isAppointmentReservation) {
      if (Number(checkInTime.slice(3)) % 30 !== 0) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return res.status(400).json({ error: 'Las citas deben iniciar cada 30 minutos y durar una hora.' });
      }
    }
    const fixedSchedule = FIXED_RESERVATION_SCHEDULES[reservationMode];
    const invalidFixedStart = fixedSchedule?.startTime
      ? checkInTime !== fixedSchedule.startTime
      : fixedSchedule && (
        checkInTime < fixedSchedule.minStartTime
        || checkInTime > fixedSchedule.maxStartTime
        || Number(checkInTime.slice(3)) % fixedSchedule.minuteStep !== 0
      );
    if (fixedSchedule && (invalidFixedStart || (!isNightReservation && quantity !== fixedSchedule.durationHours))) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: 'El horario no coincide con la jornada seleccionada.' });
    }
    if (isTimeBased) {
      const expectedEnd = isAppointmentReservation
        ? getEndDateTime(addDaysToDate(checkIn, quantity - 1), checkInTime, 1)
        : isNightReservation
          ? getNightEndDateTime(checkIn, quantity)
          : getEndDateTime(checkIn, checkInTime, quantity);
      if (expectedEnd.date !== checkOut || expectedEnd.time !== checkOutTime) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return res.status(400).json({ error: 'La hora de salida debe corresponder a la duración seleccionada.' });
      }
      const start = new Date(`${checkIn}T${checkInTime}:00-05:00`);
      if (start <= new Date()) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return res.status(400).json({ error: 'La hora de inicio debe ser futura en la zona horaria de Colombia.' });
      }
    }
    const subtotal = Number(place.precio_hora ?? 45000) * quantity;
    const discount = coupon ? Math.round(subtotal * (Number(coupon.discount) / 100)) : 0;
    const simulatedTotal = subtotal - discount + Math.round((subtotal - discount) * 0.08);

    const appointmentIntervals = isAppointmentReservation
      ? getDailyAppointmentIntervals(checkIn, checkInTime, quantity)
      : [{
        checkIn,
        checkOut,
        checkInTime: isTimeBased ? checkInTime : null,
        checkOutTime: isTimeBased ? checkOutTime : null,
      }];

    for (const interval of appointmentIntervals) {
      const existingReservation = await client.query(
        `SELECT id FROM reservations
         WHERE place_id = $1 AND active = TRUE AND estado IN ('pendiente', 'confirmada')
           AND (
             check_out > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::date
             OR (
               check_out = (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::date
               AND COALESCE(check_out_time, TIME '23:59:59') > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Bogota')::time
             )
           )
           AND check_out >= $2::date AND check_in <= $3::date
           AND (
             $4::time IS NULL
             OR check_in_time IS NULL
             OR check_out_time IS NULL
             OR (
               (check_in + check_in_time) < ($3::date + $5::time)
               AND ($2::date + $4::time) < (check_out + check_out_time)
             )
           )
         LIMIT 1`,
        [pid, interval.checkIn, interval.checkOut, interval.checkInTime, interval.checkOutTime]
      );
      if (existingReservation.rows.length > 0) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return res.status(409).json({ error: 'El espacio no está disponible para las fechas seleccionadas.' });
      }

      const blocked = await client.query(
        `SELECT id FROM place_blocks
         WHERE place_id = $1
           AND (
             ($4::time IS NULL AND starts_at <= $3::date AND ends_at >= $2::date)
             OR (
               $4::time IS NOT NULL
               AND (starts_at + COALESCE(starts_at_time, TIME '00:00')) < ($3::date + $5::time)
               AND ($2::date + $4::time) < CASE
                 WHEN ends_at_time IS NULL THEN ends_at + INTERVAL '1 day'
                 ELSE ends_at + ends_at_time
               END
             )
           )
         LIMIT 1`,
        [pid, interval.checkIn, interval.checkOut, interval.checkInTime, interval.checkOutTime]
      );
      if (blocked.rows.length > 0) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return res.status(409).json({ error: 'El espacio no está disponible para las fechas seleccionadas.' });
      }
    }

    const ubicacionParts = [];
    if (place.barrio) ubicacionParts.push(place.barrio);
    if (place.ciudad) ubicacionParts.push(place.ciudad);
    const ubicacion = ubicacionParts.join(', ');

    const reservationSeriesId = isAppointmentReservation && quantity > 1 ? randomUUID() : null;
    const totalPerAppointment = Math.floor(simulatedTotal / appointmentIntervals.length);
    const extraAmountCount = simulatedTotal % appointmentIntervals.length;
    const reservations = [];
    for (const [index, interval] of appointmentIntervals.entries()) {
      const insert = await client.query(
        `INSERT INTO reservations (
           user_id, hotel, tipo_alojamiento, ubicacion, check_in, check_out,
           check_in_time, check_out_time, huespedes, reservation_quantity, estado, place_id,
           coupon_code, total_amount, reservation_mode, reservation_series_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pendiente', $11, $12, $13, $14, $15)
         RETURNING id, user_id, hotel, tipo_alojamiento, ubicacion, check_in, check_out,
                   TO_CHAR(check_in_time, 'HH24:MI') AS check_in_time,
                   TO_CHAR(check_out_time, 'HH24:MI') AS check_out_time,
                   huespedes, reservation_quantity, estado, place_id, coupon_code, total_amount,
                   reservation_mode, reservation_series_id, created_at`,
        [
          uid, place.name, place.tipo, ubicacion, interval.checkIn, interval.checkOut,
          interval.checkInTime, interval.checkOutTime, guestCount,
          isAppointmentReservation ? 1 : quantity, pid, index === 0 ? couponCode : null,
          totalPerAppointment + (index < extraAmountCount ? 1 : 0),
          reservationMode ?? null, reservationSeriesId,
        ]
      );
      reservations.push(insert.rows[0]);
    }

    await client.query(
      `INSERT INTO user_notifications (user_id, reservation_id, title, detail, tone)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        uid,
        reservations[0].id,
        reservationSeriesId ? 'Serie de citas enviada' : 'Solicitud de reserva enviada',
        reservationSeriesId
          ? `Tu serie de ${quantity} citas diarias para ${place.name}, a las ${checkInTime}, del ${checkIn} al ${checkOut}, quedó pendiente de confirmación.`
          : `Tu reserva para ${place.name} del ${checkIn}${isTimeBased ? ` a las ${checkInTime}` : ''} al ${checkOut}${isTimeBased ? ` a las ${checkOutTime}` : ''} quedó pendiente de confirmación.`,
        'info',
      ]
    );

    if (couponCode) await client.query('UPDATE coupons SET used_count = used_count + 1, updated_at = CURRENT_TIMESTAMP WHERE code = $1', [couponCode]);
    await client.query('COMMIT');
    inTransaction = false;

    res.status(201).json({ reservation: reservations[0], reservations });
  } catch (error) {
    if (client && inTransaction) await client.query('ROLLBACK');
    if (error.code === '23505' && error.constraint === 'idx_reservations_user_coupon') {
      return res.status(409).json({ error: 'Ya utilizaste este cupón en otra compra.' });
    }
    console.error('Error creando reserva:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  } finally {
    if (client) client.release();
  }
});

router.get('/api/admin/reservations/pending-count', requireAdmin, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT COUNT(*)::int AS pending_count
       FROM reservations
       WHERE estado = 'pendiente'`
    );
    res.json({ pendingCount: result.rows[0].pending_count });
  } catch (error) {
    console.error('Error contando solicitudes pendientes (admin):', error);
    res.status(500).json({ error: 'No se pudieron consultar las solicitudes pendientes.' });
  }
});

router.get('/api/admin/reservations', requireAdmin, async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT r.id,
              r.user_id,
              u.username,
              u.email,
              r.hotel,
              r.tipo_alojamiento,
              r.ubicacion,
              r.check_in,
              r.check_out,
              TO_CHAR(r.check_in_time, 'HH24:MI') AS check_in_time,
              TO_CHAR(r.check_out_time, 'HH24:MI') AS check_out_time,
              r.huespedes, r.reservation_quantity,
              r.estado,
              r.cancellation_reason,
              r.active,
              COALESCE(
                r.total_amount::numeric,
                estimate.subtotal
                  - ROUND(estimate.subtotal * estimate.discount / 100)
                  + ROUND((estimate.subtotal - ROUND(estimate.subtotal * estimate.discount / 100)) * 0.08)
              ) AS total_amount,
              r.total_amount IS NULL AS total_amount_estimated,
              r.created_at
       FROM reservations r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN places p ON p.id = r.place_id
       LEFT JOIN coupons c ON c.code = r.coupon_code
       CROSS JOIN LATERAL (
         SELECT
           COALESCE(
             p.precio_hora,
             (SELECT legacy_place.precio_hora FROM places legacy_place WHERE legacy_place.name = r.hotel ORDER BY legacy_place.id DESC LIMIT 1),
             45000
           )::numeric * COALESCE(r.reservation_quantity, 1) AS subtotal,
           COALESCE(c.discount, 0)::numeric AS discount
       ) estimate
       ORDER BY r.check_in DESC, r.id DESC`
    );
    res.json({ reservations: result.rows });
  } catch (error) {
    console.error('Error obteniendo reservas (admin):', error);
    res.status(500).json({ error: 'Error en el servidor' });
  }
});

router.put('/api/admin/reservations/:id', requireAdmin, async (req, res) => {
  let client;
  let inTransaction = false;
  try {
    const { id } = req.params;
    const { checkIn, checkOut, huespedes, estado, active } = req.body || {};
    const cancellationReason = typeof req.body?.cancellationReason === 'string'
      ? req.body.cancellationReason.trim()
      : '';
    const rid = parseInt(id, 10);
    if (isNaN(rid)) {
      return res.status(400).json({ error: 'ID de reserva inválido' });
    }

    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;

    const previousResult = await client.query(
      `SELECT id, user_id, hotel, estado, check_in, check_out, check_in_time, check_out_time,
              huespedes, reservation_quantity, reservation_series_id, place_id
       FROM reservations
       WHERE id = $1
          OR reservation_series_id = (SELECT reservation_series_id FROM reservations WHERE id = $1)
       ORDER BY check_in, id
       FOR UPDATE`,
      [rid]
    );
    if (previousResult.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }
    const previous = previousResult.rows.find((reservation) => Number(reservation.id) === rid);
    const reservationIds = previousResult.rows.map((reservation) => reservation.id);
    const normalizeDate = (value) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
    const scheduleChanged =
      (checkIn && normalizeDate(checkIn) !== normalizeDate(previous.check_in))
      || (checkOut && normalizeDate(checkOut) !== normalizeDate(previous.check_out));
    if (reservationIds.length > 1 && scheduleChanged) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: 'No se pueden editar las fechas o cantidad de una serie de citas desde administración.' });
    }
    if (estado === 'cancelada' && previousResult.rows.some((reservation) => reservation.estado !== 'cancelada') && !cancellationReason) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: 'Selecciona un motivo para cancelar la reserva.' });
    }
    if (cancellationReason.length > 500) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(400).json({ error: 'El motivo de cancelación no puede superar 500 caracteres.' });
    }

    const result = await client.query(
      `UPDATE reservations SET
         check_in = COALESCE($1, check_in),
         check_out = COALESCE($2, check_out),
         huespedes = COALESCE($3, huespedes),
         estado = COALESCE($4, estado),
         active = COALESCE($5, active),
         cancellation_reason = CASE
           WHEN $4 = 'cancelada' THEN COALESCE($7, cancellation_reason)
           WHEN $4 IS NOT NULL THEN NULL
           ELSE cancellation_reason
         END
       WHERE id = ANY($6::int[])
      RETURNING id, user_id, hotel, tipo_alojamiento, ubicacion, check_in, check_out,
                TO_CHAR(check_in_time, 'HH24:MI') AS check_in_time,
                TO_CHAR(check_out_time, 'HH24:MI') AS check_out_time,
                huespedes, reservation_quantity, estado, cancellation_reason, active, place_id, total_amount, created_at`,
      [
        checkIn || null,
        checkOut || null,
        typeof huespedes === 'number' ? huespedes : null,
        estado || null,
        active === undefined ? null : !!active,
        reservationIds,
        cancellationReason || null,
      ]
    );

    const updated = result.rows.find((reservation) => Number(reservation.id) === rid);
    const statusChanged = previousResult.rows.some((reservation) => reservation.estado !== updated.estado);
    const detailsChanged =
      normalizeDate(previous.check_in) !== normalizeDate(updated.check_in) ||
      normalizeDate(previous.check_out) !== normalizeDate(updated.check_out) ||
      Number(previous.huespedes) !== Number(updated.huespedes);

    if (statusChanged || detailsChanged) {
      const stateLabels = {
        pendiente: 'pendiente de confirmación',
        confirmada: 'confirmada',
        cancelada: 'cancelada',
        completada: 'completada',
      };
      await client.query(
        `INSERT INTO user_notifications (user_id, reservation_id, title, detail, tone)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          previous.user_id,
          rid,
          statusChanged
            ? updated.estado === 'confirmada'
              ? 'Reserva confirmada'
              : updated.estado === 'cancelada'
                ? 'Reserva cancelada por administración'
                : 'Estado de reserva actualizado'
            : 'Reserva actualizada',
          statusChanged
            ? updated.estado === 'cancelada'
              ? `Tu ${previous.reservation_series_id ? `serie de ${reservationIds.length} citas para ${previous.hotel}` : `reserva para ${previous.hotel}`} fue cancelada por administración. Motivo: ${cancellationReason}`
              : `Tu ${previous.reservation_series_id ? `serie de ${reservationIds.length} citas para ${previous.hotel}` : `reserva para ${previous.hotel}`} ahora está ${stateLabels[updated.estado] || updated.estado}.`
            : `Administración actualizó los detalles de tu ${previous.reservation_series_id ? `serie de citas para ${previous.hotel}` : `reserva para ${previous.hotel}`}.`,
          statusChanged && updated.estado === 'confirmada'
            ? 'success'
            : statusChanged && updated.estado === 'cancelada' ? 'warning' : 'info',
        ]
      );
    }

    await client.query('COMMIT');
    inTransaction = false;

    if (['completada', 'cancelada'].includes(result.rows[0].estado)) {
      await pool.query(
        'UPDATE places SET active = owner_active, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
        [previous.place_id]
      );
    } else {
      await syncPlaceReservationState(previous.place_id);
    }
    res.json({ reservation: updated, reservations: result.rows });
  } catch (error) {
    if (client && inTransaction) await client.query('ROLLBACK');
    console.error('Error actualizando reserva (admin):', error);
    res.status(500).json({ error: 'Error en el servidor' });
  } finally {
    if (client) client.release();
  }
});

router.delete('/api/admin/reservations/:id', requireAdmin, async (req, res) => {
  let client;
  let inTransaction = false;
  try {
    const { id } = req.params;
    const rid = parseInt(id, 10);
    if (isNaN(rid)) {
      return res.status(400).json({ error: 'ID de reserva inválido' });
    }

    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;
    const reservation = await client.query(
      `SELECT id, user_id, hotel, place_id, reservation_series_id
       FROM reservations
       WHERE id = $1
          OR reservation_series_id = (SELECT reservation_series_id FROM reservations WHERE id = $1)
       ORDER BY check_in, id
       FOR UPDATE`,
      [rid]
    );
    if (reservation.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }

    const reservationData = reservation.rows.find((row) => Number(row.id) === rid);
    const reservationIds = reservation.rows.map((row) => row.id);
    const reservationLabel = reservationData.reservation_series_id
      ? `serie de ${reservationIds.length} citas para ${reservationData.hotel}`
      : `reserva para ${reservationData.hotel}`;
    await client.query(
      `INSERT INTO user_notifications (user_id, title, detail, tone)
       VALUES ($1, 'Reserva eliminada', $2, 'warning')`,
      [reservationData.user_id, `La ${reservationLabel} fue eliminada por administración.`]
    );
    await client.query('DELETE FROM reservations WHERE id = ANY($1::int[])', [reservationIds]);
    await client.query('COMMIT');
    inTransaction = false;

    await syncPlaceReservationState(reservationData.place_id);
    res.status(204).send();
  } catch (error) {
    if (client && inTransaction) await client.query('ROLLBACK');
    console.error('Error eliminando reserva (admin):', error);
    res.status(500).json({ error: 'Error en el servidor' });
  } finally {
    if (client) client.release();
  }
});

router.delete('/api/reservations/:id', async (req, res) => {
  let client;
  let inTransaction = false;
  try {
    const userId = req.header('x-user-id');
    if (!userId) {
      return res.status(400).json({ error: 'Se requiere el header x-user-id' });
    }
    const uid = parseInt(userId, 10);
    if (isNaN(uid)) {
      return res.status(400).json({ error: 'x-user-id inválido' });
    }

    const { id } = req.params;
    const rid = parseInt(id, 10);
    if (isNaN(rid)) {
      return res.status(400).json({ error: 'ID de reserva inválido' });
    }

    // Verificar que la reservación pertenece al usuario
    client = await pool.connect();
    await client.query('BEGIN');
    inTransaction = true;

    const reserva = await client.query(
      `SELECT id, user_id, place_id, hotel, estado, reservation_series_id
       FROM reservations
       WHERE id = $1
          OR reservation_series_id = (SELECT reservation_series_id FROM reservations WHERE id = $1)
       ORDER BY check_in, id
       FOR UPDATE`,
      [rid]
    );
    if (reserva.rows.length === 0) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(404).json({ error: 'Reserva no encontrada' });
    }

    const reservationData = reserva.rows.find((row) => Number(row.id) === rid);
    if (reservationData.user_id !== uid) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.status(403).json({ error: 'No tienes permiso para cancelar esta reserva' });
    }

    const reservationIds = reserva.rows.map((row) => row.id);

    // Actualizar estado a cancelada
    const updated = await client.query(
      "UPDATE reservations SET estado = $1, cancellation_reason = 'Cancelada por el usuario.', updated_at = CURRENT_TIMESTAMP WHERE id = ANY($2::int[]) RETURNING id, user_id, hotel, tipo_alojamiento, ubicacion, check_in, check_out, TO_CHAR(check_in_time, 'HH24:MI') AS check_in_time, TO_CHAR(check_out_time, 'HH24:MI') AS check_out_time, huespedes, estado, cancellation_reason, reservation_mode, reservation_series_id, created_at",
      ['cancelada', reservationIds]
    );

    if (reservationData.estado !== 'cancelada') {
      await client.query(
        `INSERT INTO user_notifications (user_id, reservation_id, title, detail, tone)
         VALUES ($1, $2, 'Reserva cancelada', $3, 'warning')`,
        [uid, rid, reservationData.reservation_series_id
          ? `Cancelaste tu serie de ${reservationIds.length} citas para ${reservationData.hotel}.`
          : `Cancelaste tu reserva para ${reservationData.hotel}.`]
      );
    }

    await client.query('COMMIT');
    inTransaction = false;

    // Reactivar el lugar si existe
    await syncPlaceReservationState(reservationData.place_id);

    res.json({ reservation: updated.rows[0], reservations: updated.rows, message: '✅ Reserva cancelada exitosamente' });
  } catch (error) {
    if (client && inTransaction) await client.query('ROLLBACK');
    console.error('Error cancelando reserva:', error);
    res.status(500).json({ error: 'Error en el servidor' });
  } finally {
    if (client) client.release();
  }
});

export default router;
