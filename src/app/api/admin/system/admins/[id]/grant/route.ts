import { NextResponse } from 'next/server';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { logAudit } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

/**
 * Grants the technical systemAdmin capability to an existing profile.
 * Deliberately touches ONLY the systemAdmin field — role, sectionSlugs,
 * status and every other Matrix field are left exactly as they were. This
 * only grants technical System Administration; it does not change Strategic
 * Matrix roles.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { profile: caller, userId, name } = await requireUser(req);
    requireSystemAdmin(caller);

    const { databases } = getAdminClient();
    const target = await databases.getDocument(DATABASE_ID, COLLECTIONS.PROFILES, params.id);

    const updated = await databases.updateDocument(DATABASE_ID, COLLECTIONS.PROFILES, params.id, {
      systemAdmin: true,
    });

    await logAudit({
      actorUserId: userId,
      actorName: name,
      actorEmail: caller.email,
      action: 'system_admin_granted',
      target: (target as any).email ?? params.id,
    });

    return NextResponse.json({ profile: updated });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
