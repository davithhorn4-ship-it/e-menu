import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CallReason, CallStatus, Prisma } from '@prisma/client';

import {
  accessUser,
  BranchAccessService,
  type BranchActor,
} from 'src/modules/branches/branch-access.service';
import { TablesService } from 'src/modules/tables/tables.service';
import { PrismaService } from 'src/prisma/prisma.service';
import type { Observable } from 'rxjs';
import { type LiveChange, LiveEvents } from 'src/common/live/live-events';
import { ListServiceCallsQueryDto } from './dto/service-call.dto';

/** A guest cannot call again from the same table more often than this. */
export const CALL_COOLDOWN_SECONDS = 30;
const MAX_CALLS = 200;

const CALL_SELECT = {
  id: true,
  branchId: true,
  tableId: true,
  tableName: true,
  reason: true,
  status: true,
  handledAt: true,
  createdAt: true,
  updatedAt: true,
  handledBy: { select: { fullName: true } },
} satisfies Prisma.ServiceCallSelect;

type CallRow = Prisma.ServiceCallGetPayload<{ select: typeof CALL_SELECT }>;

export type ServiceCallView = Omit<CallRow, 'handledBy'> & {
  /** Name of the staff member who handled it; null = open or cancelled by the guest. */
  handledBy: string | null;
};

const toView = ({ handledBy, ...call }: CallRow): ServiceCallView => ({
  ...call,
  handledBy: handledBy?.fullName ?? null,
});

/**
 * "Call staff" from a table. The table always comes from the QR token, never
 * from the browser. One open call per table (calling again only changes the
 * reason), a short cooldown after a call, and only signed-in staff of the
 * branch can mark a call done.
 */
@Injectable()
export class ServiceCallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    private readonly branchAccess: BranchAccessService,
    private readonly live: LiveEvents,
  ) {}

  // ---- Guest (no sign-in, by QR token)

  async callFromTable(
    token: string,
    reason: CallReason,
  ): Promise<ServiceCallView> {
    const { table } = await this.tables.resolveToken(token);
    const open = await this.openCallOf(table.id);
    if (open) {
      if (open.reason === reason) return toView(open);
      const row = await this.prisma.serviceCall.update({
        where: { id: open.id },
        data: { reason },
        select: CALL_SELECT,
      });
      this.live.emit('service-calls', row.branchId);
      return toView(row);
    }

    const last = await this.prisma.serviceCall.findFirst({
      where: { tableId: table.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const secondsAgo = last
      ? (Date.now() - last.createdAt.getTime()) / 1000
      : Infinity;
    if (secondsAgo < CALL_COOLDOWN_SECONDS) {
      throw new HttpException(
        {
          code: 'CALL_COOLDOWN',
          message: 'Staff were just called. Please wait a moment.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const row = await this.prisma.serviceCall.create({
      data: {
        branchId: table.branchId,
        tableId: table.id,
        tableName: table.name,
        reason,
      },
      select: CALL_SELECT,
    });
    this.live.emit('service-calls', row.branchId);
    return toView(row);
  }

  /** The table's open call, or null (the guest app shows "Staff is on the way"). */
  async openCallForToken(token: string): Promise<ServiceCallView | null> {
    const { table } = await this.tables.resolveToken(token);
    const open = await this.openCallOf(table.id);
    return open ? toView(open) : null;
  }

  /** The guest changed their mind. Closed without a staff name. */
  async cancelFromTable(token: string): Promise<{ id: string } | null> {
    const { table } = await this.tables.resolveToken(token);
    const open = await this.openCallOf(table.id);
    if (!open) return null;
    await this.prisma.serviceCall.update({
      where: { id: open.id },
      data: { status: CallStatus.DONE, handledAt: new Date() },
    });
    this.live.emit('service-calls', open.branchId);
    return { id: open.id };
  }

  // ---- Staff (signed in)

  /** Calls of your branches; open calls oldest first, done calls newest first. */
  async list(
    query: ListServiceCallsQueryDto,
    actor: BranchActor,
  ): Promise<ServiceCallView[]> {
    const status = query.status ?? CallStatus.OPEN;
    const rows = await this.prisma.serviceCall.findMany({
      where: {
        ...(await this.branchAccess.branchWhere(
          query.branchId,
          accessUser(actor),
        )),
        status,
      },
      orderBy: { createdAt: status === CallStatus.OPEN ? 'asc' : 'desc' },
      take: MAX_CALLS,
      select: CALL_SELECT,
    });
    return rows.map(toView);
  }

  /** Staff went to the table. Marking a done call again changes nothing. */
  async markDone(id: string, actor: BranchActor): Promise<ServiceCallView> {
    const call = await this.prisma.serviceCall.findUnique({
      where: { id },
      select: CALL_SELECT,
    });
    if (!call) {
      throw new NotFoundException({
        code: 'SERVICE_CALL_NOT_FOUND',
        message: 'Call not found',
      });
    }
    await this.branchAccess.assertBranch(call.branchId, accessUser(actor));
    if (call.status === CallStatus.DONE) return toView(call);

    // Only an open call is closed, so two staff tapping at once both succeed
    // and the first one keeps the credit.
    await this.prisma.serviceCall.updateMany({
      where: { id, status: CallStatus.OPEN },
      data: {
        status: CallStatus.DONE,
        handledById: actor.userId,
        handledAt: new Date(),
      },
    });
    const row = await this.prisma.serviceCall.findUniqueOrThrow({
      where: { id },
      select: CALL_SELECT,
    });
    this.live.emit('service-calls', row.branchId);
    return toView(row);
  }

  /**
   * Changes in the branches you work in (or the one asked for), for the live
   * stream. Access is checked once, when the stream opens.
   */
  async changes(
    branchId: string | undefined,
    actor: BranchActor,
  ): Promise<Observable<LiveChange>> {
    const scope = await this.branchAccess.branchWhere(
      branchId,
      accessUser(actor),
    );
    const branchIds =
      typeof scope.branchId === 'string' ? [scope.branchId] : scope.branchId.in;
    return this.live.watch('service-calls', branchIds);
  }

  private openCallOf(tableId: string) {
    return this.prisma.serviceCall.findFirst({
      where: { tableId, status: CallStatus.OPEN },
      orderBy: { createdAt: 'asc' },
      select: CALL_SELECT,
    });
  }
}
