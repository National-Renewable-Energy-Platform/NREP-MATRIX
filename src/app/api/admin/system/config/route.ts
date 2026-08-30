import { NextResponse } from 'next/server';
import { requireUser, requireSystemAdmin, ApiAuthError } from '@/lib/api-auth';
import { getSystemSettings, updateSystemSettings, type SystemSettingsPatch } from '@/lib/system-settings';
import { logAudit } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

/**
 * System Configuration — controlled, validated diagnostic/config values only.
 * Never exposes API keys, database/collection identifiers, or other secrets;
 * see src/lib/system-settings.ts for the exact allowed fields + validation.
 */
export async function GET(req: Request) {
  try {
    const { profile } = await requireUser(req);
    requireSystemAdmin(profile);

    const settings = await getSystemSettings();
    return NextResponse.json({ settings });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const { profile, userId, name } = await requireUser(req);
    requireSystemAdmin(profile);

    const body: SystemSettingsPatch = await req.json();
    const allowedKeys: (keyof SystemSettingsPatch)[] = [
      'testTargetCode', 'expectedTargetCount', 'staleDataThresholdDays', 'lowProgressThreshold',
      'healthCheckRefreshIntervalSeconds', 'diagnosticsEnabled', 'notificationTestRecipient',
      'maintenanceModeEnabled', 'maintenanceMessage',
    ];
    const patch: SystemSettingsPatch = {};
    for (const key of allowedKeys) {
      if (key in body) (patch as any)[key] = (body as any)[key];
    }

    let settings;
    try {
      settings = await updateSystemSettings(patch, { userId, name });
    } catch (validationErr: any) {
      throw new ApiAuthError(validationErr.message ?? 'Invalid configuration.', 400);
    }

    const touchedMaintenance = 'maintenanceModeEnabled' in patch || 'maintenanceMessage' in patch;
    await logAudit({
      actorUserId: userId,
      actorName: name,
      actorEmail: profile.email,
      action: touchedMaintenance ? 'maintenance_setting_updated' : 'diagnostic_config_updated',
      target: 'system_settings',
      metadata: { changedFields: Object.keys(patch) },
    });

    return NextResponse.json({ settings });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error(err);
    return NextResponse.json({ error: 'Unexpected error.' }, { status: 500 });
  }
}
