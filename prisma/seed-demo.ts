import { randomBytes } from 'node:crypto';

import {
  Prisma,
  PrismaClient,
  QrKind,
  QrLinkType,
  Role,
  ShopRole,
} from '@prisma/client';

import { MenuVersionsService } from '../src/modules/menu/versions/menu-versions.service';
import { resetDemoHistory, seedDemoOrders } from './seed-demo-orders';
import { seedDemoPhotos } from './seed-demo-photos';

/**
 * Demo data so a fresh local install shows something after signing in:
 * a second branch, one staff account per role, a small published menu,
 * tables and QR link cards.
 * It mirrors the frontend demo seeds (core-system-next-ts-main, modules' core/mock.ts).
 *
 * Runs only with SEED_DEMO=true. It only adds what is missing and never
 * changes rows that exist (existing accounts keep their passwords).
 * New demo accounts get SEED_DEMO_PASSWORD (min 8 chars), set in .env.
 */

type Hash = (password: string) => Promise<string>;

const hours = (open: string, close: string) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open, close, closed: false }));

const BRANCHES = [
  {
    name: 'Main Branch',
    nameKm: 'សាខាកណ្តាល',
    address: 'St. 51, Daun Penh, Phnom Penh',
    phone: '012 345 678',
    openingHours: hours('07:00', '21:00'),
    pickup: true,
    orderPrefix: 'A',
  },
  {
    name: 'Riverside',
    nameKm: 'សាខាមាត់ទន្លេ',
    address: 'Sisowath Quay, Phnom Penh',
    phone: '015 888 222',
    openingHours: hours('08:00', '22:00'),
    pickup: false,
    servicePercent: new Prisma.Decimal(5),
    orderPrefix: 'B',
  },
] as const;

/** Same people as the frontend demo logins (auth/core/mock.ts). */
const STAFF: {
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  shopRole: ShopRole;
  /** Branch names (non-owners only). */
  branches: string[];
}[] = [
  {
    fullName: 'Sok Dara',
    email: 'owner@demo.com',
    phone: '012 000 111',
    role: Role.ADMIN,
    shopRole: ShopRole.OWNER,
    branches: [],
  },
  {
    fullName: 'Chan Sophea',
    email: 'manager@demo.com',
    phone: '012 000 222',
    role: Role.MANAGER,
    shopRole: ShopRole.BRANCH_MANAGER,
    branches: ['Main Branch'],
  },
  {
    fullName: 'Kim Lina',
    email: 'cashier@demo.com',
    phone: '012 000 333',
    role: Role.STAFF,
    shopRole: ShopRole.CASHIER,
    branches: ['Main Branch'],
  },
  // No KITCHEN account role yet: signs in as STAFF; the shop role says KITCHEN.
  {
    fullName: 'Vann Rith',
    email: 'kitchen@demo.com',
    phone: '012 000 444',
    role: Role.STAFF,
    shopRole: ShopRole.KITCHEN,
    branches: ['Main Branch'],
  },
  {
    fullName: 'Heng Malis',
    email: 'malis@demo.com',
    phone: '012 000 555',
    role: Role.MANAGER,
    shopRole: ShopRole.BRANCH_MANAGER,
    branches: ['Riverside'],
  },
];

const CATEGORIES = [
  ['Coffee', 'កាហ្វេ'],
  ['Tea', 'តែ'],
  ['Smoothies & soda', 'ទឹកក្រឡុក និងសូដា'],
  ['Khmer dishes', 'ម្ហូបខ្មែរ'],
  ['Rice & noodles', 'បាយ និងមី'],
  ['Bakery & desserts', 'នំ និងបង្អែម'],
] as const;

const opt = (name: string, nameKm: string, priceDelta = 0) => ({
  name,
  nameKm,
  priceDelta,
});

