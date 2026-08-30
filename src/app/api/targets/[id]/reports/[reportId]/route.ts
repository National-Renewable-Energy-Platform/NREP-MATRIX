import { NextResponse } from 'next/server';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS, BUCKET_REPORTS } from '@/lib/appwrite/config';
import { requireUser, requireApproved, ApiAuthError } from '@/lib/api-auth';
import { isAdmin } from '@/lib/permissions';
import type { ReportDoc } from '@/types';

export async function DELETE(
  req: Request,
  { params }: { params: { id: string; reportId: string } }
) {
  try {
    const { profile, userId } = await requireUser(req);
    requireApproved(profile);

    const { databases, storage } = getAdminClient();
    const report = (await databases.getDocument(
      DATABASE_ID,
      COLLECTIONS.REPORTS,
      params.reportId
    )) as unknown as ReportDoc;

    if (report.targetId !== params.id) {
      throw new ApiAuthError('Report not found for this task.', 404);
    }

    if (report.uploadedBy !== userId && !isAdmin(profile)) {
      throw new ApiAuthError("You don't have rights to delete this file.", 403);
    }

    try {
      await storage.deleteFile(BUCKET_REPORTS, report.fileId);
    } catch (err) {
      // If the file is already gone from storage, still remove the report record.
      console.error('Failed to delete file from storage:', err);
    }

    await databases.deleteDocument(DATABASE_ID, COLLECTIONS.REPORTS, params.reportId);

    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
