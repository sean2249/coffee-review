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
const SAVED = Date.now() - 60_000;
const COPY = { user: { id: 'u1', email: 'a@example.test' }, savedAt: SAVED, data: DATA };
const offline = async () => { throw new TypeError('Failed to fetch'); };
const json = body => ({ ok: true, status: 200, type: 'basic', json: async () => body });
const signIn = id => win.setSessionUser({ id, email: `${id}@example.test` });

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
    it('還不知道是誰：只回答身分；知道之後才拿得到資料', async () => {
        win.fetch = offline;
        await expect(win.apiFetch('/api/shops')).rejects.toThrow('Failed to fetch');
        expect(await win.apiFetch('/api/me')).toEqual({ user_id: 'u1', email: 'a@example.test', placesEnabled: false });
        signIn('u1');
        expect(await win.apiFetch('/api/shops')).toEqual(DATA.shops);
        expect(doc.getElementById('offline-bar').textContent).toContain('目前離線');
    });
    it('寫入失敗並說清楚原因；編輯用的讀取不拿副本頂替', async () => {
        signIn('u1');
        win.fetch = offline;
        await expect(win.apiFetch('/api/records/cupping', { method: 'POST', body: {} }))
            .rejects.toMatchObject({ userMessage: expect.stringContaining('離線') });
        const api = win.eval('api');
        for (const read of [() => api.getSession('s1', { fresh: true }), () => api.getShopNote('a', { fresh: true }), () => api.getBrewPlan('p', { fresh: true })]) {
            await expect(read()).rejects.toThrow('Failed to fetch');
        }
        expect((await api.getSession('s1')).id).toBe('s1');
    });
    it('副本是別人的、或超過 7 天沒更新，就不用', async () => {
        win.fetch = offline;
        signIn('someone-else');
        await expect(win.apiFetch('/api/shops')).rejects.toThrow('Failed to fetch');
        signIn('u1');
        store.set('/offline-copy', JSON.stringify({ ...COPY, savedAt: Date.now() - 8 * 86_400_000 }));
        await expect(win.apiFetch('/api/shops')).rejects.toThrow('Failed to fetch');
        expect(store.size).toBe(0); // 過期的直接刪掉
    });
    it('店家筆記只有伺服器讀得到時才能編輯', async () => {
        signIn('u1');
        win.fetch = offline;
        expect(await win.loadShopNote('a')).toEqual({ note: DATA.shop_notes[0], readOnly: true });
        win.fetch = async () => json({ id: 'new' });
        expect(await win.loadShopNote('a')).toEqual({ note: { id: 'new' }, readOnly: false });
    });
    it('完成評分沒拿到回應時，不會用副本判斷場次還在評分', async () => {
        signIn('u1');
        win.fetch = offline;
        const form = { id: 's1', closing: 'unsure' };
        await expect(win.sessionStillScoring(form)).rejects.toThrow('Failed to fetch');
        expect(form.closing).toBe('unsure');
    });
});

