import { expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import * as cols from '../../src/worker/lib/columns';
import { JSON_ARRAY_COLS, JSON_OBJECT_COLS } from '../../src/shared/json-columns.js';

// 欄位白名單漏一個不會報錯，只會靜靜丟掉使用者填的東西。所以和真的資料庫對一遍。
const TABLES: Record<string, { writable: readonly string[]; server: string[] }> = {
    shops: { writable: cols.SHOP_CREATE_COLS, server: ['id', 'created_by', 'created_at', 'updated_at'] },
    cupping_records: { writable: cols.CUPPING_COLS, server: ['id', 'user_id', 'created_at'] },
    tasting_records: { writable: cols.TASTING_COLS, server: ['id', 'user_id', 'created_at'] },
    cupping_sessions: { writable: cols.SESSION_COLS, server: ['id', 'user_id', 'created_at'] },
    cupping_session_cups: { writable: cols.CUP_COLS, server: ['id', 'session_id', 'user_id', 'position', 'created_at'] },
    shop_notes: { writable: cols.SHOP_NOTE_COLS, server: ['id', 'shop_id', 'user_id', 'created_at', 'updated_at'] },
    brew_plans: { writable: cols.BREW_PLAN_COLS, server: ['id', 'user_id', 'created_at', 'updated_at'] },
};

it.each(Object.entries(TABLES))('%s：資料庫的每個欄位不是前端可寫，就是由 Worker 管', async (table, { writable, server }) => {
    const { results } = await env.DB.prepare(`select name, "notnull" from pragma_table_info('${table}')`).all<{ name: string }>();
    expect(results.map((r) => r.name).sort()).toEqual([...writable, ...server].sort());
});

it.each(Object.keys(TABLES))('%s：預設值是 JSON 的欄位都列在 json-columns.js', async (table) => {
    const { results } = await env.DB.prepare(`select name, dflt_value d from pragma_table_info('${table}')`).all<{ name: string; d: string | null }>();
    const kind = (d: string) => results.filter((r) => r.d?.replace(/'/g, '') === d).map((r) => r.name).sort();
    const listed = (map: Record<string, string[]>) => [...(map[table] ?? [])];
    expect(listed(JSON_ARRAY_COLS)).toEqual(expect.arrayContaining(kind('[]')));
    expect(listed(JSON_OBJECT_COLS)).toEqual(expect.arrayContaining(kind('{}')));
});
