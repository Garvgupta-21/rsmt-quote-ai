import { hasPermission, type Role } from "@rsmt/shared";

export interface ApproverActor {
  id: string;
  role: Role;
}

export interface ApprovableQuote {
  createdByUserId: string;
}

/**
 * Record-level segregation-of-duties rule:
 * A user may approve a quote ONLY if they hold `quote:approve` AND
 * they did not create the quote themselves.
 */
export function canApprove(user: ApproverActor, quote: ApprovableQuote): boolean {
  if (!hasPermission(user.role, "quote:approve")) {
    return false;
  }
  return user.id !== quote.createdByUserId;
}
