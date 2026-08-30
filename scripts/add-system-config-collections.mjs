/**
 * Creates the system_settings (singleton diagnostic config) and
 * system_audit_log (append-only technical audit trail) collections used by
 * the System Administration area — plus seeds the one system_settings row
 * with sane defaults. Idempotent: safe to re-run.
 *
 * Neither collection grants any client (`role:member`) read/write permission
 * — only the server-side API key (used via getAdminClient()) can touch them.
 * No API keys, credentials, or other collection/database identifiers are
 * ever stored in these documents.
 *
 * Run this once: node --env-file=.env.local scripts/add-system-config-collections.mjs
 */
import { Client, Databases } from 'node-appwrite';
import { DATABASE_ID as DB, COLLECTIONS, SYSTEM_SETTINGS_DOC_ID as SETTINGS_DOC_ID, requireEnv } from './appwrite-shared.mjs';

const { endpoint, projectId, apiKey } = requireEnv();
const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const databases = new Databases(client);

async function step(label, fn) {
  try {
    await fn();
    console.log(`  ✓ ${label}`);
  } catch (e) {
    if (e.code === 409) console.log(`  ~ ${label} (already exists)`);
    else throw e;
  }
}

async function main() {
  console.log('Creating system_settings collection...');
  // No permissions array => only the API key (admin client) can read/write.
  await step('collection: system_settings', () =>
    databases.createCollection(DB, COLLECTIONS.SYSTEM_SETTINGS, 'System Settings', [], false, true));
  await step('field: testTargetCode', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'testTargetCode', 32, false, '1.3.1'));
  await step('field: expectedTargetCount', () =>
    databases.createIntegerAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'expectedTargetCount', false, 0, 5000, 72));
  await step('field: staleDataThresholdDays', () =>
    databases.createIntegerAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'staleDataThresholdDays', false, 1, 3650, 30));
  await step('field: lowProgressThreshold', () =>
    databases.createIntegerAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'lowProgressThreshold', false, 0, 100, 20));
  await step('field: healthCheckRefreshIntervalSeconds', () =>
    databases.createIntegerAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'healthCheckRefreshIntervalSeconds', false, 30, 3600, 300));
  await step('field: diagnosticsEnabled', () =>
    databases.createBooleanAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'diagnosticsEnabled', false, true));
  await step('field: notificationTestRecipient', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'notificationTestRecipient', 256, false));
  await step('field: maintenanceModeEnabled', () =>
    databases.createBooleanAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'maintenanceModeEnabled', false, false));
  await step('field: maintenanceMessage', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'maintenanceMessage', 512, false));
  await step('field: updatedBy', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'updatedBy', 64, false));
  await step('field: updatedByName', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'updatedByName', 128, false));
  await step('field: updatedAt', () =>
    databases.createDatetimeAttribute(DB, COLLECTIONS.SYSTEM_SETTINGS, 'updatedAt', false));

  console.log('\nCreating system_audit_log collection...');
  await step('collection: system_audit_log', () =>
    databases.createCollection(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'System Audit Log', [], false, true));
  await step('field: actorUserId', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'actorUserId', 64, true));
  await step('field: actorName', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'actorName', 128, true));
  await step('field: actorEmail', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'actorEmail', 256, true));
  await step('field: action', () =>
    databases.createEnumAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'action', [
      'system_admin_granted',
      'system_admin_revoked',
      'password_reset',
      'diagnostic_config_updated',
      'maintenance_setting_updated',
      'diagnostic_cleanup_failed',
    ], true));
  await step('field: target', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'target', 256, false));
  await step('field: metadata', () =>
    databases.createStringAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'metadata', 1024, false));
  await step('field: createdAt', () =>
    databases.createDatetimeAttribute(DB, COLLECTIONS.SYSTEM_AUDIT_LOG, 'createdAt', true));

  console.log('\nWaiting ~10s for Appwrite to finish indexing before seeding...');
  await new Promise((r) => setTimeout(r, 10000));

  console.log('\nSeeding default system_settings row (if missing)...');
  try {
    await databases.getDocument(DB, COLLECTIONS.SYSTEM_SETTINGS, SETTINGS_DOC_ID);
    console.log('  ~ default row already exists');
  } catch (e) {
    if (e.code !== 404) throw e;
    await databases.createDocument(DB, COLLECTIONS.SYSTEM_SETTINGS, SETTINGS_DOC_ID, {
      testTargetCode: '1.3.1',
      expectedTargetCount: 72,
      staleDataThresholdDays: 30,
      lowProgressThreshold: 20,
      healthCheckRefreshIntervalSeconds: 300,
      diagnosticsEnabled: true,
      notificationTestRecipient: null,
      maintenanceModeEnabled: false,
      maintenanceMessage: null,
      updatedBy: null,
      updatedByName: null,
      updatedAt: new Date().toISOString(),
    }); // no permissions passed — server (API key) access only, per collection default
    console.log('  ✓ seeded default row');
  }

  console.log('\nDone. Restart npm run dev.');
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
