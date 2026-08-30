import { NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { logAudit } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

const PASSWORD_LENGTH = 16;
const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';

function generateTemporaryPassword(): string {
  let out = '';
  for (let i = 0; i < PASSWORD_LENGTH; i++) {
    out += CHARSET[randomInt(CHARSET.length)];
  }
  return out;
}

/**
 * Technical account recovery — System Admin only. Uses the profile document
 * to resolve the real Appwrite Auth userId, then generates a fresh, random
 * temporary password server-side and returns it once. Nothing is hardcoded
 * or shared across accounts; the value is never persisted or logged — only
 * the fact that a reset happened is recorded in the audit trail.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { profile: caller, userId: callerId, name: callerName } = await requireUser(req);
    requireSystemAdmin(caller);

    const { databases, users } = getAdminClient();
    const target = await databases.getDocument(DATABASE_ID, COLLECTIONS.PROFILES, params.id);

    const temporaryPassword = generateTemporaryPassword();
    await users.updatePassword(target.userId as string, temporaryPassword);

    await logAudit({
      actorUserId: callerId,
      actorName: callerName,
      actorEmail: caller.email,
      action: 'password_reset',
      target: (target as any).email ?? params.id,
    });

    return NextResponse.json({ temporaryPassword });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Password reset failed.' }, { status: 500 });
  }
}
