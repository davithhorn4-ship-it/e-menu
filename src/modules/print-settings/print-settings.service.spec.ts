/* eslint-disable */
import { PrintSettingsService } from './print-settings.service';

describe('PrintSettingsService', () => {
  let prisma: any;
  let audit: any;
  let service: PrintSettingsService;

  beforeEach(() => {
    prisma = {
      printSetting: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(({ create }) => Promise.resolve(create)),
      },
    };
    audit = { record: jest.fn() };
    const access = { assertBranch: jest.fn() };
    service = new PrintSettingsService(prisma, access as any, audit);
  });

  it('returns the defaults until the branch saves its own', async () => {
    expect(await service.get('b-1', { userId: 'u-1' })).toEqual({
      branchId: 'b-1',
      paperWidth: 80,
      autoPrint: true,
      copies: 1,
      startPreparingOnPrint: true,
      ticketLanguage: 'both',
    });
  });

  it('saves for the branch in the URL, not the one in the body, and audits it', async () => {
    const saved = await service.update(
      'b-1',
      {
        branchId: 'b-other',
        paperWidth: 58,
        autoPrint: false,
        copies: 2,
        startPreparingOnPrint: false,
        ticketLanguage: 'km' as any,
      },
      { userId: 'u-1' },
    );
    expect(saved.branchId).toBe('b-1');
    expect(prisma.printSetting.upsert.mock.calls[0][0].where).toEqual({
      branchId: 'b-1',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PRINT_SETTINGS', branchId: 'b-1' }),
    );
  });
});
