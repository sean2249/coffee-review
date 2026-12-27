import { badRequest } from './errors';
import type { Row, Table } from './json';
import { encodeJsonCols } from './json';

// 手寫 SQL：值一律走 ? 佔位符綁定，欄位名一律來自 lib/columns.ts 的常數陣列，
// 永遠不會是前端送來的字串。

export type Bind = string | number | null;

/** 取出白名單內、且前端有送的欄位，並把 JSON 欄位編碼成文字。 */
export function pick(table: Table, payload: unknown, cols: readonly string[]): Row {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw badRequest('body must be a JSON object');
    }
    const src = payload as Row;
    const out: Row = {};
    for (const col of cols) {
        if (col in src) out[col] = src[col];
    }
    try {
        return encodeJsonCols(table, out);
    } catch (e) {
        throw badRequest(e instanceof Error ? e.message : 'invalid payload');
    }
}

/** insert ... returning *。fixed 是 Worker 自己蓋上的欄位（id / user_id / …）。 */
export function insertStatement(db: D1Database, table: Table, values: Row): D1PreparedStatement {
    const cols = Object.keys(values);
    if (cols.length === 0) throw badRequest('nothing to insert');
    const placeholders = cols.map((_, i) => `?${i + 1}`).join(', ');
    return db
        .prepare(`insert into ${table} (${cols.join(', ')}) values (${placeholders}) returning *`)
        .bind(...(Object.values(values) as Bind[]));
}

/**
 * update ... where <scope> returning *。這個 where 就是使用者之間唯一的隔離，所以型別要求
 * 有擁有者的表一定要給 user_id；只有共用的 shops 不用。
 */
// 用 [T] 包起來：T 只寫成 Table（不知道是哪一張）時也要求 user_id。
type Scope<T extends Table> = [T] extends ['shops'] ? { id: string } : { id: string; user_id: string };

export function updateStatement<T extends Table>(
    db: D1Database,
    table: T,
    values: Row,
    scope: Scope<T>,
): D1PreparedStatement {
    const cols = Object.keys(values);
    if (cols.length === 0) throw badRequest('nothing to update');
    const scopeCols = Object.keys(scope);
    const set = cols.map((c, i) => `${c} = ?${i + 1}`).join(', ');
    const where = scopeCols.map((c, i) => `${c} = ?${cols.length + i + 1}`).join(' and ');
    return db
        .prepare(`update ${table} set ${set} where ${where} returning *`)
        .bind(...(Object.values(values) as Bind[]), ...(Object.values(scope) as Bind[]));
}

export const nowIso = (): string => new Date().toISOString();
