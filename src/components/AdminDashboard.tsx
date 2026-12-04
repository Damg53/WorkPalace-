import { useEffect } from 'react'
import AdminUsersSection from './AdminUsersSection'
import AdminReservationsSection from './AdminReservationsSection'
import AdminPlacesSection from './AdminPlacesSection'
import AdminOverviewSection from './AdminOverviewSection'
import AdminOperationsSection from './AdminOperationsSection'
import PageHeader from './PageHeader'
import { useAdminData } from './useAdminData'
import './AdminDashboard.css'
import { useLocation } from 'react-router-dom'

interface AdminDashboardProps {
  user: { id?: number; username: string; role?: string }
  onLogout: () => void
  isDark: boolean
  setIsDark: (value: boolean) => void
}

export default function AdminDashboard({ user }: AdminDashboardProps) {
  const location = useLocation()
  const activeSection = location.hash.slice(1) || 'dashboard'
  const data = useAdminData(user.id)
  const { users, reservations, places, error, actionFeedback, setActionFeedback } = data

  useEffect(() => {
    if (!actionFeedback) return
    const timer = window.setTimeout(() => setActionFeedback(null), 3000)
    return () => window.clearTimeout(timer)
  }, [actionFeedback, setActionFeedback])

  const sectionHeader = {
    dashboard: {
      title: 'Bienvenido al Panel de Administración',
      message: 'Gestiona usuarios, reservas y espacios de WorkPalace desde aquí.',
    },
    users: {
      title: 'Usuarios registrados',
      message: 'Administra permisos, estados y accesos de la comunidad WorkPalace.',
    },
    reservations: {
      title: 'Reservas de clientes',
      message: 'Controla fechas, estados y detalles de cada reserva en un solo lugar.',
    },
    places: {
      title: 'Lugares publicados',
      message: 'Gestiona los espacios que hacen posible cada gran idea.',
    },
    operations: {
      title: 'Operaciones',
      message: 'Controla promociones, disponibilidad y actividad administrativa.',
    },
  }[activeSection as 'dashboard' | 'users' | 'reservations' | 'places' | 'operations'] || {
    title: 'Panel de Administración',
    message: 'Gestiona WorkPalace desde un solo lugar.',
  }
  const sectionBadge = {
    dashboard: 'Panel de control',
    users: 'Usuarios',
    reservations: 'Reservas',
    places: 'Espacios',
    operations: 'Operaciones',
  }[activeSection as 'dashboard' | 'users' | 'reservations' | 'places' | 'operations'] || 'Administración'

  return (
    <div className="admin-container" data-admin-section={activeSection}>
      <PageHeader
        eyebrow="WorkPalace · Administración"
        title={sectionHeader.title}
        description={sectionHeader.message}
        badge={sectionBadge}
      />
      <div className="admin-content">
        {activeSection === 'dashboard' && <AdminOverviewSection users={users} reservations={reservations} places={places} coupons={data.coupons} onRefresh={data.refreshData} />}
        {error && <div className="error-banner">⚠️ {error}</div>}
        {activeSection === 'users' && <AdminUsersSection users={users} userId={user.id} updateRole={data.updateRole} toggleUserActive={data.toggleUserActive} deleteUsers={data.deleteUsers} requestPasswordReset={data.requestPasswordReset} />}
        {activeSection === 'reservations' && <AdminReservationsSection reservations={reservations} updateReservation={data.updateReservation} deleteReservations={data.deleteReservations} />}
        {activeSection === 'places' && <AdminPlacesSection places={places} updatePlace={data.updatePlace} togglePlaceActive={data.togglePlaceActive} deletePlace={data.deletePlace} deletePlaces={data.deletePlaces} createPlace={data.createPlace} />}
        {activeSection === 'operations' && <AdminOperationsSection coupons={data.coupons} blocks={data.blocks} auditLogs={data.auditLogs} places={places} clearAuditLogs={data.clearAuditLogs} createCoupon={data.createCoupon} toggleCoupon={data.toggleCoupon} deleteCoupon={data.deleteCoupon} createBlock={data.createBlock} deleteBlock={data.deleteBlock} onFeedback={(message, isError = false) => setActionFeedback({ message, isError, id: Date.now() })} />}
        <div className="admin-footer"><p>&copy; 2026 WorkPalace. Acceso restringido a administradores.</p></div>
      </div>
      {data.confirmation && (
        <div
          className="admin-cancel-dialog-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !data.confirmingAction) data.setConfirmation(null)
          }}
        >
          <section
            className="admin-cancel-dialog admin-cancel-dialog--confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
            aria-describedby="admin-confirm-message"
          >
            <div className="admin-cancel-dialog__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                <path d="M12 9v4M12 17h.01" />
              </svg>
            </div>
            <h3 id="admin-confirm-title">{data.confirmation.title}</h3>
            <p id="admin-confirm-message">{data.confirmation.message}</p>
            {error && <p className="admin-cancel-dialog__error" role="alert">{error}</p>}
            <div className="admin-cancel-dialog__actions">
              <button
                type="button"
                onClick={() => data.setConfirmation(null)}
                disabled={data.confirmingAction}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="admin-cancel-dialog__confirm"
                onClick={() => void data.confirmPendingAction()}
                disabled={data.confirmingAction}
              >
                {data.confirmingAction ? 'Procesando...' : data.confirmation.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}
      <div
        className={`admin-status-toast${actionFeedback ? ' is-on' : ''}${actionFeedback?.isError ? ' is-error' : ''}`}
        role={actionFeedback?.isError ? 'alert' : 'status'}
        aria-hidden={!actionFeedback}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {actionFeedback?.isError
            ? <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            : <path d="M20 6 9 17l-5-5" />}
        </svg>
        {actionFeedback?.message}
      </div>
    </div>
  )
}
