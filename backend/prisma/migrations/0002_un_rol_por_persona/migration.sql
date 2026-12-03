-- Los roles se planifican antes: ya no hay roles incompatibles, porque cada persona tiene un solo rol a la vez.
DROP TABLE "role_conflicts";

-- Si alguien tenía más de un rol sin revocar, se conserva el más reciente y los demás quedan revocados.
UPDATE "user_roles" ur SET "revoked_at" = to_char(timezone('utc', now()), 'YYYY-MM-DD HH24:MI:SS')
WHERE ur."revoked_at" IS NULL AND EXISTS (SELECT 1 FROM "user_roles" x WHERE x."user_id" = ur."user_id" AND x."revoked_at" IS NULL AND x."id" > ur."id");

-- Una persona, un rol a la vez (los revocados quedan como historial)
CREATE UNIQUE INDEX "user_roles_un_rol_por_persona" ON "user_roles"("user_id") WHERE "revoked_at" IS NULL;
