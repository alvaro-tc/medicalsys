# MedicalSys Light

Sistema clínico multi-organización con roles, basado en `req.md` (RF-01 a RF-62).

**Stack:** backend Node.js 22 + Fastify 5 + PostgreSQL con Prisma ORM + zod · frontend React 19 + Vite + react-router 7.

## Arranque
```bash
docker compose up -d   # PostgreSQL en localhost:5433 (o define DATABASE_URL)
npm run setup      # instala backend y frontend (genera Prisma Client)
npm run dev        # aplica migraciones; API :3000 + Vite :5173 (abrir http://localhost:5173)
# producción
npm run build && npm start   # todo en http://localhost:3000
npm test           # pruebas de backend (usan la base medicalsys_test)
npm run reset-db   # prisma migrate reset (se re-siembra al iniciar)
```
Requiere Node.js 22. `DATABASE_URL` por defecto: `postgresql://medicalsys:medicalsys@localhost:5433/medicalsys`.

## Usuarios demo (clave `Medical2026!`)
Se ingresa con el **correo**: `<usuario>@medicalsys.bo` (ej. `admin@medicalsys.bo`).

| Usuario | Rol |
|---|---|
| plataforma | Admin. de plataforma |
| osi | OSI (cuentas y roles, sin auditoría) |
| auditor / auditorext | Auditor interno / externo |
| admin | Admin. de organización |
| medico, medica2 | Médico |
| pasante | Pasante de medicina |
| enfermeria | Enfermería |
| laboratorio | Laboratorio |
| recepcion | Recepción (Clínica San Gabriel) |
| norte, norteadmin | Recepción / Admin. del Centro Médico Norte (2.ª org) |
| paciente | Paciente (portal de accesos) |
| nuevo | Recepción con contraseña temporal (fuerza cambio) |

## Estructura
```
backend/prisma/
  schema.prisma modelo de datos (Prisma)
  migrations/   SQL de PostgreSQL + CHECK, índices parciales y triggers (encuentro firmado inmutable, bitácora inmutable, una casa matriz)
backend/src/
  db.js         Prisma Client, transacciones, catálogo de permisos, roles y semilla
  core.js       sesión, guard(perm), bitácora encadenada por hash, helpers
  app.js        Fastify: auth, buscador global, carga automática de modules/*
  modules/      org, users, roles, patients, portal, agenda, clinical, studies, professionals, audit, home
frontend/src/
  components/   ui.jsx (Table, Modal, Tabs, useApi, …) + Icon.jsx
  layout/       Shell (menú por permisos, Ctrl+K, aviso de sesión), Login, cambio de contraseña
  modules/      una carpeta por módulo; cada index.jsx exporta routes y nav (registro automático)
```
Contrato entre módulos: `CONVENTIONS.md`.

## Seguridad y roles
- Permisos `area.funcion` asignados por rol (matriz editable, exportable a Excel). Asignaciones con vigencia y nivel de información protegida (0–3).
- Sin niveles: cada persona gestiona solo los roles que sus roles pueden asignar (y nunca los propios); roles asignables configurables.
- Un rol por persona: los roles se planifican antes; al editar a una persona se cambia su rol (el anterior queda en el historial).
- Segregación por permisos (`PERM_CONFLICTS` en db.js): administrar accesos no se combina con auditoría ni historia clínica; plataforma no ve datos de pacientes. Ningún rol accede a todo.
- Sesión por cookie HttpOnly, 30 min de inactividad con aviso a los 28; bloqueo tras 5 intentos fallidos.
- Toda acción relevante y todo acceso denegado queda en la bitácora; cada fila guarda el hash de la anterior (verificable desde Auditoría).
- Acceso entre centros: el paciente ve la solicitud y su código de 6 dígitos en su portal; autoriza allí o dicta el código al centro.

## Fuera de alcance
WhatsApp y facturación no están incluidos (ni mensajería, ni facturas, ni sus límites de plan).
