import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** A KHQR payment Bakong has on record, amount in minor units (cents / riel). */
export type BakongTransaction = {
  hash: string;
  fromAccountId: string;
  toAccountId: string;
  currency: 'USD' | 'KHR';
  amountMinor: number;
};

type CheckResponse = {
  responseCode?: number;
  responseMessage?: string;
  data?: {
    hash?: string;
    fromAccountId?: string;
    toAccountId?: string;
    currency?: string;
    amount?: number;
  } | null;
};

const TIMEOUT_MS = 8000;

/**
 * Bakong Open API (National Bank of Cambodia): asks whether a KHQR was paid,
 * by the MD5 of the QR text. Needs BAKONG_API_TOKEN (a secret that expires
 * every 90 days); without it this is switched off and never calls out.
 */
@Injectable()
export class BakongClient {
  private readonly logger = new Logger(BakongClient.name);
  private readonly url: string;
  private readonly token: string;

  constructor(config: ConfigService) {
    this.url = (
      config.get<string>('BAKONG_API_URL') ?? 'https://api-bakong.nbc.gov.kh'
    ).replace(/\/+$/, '');
    this.token = config.get<string>('BAKONG_API_TOKEN')?.trim() ?? '';
  }

  get enabled(): boolean {
    return this.token.length > 0;
  }

  /**
   * The paid transaction for this QR, or null when Bakong has none (not paid
   * yet). Network errors and refusals also give null: a payment is only ever
   * confirmed from a clear answer, and the next check tries again.
   */
  async findByMd5(md5: string): Promise<BakongTransaction | null> {
    if (!this.enabled || !/^[a-f0-9]{32}$/.test(md5)) return null;
    let body: CheckResponse;
    try {
      const res = await fetch(`${this.url}/v1/check_transaction_by_md5`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ md5 }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        // 401 = token wrong or expired (renew it every 90 days).
        this.logger.warn(`Bakong check answered HTTP ${res.status}`);
        return null;
      }
      body = (await res.json()) as CheckResponse;
    } catch (error) {
      this.logger.warn(`Bakong check failed: ${String(error)}`);
      return null;
    }
    const d = body.data;
    if (body.responseCode !== 0 || !d?.hash) return null;
    if (d.currency !== 'USD' && d.currency !== 'KHR') return null;
    if (typeof d.amount !== 'number' || !Number.isFinite(d.amount)) return null;
    return {
      hash: d.hash,
      fromAccountId: d.fromAccountId ?? '',
      toAccountId: d.toAccountId ?? '',
      currency: d.currency,
      amountMinor: Math.round(d.amount * (d.currency === 'USD' ? 100 : 1)),
    };
  }
}
