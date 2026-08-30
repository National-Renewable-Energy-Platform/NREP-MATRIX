import 'server-only';
import { ID, Query } from 'node-appwrite';
import { getAdminClient } from '@/lib/appwrite/server';
import { DATABASE_ID, COLLECTIONS } from '@/lib/appwrite/config';
import type { AuditAction, AuditLogEntry } from '@/types';

/**
 * Lightweight audit trail for sensitive System Administration actions.
 * Never pass passwords, tokens, API keys, JWTs, or other secrets in `metadata`
 * — it is stored as plain (non-secret) JSON and shown in the System Admin UI.
 * Logging failures are swallowed (never block the action being audited),
 * same pattern as src/lib/email.ts.
 */
export async function logAudit(entry: {
  actorUserId: string;
  actorName: string;
  actorEmail: string;
  action: AuditAction;
  target?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  try {
    const { databases } = getAdminClient();
    await databases.createDocument(DATABASE_ID, COLLECTIONS.SYSTEM_AUDIT_LOG, ID.unique(), {
      actorUserId: entry.actorUserId,
      actorName: entry.actorName,
      actorEmail: entry.actorEmail,
      action: entry.action,
      target: entry.target ?? null,
      metadata: entry.metadata ? JSON.stringify(entry.metadata).slice(0, 1024) : null,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[audit-log] failed to record entry:', err);
  }
}

export async function listRecentAudit(limit = 20): Promise<AuditLogEntry[]> {
  try {
    const { databases } = getAdminClient();
    const res = await databases.listDocuments(DATABASE_ID, COLLECTIONS.SYSTEM_AUDIT_LOG, [
      Query.orderDesc('createdAt'),
      Query.limit(limit),
    ]);
    return res.documents as unknown as AuditLogEntry[];
  } catch (err) {
    console.warn('[audit-log] failed to list entries:', err);
    return [];
  }
}
