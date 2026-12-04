// Agenda: citas, franjas, horarios, ausencias/bloqueos y recursos físicos (RF-26..RF-33)
import { all, get, db, tx, isFresh } from '../db.js';
import { guard, audit, fail, parse, z, zx, orgScope, owned, can, idOf } from '../core.js';

// ───────── Fechas (hora local del servidor, formato 'YYYY-MM-DD HH:MM') ─────────
const pad = n => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localNow = () => { const d = new Date(); return `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const toMs = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13) || 0, +s.slice(14, 16) || 0);
const fromMs = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const addMin = (s, m) => fromMs(toMs(s) + m * 60000);
const weekdayOf = date => new Date(toMs(date)).getUTCDay();
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const hhmm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

const READ = ['agenda.read_all', 'agenda.read_own'];
const ACTIVE_ST = { notIn: ['cancelada', 'no_asistio'] };
const STATUS = ['agendada', 'confirmada', 'en_espera', 'en_atencion', 'atendida', 'cancelada', 'no_asistio'];
// RF-28: transiciones permitidas
const NEXT = {
  agendada: ['confirmada', 'en_espera', 'en_atencion', 'cancelada', 'no_asistio'],
  confirmada: ['agendada', 'en_espera', 'en_atencion', 'cancelada', 'no_asistio'],
  en_espera: ['confirmada', 'en_atencion', 'cancelada', 'no_asistio'],
  en_atencion: ['en_espera', 'atendida'],
  atendida: [], cancelada: [], no_asistio: [],
};
const LABEL = { agendada: 'Agendada', confirmada: 'Confirmada', en_espera: 'En espera', en_atencion: 'En atención', atendida: 'Atendida', cancelada: 'Cancelada', no_asistio: 'No asistió' };

// RF-33: médicos (sin read_all) solo ven sus citas
const ownOnly = req => !can(req.user, 'agenda.read_all');
const ownProfIds = async req => (await db().professionals.findMany({ where: { user_id: req.user.id }, select: { id: true } })).map(r => r.id);
const apptScope = (req, a = 'a') => `${orgScope(req, a)}${ownOnly(req) ? ` AND ${a}.professional_id IN (SELECT id FROM professionals WHERE user_id=${Number(req.user.id)})` : ''}`;

const APPT_SQL = `SELECT a.*, p.first_name||' '||p.last_name patient_name, p.doc_number patient_doc, p.phone patient_phone,
  u.full_name professional_name, s.name service_name, s.code service_code, b.name branch_name, r.name resource_name
  FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN professionals pr ON pr.id=a.professional_id JOIN users u ON u.id=pr.user_id
  JOIN services s ON s.id=a.service_id JOIN branches b ON b.id=a.branch_id LEFT JOIN resources r ON r.id=a.resource_id`;

async function loadAppt(req, id) {
  const a = await get(`${APPT_SQL} WHERE a.id=? AND ${apptScope(req)}`, idOf(id));
  if (!a) fail(404, 'Cita no encontrada');
  return a;
}
const history = (appointment_id, user_id, action, from, to, reason) => db().appointment_history.create({ data: {
  appointment_id, ts: localNow(), user_id, action, from_value: from ?? null, to_value: to ?? null, reason: reason ?? null } });

// ───────── Disponibilidad ─────────
const schedulesFor = (professional_id, date, branch_id) => db().schedules.findMany({ where: { professional_id, weekday: weekdayOf(date), valid_from: { lte: date },
  OR: [{ valid_to: null }, { valid_to: { gte: date } }], ...(branch_id && { branch_id: Number(branch_id) }) }, orderBy: { start_time: 'asc' } });
const profAbsence = (org_id, professional_id, start, end) => db().absences.findFirst({ where: { org_id, start_at: { lt: end }, end_at: { gt: start },
  OR: [{ professional_id }, { professional_id: null, resource_id: null }] } });
const used = (professional_id, start, end, exclude = 0) => db().appointments.count({ where: { professional_id, status: ACTIVE_ST,
  id: { not: exclude }, start_at: { lt: end }, end_at: { gt: start } } });

async function computeSlots(org_id, professional_id, date, duration, branch_id, exclude) {
  const now = localNow(), out = [];
  for (const s of await schedulesFor(professional_id, date, branch_id)) {
    const dur = duration || s.slot_minutes;
    for (let t = mins(s.start_time); t + dur <= mins(s.end_time); t += s.slot_minutes) {
      const start = `${date} ${hhmm(t)}`, end = addMin(start, dur);
      if (start < now || await profAbsence(org_id, professional_id, start, end)) continue;
      const n = await used(professional_id, start, end, exclude);
      if (n >= s.capacity) continue;
      out.push({ start_at: start, end_at: end, time: hhmm(t), branch_id: s.branch_id, capacity: s.capacity, used: n, schedule_id: s.id });
    }
  }
  return out;
}

// RF-27: valida horario, ausencia, cupo y recurso (con esterilización)
async function checkBooking(org_id, { professional_id, branch_id, start_at, end_at, resource_id }, exclude = 0) {
  const date = start_at.slice(0, 10);
  if (end_at.slice(0, 10) !== date) fail(409, 'La cita debe terminar el mismo día');
  const sch = (await schedulesFor(professional_id, date, branch_id))
    .find(s => s.start_time <= start_at.slice(11, 16) && s.end_time >= end_at.slice(11, 16));
  if (!sch) fail(409, 'Fuera del horario de atención del profesional en esa sucursal');
  const ab = await profAbsence(org_id, professional_id, start_at, end_at);
  if (ab) fail(409, `El profesional no está disponible (${ab.kind}${ab.note ? ': ' + ab.note : ''})`);
  if (await used(professional_id, start_at, end_at, exclude) >= sch.capacity) fail(409, 'No hay cupo disponible en esa franja');
  if (resource_id) {
    const r = await db().resources.findFirst({ where: { id: resource_id, org_id } });
    if (!r) fail(400, 'Recurso inválido');
    if (!r.active) fail(409, 'El recurso está inactivo');
    if (r.branch_id !== branch_id) fail(409, 'El recurso pertenece a otra sucursal');
    const rb = await db().absences.findFirst({ where: { resource_id, start_at: { lt: end_at }, end_at: { gt: start_at } } });
    if (rb) fail(409, `El recurso está bloqueado (${rb.kind})`);
    const ster = r.requires_sterilization ? r.sterilization_min : 0;
    const c = await db().appointments.findFirst({ where: { resource_id, status: ACTIVE_ST, id: { not: exclude },
      start_at: { lt: addMin(end_at, ster) }, end_at: { gt: addMin(start_at, -ster) } } });
    if (c) fail(409, `El recurso está ocupado (${c.start_at.slice(11)}–${c.end_at.slice(11)}${ster ? `, + ${ster} min de esterilización` : ''})`);
  }
  return sch;
}

async function checkOwnProfessional(req, professional_id) {
  if (ownOnly(req) && !(await ownProfIds(req)).includes(professional_id)) fail(403, 'Solo puede operar sus propias citas');
}

// ───────── Esquemas ─────────
const ApptIn = z.object({
  patient_id: zx.id, branch_id: zx.id, professional_id: zx.id, service_id: zx.id,
  resource_id: zx.id.nullish(), start_at: zx.datetime, end_at: zx.datetime.nullish(),
  modality: z.enum(['presencial', 'virtual']).default('presencial'),
  channel: z.enum(['recepcion', 'telefono', 'web']).default('recepcion'),
});
const SchedIn = z.object({
  professional_id: zx.id, branch_id: zx.id, weekday: z.coerce.number().int().min(0).max(6).optional(),
  weekdays: z.array(z.coerce.number().int().min(0).max(6)).optional(),
  start_time: zx.time, end_time: zx.time, slot_minutes: z.coerce.number().int().min(5).max(480),
  capacity: z.coerce.number().int().min(1).max(50), valid_from: zx.date, valid_to: zx.date.nullish().or(z.literal('')).transform(v => v || null),
});
const AbsIn = z.object({
  scope: z.enum(['organizacion', 'profesional', 'recurso']),
  professional_id: zx.id.nullish(), resource_id: zx.id.nullish(),
  kind: z.enum(['vacaciones', 'feriado', 'mantenimiento', 'licencia', 'otro']),
  start_at: zx.datetime, end_at: zx.datetime, note: zx.opt,
});
const ResIn = z.object({
  branch_id: zx.id, name: zx.str(), kind: z.enum(['consultorio', 'equipo']),
  requires_sterilization: zx.bool.default(false), sterilization_min: z.coerce.number().int().min(0).max(600).default(0),
});

const schedData = d => ({ professional_id: d.professional_id, branch_id: d.branch_id, start_time: d.start_time, end_time: d.end_time,
  slot_minutes: d.slot_minutes, capacity: d.capacity, valid_from: d.valid_from, valid_to: d.valid_to });
const resData = d => ({ branch_id: d.branch_id, name: d.name, kind: d.kind, requires_sterilization: d.requires_sterilization ? 1 : 0,
  sterilization_min: d.requires_sterilization ? d.sterilization_min : 0 });

export default async function (app) {
  // ───────── Catálogos para la agenda ─────────
  app.get('/api/agenda/meta', { preHandler: guard([...READ, 'agenda.config', 'resources.manage']) }, async req => {
    const ownIds = await ownProfIds(req), own = ownOnly(req) ? ownIds : null;
    const org = req.user.global ? {} : { org_id: req.user.org_id };
    const professionals = (await db().professionals.findMany({ where: org, select: { id: true, user_id: true, type: true, modality: true, active: true,
      user: { select: { full_name: true } }, branches: { select: { branch_id: true } } }, orderBy: { user: { full_name: 'asc' } } }))
      .map(({ user, branches, ...p }) => ({ ...p, full_name: user.full_name, branch_ids: branches.map(b => b.branch_id) }))
      .filter(p => !own || own.includes(p.id));
    return {
      today: localDate(), now: localNow(), own_only: !!own, own_professional_ids: ownIds,
      branches: await db().branches.findMany({ where: org, select: { id: true, name: true, is_main: true, active: true }, orderBy: [{ is_main: 'desc' }, { name: 'asc' }] }),
      professionals,
      services: await db().services.findMany({ where: { ...org, active: 1 }, select: { id: true, code: true, name: true, type: true, duration_min: true, active: true }, orderBy: { name: 'asc' } }),
      resources: await db().resources.findMany({ where: org, select: { id: true, branch_id: true, name: true, kind: true, requires_sterilization: true, sterilization_min: true, active: true }, orderBy: { name: 'asc' } }),
    };
  });

  // RF-27: franjas disponibles
  app.get('/api/agenda/slots', { preHandler: guard(READ) }, async req => {
    const q = parse(z.object({ professional_id: zx.id, date: zx.date, service_id: zx.id.optional(), branch_id: zx.id.optional(), exclude_id: zx.id.optional() }), req.query);
    const pr = await owned(req, 'professionals', q.professional_id);
    let dur = 0;
    if (q.service_id) dur = (await owned(req, 'services', q.service_id)).duration_min;
    return computeSlots(pr.org_id, pr.id, q.date, dur, q.branch_id, q.exclude_id || 0);
  });

  // ───────── Citas (RF-26..29, 33) ─────────
  app.get('/api/appointments', { preHandler: guard(READ) }, async req => {
    const q = parse(z.object({ from: zx.date.optional(), to: zx.date.optional(), branch_id: zx.id.optional(), professional_id: zx.id.optional(),
      patient_id: zx.id.optional(), status: z.enum(STATUS).optional() }), req.query);
    const w = [apptScope(req)], p = [];
    if (q.from) { w.push('a.start_at>=?'); p.push(q.from); }
    if (q.to) { w.push('a.start_at<?'); p.push(q.to + ' 99'); }
    for (const k of ['branch_id', 'professional_id', 'patient_id', 'status']) if (q[k]) { w.push(`a.${k}=?`); p.push(q[k]); }
    return all(`${APPT_SQL} WHERE ${w.join(' AND ')} ORDER BY a.start_at, u.full_name LIMIT 2000`, ...p);
  });

  app.get('/api/appointments/:id', { preHandler: guard(READ) }, async req => {
    const a = await loadAppt(req, req.params.id);
    a.history = await all(`SELECT h.*, u.full_name user_name FROM appointment_history h LEFT JOIN users u ON u.id=h.user_id
      WHERE h.appointment_id=? ORDER BY h.id`, a.id);
    a.transitions = NEXT[a.status];
    await audit(req, { area: 'agenda', action: 'ver_cita', patient_id: a.patient_id, detail: { id: a.id } });
    return a;
  });

  app.post('/api/appointments', { preHandler: guard('agenda.write') }, async req => {
    const d = parse(ApptIn, req.body);
    const org = req.user.org_id;
    const pat = await owned(req, 'patients', d.patient_id), pr = await owned(req, 'professionals', d.professional_id);
    const sv = await owned(req, 'services', d.service_id); await owned(req, 'branches', d.branch_id);
    if (!pr.active) fail(409, 'El profesional está inactivo');
    await checkOwnProfessional(req, pr.id);
    const end = d.end_at || addMin(d.start_at, sv.duration_min);
    if (end <= d.start_at) fail(400, 'La hora de fin debe ser posterior al inicio');
    const b = { ...d, end_at: end };
    // ponytail: el cupo se valida dentro de la transacción sin bloquear filas; con mucha concurrencia, usar SERIALIZABLE o un candado por profesional
    const id = await tx(async () => {
      await checkBooking(pr.org_id, b);
      const { id } = await db().appointments.create({ data: { org_id: pat.org_id ?? org, patient_id: d.patient_id, branch_id: d.branch_id, professional_id: d.professional_id,
        service_id: d.service_id, resource_id: d.resource_id ?? null, start_at: d.start_at, end_at: end, modality: d.modality, channel: d.channel,
        created_by: req.user.id, created_at: localNow() } });
      await history(id, req.user.id, 'creada', null, `${d.start_at} · agendada`);
      return id;
    });
    const a = await loadAppt(req, id);
    await audit(req, { area: 'agenda', action: 'agendar', patient_id: a.patient_id, detail: { id, start_at: a.start_at, professional_id: a.professional_id } });
    return { id };
  });

  // RF-28: cambio de estado
  app.patch('/api/appointments/:id/status', { preHandler: guard('agenda.write') }, async req => {
    const d = parse(z.object({ status: z.enum(STATUS), reason: zx.opt }), req.body);
    const a = await loadAppt(req, req.params.id);
    await checkOwnProfessional(req, a.professional_id);
    if (a.status === d.status) fail(400, 'La cita ya tiene ese estado');
    if (!NEXT[a.status].includes(d.status)) fail(409, `No se puede pasar de "${LABEL[a.status]}" a "${LABEL[d.status]}"`);
    if (['cancelada', 'no_asistio'].includes(d.status) && !d.reason) fail(400, 'El motivo es obligatorio');
    await tx(async () => {
      await db().appointments.update({ where: { id: a.id }, data: { status: d.status, status_reason: d.reason ?? a.status_reason } });
      await history(a.id, req.user.id, 'estado', a.status, d.status, d.reason);
    });
    await audit(req, { area: 'agenda', action: 'cambiar_estado', patient_id: a.patient_id, detail: { id: a.id, from: a.status, to: d.status, reason: d.reason } });
    return { ok: true, status: d.status };
  });

  // RF-29: reprogramar conservando historial
  app.post('/api/appointments/:id/reschedule', { preHandler: guard('agenda.write') }, async req => {
    const d = parse(z.object({ start_at: zx.datetime, professional_id: zx.id.optional(), branch_id: zx.id.optional(),
      resource_id: zx.id.nullish(), reason: zx.opt }), req.body);
    const a = await loadAppt(req, req.params.id);
    await checkOwnProfessional(req, a.professional_id);
    if (!['agendada', 'confirmada', 'en_espera'].includes(a.status)) fail(409, `Una cita "${LABEL[a.status]}" no se puede reprogramar`);
    const professional_id = d.professional_id ?? a.professional_id, branch_id = d.branch_id ?? a.branch_id;
    if (d.professional_id) { const pr = await owned(req, 'professionals', professional_id); if (!pr.active) fail(409, 'El profesional está inactivo'); await checkOwnProfessional(req, professional_id); }
    if (d.branch_id) await owned(req, 'branches', branch_id);
    const dur = (toMs(a.end_at) - toMs(a.start_at)) / 60000;
    const b = { professional_id, branch_id, start_at: d.start_at, end_at: addMin(d.start_at, dur),
      resource_id: d.resource_id === undefined ? a.resource_id : d.resource_id };
    if (b.start_at === a.start_at && professional_id === a.professional_id) fail(400, 'Elija una fecha u hora distinta');
    await tx(async () => {
      await checkBooking(a.org_id, b, a.id);
      await db().appointments.update({ where: { id: a.id }, data: { start_at: b.start_at, end_at: b.end_at, professional_id, branch_id, resource_id: b.resource_id ?? null,
        status: a.status === 'en_espera' ? 'agendada' : a.status } });
      const who = async id => (await db().professionals.findUnique({ where: { id }, select: { user: { select: { full_name: true } } } })).user.full_name;
      await history(a.id, req.user.id, 'reprogramada', `${a.start_at}${professional_id !== a.professional_id ? ' · ' + a.professional_name : ''}`,
        `${b.start_at}${professional_id !== a.professional_id ? ' · ' + await who(professional_id) : ''}`, d.reason);
    });
    const n = await loadAppt(req, a.id);
    await audit(req, { area: 'agenda', action: 'reprogramar', patient_id: a.patient_id, detail: { id: a.id, from: a.start_at, to: b.start_at } });
    return { ok: true, start_at: n.start_at, end_at: n.end_at };
  });

  // ───────── Horarios (RF-30) ─────────
  app.get('/api/schedules', { preHandler: guard([...READ, 'agenda.config']) }, async req => {
    const own = ownOnly(req) && !can(req.user, 'agenda.config');
    return all(`SELECT s.*, u.full_name professional_name, b.name branch_name FROM schedules s JOIN professionals pr ON pr.id=s.professional_id
      JOIN users u ON u.id=pr.user_id JOIN branches b ON b.id=s.branch_id WHERE ${orgScope(req, 'pr')}
      ${own ? `AND pr.user_id=${Number(req.user.id)}` : ''} ${req.query.professional_id ? `AND s.professional_id=${Number(req.query.professional_id)}` : ''}
      ORDER BY u.full_name, s.weekday, s.start_time`);
  });
  const schedCheck = async (req, d) => {
    await owned(req, 'professionals', d.professional_id); await owned(req, 'branches', d.branch_id);
    if (d.end_time <= d.start_time) fail(400, 'La hora de fin debe ser posterior a la de inicio');
    if (mins(d.end_time) - mins(d.start_time) < d.slot_minutes) fail(400, 'La duración de la cita excede el bloque horario');
    if (d.valid_to && d.valid_to < d.valid_from) fail(400, 'La vigencia final es anterior a la inicial');
  };
  const schedOverlap = (d, wd, exclude = 0) => db().schedules.findFirst({ where: { professional_id: d.professional_id, weekday: wd, id: { not: exclude },
    start_time: { lt: d.end_time }, end_time: { gt: d.start_time }, OR: [{ valid_to: null }, { valid_to: { gte: d.valid_from } }],
    ...(d.valid_to && { valid_from: { lte: d.valid_to } }) } });
  app.post('/api/schedules', { preHandler: guard('agenda.config') }, async req => {
    const d = parse(SchedIn, req.body);
    await schedCheck(req, d);
    const days = [...new Set(d.weekdays?.length ? d.weekdays : d.weekday != null ? [d.weekday] : [])];
    if (!days.length) fail(400, 'Seleccione al menos un día');
    const ids = await tx(async () => {
      const ids = [];
      for (const wd of days) {
        if (await schedOverlap(d, wd)) fail(409, 'Se superpone con otro horario vigente del profesional');
        ids.push((await db().schedules.create({ data: { ...schedData(d), weekday: wd } })).id);
      }
      return ids;
    });
    await audit(req, { area: 'agenda', action: 'crear_horario', detail: { ids, ...d } });
    return { ids };
  });
  const loadSched = async (req, id) => {
    const s = await get('SELECT s.*, pr.org_id FROM schedules s JOIN professionals pr ON pr.id=s.professional_id WHERE s.id=?', idOf(id));
    if (!s || (!req.user.global && s.org_id !== req.user.org_id)) fail(404, 'Horario no encontrado');
    return s;
  };
  app.put('/api/schedules/:id', { preHandler: guard('agenda.config') }, async req => {
    const s = await loadSched(req, req.params.id);
    const d = parse(SchedIn, req.body);
    await schedCheck(req, d);
    const wd = d.weekday ?? d.weekdays?.[0] ?? s.weekday;
    if (await schedOverlap(d, wd, s.id)) fail(409, 'Se superpone con otro horario vigente del profesional');
    await db().schedules.update({ where: { id: s.id }, data: { ...schedData(d), weekday: wd } });
    await audit(req, { area: 'agenda', action: 'editar_horario', detail: { id: s.id, ...d } });
    return { ok: true };
  });
  app.delete('/api/schedules/:id', { preHandler: guard('agenda.config') }, async req => {
    const s = await loadSched(req, req.params.id);
    await db().schedules.delete({ where: { id: s.id } });
    await audit(req, { area: 'agenda', action: 'eliminar_horario', detail: { id: s.id, professional_id: s.professional_id, weekday: s.weekday } });
    return { ok: true };
  });

  // ───────── Ausencias y bloqueos (RF-31) ─────────
  app.get('/api/absences', { preHandler: guard([...READ, 'agenda.config', 'resources.manage']) }, async req => {
    const q = parse(z.object({ from: zx.date.optional(), to: zx.date.optional() }), req.query);
    const w = [orgScope(req, 'x')], p = [];
    if (q.from) { w.push('x.end_at>?'); p.push(q.from); }
    if (q.to) { w.push('x.start_at<?'); p.push(q.to + ' 99'); }
    return all(`SELECT x.*, u.full_name professional_name, r.name resource_name FROM absences x LEFT JOIN professionals pr ON pr.id=x.professional_id
      LEFT JOIN users u ON u.id=pr.user_id LEFT JOIN resources r ON r.id=x.resource_id WHERE ${w.join(' AND ')} ORDER BY x.start_at DESC LIMIT 500`, ...p);
  });
  const absData = async (req, d) => {
    if (d.end_at <= d.start_at) fail(400, 'El fin debe ser posterior al inicio');
    const professional_id = d.scope === 'profesional' ? d.professional_id : null, resource_id = d.scope === 'recurso' ? d.resource_id : null;
    if (d.scope === 'profesional' && !professional_id) fail(400, 'Seleccione el profesional');
    if (d.scope === 'recurso' && !resource_id) fail(400, 'Seleccione el recurso');
    if (professional_id) await owned(req, 'professionals', professional_id);
    if (resource_id) await owned(req, 'resources', resource_id);
    return { professional_id, resource_id, kind: d.kind, start_at: d.start_at, end_at: d.end_at, note: d.note };
  };
  app.post('/api/absences', { preHandler: guard('agenda.config') }, async req => {
    const d = parse(AbsIn, req.body);
    const v = await absData(req, d);
    const { id } = await db().absences.create({ data: { org_id: req.user.org_id, ...v } });
    const who = v.professional_id ? { professional_id: v.professional_id } : v.resource_id ? { resource_id: v.resource_id } : {};   // ninguno = toda la organización
    const affected = await db().appointments.count({ where: { org_id: req.user.org_id, status: ACTIVE_ST, start_at: { lt: d.end_at }, end_at: { gt: d.start_at }, ...who } });
    await audit(req, { area: 'agenda', action: 'crear_bloqueo', detail: { id, ...d } });
    return { id, affected };
  });
  app.put('/api/absences/:id', { preHandler: guard('agenda.config') }, async req => {
    const x = await owned(req, 'absences', req.params.id);
    const v = await absData(req, parse(AbsIn, req.body));
    await db().absences.update({ where: { id: x.id }, data: v });
    await audit(req, { area: 'agenda', action: 'editar_bloqueo', detail: { id: x.id } });
    return { ok: true };
  });
  app.delete('/api/absences/:id', { preHandler: guard('agenda.config') }, async req => {
    const x = await owned(req, 'absences', req.params.id);
    await db().absences.delete({ where: { id: x.id } });
    await audit(req, { area: 'agenda', action: 'eliminar_bloqueo', detail: { id: x.id, kind: x.kind, start_at: x.start_at } });
    return { ok: true };
  });

  // ───────── Recursos físicos (RF-32) ─────────
  app.get('/api/resources', { preHandler: guard([...READ, 'agenda.write', 'agenda.config', 'resources.manage']) }, async req =>
    all(`SELECT r.*, b.name branch_name FROM resources r JOIN branches b ON b.id=r.branch_id WHERE ${orgScope(req, 'r')}
      ${req.query.active ? 'AND r.active=1' : ''} ORDER BY b.name, r.kind, r.name`));
  app.post('/api/resources', { preHandler: guard('resources.manage') }, async req => {
    const d = parse(ResIn, req.body);
    await owned(req, 'branches', d.branch_id);
    const { id } = await db().resources.create({ data: { org_id: req.user.org_id, ...resData(d) } });
    await audit(req, { area: 'agenda', action: 'crear_recurso', detail: { id, ...d } });
    return { id };
  });
  app.put('/api/resources/:id', { preHandler: guard('resources.manage') }, async req => {
    const r = await owned(req, 'resources', req.params.id);
    const d = parse(ResIn, req.body);
    await owned(req, 'branches', d.branch_id);
    await db().resources.update({ where: { id: r.id }, data: resData(d) });
    await audit(req, { area: 'agenda', action: 'editar_recurso', detail: { id: r.id, ...d } });
    return { ok: true };
  });
  app.patch('/api/resources/:id/active', { preHandler: guard('resources.manage') }, async req => {
    const r = await owned(req, 'resources', req.params.id);
    const { active } = parse(z.object({ active: zx.bool }), req.body);
    await db().resources.update({ where: { id: r.id }, data: { active: active ? 1 : 0 } });
    await audit(req, { area: 'agenda', action: active ? 'activar_recurso' : 'desactivar_recurso', detail: { id: r.id, name: r.name } });
    return { ok: true };
  });
}

// ───────── Datos demo ─────────
if (isFresh) await tx(async () => {
  const q = db();
  await q.schedules.createMany({ data: [1, 2].flatMap(professional_id => [1, 2, 3, 4, 5].flatMap(weekday => [['08:00', '12:00'], ['14:00', '18:00']]
    .map(([start_time, end_time]) => ({ professional_id, branch_id: 1, weekday, start_time, end_time, slot_minutes: 30, capacity: 1, valid_from: '2024-01-01' })))) });
  const d0 = localDate(), d1 = localDate(new Date(Date.now() + 86400000));
  const rows = [
    // fecha, hora, profesional, paciente, prestación, estado, recurso, motivo
    [d0, '08:00', 1, 1, 1, 'atendida', 1],
    [d0, '08:30', 1, 2, 2, 'en_atencion', 1],
    [d0, '09:00', 1, 3, 1, 'en_espera', 1],
    [d0, '10:00', 2, 1, 1, 'confirmada', 2],
    [d0, '10:30', 2, 2, 1, 'no_asistio', null, 'No se presentó ni avisó'],
    [d0, '15:00', 2, 3, 2, 'agendada', null],
    [d1, '08:30', 1, 2, 1, 'confirmada', null],
    [d1, '09:00', 2, 3, 2, 'cancelada', null, 'Paciente de viaje'],
    [d1, '14:30', 1, 1, 2, 'agendada', 4],
  ];
  const dur = { 1: 20, 2: 30 }, reception = (await q.users.findUnique({ where: { username: 'juan.claros' } })).id;
  for (const [i, [d, t, prof, pat, sv, st, res, reason]] of rows.entries()) {
    const start = `${d} ${t}`, h = { ts: localNow(), user_id: reception };
    await q.appointments.create({ data: { org_id: 1, patient_id: pat, branch_id: 1, professional_id: prof, service_id: sv, resource_id: res, start_at: start,
      end_at: addMin(start, dur[sv]), modality: 'presencial', channel: ['recepcion', 'telefono', 'web'][i % 3], status: st, status_reason: reason ?? null,
      created_by: reception, created_at: localNow(), history: { create: [{ ...h, action: 'creada', to_value: `${start} · agendada` },
        ...(st !== 'agendada' ? [{ ...h, action: 'estado', from_value: 'agendada', to_value: st, reason: reason ?? null }] : [])] } } });
  }
  await q.absences.create({ data: { org_id: 1, resource_id: 3, kind: 'mantenimiento', start_at: `${d1} 08:00`, end_at: `${d1} 12:00`, note: 'Mantenimiento preventivo autoclave' } });
});