const GROUPS = [
  {
    key: 'sugar',
    name: 'Sugar level',
    nameKm: 'កម្រិតស្ករ',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      opt('No sugar', 'គ្មានស្ករ'),
      opt('Less sugar (50%)', 'ស្ករតិច (50%)'),
      opt('Normal sugar', 'ស្ករធម្មតា'),
      opt('Extra sweet', 'ផ្អែមច្រើន'),
    ],
  },
  {
    key: 'ice',
    name: 'Ice',
    nameKm: 'ទឹកកក',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      opt('No ice', 'គ្មានទឹកកក'),
      opt('Less ice', 'ទឹកកកតិច'),
      opt('Normal ice', 'ទឹកកកធម្មតា'),
    ],
  },
  {
    key: 'shot',
    name: 'Extra shot',
    nameKm: 'បន្ថែមកាហ្វេ',
    required: false,
    minSelect: 0,
    maxSelect: 2,
    options: [
      opt('Extra espresso shot', 'បន្ថែម espresso មួយ', 50),
      opt('Decaf', 'គ្មានកាហ្វេអ៊ីន', 25),
    ],
  },
  {
    key: 'milk',
    name: 'Milk',
    nameKm: 'ទឹកដោះគោ',
    required: false,
    minSelect: 0,
    maxSelect: 1,
    options: [
      opt('Oat milk', 'ទឹកដោះ oat', 50),
      opt('Soy milk', 'ទឹកសណ្តែក', 30),
    ],
  },
  {
    key: 'addons',
    name: 'Add-ons',
    nameKm: 'បន្ថែម',
    required: false,
    minSelect: 0,
    maxSelect: 2,
    options: [
      opt('Fried egg', 'ពងមាន់ចៀន', 50),
      opt('Extra rice', 'បាយបន្ថែម', 50),
    ],
  },
  {
    key: 'spice',
    name: 'Spice level',
    nameKm: 'កម្រិតហឹរ',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      opt('Not spicy', 'មិនហឹរ'),
      opt('A little spicy', 'ហឹរតិច'),
      opt('Spicy', 'ហឹរ'),
    ],
  },
  {
    key: 'meat',
    name: 'Meat',
    nameKm: 'សាច់',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      opt('Pork', 'សាច់ជ្រូក'),
      opt('Beef', 'សាច់គោ', 50),
      opt('Seafood', 'គ្រឿងសមុទ្រ', 100),
    ],
  },
] as const;

type GroupKey = (typeof GROUPS)[number]['key'];
const DRINK: GroupKey[] = ['sugar', 'ice'];

