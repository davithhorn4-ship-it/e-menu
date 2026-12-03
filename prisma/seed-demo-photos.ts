import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

import {
  UPLOADS_URL_PREFIX,
  uploadRoot,
} from '../src/common/storage/local-file-storage';

/** Demo product name → photo in prisma/demo-photos (credits in CREDITS.md there). */
const PRODUCT_PHOTOS: Record<string, string> = {
  'Iced latte': 'iced-latte',
  Americano: 'americano',
  'Khmer iced coffee': 'khmer-iced-coffee',
  Cappuccino: 'cappuccino',
  'Green tea latte': 'green-tea-latte',
  'Lemon iced tea': 'lemon-iced-tea',
  'Mango smoothie': 'mango-smoothie',
  'Lime soda': 'lime-soda',
  'Beef lok lak': 'beef-lok-lak',
  'Fish amok': 'fish-amok',
  'Kuy teav': 'kuy-teav',
  'Chicken fried rice': 'chicken-fried-rice',
  'Fresh spring rolls': 'spring-rolls',
  'Num pang': 'num-pang',
  'Mango sticky rice': 'mango-sticky-rice',
};

/** Guest menu cover photo for the demo shop. */
const COVER_PHOTO = 'beef-lok-lak';

const PHOTO_DIR = join(__dirname, 'demo-photos');

/** Copies a demo photo into UPLOAD_DIR like a real upload; returns its /uploads/... URL. */
async function upload(slug: string, folder: 'products' | 'shops') {
  const source = join(PHOTO_DIR, `${slug}.jpg`);
  if (!existsSync(source)) return null;
  const dir = join(uploadRoot(process.env.UPLOAD_DIR), folder);
  await mkdir(dir, { recursive: true });
  const name = `${randomUUID()}.jpg`;
  await copyFile(source, join(dir, name));
  return `${UPLOADS_URL_PREFIX}${folder}/${name}`;
}

/**
 * Gives the demo products their photos and the shop a cover photo. Only fills
 * what is empty: a picture someone uploaded is never replaced. Run it before
 * the menu is published, or publish again afterwards so guests see the photos.
 */
export async function seedDemoPhotos(prisma: PrismaClient, shopId: string) {
  const products = await prisma.product.findMany({
    where: {
      shopId,
      deletedAt: null,
      imageUrl: null,
      name: { in: Object.keys(PRODUCT_PHOTOS) },
    },
    select: { id: true, name: true },
  });
  let added = 0;
  for (const p of products) {
    const url = await upload(PRODUCT_PHOTOS[p.name], 'products');
    if (!url) continue;
    await prisma.product.update({
      where: { id: p.id },
      data: { imageUrl: url },
      select: { id: true },
    });
    added += 1;
  }

  const shop = await prisma.shop.findUniqueOrThrow({
    where: { id: shopId },
    select: { coverUrl: true },
  });
  let cover = false;
  if (!shop.coverUrl) {
    const url = await upload(COVER_PHOTO, 'shops');
    if (url) {
      await prisma.shop.update({
        where: { id: shopId },
        data: { coverUrl: url },
        select: { id: true },
      });
      cover = true;
    }
  }
  console.log(
    `Demo photos: ${added} product picture(s) added${cover ? ', cover photo set' : ''}.`,
  );
}
