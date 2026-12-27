import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";

/**
 * c.req.json()，但 body 不是合法 JSON 時是 400 而不是 500。
 * 其餘的輸入錯誤（非物件、陣列/物件型別不對、重複編號）已經由 pick() 與各路由擋掉。
 */
export async function readJson(c: Context): Promise<unknown> {
    try {
        return await c.req.json();
    } catch {
        throw badRequest("body must be JSON");
    }
}

export function notFound(what = "resource"): HTTPException {
    return new HTTPException(404, { message: `${what} not found` });
}

export function conflict(message: string, code?: string): HTTPException {
    return new HTTPException(409, { message, cause: { code } });
}

export function badRequest(message: string, code?: string): HTTPException {
    return new HTTPException(400, { message, cause: { code } });
}

// app.js 分支在 Postgres 的 SQLSTATE 上（新增店家撞 google_place_id 是 23505、
// 刪除店家被記錄擋下是 23503）。D1 只給文字訊息，所以在這裡轉譯回同樣的碼，
// 換取前端兩處 catch 完全不用改。
export function d1ErrorCode(err: unknown): string | undefined {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE constraint failed")) return "23505";
    if (msg.includes("FOREIGN KEY constraint failed")) return "23503";
    return undefined;
}

// 一個物件，後台才能用欄位篩選。不記 email、token 與 body。
function logError(event: string, err: Error, c: Context): void {
    console.error({ event, method: c.req.method, path: c.req.path, name: err.name, message: err.message, stack: err.stack });
}

export function onError(err: Error, c: Context): Response {
    if (err instanceof HTTPException) {
        if (err.status >= 500) logError("http_error", err, c);
        const code = (err.cause as { code?: string } | undefined)?.code;
        return c.json(code ? { error: err.message, code } : { error: err.message }, err.status);
    }
    const code = d1ErrorCode(err);
    if (code) return c.json({ error: err.message, code }, 409);
    logError("unhandled", err, c);
    return c.json({ error: "internal error" }, 500);
}
