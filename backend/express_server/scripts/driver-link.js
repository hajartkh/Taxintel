// Adds a driver (if new) and prints a one-time link to choose a password. No mail needed.
//   npm run driver-link -- sam@example.com "Sam Peeters"
import { cleanEmail, createResetLink, ensureAuthIndexes, isValidEmail } from '../auth/auth.js';
import { client, db } from '../db.js';

const email = cleanEmail(process.argv[2]);
const displayName = process.argv[3]?.trim();

try {
  await ensureAuthIndexes(db);
  let driver = await db.collection('drivers').findOne({ email });
  if (!driver) {
    if (!isValidEmail(email) || !displayName) {
      throw new Error('Usage: npm run driver-link -- <email> "<full name>"  (the name is only needed for a new driver)');
    }
    driver = { email, displayName, createdAt: new Date() };
    await db.collection('drivers').insertOne(driver);
    console.log(`Added ${displayName}`);
  }
  const appUrl = process.env.APP_URL ?? `http://localhost:${process.env.FRONTEND_PORT ?? 4200}`;
  console.log(`Link to choose a password (30 minutes, works once):\n${await createResetLink(db, driver._id, appUrl)}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.close();
}
