-- El OSI gestiona las cuentas y roles de todas las organizaciones: como el admin. de plataforma, no pertenece a ningún centro médico.
UPDATE "users" SET "org_id" = NULL WHERE "id" IN (
  SELECT ur."user_id" FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."role_id" WHERE r."code" = 'security_officer' AND ur."revoked_at" IS NULL);
