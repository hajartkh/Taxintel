import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';

// Load the root .env (backend/express_server -> project root).
// A missing file is ignored, and variables already set (e.g. by compose) are never overridden.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const {
  MONGO_APP_USER,
  MONGO_APP_PASSWORD,
  MONGO_DB,
  MONGO_HOST = 'localhost',   // use "mongo" when this runs inside compose
  MONGO_PORT = '27017',
  MONGO_AUTH_SOURCE = MONGO_DB, // set to "admin" if your init script creates the app user there
} = process.env;

for (const [name, value] of Object.entries({ MONGO_APP_USER, MONGO_APP_PASSWORD, MONGO_DB })) {
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
}

const uri =
  `mongodb://${encodeURIComponent(MONGO_APP_USER)}:${encodeURIComponent(MONGO_APP_PASSWORD)}` +
  `@${MONGO_HOST}:${MONGO_PORT}/${MONGO_DB}?authSource=${encodeURIComponent(MONGO_AUTH_SOURCE)}`;

// One client for the whole process: it pools connections internally.
export const client = new MongoClient(uri);
await client.connect();
export const db = client.db(MONGO_DB);
console.log(`Connected to MongoDB "${MONGO_DB}" at ${MONGO_HOST}:${MONGO_PORT}`);
