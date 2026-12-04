import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useAuth } from '../lib/auth.jsx';
import { Plan } from '../modules/organization/PlanPages.jsx';
import { api } from '../lib/api.js';
import { formData } from '../lib/format.js';
import { Alert, Icon, toast } from '../components/ui.jsx';
import { ClinicArt } from '../components/Art.jsx';

// Código QR del secreto TOTP (otpauth://…) para la aplicación autenticadora
function Qr({ text }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { QRCode.toDataURL(text, { width: 208, margin: 1 }).then(setSrc); }, [text]);
  return <div style={{ display: 'grid', placeItems: 'center', minHeight: 208 }}>{src && <img src={src} width="208" height="208" alt="Código QR del doble factor de autenticación" />}</div>;
}

// RF-01 + doble factor obligatorio: 1) correo y contraseña · 2) escanear el QR (primera vez) e ingresar el código de 6 dígitos
export function Login() {
  const { login, expiredMsg } = useAuth();
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mfa, setMfa] = useState(null);   // { mfa: 'setup' | 'required', secret?, otpauth?, email, password }
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr(null);
    const d = formData(e.currentTarget);
    try {
      const r = mfa ? await login(mfa.email, mfa.password, d.code) : await login(d.email, d.password);
      if (r.mfa) setMfa({ ...r, email: d.email, password: d.password });
    } catch (ex) {
      setErr(ex.message);
      if (ex.status === 403 || /bloqueada/i.test(ex.message)) setMfa(null);   // sin plan activo o cuenta bloqueada: volver al inicio
    } finally { setBusy(false); }
  };
  const mfaStep = mfa && <>
    <h1>Verificación en dos pasos</h1>
    {mfa.mfa === 'setup' ? <>
      <Alert tone="warn" icon="shield">El doble factor es obligatorio. Antes de ingresar, escanea este código QR con Google Authenticator o Microsoft Authenticator.</Alert>
      <Qr text={mfa.otpauth} />
      <p className="muted small" style={{ margin: 0 }}>¿No puedes escanearlo? Ingresa esta clave en la aplicación: <b className="mono">{mfa.secret.match(/.{1,4}/g).join(' ')}</b></p>
    </> : <p className="muted small">Ingresa el código de 6 dígitos que muestra tu aplicación autenticadora para <b>{mfa.email}</b>.</p>}
    {err && <Alert tone="danger">{err}</Alert>}
    <label>Código de verificación<input name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" placeholder="000000" required autoFocus key={mfa.mfa} /></label>
    <button className="btn btn-primary" disabled={busy}>{busy ? 'Verificando…' : 'Verificar e ingresar'}</button>
    <button type="button" className="btn btn-ghost" onClick={() => { setMfa(null); setErr(null); }}>Volver</button>
  </>;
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
        {mfaStep || <>
        <h1>Iniciar sesión</h1>
        <p className="muted small">Ingresa con tu correo electrónico y la contraseña que te entregó tu centro médico.</p>
        {expiredMsg && <Alert tone="warn" icon="clock">{expiredMsg}</Alert>}
        {err && <Alert tone="danger">{err}</Alert>}
        <label>Correo electrónico<input name="email" type="email" inputMode="email" autoComplete="username" placeholder="nombre.apellido@medicalsys.bo" required autoFocus /></label>
        <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        </>}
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

// Suscripción cancelada o vencida: nadie usa el sistema. El administrador de la organización ve además el estado de su suscripción.
export function PlanInactive() {
  const { me, can, logout } = useAuth();
  const admin = can('org.plan');
  return (
    <div className="auth-wrap"><div className="stack" style={{ width: '100%', maxWidth: admin ? 960 : 440 }}>
      <div className="card auth-card stack" style={{ maxWidth: 'none' }}>
        <div className="brand"><span className="brand-mark"><Icon name="plus" /></span>MedicalSys</div>
        <h1>Plan inactivo</h1>
        <Alert tone="danger" icon="shield">{admin
          ? <>La suscripción de <b>{me.org_name}</b> no está vigente: el personal de su organización no puede usar el sistema. Contacte con el administrador de la plataforma para renovarla.</>
          : <>Su organización (<b>{me.org_name}</b>) ya no tiene el plan activo. Contacte con su organización.</>}</Alert>
        <button className="btn" onClick={logout}>Cerrar sesión</button>
      </div>
      {admin && <div className="card" style={{ padding: 20 }}><Plan /></div>}
    </div></div>
  );
}
