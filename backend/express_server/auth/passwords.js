import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

export const MIN_PASSWORD = 12;
const MAX_PASSWORD = 128; // hashing is slow on purpose: do not let anyone send a huge password

// OWASP recommendation for scrypt. Stored in the hash, so it can be raised later.
const COST = { N: 2 ** 15, r: 8, p: 3 };

const derive = (password, salt, { N, r, p }) =>
  scryptAsync(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r });

export const isValidPassword = (password) =>
  typeof password === 'string' && password.length >= MIN_PASSWORD && password.length <= MAX_PASSWORD;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

// Checked when there is no account (or no password yet), so that takes just as long as a wrong password.
const NO_ACCOUNT = await hashPassword(randomBytes(32).toString('hex'));

export async function verifyPassword(password, stored = NO_ACCOUNT) {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD) return false;
  const [, N, r, p, salt, hash] = stored.split('$');
  const actual = await derive(password, Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(actual, Buffer.from(hash, 'base64'));
}
