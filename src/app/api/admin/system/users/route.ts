import { NextResponse } from 'next/server';
import { Query } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

/**
 * Minimal account list for technical recovery — System Admin only. Deliberately
 * strips role/sectionSlugs/assignment data: that's Strategic Matrix operational
 * detail owned by the Matrix Admin area (/admin, /api/admin/users), not a
 * technical concern. This endpoint exists so a System Admin can find the right
 * account to reset without being handed the full Matrix Admin user picture.
 */
export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireSystemAdmin(profile);

    const { databases } = getAdminClient();
    const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.PROFILES, [
      Query.orderAsc('name'),
      Query.limit(500),
    ]);

    const accounts = res.documents.map((p: any) => ({
      $id: p.$id,
      name: p.name,
      email: p.email,
      status: p.status,
    }));

    return NextResponse.json({ accounts });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
