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

// D1 只給文字訊息；轉成固定的碼給前端判斷。用 Postgres 的 SQLSTATE：
// 23505 = 重複、23503 = 還有別的資料連著。
export function d1ErrorCode(err: unknown): string | undefined {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE constraint failed")) return "23505";
    if (msg.includes("FOREIGN KEY constraint failed")) return "23503";
    return undefined;
}

export function onError(err: Error, c: Context): Response {
    if (err instanceof HTTPException) {
        const code = (err.cause as { code?: string } | undefined)?.code;
        return c.json(code ? { error: err.message, code } : { error: err.message }, err.status);
    }
    const code = d1ErrorCode(err);
    if (code) return c.json({ error: err.message, code }, 409);
    console.error("unhandled", err);
    return c.json({ error: "internal error" }, 500);
}
