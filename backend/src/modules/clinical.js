// Historia clínica: expediente, encuentros, signos vitales, diagnósticos, recetas, firma y addendums (RF-34..40)
import { all, get, db, tx, ts, DAY, isFresh } from '../db.js';
import { guard, audit, fail, parse, z, zx, needPhi, idOf } from '../core.js';

// ───────── Acceso al paciente (org propia o acceso compartido activo = solo lectura) ─────────
const PATIENT = { id: true, org_id: true, doc_type: true, doc_number: true, first_name: true, last_name: true, birth_date: true, sex: true, phone: true };
export async function patientAccess(req, pid) {
  const p = await db().patients.findUnique({ where: { id: idOf(pid) }, select: PATIENT });
  if (!p) fail(404, 'Paciente no encontrado');
  if (req.user.global || p.org_id === req.user.org_id) return { p, readonly: false };
  const shared = await db().patient_access.findFirst({ where: { patient_id: p.id, requesting_org_id: req.user.org_id, status: 'active', expires_at: { gt: ts() } } });
  if (!shared) fail(404, 'Paciente no encontrado');
  return { p, readonly: true };
}
export async function patientWritable(req, pid) {
  const a = await patientAccess(req, pid);
  if (a.readonly) fail(403, 'Paciente de otra organización: acceso de solo lectura');
  return a.p;
}
const ensureRecord = (pid, uid) => db().clinical_records.upsert({ where: { patient_id: pid }, update: {}, create: { patient_id: pid, opened_by: uid } });

const ENC_SQL = `SELECT e.*, u.full_name professional_name, pr.user_id professional_user_id, pr.license_number,
  su.full_name signed_by_name, vu.full_name voided_by_name
  FROM encounters e JOIN professionals pr ON pr.id=e.professional_id JOIN users u ON u.id=pr.user_id
  LEFT JOIN users su ON su.id=e.signed_by LEFT JOIN users vu ON vu.id=e.voided_by`;

async function loadEncounter(req, id, { write = false } = {}) {
  const e = await get(`${ENC_SQL} WHERE e.id=?`, idOf(id));
  if (!e) fail(404, 'Encuentro no encontrado');
  const { readonly } = await patientAccess(req, e.patient_id);
  if (write && (readonly || (!req.user.global && e.org_id !== req.user.org_id))) fail(403, 'Encuentro de otra organización: solo lectura');
  e.readonly = readonly;
  return e;
}
const mustBeOpen = e => {
  if (e.status === 'firmado') fail(409, 'Encuentro firmado: no se puede editar. Agregue un addendum si necesita completar información.');
  if (e.status === 'anulado') fail(409, 'Encuentro anulado: no se puede editar');
};
const mustBeAuthor = (req, e) => { if (e.professional_user_id !== req.user.id) fail(403, 'Solo el profesional autor del encuentro puede hacerlo'); };

async function prescriptionsOf(where, ...p) {
  const rx = await all(`SELECT rx.*, e.patient_id, e.started_at, u.full_name professional_name, pr.license_number FROM prescriptions rx
    JOIN encounters e ON e.id=rx.encounter_id JOIN professionals pr ON pr.id=e.professional_id JOIN users u ON u.id=pr.user_id
    WHERE ${where} ORDER BY rx.created_at DESC, rx.id DESC`, ...p);
  for (const r of rx) r.items = await db().prescription_items.findMany({ where: { prescription_id: r.id }, orderBy: { id: 'asc' } });
  return rx;
}
const allergiesOf = pid => all(`SELECT a.*, u.full_name recorded_by_name FROM allergies a LEFT JOIN users u ON u.id=a.recorded_by
  WHERE a.patient_id=? ORDER BY CASE a.severity WHEN 'severa' THEN 0 WHEN 'moderada' THEN 1 ELSE 2 END, a.id`, pid);
const antecedentsOf = pid => all(`SELECT a.*, u.full_name recorded_by_name FROM antecedents a LEFT JOIN users u ON u.id=a.recorded_by
  WHERE a.patient_id=? ORDER BY a.kind, a.id`, pid);
