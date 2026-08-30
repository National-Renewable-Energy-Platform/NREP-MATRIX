/**
 * Revokes the technical System Administrator capability from an existing
 * profile, directly via the API key. This does NOT touch their Strategic
 * Matrix `role`, `sectionSlugs`, or `status` — only the `systemAdmin` flag.
 * Idempotent — safe to re-run for the same account.
 *
 * Refuses to remove the LAST remaining System Administrator, same as the
 * /admin/system → System Admin Management UI — so the technical role can
 * never be locked out entirely. Pass --force to override in a genuine
 * emergency (e.g. decommissioning the only System Admin account on purpose).
 *
 * Usage: node --env-file=.env.local scripts/revoke-system-admin.mjs you@example.com
 */
import { Client, Databases, Query } from 'node-appwrite';
import { DATABASE_ID, COLLECTIONS, requireEnv } from './appwrite-shared.mjs';

const { endpoint, projectId, apiKey } = requireEnv();
const email = process.argv[2];
const force = process.argv.includes('--force');

if (!email) {
  console.error('Usage: node --env-file=.env.local scripts/revoke-system-admin.mjs you@example.com [--force]');
  process.exit(1);
}

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const databases = new Databases(client);

async function main() {
  const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [Query.equal('email', email), Query.limit(1)]);
  const profile = res.documents[0];
  if (!profile) {
    console.error(`No profile found for ${email}.`);
    process.exit(1);
  }
  if (profile.systemAdmin !== true) {
    console.log(`${email} is not currently a System Administrator. Nothing to do.`);
    return;
  }

  const currentAdmins = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [
    Query.equal('systemAdmin', true),
    Query.limit(2),
  ]);
  if (currentAdmins.total <= 1 && !force) {
    console.error(
      `Refusing: ${email} is the LAST remaining System Administrator. Grant the capability to another ` +
      `account first (scripts/make-system-admin.mjs), or re-run with --force if you really mean to remove it entirely.`
    );
    process.exit(1);
  }

  await databases.updateDocument(DATABASE_ID, COLLECTIONS.PROFILES, profile.$id, {
    systemAdmin: false,
  });

  console.log(`${email} is no longer a System Administrator. Their Strategic Matrix role ("${profile.role}") and sections are unchanged.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
