/* eslint-disable */
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreateModifierGroupDto } from '../../modifier-groups/dto/modifier-group.dto';
import { CreateProductDto } from './product.dto';

/** Same options as the global ValidationPipe. */
const check = async (cls: any, body: Record<string, unknown>) => {
  const dto = plainToInstance(cls, body, { enableImplicitConversion: true }) as object;
  const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
  return { dto: dto as any, fields: errors.map((e) => e.property).sort() };
};

const CAT = '6f1c2b1e-1d2a-4c3b-9a8e-111111111111';

describe('CreateProductDto', () => {
  it('accepts a full product', async () => {
    const { fields, dto } = await check(CreateProductDto, {
      categoryId: CAT, name: ' Iced latte ', nameKm: 'ឡាតេ', description: 'Milk', basePrice: 250,
      variants: [{ name: 'Large', price: 275 }], modifierGroupIds: [], allergens: 'Milk', isActive: true, imageUrl: '',
    });
    expect(fields).toEqual([]);
    expect(dto.name).toBe('Iced latte');
    expect(dto.imageUrl).toBeNull();
  });

  it('needs a category and a name', async () => {
    expect((await check(CreateProductDto, {})).fields).toEqual(['categoryId', 'name']);
  });

  it('refuses prices as text, decimals or negative, and bad sizes', async () => {
    const { fields } = await check(CreateProductDto, {
      categoryId: CAT, name: 'X', basePrice: '250', isActive: 'true',
      variants: [{ name: '', price: 2.5 }],
    });
    expect(fields).toEqual(['basePrice', 'isActive', 'variants']);
    expect((await check(CreateProductDto, { categoryId: CAT, name: 'X', basePrice: -1 })).fields).toEqual(['basePrice']);
  });

  it('refuses duplicate or invalid option group ids', async () => {
    const id = '6f1c2b1e-1d2a-4c3b-9a8e-222222222222';
    expect((await check(CreateProductDto, { categoryId: CAT, name: 'X', modifierGroupIds: [id, id] })).fields).toEqual(['modifierGroupIds']);
    expect((await check(CreateProductDto, { categoryId: CAT, name: 'X', modifierGroupIds: ['nope'] })).fields).toEqual(['modifierGroupIds']);
  });
});

describe('CreateModifierGroupDto', () => {
  it('accepts a group with options', async () => {
    const { fields } = await check(CreateModifierGroupDto, {
      name: 'Sugar', required: true, minSelect: 1, maxSelect: 1,
      options: [{ name: 'No sugar' }, { name: 'Extra', priceDelta: 25 }],
    });
    expect(fields).toEqual([]);
  });

  it('needs at least one option and real numbers', async () => {
    const { fields } = await check(CreateModifierGroupDto, {
      name: 'Sugar', required: 'yes', minSelect: '1', maxSelect: 0, options: [],
    });
    expect(fields).toEqual(['maxSelect', 'minSelect', 'options', 'required']);
  });
});
