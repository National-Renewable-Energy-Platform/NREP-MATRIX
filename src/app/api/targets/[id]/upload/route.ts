import { NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import { getAdminClient } from '@/lib/appwrite/server';
import { BUCKET_REPORTS, COLLECTIONS, DATABASE_ID } from '@/lib/appwrite/config';
import { ApiAuthError, requireApproved, requireUser } from '@/lib/api-auth';
import { canContributeToTarget } from '@/lib/permissions';
import type { TargetDoc } from '@/types';

export const runtime = 'nodejs';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILE_NAME_LENGTH = 256;
const MAX_DESCRIPTION_LENGTH = 1024;

export async function POST(req: Request, { params }: { params: { id: string } }) {
  let cleanupFileId: string | null = null;

  try {
    const { profile, userId, name } = await requireUser(req);
    requireApproved(profile);

    const { databases, storage } = getAdminClient();
    let target: TargetDoc;
    try {
      target = (await databases.getDocument(
        DATABASE_ID,
        COLLECTIONS.TARGETS,
        params.id
      )) as unknown as TargetDoc;
    } catch (err: any) {
      if (err?.code === 404) throw new ApiAuthError('Target not found.', 404);
      throw err;
    }

    if (!canContributeToTarget(profile, target)) {
      throw new ApiAuthError("You don't have rights to upload reports for this task.", 403);
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      throw new ApiAuthError('Expected multipart/form-data.', 400);
    }

    const file = formData.get('file');
    if (!file || typeof file === 'string') {
      throw new ApiAuthError('A file is required.', 400);
    }
    if (file.size === 0) throw new ApiAuthError('The file is empty.', 400);
    if (file.size > MAX_FILE_SIZE) {
      throw new ApiAuthError('File is too large. Maximum size is 10 MB.', 413);
    }

    const fileName = file.name.trim();
    if (!fileName) throw new ApiAuthError('A file name is required.', 400);
    if (fileName.length > MAX_FILE_NAME_LENGTH) {
      throw new ApiAuthError('File name must be 256 characters or fewer.', 400);
    }

    const descriptionValue = formData.get('description');
    if (descriptionValue !== null && typeof descriptionValue !== 'string') {
      throw new ApiAuthError('Description must be text.', 400);
    }
    const description = descriptionValue?.trim() || null;
    if (description && description.length > MAX_DESCRIPTION_LENGTH) {
      throw new ApiAuthError('Description must be 1024 characters or fewer.', 400);
    }

    cleanupFileId = ID.unique();
    const inputFile = InputFile.fromBuffer(Buffer.from(await file.arrayBuffer()), fileName);
    const uploaded = await storage.createFile(BUCKET_REPORTS, cleanupFileId, inputFile);

    const report = await databases.createDocument(
      DATABASE_ID,
      COLLECTIONS.REPORTS,
      ID.unique(),
      {
        targetId: params.id,
        fileId: uploaded.$id,
        fileName,
        description,
        uploadedBy: userId,
        uploadedByName: name,
        uploadedAt: new Date().toISOString(),
      }
    );

    cleanupFileId = null;
    return NextResponse.json({ report }, { status: 201 });
  } catch (err) {
    if (cleanupFileId) {
      try {
        await getAdminClient().storage.deleteFile(BUCKET_REPORTS, cleanupFileId);
      } catch (cleanupErr: any) {
        if (cleanupErr?.code !== 404) {
          console.error('[report upload cleanup]', cleanupFileId, cleanupErr);
        }
      }
    }

    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/targets/[id]/upload]', err);
    return NextResponse.json(
      { error: 'File upload failed. Please try again.' },
      { status: 500 }
    );
  }
}
