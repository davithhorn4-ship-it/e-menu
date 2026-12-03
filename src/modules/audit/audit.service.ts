import { Injectable, Logger } from '@nestjs/common';

import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { PrismaService } from 'src/prisma/prisma.service';
import type { AuditAction } from './audit-actions';

export type AuditEntry = {
  /** The signed-in person who did it. */
  actorId: string;
  /** null = shop-wide (staff accounts, menu publish). */
  branchId?: string | null;
  action: AuditAction;
  /** What it was done to: "A-0042", "T5", an email … */
  target?: string;
  /** One short line for people. Never put passwords, tokens or keys here. */
  summary?: string;
};

/**
 * Writes the audit trail of sensitive actions (who, where, what, when).
 * Rows are insert-only. There is no endpoint to write or change them: only
 * services call record() after the action has succeeded.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
  ) {}

  /**
   * Records one entry. Never throws: the action itself already happened, so
   * a failed audit write is logged instead of turning a success into an error.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      const [shopId, actor] = await Promise.all([
        this.shops.currentShopId(),
        this.prisma.user.findUnique({
          where: { id: entry.actorId },
          select: { fullName: true, email: true },
        }),
      ]);
      await this.prisma.auditLog.create({
        data: {
          shopId,
          branchId: entry.branchId ?? null,
          actorId: actor ? entry.actorId : null,
          actorName: actor?.fullName || actor?.email || '',
          action: entry.action,
          target: (entry.target ?? '').slice(0, 120),
          summary: (entry.summary ?? '').slice(0, 300),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Audit entry ${entry.action} not written: ${(error as Error).message}`,
      );
    }
  }
}
