// Inicio de sesión en pruebas con el doble factor obligatorio: correo + contraseña y luego el código TOTP del secreto.
import assert from 'node:assert/strict';
import { totp } from '../src/core.js';
import { get } from '../src/db.js';

export const emailOf = who => who.includes('@') ? who : `${who}@medicalsys.bo`;
// Paso completo: devuelve la respuesta final (con cookie si fue correcta)
export async function loginRaw(app, who, password = 'Medical2026!') {
  const email = emailOf(who), url = '/api/auth/login';
  const r = await app.inject({ method: 'POST', url, payload: { email, password } });
  if (r.statusCode !== 200 || !r.json().mfa) return r;
  const { totp_secret } = await get('SELECT totp_secret FROM users WHERE email=?', email.toLowerCase());
  return app.inject({ method: 'POST', url, payload: { email, password, code: totp(totp_secret) } });
}
export async function login(app, who, password) {
  const r = await loginRaw(app, who, password);
  assert.equal(r.statusCode, 200, r.body);
  const sid = r.cookies.find(c => c.name === 'sid').value;
  return (method, url, payload) => app.inject({ method, url, payload, cookies: { sid } });
}
