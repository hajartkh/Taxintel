import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { MongoClient } from 'mongodb';
import fs from 'node:fs';

// ---------- Config ----------
// Load the root .env (backend/express_server -> project root).
// A missing file is ignored, and variables already set (e.g. by compose) are never overridden.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const {
  MONGO_APP_USER,
  MONGO_APP_PASSWORD,
  MONGO_DB,
  MONGO_HOST = 'localhost',   // use "mongo" when this runs inside compose
  MONGO_PORT = '27017',
  MONGO_AUTH_SOURCE = MONGO_DB, // set to "admin" if your init script creates the app user there
} = process.env;

const PORT = Number(process.env.BACKEND_PORT ?? 8000);

for (const [name, value] of Object.entries({ MONGO_APP_USER, MONGO_APP_PASSWORD, MONGO_DB })) {
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
}

const uri =
  `mongodb://${encodeURIComponent(MONGO_APP_USER)}:${encodeURIComponent(MONGO_APP_PASSWORD)}` +
  `@${MONGO_HOST}:${MONGO_PORT}/${MONGO_DB}?authSource=${encodeURIComponent(MONGO_AUTH_SOURCE)}`;

// ---------- MongoDB ----------
// One client for the whole process: it pools connections internally.
const client = new MongoClient(uri);
await client.connect();
const db = client.db(MONGO_DB);
console.log(`Connected to MongoDB "${MONGO_DB}" at ${MONGO_HOST}:${MONGO_PORT}`);

// ---------- Express ----------
const app = express();
app.use(express.json());

async function seedEvents() {
  if (!fs.existsSync('/seed-events.json')) return;
  const seed = JSON.parse(fs.readFileSync('/seed-events.json', 'utf8'));
  let inserted = 0;
  for (const raw of seed) {
    const externalId = String(raw.externalId || '');
    if (!externalId || !raw.title || !raw.startsAt || !raw.venue) continue;
    const startsAt = new Date(raw.startsAt);
    const endsAt = raw.endsAt ? new Date(raw.endsAt) : undefined;
    if (Number.isNaN(startsAt.valueOf())) continue;
    const event = {
      source: 'allevents',
      externalId,
      title: raw.title,
      description: raw.description,
      category: raw.category || 'overig',
      startsAt,
      ...(endsAt && !Number.isNaN(endsAt.valueOf()) ? { endsAt } : {}),
      ...(typeof raw.endsAtEstimated === 'boolean' ? { endsAtEstimated: raw.endsAtEstimated } : {}),
      ...(Number.isInteger(raw.expectedAttendance) ? { expectedAttendance: raw.expectedAttendance } : {}),
      venue: raw.venue,
      ...(raw.url ? { url: raw.url } : {}),
      ...(raw.raw ? { raw: raw.raw } : {}),
      fetchedAt: raw.fetchedAt ? new Date(raw.fetchedAt) : new Date(),
    };
    const result = await db.collection('events').updateOne(
      { source: event.source, externalId: event.externalId },
      { $set: event },
      { upsert: true },
    );
    if (result.upsertedCount) inserted++;
  }
  console.log(`Seeded ${inserted} of ${seed.length} events`);
}

app.get('/api/health', async (_req, res) => {
  try {
    await db.command({ ping: 1 });
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.get('/api/events', async (_req, res) => {
  try {
    const events = await db
      .collection('events')
      .find(
        {},
        {
          projection: {
            source: 1,
            externalId: 1,
            title: 1,
            description: 1,
            category: 1,
            startsAt: 1,
            endsAt: 1,
            endsAtEstimated: 1,
            expectedAttendance: 1,
            venue: 1,
            url: 1,
          },
        },
      )
      .limit(200)
      .toArray();
    res.json(events);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load events' });
  }
});

await seedEvents();

const server = app.listen(PORT, () => console.log(`API listening on :${PORT}`));

// ---------- Graceful shutdown ----------
async function shutdown() {
  server.close();
  await client.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);