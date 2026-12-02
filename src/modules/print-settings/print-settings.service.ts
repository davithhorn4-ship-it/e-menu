import { Injectable } from '@nestjs/common';
import { Prisma, TicketLanguage } from '@prisma/client';

import { AuditService } from 'src/modules/audit/audit.service';
import {
  accessUser,
  BranchAccessService,
  type BranchActor,
} from 'src/modules/branches/branch-access.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { UpdatePrintSettingsDto } from './dto/print-settings.dto';

const SETTINGS_SELECT = {
  branchId: true,
  paperWidth: true,
  autoPrint: true,
  copies: true,
  startPreparingOnPrint: true,
  ticketLanguage: true,
} satisfies Prisma.PrintSettingSelect;

export type PrintSettingsView = Prisma.PrintSettingGetPayload<{
  select: typeof SETTINGS_SELECT;
}>;

/** What a branch uses until someone saves its settings (same as the frontend). */
export const defaultPrintSettings = (branchId: string): PrintSettingsView => ({
  branchId,
  paperWidth: 80,
  autoPrint: true,
  copies: 1,
  startPreparingOnPrint: true,
  ticketLanguage: TicketLanguage.both,
});

/** Kitchen ticket and receipt printer settings, one row per branch. */
@Injectable()
export class PrintSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branchAccess: BranchAccessService,
    private readonly audit: AuditService,
  ) {}

  async get(branchId: string, actor: BranchActor): Promise<PrintSettingsView> {
    await this.branchAccess.assertBranch(branchId, accessUser(actor));
    const row = await this.prisma.printSetting.findUnique({
      where: { branchId },
      select: SETTINGS_SELECT,
    });
    return row ?? defaultPrintSettings(branchId);
  }

  async update(
    branchId: string,
    dto: UpdatePrintSettingsDto,
    actor: BranchActor,
  ): Promise<PrintSettingsView> {
    await this.branchAccess.assertBranch(branchId, accessUser(actor));
    const fields = {
      paperWidth: dto.paperWidth,
      autoPrint: dto.autoPrint,
      copies: dto.copies,
      startPreparingOnPrint: dto.startPreparingOnPrint,
      ticketLanguage: dto.ticketLanguage,
    };
    const row = await this.prisma.printSetting.upsert({
      where: { branchId },
      create: { branchId, ...fields },
      update: fields,
      select: SETTINGS_SELECT,
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId,
      action: 'PRINT_SETTINGS',
      target: `${row.paperWidth} mm`,
      summary: `auto print ${row.autoPrint ? 'on' : 'off'}, ${row.copies} cop${row.copies === 1 ? 'y' : 'ies'}, ${row.ticketLanguage}`,
    });
    return row;
  }
}
