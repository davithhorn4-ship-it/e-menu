import { Transform } from 'class-transformer';

/** Trim text before validating (" Coffee " → "Coffee"). */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Validate the raw JSON value: implicit conversion would turn "false" into true or "12" into 12. */
export const Raw = () =>
  Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  );

/** ?isActive=true|false in a query string. */
export const QueryBoolean = () =>
  Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    return raw === 'true' ? true : raw === 'false' ? false : raw;
  });

/** Largest price in minor units (USD cents / KHR riel). */
export const MAX_PRICE = 1_000_000_000;

/**
 * Applies a child list sent by the client to the rows already stored:
 * entries with a known id are updated, entries without id are created, and
 * stored rows missing from the list are deleted. An id that is not one of
 * the stored rows is an error (it belongs to something else).
 */
export function diffChildren<T extends { id?: string }>(
  stored: { id: string }[],
  sent: T[],
): {
  toCreate: { item: T; index: number }[];
  toUpdate: { item: T & { id: string }; index: number }[];
  toDelete: string[];
  unknown: string[];
} {
  const storedIds = new Set(stored.map((s) => s.id));
  const sentIds = new Set(sent.filter((s) => s.id).map((s) => s.id));
  const toCreate: { item: T; index: number }[] = [];
  const toUpdate: { item: T & { id: string }; index: number }[] = [];
  const unknown: string[] = [];
  sent.forEach((item, index) => {
    if (!item.id) toCreate.push({ item, index });
    else if (storedIds.has(item.id))
      toUpdate.push({ item: item as T & { id: string }, index });
    else unknown.push(item.id);
  });
  const toDelete = stored.map((s) => s.id).filter((id) => !sentIds.has(id));
  return { toCreate, toUpdate, toDelete, unknown };
}
