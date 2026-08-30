'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { isMatrixAdmin } from '@/lib/permissions';
import { authedFetch } from '@/lib/authed-fetch';
import { useMatrixData, groupMatrixByResult, findResultIdMismatches } from '@/lib/use-matrix-data';
import { averageProgress } from '@/lib/progress';
import type { Profile, TargetDoc } from '@/types';
import type { Role, ProfileStatus } from '@/lib/appwrite/config';

const BRAND = '#054653';
const ACCENT = '#D98E2B';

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

function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

interface ActivityData {
  recentComments: any[];
  recentReports: any[];
  recentPendingUpdates: any[];
  reportCountByTarget: Record<string, number>;
  reportCountByUser: Record<string, number>;
  commentCountByUser: Record<string, number>;
  pendingUpdateCountByTarget: Record<string, number>;
  pendingUpdateCountByUser: Record<string, number>;
  lastActivityByUser: Record<string, string>;
  totalReports: number;
  pendingUpdateTotal: number;
  thresholds: { expectedTargetCount: number; staleDataThresholdDays: number; lowProgressThreshold: number };
}

type UserFilter = 'all' | 'has_assignments' | 'no_assignments' | 'pending_activity' | 'approved' | 'pending' | 'rejected' | 'admins';
type CoverageFilter = 'all' | 'unassigned' | 'stale' | 'pending_review';

