// Organización y plataforma: RF-10 (organización), RF-11 (sucursales), RF-12 (tarifario), RF-13 (plan y consumo),
// administración de plataforma (organizaciones y planes).
import { all, get, db, tx } from '../db.js';
import { guard, audit, fail, parse, z, zx, orgScope, owned, today } from '../core.js';

const TIMEZONES = new Set(Intl.supportedValuesOf('timeZone'));
const SERVICE_TYPES = ['consulta', 'procedimiento', 'estudio', 'otro'];
const tz = z.string().trim().refine(v => TIMEZONES.has(v), 'zona horaria inválida');
const bool = zx.bool.optional().default(false);

// Organización objetivo: la propia, o ?org_id / body.org_id si el usuario es global.
const targetOrg = async (req, explicit) => {
  const id = req.user.global && explicit ? Number(explicit) : req.user.org_id;
  if (!id) fail(400, 'Seleccione una organización');   // personal de plataforma: no pertenece a ninguna
  if (!await db().organizations.findUnique({ where: { id } })) fail(404, 'Organización no encontrada');
  return id;
};

// Consumo de cada límite del plan (RF-13)
export async function usage(orgId) {
  const o = await get(`SELECT o.*, p.name plan_name, p.max_users, p.max_branches, p.max_storage_mb
    FROM organizations o JOIN plans p ON p.id=o.plan_id WHERE o.id=?`, orgId);
  if (!o) fail(404, 'Organización no encontrada');
  const active = model => db()[model].count({ where: { org_id: orgId, active: 1 } });
  const status = !o.active ? 'cancelada' : o.plan_until && o.plan_until < today() ? 'vencida' : 'vigente';
  return {
    org: { id: o.id, legal_name: o.legal_name, trade_name: o.trade_name, email: o.email, timezone: o.timezone, active: o.active, plan_id: o.plan_id },
    subscription: { status, active: status === 'vigente', until: o.plan_until },
    plan: { id: o.plan_id, name: o.plan_name, max_users: o.max_users, max_branches: o.max_branches, max_storage_mb: o.max_storage_mb },
    usage: [
      { key: 'users', label: 'Usuarios activos', used: await active('users'), max: o.max_users, unit: '' },
      { key: 'branches', label: 'Sucursales activas', used: await active('branches'), max: o.max_branches, unit: '' },
      { key: 'storage', label: 'Almacenamiento', used: o.storage_used_mb, max: o.max_storage_mb, unit: 'MB' },
    ],
  };
}

const checkBranchLimit = async orgId => {
  const { plan: { max_branches } } = await db().organizations.findUnique({ where: { id: orgId }, select: { plan: { select: { max_branches: true } } } });
  if (await db().branches.count({ where: { org_id: orgId, active: 1 } }) >= max_branches) fail(409, `El plan contratado permite hasta ${max_branches} sucursales activas`);
};
// Transfiere la casa matriz (índice único: primero quitar, luego poner)
const setMain = async (orgId, branchId) => {
  await db().branches.updateMany({ where: { org_id: orgId, is_main: 1, id: { not: branchId } }, data: { is_main: 0 } });
  await db().branches.update({ where: { id: branchId }, data: { is_main: 1, active: 1 } });
};

const Branch = z.object({ name: zx.str(), address: zx.opt, phone: zx.opt, is_main: bool, org_id: zx.id.optional() });
const Service = z.object({
  code: zx.str().transform(s => s.toUpperCase()).pipe(z.string().max(20, 'máximo 20 caracteres')),
  name: zx.str(),
  type: z.enum(SERVICE_TYPES, { message: 'tipo inválido' }),
  specialty: zx.opt,
  duration_min: z.coerce.number().int().min(1, 'mínimo 1 minuto').max(600),
  price_bob: z.coerce.number().min(0, 'no puede ser negativo'),
  requires_consent: bool,
  active: zx.bool.optional().default(true),
  org_id: zx.id.optional(),
});
const serviceData = d => ({ code: d.code, name: d.name, type: d.type, specialty: d.specialty, duration_min: d.duration_min, price_bob: d.price_bob,
  requires_consent: d.requires_consent ? 1 : 0, active: d.active ? 1 : 0 });
const OrgData = z.object({ legal_name: zx.str(), trade_name: zx.str(), email: z.string().trim().email('correo inválido').nullish().or(z.literal('').transform(() => null)), timezone: tz });
const Active = z.object({ active: zx.bool });

