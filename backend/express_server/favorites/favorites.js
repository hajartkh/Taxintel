import { Router } from 'express';
import { ObjectId } from 'mongodb';

const LIST = 'favorites'; // name of the driverLists document with the starred events
const MAX_ROUTES = 100;
const MAX_STOPS = 10;
const EVENT_FIELDS = { title: 1, startsAt: 1, endsAt: 1, 'venue.name': 1 };

export async function ensureFavoriteIndexes(db) {
  await db.collection('driverLists').createIndex({ driverId: 1, name: 1 }, { unique: true });
  await db.collection('savedRoutes').createIndex({ driverId: 1, createdAt: -1 });
}

/** Trimmed text of 1 to 100 characters, or null. */
function cleanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && name.length <= 100 ? name : null;
}

/** Only the known fields of the stops, or null when something is wrong. */
function cleanStops(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_STOPS) return null;
  const stops = value.map((stop) => ({ name: cleanName(stop?.name), lat: stop?.lat, lng: stop?.lng }));
  const valid = ({ name, lat, lng }) =>
    name && Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
  return stops.every(valid) ? stops : null;
}

/** Starred events and routes. Every query has the driverId, so drivers only reach their own. */
export function createFavorites(db) {
  const events = db.collection('events');
  const lists = db.collection('driverLists');
  const savedRoutes = db.collection('savedRoutes');
  const router = Router();

  router.param('id', (req, res, next, id) => {
    if (!/^[0-9a-f]{24}$/i.test(id)) return res.status(404).json({ error: 'not_found' });
    req.itemId = new ObjectId(id);
    next();
  });

  router.get('/', async (req, res) => {
    const driverId = req.driver._id;
    const list = await lists.findOne({ driverId, name: LIST });
    const ids = (list?.items ?? []).map((item) => item.refId);
    res.json({
      events: await events.find({ _id: { $in: ids } }, { projection: EVENT_FIELDS }).toArray(),
      routes: await savedRoutes.find({ driverId }, { projection: { driverId: 0 } }).sort({ createdAt: -1 }).toArray(),
    });
  });

  router.put('/events/:id', async (req, res) => {
    const event = await events.findOne({ _id: req.itemId }, { projection: EVENT_FIELDS });
    if (!event) return res.status(404).json({ error: 'not_found' });
    const list = { driverId: req.driver._id, name: LIST };
    const now = new Date();
    await lists.updateOne(list, { $setOnInsert: { items: [], createdAt: now } }, { upsert: true });
    await lists.updateOne(
      { ...list, 'items.refId': { $ne: event._id } },
      { $push: { items: { kind: 'event', refId: event._id, addedAt: now } }, $set: { updatedAt: now } },
    );
    res.json(event);
  });

  router.delete('/events/:id', async (req, res) => {
    await lists.updateOne(
      { driverId: req.driver._id, name: LIST },
      { $pull: { items: { refId: req.itemId } }, $set: { updatedAt: new Date() } },
    );
    res.status(204).end();
  });

  router.post('/routes', async (req, res) => {
    const driverId = req.driver._id;
    const name = cleanName(req.body?.name);
    const stops = cleanStops(req.body?.stops);
    if (!name || !stops) return res.status(400).json({ error: 'invalid_route' });
    if ((await savedRoutes.countDocuments({ driverId })) >= MAX_ROUTES) {
      return res.status(409).json({ error: 'too_many_routes' });
    }
    const route = { name, stops, createdAt: new Date() };
    const { insertedId } = await savedRoutes.insertOne({ driverId, ...route });
    res.status(201).json({ _id: insertedId, ...route });
  });

  router.patch('/routes/:id', async (req, res) => {
    const name = cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: 'invalid_name' });
    const { matchedCount } = await savedRoutes.updateOne(
      { _id: req.itemId, driverId: req.driver._id },
      { $set: { name } },
    );
    if (!matchedCount) return res.status(404).json({ error: 'not_found' });
    res.json({ name });
  });

  router.delete('/routes/:id', async (req, res) => {
    await savedRoutes.deleteOne({ _id: req.itemId, driverId: req.driver._id });
    res.status(204).end();
  });

  return router;
}
