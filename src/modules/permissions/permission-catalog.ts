import { Role } from '@prisma/client';
import { FULL_ACCESS_ROLES } from 'src/common/roles/role-groups';

/**
 * Permission keys checked by @RequirePermissions. Keys are stored in the
 * `permissions` table and must never be renamed; add new keys instead.
 */
export const PERMISSIONS = {
  USER_VIEW: 'user.view',
  USER_CREATE: 'user.create',
  USER_EDIT: 'user.edit',
  USER_DELETE: 'user.delete',
  SETTINGS_EDIT: 'settings.edit',
  CATEGORY_VIEW: 'category.view',
  CATEGORY_CREATE: 'category.create',
  CATEGORY_EDIT: 'category.edit',
  CATEGORY_DELETE: 'category.delete',
  SHOP_VIEW: 'shop.view',
  SHOP_EDIT: 'shop.edit',
  BRANCH_VIEW: 'branch.view',
  BRANCH_CREATE: 'branch.create',
  BRANCH_EDIT: 'branch.edit',
  BRANCH_DELETE: 'branch.delete',
  PRODUCT_VIEW: 'product.view',
  PRODUCT_CREATE: 'product.create',
  PRODUCT_EDIT: 'product.edit',
  PRODUCT_DELETE: 'product.delete',
  PRODUCT_SOLD_OUT: 'product.sold_out',
  MODIFIER_VIEW: 'modifier.view',
  MODIFIER_CREATE: 'modifier.create',
  MODIFIER_EDIT: 'modifier.edit',
  MODIFIER_DELETE: 'modifier.delete',
  PUBLISH_VIEW: 'publish.view',
  PUBLISH_CREATE: 'publish.create',
  TABLE_VIEW: 'table.view',
  TABLE_CREATE: 'table.create',
  TABLE_EDIT: 'table.edit',
  TABLE_DELETE: 'table.delete',
  ORDER_VIEW: 'order.view',
  ORDER_TAKE: 'order.take',
  ORDER_COLLECT: 'order.collect',
  ORDER_CLEAR: 'order.clear',
  ORDER_REFUND: 'order.refund',
  ORDER_KITCHEN: 'order.kitchen',
  SERVICE_CALL_VIEW: 'service_call.view',
  SERVICE_CALL_HANDLE: 'service_call.handle',
  SHIFT_VIEW: 'shift.view',
  SHIFT_CLOSE: 'shift.close',
  PRINT_VIEW: 'print.view',
  PRINT_EDIT: 'print.edit',

  // Sidebar menus: one key per page. A role without the key does not see the
  // menu, and the page's own endpoints answer 403 where they are guarded.
  MENU_DASHBOARD: 'menu.dashboard',
  MENU_USER_MANAGEMENT: 'menu.user_management',
  MENU_ROLE_PERMISSIONS: 'menu.role_permissions',
  MENU_SETTINGS: 'menu.settings',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionDefinition {
  key: PermissionKey;
  group: string;
  description: string;
}

const P = PERMISSIONS;

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  { key: P.USER_VIEW, group: 'user', description: 'View users' },
  { key: P.USER_CREATE, group: 'user', description: 'Create users' },
  {
    key: P.USER_EDIT,
    group: 'user',
    description: 'Edit users and reset their passwords',
  },
  { key: P.USER_DELETE, group: 'user', description: 'Delete users' },
  { key: P.SETTINGS_EDIT, group: 'settings', description: 'Edit app settings' },
  {
    key: P.CATEGORY_VIEW,
    group: 'category',
    description: 'View menu categories',
  },
  {
    key: P.CATEGORY_CREATE,
    group: 'category',
    description: 'Create menu categories',
  },
  {
    key: P.CATEGORY_EDIT,
    group: 'category',
    description: 'Edit and reorder menu categories',
  },
  {
    key: P.CATEGORY_DELETE,
    group: 'category',
    description: 'Delete menu categories',
  },
  { key: P.SHOP_VIEW, group: 'shop', description: 'View the shop profile' },
  {
    key: P.SHOP_EDIT,
    group: 'shop',
    description: 'Edit the shop profile, logo, currency and tax settings',
  },
  { key: P.BRANCH_VIEW, group: 'branch', description: 'View branches' },
  { key: P.BRANCH_CREATE, group: 'branch', description: 'Create branches' },
  {
    key: P.BRANCH_EDIT,
    group: 'branch',
    description: 'Edit branches: hours, services, tax, open or closed',
  },
  { key: P.BRANCH_DELETE, group: 'branch', description: 'Delete branches' },
  { key: P.PRODUCT_VIEW, group: 'product', description: 'View products' },
  { key: P.PRODUCT_CREATE, group: 'product', description: 'Create products' },
  {
    key: P.PRODUCT_EDIT,
    group: 'product',
    description: 'Edit products, their sizes and pictures',
  },
  { key: P.PRODUCT_DELETE, group: 'product', description: 'Delete products' },
  {
    key: P.PRODUCT_SOLD_OUT,
    group: 'product',
    description: 'Mark products sold out or available at their branches',
  },
  {
    key: P.MODIFIER_VIEW,
    group: 'modifier',
    description: 'View option groups',
  },
  {
    key: P.MODIFIER_CREATE,
    group: 'modifier',
    description: 'Create option groups',
  },
  {
    key: P.MODIFIER_EDIT,
    group: 'modifier',
    description: 'Edit option groups and their options',
  },
  {
    key: P.MODIFIER_DELETE,
    group: 'modifier',
    description: 'Delete option groups',
  },
  {
    key: P.PUBLISH_VIEW,
    group: 'publish',
    description: 'See the published menu and its versions',
  },
  {
    key: P.PUBLISH_CREATE,
    group: 'publish',
    description: 'Publish the menu as a new version',
  },
  {
    key: P.TABLE_VIEW,
    group: 'table',
    description: 'See tables, QR codes and QR cards; print them',
  },
  {
    key: P.TABLE_CREATE,
    group: 'table',
    description: 'Add tables and counter QRs',
  },
  {
    key: P.TABLE_EDIT,
    group: 'table',
    description: 'Edit tables, arrange the table map, new QR codes, QR cards',
  },
  { key: P.TABLE_DELETE, group: 'table', description: 'Delete tables' },
  {
    key: P.ORDER_VIEW,
    group: 'order',
    description: 'See orders, reports and dashboard numbers',
  },
  {
    key: P.ORDER_TAKE,
    group: 'order',
    description: 'Take orders at the counter or a table (point of sale)',
  },
  {
    key: P.ORDER_COLLECT,
    group: 'order',
    description: 'Take the money for pay-later orders (cash or counter KHQR)',
  },
  {
    key: P.ORDER_CLEAR,
    group: 'order',
    description: 'Clear paid orders when the guests leave',
  },
  { key: P.ORDER_REFUND, group: 'order', description: 'Refund paid orders' },
  {
    key: P.ORDER_KITCHEN,
    group: 'order',
    description: 'Print kitchen tickets and change the kitchen status',
  },
  {
    key: P.SERVICE_CALL_VIEW,
    group: 'service_call',
    description: 'See staff calls from the tables',
  },
  {
    key: P.SERVICE_CALL_HANDLE,
    group: 'service_call',
    description: 'Mark staff calls as handled',
  },
  {
    key: P.SHIFT_VIEW,
    group: 'shift',
    description: 'See the open shift and past shift closes',
  },
  {
    key: P.SHIFT_CLOSE,
    group: 'shift',
    description: 'Close the day / shift and count the cash drawer',
  },
  {
    key: P.PRINT_VIEW,
    group: 'print',
    description: 'See the printer settings of a branch',
  },
  {
    key: P.PRINT_EDIT,
    group: 'print',
    description: 'Change the printer settings of a branch',
  },
  { key: P.MENU_DASHBOARD, group: 'menu', description: 'Dashboard menu' },
  {
    key: P.MENU_USER_MANAGEMENT,
    group: 'menu',
    description: 'User management menu',
  },
  {
    key: P.MENU_ROLE_PERMISSIONS,
    group: 'menu',
    description: 'Role permissions menu (admin roles only)',
  },
  { key: P.MENU_SETTINGS, group: 'menu', description: 'Settings menu' },
];

