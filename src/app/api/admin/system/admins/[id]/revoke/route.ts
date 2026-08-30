import { NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { logAudit } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

/**
 * Revokes the technical systemAdmin capability from an existing profile.
 * Deliberately touches ONLY the systemAdmin field — role, sectionSlugs,
 * status and every other Matrix field are left exactly as they were.
 *
 * Refuses to remove the LAST remaining System Administrator, so the
 * technical role can never be locked out entirely from within the app.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { profile: caller, userId, name } = await requireUser(req);
    requireSystemAdmin(caller);

    const { databases } = getAdminClient();
    const target = await databases.getDocument(DATABASE_ID, COLLECTIONS.PROFILES, params.id);

    if ((target as any).systemAdmin === true) {
      const currentAdmins = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [
        Query.equal('systemAdmin', true),
        Query.limit(2),
      ]);
      if (currentAdmins.total <= 1) {
        throw new ApiAuthError(
          'Cannot revoke the last remaining System Administrator. Grant the capability to another account first.',
          409
        );
      }
    }

    const updated = await databases.updateDocument(DATABASE_ID, COLLECTIONS.PROFILES, params.id, {
      systemAdmin: false,
    });

    await logAudit({
      actorUserId: userId,
      actorName: name,
      actorEmail: caller.email,
      action: 'system_admin_revoked',
      target: (target as any).email ?? params.id,
    });

    return NextResponse.json({ profile: updated });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
