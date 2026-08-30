import { NextResponse } from 'next/server';
import { Query, Messaging } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS, BUCKET_REPORTS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

type CheckStatus = 'ok' | 'fail';

interface HealthCheck {
  key: string;
  label: string;
  status: CheckStatus;
  detail?: string;
  lastCheckedAt: string;
}

/** Checks whose failure makes the whole platform UNAVAILABLE, not just DEGRADED. */
const CRITICAL_KEYS = new Set(['auth', 'database']);

/**
 * Service Health — technical diagnostics only. Reachability + counts, not
 * Strategic Matrix operational content (assignments, completeness, activity).
 * That lives under /api/admin/matrix/* for the Matrix Administrator instead.
 */
export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireSystemAdmin(profile);

    const { client, databases, storage, users } = getAdminClient();
    const checks: HealthCheck[] = [];
    const now = () => new Date().toISOString();

    const run = async (key: string, label: string, fn: () => Promise<string | void>) => {
      try {
        const detail = (await fn()) ?? undefined;
        checks.push({ key, label, status: 'ok', detail, lastCheckedAt: now() });
      } catch (err) {
        console.error(`[system/overview] ${key} check failed:`, err);
        checks.push({ key, label, status: 'fail', lastCheckedAt: now() });
      }
    };

    // Authentication — reaching this line already proves the caller's JWT
    // was validated and their profile resolved.
    checks.push({ key: 'auth', label: 'Authentication (JWT verification)', status: 'ok', detail: `as ${profile.email}`, lastCheckedAt: now() });

    await run('users_api', 'Appwrite Users API', async () => {
      await users.list([Query.limit(1)]);
    });

    await run('database', 'Database connectivity', async () => {
      // A trivial, cheap read against any collection proves the database itself is reachable.
      await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [Query.limit(1)]);
    });

    await run('profiles', 'Profiles collection', async () => {
      const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [Query.limit(1)]);
      return `${res.total} records`;
    });

    await run('targets', 'Targets collection', async () => {
      const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.TARGETS, [Query.limit(1)]);
      return `${res.total} records`;
    });

    await run('comments', 'Comments collection', async () => {
      const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.COMMENTS, [Query.limit(1)]);
      return `${res.total} records`;
    });

    await run('storage', 'Reports storage bucket', async () => {
      await storage.listFiles(BUCKET_REPORTS, [Query.limit(1)]);
    });

    await run('notifications', 'Notification/Messaging service', async () => {
      const messaging = new Messaging(client);
      await messaging.listMessages([Query.limit(1)]);
    });

    const failed = checks.filter((c) => c.status === 'fail');
    const criticalFailed = failed.some((c) => CRITICAL_KEYS.has(c.key));
    const overallStatus = failed.length === 0 ? 'HEALTHY' : criticalFailed ? 'UNAVAILABLE' : 'DEGRADED';

    return NextResponse.json({ overallStatus, checks, checkedAt: now() });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
