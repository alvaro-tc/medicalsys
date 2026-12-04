-- Suscripción con vigencia: la organización tiene el plan activo si active = 1 y plan_until no pasó.
ALTER TABLE "organizations" ADD COLUMN "plan_until" TEXT;
UPDATE "organizations" SET "plan_until" = '2027-12-31' WHERE "plan_until" IS NULL;

-- Doble factor de autenticación (TOTP) obligatorio
ALTER TABLE "users" ADD COLUMN "totp_secret" TEXT;
ALTER TABLE "users" ADD COLUMN "totp_enabled" INTEGER NOT NULL DEFAULT 0;

-- Matriz de roles actualizada (Matriz de Roles.xlsx):
--   sin "Acceso otro centro (OTP)"; organización, sucursales y tarifario pasan al admin. de plataforma;
--   el admin. de organización conserva la consulta de su suscripción.
DELETE FROM "permissions" WHERE "code" = 'patients.cross';
DELETE FROM "role_permissions" WHERE "perm_code" IN ('org.manage', 'org.tariff') AND "role_id" = (SELECT "id" FROM "roles" WHERE "code" = 'org_admin');
INSERT INTO "role_permissions" ("role_id", "perm_code")
  SELECT r."id", p."code" FROM "roles" r, "permissions" p WHERE r."code" = 'platform_admin' AND p."code" IN ('org.manage', 'org.tariff')
  ON CONFLICT DO NOTHING;

-- Cuentas personales con el estándar nombre.apellido (ya no por rol)
UPDATE "users" u SET "username" = v.username, "email" = v.username || '@medicalsys.bo', "full_name" = v.full_name
FROM (VALUES
  ('plataforma', 'alvaro.torrez', 'Álvaro Ariel Torrez Calle'),
  ('osi', 'camila.rodas', 'Camila Nicole Rodas Miranda'),
  ('auditor', 'ines.salazar', 'Inés Salazar'),
  ('auditorext', 'pablo.aguilar', 'Pablo Aguilar'),
  ('admin', 'jose.yujra', 'Jose Antonio Favian Yujra Yana'),
  ('norteadmin', 'elsa.montano', 'Elsa Montaño'),
  ('medico', 'franco.parra', 'Franco Jhoel Parra Aguilar'),
  ('medica2', 'silvia.ramos', 'Dra. Silvia Ramos'),
  ('pasante', 'diego.cespedes', 'Diego Céspedes'),
  ('enfermeria', 'carmen.flores', 'Carmen Flores'),
  ('laboratorio', 'hugo.rivera', 'Hugo Rivera'),
  ('recepcion', 'juan.claros', 'Juan José Claros Suntura'),
  ('norte', 'marco.herrera', 'Marco Herrera'),
  ('paciente', 'maria.quispe', 'María Quispe Mamani'),
  ('nuevo', 'lucas.molina', 'Lucas Molina')
) AS v(old, username, full_name)
WHERE u."username" = v.old AND u."email" = v.old || '@medicalsys.bo';
