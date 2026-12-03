import { test } from 'node:test';
import assert from 'node:assert/strict';
const { buildApp } = await import('../src/app.js');
const app = await buildApp({ logger: false });

async function login(username, password = 'Medical2026!') {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${username}@medicalsys.bo`, password } });
  assert.equal(r.statusCode, 200, r.body);
  const sid = r.cookies.find(c => c.name === 'sid').value;
  return (method, url, payload) => app.inject({ method, url, payload, cookies: { sid } });
}

// próximo día hábil (lunes) a 2+ semanas, para no chocar con citas demo ni con la hora actual
const pad = n => String(n).padStart(2, '0');
const d = new Date(); d.setDate(d.getDate() + 14); while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
const DAY = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const book = (api, time, extra = {}) => api('POST', '/api/appointments', {
  patient_id: 1, branch_id: 1, professional_id: 1, service_id: 2, start_at: `${DAY} ${time}`, ...extra });

test('las franjas respetan cupo y ausencias', async () => {
  const r = await login('recepcion');
  const slots = async () => (await r('GET', `/api/agenda/slots?professional_id=1&date=${DAY}&service_id=2`)).json().map(s => s.time);
  const before = await slots();
  assert.ok(before.includes('08:00') && before.includes('14:00'), before.join(','));
  assert.equal((await book(r, '08:00')).statusCode, 200);
  assert.ok(!(await slots()).includes('08:00'), 'franja llena desaparece');
  assert.equal((await book(r, '08:00', { patient_id: 2 })).statusCode, 409, 'sin cupo');
  assert.equal((await book(r, '07:00')).statusCode, 409, 'fuera de horario');

  const a = await login('admin');
  const ab = await a('POST', '/api/absences', { scope: 'profesional', professional_id: 1, kind: 'licencia', start_at: `${DAY} 14:00`, end_at: `${DAY} 16:00` });
  assert.equal(ab.statusCode, 200, ab.body);
  const after = await slots();
  assert.ok(!after.includes('14:00') && !after.includes('15:30') && after.includes('16:00'), after.join(','));
  assert.equal((await book(r, '14:30')).statusCode, 409, 'ausencia');
});

test('recurso con esterilización entre usos', async () => {
  const r = await login('recepcion');
  // Sala de procedimientos (id 3) requiere 20 min de esterilización
  assert.equal((await book(r, '10:00', { resource_id: 3 })).statusCode, 200);
  assert.equal((await book(r, '10:30', { professional_id: 2, resource_id: 3 })).statusCode, 409);
  assert.equal((await book(r, '11:00', { professional_id: 2, resource_id: 3 })).statusCode, 200);
});

test('el médico solo ve sus propias citas', async () => {
  const m = await login('medico');
  const me = (await m('GET', '/api/me')).json();
  const list = (await m('GET', '/api/appointments')).json();
  assert.ok(list.length > 0);
  const own = (await m('GET', '/api/agenda/meta')).json().own_professional_ids;
  assert.deepEqual(own, [1]);
  assert.ok(list.every(x => x.professional_id === 1), `user ${me.id}`);
  const r = await login('recepcion');
  const other = (await r('GET', '/api/appointments?professional_id=2')).json()[0];
  assert.equal((await m('GET', `/api/appointments/${other.id}`)).statusCode, 404);
  assert.equal((await m('POST', '/api/appointments', {})).statusCode, 403);
});

test('cancelar sin motivo → 400; con motivo ok', async () => {
  const r = await login('recepcion');
  const id = (await book(r, '09:00')).json().id;
  assert.equal((await r('PATCH', `/api/appointments/${id}/status`, { status: 'cancelada' })).statusCode, 400);
  assert.equal((await r('PATCH', `/api/appointments/${id}/status`, { status: 'no_asistio', reason: '' })).statusCode, 400);
  assert.equal((await r('PATCH', `/api/appointments/${id}/status`, { status: 'cancelada', reason: 'Pidió cancelar' })).statusCode, 200);
  assert.equal((await r('PATCH', `/api/appointments/${id}/status`, { status: 'confirmada' })).statusCode, 409);
});

test('reprogramar deja historial', async () => {
  const r = await login('recepcion');
  const id = (await book(r, '16:30')).json().id;
  assert.equal((await r('PATCH', `/api/appointments/${id}/status`, { status: 'confirmada' })).statusCode, 200);
  const rs = await r('POST', `/api/appointments/${id}/reschedule`, { start_at: `${DAY} 17:00`, reason: 'Pedido del paciente' });
  assert.equal(rs.statusCode, 200, rs.body);
  const a = (await r('GET', `/api/appointments/${id}`)).json();
  assert.equal(a.start_at, `${DAY} 17:00`);
  assert.equal(a.end_at, `${DAY} 17:30`);
  assert.deepEqual(a.history.map(h => h.action), ['creada', 'estado', 'reprogramada']);
  const h = a.history.at(-1);
  assert.equal(h.from_value, `${DAY} 16:30`);
  assert.equal(h.to_value, `${DAY} 17:00`);
  // la franja original quedó libre
  const slots = (await r('GET', `/api/agenda/slots?professional_id=1&date=${DAY}&service_id=2`)).json().map(s => s.time);
  assert.ok(slots.includes('16:30') && !slots.includes('17:00'));
});
