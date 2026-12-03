import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { formData } from '../lib/format.js';
import { Alert, Icon, toast } from '../components/ui.jsx';
import { ClinicArt } from '../components/Art.jsx';

// RF-01
export function Login() {
  const { login, expiredMsg } = useAuth();
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr(null);
    const d = formData(e.currentTarget);
    try { await login(d.email, d.password); } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap"><div className="auth-split">
      <aside className="auth-side">
        <div className="brand" style={{ padding: 0 }}><span className="brand-mark"><Icon name="plus" /></span>MedicalSys</div>
        <ClinicArt />
        <div className="stack">
          <h2>Tu centro médico, en un solo lugar.</h2>
          <ul>
            <li><Icon name="calendar" />Agenda y citas al día</li>
            <li><Icon name="heart" />Historia clínica segura</li>
            <li><Icon name="shield" />Acceso controlado por rol</li>
          </ul>
        </div>
      </aside>
      <form className="card auth-card stack" onSubmit={submit}>
        <div className="brand"><span className="brand-mark"><Icon name="plus" /></span>MedicalSys</div>
        <h1>Iniciar sesión</h1>
        <p className="muted small">Ingresa con tu correo electrónico y la contraseña que te entregó tu centro médico.</p>
        {expiredMsg && <Alert tone="warn" icon="clock">{expiredMsg}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        <label>Correo electrónico<input name="email" type="email" inputMode="email" autoComplete="username" placeholder="nombre@medicalsys.bo" required autoFocus /></label>
        <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        <p className="muted small demo-note">Demo: <b>admin</b>, <b>medico</b>, <b>recepcion</b>, <b>enfermeria</b>, <b>seguridad</b>, <b>auditor</b>, <b>plataforma</b> o <b>paciente</b> seguido de <b>@medicalsys.bo</b> · clave <b>Medical2026!</b></p>
      </form>
    </div></div>
  );
}

// RF-02 (forced) y cambio voluntario desde Mi cuenta
export function ChangePassword({ forced }) {
  const { refresh, logout } = useAuth();
  const [err, setErr] = useState(null);
  const submit = async e => {
    e.preventDefault(); setErr(null);
    const f = e.currentTarget, d = formData(f);
    if (d.password !== d.password2) return setErr('Las contraseñas no coinciden');
    try { await api.post('/api/auth/password', d); toast('Contraseña actualizada'); f.reset(); if (forced) await refresh(); }
    catch (ex) { setErr(ex.message); }
  };
  const form = (
    <form className={`stack ${forced ? 'card auth-card' : ''}`} onSubmit={submit}>
      <h1 style={forced ? undefined : { fontSize: '1.1rem' }}>{forced ? 'Crea tu contraseña' : 'Cambiar contraseña'}</h1>
      {forced && <Alert tone="warn" icon="key">Tu contraseña es temporal. Debes cambiarla para continuar.</Alert>}
      {err && <Alert tone="danger">{err}</Alert>}
      <label>Contraseña actual<input name="current" type="password" autoComplete="current-password" required /></label>
      <label>Nueva contraseña<input name="password" type="password" autoComplete="new-password" minLength={12} required />
        <span className="muted small" style={{ fontWeight: 400 }}>Mínimo 12 caracteres, con mayúscula, minúscula, número y carácter especial. No puede repetir sus últimas 5 contraseñas.</span></label>
      <label>Repetir nueva contraseña<input name="password2" type="password" autoComplete="new-password" required /></label>
      <button className="btn btn-primary">Guardar contraseña</button>
      {forced && <button type="button" className="btn btn-ghost" onClick={logout}>Cerrar sesión</button>}
    </form>
  );
  return forced ? <div className="auth-wrap">{form}</div> : form;
}
