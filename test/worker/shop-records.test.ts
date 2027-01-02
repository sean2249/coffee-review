import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { api, OTHER_ID, OWNER_ID, resetDb, seedCup, seedRecord, seedSession, seedShop } from './helpers';

type Rec = { id: string; cups?: { id: string }[] };
const get = async (q: string) => (await (await api(`/api/records?${q}`)).json()) as Rec[];

beforeEach(async () => {
    await resetDb();
    await seedShop('a');
    await seedShop('b');
    await seedRecord('cupping_records', { id: 'c-a', shopId: 'a' });
    await seedRecord('cupping_records', { id: 'c-b', shopId: 'b' });
    await seedRecord('tasting_records', { id: 't-a', shopId: 'a' });
    await seedRecord('tasting_records', { id: 'theirs', shopId: 'a', userId: OTHER_ID });
    await seedSession('s1');
    await seedCup('k1', 's1', '1', 0, OWNER_ID, { shop_id: 'a' });
    await seedCup('k2', 's1', '2', 1, OWNER_ID, { shop_id: 'b' });
    await seedSession('s2');
    await seedCup('k3', 's2', '1', 0, OWNER_ID, { shop_id: 'b' });
});

describe('GET /api/records?shop=', () => {
    it('只回這家店的，場次只帶這家店的杯，別人的看不到', async () => {
        const rows = await get('shop=a');
        expect(rows.map((r) => r.id).sort()).toEqual(['c-a', 's1', 't-a']);
        expect(rows.find((r) => r.id === 's1')!.cups!.map((c) => c.id)).toEqual(['k1']);
    });
    it('沒帶 shop 時和以前一樣全部都回', async () => {
        expect((await get('')).map((r) => r.id).sort()).toEqual(['c-a', 'c-b', 's1', 's2', 't-a']);
    });
});

it('用 user_id 查杯走索引，不掃整張表', async () => {
    const { results } = await env.DB.prepare(
        'explain query plan select id from cupping_session_cups where user_id = ?1 order by position',
    ).bind(OWNER_ID).all<{ detail: string }>();
    expect(results.map((r) => r.detail).join('\n')).toContain('cupping_session_cups_user_position_idx');
});