/** Prices in USD cents. `sizes` = Small/Large full prices (basePrice is then ignored). */
const PRODUCTS: {
  category: string;
  name: string;
  nameKm: string;
  description: string;
  descriptionKm: string;
  basePrice?: number;
  sizes?: [number, number];
  groups?: GroupKey[];
  allergens?: string;
}[] = [
  {
    category: 'Coffee',
    name: 'Iced latte',
    nameKm: 'ឡាតេទឹកកក',
    description: 'Espresso with fresh milk over ice',
    descriptionKm: 'Espresso ជាមួយទឹកដោះគោស្រស់ និងទឹកកក',
    sizes: [250, 300],
    groups: [...DRINK, 'shot', 'milk'],
    allergens: 'Milk',
  },
  {
    category: 'Coffee',
    name: 'Americano',
    nameKm: 'អាមេរិកាណូ',
    description: 'Espresso and water, hot or iced',
    descriptionKm: 'Espresso និងទឹក ក្តៅ ឬទឹកកក',
    sizes: [200, 250],
    groups: [...DRINK, 'shot'],
  },
  {
    category: 'Coffee',
    name: 'Khmer iced coffee',
    nameKm: 'កាហ្វេទឹកដោះគោទឹកកក',
    description: 'Strong coffee with sweet condensed milk',
    descriptionKm: 'កាហ្វេខាប់ជាមួយទឹកដោះគោខាប់ផ្អែម',
    basePrice: 175,
    groups: DRINK,
    allergens: 'Milk',
  },
  {
    category: 'Coffee',
    name: 'Cappuccino',
    nameKm: 'កាពូឈីណូ',
    description: 'Hot espresso with milk foam',
    descriptionKm: 'Espresso ក្តៅជាមួយពពុះទឹកដោះគោ',
    basePrice: 275,
    groups: ['sugar', 'shot', 'milk'],
    allergens: 'Milk',
  },
  {
    category: 'Tea',
    name: 'Green tea latte',
    nameKm: 'តែបៃតងទឹកដោះគោ',
    description: 'Matcha with milk',
    descriptionKm: 'Matcha ជាមួយទឹកដោះគោ',
    sizes: [250, 300],
    groups: [...DRINK, 'milk'],
    allergens: 'Milk',
  },
  {
    category: 'Tea',
    name: 'Lemon iced tea',
    nameKm: 'តែក្រូចឆ្មាទឹកកក',
    description: 'Black tea with fresh lemon',
    descriptionKm: 'តែខ្មៅជាមួយក្រូចឆ្មាស្រស់',
    basePrice: 175,
    groups: DRINK,
  },
  {
    category: 'Smoothies & soda',
    name: 'Mango smoothie',
    nameKm: 'ទឹកក្រឡុកស្វាយ',
    description: 'Ripe mango blended with ice',
    descriptionKm: 'ស្វាយទុំក្រឡុកជាមួយទឹកកក',
    basePrice: 300,
    groups: ['sugar'],
  },
  {
    category: 'Smoothies & soda',
    name: 'Lime soda',
    nameKm: 'សូដាក្រូចឆ្មា',
    description: 'Fresh lime, soda and a pinch of salt',
    descriptionKm: 'ក្រូចឆ្មាស្រស់ សូដា និងអំបិលបន្តិច',
    basePrice: 175,
    groups: DRINK,
  },
  {
    category: 'Khmer dishes',
    name: 'Beef lok lak',
    nameKm: 'ឡុកឡាក់សាច់គោ',
    description: 'Stir-fried beef, lime pepper sauce, rice',
    descriptionKm: 'សាច់គោឆា ទឹកម្រេចក្រូចឆ្មា និងបាយ',
    basePrice: 550,
    groups: ['addons'],
    allergens: 'Soy',
  },
  {
    category: 'Khmer dishes',
    name: 'Fish amok',
    nameKm: 'អាម៉ុកត្រី',
    description: 'Fish in coconut curry, steamed in banana leaf',
    descriptionKm: 'ត្រីជាមួយគ្រឿងការីខ្ទិះដូង ចំហុយក្នុងស្លឹកចេក',
    basePrice: 650,
    groups: ['spice', 'addons'],
    allergens: 'Fish',
  },
  {
    category: 'Khmer dishes',
    name: 'Kuy teav',
    nameKm: 'គុយទាវ',
    description: 'Rice noodle soup with clear pork broth',
    descriptionKm: 'គុយទាវទឹកស៊ុបឆ្អឹងជ្រូក',
    basePrice: 400,
    groups: ['meat', 'spice'],
  },
  {
    category: 'Rice & noodles',
    name: 'Chicken fried rice',
    nameKm: 'បាយឆាសាច់មាន់',
    description: 'Wok fried rice with chicken and vegetables',
    descriptionKm: 'បាយឆាជាមួយសាច់មាន់ និងបន្លែ',
    basePrice: 350,
    groups: ['addons'],
    allergens: 'Egg, soy',
  },
  {
    category: 'Rice & noodles',
    name: 'Fresh spring rolls',
    nameKm: 'ណែមស្រស់',
    description: 'Shrimp, herbs and noodles in rice paper, peanut sauce',
    descriptionKm: 'បង្គា បន្លែ និងនំបញ្ចុករុំក្នុងសន្លឹកនំ ជាមួយទឹកសណ្តែកដី',
    basePrice: 300,
    allergens: 'Shellfish, peanut',
  },
  {
    category: 'Bakery & desserts',
    name: 'Num pang',
    nameKm: 'នំបុ័ងសាច់',
    description: 'Khmer baguette with pâté, pork and pickles',
    descriptionKm: 'នំបុ័ងបារាំងជាមួយប៉ាតេ សាច់ និងជ្រក់',
    basePrice: 250,
    groups: ['spice'],
    allergens: 'Wheat',
  },
  {
    category: 'Bakery & desserts',
    name: 'Mango sticky rice',
    nameKm: 'បាយដំណើបស្វាយ',
    description: 'Sweet sticky rice, ripe mango and coconut milk',
    descriptionKm: 'បាយដំណើបផ្អែម ស្វាយទុំ និងខ្ទិះដូង',
    basePrice: 350,
  },
];

