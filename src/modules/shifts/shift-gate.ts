import { ConflictException } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Staff take money only into an opened drawer: the branch's shift needs its opening cash
 * (a shift start since the last close) before cash or a counter KHQR is taken. After a close the
 * next cashier opens a new shift (enters the opening cash) and payments carry on.
 * Guests paying by themselves are never blocked.
 */
export async function assertShiftStarted(db: Db, branchId: string) {
  const lastClose = await db.shiftClose.findFirst({
    where: { branchId },
    orderBy: { closedAt: 'desc' },
    select: { closedAt: true },
  });
  const start = await db.shiftStart.findFirst({
    where: {
      branchId,
      ...(lastClose ? { openedAt: { gt: lastClose.closedAt } } : {}),
    },
    select: { id: true },
  });
  if (!start) {
    throw new ConflictException({
      code: 'SHIFT_NOT_STARTED',
      message: 'Enter the opening cash before taking payments.',
    });
  }
}
