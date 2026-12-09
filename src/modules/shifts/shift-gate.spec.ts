import { ConflictException } from '@nestjs/common';

import { assertShiftStarted } from './shift-gate';

const db = (lastClose: Date | null, start: boolean) =>
  ({
    shiftClose: {
      findFirst: jest
        .fn()
        .mockResolvedValue(lastClose ? { closedAt: lastClose } : null),
    },
    shiftStart: {
      findFirst: jest.fn().mockResolvedValue(start ? { id: 's-1' } : null),
    },
  }) as any;

describe('assertShiftStarted', () => {
  it('lets staff take money once the opening cash is in', async () => {
    await expect(
      assertShiftStarted(db(null, true), 'b-1'),
    ).resolves.toBeUndefined();
  });

  it('refuses before the opening cash is entered', async () => {
    await expect(assertShiftStarted(db(null, false), 'b-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('only counts an opening made after the last close', async () => {
    const d = db(new Date('2026-12-08T22:00:00Z'), false);
    await expect(assertShiftStarted(d, 'b-1')).rejects.toThrow(
      ConflictException,
    );
    expect(d.shiftStart.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          branchId: 'b-1',
          openedAt: { gt: new Date('2026-12-08T22:00:00Z') },
        },
      }),
    );
  });
});
