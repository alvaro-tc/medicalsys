// Seguridad: roles, matriz de permisos, comparación (RF-17..RF-20). Helpers de RF-17 exportados para users.js.
// Jerarquía sin niveles: una persona gestiona solo los roles que sus propios roles pueden asignar (role_assignable),
// nunca los suyos. Segregación: role_conflicts (entre roles) + PERM_CONFLICTS (entre permisos, ver db.js).
import { all, get, db, tx, permConflict } from '../db.js';
import { guard, audit, fail, parse, z, zx, today } from '../core.js';

const AREA = 'seguridad';
// Asignaciones que aún cuentan (vigentes o programadas)
// (fragmentos SQL con la fecha de hoy, generada en el servidor)
export const LIVE = () => `ur.revoked_at IS NULL AND (ur.valid_to IS NULL OR ur.valid_to >= '${today()}')`;
export const STATUS_SQL = () => `CASE WHEN ur.revoked_at IS NOT NULL OR (ur.valid_to IS NOT NULL AND ur.valid_to < '${today()}') THEN 'vencido'
  WHEN ur.valid_from > '${today()}' THEN 'programado' ELSE 'vigente' END`;

// Ids de roles que el operador puede asignar y gestionar (excluye sus propios roles)
export async function assignableIds(req) {
  const own = req.user.roles.map(r => Number(r.id));
  if (!own.length) return new Set();
  const rows = await db().role_assignable.findMany({ where: { role_id: { in: own } }, select: { assignable_role_id: true }, distinct: ['assignable_role_id'] });
  return new Set(rows.map(r => r.assignable_role_id).filter(id => !own.includes(id)));
}
export async function assignableRoles(req) {
  return db().roles.findMany({ where: { id: { in: [...await assignableIds(req)] } }, orderBy: { name: 'asc' } });
}

// Roles vigentes o programados de una persona que el operador NO gestiona
export async function foreignRoles(req, userId, ids) {
  ids ??= await assignableIds(req);
  return (await all(`SELECT DISTINCT r.id, r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=? AND ${LIVE()}`, userId))
    .filter(r => !ids.has(r.id));
}
export const canManageUser = async (req, userId, ids) => userId !== req.user.id && !(await foreignRoles(req, userId, ids)).length;

// RF-17: ¿puede el operador gestionar a este usuario? (lanza 403 y deja bitácora)
export async function assertManageUser(req, target, action) {
  const deny = async msg => { await audit(req, { area: AREA, action, result: 'denied', severity: 'warning', detail: { user_id: target.id, motivo: msg } }); fail(403, msg); };
  if (target.id === req.user.id) await deny('No puede gestionar su propia cuenta ni sus propios roles');
  const f = await foreignRoles(req, target.id);
  if (f.length) await deny(`Esta persona tiene un rol que usted no gestiona ("${f[0].name}")`);
}

export async function assertAssignRole(req, target, roleId, action) {
  const role = await db().roles.findUnique({ where: { id: roleId } });
  if (!role) fail(404, 'Rol no encontrado');
  if (!(await assignableIds(req)).has(role.id)) {
    const msg = `Sus roles no le permiten asignar el rol "${role.name}"`;
    await audit(req, { area: AREA, action, result: 'denied', severity: 'critical', detail: { user_id: target.id, role_id: roleId, motivo: msg } });
    fail(403, msg);
  }
  return role;
}

// Permisos efectivos de una persona (roles vigentes o programados), opcionalmente excluyendo una asignación o un rol
const livePerms = async (userId, exceptRole = 0) => (await all(`SELECT DISTINCT rp.perm_code p FROM user_roles ur JOIN role_permissions rp ON rp.role_id=ur.role_id
  WHERE ur.user_id=? AND ur.role_id<>? AND ${LIVE()}`, userId, exceptRole)).map(r => r.p);
const rolePerms = async roleId => (await db().role_permissions.findMany({ where: { role_id: roleId } })).map(r => r.perm_code);

// Conflictos de segregación contra roles vigentes o programados del usuario
export async function assertNoConflict(req, userId, role, action) {
  const c = await get(`SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id
    JOIN role_conflicts rc ON (rc.role_a=ur.role_id AND rc.role_b=?) OR (rc.role_b=ur.role_id AND rc.role_a=?)
    WHERE ur.user_id=? AND ${LIVE()} LIMIT 1`, role.id, role.id, userId);
  const pc = !c && permConflict([...await livePerms(userId), ...await rolePerms(role.id)]);
  if (c || pc) {
    await audit(req, { area: AREA, action, result: 'denied', severity: 'critical', detail: { user_id: userId, role_id: role.id, conflicto: c?.name ?? pc } });
    fail(409, c ? `El rol "${role.name}" no se puede combinar con "${c.name}" (segregación de funciones)` : `Segregación de funciones: ${pc}`);
  }
  if (await get(`SELECT 1 x FROM user_roles ur WHERE ur.user_id=? AND ur.role_id=? AND ${LIVE()}`, userId, role.id))
    fail(409, `El usuario ya tiene el rol "${role.name}" vigente o programado`);
}

