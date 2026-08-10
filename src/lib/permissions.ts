import type { Profile, TargetDoc } from '@/types';

const RESULT_ADMIN_MAP: Record<string, string[]> = {
  'R1': ['mkizza@nrep.ug'],
  'R3': ['mkizza@nrep.ug'],
  'R2': ['enabaho@nrep.ug'],
  'R6': ['enabaho@nrep.ug'],
  'R4': ['pnduhuura@nrep.ug'],
  'R5': ['pnduhuura@nrep.ug'],
};

function approved(profile: Profile | null): boolean {
  return !!profile && profile.status === 'approved';
}

export function isSuperAdmin(profile: Profile | null): boolean {
  return approved(profile) && profile!.role === 'super_admin';
}

export function isAdmin(profile: Profile | null): boolean {
  return approved(profile) && (profile!.role === 'admin' || profile!.role === 'super_admin');
}

export function isSystemAdmin(profile: Profile | null): boolean {
  return isAdmin(profile) && (!profile?.sectionSlugs || profile.sectionSlugs.length === 0);
}

export function isSectionAdmin(profile: Profile | null, target?: TargetDoc): boolean {
  if (!approved(profile)) return false;
  if (profile!.role !== 'admin') return false;
  if (!profile!.sectionSlugs || profile!.sectionSlugs.length === 0) return false;
  return true;
}

export function canAccessAdminPanel(profile: Profile | null): boolean {
  return isAdmin(profile);
}

export function canAccessReviewQueue(profile: Profile | null): boolean {
  return isAdmin(profile) || profile?.role === 'analyst';
}

export function canEditTarget(profile: Profile | null, target: TargetDoc): boolean {
  if (!approved(profile)) return false;
  if (isAdmin(profile)) return true;
  if (profile!.role === 'member' || profile!.role === 'analyst') {
    return target.assignedUserIds?.includes(profile!.userId) ?? false;
  }
  return false;
}

/**
 * canContributeToTarget — controls upload, comment, and link buttons.
 * More permissive than canEditTarget: also allows sectionSlugs as fallback
 * in case assignedUserIds is stale or mismatched.
 */
export function canContributeToTarget(profile: Profile | null, target: TargetDoc): boolean {
  if (!approved(profile)) return false;
  if (isAdmin(profile)) return true;
  if (profile!.role === 'analyst') return true;
  if (profile!.role === 'member') {
    // Primary: direct assignment
    if (target.assignedUserIds?.includes(profile!.userId)) return true;
    // Fallback: section membership (handles edge case where userId mismatch exists)
    if (profile!.sectionSlugs?.includes(target.sectionSlug)) return true;
    return false;
  }
  return false;
}

export function canReviewUpdates(profile: Profile | null): boolean {
  if (!approved(profile)) return false;
  return isAdmin(profile) || profile!.role === 'analyst';
}

export function canScoreTarget(profile: Profile | null, target: TargetDoc, resultCode?: string): boolean {
  if (!approved(profile)) return false;
  if (profile!.role !== 'admin') return false;
  if (!profile!.sectionSlugs || profile!.sectionSlugs.length === 0) return false;
  if (!resultCode) return true;
  const admins = RESULT_ADMIN_MAP[resultCode] ?? [];
  return admins.includes(profile!.email);
}

export function canGiveMemberScore(profile: Profile | null, target?: TargetDoc): boolean {
  if (!approved(profile)) return false;
  if (!target) return false;
  if (profile!.role !== 'member') return false;
  // Primary: direct assignment
  if (target.assignedUserIds?.includes(profile!.userId)) return true;
  // Fallback: section membership
  if (profile!.sectionSlugs?.includes(target.sectionSlug)) return true;
  return false;
}

export function canGiveOverallScore(profile: Profile | null): boolean {
  return isSystemAdmin(profile);
}
