/**
 * Grants the technical System Administrator capability to an existing profile,
 * directly via the API key. This does NOT touch their Strategic Matrix `role`
 * or `sectionSlugs` — System Admin (isSystemAdmin() / requireSystemAdmin() in
 * src/lib/permissions.ts and src/lib/api-auth.ts) is a separate, orthogonal
 * capability from Matrix Administration. Idempotent — safe to re-run for the
 * same account. Use this once to bootstrap your first System Admin;
 * afterwards, existing System Admins can grant/revoke it for others from
 * /admin/system → System Admin Management, or by re-running this script.
 *
 * Requires the systemAdmin field to already exist — run
 * scripts/add-system-admin-field.mjs first if you haven't.
 *
 * Usage: node --env-file=.env.local scripts/make-system-admin.mjs you@example.com
 */
import { Client, Databases, Query } from 'node-appwrite';
import { DATABASE_ID, COLLECTIONS, requireEnv } from './appwrite-shared.mjs';

const { endpoint, projectId, apiKey } = requireEnv();
const email = process.argv[2];

if (!email) {
  console.error('Usage: node --env-file=.env.local scripts/make-system-admin.mjs you@example.com');
  process.exit(1);
}

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const databases = new Databases(client);

async function main() {
  const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [Query.equal('email', email), Query.limit(1)]);
  const profile = res.documents[0];
  if (!profile) {
    console.error(`No profile found for ${email}. Sign up in the app first, then re-run this.`);
    process.exit(1);
  }
  if (profile.status !== 'approved') {
    console.warn(`Note: ${email}'s account status is "${profile.status}", not "approved" — they won't be able to log in until that's fixed separately.`);
  }
  if (profile.systemAdmin === true) {
    console.log(`${email} is already a System Administrator. Nothing to do.`);
    return;
  }

  await databases.updateDocument(DATABASE_ID, COLLECTIONS.PROFILES, profile.$id, {
    systemAdmin: true,
  });

  console.log(`${email} is now a System Administrator (technical). Their Strategic Matrix role ("${profile.role}") and sections are unchanged.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
