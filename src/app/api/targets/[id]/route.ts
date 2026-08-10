import { NextResponse } from 'next/server';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS, type TargetStatus } from '@/lib/appwrite/config';
import { requireUser, requireApproved, ApiAuthError } from '@/lib/api-auth';
import { canEditTarget, isAdmin } from '@/lib/permissions';
import type { TargetDoc } from '@/types';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const { profile, userId } = await requireUser(req);
    requireApproved(profile);

    const { databases } = getAdminClient();

    let target: TargetDoc;
    try {
      target = (await databases.getDocument(
        DATABASE_ID, COLLECTIONS.TARGETS, params.id
      )) as unknown as TargetDoc;
    } catch {
      throw new ApiAuthError('Target not found.', 404);
    }

    if (!canEditTarget(profile, target)) {
      throw new ApiAuthError(
        `You are not assigned to this target. Contact Dr. Mukisa or your section admin to be assigned.`,
        403
      );
    }

    const body = await req.json();
    const update: Record<string, unknown> = {};

    // Only set updatedAt/updatedBy if the fields exist (safe — Appwrite ignores unknown fields)
    try {
      update.updatedAt = new Date().toISOString();
      update.updatedBy = userId;
    } catch { /* fields may not exist in schema */ }

    // Progress and status
    if (typeof body.progressPercent === 'number') {
      update.progressPercent = Math.max(0, Math.min(150, Math.round(body.progressPercent)));
    }
    if (body.status) {
      update.status = body.status;
    }

    // Member score (0–100+)
    if (typeof body.scoreUser === 'number' &&
      (profile.role === 'member' || profile.role === 'analyst')) {
      update.scoreUser = Math.max(0, Math.round(body.scoreUser));
    }

    // Section admin score
    if (typeof body.scoreAdmin === 'number' &&
      profile.role === 'admin' &&
      (profile.sectionSlugs?.length ?? 0) > 0) {
      update.scoreAdmin = Math.max(0, Math.round(body.scoreAdmin));
    }

    // Dr. Mukisa overall admin score
    if (typeof body.scoreSuperAdmin === 'number' &&
      isAdmin(profile) &&
      (!profile.sectionSlugs || profile.sectionSlugs.length === 0)) {
      update.scoreSuperAdmin = Math.max(0, Math.round(body.scoreSuperAdmin));
    }

    // Legacy scoreManual (0–100)
    if (typeof body.scoreManual === 'number') {
      update.scoreManual = Math.max(0, Math.min(100, body.scoreManual));
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
    }

    const updated = await databases.updateDocument(
      DATABASE_ID, COLLECTIONS.TARGETS, params.id, update
    );
    return NextResponse.json({ target: updated });

  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[PATCH /api/targets/[id]]', err);
    return NextResponse.json({ error: 'Could not save. Please try again.' }, { status: 500 });
  }
}