async function assertEditRole(req, role, action, ids) {
  ids ??= await assignableIds(req);
  if (!ids.has(role.id)) {
    await audit(req, { area: AREA, action, result: 'denied', severity: 'critical', detail: { role_id: role.id, motivo: 'rol no gestionado' } });
    fail(403, 'No gestiona este rol: solo puede editar roles que sus roles pueden asignar');
  }
}

// Reemplaza los permisos de un rol validando segregación (en el rol y en cada persona que lo tiene). Dentro de tx.
const VALID = async () => new Set((await db().permissions.findMany({ select: { code: true } })).map(p => p.code));
async function applyPerms(role, perms, valid) {
  valid ??= await VALID();
  const next = new Set(perms);
  for (const p of next) if (!valid.has(p)) fail(400, `Permiso inválido: ${p}`);
  const pc = permConflict([...next]);
  if (pc) fail(400, `Rol "${role.name}": ${pc}`);
  const prev = new Set(await rolePerms(role.id));
  const added = [...next].filter(p => !prev.has(p)), removed = [...prev].filter(p => !next.has(p));
  if (!added.length && !removed.length) return null;
  await db().role_permissions.deleteMany({ where: { role_id: role.id, perm_code: { in: removed } } });
  await db().role_permissions.createMany({ data: added.map(perm_code => ({ role_id: role.id, perm_code })) });
  for (const { user_id, full_name } of await all(`SELECT DISTINCT ur.user_id, u.full_name FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=? AND ${LIVE()}`, role.id)) {
    const c = permConflict(await livePerms(user_id));
    if (c) fail(409, `${full_name} tiene el rol "${role.name}" y quedaría con ${c}`);
  }
  return { role: role.code, added, removed };
}

const READ = ['users.read', 'roles.assign', 'roles.manage'];
const xml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const permissionList = () => db().permissions.findMany({ orderBy: [{ area: 'asc' }, { code: 'asc' }] });
async function matrix(req) {
  const ids = await assignableIds(req);
  const roles = (await db().roles.findMany({ select: { id: true, code: true, name: true, global: true, system: true }, orderBy: { name: 'asc' } }))
    .map(r => ({ ...r, editable: ids.has(r.id) }));
  const permissions = await permissionList();
  const grants = {};
  for (const r of roles) grants[r.id] = [];
  for (const g of await db().role_permissions.findMany()) grants[g.role_id]?.push(g.perm_code);
  return { roles, permissions, grants };
}

function roleIds(list) { return [...new Set((list || []).map(Number))].filter(Boolean); }

async function saveRelations(req, roleId, assignable, conflicts) {
  if (assignable) {
    if (assignable.includes(roleId)) fail(400, 'Un rol no puede asignarse a sí mismo');
    const mine = await assignableIds(req);
    const rows = await db().roles.findMany({ where: { id: { in: assignable } }, select: { id: true, name: true } });
    if (rows.length !== assignable.length) fail(400, 'Rol asignable inválido');
    const bad = rows.find(r => !mine.has(r.id));
    if (bad) fail(403, `No puede delegar la asignación de "${bad.name}": usted no gestiona ese rol`);
    await db().role_assignable.deleteMany({ where: { role_id: roleId } });
    await db().role_assignable.createMany({ data: assignable.map(a => ({ role_id: roleId, assignable_role_id: a })) });
  }
  if (conflicts) {
    if (conflicts.includes(roleId)) fail(400, 'Un rol no puede ser incompatible consigo mismo');
    if (await db().roles.count({ where: { id: { in: conflicts } } }) !== conflicts.length) fail(400, 'Rol incompatible inválido');
    await db().role_conflicts.deleteMany({ where: { OR: [{ role_a: roleId }, { role_b: roleId }] } });
    await db().role_conflicts.createMany({ data: conflicts.map(c => ({ role_a: Math.min(roleId, c), role_b: Math.max(roleId, c) })) });
  }
}

const RoleBody = z.object({
  code: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/, 'minúsculas, números y _ (2-40)'),
  name: zx.str(),
  description: zx.opt,
  global: zx.bool.optional().default(false),
  assignable: z.array(zx.id).optional(),
  conflicts: z.array(zx.id).optional(),
  permissions: z.array(z.string()).optional(),
});

