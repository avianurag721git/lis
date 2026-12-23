import { AppError } from "../../common/errors/AppError";
import { HTTP_STATUS } from "../../common/constants/httpStatus";
import { auditService } from "../audit/audit.service";
import {
  createUserAccount,
  listTenantUsers,
  resetUserPasswordToTemporary,
  resolveUserById,
  setUserActive,
  updateUserPermissions as applyUserPermissions,
  updateUserProfile
} from "../auth/auth.service";
import {
  normalizeRole,
  PERMISSIONS,
  Permission,
  resolveEffectivePermissions,
  ROLE_DEFAULT_PERMISSIONS,
  RegisterRole
} from "../auth/permissions";
import { PublicUser } from "../auth/auth.types";
import { userPermissionsRepository } from "./userPermissions.repository";
import { generateTemporaryPassword } from "./temporaryPassword";

export type TenantUserRow = PublicUser;

/** Roles a lab administrator may assign from staff management. */
export const STAFF_ROLES = ["LAB_MANAGER", "RECEPTIONIST", "PHLEBOTOMIST", "LAB_TECH", "PATHOLOGIST"] as const satisfies readonly RegisterRole[];
export type StaffRole = (typeof STAFF_ROLES)[number];

const loadTenantUser = async (tenantId: string, userId: string) => {
  const user = await resolveUserById(userId);
  if (!user || user.tenantId !== tenantId) {
    throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
  }
  return user;
};

/** A lab must always keep at least one active manager who can administer it. */
const assertNotLastActiveManager = async (tenantId: string, userId: string): Promise<void> => {
  const users = await listTenantUsers(tenantId);
  const otherManagers = users.filter(
    (u) => u.id !== userId && u.isActive && normalizeRole(u.role) === "LAB_MANAGER"
  );
  if (otherManagers.length === 0) {
    throw new AppError(
      "This is the only active lab manager. Add or activate another lab manager first.",
      HTTP_STATUS.CONFLICT,
      "LAST_ACTIVE_MANAGER"
    );
  }
};

const assertCanGrantRole = (actorRole: string, role: string): void => {
  const actor = normalizeRole(actorRole);
  if (normalizeRole(role) === "LAB_MANAGER" && actor !== "LAB_MANAGER" && actor !== "SUPER_ADMIN") {
    throw new AppError("Only a lab manager can grant the lab manager role", HTTP_STATUS.FORBIDDEN, "FORBIDDEN");
  }
};

