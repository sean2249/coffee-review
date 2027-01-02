import { expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import worker from '../../src/worker/index';
import type { Env } from '../../src/worker/env';

// 沒有不用登入的端點，連 /api/health 都沒有。實際對每一條註冊的路由發請求：
// 掛在 requireAccess 前面的，或忘了掛的，這裡會不是 401。
const app = worker as unknown as { routes: { method: string; path: string }[] };
const routes = [...new Map(app.routes.filter((r) => r.method !== 'ALL').map((r) => [`${r.method} ${r.path}`, r])).values()];

it('有掃到路由', () => expect(routes.length).toBeGreaterThan(20));

it.each(routes)('$method $path 沒有登入憑證 → 401', async ({ method, path }) => {
    const res = await worker.fetch(
        new Request(`http://app.test${path.replace(/:\w+/g, 'x')}`, { method, ...(['POST', 'PUT', 'PATCH'].includes(method) ? { body: '{}' } : {}) }),
        { ...env, ACCESS_TEAM_DOMAIN: 'team.example', ACCESS_AUD: 'aud' } as Env,
        {} as ExecutionContext,
    );
    expect(res.status).toBe(401);
});