/** Same format as the API's table tokens (tables.service newTableToken). */
const tableToken = () => randomBytes(16).toString('base64url');

async function seedBranches(prisma: PrismaClient, shopId: string) {
  const ids = new Map<string, string>();
  for (const b of BRANCHES) {
    const existing = await prisma.branch.findFirst({
      where: { shopId, name: b.name, deletedAt: null },
      select: { id: true },
    });
    if (existing) {
      ids.set(b.name, existing.id);
      continue;
    }
    // Keep the demo prefix unless another branch already uses it.
    const prefixTaken = await prisma.branch.findFirst({
      where: { shopId, orderPrefix: b.orderPrefix },
      select: { id: true },
    });
    const created = await prisma.branch.create({
      data: {
        shopId,
        name: b.name,
        nameKm: b.nameKm,
        address: b.address,
        phone: b.phone,
        openingHours: b.openingHours,
        pickup: b.pickup,
        servicePercent: 'servicePercent' in b ? b.servicePercent : null,
        orderPrefix: prefixTaken
          ? `${b.orderPrefix}${BRANCHES.indexOf(b) + 1}`
          : b.orderPrefix,
      },
      select: { id: true },
    });
    ids.set(b.name, created.id);
    console.log(`Branch "${b.name}" created.`);
  }
  return ids;
}

async function seedStaff(
  prisma: PrismaClient,
  shopId: string,
  branchIds: Map<string, string>,
  hash: Hash,
) {
  const password = process.env.SEED_DEMO_PASSWORD?.trim();
  for (const s of STAFF) {
    let user = await prisma.user.findUnique({
      where: { email: s.email },
      select: { id: true },
    });
    if (!user) {
      if (!password || password.length < 8) {
        console.log(
          `Skipped ${s.email}: set SEED_DEMO_PASSWORD (min 8 chars) to create demo accounts.`,
        );
        continue;
      }
      user = await prisma.user.create({
        data: {
          fullName: s.fullName,
          email: s.email,
          phone: s.phone,
          role: s.role,
          passwordHash: await hash(password),
        },
        select: { id: true },
      });
      console.log(`Account ${s.email} created.`);
    }

    const member = await prisma.shopMember.findUnique({
      where: { shopId_userId: { shopId, userId: user.id } },
      select: { id: true },
    });
    if (member) continue;
    const created = await prisma.shopMember.create({
      data: { shopId, userId: user.id, role: s.shopRole, joinedAt: new Date() },
      select: { id: true },
    });
    const links = s.branches
      .map((name) => branchIds.get(name))
      .filter((id): id is string => !!id);
    if (links.length) {
      await prisma.shopMemberBranch.createMany({
        data: links.map((branchId) => ({ memberId: created.id, branchId })),
        skipDuplicates: true,
      });
    }
    console.log(
      `${s.email} added to the shop as ${s.shopRole}${links.length ? ` (${s.branches.join(', ')})` : ''}.`,
    );
  }
}

