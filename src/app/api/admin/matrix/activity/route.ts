import { NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireMatrixAdmin, ApiAuthError } from '@/lib/api-auth';
import { getSystemSettings } from '@/lib/system-settings';

export const dynamic = 'force-dynamic';

/**
 * Cross-target activity + aggregation feed for the Matrix Administration
 * dashboard — operational oversight of Strategic Matrix submissions, not a
 * technical diagnostic. Gated by requireMatrixAdmin (Strategic Matrix Admin),
 * not the technical requireSystemAdmin.
 *
 * Also returns a read-only copy of the completeness thresholds (expected
 * target count, stale-data days, low-progress %) so the Matrix dashboard and
 * System Configuration stay in sync — those values are only EDITABLE by a
 * System Administrator (see /api/admin/system/config), never here.
 */
export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireMatrixAdmin(profile);

    const { databases } = getAdminClient();
    const [allCommentsRes, allReportsRes, allPendingUpdatesRes, settings] = await Promise.all([
      databases.listDocuments(DATABASE_ID, COLLECTIONS.COMMENTS, [Query.orderDesc('createdAt'), Query.limit(500)]),
      databases.listDocuments(DATABASE_ID, COLLECTIONS.REPORTS, [Query.orderDesc('uploadedAt'), Query.limit(500)]),
      databases.listDocuments(DATABASE_ID, COLLECTIONS.PENDING_UPDATES, [Query.orderDesc('submittedAt'), Query.limit(500)]),
      getSystemSettings(),
    ]);

    const reportCountByTarget: Record<string, number> = {};
    const reportCountByUser: Record<string, number> = {};
    const lastActivityByUser: Record<string, string> = {};
    const bumpLast = (userId: string, when: string) => {
      if (!lastActivityByUser[userId] || when > lastActivityByUser[userId]) lastActivityByUser[userId] = when;
    };

    for (const r of allReportsRes.documents as any[]) {
      reportCountByTarget[r.targetId] = (reportCountByTarget[r.targetId] ?? 0) + 1;
      reportCountByUser[r.uploadedBy] = (reportCountByUser[r.uploadedBy] ?? 0) + 1;
      bumpLast(r.uploadedBy, r.uploadedAt);
    }

    const commentCountByUser: Record<string, number> = {};
    for (const c of allCommentsRes.documents as any[]) {
      commentCountByUser[c.userId] = (commentCountByUser[c.userId] ?? 0) + 1;
      bumpLast(c.userId, c.createdAt);
    }

    const pendingUpdateCountByTarget: Record<string, number> = {};
    const pendingUpdateCountByUser: Record<string, number> = {};
    let pendingUpdateTotal = 0;
    for (const p of allPendingUpdatesRes.documents as any[]) {
      bumpLast(p.submittedBy, p.submittedAt);
      if (p.reviewStatus !== 'pending') continue;
      pendingUpdateTotal++;
      pendingUpdateCountByTarget[p.targetId] = (pendingUpdateCountByTarget[p.targetId] ?? 0) + 1;
      pendingUpdateCountByUser[p.submittedBy] = (pendingUpdateCountByUser[p.submittedBy] ?? 0) + 1;
    }

    return NextResponse.json({
      recentComments: allCommentsRes.documents.slice(0, 20),
      recentReports: allReportsRes.documents.slice(0, 20),
      recentPendingUpdates: allPendingUpdatesRes.documents.slice(0, 20),
      reportCountByTarget,
      reportCountByUser,
      commentCountByUser,
      pendingUpdateCountByTarget,
      pendingUpdateCountByUser,
      lastActivityByUser,
      totalReports: allReportsRes.total,
      pendingUpdateTotal,
      thresholds: {
        expectedTargetCount: settings.expectedTargetCount,
        staleDataThresholdDays: settings.staleDataThresholdDays,
        lowProgressThreshold: settings.lowProgressThreshold,
      },
    });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
