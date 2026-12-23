import { httpClient } from "../../services/http";
import type { Permission, LabUserRole } from "../auth/permissions";

export type TenantStaffUser = {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: LabUserRole | string;
  customPermissions: Permission[];
  effectivePermissions: Permission[];
  createdAt: string;
  isActive: boolean;
  mustChangePassword: boolean;
};

/** Mirrors backend `STAFF_ROLES`. */
export const STAFF_ROLES = ["LAB_MANAGER", "RECEPTIONIST", "PHLEBOTOMIST", "LAB_TECH", "PATHOLOGIST"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

type ApiOk<T> = { success: true; data: T };

export const usersService = {
  async listStaff(): Promise<TenantStaffUser[]> {
    const { data } = await httpClient.get<ApiOk<{ users: TenantStaffUser[] }>>("/api/users");
    return data.data.users;
  },

  async createStaff(input: { name: string; email: string; role: StaffRole }): Promise<{
    user: TenantStaffUser;
    temporaryPassword: string;
  }> {
    const { data } = await httpClient.post<ApiOk<{ user: TenantStaffUser; temporaryPassword: string }>>(
      "/api/users",
      input
    );
    return data.data;
  },

  async updateStaff(userId: string, input: { name?: string; role?: StaffRole }): Promise<TenantStaffUser> {
    const { data } = await httpClient.patch<ApiOk<{ user: TenantStaffUser }>>(`/api/users/${userId}`, input);
    return data.data.user;
  },

  async setActive(userId: string, active: boolean, reason?: string): Promise<TenantStaffUser> {
    const { data } = await httpClient.post<ApiOk<{ user: TenantStaffUser }>>(`/api/users/${userId}/active`, {
      active,
      ...(reason ? { reason } : {})
    });
    return data.data.user;
  },

  async resetPassword(userId: string): Promise<{ temporaryPassword: string }> {
    const { data } = await httpClient.post<ApiOk<{ temporaryPassword: string }>>(
      `/api/users/${userId}/reset-password`,
      {}
    );
    return data.data;
  },

  async updatePermissions(userId: string, permissions: Permission[]): Promise<TenantStaffUser> {
    const { data } = await httpClient.patch<ApiOk<{ user: TenantStaffUser }>>(`/api/users/${userId}/permissions`, {
      permissions
    });
    return data.data.user;
  },

  async roleDefaults(role: string): Promise<Permission[]> {
    const { data } = await httpClient.get<ApiOk<{ permissions: Permission[] }>>(`/api/users/role-defaults/${role}`);
    return data.data.permissions;
  }
};
