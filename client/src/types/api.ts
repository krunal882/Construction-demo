export const roles = {
  super_admin: "Super Admin",
  organization_admin: "Organization Admin",
  project_manager: "Project Manager",
  site_engineer: "Site Engineer",
  contractor: "Contractor",
} as const;

export type Role = keyof typeof roles;
export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  organizationId: string | null;
  organizationName?: string | null;
  phone: string;
  isActive: boolean;
  lastLoginAt: string | null;
};
export type Organization = {
  _id: string;
  name: string;
  slug: string;
  email: string;
  phone: string;
  address: string;
  isActive: boolean;
};

export type Success<T> = { success: true; data: T };
export type PaginationInfo = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};
export type Paged<T> = Success<T[]> & { pagination: PaginationInfo };
