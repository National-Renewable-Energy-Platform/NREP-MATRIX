/**
 * Plain-JS mirror of src/lib/appwrite/config.ts's resource IDs, for use by
 * standalone Node scripts (which run outside the Next.js/TypeScript build
 * and can't import 'server-only' TS modules directly). Keep in sync with
 * that file if collection IDs ever change.
 */
export const DATABASE_ID = 'nrep_matrix_db';

export const COLLECTIONS = {
  PROFILES: 'profiles',
  RESULTS: 'results',
  OUTPUTS: 'outputs',
  TARGETS: 'targets',
  COMMENTS: 'comments',
  REPORTS: 'reports',
  SECTIONS: 'sections',
  YEARLY_RECORDS: 'yearly_records',
  PENDING_UPDATES: 'pending_updates',
  REC_ACTIONS: 'rec_actions',
  SYSTEM_SETTINGS: 'system_settings',
  SYSTEM_AUDIT_LOG: 'system_audit_log',
};

export const SYSTEM_SETTINGS_DOC_ID = 'default';

export function requireEnv() {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    console.error('Missing env vars. Copy .env.example to .env.local and fill them in.');
    process.exit(1);
  }
  return { endpoint, projectId, apiKey };
}
