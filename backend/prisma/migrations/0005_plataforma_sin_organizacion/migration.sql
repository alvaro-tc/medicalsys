-- El administrador de plataforma gestiona todas las organizaciones, planes y suscripciones: no pertenece a ningún centro médico.
ALTER TABLE "users" ALTER COLUMN "org_id" DROP NOT NULL;
UPDATE "users" SET "org_id" = NULL WHERE "id" IN (
  SELECT ur."user_id" FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."role_id" WHERE r."code" = 'platform_admin' AND ur."revoked_at" IS NULL);
