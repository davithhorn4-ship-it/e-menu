import type {
  MenuSnapshot,
  SnapshotGroup,
  SnapshotProduct,
} from 'src/modules/menu/versions/menu-versions.service';

// Prices an order on the server. Names, prices and options come from the
// published menu version; sold out / hidden / branch price are live per
// branch. The browser only sends its choices (ids and quantities), never
// prices. Same rules as the frontend's menu/core/pricing.ts.

/** What the guest or staff picked for one line. */
export type CartLine = {
  productId: string;
  variantId: string | null;
  optionIds: string[];
  quantity: number;
  note?: string;
};

/** Live per-branch settings of a product (branch_product_overrides). */
export type BranchOverride = {
  price: number | null;
  soldOut: boolean;
  hidden: boolean;
};

/** Same codes as the frontend's CheckoutError. */
export type CheckoutIssue =
  | { code: 'EMPTY_CART' }
  | { code: 'ITEM_UNAVAILABLE'; productId: string }
  | { code: 'ITEM_CHANGED'; productId: string };

export type PricedOption = {
  optionId: string;
  name: string;
  nameKm: string;
  priceDelta: number;
};

export type PricedItem = {
  productId: string;
  variantId: string | null;
  name: string;
  nameKm: string;
  variantName: string;
  variantNameKm: string;
  options: PricedOption[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  note: string;
};

export type Totals = {
  subtotal: number;
  service: number;
  tax: number;
  total: number;
};

export const MAX_QUANTITY = 50;
export const MAX_LINES = 50;

/** True when the picked size and options follow the product's option rules. */
function isValidSelection(
  product: SnapshotProduct,
  groups: SnapshotGroup[],
  variantId: string | null,
  optionIds: string[],
): boolean {
  if (
    product.variants.length &&
    !product.variants.some((v) => v.id === variantId)
  ) {
    return false;
  }
  if (!product.variants.length && variantId) return false;
  const productGroups = groups.filter((g) =>
    product.modifierGroupIds.includes(g.id),
  );
  const allowed = new Set(
    productGroups.flatMap((g) => g.options.map((o) => o.id)),
  );
  if (optionIds.some((id) => !allowed.has(id))) return false;
  if (new Set(optionIds).size !== optionIds.length) return false;
  return productGroups.every((group) => {
    const picked = group.options.filter((o) => optionIds.includes(o.id)).length;
    const min = group.required ? Math.max(1, group.minSelect) : group.minSelect;
    return picked >= min && picked <= group.maxSelect;
  });
}

/**
 * Turns cart lines into frozen order items, or the list of problems. Every
 * line is checked, so the guest sees all problems at once.
 */
export function priceLines(
  menu: MenuSnapshot,
  overrides: Map<string, BranchOverride>,
  lines: CartLine[],
): { ok: true; items: PricedItem[] } | { ok: false; issues: CheckoutIssue[] } {
  if (!lines.length) return { ok: false, issues: [{ code: 'EMPTY_CART' }] };
  const issues: CheckoutIssue[] = [];
  const items: PricedItem[] = [];

  for (const line of lines) {
    const product = menu.products.find((p) => p.id === line.productId);
    const override = overrides.get(line.productId);
    const listed =
      !!product && menu.categories.some((c) => c.id === product.categoryId);
    if (!product || !listed || override?.hidden || override?.soldOut) {
      issues.push({ code: 'ITEM_UNAVAILABLE', productId: line.productId });
      continue;
    }
    const quantity = Math.floor(line.quantity);
    if (
      quantity < 1 ||
      quantity > MAX_QUANTITY ||
      !isValidSelection(
        product,
        menu.modifierGroups,
        line.variantId,
        line.optionIds,
      )
    ) {
      issues.push({ code: 'ITEM_CHANGED', productId: line.productId });
      continue;
    }

    const variant =
      product.variants.find((v) => v.id === line.variantId) ?? null;
    const options = menu.modifierGroups
      .flatMap((g) => g.options)
      .filter((o) => line.optionIds.includes(o.id));
    // A size has its own full price; otherwise the branch price, else the base price.
    const base = variant
      ? variant.price
      : (override?.price ?? product.basePrice);
    const unitPrice = base + options.reduce((sum, o) => sum + o.priceDelta, 0);
    items.push({
      productId: product.id,
      variantId: variant?.id ?? null,
      name: product.name,
      nameKm: product.nameKm,
      variantName: variant?.name ?? '',
      variantNameKm: variant?.nameKm ?? '',
      options: options.map((o) => ({
        optionId: o.id,
        name: o.name,
        nameKm: o.nameKm,
        priceDelta: o.priceDelta,
      })),
      unitPrice,
      quantity,
      lineTotal: unitPrice * quantity,
      note: (line.note ?? '').trim().slice(0, 200),
    });
  }
  return issues.length ? { ok: false, issues } : { ok: true, items };
}

/** Service charge first, then tax on (subtotal + service), unless prices include tax. */
export function computeTotals(
  subtotal: number,
  taxPercent: number,
  servicePercent: number,
  pricesIncludeTax: boolean,
): Totals {
  const service = Math.round((subtotal * servicePercent) / 100);
  const taxable = subtotal + service;
  const tax = pricesIncludeTax
    ? Math.round(taxable - taxable / (1 + taxPercent / 100))
    : Math.round((taxable * taxPercent) / 100);
  return {
    subtotal,
    service,
    tax,
    total: pricesIncludeTax ? taxable : taxable + tax,
  };
}