export const PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map(
  (p) => p.key,
);

/** Keys only the admin roles may hold; refused for any other role. */
export const ADMIN_ONLY_KEYS: PermissionKey[] = [P.MENU_ROLE_PERMISSIONS];

/** Roles whose grants cannot be edited: they always hold every key. */
export const LOCKED_ROLES: Role[] = [...FULL_ACCESS_ROLES];

/**
 * Grants the seed writes for each role. The seed only adds rows, so grants
 * edited later through PUT /roles/:role/permissions are kept.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<Role, PermissionKey[]> = {
  [Role.ADMIN]: PERMISSION_KEYS,
  [Role.DEVELOPER]: PERMISSION_KEYS,
  [Role.MANAGER]: [
    P.USER_VIEW,
    P.USER_CREATE,
    P.USER_EDIT,
    P.SETTINGS_EDIT,
    P.CATEGORY_VIEW,
    P.CATEGORY_CREATE,
    P.CATEGORY_EDIT,
    P.CATEGORY_DELETE,
    P.SHOP_VIEW,
    P.SHOP_EDIT,
    P.BRANCH_VIEW,
    P.BRANCH_EDIT,
    P.PRODUCT_VIEW,
    P.PRODUCT_CREATE,
    P.PRODUCT_EDIT,
    P.PRODUCT_DELETE,
    P.PRODUCT_SOLD_OUT,
    P.MODIFIER_VIEW,
    P.MODIFIER_CREATE,
    P.MODIFIER_EDIT,
    P.MODIFIER_DELETE,
    P.PUBLISH_VIEW,
    P.PUBLISH_CREATE,
    P.TABLE_VIEW,
    P.TABLE_CREATE,
    P.TABLE_EDIT,
    P.TABLE_DELETE,
    P.ORDER_VIEW,
    P.ORDER_TAKE,
    P.ORDER_COLLECT,
    P.ORDER_CLEAR,
    P.ORDER_REFUND,
    P.ORDER_KITCHEN,
    P.SERVICE_CALL_VIEW,
    P.SERVICE_CALL_HANDLE,
    P.SHIFT_VIEW,
    P.SHIFT_CLOSE,
    P.PRINT_VIEW,
    P.PRINT_EDIT,
    P.MENU_DASHBOARD,
    P.MENU_USER_MANAGEMENT,
    P.MENU_SETTINGS,
  ],
  [Role.STAFF]: [
    P.MENU_DASHBOARD,
    P.CATEGORY_VIEW,
    P.SHOP_VIEW,
    P.BRANCH_VIEW,
    P.PRODUCT_VIEW,
    P.PRODUCT_SOLD_OUT,
    P.MODIFIER_VIEW,
    P.PUBLISH_VIEW,
    P.TABLE_VIEW,
    P.ORDER_VIEW,
    P.ORDER_TAKE,
    P.ORDER_COLLECT,
    P.ORDER_CLEAR,
    P.ORDER_KITCHEN,
    P.SERVICE_CALL_VIEW,
    P.SERVICE_CALL_HANDLE,
    P.SHIFT_VIEW,
    P.SHIFT_CLOSE,
    P.PRINT_VIEW,
  ],
};