export default function AdminPage() {
  const { profile, loading: authLoading } = useAuth();
  const router = useRouter();
  const { data: matrix } = useMatrixData();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityData | null>(null);

  const [coverageFilter, setCoverageFilter] = useState<CoverageFilter>('all');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [userSearch, setUserSearch] = useState('');

  const coverageRef = useRef<HTMLDivElement>(null);
  const usersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!isMatrixAdmin(profile)) {
      router.replace('/dashboard');
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, profile]);

  async function load() {
    setLoading(true);
    try {
      const [usersRes, activityRes] = await Promise.all([
        authedFetch('/api/admin/users'),
        authedFetch('/api/admin/matrix/activity'),
      ]);
      setProfiles(usersRes.profiles);
      setActivity(activityRes);
    } catch (err: any) {
      setError(err.message ?? 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }

  async function patch(id: string, body: { status?: ProfileStatus; role?: Role; sectionSlugs?: string[] }) {
    setError(null);
    try {
      const res = await authedFetch(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setProfiles((prev) => prev.map((p) => (p.$id === id ? res.profile : p)));
    } catch (err: any) {
      setError(err.message ?? 'Update failed.');
    }
  }

  function jumpToCoverage(filter: CoverageFilter) {
    setCoverageFilter(filter);
    coverageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function jumpToUsers(filter: UserFilter) {
    setUserFilter(filter);
    usersRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const pending = profiles.filter((p) => p.status === 'pending');
  const others = profiles.filter((p) => p.status !== 'pending');

  const targets = matrix?.targets ?? [];
  const thresholds = activity?.thresholds ?? { expectedTargetCount: 72, staleDataThresholdDays: 30, lowProgressThreshold: 20 };

  const targetCountByUser = new Map<string, number>();
  for (const t of targets) {
    for (const uid of t.assignedUserIds ?? []) {
      targetCountByUser.set(uid, (targetCountByUser.get(uid) ?? 0) + 1);
    }
  }

  function isStale(t: TargetDoc): boolean {
    const days = daysSince(t.updatedAt);
    return days === null || days > thresholds.staleDataThresholdDays;
  }

  const unassignedTargets = targets.filter((t) => (t.assignedUserIds?.length ?? 0) === 0);
  const staleTargets = targets.filter(isStale);
  const overallProgress = averageProgress(targets.map((t) => t.progressPercent ?? 0));

  // "Assignable" roles — the only ones meaningfully tracked for assignment coverage.
  const assignableProfiles = profiles.filter((u) => u.role === 'member' || u.role === 'analyst');
  const usersWithAssignments = assignableProfiles.filter((u) => (targetCountByUser.get(u.userId) ?? 0) > 0);
  const usersWithZero = assignableProfiles.filter((u) => (targetCountByUser.get(u.userId) ?? 0) === 0);

  const usersById = new Map<string, Profile>();
  profiles.forEach((u) => usersById.set(u.userId, u));

  const targetsById = new Map<string, TargetDoc>();
  targets.forEach((t) => targetsById.set(t.$id, t));

  const resultGroups = matrix ? groupMatrixByResult(matrix) : [];
  const resultIdMismatches = matrix ? findResultIdMismatches(matrix) : [];

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return others.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
      const count = targetCountByUser.get(u.userId) ?? 0;
      const pendingCount = activity?.pendingUpdateCountByUser[u.userId] ?? 0;
      switch (userFilter) {
        case 'has_assignments': return count > 0;
        case 'no_assignments': return (u.role === 'member' || u.role === 'analyst') && count === 0;
        case 'pending_activity': return pendingCount > 0;
        case 'approved': return u.status === 'approved';
        case 'pending': return u.status === 'pending';
        case 'rejected': return u.status === 'rejected';
        case 'admins': return u.role === 'admin' || u.role === 'super_admin';
        default: return true;
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    });
  }, [others, userSearch, userFilter, targetCountByUser, activity]);

  if (!isMatrixAdmin(profile)) return null;

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-8 py-10">
        <p className="font-mono text-xs uppercase tracking-wider" style={{ color: ACCENT }}>Matrix Administration</p>
        <h1 className="mt-1 font-display text-3xl" style={{ color: BRAND }}>Strategic Matrix — Data oversight</h1>
        <p className="mt-2 max-w-2xl text-sm text-charcoal/60">
          Operational monitoring of what users have entered into the Strategic Matrix — assignments,
          progress, submissions, reports and completeness. For technical platform diagnostics
          (service health, storage, technical account recovery), see System Administration instead.
        </p>

        {error && <p className="mt-4 text-sm" style={{ color: '#DC2626' }}>{error}</p>}
        {loading && <p className="mt-8 font-mono text-sm text-charcoal/50">Loading…</p>}

        {!loading && (
          <>
            {/* SUMMARY CARDS */}
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <SummaryCard label="Total Matrix targets" value={targets.length} hint={`${thresholds.expectedTargetCount} expected`} />
              <SummaryCard label="Assigned targets" value={targets.length - unassignedTargets.length} tone="ok" />
              <SummaryCard label="Unassigned targets" value={unassignedTargets.length}
                tone={unassignedTargets.length === 0 ? 'ok' : 'bad'} onClick={() => jumpToCoverage('unassigned')} />
              <SummaryCard label="Targets updated recently" value={targets.length - staleTargets.length} tone="ok"
                hint={`within ${thresholds.staleDataThresholdDays}d`} />
              <SummaryCard label="Targets with no recent update" value={staleTargets.length}
                tone={staleTargets.length === 0 ? 'ok' : 'bad'} onClick={() => jumpToCoverage('stale')}
                hint={`no update in ${thresholds.staleDataThresholdDays}d+`} />
              <SummaryCard label="Pending progress submissions" value={activity?.pendingUpdateTotal ?? 0}
                tone={(activity?.pendingUpdateTotal ?? 0) === 0 ? 'ok' : 'warn'} href="/admin/review" />
              <SummaryCard label="Reports / evidence submitted" value={activity?.totalReports ?? 0} />
              <SummaryCard label="Users with assignments" value={usersWithAssignments.length}
                onClick={() => jumpToUsers('has_assignments')} />
              <SummaryCard label="Users with zero assignments" value={usersWithZero.length}
                tone={usersWithZero.length === 0 ? 'ok' : 'bad'} onClick={() => jumpToUsers('no_assignments')} />
              <SummaryCard label="Overall Matrix progress" value={`${overallProgress}%`} tone={overallProgress >= 50 ? 'ok' : 'warn'} />
            </div>

            <Section title={`Pending requests (${pending.length})`}>
              {pending.length === 0 && <Empty>No pending requests.</Empty>}
              {pending.map((p) => (
                <UserRow key={p.$id} profile={p} sections={matrix?.sections ?? []} onPatch={patch} callerProfile={profile} />
              ))}
            </Section>

            {/* USER OVERSIGHT */}
            <div ref={usersRef}>
              <Section title={`Users (${filteredUsers.length} of ${others.length})`}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name or email…"
                    className="auth-input w-auto max-w-xs"
                  />
                  {([
                    ['all', 'All'], ['has_assignments', 'Has assignments'], ['no_assignments', 'No assignments'],
                    ['pending_activity', 'Pending activity'], ['approved', 'Approved'], ['pending', 'Pending account'],
                    ['rejected', 'Rejected'], ['admins', 'Admins'],
                  ] as [UserFilter, string][]).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setUserFilter(key)}
                      className="rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition"
                      style={userFilter === key
                        ? { backgroundColor: BRAND, borderColor: BRAND, color: 'white' }
                        : { borderColor: '#D0D8DA', color: '#666' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {filteredUsers.length === 0 && <Empty>No users match this filter.</Empty>}
                {filteredUsers.map((p) => (
                  <UserRow
                    key={p.$id}
                    profile={p}
                    sections={matrix?.sections ?? []}
                    onPatch={patch}
                    callerProfile={profile}
                    targetsAssigned={targetCountByUser.get(p.userId) ?? 0}
                    pendingSubmissions={activity?.pendingUpdateCountByUser[p.userId] ?? 0}
                    reportsSubmitted={activity?.reportCountByUser[p.userId] ?? 0}
                    lastActivity={activity?.lastActivityByUser[p.userId]}
                  />
                ))}
              </Section>
            </div>

            {/* MATRIX COMPLETENESS */}
            <Section title="Matrix completeness">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile
                  label="Target count check"
                  value={targets.length === thresholds.expectedTargetCount ? `${targets.length} ✓` : `${targets.length} ≠ ${thresholds.expectedTargetCount}`}
                  tone={targets.length === thresholds.expectedTargetCount ? 'ok' : 'bad'}
                />
                <StatTile label="Unassigned targets" value={unassignedTargets.length} tone={unassignedTargets.length === 0 ? 'ok' : 'bad'} />
                <StatTile label="Members/analysts w/ 0 targets" value={usersWithZero.length} tone={usersWithZero.length === 0 ? 'ok' : 'bad'} />
                <StatTile
                  label="Result/Output consistency"
                  value={resultIdMismatches.length === 0 ? 'OK' : `${resultIdMismatches.length} mismatch${resultIdMismatches.length === 1 ? '' : 'es'}`}
                  tone={resultIdMismatches.length === 0 ? 'ok' : 'bad'}
                  title="Targets whose stored resultId disagrees with their output's resultId — a data-quality signal, not a /matrix display issue."
                />
              </div>
            </Section>

            {/* TARGET COVERAGE */}
            <div ref={coverageRef}>
              <Section title={`Target coverage (${targets.length})`}>
                <div className="mb-3 flex flex-wrap gap-2">
                  {([
                    ['all', 'All'], ['unassigned', 'Unassigned'], ['stale', 'Stale / no recent update'], ['pending_review', 'Has pending update'],
                  ] as [CoverageFilter, string][]).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setCoverageFilter(key)}
                      className="rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition"
                      style={coverageFilter === key
                        ? { backgroundColor: BRAND, borderColor: BRAND, color: 'white' }
                        : { borderColor: '#D0D8DA', color: '#666' }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-4">
                  {resultGroups.map((rg) => {
                    const rTargets = rg.targets;
                    if (rTargets.length === 0) return null;
                    const rAssigned = rTargets.filter((t) => (t.assignedUserIds?.length ?? 0) > 0).length;
                    const rProgress = averageProgress(rTargets.map((t) => t.progressPercent ?? 0));
                    const rOutstanding = rTargets.filter((t) => (activity?.pendingUpdateCountByTarget[t.$id] ?? 0) > 0).length;

                    return (
                      <ResultCoverageBlock
                        key={rg.result.$id}
                        result={rg.result}
                        outputs={rg.outputs}
                        assignedCount={rAssigned}
                        unassignedCount={rTargets.length - rAssigned}
                        avgProgress={rProgress}
                        outstandingUpdates={rOutstanding}
                        coverageFilter={coverageFilter}
                        isStale={isStale}
                        usersById={usersById}
                        activity={activity}
                      />
                    );
                  })}
                </div>
              </Section>
            </div>

            {/* RECENT ACTIVITY */}
            {activity && (
              <Section title="Recent submission activity">
                <div className="grid grid-cols-1 gap-4 border border-line bg-white p-4 md:grid-cols-3">
                  <ActivityColumn
                    title={`Comments (${activity.recentComments.length})`}
                    items={activity.recentComments.map((c) => ({
                      key: c.$id, who: c.userName,
                      what: targetsById.get(c.targetId)?.code ?? c.targetId,
                      when: c.createdAt, href: `/matrix/${c.targetId}`,
                    }))}
                  />
                  <ActivityColumn
                    title={`Reports uploaded (${activity.recentReports.length})`}
                    items={activity.recentReports.map((r) => ({
                      key: r.$id, who: r.uploadedByName,
                      what: `${targetsById.get(r.targetId)?.code ?? r.targetId} · ${r.fileName}`,
                      when: r.uploadedAt, href: `/matrix/${r.targetId}`,
                    }))}
                  />
                  <ActivityColumn
                    title={`Progress updates (${activity.recentPendingUpdates.length})`}
                    items={activity.recentPendingUpdates.map((p) => ({
                      key: p.$id, who: p.submittedByName,
                      what: `${targetsById.get(p.targetId)?.code ?? p.targetId} → ${p.proposedProgressPercent}% (${p.reviewStatus})`,
                      when: p.submittedAt, href: `/matrix/${p.targetId}`,
                    }))}
                  />
                </div>
              </Section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function SummaryCard({
  label, value, tone, hint, onClick, href,
}: {
  label: string; value: number | string; tone?: 'ok' | 'bad' | 'warn'; hint?: string; onClick?: () => void; href?: string;
}) {
  const color = tone === 'ok' ? '#15803D' : tone === 'bad' ? '#DC2626' : tone === 'warn' ? ACCENT : BRAND;
  const content = (
    <div className="h-full border border-line bg-white p-3 text-left transition hover:shadow-sm" style={{ borderRadius: '8px' }}>
      <p className="text-2xl font-bold" style={{ color }}>{value}</p>
      <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-charcoal/40">{label}</p>
      {hint && <p className="mt-0.5 text-[10px] text-charcoal/30">{hint}</p>}
    </div>
  );
  if (href) return <Link href={href} className="block h-full">{content}</Link>;
  if (onClick) return <button onClick={onClick} className="block h-full w-full">{content}</button>;
  return content;
}

function StatTile({ label, value, tone, title }: { label: string; value: number | string; tone?: 'ok' | 'bad'; title?: string }) {
  const color = tone === 'ok' ? '#15803D' : tone === 'bad' ? '#DC2626' : '#16322A';
  return (
    <div className="border border-line bg-white p-3" title={title}>
      <p className="text-2xl font-bold" style={{ color }}>{value}</p>
      <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-charcoal/40">{label}</p>
    </div>
  );
}

function ResultCoverageBlock({
  result, outputs, assignedCount, unassignedCount, avgProgress, outstandingUpdates,
  coverageFilter, isStale, usersById, activity,
}: {
  result: any; outputs: { output: any; targets: TargetDoc[] }[];
  assignedCount: number; unassignedCount: number; avgProgress: number; outstandingUpdates: number;
  coverageFilter: CoverageFilter; isStale: (t: TargetDoc) => boolean;
  usersById: Map<string, Profile>; activity: ActivityData | null;
}) {
  const [expanded, setExpanded] = useState(coverageFilter !== 'all');

  const matches = (t: TargetDoc) => {
    switch (coverageFilter) {
      case 'unassigned': return (t.assignedUserIds?.length ?? 0) === 0;
      case 'stale': return isStale(t);
      case 'pending_review': return (activity?.pendingUpdateCountByTarget[t.$id] ?? 0) > 0;
      default: return true;
    }
  };

  const visibleOutputs = outputs
    .map((og) => ({ ...og, targets: og.targets.filter(matches) }))
    .filter((og) => og.targets.length > 0);

  if (coverageFilter !== 'all' && visibleOutputs.length === 0) return null;

  return (
    <div className="border border-line bg-white p-4">
      <button onClick={() => setExpanded((e) => !e)} className="flex w-full flex-wrap items-center justify-between gap-3 text-left">
        <p className="font-mono text-xs font-bold uppercase tracking-wider" style={{ color: BRAND }}>
          {result.code} — {result.title}
        </p>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-charcoal/50">
          <span>{assignedCount + unassignedCount} targets</span>
          <span className={unassignedCount > 0 ? 'font-bold' : ''} style={unassignedCount > 0 ? { color: '#DC2626' } : undefined}>{unassignedCount} unassigned</span>
          <span>{avgProgress}% avg progress</span>
          {outstandingUpdates > 0 && <span style={{ color: ACCENT }}>{outstandingUpdates} outstanding</span>}
          <span className="text-charcoal/30">{expanded ? '▲ hide' : '▼ show'}</span>
        </div>
      </button>

      {expanded && (
        <div className="mt-3 space-y-3">
          {visibleOutputs.map((og) => (
            <div key={og.output.$id}>
              <p className="font-mono text-[10px] uppercase tracking-wider text-charcoal/40">
                Output {og.output.code} — {og.output.title} <span className="text-charcoal/30">({og.targets.length})</span>
              </p>
              <div className="mt-1 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase tracking-wider text-charcoal/40">
                      <th className="pb-1 pr-3">Code</th>
                      <th className="pb-1 pr-3">Description</th>
                      <th className="pb-1 pr-3">Assigned to</th>
                      <th className="pb-1 pr-3">Progress</th>
                      <th className="pb-1 pr-3">Status</th>
                      <th className="pb-1 pr-3">Last update</th>
                      <th className="pb-1 pr-3">Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {og.targets.map((t) => {
                      const unassigned = (t.assignedUserIds?.length ?? 0) === 0;
                      const stale = isStale(t);
                      const hasPending = (activity?.pendingUpdateCountByTarget[t.$id] ?? 0) > 0;
                      const reportCount = activity?.reportCountByTarget[t.$id] ?? 0;
                      const names = (t.assignedUserIds ?? []).map((uid) => usersById.get(uid)?.name ?? uid).join(', ');
                      const days = daysSince(t.updatedAt);
                      return (
                        <tr key={t.$id} className="border-t border-line/60">
                          <td className="py-1.5 pr-3 font-mono text-xs text-charcoal/50">
                            <Link href={`/matrix/${t.$id}`} className="underline hover:no-underline" style={{ color: BRAND }}>{t.code}</Link>
                          </td>
                          <td className="py-1.5 pr-3 text-charcoal/80">{t.description}</td>
                          <td className="py-1.5 pr-3">
                            <span className={unassigned ? 'font-bold' : 'text-charcoal/70'} style={unassigned ? { color: '#DC2626' } : undefined}>
                              {unassigned ? 'Unassigned' : names}
                            </span>
                          </td>
                          <td className="py-1.5 pr-3 text-charcoal/70">{t.progressPercent}%</td>
                          <td className="py-1.5 pr-3 text-charcoal/70">
                            {t.status}
                            {hasPending && <span className="ml-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white" style={{ backgroundColor: ACCENT }}>pending review</span>}
                          </td>
                          <td className="py-1.5 pr-3" style={stale ? { color: '#DC2626', fontWeight: 700 } : undefined}>
                            {days === null ? 'never' : `${days}d ago`}
                          </td>
                          <td className="py-1.5 pr-3 text-charcoal/60">{reportCount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ActivityColumn({
  title, items,
}: {
  title: string;
  items: { key: string; who: string; what: string; when: string; href: string }[];
}) {
  return (
    <div>
      <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-charcoal/40">{title}</p>
      <div className="space-y-2">
        {items.length === 0 && <p className="text-xs italic text-charcoal/30">None yet.</p>}
        {items.map((item) => (
          <Link key={item.key} href={item.href} className="block border-b border-line/60 pb-2 text-xs hover:bg-parchment/40">
            <p className="font-medium text-ink">{item.who}</p>
            <p className="truncate text-charcoal/50">{item.what}</p>
            <p className="font-mono text-[10px] text-charcoal/40">{formatUgTime(item.when)}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-8">
      <p className="font-mono text-[11px] uppercase tracking-wider text-charcoal/50">{title}</p>
      <div className="mt-3 space-y-3">{children}</div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="border border-line bg-white px-4 py-6 text-center font-mono text-xs text-charcoal/40">{children}</p>;
}

function UserRow({
  profile,
  sections,
  onPatch,
  callerProfile,
  targetsAssigned,
  pendingSubmissions,
  reportsSubmitted,
  lastActivity,
}: {
  profile: Profile;
  sections: { slug: string; name: string }[];
  onPatch: (id: string, body: { status?: ProfileStatus; role?: Role; sectionSlugs?: string[] }) => void;
  callerProfile: Profile | null;
  targetsAssigned?: number;
  pendingSubmissions?: number;
  reportsSubmitted?: number;
  lastActivity?: string;
}) {
  const [role, setRole] = useState<Role>(profile.role);
  const [sectionSlugs, setSectionSlugs] = useState<string[]>(profile.sectionSlugs ?? []);
  const flagged = (profile.role === 'member' || profile.role === 'analyst') && (targetsAssigned ?? 0) === 0;

  function toggleSection(slug: string) {
    setSectionSlugs((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));
  }

  return (
    <div className="border border-line bg-white p-4" style={flagged ? { backgroundColor: '#FEF2F2' } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-ink">{profile.name}</p>
          <p className="font-mono text-xs text-charcoal/50">{profile.email}</p>
          {targetsAssigned !== undefined && (
            <div className="mt-1 flex flex-wrap gap-x-3 font-mono text-[10px] uppercase tracking-wider">
              <span className={flagged ? 'font-bold' : 'text-charcoal/40'} style={flagged ? { color: '#DC2626' } : undefined}>
                {targetsAssigned} target{targetsAssigned === 1 ? '' : 's'} assigned{flagged ? ' — none assigned' : ''}
              </span>
              {!!pendingSubmissions && <span style={{ color: ACCENT }}>{pendingSubmissions} pending submission{pendingSubmissions === 1 ? '' : 's'}</span>}
              {!!reportsSubmitted && <span className="text-charcoal/40">{reportsSubmitted} report{reportsSubmitted === 1 ? '' : 's'}</span>}
              {lastActivity && <span className="text-charcoal/30">last active {formatUgTime(lastActivity)}</span>}
            </div>
          )}
        </div>
        <span
          className={`font-mono text-[10px] uppercase tracking-wider ${
            profile.status === 'approved' ? 'text-teal' : profile.status === 'rejected' ? 'text-clay' : 'text-amber'
          }`}
        >
          {profile.status}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="auth-input w-auto">
          <option value="viewer">Viewer</option>
          <option value="member">Member (section editor)</option>
          <option value="analyst">Analyst</option>
          <option value="admin">Admin</option>
          {profile?.role === 'super_admin' && <option value="super_admin">Super Admin</option>}
        </select>

        <details className="relative">
          <summary className="cursor-pointer border border-line px-3 py-2 font-mono text-xs uppercase tracking-wider text-charcoal/60">
            Sections ({sectionSlugs.length})
          </summary>
          <div className="absolute z-10 mt-1 max-h-64 w-64 overflow-y-auto border border-line bg-white p-2 shadow-lg">
            {sections.map((s) => (
              <label key={s.slug} className="flex items-center gap-2 px-2 py-1 text-sm hover:bg-parchment">
                <input type="checkbox" checked={sectionSlugs.includes(s.slug)} onChange={() => toggleSection(s.slug)} />
                {s.name}
              </label>
            ))}
          </div>
        </details>

        <button
          onClick={() => onPatch(profile.$id, { role, sectionSlugs })}
          className="border border-ink px-3 py-2 font-mono text-xs uppercase tracking-wider text-ink hover:bg-ink hover:text-parchment"
        >
          Save role &amp; sections
        </button>

        {profile.status !== 'approved' && (
          <button
            onClick={() => onPatch(profile.$id, { status: 'approved', role, sectionSlugs })}
            className="bg-teal px-3 py-2 font-mono text-xs uppercase tracking-wider text-parchment hover:opacity-90"
          >
            Approve
          </button>
        )}
        {profile.status !== 'rejected' && (
          <button
            onClick={() => onPatch(profile.$id, { status: 'rejected' })}
            className="bg-clay px-3 py-2 font-mono text-xs uppercase tracking-wider text-parchment hover:opacity-90"
          >
            Reject
          </button>
        )}
      </div>
    </div>
  );
}
