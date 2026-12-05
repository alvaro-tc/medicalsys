import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fstatic from '@fastify/static';
import { readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { all, get, db, tx, ts, DAY, checkPassword, hashPassword, PW_RULE, PW_MSG } from './db.js';
import { can, audit, fail, createSession, sessionUser, loadUser, parse, z, SESSION_MS, PLAN_MSG, newTotpSecret, checkTotp, otpauthUri } from './core.js';

export async function buildApp(opts = {}) {
  const app = Fastify({ logger: opts.logger ?? { level: 'warn' }, trustProxy: true });
  await app.register(cookie);
  app.decorateRequest('user', null);

  // ───────── Sesión en cada /api (salvo rutas con config.public) ─────────
  // [Principio: Seguridad por defecto]
  // Lo que no se configura queda CERRADO, no abierto:
  //   - Toda ruta /api exige sesión válida; solo es pública si se marca explícitamente con config.public (p. ej. el login).
  //     Una ruta nueva que alguien olvide proteger nace protegida.
  //   - Una cuenta nueva nace con contraseña temporal (must_change_pw = 1): hasta cambiarla, solo puede usar
  //     las rutas de PW_ONLY (cambiar contraseña, ver su perfil y cerrar sesión). Todo lo demás responde 403.
  //   - Un rol nuevo nace sin permisos (ver roles.js): solo recibe los que se le asignen expresamente.
  const PW_ONLY = new Set(['/api/auth/password', '/api/me', '/api/auth/logout']);
  // Suscripción cancelada o vencida: solo se ve el aviso (me) y se cierra sesión; el admin. de la organización ve además su plan.
  const PLAN_OFF = new Set(['/api/me', '/api/me/ping', '/api/auth/logout']);
  app.addHook('preHandler', async req => {
    if (!req.url.startsWith('/api/') || req.routeOptions.config?.public) return;
    req.user = await sessionUser(req.cookies.sid);
    if (!req.user) fail(401, 'Sesión expirada');
    const url = req.routeOptions.url;
    if (!req.user.plan_active && !PLAN_OFF.has(url) && !(url === '/api/plan' && can(req.user, 'org.plan'))) fail(403, PLAN_MSG);
    if (req.user.must_change_pw && !PW_ONLY.has(url)) fail(403, 'Debe cambiar su contraseña');   // RF-02
  });

  // ───────── Cabeceras de seguridad ─────────
  // [OWASP A05 Configuración de seguridad incorrecta]
  // Toda respuesta lleva cabeceras que le indican al navegador qué protecciones aplicar (corrigen los hallazgos de OWASP ZAP):
  //   - Content-Security-Policy: solo se cargan scripts, estilos, fuentes e imágenes del propio sitio.
  //   - X-Frame-Options / frame-ancestors: la página no puede incrustarse en otro sitio (clickjacking).
  //   - X-Content-Type-Options: el navegador no "adivina" tipos de archivo.
  //   - Strict-Transport-Security: obliga a usar HTTPS durante un año.
  //   - Permissions-Policy y Cross-Origin-*: desactivan cámara, micrófono, etc. y aíslan la página de otros orígenes.
  const SECURITY_HEADERS = {
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
  app.addHook('onSend', async (req, reply) => { reply.headers(SECURITY_HEADERS); });

  // ───────── Errores ─────────
  // Violaciones de restricciones de PostgreSQL (vía Prisma) → 409 con mensaje legible; RAISE EXCEPTION de los triggers pasa tal cual.
  const dbError = e => {
    const c = e.meta?.driverAdapterError?.cause;
    const code = c?.originalCode ?? c?.code ?? { P2002: '23505', P2003: '23503' }[e.code];
    if (!String(e.name).startsWith('PrismaClient') || !code) return null;
    return { '23505': 'Ya existe un registro con esos datos', '23503': 'Referencia inválida o registro en uso', '23514': 'Dato fuera de los valores permitidos',
      P0001: c?.originalMessage ?? c?.message }[code] ?? null;
  };
  // [OWASP A09] [Principio: Menor asombro] Un error interno devuelve un mensaje genérico; el detalle queda en el log y en la bitácora.
  app.setErrorHandler(async (e, req, reply) => {
    const dbMsg = dbError(e);
    const status = e.statusCode || (dbMsg ? 409 : 500);
    if (status >= 500) { req.log.error(e); try { await audit(req, { area: 'sistema', action: req.url, result: 'error', detail: e.message }); } catch {} }
    reply.code(status).send({ error: status >= 500 ? 'Error interno' : dbMsg ?? e.message });
  });

  // ───────── Auth (RF-01, 02, 04) ─────────
  // [OWASP A07 Fallas de identificación y autenticación]
  // El inicio de sesión resiste la adivinación de contraseñas:
  //   - Al tercer intento fallido seguido la cuenta se bloquea y se registra un evento crítico.
  //   - El mensaje de error es siempre "Correo o contraseña incorrectos": no revela si el correo existe.
  //   - La contraseña vence a los 90 días: al ingresar con una más antigua se obliga a cambiarla.
  //   - Al cambiarla no puede repetirse ninguna de las últimas 5 (ver /api/auth/password).
  //   - La política de longitud y complejidad se valida en db.js (PW_RULE) al guardar cualquier contraseña.
  const MAX_FAILED = 3;          // bloqueo al tercer intento fallido
  const PW_MAX_DAYS = 90;        // vida útil de la contraseña
  const PW_HISTORY = 5;          // no se repiten las últimas 5
  // [OWASP A02] Cookie de sesión HttpOnly, SameSite=Strict y Secure en producción.
  const cookieOpts = { httpOnly: true, sameSite: 'strict', path: '/', secure: process.env.NODE_ENV === 'production' };

  // [OWASP A07] Doble factor obligatorio. Paso 1: correo + contraseña → { mfa: 'setup' | 'required' } (sin sesión).
  // Paso 2: los mismos datos + el código de 6 dígitos de la aplicación autenticadora → sesión.
  // La primera vez ('setup') se entrega el secreto para escanearlo como QR; al confirmar el primer código queda activado.
  app.post('/api/auth/login', { config: { public: true } }, async (req, reply) => {
    // El acceso es por correo electrónico
    const { email, password, code } = parse(z.object({ email: z.string({ error: 'ingrese su correo electrónico' }).trim().toLowerCase().email('correo inválido'),
      password: z.string({ error: 'ingrese su contraseña' }).min(1), code: z.string().trim().regex(/^\d{6}$/, 'el código tiene 6 dígitos').optional() }), req.body);
    const u = await get(`SELECT u.id,u.username,u.email,u.org_id,u.password_hash,u.failed_attempts,u.locked,u.active,u.totp_secret,u.totp_enabled,
      COALESCE(u.password_changed_at, u.created_at) < ? expired FROM users u WHERE u.email=?`, ts(-PW_MAX_DAYS * DAY), email);
    const username = u?.username ?? email;
    const deny = async (msg, detail, status = 401) => { await audit(req, { area: 'auth', action: 'login', result: 'denied', username, org_id: u?.org_id, detail }); fail(status, msg); };
    // Contraseña o código incorrectos cuentan igual: al tercer fallo seguido la cuenta se bloquea.
    const failed = async (msg, what) => {
      const n = u.failed_attempts + 1;
      await db().users.update({ where: { id: u.id }, data: { failed_attempts: n, locked: n >= MAX_FAILED ? 1 : 0 } });
      if (n >= MAX_FAILED) await audit(req, { area: 'auth', action: 'bloqueo', result: 'denied', severity: 'critical', username, org_id: u.org_id, detail: `${n} intentos fallidos` });
      await deny(n >= MAX_FAILED ? 'Cuenta bloqueada por intentos fallidos' : msg, `${what} ${n}`);
    };
    // Mismo mensaje para correo inexistente o contraseña incorrecta: no revela cuál falló.
    if (!u || !u.active) await deny('Correo o contraseña incorrectos', 'correo inexistente o cuenta inactiva');
    if (u.locked) await deny('Cuenta bloqueada. Contacte al administrador.', 'cuenta bloqueada');
    if (!checkPassword(password, u.password_hash)) await failed('Correo o contraseña incorrectos', 'intento');

    let secret = u.totp_secret;
    if (!secret) { secret = newTotpSecret(); await db().users.update({ where: { id: u.id }, data: { totp_secret: secret } }); }
    if (!code) return u.totp_enabled ? { mfa: 'required' } : { mfa: 'setup', secret, otpauth: otpauthUri(secret, u.email) };
    if (!checkTotp(secret, code)) await failed('Código de verificación incorrecto', 'código OTP incorrecto, intento');
    await db().users.update({ where: { id: u.id }, data: { failed_attempts: 0, totp_enabled: 1 } });
    if (!u.totp_enabled) await audit(req, { area: 'auth', action: 'mfa_activado', severity: 'warning', username, org_id: u.org_id });

    // Suscripción de la organización: sin plan activo solo entra su administrador (para ver el estado de la suscripción)
    req.user = await loadUser(u.id);
    if (!req.user.plan_active && !can(req.user, 'org.plan')) { req.user = null; await deny(PLAN_MSG, 'organización sin plan activo', 403); }
    if (u.expired) {
      await db().users.update({ where: { id: u.id }, data: { must_change_pw: 1 } });
      await audit(req, { area: 'auth', action: 'contraseña_vencida', severity: 'warning', username, org_id: u.org_id, detail: `más de ${PW_MAX_DAYS} días` });
      req.user.must_change_pw = 1;
    }
    reply.setCookie('sid', await createSession(u.id), { ...cookieOpts, maxAge: SESSION_MS / 1000 });
    await audit(req, { area: 'auth', action: 'login' });
    return { ok: true, must_change_pw: !!req.user.must_change_pw };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await db().sessions.deleteMany({ where: { token: req.cookies.sid } });
    reply.clearCookie('sid', { path: '/' });
    await audit(req, { area: 'auth', action: 'logout' });
    return { ok: true };
  });

  app.post('/api/auth/password', async req => {
    const { current, password } = parse(z.object({ current: z.string().min(1), password: z.string() }), req.body);
    const { password_hash } = await db().users.findUnique({ where: { id: req.user.id }, select: { password_hash: true } });
    if (!checkPassword(current, password_hash)) fail(400, 'La contraseña actual no es correcta');
    if (!PW_RULE.test(password)) fail(400, PW_MSG);
    // [OWASP A07] Historial: la nueva contraseña no puede coincidir con ninguna de las últimas 5.
    const history = await db().password_history.findMany({ where: { user_id: req.user.id }, orderBy: { id: 'desc' }, take: PW_HISTORY - 1 });
    const used = [password_hash, ...history.map(r => r.password_hash)];
    if (used.some(h => checkPassword(password, h))) {
      await audit(req, { area: 'auth', action: 'cambio_contraseña', result: 'denied', detail: 'contraseña repetida' });
      fail(400, `No puede repetir ninguna de sus últimas ${PW_HISTORY} contraseñas`);
    }
    await tx(async () => {
      await db().password_history.create({ data: { user_id: req.user.id, password_hash } });
      await db().users.update({ where: { id: req.user.id }, data: { password_hash: hashPassword(password), must_change_pw: 0, password_changed_at: ts() } });
    });
    await audit(req, { area: 'auth', action: 'cambio_contraseña' });
    return { ok: true };
  });

  app.get('/api/me', async req => req.user);
  app.post('/api/me/ping', async req => ({ session_expires: req.user.session_expires }));
  // Datos propios no sensibles (el correo y los roles los gestiona otra persona)
  app.put('/api/me', async req => {
    const d = parse(z.object({ full_name: z.string().trim().min(1, 'requerido'), phone: z.string().trim().nullish().transform(v => v || null) }), req.body);
    await db().users.update({ where: { id: req.user.id }, data: d });
    await audit(req, { area: 'auth', action: 'editar_mi_cuenta', detail: { antes: { full_name: req.user.full_name, phone: req.user.phone }, despues: d } });
    return { ok: true };
  });
  app.put('/api/me/theme', async req => {
    const theme = req.body?.theme === 'dark' ? 'dark' : 'light';
    await db().users.update({ where: { id: req.user.id }, data: { theme } });
    return { theme };
  });

  // ───────── Buscador global (RF-07) ─────────
  app.get('/api/search', async req => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return [];
    const like = `%${q}%`, u = req.user, org = a => u.global ? '1=1' : `${a}.org_id=${Number(u.org_id)}`, out = [];
    if (can(u, 'patients.read'))
      for (const p of await all(`SELECT p.id, p.first_name||' '||p.last_name name, p.doc_number FROM patients p WHERE ${org('p')} AND (p.first_name||' '||p.last_name ILIKE ? OR p.doc_number ILIKE ?) LIMIT 6`, like, like))
        out.push({ type: 'Paciente', label: p.name, sub: `CI ${p.doc_number}`, href: `/patients/${p.id}` });
    if (can(u, ['agenda.config', 'agenda.write', 'clinical.write']))
      for (const s of await all(`SELECT s.code, s.name, s.price_bob FROM services s WHERE ${org('s')} AND (s.code ILIKE ? OR s.name ILIKE ?) LIMIT 5`, like, like))
        out.push({ type: 'Prestación', label: `${s.code} · ${s.name}`, sub: `Bs ${s.price_bob.toFixed(2)}`, href: `/organization/services?q=${encodeURIComponent(s.code)}` });
    return out;
  });

  // ───────── Módulos: cada archivo de src/modules es un plugin Fastify ─────────
  for (const f of (await readdir(new URL('./modules/', import.meta.url))).filter(f => f.endsWith('.js')).sort())
    await app.register((await import(`./modules/${f}`)).default);

  // ───────── Frontend compilado (producción) ─────────
  const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
  if (existsSync(dist)) {
    await app.register(fstatic, { root: dist });
    app.setNotFoundHandler((req, reply) => req.url.startsWith('/api/') ? reply.code(404).send({ error: 'No encontrado' }) : reply.sendFile('index.html'));
  }
  return app;
}