async function seedMenu(
  prisma: PrismaClient,
  shopId: string,
  branchIds: Map<string, string>,
) {
  if (await prisma.category.count({ where: { shopId } })) {
    console.log('Menu already has categories; left unchanged.');
    return;
  }

  const categoryIds = new Map<string, string>();
  for (const [index, [name, nameKm]] of CATEGORIES.entries()) {
    const c = await prisma.category.create({
      data: { shopId, name, nameKm, sortOrder: index + 1 },
      select: { id: true },
    });
    categoryIds.set(name, c.id);
  }

  const groupIds = new Map<GroupKey, string>();
  for (const g of GROUPS) {
    const created = await prisma.modifierGroup.create({
      data: {
        shopId,
        name: g.name,
        nameKm: g.nameKm,
        required: g.required,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        options: {
          create: g.options.map((o, i) => ({ ...o, sortOrder: i + 1 })),
        },
      },
      select: { id: true },
    });
    groupIds.set(g.key, created.id);
  }

  for (const [index, p] of PRODUCTS.entries()) {
    const product = await prisma.product.create({
      data: {
        shopId,
        categoryId: categoryIds.get(p.category)!,
        name: p.name,
        nameKm: p.nameKm,
        description: p.description,
        descriptionKm: p.descriptionKm,
        basePrice: p.basePrice ?? 0,
        allergens: p.allergens ?? '',
        sortOrder: index + 1,
        variants: p.sizes
          ? {
              create: [
                {
                  name: 'Small',
                  nameKm: 'តូច',
                  price: p.sizes[0],
                  sortOrder: 1,
                },
                {
                  name: 'Large',
                  nameKm: 'ធំ',
                  price: p.sizes[1],
                  sortOrder: 2,
                },
              ],
            }
          : undefined,
        modifierGroups: p.groups?.length
          ? {
              create: p.groups.map((key, i) => ({
                groupId: groupIds.get(key)!,
                sortOrder: i + 1,
              })),
            }
          : undefined,
      },
      select: { id: true, name: true },
    });

    // Same branch differences as the frontend demo: lok lak costs more by the river.
    const riverside = branchIds.get('Riverside');
    if (riverside && product.name === 'Beef lok lak') {
      await prisma.branchProductOverride.create({
        data: { branchId: riverside, productId: product.id, price: 600 },
      });
    }
  }
  console.log(
    `Menu created: ${CATEGORIES.length} categories, ${GROUPS.length} option groups, ${PRODUCTS.length} products (not published yet).`,
  );
}

async function seedTables(
  prisma: PrismaClient,
  branchIds: Map<string, string>,
) {
  const plan: Record<
    string,
    { name: string; area: string; seats: number; kind?: QrKind }[]
  > = {
    'Main Branch': [
      ...Array.from({ length: 8 }, (_, i) => ({
        name: `T${i + 1}`,
        area: i < 6 ? 'Indoor' : 'Terrace',
        seats: i < 6 ? 4 : 2,
      })),
      { name: 'Counter / Takeaway', area: '', seats: 0, kind: QrKind.BRANCH },
    ],
    Riverside: Array.from({ length: 4 }, (_, i) => ({
      name: `R${i + 1}`,
      area: 'River view',
      seats: 4,
    })),
  };

  for (const [branchName, tables] of Object.entries(plan)) {
    const branchId = branchIds.get(branchName);
    if (!branchId) continue;
    if (
      await prisma.diningTable.count({ where: { branchId, deletedAt: null } })
    ) {
      console.log(`${branchName} already has tables; left unchanged.`);
      continue;
    }
    await prisma.diningTable.createMany({
      data: tables.map((t) => ({
        branchId,
        name: t.name,
        area: t.area,
        seats: t.seats,
        kind: t.kind ?? QrKind.TABLE,
        token: tableToken(),
      })),
    });
    console.log(`${branchName}: ${tables.length} tables created.`);
  }
}

