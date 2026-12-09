import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from 'src/prisma/prisma.service';
import {
  CreateStaffShiftDto,
  UpdateStaffShiftDto,
} from './dto/staff-shift.dto';

export const STAFF_SHIFT_SELECT = {
  id: true,
  name: true,
  startTime: true,
  endTime: true,
} satisfies Prisma.StaffShiftSelect;

export type StaffShiftView = Prisma.StaffShiftGetPayload<{
  select: typeof STAFF_SHIFT_SELECT;
}> & { staffCount: number };

const nameTaken = () =>
  new ConflictException({
    code: 'STAFF_SHIFT_NAME_TAKEN',
    message: 'A work shift with this name already exists',
  });

const notFound = () =>
  new NotFoundException({
    code: 'STAFF_SHIFT_NOT_FOUND',
    message: 'Work shift not found',
  });

const isUnique = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Work shifts the owner defines; staff are put on one of them. */
@Injectable()
export class StaffShiftsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<StaffShiftView[]> {
    const rows = await this.prisma.staffShift.findMany({
      select: { ...STAFF_SHIFT_SELECT, _count: { select: { users: true } } },
      orderBy: [{ startTime: 'asc' }, { endTime: 'asc' }, { name: 'asc' }],
    });
    return rows.map(({ _count, ...s }) => ({ ...s, staffCount: _count.users }));
  }

  async create(dto: CreateStaffShiftDto): Promise<StaffShiftView> {
    try {
      const row = await this.prisma.staffShift.create({
        data: {
          name: dto.name,
          startTime: dto.startTime,
          endTime: dto.endTime,
        },
        select: STAFF_SHIFT_SELECT,
      });
      return { ...row, staffCount: 0 };
    } catch (e) {
      throw isUnique(e) ? nameTaken() : e;
    }
  }

  async update(id: string, dto: UpdateStaffShiftDto): Promise<StaffShiftView> {
    await this.findOrThrow(id);
    try {
      const row = await this.prisma.staffShift.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.startTime !== undefined ? { startTime: dto.startTime } : {}),
          ...(dto.endTime !== undefined ? { endTime: dto.endTime } : {}),
        },
        select: { ...STAFF_SHIFT_SELECT, _count: { select: { users: true } } },
      });
      const { _count, ...s } = row;
      return { ...s, staffCount: _count.users };
    } catch (e) {
      throw isUnique(e) ? nameTaken() : e;
    }
  }

  /** Only a shift nobody is on can be deleted: move its staff first. */
  async remove(id: string): Promise<void> {
    await this.findOrThrow(id);
    const staffCount = await this.prisma.user.count({
      where: { staffShiftId: id },
    });
    if (staffCount > 0) {
      throw new ConflictException({
        code: 'STAFF_SHIFT_IN_USE',
        message: `${staffCount} staff are on this shift. Move them to another shift first.`,
        staffCount,
      });
    }
    await this.prisma.staffShift.delete({ where: { id } });
  }

  /** For staff create/update: the shift must exist. */
  async assertExists(id: string): Promise<void> {
    const found = await this.prisma.staffShift.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!found) {
      throw new BadRequestException({
        code: 'STAFF_SHIFT_NOT_FOUND',
        message: 'Work shift not found',
      });
    }
  }

  private async findOrThrow(id: string) {
    const found = await this.prisma.staffShift.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!found) throw notFound();
  }
}
