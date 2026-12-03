-- Catálogo de roles: sin Encargado de tarifario ni Gestor de profesionales; Coordinador de agenda pasa a Recepcionista.
-- Quien tuviera uno de los roles eliminados conserva su historial: el rol solo se borra si nadie lo usó.
DELETE FROM "roles" r WHERE r."code" IN ('tariff_clerk', 'staff_manager') AND NOT EXISTS (SELECT 1 FROM "user_roles" ur WHERE ur."role_id" = r."id");
UPDATE "roles" SET "name" = 'Recepcionista' WHERE "code" = 'scheduler';

-- Cuenta del OSI
UPDATE "users" SET "username" = 'osi', "email" = 'osi@medicalsys.bo' WHERE "email" = 'seguridad@medicalsys.bo';