export const ordersOf = (where, ...p) => all(`SELECT o.*, p.first_name||' '||p.last_name patient_name, u.full_name requested_by_name
  FROM study_orders o JOIN patients p ON p.id=o.patient_id LEFT JOIN users u ON u.id=o.requested_by
  WHERE ${where} ORDER BY o.requested_at DESC, o.id DESC`, ...p);

const numOpt = (min, max) => z.preprocess(v => (v === '' || v == null ? null : Number(v)), z.number().min(min).max(max).nullable());

export default async function (app) {
  if (isFresh) await seed();

  // ───────── CIE-10 ─────────
  app.get('/api/icd10', async req => {
    const q = String(req.query.q || '').trim();
    const like = `%${q}%`;
    return db().icd10.findMany({ where: q ? { OR: [{ code: { startsWith: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }] } : {},
      orderBy: { code: 'asc' }, take: 30 });
  });

  // ───────── Expediente (RF-34) ─────────
  app.get('/api/records/:patientId', { preHandler: guard('clinical.read') }, async req => {
    await needPhi(req, 2);
    const { p, readonly } = await patientAccess(req, req.params.patientId);
    const record = await get(`SELECT r.*, u.full_name opened_by_name FROM clinical_records r LEFT JOIN users u ON u.id=r.opened_by WHERE r.patient_id=?`, p.id) ?? null;
    const encounters = await all(`SELECT e.id, e.started_at, e.status, e.reason, e.signed_at, u.full_name professional_name,
      (SELECT d.icd10_code||' · '||i.description FROM diagnoses d JOIN icd10 i ON i.code=d.icd10_code WHERE d.encounter_id=e.id AND d.is_primary=1) primary_dx
      FROM encounters e JOIN professionals pr ON pr.id=e.professional_id JOIN users u ON u.id=pr.user_id
      WHERE e.patient_id=? ORDER BY e.started_at DESC, e.id DESC`, p.id);
    const chronic = await all(`SELECT DISTINCT d.icd10_code code, i.description FROM diagnoses d JOIN icd10 i ON i.code=d.icd10_code
      JOIN encounters e ON e.id=d.encounter_id WHERE e.patient_id=? AND d.is_chronic=1 AND e.status<>'anulado'`, p.id);
    await audit(req, { area: 'clinica', action: 'ver_expediente', patient_id: p.id, detail: readonly ? 'acceso compartido' : undefined });
    return { patient: p, readonly, record, allergies: await allergiesOf(p.id), antecedents: await antecedentsOf(p.id), chronic, encounters,
      studies: await ordersOf('o.patient_id=?', p.id), prescriptions: await prescriptionsOf('e.patient_id=? AND e.status<>\'anulado\'', p.id) };
  });

  app.post('/api/records/:patientId', { preHandler: guard(['clinical.write', 'clinical.allergies']) }, async req => {
    const p = await patientWritable(req, req.params.patientId);
    const record = await ensureRecord(p.id, req.user.id);
    await audit(req, { area: 'clinica', action: 'abrir_expediente', patient_id: p.id });
    return record;
  });

  app.post('/api/records/:patientId/allergies', { preHandler: guard('clinical.allergies') }, async req => {
    const p = await patientWritable(req, req.params.patientId);
    const d = parse(z.object({ substance: zx.str(), reaction: zx.opt, severity: z.enum(['leve', 'moderada', 'severa']).default('moderada') }), req.body);
    const { id } = await tx(async () => {
      await ensureRecord(p.id, req.user.id);
      return db().allergies.create({ data: { patient_id: p.id, ...d, recorded_by: req.user.id } });
    });
    await audit(req, { area: 'clinica', action: 'registrar_alergia', patient_id: p.id, detail: { id, substance: d.substance, severity: d.severity } });
    return { id };
  });

  app.post('/api/records/:patientId/antecedents', { preHandler: guard('clinical.allergies') }, async req => {
    const p = await patientWritable(req, req.params.patientId);
    const d = parse(z.object({ kind: z.enum(['personal', 'familiar', 'quirurgico', 'farmacologico', 'otro']), description: zx.str() }), req.body);
    const { id } = await tx(async () => {
      await ensureRecord(p.id, req.user.id);
      return db().antecedents.create({ data: { patient_id: p.id, ...d, recorded_by: req.user.id } });
    });
    await audit(req, { area: 'clinica', action: 'registrar_antecedente', patient_id: p.id, detail: { id, kind: d.kind } });
    return { id };
  });

  // ───────── Encuentros (RF-35, RF-39) ─────────
  // ?status=abierto&mine=1&patient_id=  (mine = del profesional del usuario actual)
  app.get('/api/encounters', { preHandler: guard('clinical.read') }, async req => {
    await needPhi(req, 2);
    const w = [req.user.global ? '1=1' : `e.org_id = ${Number(req.user.org_id)}`], p = [];
    if (req.query.status) { w.push('e.status=?'); p.push(String(req.query.status)); }
    if (req.query.mine === '1') { w.push('pr.user_id=?'); p.push(req.user.id); }
    if (req.query.patient_id) { w.push('e.patient_id=?'); p.push(Number(req.query.patient_id)); }
    return all(`SELECT e.id, e.patient_id, e.started_at, e.status, e.reason, e.appointment_id, u.full_name professional_name,
      pa.first_name||' '||pa.last_name patient_name FROM encounters e JOIN professionals pr ON pr.id=e.professional_id
      JOIN users u ON u.id=pr.user_id JOIN patients pa ON pa.id=e.patient_id WHERE ${w.join(' AND ')}
      ORDER BY e.started_at DESC, e.id DESC LIMIT 200`, ...p);
  });

  app.post('/api/encounters', { preHandler: guard('clinical.write') }, async req => {
    const d = parse(z.object({ patient_id: zx.id, appointment_id: zx.id.nullish(), reason: zx.str(), note: zx.opt }), req.body);
    const p = await patientWritable(req, d.patient_id);
    const prof = await db().professionals.findFirst({ where: { user_id: req.user.id, active: 1 } });
    if (!prof) fail(400, 'Su usuario no tiene ficha de profesional activa: no puede abrir encuentros');
    if (d.appointment_id) {
      const a = await db().appointments.findUnique({ where: { id: d.appointment_id } });
      if (!a || a.org_id !== req.user.org_id) fail(404, 'Cita no encontrada');
      if (a.patient_id !== p.id) fail(400, 'La cita no corresponde al paciente');
      if (['cancelada', 'no_asistio'].includes(a.status)) fail(400, 'La cita está cancelada o el paciente no asistió');
      const prev = await db().encounters.findFirst({ where: { appointment_id: a.id, status: { not: 'anulado' } } });
      if (prev) return { id: prev.id, existing: true };
    }
    const id = await tx(async () => {
      await ensureRecord(p.id, req.user.id);
      const { id } = await db().encounters.create({ data: { org_id: req.user.org_id, patient_id: p.id, professional_id: prof.id,
        appointment_id: d.appointment_id ?? null, reason: d.reason, note: d.note } });
      if (d.appointment_id) {
        const a = await db().appointments.findUnique({ where: { id: d.appointment_id } });
        if (['agendada', 'confirmada', 'en_espera'].includes(a.status))
          await db().appointments.update({ where: { id: a.id }, data: { status: 'en_atencion',
            history: { create: { user_id: req.user.id, action: 'estado', from_value: a.status, to_value: 'en_atencion', reason: 'Inicio de encuentro clínico' } } } });
      }
      return id;
    });
    await audit(req, { area: 'clinica', action: 'abrir_encuentro', patient_id: p.id, detail: { id, appointment_id: d.appointment_id ?? null } });
    return { id };
  });

  app.get('/api/encounters/:id', { preHandler: guard('clinical.read') }, async req => {
    await needPhi(req, 2);
    const e = await loadEncounter(req, req.params.id);
    const { p } = await patientAccess(req, e.patient_id);
    e.patient = p;
    e.allergies = await allergiesOf(e.patient_id);
    e.antecedents = await antecedentsOf(e.patient_id);
    e.vitals = await all(`SELECT v.*, u.full_name recorded_by_name FROM vitals v LEFT JOIN users u ON u.id=v.recorded_by WHERE v.encounter_id=? ORDER BY v.recorded_at, v.id`, e.id);
    e.diagnoses = await all(`SELECT d.*, i.description FROM diagnoses d JOIN icd10 i ON i.code=d.icd10_code WHERE d.encounter_id=? ORDER BY d.is_primary DESC, d.id`, e.id);
    e.prescriptions = await prescriptionsOf('rx.encounter_id=?', e.id);
    e.orders = await ordersOf('o.encounter_id=?', e.id);
    e.addendums = await all(`SELECT a.*, u.full_name created_by_name FROM addendums a LEFT JOIN users u ON u.id=a.created_by WHERE a.encounter_id=? ORDER BY a.created_at, a.id`, e.id);
    e.is_author = e.professional_user_id === req.user.id;
    await audit(req, { area: 'clinica', action: 'ver_encuentro', patient_id: e.patient_id, detail: { id: e.id } });
    return e;
  });

  app.put('/api/encounters/:id', { preHandler: guard('clinical.write') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    mustBeOpen(e);
    const d = parse(z.object({ reason: zx.str(), note: zx.opt }), req.body);
    await db().encounters.update({ where: { id: e.id }, data: d });
    await audit(req, { area: 'clinica', action: 'editar_encuentro', patient_id: e.patient_id, detail: { id: e.id } });
    return { ok: true };
  });

  app.post('/api/encounters/:id/vitals', { preHandler: guard('clinical.vitals') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    mustBeOpen(e);
    const d = parse(z.object({ bp_sys: numOpt(30, 300), bp_dia: numOpt(20, 200), heart_rate: numOpt(20, 300), resp_rate: numOpt(4, 80),
      temp_c: numOpt(30, 45), spo2: numOpt(40, 100), weight_kg: numOpt(0.3, 400), height_cm: numOpt(20, 250) }), req.body);
    if (Object.values(d).every(v => v == null)) fail(400, 'Ingrese al menos un signo vital');
    if ((d.bp_sys == null) !== (d.bp_dia == null)) fail(400, 'Indique presión sistólica y diastólica');
    const int = v => v == null ? null : Math.round(v);
    const { id } = await db().vitals.create({ data: { encounter_id: e.id, recorded_by: req.user.id, ...d,
      bp_sys: int(d.bp_sys), bp_dia: int(d.bp_dia), heart_rate: int(d.heart_rate), resp_rate: int(d.resp_rate), spo2: int(d.spo2) } });
    await audit(req, { area: 'clinica', action: 'registrar_signos', patient_id: e.patient_id, detail: { encounter_id: e.id } });
    return { id };
  });

  // ───────── Diagnósticos CIE-10 (RF-36) ─────────
  app.post('/api/encounters/:id/diagnoses', { preHandler: guard('clinical.write') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    mustBeOpen(e);
    const d = parse(z.object({ icd10_code: zx.str(), is_primary: zx.bool.default(false), is_chronic: zx.bool.default(false),
      laterality: z.enum(['no_aplica', 'izquierda', 'derecha', 'bilateral']).default('no_aplica') }), req.body);
    if (!await db().icd10.findUnique({ where: { code: d.icd10_code } })) fail(400, 'Código CIE-10 inexistente');
    if (await db().diagnoses.findFirst({ where: { encounter_id: e.id, icd10_code: d.icd10_code } })) fail(409, 'Ese diagnóstico ya está registrado en el encuentro');
    if (d.is_primary && await db().diagnoses.findFirst({ where: { encounter_id: e.id, is_primary: 1 } })) fail(409, 'El encuentro ya tiene un diagnóstico principal');
    const { id } = await db().diagnoses.create({ data: { encounter_id: e.id, icd10_code: d.icd10_code, is_primary: d.is_primary ? 1 : 0, is_chronic: d.is_chronic ? 1 : 0, laterality: d.laterality } });
    await audit(req, { area: 'clinica', action: 'registrar_diagnostico', patient_id: e.patient_id, detail: { encounter_id: e.id, code: d.icd10_code, primary: d.is_primary } });
    return { id };
  });

  app.delete('/api/diagnoses/:id', { preHandler: guard('clinical.write') }, async req => {
    const dx = await db().diagnoses.findUnique({ where: { id: idOf(req.params.id) } });
    if (!dx) fail(404, 'Diagnóstico no encontrado');
    const e = await loadEncounter(req, dx.encounter_id, { write: true });
    mustBeOpen(e);
    await db().diagnoses.delete({ where: { id: dx.id } });
    await audit(req, { area: 'clinica', action: 'quitar_diagnostico', patient_id: e.patient_id, detail: { encounter_id: e.id, code: dx.icd10_code } });
    return { ok: true };
  });

  // ───────── Recetas (RF-37) ─────────
  app.post('/api/encounters/:id/prescriptions', { preHandler: guard('clinical.prescribe') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    mustBeOpen(e);
    const d = parse(z.object({ notes: zx.opt, items: z.array(z.object({ medication: zx.str(), dose: zx.str(), route: zx.str(), frequency: zx.opt, duration: zx.opt }))
      .min(1, 'agregue al menos un medicamento') }), req.body);
    const { id } = await db().prescriptions.create({ data: { encounter_id: e.id, notes: d.notes, created_by: req.user.id, items: { create: d.items } } });
    await audit(req, { area: 'clinica', action: 'emitir_receta', patient_id: e.patient_id, detail: { id, encounter_id: e.id, items: d.items.length } });
    return { id };
  });

  // ───────── Firma, anulación y addendums (RF-39) ─────────
  app.post('/api/encounters/:id/sign', { preHandler: guard('clinical.sign') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    mustBeOpen(e);
    mustBeAuthor(req, e);
    if (!e.note?.trim()) fail(400, 'Registre la nota clínica antes de firmar');
    await db().encounters.update({ where: { id: e.id }, data: { status: 'firmado', signed_at: ts(), signed_by: req.user.id } });
    await audit(req, { area: 'clinica', action: 'firmar_encuentro', patient_id: e.patient_id, detail: { id: e.id } });
    return { ok: true };
  });

  app.post('/api/encounters/:id/void', { preHandler: guard('clinical.sign') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    if (e.status === 'anulado') fail(409, 'El encuentro ya está anulado');
    mustBeAuthor(req, e);
    const { reason } = parse(z.object({ reason: zx.str(5) }), req.body);
    await db().encounters.update({ where: { id: e.id }, data: { status: 'anulado', void_reason: reason, voided_at: ts(), voided_by: req.user.id } });
    await audit(req, { area: 'clinica', action: 'anular_encuentro', severity: 'warning', patient_id: e.patient_id, detail: { id: e.id, reason } });
    return { ok: true };
  });

  app.post('/api/encounters/:id/addendums', { preHandler: guard('clinical.sign') }, async req => {
    const e = await loadEncounter(req, req.params.id, { write: true });
    if (e.status !== 'firmado') fail(409, 'Solo se agregan addendums a encuentros firmados');
    const { text } = parse(z.object({ text: zx.str() }), req.body);
    const { id } = await db().addendums.create({ data: { encounter_id: e.id, text, created_by: req.user.id } });
    await audit(req, { area: 'clinica', action: 'agregar_addendum', patient_id: e.patient_id, detail: { id, encounter_id: e.id } });
    return { id };
  });
}

// ───────── Datos demo ─────────
async function seed() {
  await tx(async () => {
    const q = db(), ago = d => ts(-d * DAY);
    const uid = (await q.professionals.findUnique({ where: { id: 1 } })).user_id;
    const user = async name => (await q.users.findUnique({ where: { username: name } }))?.id ?? uid;
    const nurse = await user('enfermeria'), lab = await user('laboratorio');
    await q.clinical_records.createMany({ data: [{ patient_id: 1, opened_at: ago(60), opened_by: uid }, { patient_id: 2, opened_at: ago(10), opened_by: uid }] });
    await q.allergies.createMany({ data: [
      { patient_id: 1, substance: 'Penicilina', reaction: 'Anafilaxia (2015)', severity: 'severa', recorded_by: uid, created_at: ago(60) },
      { patient_id: 1, substance: 'Ibuprofeno', reaction: 'Urticaria', severity: 'leve', recorded_by: uid, created_at: ago(60) }] });
    await q.antecedents.createMany({ data: [
      { patient_id: 1, kind: 'familiar', description: 'Hipertensión arterial (madre y padre)', recorded_by: uid, created_at: ago(60) },
      { patient_id: 1, kind: 'quirurgico', description: 'Apendicectomía (2010)', recorded_by: uid, created_at: ago(60) }] });
    // encuentro firmado con diagnóstico I10, receta y estudios (se firma al final: los triggers bloquean cambios en encuentros cerrados)
    const { id: signed } = await q.encounters.create({ data: { org_id: 1, patient_id: 1, professional_id: 1, started_at: ago(14), reason: 'Control de presión arterial',
      note: 'Paciente refiere cefalea occipital matutina ocasional. PA elevada en dos tomas. Se inicia tratamiento antihipertensivo y se solicitan estudios de control.',
      vitals: { create: { recorded_by: nurse, recorded_at: ago(14), bp_sys: 152, bp_dia: 96, heart_rate: 82, resp_rate: 16, temp_c: 36.6, spo2: 97, weight_kg: 71.5, height_cm: 160 } },
      diagnoses: { create: [{ icd10_code: 'I10', is_primary: 1, is_chronic: 1 }, { icd10_code: 'R51' }] },
      prescriptions: { create: { notes: 'Control en 30 días. Dieta hiposódica.', created_by: uid, created_at: ago(14), items: { create: [
        { medication: 'Losartán 50 mg', dose: '1 comprimido', route: 'oral', frequency: 'cada 24 horas', duration: '30 días' },
        { medication: 'Paracetamol 500 mg', dose: '1 comprimido', route: 'oral', frequency: 'cada 8 horas si hay dolor', duration: '5 días' }] } } } } });
    const ev = (status, d) => ({ status, ts: ago(d), user_id: uid });
    await q.study_orders.create({ data: { org_id: 1, encounter_id: signed, patient_id: 1, study: 'Perfil lipídico', priority: 'rutina', status: 'informada', requested_by: uid,
      requested_at: ago(14), result_text: 'Colesterol total 232 mg/dL (alto). LDL 151 mg/dL. HDL 44 mg/dL. Triglicéridos 185 mg/dL.', result_at: ago(1), result_by: lab,
      events: { create: [ev('solicitada', 14), ev('agendada', 12), ev('muestra_tomada', 3), ev('en_proceso', 3), ev('informada', 1)] } } });
    await q.study_orders.create({ data: { org_id: 1, encounter_id: signed, patient_id: 1, study: 'Electrocardiograma de reposo', priority: 'urgente', status: 'en_proceso',
      requested_by: uid, requested_at: ago(14), events: { create: [ev('solicitada', 14), ev('agendada', 13), ev('muestra_tomada', 2), ev('en_proceso', 2)] } } });
    await q.encounters.update({ where: { id: signed }, data: { status: 'firmado', signed_at: ago(14), signed_by: uid } });
    await q.addendums.create({ data: { encounter_id: signed, text: 'Se revisa perfil lipídico: se indicará estatina en el próximo control.', created_by: uid, created_at: ago(1) } });
    // encuentro abierto (sin firmar) del profesional 1
    await q.encounters.create({ data: { org_id: 1, patient_id: 2, professional_id: 1, started_at: ts(-2 * 3600e3), reason: 'Dolor lumbar de 3 días',
      note: 'Dolor lumbar mecánico sin irradiación, sin déficit neurológico.' } });
  });
}
