import { Prisma } from '@prisma/client';

import { StaffShiftsService } from './staff-shifts.service';

const uniqueError = () =>
  new Prisma.PrismaClientKnownRequestError('dup', {
    code: 'P2002',
    clientVersion: 'test',
  });

describe('StaffShiftsService', () => {
  let prisma: any;
  let service: StaffShiftsService;

  beforeEach(() => {
    prisma = {
      staffShift: {
        findMany: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({ id: 's-1' }),
        create: jest.fn(({ data }) => Promise.resolve({ id: 's-2', ...data })),
        update: jest.fn(({ data }) =>
          Promise.resolve({
            id: 's-1',
            name: 'A',
            startTime: '07:00',
            endTime: '15:00',
            ...data,
            _count: { users: 2 },
          }),
        ),
        delete: jest.fn().mockResolvedValue({ id: 's-1' }),
      },
      user: { count: jest.fn().mockResolvedValue(0) },
    };
    service = new StaffShiftsService(prisma);
  });

  it('lists shifts with how many staff are on each', async () => {
    prisma.staffShift.findMany.mockResolvedValue([
      {
        id: 's-1',
        name: 'Morning',
        startTime: '07:00',
        endTime: '15:00',
        _count: { users: 3 },
      },
    ]);
    expect(await service.list()).toEqual([
      {
        id: 's-1',
        name: 'Morning',
        startTime: '07:00',
        endTime: '15:00',
        staffCount: 3,
      },
    ]);
  });

  it('creates a shift and refuses a duplicate name', async () => {
    expect(
      await service.create({
        name: 'Night',
        startTime: '18:00',
        endTime: '23:00',
      }),
    ).toMatchObject({
      name: 'Night',
      staffCount: 0,
    });
    prisma.staffShift.create.mockRejectedValue(uniqueError());
    await expect(
      service.create({ name: 'Night', startTime: '18:00', endTime: '23:00' }),
    ).rejects.toMatchObject({
      response: { code: 'STAFF_SHIFT_NAME_TAKEN' },
    });
  });

  it('updates hours and keeps the staff count', async () => {
    expect(await service.update('s-1', { endTime: '16:00' })).toMatchObject({
      endTime: '16:00',
      staffCount: 2,
    });
  });

  it('deletes only a shift nobody is on', async () => {
    prisma.user.count.mockResolvedValue(2);
    await expect(service.remove('s-1')).rejects.toMatchObject({
      response: { code: 'STAFF_SHIFT_IN_USE' },
    });
    prisma.user.count.mockResolvedValue(0);
    await service.remove('s-1');
    expect(prisma.staffShift.delete).toHaveBeenCalledWith({
      where: { id: 's-1' },
    });
  });

  it('reports a missing shift', async () => {
    prisma.staffShift.findUnique.mockResolvedValue(null);
    await expect(service.update('nope', { name: 'X' })).rejects.toMatchObject({
      response: { code: 'STAFF_SHIFT_NOT_FOUND' },
    });
    await expect(service.assertExists('nope')).rejects.toMatchObject({
      response: { code: 'STAFF_SHIFT_NOT_FOUND' },
    });
  });
});