export default async function (app) {
  app.get('/api/permissions', { preHandler: guard(READ) }, async () => permissionList());

  app.get('/api/roles', { preHandler: guard(READ) }, async req => {
    const org = req.user.global ? '' : `AND u.org_id=${Number(req.user.org_id)}`, ids = await assignableIds(req), d = today();
    return (await all(`SELECT r.*, (SELECT COUNT(*) FROM role_permissions rp WHERE rp.role_id=r.id) perms,
      (SELECT COUNT(DISTINCT ur.user_id) FROM user_roles ur JOIN users u ON u.id=ur.user_id
        WHERE ur.role_id=r.id AND ur.revoked_at IS NULL AND ur.valid_from<=? AND (ur.valid_to IS NULL OR ur.valid_to>=?) ${org}) users,
      (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id=r.id) uses
      FROM roles r ORDER BY r.name`, d, d)).map(r => ({ ...r, editable: ids.has(r.id) }));
  });

  app.get('/api/roles/assignable', { preHandler: guard(['roles.assign', 'users.manage']) }, async req => assignableRoles(req));

  // ───────── Matriz (RF-18) ─────────
  app.get('/api/roles/matrix', { preHandler: guard(READ) }, async req => matrix(req));

  app.put('/api/roles/matrix', { preHandler: guard('roles.manage') }, async req => {
    const { grants } = parse(z.object({ grants: z.record(z.string(), z.array(z.string())) }), req.body);
    const valid = await VALID(), ids = await assignableIds(req), changes = [];
    await tx(async () => {
      for (const [rid, perms] of Object.entries(grants)) {
        const role = await db().roles.findUnique({ where: { id: Number(rid) } });
        if (!role) fail(404, 'Rol no encontrado');
        await assertEditRole(req, role, 'matriz', ids);
        const c = await applyPerms(role, perms, valid);
        if (c) changes.push(c);
      }
    });
    if (changes.length) await audit(req, { area: AREA, action: 'matriz_permisos', severity: 'critical', detail: changes });
    return { ok: true, changed: changes.length };
  });

  // Excel: una fila por rol, una columna por permiso (agrupadas por área)
  app.get('/api/roles/matrix.xls', { preHandler: guard(READ) }, async (req, reply) => {
    const { roles, permissions, grants } = await matrix(req);
    const cell = (v, style, span) => `<Cell${style ? ` ss:StyleID="${style}"` : ''}${span > 1 ? ` ss:MergeAcross="${span - 1}"` : ''}><Data ss:Type="String">${xml(v)}</Data></Cell>`;
    const areas = [];
    for (const p of permissions) { const last = areas.at(-1); if (last?.area === p.area) last.n++; else areas.push({ area: p.area, n: 1 }); }
    const rows = [
      `<Row>${cell('', 'h')}${areas.map(a => cell(a.area, 'a', a.n)).join('')}</Row>`,
      `<Row>${cell('Rol', 'h')}${permissions.map(p => cell(p.label, 'h')).join('')}</Row>`,
      ...roles.map(r => `<Row>${cell(r.name, 'b')}${permissions.map(p => cell(grants[r.id].includes(p.code) ? 'X' : '', 'c')).join('')}</Row>`),
    ];
    const doc = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Alignment ss:WrapText="1" ss:Vertical="Top"/><Interior ss:Color="#D3E9E0" ss:Pattern="Solid"/></Style><Style ss:ID="a"><Font ss:Bold="1"/><Alignment ss:Horizontal="Center"/><Interior ss:Color="#ECF0EE" ss:Pattern="Solid"/></Style><Style ss:ID="b"><Font ss:Bold="1"/></Style><Style ss:ID="c"><Alignment ss:Horizontal="Center"/></Style></Styles>
<Worksheet ss:Name="Matriz de roles"><Table><Column ss:Width="170"/>${permissions.map(() => '<Column ss:Width="95"/>').join('')}
${rows.join('\n')}
</Table></Worksheet></Workbook>`;
    await audit(req, { area: AREA, action: 'exportar_matriz' });
    return reply.header('Content-Type', 'application/vnd.ms-excel; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="matriz-roles-${new Date().toISOString().slice(0, 10)}.xls"`).send(doc);
  });

  // ───────── Comparación (RF-20) ─────────
  app.get('/api/roles/compare', { preHandler: guard(READ) }, async req => {
    const ids = roleIds(String(req.query.ids || '').split(','));
    if (ids.length < 1 || ids.length > 3) fail(400, 'Seleccione entre 1 y 3 roles');
    const roles = await db().roles.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true, global: true } });
    if (roles.length !== ids.length) fail(404, 'Rol no encontrado');
    roles.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const g = new Set((await db().role_permissions.findMany({ where: { role_id: { in: ids } } })).map(r => `${r.role_id}:${r.perm_code}`));
    const permissions = (await permissionList()).map(p => {
      const grants = roles.map(r => g.has(`${r.id}:${p.code}`));
      return { ...p, grants, diff: grants.some(x => x !== grants[0]) };
    });
    return { roles, permissions };
  });

  // ───────── CRUD de roles (RF-19) ─────────
  app.get('/api/roles/:id', { preHandler: guard(READ) }, async req => {
    const role = await db().roles.findUnique({ where: { id: Number(req.params.id) || 0 } });
    if (!role) fail(404, 'Rol no encontrado');
    role.editable = (await assignableIds(req)).has(role.id);
    role.permissions = await rolePerms(role.id);
    role.assignable = (await db().role_assignable.findMany({ where: { role_id: role.id } })).map(r => r.assignable_role_id);
    role.conflicts = (await db().role_conflicts.findMany({ where: { OR: [{ role_a: role.id }, { role_b: role.id }] } })).map(r => r.role_a === role.id ? r.role_b : r.role_a);
    role.uses = await db().user_roles.count({ where: { role_id: role.id } });
    role.users = await all(`SELECT ur.id, ur.user_id, u.username, u.email, u.full_name, ur.valid_from, ur.valid_to, ur.phi_level, ${STATUS_SQL()} status
      FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=? AND ${req.user.global ? '1=1' : `u.org_id=${Number(req.user.org_id)}`}
      ORDER BY status DESC, u.full_name`, role.id);
    return role;
  });

  app.post('/api/roles', { preHandler: guard('roles.manage') }, async req => {
    const d = parse(RoleBody, req.body);
    if (d.global && !req.user.global) fail(403, 'Solo un usuario global puede crear roles globales');
    const id = await tx(async () => {
      const { id } = await db().roles.create({ data: { code: d.code, name: d.name, description: d.description, global: d.global ? 1 : 0 } });
      // quien lo crea (vía sus roles con roles.manage) queda habilitado para asignarlo y gestionarlo
      const managers = await db().role_permissions.findMany({ where: { role_id: { in: req.user.roles.map(r => r.id) }, perm_code: 'roles.manage' } });
      await db().role_assignable.createMany({ data: managers.map(m => ({ role_id: m.role_id, assignable_role_id: id })) });
      await saveRelations(req, id, roleIds(d.assignable), roleIds(d.conflicts));
      if (d.permissions) await applyPerms({ id, code: d.code, name: d.name }, d.permissions);
      return id;
    });
    await audit(req, { area: AREA, action: 'crear_rol', severity: 'critical', detail: { id, code: d.code, global: d.global, permisos: d.permissions, assignable: d.assignable, conflicts: d.conflicts } });
    return { id };
  });

  app.put('/api/roles/:id', { preHandler: guard('roles.manage') }, async req => {
    const role = await db().roles.findUnique({ where: { id: Number(req.params.id) || 0 } });
    if (!role) fail(404, 'Rol no encontrado');
    await assertEditRole(req, role, 'editar_rol');
    const d = parse(RoleBody, req.body);
    if (!!d.global !== !!role.global && !req.user.global) fail(403, 'Solo un usuario global puede cambiar el alcance global');
    if (role.system && d.code !== role.code) fail(400, 'No se puede cambiar el código de un rol del sistema');
    const perms = await tx(async () => {
      await db().roles.update({ where: { id: role.id }, data: { code: d.code, name: d.name, description: d.description, global: d.global ? 1 : 0 } });
      await saveRelations(req, role.id, d.assignable && roleIds(d.assignable), d.conflicts && roleIds(d.conflicts));
      return d.permissions ? applyPerms({ ...role, name: d.name }, d.permissions) : null;
    });
    await audit(req, { area: AREA, action: 'editar_rol', severity: 'critical', detail: { id: role.id, antes: { code: role.code, name: role.name, description: role.description, global: role.global }, despues: { ...d, permissions: undefined }, permisos: perms } });
    return { ok: true };
  });

  app.delete('/api/roles/:id', { preHandler: guard('roles.manage') }, async req => {
    const role = await db().roles.findUnique({ where: { id: Number(req.params.id) || 0 } });
    if (!role) fail(404, 'Rol no encontrado');
    await assertEditRole(req, role, 'eliminar_rol');
    if (role.system) fail(409, 'Los roles del sistema no se eliminan');
    if (await db().user_roles.findFirst({ where: { role_id: role.id } })) fail(409, 'El rol tiene asignaciones registradas: no se puede eliminar');
    await db().roles.delete({ where: { id: role.id } });
    await audit(req, { area: AREA, action: 'eliminar_rol', severity: 'critical', detail: { id: role.id, code: role.code } });
    return { ok: true };
  });
}
