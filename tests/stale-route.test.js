import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApp } from './load-app.js';

// 非同步 view 在 await 期間使用者可能已換頁。比對 location.hash 擋不住
// A → B → A（回來時 hash 又一樣，過期回應仍蓋掉新畫面，# 杯測詳細頁）。
// captureRoute() 記的是 renderRoute 的世代，重入同一個 hash 也分得出先後。
const here = path.dirname(fileURLToPath(import.meta.url));
const INDEX = fs.readFileSync(path.join(here, '..', 'public', 'index.html'), 'utf8');
const TEMPLATES = INDEX.match(/<template[\s\S]*?<\/template>/g).join('');

function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

const tick = () => new Promise(r => setTimeout(r, 0));

async function setup() {
    const { window: win, document: doc } = await loadApp({
        bodyHtml: `<main id="app"></main>${TEMPLATES}`,
    });
    win.setSessionUser({ id: 'u1', email: 'u@example.com' });
    const reasons = [];
    win.addEventListener('unhandledrejection', ev => {
        reasons.push(ev.reason);
    });
    win.console.error = () => {};
    return { win, root: doc.getElementById('app'), reasons };
}

async function go(win, hash) {
    win.location.hash = hash;
    await tick();
}

describe('非同步 view 換頁後不覆寫 #app', () => {
    it('記錄詳細頁：讀取期間換頁，回應晚回來不覆寫新畫面', async () => {
        const { win, root } = await setup();
        const rec = deferred();
        win.apiFetch = p => (p.startsWith('/api/records/') ? rec.promise : Promise.resolve([]));

        await go(win, '#/cupping/r1');
        await go(win, '#/nope');
        expect(root.textContent).toContain('找不到頁面');

        rec.resolve({
            id: 'r1', bean_name: '遲來的豆子', schema_version: 4, coe_total: 84,
            evaluations: {}, observation: {},
        });
        await tick();
        expect(root.textContent).toContain('找不到頁面');
        expect(root.textContent).not.toContain('遲來的豆子');
    });

    it('記錄詳細頁：讀取期間換頁，失敗晚回來也不覆寫新畫面', async () => {
        const { win, root } = await setup();
        const rec = deferred();
        win.apiFetch = p => (p.startsWith('/api/records/') ? rec.promise : Promise.resolve([]));

        await go(win, '#/cupping/r1');
        await go(win, '#/nope');
        rec.reject(new Error('network down'));
        await tick();
        expect(root.textContent).toContain('找不到頁面');
        expect(root.textContent).not.toContain('讀取失敗');
    });

    it('店家詳細頁：讀取期間換頁，回應晚回來不覆寫新畫面', async () => {
        const { win, root } = await setup();
        const shop = deferred();
        win.apiFetch = p => {
            if (p === '/api/shops/s1') return shop.promise;
            if (p === '/api/shops/s1/note') return Promise.resolve(null);
            return Promise.resolve([]);
        };

        await go(win, '#/shops/s1');
        await go(win, '#/nope');
        expect(root.textContent).toContain('找不到頁面');

        shop.resolve({
            id: 's1', name: '遲來的咖啡廳', google_place_id: null,
            google_data_fetched_at: new Date().toISOString(),
        });
        await tick();
        expect(root.textContent).toContain('找不到頁面');
        expect(root.textContent).not.toContain('遲來的咖啡廳');
    });

    it('店家詳細頁：讀取期間換頁，失敗晚回來也不覆寫新畫面', async () => {
        const { win, root } = await setup();
        const shop = deferred();
        win.apiFetch = p => (p === '/api/shops/s1' ? shop.promise : Promise.resolve([]));

        await go(win, '#/shops/s1');
        await go(win, '#/nope');
        shop.reject(new Error('boom'));
        await tick();
        expect(root.textContent).toContain('找不到頁面');
        expect(root.textContent).not.toContain('讀取失敗');
    });

    it('店家列表：讀取期間換頁，回應晚回來不丟錯、不覆寫新畫面', async () => {
        const { win, root } = await setup();
        const shops = deferred();
        const logged = [];
        win.console.error = (...a) => logged.push(a);
        win.apiFetch = p => (p === '/api/shops' ? shops.promise : Promise.resolve([]));

        await go(win, '#/shops');
        await go(win, '#/nope');
        shops.resolve([{ id: 's1', name: '甲店' }]);
        await tick();
        expect(root.textContent).toContain('找不到頁面');
        expect(logged).toEqual([]);
    });

    it('沖煮表單：店家清單回來時人已離開，不再初始化已卸載的表單', async () => {
        const { win, root, reasons } = await setup();
        const shops = deferred();
        win.apiFetch = p => (p === '/api/shops' ? shops.promise : Promise.resolve([]));

        await go(win, '#/new/cupping');
        await go(win, '#/nope');
        expect(root.textContent).toContain('找不到頁面');

        shops.resolve([]);
        await tick();
        await tick();
        expect(root.textContent).toContain('找不到頁面');
        expect(reasons).toEqual([]);
    });

    it('A → B → A 重入同一個網址：較早的慢回應不能蓋掉較新的畫面', async () => {
        const { win, root } = await setup();
        const first = deferred();
        const second = deferred();
        let count = 0;
        win.apiFetch = p => {
            if (p === '/api/sessions/s1') return (++count === 1 ? first.promise : second.promise);
            return Promise.resolve([]);
        };

        await go(win, '#/session/s1');
        await go(win, '#/nope');
        await go(win, '#/session/s1');

        second.resolve({ id: 's1', title: '新版場次', cups: [] });
        await tick();
        await tick();
        expect(root.textContent).toContain('新版場次');

        first.resolve({ id: 's1', title: '過期舊版場次', cups: [] });
        await tick();
        await tick();
        expect(root.textContent).toContain('新版場次');
        expect(root.textContent).not.toContain('過期舊版場次');
    });
});
