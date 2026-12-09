/**
 * Actions written to audit_logs. Same names as the frontend's AuditAction
 * (helpers/audit/audit.ts) where they overlap. Add new names here; never
 * rename one, old rows keep it.
 */
export const AUDIT_ACTIONS = [
  'STAFF_CREATED',
  'STAFF_UPDATED',
  'STAFF_ROLE',
  'STAFF_PASSWORD_RESET',
  'STAFF_DELETED',
  'BRANCH_DELETE',
  'MENU_PUBLISH',
  'QR_REGENERATE',
  'SHIFT_CLOSED',
  'SHIFT_STARTED',
  'SHIFT_START_UPDATED',
  'CASH_MOVEMENT_ADDED',
  'CASH_MOVEMENT_REMOVED',
  'PRINT_SETTINGS',
  'STAFF_ORDER',
  'PAYMENT_COLLECTED',
  'TABLE_BILL_PAID',
  'ORDER_CLEARED',
  'REFUND',
  'KITCHEN_STATUS',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];
