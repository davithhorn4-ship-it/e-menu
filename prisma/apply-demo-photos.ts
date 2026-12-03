// One-off: adds the demo photos to a menu that was seeded before photos existed.
// npx ts-node -r tsconfig-paths/register --transpile-only --project tsconfig.seed.json prisma/apply-demo-photos.ts
import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { seedDemoPhotos } from './seed-demo-photos';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

async function main() {
  const shop = await prisma.shop.findFirst({
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!shop) throw new Error('No shop yet: run npm run db:seed first');
  await seedDemoPhotos(prisma, shop.id);
  console.log('Publish the menu again (Menu → Publish) so guests see the photos.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