export const usersService = {
  async listTenantStaff(tenantId: string): Promise<TenantUserRow[]> {
    return (await listTenantUsers(tenantId)).filter((u) => normalizeRole(u.role) !== "PATIENT");
  },

  async createStaff(input: {
    tenantId: string;
    actorUserId: string;
    actorRole: string;
    name: string;
    email: string;
    role: StaffRole;
  }): Promise<{ user: TenantUserRow; temporaryPassword: string }> {
    assertCanGrantRole(input.actorRole, input.role);
    const temporaryPassword = generateTemporaryPassword();
    const user = await createUserAccount({
      tenantId: input.tenantId,
      name: input.name,
      email: input.email,
      password: temporaryPassword,
      role: input.role,
      mustChangePassword: true
    });
    auditService.log({
      userId: input.actorUserId,
      tenantId: input.tenantId,
      action: "CREATE",
      entity: "User",
      entityId: user.id,
      metadata: { email: user.email, role: user.role, credentialIssued: "temporary" }
    });
    return { user, temporaryPassword };
  },

  async updateStaff(input: {
    tenantId: string;
    actorUserId: string;
    actorRole: string;
    targetUserId: string;
    name?: string;
    role?: StaffRole;
  }): Promise<TenantUserRow> {
    const before = await loadTenantUser(input.tenantId, input.targetUserId);
    const previous = { name: before.name, role: before.role };
    if (input.role) {
      assertCanGrantRole(input.actorRole, input.role);
      const demoting =
        normalizeRole(before.role) === "LAB_MANAGER" && normalizeRole(input.role) !== "LAB_MANAGER";
      if (demoting) {
        if (input.targetUserId === input.actorUserId) {
          throw new AppError("You cannot remove your own lab manager role", HTTP_STATUS.CONFLICT, "SELF_DEMOTION");
        }
        await assertNotLastActiveManager(input.tenantId, input.targetUserId);
      }
    }
    const { user, roleChanged } = await updateUserProfile(input.targetUserId, input.tenantId, {
      ...(input.name ? { name: input.name } : {}),
      ...(input.role ? { role: input.role } : {})
    });
    if (roleChanged) {
      // Stored overrides are re-applied at boot, so they must follow the new role's defaults.
      await userPermissionsRepository.upsert(input.tenantId, user.id, user.customPermissions, input.actorUserId);
    }
    auditService.log({
      userId: input.actorUserId,
      tenantId: input.tenantId,
      action: "UPDATE",
      entity: "User",
      entityId: user.id,
      metadata: { previous, next: { name: user.name, role: user.role }, permissionsResetToRoleDefaults: roleChanged }
    });
    return user;
  },

  async setActive(input: {
    tenantId: string;
    actorUserId: string;
    targetUserId: string;
    active: boolean;
    reason?: string;
  }): Promise<TenantUserRow> {
    const target = await loadTenantUser(input.tenantId, input.targetUserId);
    if (!input.active) {
      if (input.targetUserId === input.actorUserId) {
        throw new AppError("You cannot deactivate your own account", HTTP_STATUS.CONFLICT, "SELF_DEACTIVATION");
      }
      if (normalizeRole(target.role) === "LAB_MANAGER") {
        await assertNotLastActiveManager(input.tenantId, input.targetUserId);
      }
    }
    if (target.isActive === input.active) {
      return (await listTenantUsers(input.tenantId)).find((u) => u.id === target.id)!;
    }
    const user = await setUserActive(input.targetUserId, input.tenantId, input.active, input.actorUserId);
    auditService.log({
      userId: input.actorUserId,
      tenantId: input.tenantId,
      action: input.active ? "USER_ACTIVATED" : "USER_DEACTIVATED",
      entity: "User",
      entityId: user.id,
      metadata: { email: user.email, role: user.role, ...(input.reason ? { reason: input.reason } : {}) }
    });
    return user;
  },

  async resetPassword(input: {
    tenantId: string;
    actorUserId: string;
    targetUserId: string;
  }): Promise<{ temporaryPassword: string }> {
    const target = await loadTenantUser(input.tenantId, input.targetUserId);
    if (!target.isActive) {
      throw new AppError("Activate the account before resetting its password", HTTP_STATUS.CONFLICT, "USER_INACTIVE");
    }
    const temporaryPassword = generateTemporaryPassword();
    await resetUserPasswordToTemporary(target.id, temporaryPassword);
    auditService.log({
      userId: input.actorUserId,
      tenantId: input.tenantId,
      action: "PASSWORD_RESET",
      entity: "User",
      entityId: target.id,
      metadata: { email: target.email, sessionsRevoked: true }
    });
    return { temporaryPassword };
  },

  async updatePermissions(input: {
    tenantId: string;
    targetUserId: string;
    permissions: Permission[];
    modifiedByUserId: string;
  }): Promise<TenantUserRow> {
    const target = await resolveUserById(input.targetUserId);
    if (!target || target.tenantId !== input.tenantId) {
      throw new AppError("User not found", HTTP_STATUS.NOT_FOUND, "USER_NOT_FOUND");
    }

    const invalid = input.permissions.filter((p) => !PERMISSIONS.includes(p));
    if (invalid.length > 0) {
      throw new AppError("Invalid permission values", HTTP_STATUS.BAD_REQUEST, "INVALID_PERMISSIONS");
    }

    const previousPermissions = resolveEffectivePermissions(target);
    const updated = await applyUserPermissions(input.targetUserId, input.permissions);
    await userPermissionsRepository.upsert(
      input.tenantId,
      input.targetUserId,
      input.permissions,
      input.modifiedByUserId
    );

    await auditService.log({
      userId: input.modifiedByUserId,
      tenantId: input.tenantId,
      action: "UPDATE",
      entity: "UserPermissions",
      entityId: input.targetUserId,
      metadata: {
        modifiedBy: input.modifiedByUserId,
        previousPermissions,
        newPermissions: input.permissions,
        targetEmail: target.email
      }
    });

    return updated;
  },

  roleDefaults(role: string): Permission[] {
    return [...ROLE_DEFAULT_PERMISSIONS[normalizeRole(role)]];
  }
};
