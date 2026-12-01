import type { NextFunction, Request, Response } from 'express';
import { maskCivilIdWithPermission } from '../../src/lib/gymCalculations.ts';
import type { NavSection, RolePermissionConfig, UserRole } from '../../src/types/ragnos.ts';
import { loadLiveRolePermissions, recordAuditEvent, resolveSessionFromRequest } from './auth.ts';
import { asyncHandler } from './asyncHandler.ts';

export const requireAuth = asyncHandler(async (req, res, next) => {
  const sess = await resolveSessionFromRequest(req);
  if (!sess || !req.authUser) {
    res.status(401).json({ ok: false, error: 'UNAUTHENTICATED' });
    return;
  }
  req.rolePermissions = await loadLiveRolePermissions();
  next();
});

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const role = req.authUser?.role;
    if (!role || !allowedRoles.includes(role)) {
      void recordAuditEvent({
        actorUserId: req.authUser?.id,
        actorRole: role,
        action: 'RBAC_ROLE_DENIED',
        targetType: 'route',
        targetId: req.route?.path,
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      res.status(403).json({ ok: false, error: 'FORBIDDEN' });
      return;
    }
    next();
  };
}

export function requireSection(
  section: NavSection,
  capability?: keyof Pick<
    RolePermissionConfig,
    'canViewRevenue' | 'canViewUnmaskedCivilId' | 'canViewFinancialNotifications' | 'canViewStockAlerts'
  >
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    const permsMap = req.rolePermissions;
    if (!user || !permsMap) {
      res.status(401).json({ ok: false, error: 'UNAUTHENTICATED' });
      return;
    }

    const cfg = permsMap[user.role];
    const hasSection = Boolean(cfg?.sections?.[section]);
    const hasCapability = capability ? Boolean(cfg?.[capability]) : true;

    if (!hasSection || !hasCapability) {
      void recordAuditEvent({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'RBAC_SECTION_DENIED',
        targetType: section,
        targetId: capability || section,
        ipAddress: req.ip,
        outcome: 'DENIED',
      });
      res.status(403).json({ ok: false, error: 'FORBIDDEN' });
      return;
    }
    next();
  };
}

export function canAccessFinancials(req: Request): boolean {
  const user = req.authUser;
  const cfg = user && req.rolePermissions ? req.rolePermissions[user.role] : undefined;
  return Boolean(cfg?.canViewRevenue);
}

export function sanitizeMemberForRequest<T extends { civilId?: string | null; civilIdPhotoUrl?: unknown }>(
  member: T,
  req: Request
): T {
  const user = req.authUser;
  const cfg = user && req.rolePermissions ? req.rolePermissions[user.role] : undefined;
  if (!user) return { ...member, civilId: undefined, civilIdPhotoUrl: undefined };
  if (cfg?.canViewUnmaskedCivilId) return member;
  return {
    ...member,
    civilIdPhotoUrl: undefined,
    civilId: member.civilId
      ? maskCivilIdWithPermission(member.civilId, user.role, false)
      : undefined,
  };
}

export function sanitizeStaffForRequest<
  T extends { civilId?: string | null; salaryKwd?: number }
>(staff: T, req: Request): T {
  const user = req.authUser;
  const cfg = user && req.rolePermissions ? req.rolePermissions[user.role] : undefined;
  if (!user) return { ...staff, civilId: undefined, salaryKwd: 0 };
  const maskedCivil =
    cfg?.canViewUnmaskedCivilId || !staff.civilId
      ? (staff.civilId ?? undefined)
      : maskCivilIdWithPermission(staff.civilId, user.role, false);
  const canSeeSalary = Boolean(cfg?.canViewRevenue);
  return {
    ...staff,
    civilId: maskedCivil,
    salaryKwd: canSeeSalary ? staff.salaryKwd : 0,
  };
}
