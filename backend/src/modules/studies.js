// Órdenes de estudio y su seguimiento (RF-38, RF-41)
import { db, all, ts } from '../db.js';
import { guard, audit, fail, parse, z, zx, needPhi, orgScope, idOf } from '../core.js';
import { patientAccess, patientWritable, ordersOf } from './clinical.js';

export const STUDY_FLOW = ['solicitada', 'agendada', 'muestra_tomada', 'en_proceso', 'informada'];

async function loadOrder(req, id, { write = false } = {}) {
  const o = await db().study_orders.findUnique({ where: { id: idOf(id) } });
  if (!o) fail(404, 'Orden no encontrada');
  const { readonly } = await patientAccess(req, o.patient_id);
  const foreign = !req.user.global && o.org_id !== req.user.org_id;
  if (foreign && !readonly) fail(404, 'Orden no encontrada');
  if (write && foreign) fail(403, 'Orden de otra organización: solo lectura');
  return o;
}

export default async function (app) {
  // Bandeja: ?status=&priority=&patient_id=&q=
  app.get('/api/studies', { preHandler: guard('studies.read') }, async req => {
    const w = [orgScope(req, 'o')], p = [];
    const { status, priority, patient_id, q } = req.query;
    if (status === 'pendientes') w.push(`o.status<>'informada'`);
    else if (status) { w.push('o.status=?'); p.push(String(status)); }
    if (priority) { w.push('o.priority=?'); p.push(String(priority)); }
    if (patient_id) { w.push('o.patient_id=?'); p.push(Number(patient_id)); }
    if (q) { w.push(`(o.study ILIKE ? OR p.first_name||' '||p.last_name ILIKE ? OR p.doc_number ILIKE ?)`); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    return (await ordersOf(w.join(' AND '), ...p)).map(({ result_text, ...o }) => ({ ...o, has_result: !!result_text }));
  });

  app.get('/api/studies/:id', { preHandler: guard('studies.read') }, async req => {
    await needPhi(req, 2);
    const o = await loadOrder(req, req.params.id);
    const [full] = await ordersOf('o.id=?', o.id);
    full.result_by_name = o.result_by ? (await db().users.findUnique({ where: { id: o.result_by }, select: { full_name: true } }))?.full_name : null;
    full.events = await all(`SELECT ev.*, u.full_name user_name FROM study_order_events ev LEFT JOIN users u ON u.id=ev.user_id
      WHERE ev.order_id=? ORDER BY ev.ts, ev.id`, o.id);
    const i = STUDY_FLOW.indexOf(o.status);
    full.next_status = STUDY_FLOW[i + 1] ?? null;
    await audit(req, { area: 'estudios', action: 'ver_orden', patient_id: o.patient_id, detail: { id: o.id } });
    return full;
  });

  app.post('/api/studies', { preHandler: guard('studies.order') }, async req => {
    const d = parse(z.object({ patient_id: zx.id, encounter_id: zx.id.nullish(), study: zx.str(),
      priority: z.enum(['rutina', 'urgente', 'inmediata']).default('rutina') }), req.body);
    const p = await patientWritable(req, d.patient_id);
    if (d.encounter_id) {
      const e = await db().encounters.findUnique({ where: { id: d.encounter_id } });
      if (!e || e.org_id !== req.user.org_id) fail(404, 'Encuentro no encontrado');
      if (e.patient_id !== p.id) fail(400, 'El encuentro no corresponde al paciente');
      if (e.status !== 'abierto') fail(409, 'Encuentro cerrado: no se pueden agregar órdenes');
    }
    const { id } = await db().study_orders.create({ data: { org_id: req.user.org_id, encounter_id: d.encounter_id ?? null, patient_id: p.id, study: d.study,
      priority: d.priority, requested_by: req.user.id, events: { create: { status: 'solicitada', user_id: req.user.id } } } });
    await audit(req, { area: 'estudios', action: 'solicitar_estudio', patient_id: p.id, detail: { id, study: d.study, priority: d.priority } });
    return { id };
  });

  // Avanzar estado: solo al siguiente de la secuencia. Al informar se exige resultado.
  app.post('/api/studies/:id/advance', { preHandler: guard('studies.results') }, async req => {
    const o = await loadOrder(req, req.params.id, { write: true });
    const d = parse(z.object({ status: z.enum(STUDY_FLOW), result_text: zx.opt }), req.body);
    const next = STUDY_FLOW[STUDY_FLOW.indexOf(o.status) + 1];
    if (!next) fail(400, 'La orden ya está informada');
    if (d.status !== next) fail(400, `Transición inválida: de "${o.status}" solo puede pasar a "${next}"`);
    if (next === 'informada' && !d.result_text) fail(400, 'Registre el resultado para informar el estudio');
    await db().study_orders.update({ where: { id: o.id }, data: { status: next, events: { create: { status: next, user_id: req.user.id } },
      ...(next === 'informada' && { result_text: d.result_text, result_at: ts(), result_by: req.user.id }) } });
    await audit(req, { area: 'estudios', action: next === 'informada' ? 'informar_estudio' : 'avanzar_estudio', patient_id: o.patient_id, detail: { id: o.id, from: o.status, to: next } });
    return { ok: true, status: next };
  });
}
