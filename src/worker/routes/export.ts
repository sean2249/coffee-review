import { Hono } from 'hono';
import type { AppEnv } from '../lib/auth';
import type { Row, Table } from '../lib/json';
import { rowsToDto } from '../lib/json';

const routes = new Hono<AppEnv>();

const OWNED = ['cupping_records', 'tasting_records', 'cupping_sessions', 'cupping_session_cups', 'shop_notes', 'brew_plans'] as const satisfies readonly Table[];

// 我的全部資料。店家是共用的，只帶我的記錄或筆記提到的那幾家，而且只有公開欄位。
routes.get('/api/export', async (c) => {
    const db = c.env.DB;
    const userId = c.get('userId');
    const results = await db.batch<Row>([
        ...OWNED.map((table) => db.prepare(`select * from ${table} where user_id = ?1`).bind(userId)),
        db.prepare(
            `select id, name, location, google_place_id, lat, lng from shops where id in (
                select shop_id from cupping_records where user_id = ?1
                union select shop_id from tasting_records where user_id = ?1
                union select shop_id from cupping_session_cups where user_id = ?1
                union select shop_id from shop_notes where user_id = ?1
             ) order by name`,
        ).bind(userId),
    ]);
    const tables = Object.fromEntries(OWNED.map((table, i) => [
        table,
        rowsToDto(table, results[i].results.map(withoutOwner)),
    ]));
    // user_id：前端存離線副本前要核對這份真的是目前登入的人的。
    return c.json({ exported_at: new Date().toISOString(), user_id: userId, ...tables, shops: results[OWNED.length].results });
});

function withoutOwner(row: Row): Row {
    const out = { ...row };
    delete out.user_id;
    return out;
}

export default routes;
