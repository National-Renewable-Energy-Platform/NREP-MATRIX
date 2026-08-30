/**
 * Adds the `systemAdmin` boolean field to the profiles collection — the
 * capability flag that drives isSystemAdmin()/requireSystemAdmin() for the
 * technical System Administrator role (separate from the Strategic Matrix
 * Admin `role` field). Idempotent — safe to re-run.
 *
 * Run this once: node --env-file=.env.local scripts/add-system-admin-field.mjs
 * Then grant it to your first System Admin with scripts/make-system-admin.mjs.
 */
import { Client, Databases } from 'node-appwrite';
import { DATABASE_ID, COLLECTIONS, requireEnv } from './appwrite-shared.mjs';

const { endpoint, projectId, apiKey } = requireEnv();
const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const databases = new Databases(client);

async function addAttr(fn) {
  try { await fn(); console.log('  ✓ Added'); }
  catch (e) { if (e.code === 409) console.log('  ~ Already exists'); else throw e; }
}

async function main() {
  console.log('Adding systemAdmin (boolean, default false) to profiles collection...');
  await addAttr(() => databases.createBooleanAttribute(DATABASE_ID, COLLECTIONS.PROFILES, 'systemAdmin', false, false));
  console.log('\nDone. Wait ~10 seconds for Appwrite to index the new field, then restart npm run dev.');
  console.log('Next: node --env-file=.env.local scripts/make-system-admin.mjs you@example.com');
}

main().catch(e => { console.error(e.message); process.exit(1); });
