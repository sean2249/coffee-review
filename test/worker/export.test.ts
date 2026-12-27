import { beforeEach, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { api, OTHER_ID, OWNER_ID, resetDb, seedCup, seedRecord, seedSession, seedShop } from './helpers';

beforeEach(resetDb);

type Export = Record<string, Record<string, unknown>[]>;

it('只有自己的資料：別人的記錄、場次、杯、筆記、計劃和他去過的店都不會出現', async () => {
    for (const [who, tag] of [[OWNER_ID, 'mine'], [OTHER_ID, 'theirs']] as const) {
        await seedShop(`shop-${tag}`);
        await seedShop(`note-${tag}`);
        await seedRecord('cupping_records', { id: `c-${tag}`, userId: who, shopId: `shop-${tag}`, extra: { defects_tags: '["澀感"]' } });
        await seedRecord('tasting_records', { id: `t-${tag}`, userId: who, shopId: `shop-${tag}` });
        await seedSession(`s-${tag}`, who);
        await seedCup(`k-${tag}`, `s-${tag}`, '1', 0, who);
        await env.DB.batch([
            env.DB.prepare('insert into shop_notes (id, shop_id, user_id) values (?1, ?2, ?3)').bind(`n-${tag}`, `note-${tag}`, who),
            env.DB.prepare("insert into brew_plans (id, user_id, name, dose_g, water_temp, steps) values (?1, ?2, '計劃', 15, 92, '[]')").bind(`p-${tag}`, who),
        ]);
    }
    await seedShop('unvisited');
    const res = await api('/api/export');
    expect(res.status).toBe(200);
    const text = await res.text();
    const data = JSON.parse(text) as Export;
    expect(text).not.toContain('theirs');
    expect(text).not.toContain(OTHER_ID);
    expect(data.user_id).toBe(OWNER_ID);
    expect(data.cupping_records[0]).not.toHaveProperty('user_id');
    for (const [table, id] of [['cupping_records', 'c-mine'], ['tasting_records', 't-mine'], ['cupping_sessions', 's-mine'],
        ['cupping_session_cups', 'k-mine'], ['shop_notes', 'n-mine'], ['brew_plans', 'p-mine']]) {
        expect(data[table].map((r) => r.id), table).toEqual([id]);
    }
    expect(data.shops.map((s) => s.id).sort()).toEqual(['note-mine', 'shop-mine']);
    expect(data.cupping_records[0].defects_tags).toEqual(['澀感']);
});

it('withBrew 帶出參數，和 withSearch 一起開也不會重複欄位出錯', async () => {
    await seedRecord('cupping_records', { id: 'c1', extra: { grind: '中細', process: '水洗', notes: 'n' } });
    await seedSession('s1');
    await seedCup('k1', 's1', '1', 0, OWNER_ID, { origin: '肯亞' });
    for (const q of ['withBrew=1', 'withBrew=1&withSearch=1']) {
        const rows = (await (await api(`/api/records?${q}`)).json()) as { id: string; grind?: string; cups?: { origin: string }[] }[];
        expect(rows.find((r) => r.id === 'c1')!.grind).toBe('中細');
        expect(rows.find((r) => r.id === 's1')!.cups![0].origin).toBe('肯亞');
    }
});