describe('網路回來', () => {
    const renders = () => { let n = 0; win.renderRoute = () => { n += 1; }; return () => n; };
    const goOffline = async () => { win.fetch = offline; await win.apiFetch('/api/shops'); win.fetch = async () => json({ user_id: 'u1', email: 'x' }); };

    it.each([['#/stats', 1], ['#/plans/p/brew', 0], ['#/plans/new', 0], ['#/session/s1/edit', 0], ['#/new/cupping', 0]])('%s 重畫 %i 次', async (hash, times) => {
        signIn('u1');
        await goOffline();
        win.location.hash = hash;
        const count = renders();
        await win.onBackOnline();
        expect(count()).toBe(times);
        expect(doc.getElementById('offline-bar')).toBeNull();
    });
    it('原本就在線上看的頁面不重畫', async () => {
        signIn('u1');
        const count = renders();
        await win.onBackOnline();
        expect(count()).toBe(0);
    });
    it('連回來時確認身分失敗：下一個成功的請求會再確認一次', async () => {
        win.fetch = offline;
        await win.initAuth();
        win.showOfflineBar(null);
        win.fetch = async path => { if (path === '/api/me') throw new TypeError('flaky'); return json([]); };
        await win.apiFetch('/api/shops');
        await new Promise(r => setTimeout(r, 0));
        win.fetch = async path => json(path === '/api/me' ? { user_id: 'u2', email: 'b' } : []);
        await win.apiFetch('/api/shops');
        await new Promise(r => setTimeout(r, 0));
        expect(win.currentUserId()).toBe('u2');
    });
    it('離線開機後連上：不管同時成功幾個請求，只確認一次、只重畫一次', async () => {
        win.fetch = offline;
        await win.initAuth();
        win.location.hash = '#/stats';
        await new Promise(r => setTimeout(r, 0)); // 換網址自己會重畫一次，先讓它過去
        const count = renders();
        let asked = 0;
        win.fetch = async path => { if (path === '/api/me') { asked += 1; return json({ user_id: 'u1', email: 'x' }); } return json([]); };
        await Promise.all(['/api/shops', '/api/records?type=all', '/api/brew-plans'].map(p => win.apiFetch(p)));
        await new Promise(r => setTimeout(r, 0));
        expect([asked, count()]).toEqual([1, 1]);
    });
    it('身分一直確認不到：不重畫', async () => {
        win.fetch = offline;
        await win.initAuth();
        win.location.hash = '#/stats';
        await new Promise(r => setTimeout(r, 0)); // 換網址自己會重畫一次，先讓它過去
        const count = renders();
        win.fetch = async path => { if (path === '/api/me') throw new TypeError('flaky'); return json([]); };
        for (let i = 0; i < 4; i++) { await win.apiFetch('/api/shops'); await new Promise(r => setTimeout(r, 0)); }
        expect(count()).toBe(0);
    });
    it('身分是從副本來的，連上後換成伺服器認得的人', async () => {
        win.fetch = offline;
        await win.initAuth();
        expect(win.currentUserId()).toBe('u1');
        win.fetch = async path => json(path === '/api/me' ? { user_id: 'u2', email: 'b' } : []);
        await win.apiFetch('/api/shops');
        await new Promise(r => setTimeout(r, 0));
        expect(win.currentUserId()).toBe('u2');
    });
});

describe('存副本', () => {
    const saved = () => (store.has('/offline-copy') ? JSON.parse(store.get('/offline-copy')) : null);
    const serve = owner => { win.fetch = async () => json({ ...DATA, user_id: owner }); };
    it('換人：舊的先刪掉（就算下載失敗也不留著），再存自己的', async () => {
        signIn('u2');
        win.console.warn = () => {};
        win.fetch = offline;
        await win.refreshOfflineCopy();
        expect(saved()).toBeNull();
        serve('u2');
        await win.refreshOfflineCopy();
        expect(saved().user.id).toBe('u2');
    });
    it('伺服器回的是別人的資料（別的分頁換人登入）：不存', async () => {
        signIn('u1');
        store.clear();
        serve('u2');
        await win.refreshOfflineCopy();
        expect(saved()).toBeNull();
    });
    it('存檔後還沒更新就關掉 app：下次開會更新，不管副本多新', async () => {
        signIn('u1');
        serve('u1');
        await win.refreshOfflineCopy();
        expect(saved().savedAt).toBe(SAVED); // 還新，不必更新
        win.fetch = offline;
        await win.apiFetch('/api/records/cupping', { method: 'POST', body: {} }).catch(() => {});
        expect(win.localStorage.getItem('coffee-review:offline-stale')).toBe('1');
        serve('u1');
        await win.refreshOfflineCopy();
        expect(saved().savedAt).toBeGreaterThan(SAVED);
        expect(win.localStorage.getItem('coffee-review:offline-stale')).toBeNull();
    });
    it('登出時正在更新：先刪、等它結束再刪一次', async () => {
        signIn('u1');
        store.clear();
        let finish;
        win.fetch = () => new Promise(r => { finish = () => r(json({ ...DATA, user_id: 'u1' })); });
        win.refreshOfflineCopy();
        await new Promise(r => setTimeout(r, 0));
        const out = win.signOutUser().catch(() => {}); // jsdom 沒有實作換頁
        finish();
        await out;
        expect(store.size).toBe(0);
    });
    it('登入過期就刪掉', async () => {
        win.sessionStorage.setItem('coffee-review:auth-reloaded', '1');
        win.fetch = async () => ({ ok: false, status: 401, type: 'basic' });
        await win.apiFetch('/api/shops').catch(() => {});
        expect(store.size).toBe(0);
    });
});
