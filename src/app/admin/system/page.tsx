'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { isSystemAdmin } from '@/lib/permissions';
import { authedFetch } from '@/lib/authed-fetch';
import type { SystemSettings, AuditLogEntry } from '@/types';

const BRAND = '#054653';
const ACCENT = '#D98E2B';

type Tab = 'overview' | 'health' | 'tests' | 'config' | 'recovery' | 'admins';

const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'health', label: 'Service Health' },
  { key: 'tests', label: 'Test Center' },
  { key: 'config', label: 'System Configuration' },
  { key: 'recovery', label: 'Account Recovery' },
  { key: 'admins', label: 'System Admin Management' },
];

interface HealthCheck {
  key: string;
  label: string;
  status: 'ok' | 'fail';
  detail?: string;
  lastCheckedAt: string;
}

interface HealthReport {
  overallStatus: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE';
  checks: HealthCheck[];
  checkedAt: string;
}

interface SystemAccount {
  $id: string;
  name: string;
  email: string;
  status: string;
}

function formatUgTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return (
      new Date(iso).toLocaleString('en-GB', {
        timeZone: 'Africa/Kampala',
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      }) + ' EAT'
    );
  } catch {
    return iso;
  }
}

function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-t-transparent" style={{ borderColor: BRAND, borderTopColor: 'transparent' }} />
    </div>
  );
}

