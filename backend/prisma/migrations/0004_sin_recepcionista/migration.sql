-- Recepcionista (scheduler) duplicaba a Recepción: se elimina. Igual que en 0003, solo si nadie lo usó, para conservar el historial.
DELETE FROM "roles" r WHERE r."code" = 'scheduler' AND NOT EXISTS (SELECT 1 FROM "user_roles" ur WHERE ur."role_id" = r."id");