export default async function (app) {
  // ───────── Organización (RF-10) ─────────
  app.get('/api/org', { preHandler: guard(['org.manage', 'org.plan']) }, async req =>
    get('SELECT o.id,o.legal_name,o.trade_name,o.email,o.timezone,o.active,o.plan_id,p.name plan_name FROM organizations o JOIN plans p ON p.id=o.plan_id WHERE o.id=?', await targetOrg(req, req.query.org_id)));

  app.get('/api/timezones', async () => [...TIMEZONES]);

  app.put('/api/org', { preHandler: guard('org.manage') }, async req => {
    const d = parse(OrgData, req.body);
    const id = await targetOrg(req, req.query.org_id);
    await db().organizations.update({ where: { id }, data: { ...d, email: d.email ?? null } });
    await audit(req, { area: 'organizacion', action: 'editar', detail: { org_id: id, ...d } });
    return { ok: true };
  });

  // ───────── Sucursales (RF-11) ─────────
  app.get('/api/branches', async req => {
    const org = req.user.global && req.query.org_id ? `b.org_id = ${Number(req.query.org_id)}` : orgScope(req, 'b');
    const act = req.query.active === '1' ? ' AND b.active=1' : '';
    return all(`SELECT b.id,b.org_id,b.name,b.address,b.phone,b.is_main,b.active FROM branches b WHERE ${org}${act} ORDER BY b.org_id, b.is_main DESC, b.name`);
  });

  app.post('/api/branches', { preHandler: guard('org.manage') }, async req => {
    const d = parse(Branch, req.body);
    const orgId = await targetOrg(req, d.org_id);
    const id = await tx(async () => {
      await checkBranchLimit(orgId);
      const { id } = await db().branches.create({ data: { org_id: orgId, name: d.name, address: d.address, phone: d.phone } });
      if (d.is_main || !await db().branches.findFirst({ where: { org_id: orgId, is_main: 1 } })) await setMain(orgId, id);
      return id;
    });
    await audit(req, { area: 'sucursales', action: 'crear', detail: { id, org_id: orgId, name: d.name, is_main: d.is_main } });
    return { id };
  });

  app.put('/api/branches/:id', { preHandler: guard('org.manage') }, async req => {
    const b = await owned(req, 'branches', parse(zx.id, req.params.id));
    const d = parse(Branch, req.body);
    if (b.is_main && !d.is_main) fail(400, 'Para cambiar la casa matriz, marque otra sucursal como casa matriz');
    await tx(async () => {
      await db().branches.update({ where: { id: b.id }, data: { name: d.name, address: d.address, phone: d.phone } });
      if (d.is_main && !b.is_main) {
        if (!b.active) await checkBranchLimit(b.org_id);
        await setMain(b.org_id, b.id);
      }
    });
    await audit(req, { area: 'sucursales', action: d.is_main && !b.is_main ? 'cambiar_matriz' : 'editar', detail: { id: b.id, org_id: b.org_id, name: d.name } });
    return { ok: true };
  });

  app.patch('/api/branches/:id', { preHandler: guard('org.manage') }, async req => {
    const b = await owned(req, 'branches', parse(zx.id, req.params.id));
    const { active } = parse(Active, req.body);
    if (!active && b.is_main) fail(400, 'No se puede desactivar la casa matriz');
    if (active && !b.active) await checkBranchLimit(b.org_id);
    await db().branches.update({ where: { id: b.id }, data: { active: active ? 1 : 0 } });
    await audit(req, { area: 'sucursales', action: active ? 'activar' : 'desactivar', detail: { id: b.id, org_id: b.org_id, name: b.name } });
    return { ok: true };
  });

  // ───────── Tarifario (RF-12) ─────────
  app.get('/api/services', async req => {
    const org = req.user.global && req.query.org_id ? `s.org_id = ${Number(req.query.org_id)}` : orgScope(req, 's');
    const where = [org], p = [];
    if (req.query.active === '1') where.push('s.active=1');
    if (req.query.active === '0') where.push('s.active=0');
    if (req.query.type) { where.push('s.type=?'); p.push(String(req.query.type)); }
    const q = String(req.query.q || '').trim();
    if (q) { where.push('(s.code ILIKE ? OR s.name ILIKE ? OR s.specialty ILIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    return all(`SELECT s.id,s.org_id,s.code,s.name,s.type,s.specialty,s.duration_min,s.price_bob,s.requires_consent,s.active
      FROM services s WHERE ${where.join(' AND ')} ORDER BY s.code`, ...p);
  });

  app.post('/api/services', { preHandler: guard('agenda.config') }, async req => {
    const d = parse(Service, req.body);
    const orgId = await targetOrg(req, d.org_id);
    if (await db().services.findFirst({ where: { org_id: orgId, code: d.code } })) fail(409, `Ya existe una prestación con el código ${d.code}`);
    const { id } = await db().services.create({ data: { ...serviceData(d), org_id: orgId } });
    await audit(req, { area: 'tarifario', action: 'crear', detail: { id, code: d.code, price_bob: d.price_bob } });
    return { id };
  });

  app.put('/api/services/:id', { preHandler: guard('agenda.config') }, async req => {
    const s = await owned(req, 'services', parse(zx.id, req.params.id));
    const d = parse(Service, req.body);
    if (await db().services.findFirst({ where: { org_id: s.org_id, code: d.code, id: { not: s.id } } })) fail(409, `Ya existe una prestación con el código ${d.code}`);
    await db().services.update({ where: { id: s.id }, data: serviceData(d) });
    await audit(req, { area: 'tarifario', action: 'editar', detail: { id: s.id, code: d.code, price_before: s.price_bob, price_bob: d.price_bob } });
    return { ok: true };
  });

  app.patch('/api/services/:id', { preHandler: guard('agenda.config') }, async req => {
    const s = await owned(req, 'services', parse(zx.id, req.params.id));
    const { active } = parse(Active, req.body);
    await db().services.update({ where: { id: s.id }, data: { active: active ? 1 : 0 } });
    await audit(req, { area: 'tarifario', action: active ? 'activar' : 'desactivar', detail: { id: s.id, code: s.code } });
    return { ok: true };
  });

  // ───────── Plan y consumo (RF-13) ─────────
  app.get('/api/plan', { preHandler: guard('org.plan') }, async req => usage(await targetOrg(req, req.query.org_id)));

  // ───────── Plataforma ─────────
  app.get('/api/platform/plans', { preHandler: guard(['platform.orgs', 'org.tariff']) }, async () =>
    all('SELECT p.*, (SELECT COUNT(*) FROM organizations o WHERE o.plan_id=p.id) orgs FROM plans p ORDER BY p.id'));

  // Planes de suscripción: solo el administrador de plataforma los crea y edita.
  const PlanData = z.object({ name: zx.str(), max_users: z.coerce.number().int().min(1, 'mínimo 1'), max_branches: z.coerce.number().int().min(1, 'mínimo 1'),
    max_storage_mb: z.coerce.number().int().min(1, 'mínimo 1'), price_bob: z.coerce.number().min(0, 'no puede ser negativo').optional() });
  const sameName = (name, not) => db().plans.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, ...(not ? { id: { not } } : {}) } });

  app.post('/api/platform/plans', { preHandler: guard('platform.orgs') }, async req => {
    const d = parse(PlanData, req.body);
    if (await sameName(d.name)) fail(409, `Ya existe el plan ${d.name}`);
    const { id } = await db().plans.create({ data: d });
    await audit(req, { area: 'plataforma', action: 'crear_plan', detail: { id, ...d } });
    return { id };
  });

  app.put('/api/platform/plans/:id', { preHandler: guard('platform.orgs') }, async req => {
    const plan = await db().plans.findUnique({ where: { id: parse(zx.id, req.params.id) } }) || fail(404, 'Plan no encontrado');
    const d = parse(PlanData, req.body);
    if (await sameName(d.name, plan.id)) fail(409, `Ya existe el plan ${d.name}`);
    // No se pueden bajar los límites por debajo del consumo de alguna organización suscrita
    for (const o of await db().organizations.findMany({ where: { plan_id: plan.id }, select: { id: true } })) {
      const u = await usage(o.id);
      const over = u.usage.filter(x => x.used > d[x.key === 'storage' ? 'max_storage_mb' : `max_${x.key}`]);
      if (over.length) fail(409, `${u.org.trade_name} supera los nuevos límites en: ${over.map(x => x.label.toLowerCase()).join(', ')}`);
    }
    await db().plans.update({ where: { id: plan.id }, data: d });
    await audit(req, { area: 'plataforma', action: 'editar_plan', detail: { id: plan.id, antes: plan, despues: d } });
    return { ok: true };
  });

  // Tarifario de la plataforma: precio mensual (Bs) de cada plan de suscripción
  app.put('/api/platform/plans/:id/price', { preHandler: guard('org.tariff') }, async req => {
    const plan = await db().plans.findUnique({ where: { id: parse(zx.id, req.params.id) } }) || fail(404, 'Plan no encontrado');
    const { price_bob } = parse(z.object({ price_bob: z.coerce.number().min(0, 'no puede ser negativo') }), req.body);
    await db().plans.update({ where: { id: plan.id }, data: { price_bob } });
    await audit(req, { area: 'tarifario', action: 'precio_plan', detail: { id: plan.id, plan: plan.name, price_before: plan.price_bob, price_bob } });
    return { ok: true };
  });

  // Nombres de organizaciones: el personal sin organización (OSI) elige a cuál pertenece cada cuenta nueva
  app.get('/api/orgs', { preHandler: guard('users.manage') }, async req =>
    db().organizations.findMany({ where: req.user.global ? {} : { id: req.user.org_id }, select: { id: true, trade_name: true }, orderBy: { trade_name: 'asc' } }));

  app.get('/api/platform/orgs', { preHandler: guard('platform.orgs') }, async () => {
    const out = [];
    for (const o of await db().organizations.findMany({ select: { id: true }, orderBy: { trade_name: 'asc' } })) out.push(await usage(o.id));
    return out;
  });

  // ───────── Suscripciones (solo el administrador de plataforma) ─────────
  // Vigente = activa (no cancelada) y con plan_until no vencido. Sin suscripción vigente nadie de la organización usa el sistema.
  const Until = zx.date.refine(v => v >= today(), 'la vigencia no puede terminar antes de hoy');
  const nextYear = () => `${Number(today().slice(0, 4)) + 1}${today().slice(4)}`;

  app.post('/api/platform/orgs', { preHandler: guard('platform.orgs') }, async req => {
    const d = parse(OrgData.extend({ plan_id: zx.id, plan_until: Until.nullish(), branch_name: zx.str(), branch_address: zx.opt, branch_phone: zx.opt }), req.body);
    if (!await db().plans.findUnique({ where: { id: d.plan_id } })) fail(400, 'Plan inexistente');
    const { id } = await db().organizations.create({ data: { legal_name: d.legal_name, trade_name: d.trade_name, email: d.email ?? null, timezone: d.timezone, plan_id: d.plan_id, plan_until: d.plan_until ?? nextYear(),
      branches: { create: { name: d.branch_name, address: d.branch_address, phone: d.branch_phone, is_main: 1 } } } });
    await audit(req, { area: 'plataforma', action: 'crear_organizacion', detail: { org_id: id, trade_name: d.trade_name, plan_id: d.plan_id } });
    return { id };
  });

  app.put('/api/platform/orgs/:id/plan', { preHandler: guard('platform.orgs') }, async req => {
    const orgId = parse(zx.id, req.params.id);
    const { plan_id, plan_until } = parse(z.object({ plan_id: zx.id, plan_until: Until.nullish() }), req.body);
    const plan = await db().plans.findUnique({ where: { id: plan_id } }) || fail(400, 'Plan inexistente');
    const u = await usage(orgId);
    const over = u.usage.filter(x => (x.key === 'users' || x.key === 'branches' || x.key === 'storage') && x.used > plan[`max_${x.key === 'storage' ? 'storage_mb' : x.key}`]);
    if (over.length) fail(409, `El plan ${plan.name} no cubre el consumo actual: ${over.map(x => x.label.toLowerCase()).join(', ')}`);
    await db().organizations.update({ where: { id: orgId }, data: { plan_id, ...(plan_until ? { plan_until } : {}) } });
    await audit(req, { area: 'plataforma', action: 'cambiar_plan', detail: { org_id: orgId, from: u.plan.id, to: plan_id, vigencia_antes: u.subscription.until, vigencia: plan_until ?? u.subscription.until } });
    return { ok: true };
  });

  app.patch('/api/platform/orgs/:id', { preHandler: guard('platform.orgs') }, async req => {
    const orgId = parse(zx.id, req.params.id);
    const { active } = parse(Active, req.body);
    if (!await db().organizations.findUnique({ where: { id: orgId } })) fail(404, 'Organización no encontrada');
    if (!active && orgId === req.user.org_id) fail(400, 'No puede desactivar su propia organización');
    await db().organizations.update({ where: { id: orgId }, data: { active: active ? 1 : 0 } });
    if (!active) await db().sessions.deleteMany({ where: { user: { org_id: orgId } } });
    await audit(req, { area: 'plataforma', action: active ? 'reactivar_suscripcion' : 'cancelar_suscripcion', severity: active ? 'info' : 'warning', detail: { org_id: orgId } });
    return { ok: true };
  });
}
