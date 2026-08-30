'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Sidebar } from '@/components/Sidebar';
import { authedFetch } from '@/lib/authed-fetch';

function MaintenanceBanner({ message }: { message: string }) {
  return (
    <div className="px-4 py-2 text-center text-xs font-bold text-white" style={{ backgroundColor: '#D98E2B' }}>
      ⚠️ {message}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { loading, authUser, profile } = useAuth();
  const router = useRouter();
  const [maintenance, setMaintenance] = useState<{ enabled: boolean; message: string | null }>({ enabled: false, message: null });

  useEffect(() => {
    if (loading) return;
    if (!authUser) return router.replace('/login');
    if (profile?.status !== 'approved') return router.replace('/pending');
  }, [loading, authUser, profile, router]);

  useEffect(() => {
    if (!authUser || profile?.status !== 'approved') return;
    authedFetch('/api/system-status')
      .then((res) => setMaintenance({ enabled: !!res.maintenanceModeEnabled, message: res.maintenanceMessage }))
      .catch(() => {}); // non-critical — never block the app on this
  }, [authUser, profile]);

  if (loading || !authUser || profile?.status !== 'approved') {
    return (
      <div className="flex h-screen items-center justify-center bg-parchment">
        <p className="font-mono text-sm uppercase tracking-wider text-charcoal/50">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex">
      <Sidebar />
      <main className="h-screen flex-1 overflow-y-auto bg-parchment">
        {maintenance.enabled && maintenance.message && <MaintenanceBanner message={maintenance.message} />}
        {children}
      </main>
    </div>
  );
}
