/* eslint-disable */
import { BakongClient } from './bakong.client';

const client = (token = 'tok') => new BakongClient({ get: (k: string) => ({ BAKONG_API_TOKEN: token, BAKONG_API_URL: 'https://bakong.test/' } as any)[k] } as any);
const reply = (body: unknown, status = 200) =>
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: status < 400, status, json: async () => body } as any);

describe('BakongClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('posts the md5 with the token and turns dollars into cents', async () => {
    const f = reply({ responseCode: 0, data: { hash: 'h1', fromAccountId: 'a@aba', toAccountId: 'b@aclb', currency: 'USD', amount: 12.5 } });
    const t = await client().findByMd5('a'.repeat(32));
    expect(t).toEqual({ hash: 'h1', fromAccountId: 'a@aba', toAccountId: 'b@aclb', currency: 'USD', amountMinor: 1250 });
    const [url, init] = f.mock.calls[0] as any;
    expect(url).toBe('https://bakong.test/v1/check_transaction_by_md5');
    expect(init.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({ md5: 'a'.repeat(32) });
  });

  it('keeps riel as whole riel', async () => {
    reply({ responseCode: 0, data: { hash: 'h', currency: 'KHR', amount: 10000 } });
    expect((await client().findByMd5('b'.repeat(32)))?.amountMinor).toBe(10000);
  });

  it('not found, refused, or broken answers count as not paid', async () => {
    reply({ responseCode: 1, data: null });
    expect(await client().findByMd5('a'.repeat(32))).toBeNull();
    reply({}, 401);
    expect(await client().findByMd5('a'.repeat(32))).toBeNull();
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('timeout'));
    expect(await client().findByMd5('a'.repeat(32))).toBeNull();
  });

  it('is off without a token and checks the md5 format', async () => {
    const f = reply({ responseCode: 0 });
    expect(client('').enabled).toBe(false);
    expect(await client('').findByMd5('a'.repeat(32))).toBeNull();
    expect(await client().findByMd5('not-an-md5')).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});
