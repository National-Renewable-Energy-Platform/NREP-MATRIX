import 'server-only';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS, SYSTEM_SETTINGS_DOC_ID } from '@/lib/appwrite/config';
import type { SystemSettings } from '@/types';

/**
 * Hardcoded fallback used only if the system_settings document is missing
 * (e.g. before scripts/add-system-config-collections.mjs has been run).
 * Mirrors the same defaults the migration script seeds.
 */
const DEFAULTS: Omit<SystemSettings, '$id'> = {
  testTargetCode: '1.3.1',
  expectedTargetCount: 72,
  staleDataThresholdDays: 30,
  lowProgressThreshold: 20,
  healthCheckRefreshIntervalSeconds: 300,
  diagnosticsEnabled: true,
  notificationTestRecipient: null,
  maintenanceModeEnabled: false,
  maintenanceMessage: null,
  updatedBy: null,
  updatedByName: null,
  updatedAt: null,
};

/** Reads the single system_settings row, falling back to defaults if it doesn't exist yet. */
export async function getSystemSettings(): Promise<SystemSettings> {
  const { databases } = getAdminClient();
  try {
    const doc = await databases.getDocument(DATABASE_ID, COLLECTIONS.SYSTEM_SETTINGS, SYSTEM_SETTINGS_DOC_ID);
    return doc as unknown as SystemSettings;
  } catch (err: any) {
    if (err?.code === 404) {
      return { $id: SYSTEM_SETTINGS_DOC_ID, ...DEFAULTS };
    }
    throw err;
  }
}

export interface SystemSettingsPatch {
  testTargetCode?: string;
  expectedTargetCount?: number;
  staleDataThresholdDays?: number;
  lowProgressThreshold?: number;
  healthCheckRefreshIntervalSeconds?: number;
  diagnosticsEnabled?: boolean;
  notificationTestRecipient?: string | null;
  maintenanceModeEnabled?: boolean;
  maintenanceMessage?: string | null;
}

/** Validates and applies a partial update to the system_settings row (creating it if missing). */
export async function updateSystemSettings(
  patch: SystemSettingsPatch,
  actor: { userId: string; name: string }
): Promise<SystemSettings> {
  const errors: string[] = [];

  if (patch.testTargetCode !== undefined) {
    if (!patch.testTargetCode.trim() || patch.testTargetCode.length > 32) {
      errors.push('testTargetCode must be 1-32 characters.');
    }
  }
  if (patch.expectedTargetCount !== undefined) {
    if (!Number.isInteger(patch.expectedTargetCount) || patch.expectedTargetCount < 0 || patch.expectedTargetCount > 5000) {
      errors.push('expectedTargetCount must be an integer between 0 and 5000.');
    }
  }
  if (patch.staleDataThresholdDays !== undefined) {
    if (!Number.isInteger(patch.staleDataThresholdDays) || patch.staleDataThresholdDays < 1 || patch.staleDataThresholdDays > 3650) {
      errors.push('staleDataThresholdDays must be an integer between 1 and 3650.');
    }
  }
  if (patch.lowProgressThreshold !== undefined) {
    if (!Number.isInteger(patch.lowProgressThreshold) || patch.lowProgressThreshold < 0 || patch.lowProgressThreshold > 100) {
      errors.push('lowProgressThreshold must be an integer between 0 and 100.');
    }
  }
  if (patch.healthCheckRefreshIntervalSeconds !== undefined) {
    if (!Number.isInteger(patch.healthCheckRefreshIntervalSeconds) || patch.healthCheckRefreshIntervalSeconds < 30 || patch.healthCheckRefreshIntervalSeconds > 3600) {
      errors.push('healthCheckRefreshIntervalSeconds must be an integer between 30 and 3600.');
    }
  }
  if (patch.notificationTestRecipient) {
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.notificationTestRecipient);
    if (!ok) errors.push('notificationTestRecipient must be a valid email address.');
  }
  if (patch.maintenanceMessage !== undefined && patch.maintenanceMessage !== null && patch.maintenanceMessage.length > 512) {
    errors.push('maintenanceMessage must be 512 characters or fewer.');
  }

  if (errors.length > 0) {
    throw new Error(errors.join(' '));
  }

  const { databases } = getAdminClient();
  const update = {
    ...patch,
    updatedBy: actor.userId,
    updatedByName: actor.name,
    updatedAt: new Date().toISOString(),
  };

  try {
    const doc = await databases.updateDocument(DATABASE_ID, COLLECTIONS.SYSTEM_SETTINGS, SYSTEM_SETTINGS_DOC_ID, update);
    return doc as unknown as SystemSettings;
  } catch (err: any) {
    if (err?.code === 404) {
      // Document was never seeded (migration script not run yet) — create it now.
      const current = await getSystemSettings();
      const { $id, ...currentFields } = current;
      const doc = await databases.createDocument(DATABASE_ID, COLLECTIONS.SYSTEM_SETTINGS, SYSTEM_SETTINGS_DOC_ID, {
        ...currentFields,
        ...update,
      });
      return doc as unknown as SystemSettings;
    }
    throw err;
  }
}
