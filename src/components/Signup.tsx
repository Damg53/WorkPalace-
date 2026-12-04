import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { API_BASE_URL, API_UNAVAILABLE_MESSAGE } from '../services/api';
import { AuthMessage, AuthShell, PasswordField } from './AuthUI';
import PhoneNumberInput from './PhoneNumberInput';
import { isValidColombianMobile, normalizeColombianPhone } from '../utils/phoneValidation';
import { preventDigitKey, preventDigitPaste, removeDigits } from '../utils/textInput';

export default function Signup() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [registerAsOwner, setRegisterAsOwner] = useState(false);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => navigate('/login', { replace: true, state: { newAccount: true } }), 2000);
    return () => window.clearTimeout(timer);
  }, [navigate, success]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    const cleanFullName = fullName.trim();
    const cleanEmail = email.trim();
    const cleanUsername = username.trim();

    if (!cleanFullName || !cleanEmail || !cleanUsername || !password || !confirm) {
      setError('Completa todos los campos obligatorios.');
      return;
    }
    if (cleanFullName.length < 2 || cleanFullName.length > 100) {
      setError('El nombre completo debe tener entre 2 y 100 caracteres.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }
    if (cleanUsername.length < 3 || cleanUsername.length > 50) {
      setError('El nombre de usuario debe tener entre 3 y 50 caracteres.');
      return;
    }
    if (phone && !isValidColombianMobile(phone)) {
      setError('Si ingresas un celular, debe tener 10 dígitos y comenzar por 3.');
      return;
    }
    if (password.length < 6 || password.length > 128) {
      setError('La contraseña debe tener entre 6 y 128 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    if (!accepted) {
      setError('Debes aceptar los términos y condiciones.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: cleanFullName,
          email: cleanEmail,
          username: cleanUsername,
          password,
          phone: normalizeColombianPhone(phone).trim(),
          accountType: registerAsOwner ? 'owner' : 'user',
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'No se pudo crear la cuenta.');
        return;
      }

      setSuccess(true);
    } catch {
      setError(API_UNAVAILABLE_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <Link to="/" className="wp-auth__back">← Volver al inicio</Link>
      <h2 className="wp-auth__heading">Crea tu cuenta</h2>
      <p className="wp-auth__subtitle">Regístrate para reservar espacios o publicar el tuyo.</p>

      {success ? (
        <>
          <AuthMessage tone="success">Tu cuenta se creó correctamente. Te llevamos al inicio de sesión...</AuthMessage>
          <p className="wp-auth__footer">
            <Link to="/login" state={{ newAccount: true }} className="wp-auth__text-link">Iniciar sesión ahora</Link>
          </p>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="wp-auth__form" autoComplete="on">
          <div className="wp-auth__field">
            <label htmlFor="signup-fullname">Nombre completo</label>
            <input
              id="signup-fullname"
              name="name"
              type="text"
              autoComplete="name"
              placeholder="Tu nombre y apellido"
              value={fullName}
              onKeyDown={preventDigitKey}
              onPaste={preventDigitPaste}
              onChange={(event) => setFullName(removeDigits(event.target.value))}
              disabled={loading}
              required
            />
          </div>
          <div className="wp-auth__field">
            <label htmlFor="signup-email">Correo electrónico</label>
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="tu@correo.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={loading}
              required
            />
          </div>
          <div className="wp-auth__field">
            <label htmlFor="signup-username">Nombre de usuario</label>
            <input
              id="signup-username"
              name="username"
              type="text"
              autoComplete="username"
              placeholder="Elige un nombre de usuario"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={loading}
              minLength={3}
              maxLength={50}
              required
            />
          </div>
          <div className="wp-auth__field">
            <label htmlFor="signup-phone">Celular <span>(opcional)</span></label>
            <PhoneNumberInput
              id="signup-phone"
              value={phone}
              onChange={setPhone}
              disabled={loading}
            />
          </div>
          <PasswordField
            id="signup-password"
            name="password"
            label="Contraseña"
            autoComplete="new-password"
            placeholder="Mínimo 6 caracteres"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={loading}
            minLength={6}
            maxLength={128}
            required
          />
          <PasswordField
            id="signup-confirm"
            name="confirm-password"
            label="Confirmar contraseña"
            autoComplete="new-password"
            placeholder="Escribe de nuevo tu contraseña"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            disabled={loading}
            required
          />
          <label className="wp-auth__checkbox">
            <input
              type="checkbox"
              checked={registerAsOwner}
              onChange={(event) => setRegisterAsOwner(event.target.checked)}
              disabled={loading}
            />
            Quiero publicar y administrar mis espacios.
          </label>
          <div className="wp-auth__checkbox">
            <input
              id="signup-terms"
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              disabled={loading}
              aria-labelledby="signup-terms-label"
            />
            <span>
              <label id="signup-terms-label" htmlFor="signup-terms">He leído y acepto los </label>
              <Link to="/terms" target="_blank" rel="noopener noreferrer" className="wp-auth__text-link">
                términos y condiciones
              </Link>.
            </span>
          </div>
          {error && <AuthMessage tone="error">{error}</AuthMessage>}
          <button type="submit" className="wp-auth__submit" disabled={loading} aria-busy={loading}>
            {loading ? 'Creando cuenta...' : 'Crear cuenta'}
          </button>
          <p className="wp-auth__footer">
            ¿Ya tienes cuenta? <Link to="/login" className="wp-auth__text-link">Inicia sesión</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
