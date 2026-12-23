export const ROLES = ["SALES", "ENGINEER", "MANAGER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "rfq:upload",
  "rfq:read",
  "spec:confirm",
  "clarification:send",
  "match:confirm",
  "quote:draft",
  "quote:read",
  "quote:approve",
  "catalog:edit",
  "hsn:edit",
  "user:manage",
  "audit:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Single source of truth for Role -> Permissions mapping.
 * Adding a 5th role only requires adding one entry here; routes never hardcode role names.
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  SALES: [
    "rfq:upload",
    "rfq:read",
    "clarification:send",
    "quote:draft",
    "quote:read",
  ],
  ENGINEER: [
    "rfq:upload",
    "rfq:read",
    "spec:confirm",
    "clarification:send",
    "match:confirm",
    "quote:read",
  ],
  MANAGER: [
    "rfq:read",
    "quote:read",
    "quote:approve",
    "audit:read",
  ],
  ADMIN: [
    "rfq:read",
    "quote:read",
    "catalog:edit",
    "hsn:edit",
    "user:manage",
    "audit:read",
  ],
};

export function isValidRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
