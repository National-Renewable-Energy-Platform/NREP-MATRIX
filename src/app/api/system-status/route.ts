import { NextResponse } from 'next/server';
import { requireUser, requireApproved, ApiAuthError } from '@/lib/api-auth';
import { getSystemSettings } from '@/lib/system-settings';

export const dynamic = 'force-dynamic';

/**
 * Read-only, app-wide maintenance banner status — visible to every signed-in
 * approved user (not System Admin only), because the banner needs to reach
 * everyone. Deliberately exposes nothing else from system_settings.
 */
export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireApproved(profile);

    const settings = await getSystemSettings();
    return NextResponse.json({
      maintenanceModeEnabled: settings.maintenanceModeEnabled,
      maintenanceMessage: settings.maintenanceMessage,
    });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ maintenanceModeEnabled: false, maintenanceMessage: null });
  }
}
