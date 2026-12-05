-- El tarifario del admin. de plataforma es el precio mensual de cada plan de suscripción
ALTER TABLE "plans" ADD COLUMN "price_bob" DOUBLE PRECISION NOT NULL DEFAULT 0;
UPDATE "plans" SET "price_bob" = 350 WHERE "name" = 'Básico';
UPDATE "plans" SET "price_bob" = 1200 WHERE "name" = 'Profesional';