/** Printed cards per branch: guest WiFi, map, Facebook, Telegram (demo values only). */
async function seedQrLinks(
  prisma: PrismaClient,
  branchIds: Map<string, string>,
) {
  const plan: Record<
    string,
    {
      type: QrLinkType;
      label: string;
      wifiName?: string;
      wifiPassword?: string;
      url?: string;
    }[]
  > = {
    'Main Branch': [
      {
        type: QrLinkType.WIFI,
        label: 'Guest WiFi',
        wifiName: 'BEMenu-Guest',
        wifiPassword: 'welcome2026',
      },
      {
        type: QrLinkType.MAP,
        label: 'Find us',
        url: 'https://maps.google.com/?q=11.5700,104.9230',
      },
      {
        type: QrLinkType.FACEBOOK,
        label: 'Facebook',
        url: 'https://www.facebook.com/bemenu.demo',
      },
      { type: QrLinkType.TELEGRAM, label: 'Telegram', url: '@bemenu_demo' },
    ],
    Riverside: [
      {
        type: QrLinkType.WIFI,
        label: 'Guest WiFi',
        wifiName: 'BEMenu-Riverside',
        wifiPassword: 'riverside2026',
      },
      {
        type: QrLinkType.MAP,
        label: 'Find us',
        url: 'https://maps.google.com/?q=11.5640,104.9310',
      },
    ],
  };
  for (const [branchName, links] of Object.entries(plan)) {
    const branchId = branchIds.get(branchName);
    if (!branchId) continue;
    if (await prisma.qrLink.count({ where: { branchId } })) {
      console.log(`${branchName} already has QR links; left unchanged.`);
      continue;
    }
    await prisma.qrLink.createMany({
      data: links.map((l) => ({ branchId, ...l })),
    });
    console.log(`${branchName}: ${links.length} QR links created.`);
  }
}

/**
 * Publishes the menu once (version 1) so the guest app has something to show.
 * The snapshot comes from the API's own builder, exactly as "Publish" makes it.
 */
async function seedMenuVersion(prisma: PrismaClient, shopId: string) {
  if (await prisma.menuVersion.count({ where: { shopId } })) {
    console.log('Menu already published; left unchanged.');
    return;
  }
  // Only buildSnapshot is used here; the seed writes its own audit-free row.
  const versions = new MenuVersionsService(
    prisma as never,
    { currentShopId: async () => shopId } as never,
    { record: async () => undefined } as never,
  );
  const { snapshot, issues } = await versions.buildSnapshot(shopId);
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length) {
    console.log(
      `Menu not published: ${errors.length} problem(s), e.g. ${errors[0].code}.`,
    );
    return;
  }
  const owner = await prisma.user.findUnique({
    where: { email: 'owner@demo.com' },
    select: { id: true, fullName: true },
  });
  await prisma.menuVersion.create({
    data: {
      shopId,
      version: 1,
      snapshot: snapshot as unknown as Prisma.InputJsonValue,
      categoryCount: snapshot.categories.length,
      productCount: snapshot.products.length,
      publishedById: owner?.id ?? null,
      publishedByName: owner?.fullName ?? 'Seed',
    },
  });
  await prisma.auditLog.create({
    data: {
      shopId,
      actorId: owner?.id ?? null,
      actorName: owner?.fullName ?? 'Seed',
      action: 'MENU_PUBLISH',
      target: 'v1',
      summary: `${snapshot.categories.length} categories, ${snapshot.products.length} products`,
    },
  });
  console.log(
    `Menu published as version 1 (${snapshot.categories.length} categories, ${snapshot.products.length} products).`,
  );
}

export async function seedDemo(prisma: PrismaClient, hash: Hash) {
  const shop = await prisma.shop.findFirst({
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!shop) throw new Error('No shop to add demo data to');

  const branchIds = await seedBranches(prisma, shop.id);
  await seedStaff(prisma, shop.id, branchIds, hash);
  await seedMenu(prisma, shop.id, branchIds);
  await seedTables(prisma, branchIds);
  await seedQrLinks(prisma, branchIds);
  // Before publishing, so version 1 already shows the photos.
  await seedDemoPhotos(prisma, shop.id);
  await seedMenuVersion(prisma, shop.id);
  if (process.env.SEED_DEMO_RESET?.trim().toLowerCase() === 'true') {
    await resetDemoHistory(prisma, shop.id);
  }
  await seedDemoOrders(prisma, shop.id, branchIds);
}
