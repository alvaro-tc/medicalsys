// Base de datos de pruebas (separada de la de desarrollo): se vacía y se vuelve a sembrar en cada archivo de test.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://medicalsys:medicalsys@localhost:5433/medicalsys_test';
process.env.DB_RESET = '1';
