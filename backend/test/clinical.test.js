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

test('encuentro: dx principal único, firma bloquea edición, addendum solo tras firma', async () => {
  const doc = await login('medico');
  const r = await doc('POST', '/api/encounters', { patient_id: 3, reason: 'Control', note: 'Nota inicial' });
  assert.equal(r.statusCode, 200, r.body);
  const id = r.json().id;
  assert.equal((await doc('PUT', `/api/encounters/${id}`, { reason: 'Control', note: 'Nota editada' })).statusCode, 200);

  assert.equal((await doc('POST', `/api/encounters/${id}/diagnoses`, { icd10_code: 'I10', is_primary: true })).statusCode, 200);
  const dup = await doc('POST', `/api/encounters/${id}/diagnoses`, { icd10_code: 'R51', is_primary: true });
  assert.equal(dup.statusCode, 409, dup.body);
  assert.equal((await doc('POST', `/api/encounters/${id}/diagnoses`, { icd10_code: 'R51', is_primary: false })).statusCode, 200);

  assert.equal((await doc('POST', `/api/encounters/${id}/addendums`, { text: 'antes de firmar' })).statusCode, 409);

  // solo el autor firma
  const other = await login('medica2');
  assert.equal((await other('POST', `/api/encounters/${id}/sign`)).statusCode, 403);
  assert.equal((await doc('POST', `/api/encounters/${id}/sign`)).statusCode, 200);

  const edit = await doc('PUT', `/api/encounters/${id}`, { reason: 'x', note: 'y' });
  assert.equal(edit.statusCode, 409);
  assert.match(edit.json().error, /firmado/);
  assert.equal((await doc('POST', `/api/encounters/${id}/vitals`, { heart_rate: 80 })).statusCode, 409);
  assert.equal((await doc('POST', `/api/encounters/${id}/addendums`, { text: 'Resultado revisado' })).statusCode, 200);

  // pasante (phi 2) puede leer
  const intern = await login('pasante');
  const view = await intern('GET', `/api/encounters/${id}`);
  assert.equal(view.statusCode, 200, view.body);
  assert.equal(view.json().addendums.length, 1);
});

test('sin permiso clinical.write no abre encuentros', async () => {
  // el pasante no tiene clinical.write → 403; un admin tampoco
  const intern = await login('pasante');
  assert.equal((await intern('POST', '/api/encounters', { patient_id: 1, reason: 'x' })).statusCode, 403);
});

test('orden de estudio: solo avanza en orden', async () => {
  const doc = await login('medico');
  const r = await doc('POST', '/api/studies', { patient_id: 1, study: 'Hemograma completo', priority: 'urgente' });
  assert.equal(r.statusCode, 200, r.body);
  const id = r.json().id;
  const lab = await login('laboratorio');
  assert.equal((await lab('POST', `/api/studies/${id}/advance`, { status: 'en_proceso' })).statusCode, 400);
  for (const s of ['agendada', 'muestra_tomada', 'en_proceso']) assert.equal((await lab('POST', `/api/studies/${id}/advance`, { status: s })).statusCode, 200);
  assert.equal((await lab('POST', `/api/studies/${id}/advance`, { status: 'informada' })).statusCode, 400); // sin resultado
  assert.equal((await lab('POST', `/api/studies/${id}/advance`, { status: 'informada', result_text: 'Normal' })).statusCode, 200);
  const d = (await lab('GET', `/api/studies/${id}`)).json();
  assert.equal(d.status, 'informada');
  assert.equal(d.events.length, 5);
});

test('expediente con datos demo y profesionales', async () => {
  const doc = await login('medico');
  const rec = (await doc('GET', '/api/records/1')).json();
  assert.ok(rec.allergies.some(a => a.substance === 'Penicilina' && a.severity === 'severa'));
  assert.ok(rec.encounters.some(e => e.status === 'firmado'));
  const norte = await login('norteadmin');
  assert.equal((await norte('GET', '/api/professionals/1')).statusCode, 404);
  const list = (await doc('GET', '/api/professionals?active=1')).json();
  assert.ok(list.length >= 4 && list[0].specialties !== undefined);
});
