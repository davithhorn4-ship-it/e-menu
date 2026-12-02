/* eslint-disable */
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreateBranchDto, UpdateBranchDto } from './branch.dto';

/** Same options as the global ValidationPipe. */
const check = async (cls: any, body: Record<string, unknown>) => {
  const dto = plainToInstance(cls, body, { enableImplicitConversion: true }) as object;
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  return { dto: dto as any, fields: errors.map((e) => e.property).sort() };
};

const week = () =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '07:00', close: '21:00', closed: false }));

describe('CreateBranchDto', () => {
  it('accepts a full branch from the form', async () => {
    const { fields, dto } = await check(CreateBranchDto, {
      name: ' Riverside ',
      nameKm: 'សាខាមាត់ទន្លេ',
      address: 'Sisowath Quay',
      phone: '015 888 222',
      openingHours: week(),
      dineIn: true,
      takeaway: true,
      pickup: false,
      taxPercent: null,
      servicePercent: 5,
      orderPrefix: 'r',
      isActive: true,
    });
    expect(fields).toEqual([]);
    expect(dto.name).toBe('Riverside');
    expect(dto.orderPrefix).toBe('R');
    expect(dto.taxPercent).toBeNull();
  });

  it('needs a name', async () => {
    expect((await check(CreateBranchDto, {})).fields).toEqual(['name']);
  });

  it('rejects text booleans, bad phone, bad prefix and out-of-range numbers', async () => {
    const { fields } = await check(CreateBranchDto, {
      name: 'X',
      pickup: 'false',
      phone: '<script>',
      orderPrefix: 'TOO-LONG',
      servicePercent: 101,
      prepTargetMinutes: 0,
    });
    expect(fields).toEqual(['orderPrefix', 'phone', 'pickup', 'prepTargetMinutes', 'servicePercent']);
  });

  it('checks every opening-hours entry and the count', async () => {
    const bad = week();
    bad[1] = { day: 9, open: '25:00', close: '7pm', closed: 'no' } as any;
    expect((await check(CreateBranchDto, { name: 'X', openingHours: bad })).fields).toEqual(['openingHours']);
    expect((await check(CreateBranchDto, { name: 'X', openingHours: week().slice(0, 6) })).fields).toEqual(['openingHours']);
  });
});

describe('UpdateBranchDto', () => {
  it('everything is optional; unknown fields are refused', async () => {
    expect((await check(UpdateBranchDto, {})).fields).toEqual([]);
    expect((await check(UpdateBranchDto, { orderSeq: 5 })).fields).toEqual(['orderSeq']);
  });
});
