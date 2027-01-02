import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import worker from '../../src/worker/index';
import type { Env } from '../../src/worker/env';
import { OWNER_EMAIL, resetDb } from './helpers';

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

const call = (overrides: Partial<Env>) =>
    worker.fetch(new Request('http://app.test/api/shops'), { ...env, ...overrides } as Env, {} as ExecutionContext);

it('沒預期的錯誤：回應只說 internal error，log 有方法、路徑與原因，沒有 email', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const DB = { prepare: (sql: string) => {
        if (sql.includes('from shops')) throw new Error('boom detail');
        return env.DB.prepare(sql);
    } } as unknown as D1Database;
    const res = await call({ DB });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'internal error' });
    expect(log.mock.calls[0][0]).toMatchObject({ event: 'unhandled', method: 'GET', path: '/api/shops', message: 'boom detail' });
    expect(JSON.stringify(log.mock.calls)).not.toContain(OWNER_EMAIL);
});

it('Access 設定錯誤（503）也留下 log；一般的 4xx 不記', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call({ ACCESS_AUD: 'only-one' })).status).toBe(503);
    expect(log.mock.calls[0][0]).toMatchObject({ event: 'http_error' });
    log.mockClear();
    expect((await call({ ACCESS_AUD: 'a', ACCESS_TEAM_DOMAIN: 't.example' })).status).toBe(401);
    expect(log).not.toHaveBeenCalled();
});
