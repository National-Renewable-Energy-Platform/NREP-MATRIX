import { NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { getAdminClient } from '@/lib/appwrite/server';
import { BUCKET_REPORTS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { getSystemSettings } from '@/lib/system-settings';
import { logAudit } from '@/lib/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * "Test Storage Service" — uploads a throwaway 1KB file to reports_bucket and
 * deletes it, to confirm the storage bucket is writable/deletable end to end.
 * This is a System Admin diagnostic, not a Matrix Admin tool.
 */
export async function POST(req: Request) {
  let uploadedFileId: string | null = null;
  let caller: { profile: Awaited<ReturnType<typeof requireUser>>['profile']; userId: string; name: string } | null = null;

  try {
    const { profile, userId, name } = await requireUser(req);
    requireSystemAdmin(profile);
    caller = { profile, userId, name };

    const settings = await getSystemSettings();
    if (!settings.diagnosticsEnabled) {
      throw new ApiAuthError('Diagnostics are disabled in System Configuration.', 409);
    }

    const { storage } = getAdminClient();

    const buffer = Buffer.alloc(1024, 'nrep-system-health-check');
    const inputFile = InputFile.fromBuffer(buffer, 'system-health-check.txt');

    uploadedFileId = ID.unique();
    await storage.createFile(BUCKET_REPORTS, uploadedFileId, inputFile);
    await storage.deleteFile(BUCKET_REPORTS, uploadedFileId);
    uploadedFileId = null;

    return NextResponse.json({ ok: true, message: 'Uploaded and deleted a 1KB test file from reports_bucket.' });
  } catch (err) {
    if (uploadedFileId) {
      try {
        await getAdminClient().storage.deleteFile(BUCKET_REPORTS, uploadedFileId);
      } catch (cleanupErr) {
        console.error('[admin/system/test-storage cleanup]', cleanupErr);
        if (caller) {
          await logAudit({
            actorUserId: caller.userId,
            actorName: caller.name,
            actorEmail: caller.profile.email,
            action: 'diagnostic_cleanup_failed',
            target: uploadedFileId,
            metadata: { check: 'test-storage' },
          });
        }
      }
    }
    if (err instanceof ApiAuthError) return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ ok: false, error: 'Storage round-trip failed.' }, { status: 500 });
  }
}
