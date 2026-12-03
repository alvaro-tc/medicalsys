// Profesionales: registro vinculado a cuenta de usuario, especialidades y centros (RF-42, RF-43)
import { all, get, db, tx } from '../db.js';
import { guard, audit, fail, parse, z, zx, orgScope, owned, today } from '../core.js';

const LIST_SQL = `SELECT pr.id, pr.user_id, pr.org_id, u.full_name, u.email, pr.license_number, pr.type, pr.modality, pr.active,
  (SELECT string_agg(s.name, ', ') FROM professional_specialties ps JOIN specialties s ON s.id=ps.specialty_id WHERE ps.professional_id=pr.id) specialties,
  (SELECT string_agg(b.name, ', ') FROM professional_branches pb JOIN branches b ON b.id=pb.branch_id WHERE pb.professional_id=pr.id) branches
  FROM professionals pr JOIN users u ON u.id=pr.user_id`;

const Body = z.object({
  license_number: zx.str(), type: z.enum(['medico', 'enfermeria', 'laboratorio', 'otro']),
  modality: z.enum(['presencial', 'virtual', 'mixta']).default('presencial'),
  specialty_ids: z.array(zx.id).default([]), branch_ids: z.array(zx.id).min(1, 'seleccione al menos una sucursal'),
});

async function saveLinks(orgId, id, d) {
  const specialty_ids = [...new Set(d.specialty_ids)], branch_ids = [...new Set(d.branch_ids)];
  if (await db().specialties.count({ where: { id: { in: specialty_ids } } }) !== specialty_ids.length) fail(400, 'Especialidad inválida');
  if (await db().branches.count({ where: { id: { in: branch_ids }, org_id: orgId } }) !== branch_ids.length) fail(400, 'Sucursal inválida');
  await db().professionals.update({ where: { id }, data: {
    specialties: { deleteMany: {}, create: specialty_ids.map(specialty_id => ({ specialty_id })) },
    branches: { deleteMany: {}, create: branch_ids.map(branch_id => ({ branch_id })) } } });
}

export default async function (app) {
  // Compartido: lista para cualquier usuario autenticado. ?active=1&specialty=&branch_id=&q=
  app.get('/api/professionals', async req => {
    const w = [orgScope(req, 'pr')], p = [];
    if (req.query.active === '1') w.push('pr.active=1');
    if (req.query.specialty) { w.push(`EXISTS (SELECT 1 FROM professional_specialties ps JOIN specialties s ON s.id=ps.specialty_id WHERE ps.professional_id=pr.id AND (s.name=? OR s.id=?))`); p.push(String(req.query.specialty), Number(req.query.specialty) || 0); }
    if (req.query.branch_id) { w.push('EXISTS (SELECT 1 FROM professional_branches pb WHERE pb.professional_id=pr.id AND pb.branch_id=?)'); p.push(Number(req.query.branch_id)); }
    if (req.query.q) { w.push('(u.full_name ILIKE ? OR pr.license_number ILIKE ?)'); p.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    return all(`${LIST_SQL} WHERE ${w.join(' AND ')} ORDER BY u.full_name`, ...p);
  });

  app.get('/api/specialties', async () => db().specialties.findMany({ orderBy: { name: 'asc' } }));

  app.post('/api/specialties', { preHandler: guard('professionals.manage') }, async req => {
    const { name } = parse(z.object({ name: zx.str(3) }), req.body);
    const { id } = await db().specialties.create({ data: { name } });
    await audit(req, { area: 'profesionales', action: 'crear_especialidad', detail: { id, name } });
    return { id };
  });

  // Cuentas de la organización sin ficha de profesional (para vincular)
  app.get('/api/professionals/candidates', { preHandler: guard('professionals.manage') }, async req =>
    all(`SELECT u.id, u.full_name, u.username, u.email FROM users u WHERE ${orgScope(req, 'u')} AND u.active=1 AND u.patient_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM professionals pr WHERE pr.user_id=u.id) ORDER BY u.full_name`));

  app.get('/api/professionals/:id', { preHandler: guard('professionals.read') }, async req => {
    const pr = await owned(req, 'professionals', Number(req.params.id));
    const row = await get(`${LIST_SQL} WHERE pr.id=?`, pr.id);
    row.username = (await db().users.findUnique({ where: { id: pr.user_id }, select: { username: true } }))?.username;
    row.specialty_list = await all('SELECT s.id, s.name FROM professional_specialties ps JOIN specialties s ON s.id=ps.specialty_id WHERE ps.professional_id=? ORDER BY s.name', pr.id);
    row.branch_list = await all('SELECT b.id, b.name, b.address, b.phone, b.is_main FROM professional_branches pb JOIN branches b ON b.id=pb.branch_id WHERE pb.professional_id=? ORDER BY b.is_main DESC, b.name', pr.id);
    row.schedules = await all(`SELECT s.weekday, s.start_time, s.end_time, b.name branch_name FROM schedules s JOIN branches b ON b.id=s.branch_id
      WHERE s.professional_id=? AND (s.valid_to IS NULL OR s.valid_to >= ?) ORDER BY s.weekday, s.start_time`, pr.id, today());
    row.stats = {
      encounters: await db().encounters.count({ where: { professional_id: pr.id } }),
      open_encounters: await db().encounters.count({ where: { professional_id: pr.id, status: 'abierto' } }),
      upcoming_appointments: await db().appointments.count({ where: { professional_id: pr.id, start_at: { gte: today() }, status: { notIn: ['cancelada', 'no_asistio'] } } }),
    };
    return row;
  });

  app.post('/api/professionals', { preHandler: guard('professionals.manage') }, async req => {
    const d = parse(Body.extend({ user_id: zx.id }), req.body);
    const u = await db().users.findUnique({ where: { id: d.user_id }, select: { id: true, org_id: true, patient_id: true } });
    if (!u || (!req.user.global && u.org_id !== req.user.org_id)) fail(404, 'Usuario no encontrado');
    if (u.patient_id) fail(400, 'Una cuenta de paciente no puede ser profesional');
    if (await db().professionals.findUnique({ where: { user_id: u.id } })) fail(409, 'Ese usuario ya tiene ficha de profesional');
    const id = await tx(async () => {
      const { id } = await db().professionals.create({ data: { org_id: u.org_id, user_id: u.id, license_number: d.license_number, type: d.type, modality: d.modality } });
      await saveLinks(u.org_id, id, d);
      return id;
    });
    await audit(req, { area: 'profesionales', action: 'registrar_profesional', detail: { id, user_id: u.id, license: d.license_number } });
    return { id };
  });

  app.put('/api/professionals/:id', { preHandler: guard('professionals.manage') }, async req => {
    const pr = await owned(req, 'professionals', Number(req.params.id));
    const d = parse(Body.extend({ active: zx.bool.default(true) }), req.body);
    await tx(async () => {
      await db().professionals.update({ where: { id: pr.id }, data: { license_number: d.license_number, type: d.type, modality: d.modality, active: d.active ? 1 : 0 } });
      await saveLinks(pr.org_id, pr.id, d);
    });
    await audit(req, { area: 'profesionales', action: 'editar_profesional', detail: { id: pr.id, active: d.active } });
    return { ok: true };
  });
}