function Panel({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mt-6 overflow-hidden rounded-lg border-2 bg-white" style={{ borderColor: '#D0D8DA' }}>
      <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: '#E5E7EB', backgroundColor: '#F8FAFB' }}>
        <p className="text-sm font-bold text-gray-700">{title}</p>
        {right}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function StatusPill({ status }: { status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE' }) {
  const style =
    status === 'HEALTHY' ? { bg: '#DCFCE7', fg: '#15803D' } :
    status === 'DEGRADED' ? { bg: '#FEF3C7', fg: '#92400E' } :
    { bg: '#FEE2E2', fg: '#B91C1C' };
  return (
    <span className="rounded-full px-3 py-1 text-xs font-bold" style={{ backgroundColor: style.bg, color: style.fg }}>
      {status}
    </span>
  );
}

function CheckRow({ c }: { c: HealthCheck }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b py-2 last:border-0" style={{ borderColor: '#E5E7EB' }}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className={`text-base ${c.status === 'ok' ? 'text-green-600' : 'text-red-600'}`}>{c.status === 'ok' ? '✅' : '❌'}</span>
          <span className="truncate text-sm text-gray-700">{c.label}</span>
        </div>
        <p className="ml-6 text-[10px] text-gray-400">Last checked {formatUgTime(c.lastCheckedAt)}</p>
      </div>
      {c.detail && <span className="shrink-0 text-xs font-mono text-gray-400">{c.detail}</span>}
    </div>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="py-6 text-center text-sm italic text-gray-300">{children}</p>;
}

export default function AdminSystemPage() {
  const { profile, loading: authLoading } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('overview');

  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [config, setConfig] = useState<SystemSettings | null>(null);
  const [configDraft, setConfigDraft] = useState<SystemSettings | null>(null);
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<SystemAccount[]>([]);
  const [admins, setAdmins] = useState<SystemAccount[]>([]);
  const [audit, setAudit] = useState<AuditLogEntry[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);

  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<{ account: string; password: string } | null>(null);
  const [accountSearch, setAccountSearch] = useState('');

  const [testingComment, setTestingComment] = useState(false);
  const [testingStorage, setTestingStorage] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [actionResults, setActionResults] = useState<{ ok: boolean; message: string }[]>([]);

  const [grantBusyId, setGrantBusyId] = useState<string | null>(null);

  const refreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!isSystemAdmin(profile)) {
      router.replace('/dashboard');
      return;
    }
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, profile]);

  // Auto-refresh Service Health at the configured interval.
  useEffect(() => {
    if (refreshIntervalRef.current) clearInterval(refreshIntervalRef.current);
    if (!config?.healthCheckRefreshIntervalSeconds) return;
    refreshIntervalRef.current = setInterval(loadHealth, config.healthCheckRefreshIntervalSeconds * 1000);
    return () => { if (refreshIntervalRef.current) clearInterval(refreshIntervalRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.healthCheckRefreshIntervalSeconds]);

  async function loadHealth() {
    setHealthLoading(true);
    try {
      const res = await authedFetch('/api/admin/system/overview');
      setHealth(res);
    } catch (err: any) {
      setError(err.message ?? 'Could not load service health.');
    } finally {
      setHealthLoading(false);
    }
  }

  async function loadConfig() {
    try {
      const res = await authedFetch('/api/admin/system/config');
      setConfig(res.settings);
      setConfigDraft(res.settings);
    } catch (err: any) {
      setError(err.message ?? 'Could not load system configuration.');
    }
  }

  async function loadAccounts() {
    try {
      const res = await authedFetch('/api/admin/system/users');
      setAccounts(res.accounts);
    } catch (err: any) {
      setError(err.message ?? 'Could not load accounts.');
    }
  }

  async function loadAdmins() {
    try {
      const res = await authedFetch('/api/admin/system/admins');
      setAdmins(res.admins);
    } catch (err: any) {
      setError(err.message ?? 'Could not load System Administrators.');
    }
  }

  async function loadAudit() {
    try {
      const res = await authedFetch('/api/admin/system/audit');
      setAudit(res.entries);
    } catch (err: any) {
      setError(err.message ?? 'Could not load audit log.');
    }
  }

  async function loadAll() {
    setInitialLoading(true);
    setError(null);
    await Promise.all([loadHealth(), loadConfig(), loadAccounts(), loadAdmins(), loadAudit()]);
    setInitialLoading(false);
  }

  async function resetPassword(account: SystemAccount) {
    if (!window.confirm(`Generate a new temporary password for ${account.name} (${account.email})?`)) return;
    setResettingId(account.$id);
    setError(null);
    setResetResult(null);
    try {
      const res = await authedFetch(`/api/admin/system/users/${account.$id}/reset-password`, { method: 'POST' });
      setResetResult({ account: `${account.name} (${account.email})`, password: res.temporaryPassword });
      loadAudit();
    } catch (err: any) {
      setError(err.message ?? 'Password reset failed.');
    } finally {
      setResettingId(null);
    }
  }

  async function runTestComment() {
    setTestingComment(true);
    try {
      const res = await authedFetch('/api/admin/system/test-comment', { method: 'POST' });
      setActionResults((prev) => [{ ok: true, message: res.message ?? 'Comment service round-trip passed.' }, ...prev].slice(0, 5));
    } catch (err: any) {
      setActionResults((prev) => [{ ok: false, message: err.message ?? 'Comment service round-trip failed.' }, ...prev].slice(0, 5));
    } finally {
      setTestingComment(false);
    }
  }

  async function runTestStorage() {
    setTestingStorage(true);
    try {
      const res = await authedFetch('/api/admin/system/test-storage', { method: 'POST' });
      setActionResults((prev) => [{ ok: true, message: res.message ?? 'Storage service round-trip passed.' }, ...prev].slice(0, 5));
    } catch (err: any) {
      setActionResults((prev) => [{ ok: false, message: err.message ?? 'Storage service round-trip failed.' }, ...prev].slice(0, 5));
    } finally {
      setTestingStorage(false);
    }
  }

  async function runAllTests() {
    setTestingAll(true);
    await runTestComment();
    await runTestStorage();
    await loadHealth();
    setTestingAll(false);
  }

  async function saveConfig() {
    if (!configDraft) return;
    setConfigSaving(true);
    setConfigError(null);
    try {
      const res = await authedFetch('/api/admin/system/config', {
        method: 'PATCH',
        body: JSON.stringify({
          testTargetCode: configDraft.testTargetCode,
          expectedTargetCount: Number(configDraft.expectedTargetCount),
          staleDataThresholdDays: Number(configDraft.staleDataThresholdDays),
          lowProgressThreshold: Number(configDraft.lowProgressThreshold),
          healthCheckRefreshIntervalSeconds: Number(configDraft.healthCheckRefreshIntervalSeconds),
          diagnosticsEnabled: configDraft.diagnosticsEnabled,
          notificationTestRecipient: configDraft.notificationTestRecipient || null,
          maintenanceModeEnabled: configDraft.maintenanceModeEnabled,
          maintenanceMessage: configDraft.maintenanceMessage || null,
        }),
      });
      setConfig(res.settings);
      setConfigDraft(res.settings);
      loadAudit();
    } catch (err: any) {
      setConfigError(err.message ?? 'Could not save configuration.');
    } finally {
      setConfigSaving(false);
    }
  }

  async function grantAdmin(account: SystemAccount) {
    if (!window.confirm(`Grant technical System Administrator capability to ${account.name} (${account.email})?\n\nThis only grants technical System Administration. It does not change Strategic Matrix roles.`)) return;
    setGrantBusyId(account.$id);
    setError(null);
    try {
      await authedFetch(`/api/admin/system/admins/${account.$id}/grant`, { method: 'POST' });
      await Promise.all([loadAdmins(), loadAudit()]);
    } catch (err: any) {
      setError(err.message ?? 'Could not grant System Administrator.');
    } finally {
      setGrantBusyId(null);
    }
  }

  async function revokeAdmin(account: SystemAccount) {
    if (admins.length <= 1) {
      setError('Cannot revoke the last remaining System Administrator. Grant the capability to another account first.');
      return;
    }
    if (!window.confirm(`Revoke technical System Administrator capability from ${account.name} (${account.email})?\n\nThis does not change their Strategic Matrix role.`)) return;
    setGrantBusyId(account.$id);
    setError(null);
    try {
      await authedFetch(`/api/admin/system/admins/${account.$id}/revoke`, { method: 'POST' });
      await Promise.all([loadAdmins(), loadAudit()]);
    } catch (err: any) {
      setError(err.message ?? 'Could not revoke System Administrator.');
    } finally {
      setGrantBusyId(null);
    }
  }

  const filteredAccounts = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) => a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q));
  }, [accounts, accountSearch]);

  const adminIds = useMemo(() => new Set(admins.map((a) => a.$id)), [admins]);
  const nonAdminAccounts = useMemo(() => accounts.filter((a) => !adminIds.has(a.$id)), [accounts, adminIds]);

  if (!isSystemAdmin(profile)) return null;

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl px-8 py-10">
        <p className="font-mono text-xs uppercase tracking-wider" style={{ color: ACCENT }}>System Administration</p>
        <h1 className="mt-1 text-3xl font-bold" style={{ color: BRAND }}>System Administration &amp; Health</h1>
        <p className="mt-2 max-w-2xl text-sm text-gray-500">
          Technical monitoring, configuration, diagnostics and account-recovery tools for the NREP Strategic Matrix platform.
        </p>
        <p className="mt-2 max-w-2xl text-xs italic text-gray-400">
          This is technical service status, not Strategic Matrix data administration — for assignments,
          submissions, reports and matrix completeness, see Matrix Administration instead.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border p-3" style={{ borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }}>
            <p className="text-sm text-red-700">{error}</p>
            <button onClick={() => setError(null)} className="mt-1 text-xs text-red-500 underline">Dismiss</button>
          </div>
        )}

        {/* Tabs */}
        <div className="mt-6 flex flex-wrap gap-1 border-b" style={{ borderColor: '#D0D8DA' }}>
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className="rounded-t-lg px-3 py-2 text-xs font-bold uppercase tracking-wide transition"
              style={tab === t.key ? { backgroundColor: BRAND, color: 'white' } : { color: '#6B7280' }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {initialLoading && <Spinner />}

        {!initialLoading && (
          <>
            {tab === 'overview' && (
              <Panel title="Overview" right={health && <StatusPill status={health.overallStatus} />}>
                {healthLoading && !health && <Spinner />}
                {health && (
                  <>
                    <p className="mb-3 text-xs text-gray-400">Last checked {formatUgTime(health.checkedAt)}</p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {health.checks.map((c) => (
                        <div key={c.key} className="rounded-lg border p-3" style={{ borderColor: '#E5E7EB' }}>
                          <p className={`text-lg ${c.status === 'ok' ? 'text-green-600' : 'text-red-600'}`}>{c.status === 'ok' ? '✅' : '❌'}</p>
                          <p className="mt-1 text-[11px] font-medium text-gray-600">{c.label}</p>
                        </div>
                      ))}
                    </div>
                    <p className="mt-4 text-xs text-gray-400">
                      {health.checks.filter((c) => c.status === 'ok').length} of {health.checks.length} checks passing.
                      Full detail under Service Health.
                    </p>
                  </>
                )}
              </Panel>
            )}

            {tab === 'health' && (
              <Panel
                title="Service Health"
                right={
                  <button onClick={loadHealth} disabled={healthLoading}
                    className="rounded px-3 py-1 text-xs font-bold text-white disabled:opacity-50" style={{ backgroundColor: BRAND }}>
                    {healthLoading ? 'Checking…' : 'Refresh'}
                  </button>
                }
              >
                {health && (
                  <div className="mb-3 flex items-center gap-2">
                    <StatusPill status={health.overallStatus} />
                    <span className="text-xs text-gray-400">as of {formatUgTime(health.checkedAt)}</span>
                  </div>
                )}
                {health?.checks.map((c) => <CheckRow key={c.key} c={c} />)}
                {!health && !healthLoading && <EmptyState>No health data yet.</EmptyState>}
              </Panel>
            )}

            {tab === 'tests' && (
              <Panel title="Test Center">
                {config && !config.diagnosticsEnabled && (
                  <div className="mb-3 rounded-lg border p-3 text-sm" style={{ borderColor: '#FCA5A5', backgroundColor: '#FEF2F2', color: '#B91C1C' }}>
                    Diagnostics are disabled in System Configuration — tests below will be refused by the server until re-enabled.
                  </div>
                )}
                <div className="flex flex-wrap gap-3">
                  <button onClick={runAllTests} disabled={testingAll || testingComment || testingStorage}
                    className="rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50" style={{ backgroundColor: '#16A34A' }}>
                    {testingAll ? 'Running…' : 'Run All Tests'}
                  </button>
                  <button onClick={runTestComment} disabled={testingComment}
                    className="rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50" style={{ backgroundColor: BRAND }}>
                    {testingComment ? 'Testing…' : 'Test Comments Service'}
                  </button>
                  <button onClick={runTestStorage} disabled={testingStorage}
                    className="rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50" style={{ backgroundColor: ACCENT }}>
                    {testingStorage ? 'Testing…' : 'Test Storage Service'}
                  </button>
                  <button onClick={loadHealth} disabled={healthLoading}
                    className="rounded-lg border px-4 py-2 text-sm font-bold disabled:opacity-50" style={{ borderColor: BRAND, color: BRAND }}>
                    {healthLoading ? 'Checking…' : 'Refresh Service Health'}
                  </button>
                </div>

                <div className="mt-4 space-y-2">
                  {actionResults.length === 0 && <EmptyState>No tests run yet this session.</EmptyState>}
                  {actionResults.map((r, i) => (
                    <div key={i} className="rounded-lg border p-3 text-sm"
                      style={{ borderColor: r.ok ? '#86EFAC' : '#FCA5A5', backgroundColor: r.ok ? '#F0FDF4' : '#FEF2F2', color: r.ok ? '#15803D' : '#B91C1C' }}>
                      {r.ok ? '✅ Pass — ' : '❌ Fail — '}{r.message}
                    </div>
                  ))}
                </div>

                <p className="mt-4 text-xs text-gray-400">
                  "Test Comments Service" creates and deletes a throwaway comment on the configured test target
                  (see System Configuration) to confirm the comments collection is writable end to end — it does
                  not send any email. "Test Storage Service" uploads and deletes a 1KB file in reports_bucket.
                  Notification/email infrastructure reachability is shown under Service Health; a "Test
                  Notifications" action can be added here once a real send-and-verify path exists.
                </p>
              </Panel>
            )}

            {tab === 'config' && configDraft && (
              <Panel
                title="System Configuration"
                right={
                  <button onClick={saveConfig} disabled={configSaving}
                    className="rounded px-3 py-1 text-xs font-bold text-white disabled:opacity-50" style={{ backgroundColor: BRAND }}>
                    {configSaving ? 'Saving…' : 'Save changes'}
                  </button>
                }
              >
                <p className="mb-4 text-xs text-gray-400">
                  Safe, validated diagnostic settings only — no API keys, credentials, collection IDs, or
                  executable commands are ever editable here.
                </p>
                {configError && <p className="mb-3 text-sm text-red-600">{configError}</p>}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Test target code</span>
                    <input type="text" value={configDraft.testTargetCode}
                      onChange={(e) => setConfigDraft({ ...configDraft, testTargetCode: e.target.value })}
                      className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  </label>

                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Expected target count</span>
                    <input type="number" value={configDraft.expectedTargetCount}
                      onChange={(e) => setConfigDraft({ ...configDraft, expectedTargetCount: Number(e.target.value) })}
                      className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  </label>

                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Stale-data threshold (days)</span>
                    <input type="number" value={configDraft.staleDataThresholdDays}
                      onChange={(e) => setConfigDraft({ ...configDraft, staleDataThresholdDays: Number(e.target.value) })}
                      className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  </label>

                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Low-progress warning threshold (%)</span>
                    <input type="number" value={configDraft.lowProgressThreshold}
                      onChange={(e) => setConfigDraft({ ...configDraft, lowProgressThreshold: Number(e.target.value) })}
                      className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  </label>

                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Health-check refresh interval (seconds)</span>
                    <input type="number" value={configDraft.healthCheckRefreshIntervalSeconds}
                      onChange={(e) => setConfigDraft({ ...configDraft, healthCheckRefreshIntervalSeconds: Number(e.target.value) })}
                      className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  </label>

                  <label className="block">
                    <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Notification test recipient (optional)</span>
                    <input type="email" value={configDraft.notificationTestRecipient ?? ''}
                      onChange={(e) => setConfigDraft({ ...configDraft, notificationTestRecipient: e.target.value })}
                      placeholder="you@nrep.ug"
                      className="mt-1 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  </label>
                </div>

                <label className="mt-4 flex items-center gap-2">
                  <input type="checkbox" checked={configDraft.diagnosticsEnabled}
                    onChange={(e) => setConfigDraft({ ...configDraft, diagnosticsEnabled: e.target.checked })} />
                  <span className="text-sm text-gray-700">Diagnostics enabled (Test Center actions are refused when off)</span>
                </label>

                <div className="mt-4 rounded-lg border p-3" style={{ borderColor: '#E5E7EB' }}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={configDraft.maintenanceModeEnabled}
                      onChange={(e) => setConfigDraft({ ...configDraft, maintenanceModeEnabled: e.target.checked })} />
                    <span className="text-sm font-bold text-gray-700">Maintenance banner enabled</span>
                  </label>
                  <textarea value={configDraft.maintenanceMessage ?? ''}
                    onChange={(e) => setConfigDraft({ ...configDraft, maintenanceMessage: e.target.value })}
                    placeholder="Shown to every signed-in user at the top of the app."
                    rows={2}
                    className="mt-2 w-full rounded border px-2 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                </div>

                {config?.updatedAt && (
                  <p className="mt-3 text-xs text-gray-400">
                    Last changed by {config.updatedByName ?? 'unknown'} on {formatUgTime(config.updatedAt)}.
                  </p>
                )}
              </Panel>
            )}

            {tab === 'recovery' && (
              <Panel title="Technical account recovery">
                <p className="mb-3 text-xs text-gray-400">
                  Generates a secure, random one-time password and shows it here — nothing is hardcoded or
                  shared between accounts, and the password itself is never stored or logged (only the fact
                  that a reset happened is recorded below). Relay it to the account holder securely — do not
                  send it in plain email or chat unless required to and warn them to change it immediately.
                  Roles, sections and target assignments are managed under Matrix Administration, not here.
                </p>

                {resetResult && (
                  <div className="mb-3 rounded-lg border p-3" style={{ borderColor: '#86EFAC', backgroundColor: '#F0FDF4' }}>
                    <p className="text-sm font-bold text-green-800">New temporary password for {resetResult.account}</p>
                    <p className="mt-1 select-all break-all rounded bg-white px-2 py-1 font-mono text-sm text-gray-800" style={{ border: '1px solid #86EFAC' }}>
                      {resetResult.password}
                    </p>
                    <p className="mt-1 text-xs text-green-700">Shown once — transfer it securely, then dismiss this.</p>
                    <button onClick={() => setResetResult(null)} className="mt-1 text-xs text-green-700 underline">Dismiss</button>
                  </div>
                )}

                <input type="text" value={accountSearch} onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Search by name or email…"
                  className="mb-3 w-full max-w-sm rounded border px-3 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead>
                      <tr className="text-[11px] uppercase tracking-wider text-gray-400">
                        <th className="pb-2 pr-3">Name</th>
                        <th className="pb-2 pr-3">Email</th>
                        <th className="pb-2 pr-3">Status</th>
                        <th className="pb-2 pr-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAccounts.map((a) => (
                        <tr key={a.$id} className="border-t" style={{ borderColor: '#E5E7EB' }}>
                          <td className="py-2 pr-3 font-medium text-gray-800">{a.name}</td>
                          <td className="py-2 pr-3 text-gray-500">{a.email}</td>
                          <td className="py-2 pr-3">
                            <span className={a.status === 'approved' ? 'text-green-600' : a.status === 'rejected' ? 'text-red-600' : 'text-amber-600'}>{a.status}</span>
                          </td>
                          <td className="py-2 pr-3">
                            <button onClick={() => resetPassword(a)} disabled={resettingId === a.$id}
                              className="rounded px-2 py-1 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-50" style={{ backgroundColor: '#DC2626' }}>
                              {resettingId === a.$id ? 'Resetting…' : 'Reset password'}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {filteredAccounts.length === 0 && (
                        <tr><td colSpan={4}><EmptyState>No matching accounts.</EmptyState></td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}

            {tab === 'admins' && (
              <>
                <Panel title={`Current System Administrators (${admins.length})`}>
                  <p className="mb-3 text-xs text-gray-400">
                    This only grants technical System Administration. It does not change Strategic Matrix roles.
                  </p>
                  <div className="space-y-2">
                    {admins.map((a) => (
                      <div key={a.$id} className="flex items-center justify-between rounded-lg border p-3" style={{ borderColor: '#E5E7EB' }}>
                        <div>
                          <p className="text-sm font-bold text-gray-800">{a.name}</p>
                          <p className="text-xs text-gray-500">{a.email}</p>
                        </div>
                        <button onClick={() => revokeAdmin(a)} disabled={grantBusyId === a.$id || admins.length <= 1}
                          title={admins.length <= 1 ? 'Cannot revoke the last remaining System Administrator' : undefined}
                          className="rounded px-2 py-1 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-40" style={{ backgroundColor: '#DC2626' }}>
                          {grantBusyId === a.$id ? 'Revoking…' : 'Revoke'}
                        </button>
                      </div>
                    ))}
                    {admins.length === 0 && <EmptyState>No System Administrators found.</EmptyState>}
                  </div>
                </Panel>

                <Panel title="Grant System Administrator">
                  <input type="text" value={accountSearch} onChange={(e) => setAccountSearch(e.target.value)}
                    placeholder="Search by name or email…"
                    className="mb-3 w-full max-w-sm rounded border px-3 py-1.5 text-sm" style={{ borderColor: '#D0D8DA' }} />
                  <div className="space-y-2">
                    {nonAdminAccounts
                      .filter((a) => {
                        const q = accountSearch.trim().toLowerCase();
                        return !q || a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q);
                      })
                      .slice(0, 25)
                      .map((a) => (
                        <div key={a.$id} className="flex items-center justify-between rounded-lg border p-3" style={{ borderColor: '#E5E7EB' }}>
                          <div>
                            <p className="text-sm font-medium text-gray-800">{a.name}</p>
                            <p className="text-xs text-gray-500">{a.email}</p>
                          </div>
                          <button onClick={() => grantAdmin(a)} disabled={grantBusyId === a.$id}
                            className="rounded px-2 py-1 text-xs font-bold text-white disabled:opacity-50" style={{ backgroundColor: BRAND }}>
                            {grantBusyId === a.$id ? 'Granting…' : 'Grant'}
                          </button>
                        </div>
                      ))}
                  </div>
                </Panel>

                <Panel title="Recent System Administration audit events">
                  <div className="space-y-2">
                    {audit.length === 0 && <EmptyState>No audit events yet.</EmptyState>}
                    {audit.map((e) => (
                      <div key={e.$id} className="border-b pb-2 text-xs last:border-0" style={{ borderColor: '#F1F1F1' }}>
                        <span className="font-bold text-gray-700">{e.actorName}</span>
                        <span className="text-gray-500"> — {e.action.replace(/_/g, ' ')}</span>
                        {e.target && <span className="text-gray-400"> ({e.target})</span>}
                        <p className="font-mono text-[10px] text-gray-400">{formatUgTime(e.createdAt)}</p>
                      </div>
                    ))}
                  </div>
                </Panel>
              </>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
