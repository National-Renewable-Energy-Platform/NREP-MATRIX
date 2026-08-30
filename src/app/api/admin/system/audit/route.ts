import { NextResponse } from 'next/server';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { listRecentAudit } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireSystemAdmin(profile);

    const entries = await listRecentAudit(20);
    return NextResponse.json({ entries });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
