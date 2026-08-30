import { NextResponse } from 'next/server';
import { ID, Query } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { getSystemSettings } from '@/lib/system-settings';

export const dynamic = 'force-dynamic';

/**
 * "Test Comments Service" — round-trips a throwaway comment against the
 * configured test target (System Configuration → testTargetCode, default
 * 1.3.1) to confirm the comments collection is writable/readable/deletable
 * end to end. This is a System Admin diagnostic, not a Matrix Admin tool.
 *
 * This writes/deletes the document directly rather than going through
 * POST /api/targets/[id]/comments, so it does NOT trigger notifyNewComment —
 * a "test" run shouldn't email real section members. (It also does not send
 * any email itself — see the "Test Notifications" note if that's ever added.)
 */
export async function POST(req: Request) {
  try {
    const { profile, userId, name } = await requireUser(req);
    requireSystemAdmin(profile);

    const settings = await getSystemSettings();
    if (!settings.diagnosticsEnabled) {
      throw new ApiAuthError('Diagnostics are disabled in System Configuration.', 409);
    }
    const testTargetCode = settings.testTargetCode;

    const { databases } = getAdminClient();

    const targetRes = await databases.listDocuments(DATABASE_ID, COLLECTIONS.TARGETS, [
      Query.equal('code', testTargetCode),
      Query.limit(1),
    ]);
    const target = targetRes.documents[0];
    if (!target) {
      throw new ApiAuthError(`Test target ${testTargetCode} was not found.`, 404);
    }

    const comment = await databases.createDocument(DATABASE_ID, COLLECTIONS.COMMENTS, ID.unique(), {
      targetId: target.$id,
      userId,
      userName: name,
      body: '[SYSTEM TEST] Automated health check — safe to ignore.',
      createdAt: new Date().toISOString(),
    });

    await databases.deleteDocument(DATABASE_ID, COLLECTIONS.COMMENTS, comment.$id);

    return NextResponse.json({ ok: true, message: `Created and deleted a test comment on ${testTargetCode}.` });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ ok: false, error: 'Comment round-trip failed.' }, { status: 500 });
  }
}
