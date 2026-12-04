// Seguridad: cuentas del personal (RF-14, RF-15, RF-16, RF-17, RF-20)
import { randomInt } from 'node:crypto';
import { all, get, db, tx, ts, hashPassword, userCode } from '../db.js';
import { guard, audit, fail, parse, z, zx, orgScope, owned, today } from '../core.js';
import { assertManageUser, assertAssignRole, assignableIds, canManageUser, STATUS_SQL, LIVE } from './roles.js';

const AREA = 'seguridad';

// Contraseña temporal que cumple la regla (mayúscula, minúscula, número, símbolo, 12 caracteres)
function tempPassword() {
  const U = 'ABCDEFGHJKLMNPQRSTUVWXYZ', L = 'abcdefghijkmnpqrstuvwxyz', D = '23456789', A = U + L + D;
  const pick = s => s[randomInt(s.length)];
  const S = '!#$%*+-=?@', c = [pick(U), pick(L), pick(D), pick(S), ...Array.from({ length: 8 }, () => pick(A))];
  for (let i = c.length - 1; i > 0; i--) { const j = randomInt(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join('');
}

async function assertPlanLimit(orgId) {
  const p = await get(`SELECT p.max_users, p.name, (SELECT COUNT(*) FROM users u WHERE u.org_id=o.id AND u.active=1 AND u.patient_id IS NULL) n
    FROM organizations o JOIN plans p ON p.id=o.plan_id WHERE o.id=?`, orgId);
  if (!p) fail(400, 'Organización inválida');
  if (p.n >= p.max_users) fail(409, `Límite de usuarios del plan ${p.name} alcanzado (${p.max_users})`);
}

// Verificación de identidad (RF-15): documento o correo registrado
async function verifyIdentity(req, u, value, action) {
  const v = String(value || '').trim().toLowerCase();
  const ok = v && [u.doc_number, u.email].some(x => x && String(x).trim().toLowerCase() === v);
  if (!ok) {
    await audit(req, { area: AREA, org_id: u.org_id, action, result: 'denied', severity: 'warning', detail: { user_id: u.id, motivo: 'verificación de identidad fallida' } });
    fail(400, 'La verificación de identidad no coincide con el documento ni con el correo registrado');
  }
}

const loadTarget = (req, id) => owned(req, 'users', Number(id));
const UserBody = {
  full_name: zx.str(),
  email: z.string().trim().toLowerCase().email('correo inválido'),   // credencial de acceso
  doc_number: zx.opt,
  phone: zx.opt,
};
const AssignBody = z.object({
  role_id: zx.id,
  valid_from: zx.date.nullish(),
  valid_to: zx.date.nullish().or(z.literal('')).transform(v => v || null),
  phi_level: z.coerce.number().int().min(0).max(3).default(1),
});

async function insertAssignment(req, userId, d) {
  const from = d.valid_from || today();
  if (d.valid_to && d.valid_to < from) fail(400, 'La fecha de fin debe ser posterior al inicio');
  if (d.valid_to && d.valid_to < today()) fail(400, 'La vigencia ya terminó');
  const { id } = await db().user_roles.create({ data: { user_id: userId, role_id: d.role_id, valid_from: from, valid_to: d.valid_to, phi_level: d.phi_level, assigned_by: req.user.id } });
  return id;
}

const rolesOf = userId => all(`SELECT ur.id, ur.role_id, r.code, r.name, ur.valid_from, ur.valid_to, ur.phi_level, ur.revoked_at,
  ur.created_at, a.full_name assigned_by_name, rv.full_name revoked_by_name, ${STATUS_SQL()} status
  FROM user_roles ur JOIN roles r ON r.id=ur.role_id LEFT JOIN users a ON a.id=ur.assigned_by LEFT JOIN users rv ON rv.id=ur.revoked_by
  WHERE ur.user_id=? ORDER BY CASE ${STATUS_SQL()} WHEN 'vigente' THEN 0 WHEN 'programado' THEN 1 ELSE 2 END, ur.valid_from DESC`, userId);

export default async function (app) {
  app.get('/api/users', { preHandler: guard('users.read') }, async req => {
    const q = String(req.query.q || '').trim(), status = req.query.status || '';
    const where = [orgScope(req, 'u')], p = [];
    if (q) { where.push(`(u.full_name ILIKE ? OR u.code ILIKE ? OR u.email ILIKE ? OR u.doc_number ILIKE ?)`); p.push(...Array(4).fill(`%${q}%`)); }
    if (status === 'active') where.push('u.active=1 AND u.locked=0');
    if (status === 'locked') where.push('u.locked=1 AND u.active=1');
    if (status === 'inactive') where.push('u.active=0');
    const rows = await all(`SELECT u.id,u.code,u.org_id,COALESCE(o.trade_name, 'Plataforma') org_name,u.username,u.full_name,u.email,u.doc_number,u.phone,u.active,u.locked,u.must_change_pw,u.patient_id,u.created_at,
      (SELECT string_agg(r.name, ', ') FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND ${LIVE()} AND ur.valid_from<=?) roles
      FROM users u LEFT JOIN organizations o ON o.id=u.org_id WHERE ${where.join(' AND ')} ORDER BY u.active DESC, u.full_name LIMIT 500`, today(), ...p);
    const ids = await assignableIds(req);
    for (const r of rows) r.manageable = await canManageUser(req, r.id, ids);
    return rows;
  });

  app.get('/api/users/:id', { preHandler: guard('users.read') }, async req => {
    const t = await loadTarget(req, req.params.id);
    const u = await get(`SELECT u.id,u.code,u.org_id,COALESCE(o.trade_name, 'Plataforma') org_name,u.username,u.full_name,u.email,u.doc_number,u.phone,u.active,u.locked,u.failed_attempts,u.password_changed_at,
      u.must_change_pw,u.patient_id,u.created_at FROM users u LEFT JOIN organizations o ON o.id=u.org_id WHERE u.id=?`, t.id);
    u.roles = await rolesOf(u.id);                                   // historial
    u.role = u.roles.find(r => r.status !== 'vencido') ?? null;      // una persona, un rol a la vez
    u.self = u.id === req.user.id;
    u.manageable = await canManageUser(req, u.id);
    await audit(req, { area: AREA, org_id: u.org_id, action: 'ver_usuario', detail: { user_id: u.id } });
    return u;
  });

  app.get('/api/users/:id/roles', { preHandler: guard('users.read') }, async req => rolesOf((await loadTarget(req, req.params.id)).id));

  // ───────── Alta (RF-14) ─────────
  app.post('/api/users', { preHandler: guard('users.manage') }, async req => {
    const d = parse(z.object({
      ...UserBody,
      org_id: zx.id.optional(),
      role: AssignBody,
    }), req.body);
    const orgId = req.user.global && d.org_id ? d.org_id : req.user.org_id;
    if (!orgId) fail(400, 'Seleccione la organización de la cuenta');
    const role = await assertAssignRole(req, { id: null }, d.role.role_id, 'alta_usuario');
    await assertPlanLimit(orgId);
    // [Principio: Seguridad por defecto] Cuenta nueva con contraseña temporal aleatoria y cambio obligatorio (must_change_pw).
    const pw = tempPassword();
    const id = await tx(async () => {
      const { id } = await db().users.create({ data: { org_id: orgId, username: d.email, full_name: d.full_name, email: d.email, doc_number: d.doc_number, phone: d.phone,
        password_hash: hashPassword(pw), must_change_pw: 1, password_changed_at: ts() } });
      await db().users.update({ where: { id }, data: { code: userCode(id) } });
      await insertAssignment(req, id, d.role);
      return id;
    });
    await audit(req, { area: AREA, org_id: orgId, action: 'alta_usuario', severity: 'critical', detail: { user_id: id, email: d.email, org_id: orgId, rol: role.code, phi_level: d.role.phi_level } });
    return { id, temp_password: pw };
  });

  // Edición unificada: datos de la cuenta y, opcionalmente, su único rol (cambio o vigencia)
  app.put('/api/users/:id', { preHandler: guard('users.manage') }, async req => {
    const t = await loadTarget(req, req.params.id);
    await assertManageUser(req, t, 'editar_usuario');
    const d = parse(z.object({ ...UserBody, role: AssignBody.optional() }), req.body);
    const { role: r, ...data } = d;
    let change = null;
    if (r) {
      if (!req.user.perms.includes('roles.assign')) fail(403, 'No tiene permiso para cambiar roles');
      const role = await assertAssignRole(req, t, r.role_id, 'cambiar_rol');
      const cur = await db().user_roles.findFirst({ where: { user_id: t.id, revoked_at: null }, orderBy: { id: 'desc' } });
      if (cur && cur.role_id === role.id && !(cur.valid_to && cur.valid_to < today())) {
        const from = cur.valid_from > today() ? (r.valid_from || cur.valid_from) : cur.valid_from;   // el inicio solo cambia si aún no empezó
        if (r.valid_to && r.valid_to < from) fail(400, 'La fecha de fin debe ser posterior al inicio');
        if (r.valid_to && r.valid_to < today()) fail(400, 'La vigencia hasta no puede ser anterior a hoy');
        if (from !== cur.valid_from || r.valid_to !== cur.valid_to || r.phi_level !== cur.phi_level)
          change = { action: 'editar_asignacion', apply: () => db().user_roles.update({ where: { id: cur.id }, data: { valid_from: from, valid_to: r.valid_to, phi_level: r.phi_level } }),
            detail: { rol: role.code, antes: { valid_from: cur.valid_from, valid_to: cur.valid_to, phi_level: cur.phi_level }, despues: { valid_from: from, valid_to: r.valid_to, phi_level: r.phi_level } } };
      } else {
        const prev = cur && await db().roles.findUnique({ where: { id: cur.role_id } });
        change = { action: 'cambiar_rol', detail: { antes: prev?.code ?? null, despues: role.code, valid_from: r.valid_from || today(), valid_to: r.valid_to, phi_level: r.phi_level },
          // [Principio: Segregación de funciones] Un solo rol por persona: al cambiarlo, el anterior se revoca.
          apply: async () => {   // el rol anterior queda revocado en el historial
            await db().user_roles.updateMany({ where: { user_id: t.id, revoked_at: null }, data: { revoked_at: ts(), revoked_by: req.user.id } });
            await insertAssignment(req, t.id, r);   // los permisos se recalculan en cada request
          } };
      }
    }
    await tx(async () => {
      await db().users.update({ where: { id: t.id }, data });
      if (change) await change.apply();
    });
    await audit(req, { area: AREA, org_id: t.org_id, action: 'editar_usuario', severity: 'warning', detail: { user_id: t.id, antes: { full_name: t.full_name, email: t.email, doc_number: t.doc_number, phone: t.phone }, despues: data } });
    if (change) await audit(req, { area: AREA, org_id: t.org_id, action: change.action, severity: 'critical', detail: { user_id: t.id, ...change.detail } });
    return { ok: true };
  });

  app.post('/api/users/:id/deactivate', { preHandler: guard('users.manage') }, async req => {
    const t = await loadTarget(req, req.params.id);
    await assertManageUser(req, t, 'baja_usuario');
    if (!t.active) fail(409, 'La cuenta ya está dada de baja');
    await db().users.update({ where: { id: t.id }, data: { active: 0, sessions: { deleteMany: {} } } });
    await audit(req, { area: AREA, org_id: t.org_id, action: 'baja_usuario', severity: 'critical', detail: { user_id: t.id, username: t.username } });
    return { ok: true };
  });

  app.post('/api/users/:id/reactivate', { preHandler: guard('users.manage') }, async req => {
    const t = await loadTarget(req, req.params.id);
    await assertManageUser(req, t, 'reactivar_usuario');
    if (t.active) fail(409, 'La cuenta ya está activa');
    if (!t.patient_id) await assertPlanLimit(t.org_id);
    await db().users.update({ where: { id: t.id }, data: { active: 1 } });
    await audit(req, { area: AREA, org_id: t.org_id, action: 'reactivar_usuario', severity: 'critical', detail: { user_id: t.id, username: t.username } });
    return { ok: true };
  });

  // ───────── Desbloqueo / reinicio con verificación de identidad (RF-15) ─────────
  const Verify = z.object({ verification: z.string().trim().min(1, 'indique documento o correo') });
  app.post('/api/users/:id/unlock', { preHandler: guard('users.manage') }, async req => {
    const t = await loadTarget(req, req.params.id);
    await assertManageUser(req, t, 'desbloquear');
    const { verification } = parse(Verify, req.body);
    await verifyIdentity(req, t, verification, 'desbloquear');
    await db().users.update({ where: { id: t.id }, data: { locked: 0, failed_attempts: 0 } });
    await audit(req, { area: AREA, org_id: t.org_id, action: 'desbloquear', severity: 'critical', detail: { user_id: t.id, username: t.username } });
    return { ok: true };
  });

  app.post('/api/users/:id/reset', { preHandler: guard('users.manage') }, async req => {
    const t = await loadTarget(req, req.params.id);
    await assertManageUser(req, t, 'reiniciar_acceso');
    const { verification } = parse(Verify, req.body);
    await verifyIdentity(req, t, verification, 'reiniciar_acceso');
    const pw = tempPassword();
    await db().users.update({ where: { id: t.id }, data: { password_hash: hashPassword(pw), must_change_pw: 1, locked: 0, failed_attempts: 0,
      password_changed_at: ts(), totp_secret: null, totp_enabled: 0, sessions: { deleteMany: {} } } });   // también vuelve a enrolar el doble factor (p. ej. teléfono perdido)
    await audit(req, { area: AREA, org_id: t.org_id, action: 'reiniciar_acceso', severity: 'critical', detail: { user_id: t.id, username: t.username } });
    return { ok: true, temp_password: pw };
  });
}
