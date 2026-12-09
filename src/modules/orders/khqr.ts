import { createHash } from 'node:crypto';

// Bakong KHQR (National Bank of Cambodia): the EMVCo merchant-presented QR a
// Cambodian banking app scans, and the MD5 of it that Bakong's "check
// transaction by MD5" API is asked with. Same builder as the frontend's
// helpers/payment/bakong-khqr.ts; the browser only receives the finished string.
//
// Tags: 00 format, 01 point of initiation ("12" = one amount, one use),
// 29/30 account (00 Bakong id, 01 merchant id, 02 bank), 52 category,
// 53 currency (840 USD, 116 KHR), 54 amount, 58 country, 59 name, 60 city,
// 62 extra data (01 bill number, 07 terminal), 99 timestamps, 63 CRC.

export type KhqrAccountType = 'INDIVIDUAL' | 'MERCHANT';
export type KhqrCurrency = 'USD' | 'KHR';

export type KhqrAccount = {
  accountType: KhqrAccountType;
  /** e.g. "b_restaurant@aclb". */
  bakongAccountId: string;
  merchantId?: string;
  acquiringBank?: string;
  /** Max 25 characters. */
  merchantName: string;
  /** Max 15 characters. */
  merchantCity: string;
};

/** The shop's KHQR account from the environment (KHQR_* settings). */
export const khqrAccountFrom = (config: {
  get<T = string>(key: string): T | undefined;
}): KhqrAccount => ({
  accountType:
    config.get<string>('KHQR_ACCOUNT_TYPE') === 'MERCHANT'
      ? 'MERCHANT'
      : 'INDIVIDUAL',
  bakongAccountId: config.get<string>('KHQR_ACCOUNT_ID') ?? 'b_restaurant@aclb',
  merchantId: config.get<string>('KHQR_MERCHANT_ID') || undefined,
  acquiringBank: config.get<string>('KHQR_ACQUIRING_BANK') || undefined,
  merchantName: config.get<string>('KHQR_MERCHANT_NAME') ?? 'B E-MENU',
  merchantCity: config.get<string>('KHQR_MERCHANT_CITY') ?? 'Phnom Penh',
});

export type KhqrInput = KhqrAccount & {
  currency: KhqrCurrency;
  /** Minor units (US cents or riel). */
  amountMinor: number;
  /** The payment reference; shown in the payer's bank app. */
  billNumber: string;
  terminalLabel?: string;
  createdAt: Date;
  expiresAt: Date;
};

const CURRENCY_CODE: Record<KhqrCurrency, string> = { USD: '840', KHR: '116' };
/** 5812 = restaurants. */
const RESTAURANT_MCC = '5812';

const tlv = (tag: string, value: string) => {
  if (value.length > 99) {
    throw new Error(`KHQR tag ${tag} is longer than 99 characters`);
  }
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
};

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), as EMVCo tag 63 requires. */
export function crc16(input: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(input, 'utf8')) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** A dynamic KHQR (one amount, one use) and the MD5 Bakong knows it by. */
export function generateKhqr(input: KhqrInput): { qr: string; md5: string } {
  const account = [
    tlv('00', input.bakongAccountId),
    input.merchantId ? tlv('01', input.merchantId) : '',
    input.acquiringBank ? tlv('02', input.acquiringBank.slice(0, 32)) : '',
  ].join('');
  const amount =
    input.currency === 'USD'
      ? (input.amountMinor / 100).toFixed(2)
      : String(Math.round(input.amountMinor));
  const extra = [
    tlv('01', input.billNumber.slice(0, 25)),
    input.terminalLabel ? tlv('07', input.terminalLabel.slice(0, 25)) : '',
  ].join('');
  const times =
    tlv('00', String(input.createdAt.getTime())) +
    tlv('01', String(input.expiresAt.getTime()));
  const body =
    [
      tlv('00', '01'),
      tlv('01', '12'),
      tlv(input.accountType === 'MERCHANT' ? '30' : '29', account),
      tlv('52', RESTAURANT_MCC),
      tlv('53', CURRENCY_CODE[input.currency]),
      tlv('54', amount),
      tlv('58', 'KH'),
      tlv('59', input.merchantName.slice(0, 25)),
      tlv('60', input.merchantCity.slice(0, 15)),
      tlv('62', extra),
      tlv('99', times),
    ].join('') + '6304';
  const qr = body + crc16(body);
  return { qr, md5: createHash('md5').update(qr, 'utf8').digest('hex') };
}
