import fs from 'fs';
import { Redis } from '@upstash/redis';

// On Vercel the data lives in Upstash Redis. On your laptop (no Redis keys) it falls back to data.json.
const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redis = url && token ? new Redis({ url, token }) : null;
const KEY = 'keyhole-db';
const FILE = 'data.json';
const empty = () => ({ users: {}, sessions: {}, codes: {}, challenges: {} });

function check() {
  if (!redis && process.env.VERCEL) throw new Error('Database not connected. Add Upstash Redis under Storage in Vercel.');
}
export async function load() {
  check();
  if (redis) return (await redis.get(KEY)) || empty();
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return empty(); }
}
export async function save(db) {
  check();
  if (redis) { await redis.set(KEY, db); return; }
  fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
}
