import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

let win, doc, store;
const DATA = {
    shops: [{ id: 'a', name: '甲' }],
    cupping_records: [{ id: 'c1', shop_id: 'a', created_at: '2026-01-01' }, { id: 'c2', shop_id: null, created_at: '2026-01-04' }],
    tasting_records: [{ id: 't1', shop_id: 'a', created_at: '2026-01-03' }],
    cupping_sessions: [{ id: 's1', created_at: '2026-01-02' }, { id: 's2', created_at: '2026-01-05' }],
    cupping_session_cups: [
        { id: 'k2', session_id: 's1', position: 1, shop_id: 'b' }, { id: 'k1', session_id: 's1', position: 0, shop_id: 'a' },
    ],
    shop_notes: [{ id: 'n', shop_id: 'a' }], brew_plans: [{ id: 'p' }],
};
const COPY = { user: { id: 'u1', email: 'a@example.test' }, savedAt: Date.UTC(2026, 0, 6, 4), data: DATA };
const offline = async () => { throw new TypeError('Failed to fetch'); };

beforeEach(async () => {
    ({ window: win, document: doc } = await loadApp());
    store = new Map([['/offline-copy', JSON.stringify(COPY)]]);
    win.caches = {
        match: async k => (store.has(k) ? { json: async () => JSON.parse(store.get(k)) } : undefined),
        open: async () => ({
            put: async (k, res) => { store.set(k, await res.text()); },
        }),
        delete: async () => { store.clear(); },
    };
    win.Response = class { constructor(b) { this.b = b; } async text() { return this.b; } };
});

describe('用副本回答', () => {
    const ids = path => win.offlineAnswer(COPY, path).map(r => r.id);
    it('記錄列表：合併、新到舊、類型與店家篩選都和 Worker 一樣', () => {
        expect(ids('/api/records?type=all')).toEqual(['s2', 'c2', 't1', 's1', 'c1']);
        expect(ids('/api/records?type=tasting')).toEqual(['t1']);
        expect(ids('/api/records?type=all&shop=a')).toEqual(['t1', 's1', 'c1']);
        const s1 = win.offlineAnswer(COPY, '/api/records?type=session&shop=a')[0];
        expect(s1.cups.map(c => c.id)).toEqual(['k1']);
    });
    it('單筆、場次（杯照順序）、筆記、計劃；沒有的回 null', () => {
        expect(win.offlineAnswer(COPY, '/api/records/tasting/t1').id).toBe('t1');
        expect(win.offlineAnswer(COPY, '/api/records/cupping/t1')).toBeNull();
        expect(win.offlineAnswer(COPY, '/api/sessions/s1').cups.map(c => c.id)).toEqual(['k1', 'k2']);
        expect(win.offlineAnswer(COPY, '/api/sessions/none')).toBeNull();
        expect(win.offlineAnswer(COPY, '/api/shops/a/note').id).toBe('n');
        expect(win.offlineAnswer(COPY, '/api/brew-plans/p').id).toBe('p');
        expect(win.offlineAnswer(COPY, '/api/suggest')).toBeUndefined();
    });
});

describe('斷線時', () => {
    it('讀取用副本、標明離線與時間；連回來提示就消失', async () => {
        win.fetch = offline;
        expect(await win.apiFetch('/api/me')).toEqual({ user_id: 'u1', email: 'a@example.test', placesEnabled: false });
        expect(doc.getElementById('offline-bar').textContent).toMatch(/目前離線.*2026\/01\/06/);
        win.fetch = async () => ({ ok: true, status: 200, type: 'basic', json: async () => [] });
        await win.apiFetch('/api/shops');
        expect(doc.getElementById('offline-bar')).toBeNull();
    });
    it('寫入失敗並說清楚原因', async () => {
        win.fetch = offline;
        await expect(win.apiFetch('/api/records/cupping', { method: 'POST', body: {} }))
            .rejects.toMatchObject({ userMessage: expect.stringContaining('離線') });
    });
    it('副本是別人的就不用', async () => {
        win.setSessionUser({ id: 'someone-else' });
        win.fetch = offline;
        await expect(win.apiFetch('/api/shops')).rejects.toThrow('Failed to fetch');
        expect(doc.getElementById('offline-bar')).toBeNull();
    });
});

describe('存副本', () => {
    const exportWith = rows => { win.fetch = async () => ({ ok: true, status: 200, type: 'basic', json: async () => ({ ...DATA, shops: rows }) }); };
    it('換人：舊的刪掉，換成自己的', async () => {
        win.setSessionUser({ id: 'u2', email: 'b@example.test' });
        exportWith([]);
        await win.refreshOfflineCopy();
        expect(JSON.parse(store.get('/offline-copy')).user.id).toBe('u2');
    });
    it('下載途中登出：不寫回去', async () => {
        win.setSessionUser({ id: 'u1' });
        win.eval('offlineStale = true');
        store.clear();
        win.fetch = async () => { win.eval('state.user = null'); return { ok: true, status: 200, type: 'basic', json: async () => DATA }; };
        await win.refreshOfflineCopy();
        expect(store.size).toBe(0);
    });
    it('登出時副本正在更新：等它結束才刪，不會又被寫回來', async () => {
        win.setSessionUser({ id: 'u1' });
        win.eval('offlineStale = true');
        let finish;
        win.fetch = () => new Promise(r => { finish = () => r({ ok: true, status: 200, type: 'basic', json: async () => DATA }); });
        win.refreshOfflineCopy();
        await new Promise(r => setTimeout(r, 0));
        const out = win.signOutUser().catch(() => {}); // jsdom 沒有實作換頁
        finish();
        await out;
        expect(store.size).toBe(0);
    });
    it('清掉副本', async () => {
        await win.clearOfflineCopy();
        expect(store.size).toBe(0);
    });
});
