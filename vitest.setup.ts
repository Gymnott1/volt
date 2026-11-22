// Loads .env for local DB integration tests (skipped automatically when DATABASE_URL is absent).
import { existsSync } from 'node:fs';

if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
