# MedicalSys Light — contrato para módulos

Requisitos: `req.md`. Stack: **backend/** Fastify 5 + PostgreSQL con Prisma ORM + zod · **frontend/** React 19 + Vite + react-router 7. Sin otras dependencias.

## Archivos del núcleo (NO editar; si falta algo, resuélvelo dentro de tu módulo)
backend/prisma/*, backend/src/{app.js, core.js, db.js, server.js} · frontend/src/{main.jsx, routes.js, index.css, lib/*, components/*, layout/*}

## Backend
- Cada `backend/src/modules/<x>.js` es un plugin Fastify que se carga solo:
```js
import { db, all, get, tx } from '../db.js';
import { guard, audit, fail, parse, z, zx, orgScope, owned, needPhi, can, pageOf, today } from '../core.js';
export default async function (app) {
  app.get('/api/things', { preHandler: guard('things.read') }, async req =>
    db().things.findMany({ where: req.user.global ? {} : { org_id: req.user.org_id } }));
  app.post('/api/things', { preHandler: guard('things.write') }, async req => {
    const d = parse(z.object({ name: zx.str() }), req.body);
    const { id } = await db().things.create({ data: { org_id: req.user.org_id, name: d.name } });
    await audit(req, { area: 'things', action: 'crear', detail: { id } });
    return { id };
  });
}
```
- Toda ruta /api requiere sesión (ya validada en hook global). `req.user` = { id, org_id, username, full_name, roles[{id,code,name}], perms[], level, global, phi, patient_id }.
- `guard(perm | [perms])` → 403 + bitácora de acceso denegado. Sin guard = cualquier usuario autenticado.
- Acceso a datos con Prisma Client: `db().<tabla>` (dentro de `await tx(async () => …)` devuelve el cliente transaccional). Para reportes con joins/agregados: `await all(sql, ...params)` / `await get(...)` (SQL parametrizado vía `prisma.$queryRawUnsafe`, `?` como marcador). Todo es asíncrono: siempre `await`.
- Filtra SIEMPRE por organización con `orgScope(req, alias)` en SQL o `{ org_id }` en Prisma (usuarios `global` ven todo), u `await owned(req, 'tabla', id)` (404 si es de otra org).
- `await audit(req, {area, action, result?, severity?, detail?, patient_id?})` en toda escritura y en lecturas de datos clínicos/sensibles.
- Errores: `fail(status, 'mensaje en español')`. Violaciones de restricciones de PostgreSQL → 409 automático (mensaje del RAISE EXCEPTION de los triggers).
- Esquema en `prisma/schema.prisma`. Cambios: editar el esquema y crear una migración nueva en `prisma/migrations/` (`npx prisma migrate dev --name x`).
- Datos demo: `import { isFresh } from '../db.js'` y si `isFresh` inserta seeds dentro de tu plugin (usuarios/roles/profesionales/pacientes ya existen, ver db.js).
- Permisos: catálogo `PERMISSIONS` en db.js (no inventes nuevos códigos).
- Descargas: `reply.header('Content-Type','text/csv; charset=utf-8').header('Content-Disposition','attachment; filename="x.csv"').send(texto)`.
- Test: un archivo `backend/test/<modulo>.test.js` con `node:test` usando `app.inject` (ver test/smoke.test.js). `npm test` usa la base `medicalsys_test` y la re-siembra por archivo. NO levantes el servidor en el puerto 3000.

## Frontend
- Cada `frontend/src/modules/<x>/index.jsx` exporta `routes` y `nav` (registro automático, ver routes.js y modules/account/index.jsx):
```jsx
export const routes = [{ path: '/patients/:id', element: <PatientDetail />, perm: 'patients.read' }];
export const nav = [{ group: 'Clínica', label: 'Pacientes', path: '/patients', icon: 'users', perm: 'patients.read', order: 20, quick: true }];
```
  Grupos: '' (Inicio), 'Clínica', 'Agenda', 'Organización', 'Seguridad', 'Plataforma', 'Mi portal'. Iconos: ver components/Icon.jsx.
- Usa SOLO: `components/ui.jsx` (useApi, Async, Table, Modal, useConfirm, Tabs, Field, Check, Select, Badge, Alert, Button, Card, PageHeader, Progress, Empty, Loading, toast, attempt, Icon), `lib/api.js` (api, qs, download), `lib/auth.jsx` (useAuth → me, can, hasRole; <Can perm>), `lib/format.js` (fmt, todayISO, addDays, formData). Clases CSS existentes en index.css (grid grid-2/3/4, stack, row, card, form-grid, full, kv, tabs, timeline, badge, alert, btn…). Estilos nuevos: inline mínimo o un `<x>.css` propio importado en tu módulo.
- Colores: solo variables CSS (var(--primary), var(--accent)…). Verde = acción principal/selección; naranja (tone="warn") = pendiente/avisos. Sin emojis. Labels visibles en todos los campos. Botones de icono con aria-label.
- No uses window.alert/confirm/prompt: usa `useConfirm()` y `Modal`.
- Textos de UI en español. Oculta botones sin permiso con `can()` (el backend igual valida).
- Verifica con: `cd frontend && npx vite build --outDir <tu-carpeta-scratch-única> --emptyOutDir` (no escribas en frontend/dist).

## Rutas acordadas entre módulos
| Ruta UI | Dueño |
|---|---|
| `/` inicio | home |
| `/organization`, `/organization/branches`, `/organization/tariff`, `/organization/plan`, `/platform` | org |
| `/users`, `/users/:id`, `/roles`, `/roles/:id`, `/roles/matrix`, `/roles/compare` | security |
| `/patients`, `/patients/:id`, `/portal` | patients |
| `/agenda` (acepta `?new=1&patient=ID`), `/agenda/schedules`, `/agenda/resources` | agenda |
| `/patients/:id/record`, `/encounters/:id` (acepta `/encounters/new?patient=ID&appointment=ID`), `/studies`, `/professionals`, `/professionals/:id` | clinical |
| `/audit` | audit |

## APIs compartidas (lectura para cualquier usuario autenticado, filtradas por org)
- `GET /api/branches` → [{id,name,is_main,active}] (org)
- `GET /api/services?active=1` → [{id,code,name,type,specialty,duration_min,price_bob,requires_consent,active}] (org)
- `GET /api/professionals?active=1` → [{id,user_id,full_name,license_number,type,modality,specialties:"a, b",active}] (clinical)
- `GET /api/patients?q=` → [{id,first_name,last_name,doc_number,...}] (patients, perm patients.read)
- `GET /api/icd10?q=` (clinical) · `GET /api/specialties` (clinical)
