import { NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

/**
 * System Administrator Management — System Admin only. Lists everyone
 * currently holding the technical systemAdmin capability. This is separate
 * from, and does not expose, Strategic Matrix role/section data.
 */
export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireSystemAdmin(profile);

    const { databases } = getAdminClient();
    const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [
      Query.equal('systemAdmin', true),
      Query.limit(200),
    ]);
    const admins = res.documents.map((p: any) => ({ $id: p.$id, name: p.name, email: p.email, status: p.status }));
    return NextResponse.json({ admins });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
