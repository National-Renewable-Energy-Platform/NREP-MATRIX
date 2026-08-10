/**
 * NREP Matrix — Appwrite Fix Script
 * Checks and fixes:
 * 1. Storage bucket permissions (so all users can upload files)
 * 2. Missing fields in targets collection (updatedAt, updatedBy, scoreUser, scoreAdmin, scoreSuperAdmin)
 * 3. Missing fields in pending_updates (mukisaStatus, mukisaNote, mukisaAt)
 *
 * Run: node --env-file=.env.local scripts/fix-appwrite.mjs
 */

import { Client, Databases, Storage, Permission, Role } from 'node-appwrite';

const endpoint  = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
const apiKey    = process.env.APPWRITE_API_KEY;

if (!endpoint || !projectId || !apiKey) {
  console.error('❌ Missing .env.local variables');
  process.exit(1);
}

const client    = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const databases = new Databases(client);
const storage   = new Storage(client);
const DB        = 'nrep_matrix_db';
const BUCKET    = 'reports_bucket';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function tryAdd(fn, name) {
  try {
    await fn();
    console.log(`  ✓ Added: ${name}`);
  } catch (e) {
    if (e.code === 409) {
      console.log(`  ~ Already exists: ${name}`);
    } else {
      console.error(`  ✗ Failed ${name}: ${e.message}`);
    }
  }
  await sleep(300);
}

async function main() {
  console.log('\n━━━ NREP Appwrite Fix Script ━━━\n');

  // ── 1. Fix storage bucket permissions ─────────────────────────────────────
  console.log('1. Fixing storage bucket permissions...');
  try {
    await storage.updateBucket(BUCKET, 'Reports', [
      Permission.read(Role.users()),
      Permission.create(Role.users()),
      Permission.update(Role.users()),
      Permission.delete(Role.users()),
    ], undefined, undefined, undefined, 10 * 1024 * 1024); // 10 MB max
    console.log('  ✓ Bucket permissions updated (all users can upload/download)');
  } catch (e) {
    console.error('  ✗ Bucket update failed:', e.message);
    // Try creating bucket if it doesn't exist
    try {
      await storage.createBucket(BUCKET, 'Reports', [
        Permission.read(Role.users()),
        Permission.create(Role.users()),
        Permission.update(Role.users()),
        Permission.delete(Role.users()),
      ], undefined, undefined, undefined, 10 * 1024 * 1024);
      console.log('  ✓ Bucket created');
    } catch (e2) {
      if (e2.code !== 409) console.error('  ✗ Bucket creation failed:', e2.message);
    }
  }

  // ── 2. Add missing fields to targets ──────────────────────────────────────
  console.log('\n2. Checking targets collection fields...');
  await tryAdd(() => databases.createDatetimeAttribute(DB, 'targets', 'updatedAt', false),   'targets.updatedAt');
  await tryAdd(() => databases.createStringAttribute(DB, 'targets', 'updatedBy', 64, false), 'targets.updatedBy');
  await tryAdd(() => databases.createIntegerAttribute(DB, 'targets', 'scoreUser', false, 0, 150),       'targets.scoreUser');
  await tryAdd(() => databases.createIntegerAttribute(DB, 'targets', 'scoreAdmin', false, 0, 150),      'targets.scoreAdmin');
  await tryAdd(() => databases.createIntegerAttribute(DB, 'targets', 'scoreSuperAdmin', false, 0, 150), 'targets.scoreSuperAdmin');
  await tryAdd(() => databases.createIntegerAttribute(DB, 'targets', 'scoreManual', false, 0, 100),     'targets.scoreManual');

  // ── 3. Add missing fields to pending_updates ───────────────────────────────
  console.log('\n3. Checking pending_updates collection fields...');
  await tryAdd(() => databases.createEnumAttribute(DB, 'pending_updates', 'mukisaStatus', ['pending','approved','rejected'], false), 'pending_updates.mukisaStatus');
  await tryAdd(() => databases.createStringAttribute(DB, 'pending_updates', 'mukisaNote', 2048, false),   'pending_updates.mukisaNote');
  await tryAdd(() => databases.createDatetimeAttribute(DB, 'pending_updates', 'mukisaAt', false),          'pending_updates.mukisaAt');
  await tryAdd(() => databases.createStringAttribute(DB, 'pending_updates', 'targetDescription', 1024, false), 'pending_updates.targetDescription');

  // ── 4. Add missing fields to yearly_records ────────────────────────────────
  console.log('\n4. Checking yearly_records collection fields...');
  await tryAdd(() => databases.createStringAttribute(DB, 'yearly_records', 'uploadedByName', 128, false), 'yearly_records.uploadedByName');
  await tryAdd(() => databases.createStringAttribute(DB, 'yearly_records', 'uploadedBy', 64, false),      'yearly_records.uploadedBy');

  console.log('\n━━━ Done ━━━');
  console.log('Wait ~30 seconds for Appwrite to index new fields, then redeploy:\n');
  console.log('  vercel --prod\n');
}

main().catch(e => { console.error(e); process.exit(1); });
