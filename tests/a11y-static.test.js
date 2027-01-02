import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApp } from './load-app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

it.each(['public/app.js', 'public/index.html'])('%s 的圖示不是藏起來，就是有名稱', file => {
    const icons = fs.readFileSync(path.join(root, file), 'utf8').match(/<i (?:[^>$]|\$\{[^}]*\})*>/g);
    expect(icons.length).toBeGreaterThan(10);
    const bad = icons.filter(t => !t.includes('aria-hidden="true"') && !(t.includes('role="img"') && t.includes('aria-label=')));
    expect(bad).toEqual([]);
});

describe('換頁', () => {
    let win, doc;
    beforeEach(async () => {
        ({ window: win, document: doc } = await loadApp({ bodyHtml: '<h1 id="page-title" tabindex="-1"></h1><main id="app"></main>' }));
    });

    it.each([
        ['#/records', '記錄'], ['#/new', '新增記錄'], ['#/new/tasting', '新增品鑑'], ['#/cupping/x', '沖煮內容'], ['#/session/x/edit', '編輯杯測'],
        ['#/plans', '沖煮計劃'], ['#/plans/new', '新增計劃'], ['#/plans/x/brew', '沖煮計時'], ['#/shops/x', '店家內容'], ['#/beans', '我的豆子'], ['#/zzz', '找不到頁面'],
    ])('%s 的標題是「%s」', async (hash, title) => {
        win.location.hash = hash;
        win.announceRoute(win.parseHash().parts);
        expect(doc.title).toBe(`${title} · 咖啡記錄`);
        expect(doc.getElementById('page-title').textContent).toBe(title);
    });

    it('換到別頁時焦點移到標題；同一頁重畫不搶焦點', () => {
        const heading = doc.getElementById('page-title');
        win.location.hash = '#/me';
        win.announceRoute(['me']);
        heading.blur();
        win.announceRoute(['me']);
        expect(doc.activeElement).not.toBe(heading);
        win.location.hash = '#/me?q=x'; // 只是篩選參數變了
        win.announceRoute(['me']);
        expect(doc.activeElement).not.toBe(heading);
        win.location.hash = '#/shops';
        win.announceRoute(['shops']);
        expect(doc.activeElement).toBe(heading);
    });
});
