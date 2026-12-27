import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApp } from './load-app.js';

// Bootstrap 與圖示放在 public/vendor/（scripts/vendor.mjs 產生）。以前從 jsDelivr 載入，
// CDN 連不上時整個版面會垮。
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const source = read('public/app.js') + read('public/index.html');

describe('vendor/', () => {
    it('用到的圖示都在 icons.css 裡', () => {
        const css = read('public/vendor/icons.css');
        const used = new Set(source.match(/\bbi-[a-z0-9]+(?:-[a-z0-9]+)*/g));
        const missing = [...used].filter(name => !css.includes(`.${name}::before`));
        expect(missing, '跑一次 npm run vendor').toEqual([]);
    });

    it('頁面與 service worker 不連外部網站的程式、樣式與字型', () => {
        expect(read('public/index.html')).not.toMatch(/(?:src|href)="https?:/);
        expect(read('public/sw.js')).not.toMatch(/'https?:/);
    });

    it('APP_SHELL 列的檔案都存在（少一個，離線就缺一塊）', () => {
        const files = [...read('public/sw.js').match(/APP_SHELL = \[([\s\S]*?)\]/)[1].matchAll(/'\.\/([^']+)'/g)].map(m => m[1]);
        expect(files).toContain('vendor/icons.woff2');
        expect(files.filter(f => !fs.existsSync(path.join(root, 'public', f)))).toEqual([]);
    });
});

describe('卡片收合', () => {
    it('點標題展開、再點收起，aria-expanded 跟著變', async () => {
        const { window: win } = await loadApp({
            bodyHtml: '<main id="app"></main><button type="button" class="collapsed" data-collapse-toggle="x" aria-expanded="false"><i></i></button><div id="x" class="collapse"></div>',
        });
        const btn = win.document.querySelector('button');
        const body = win.document.getElementById('x');
        win.onCollapseToggleClick({ target: btn.querySelector('i') });
        expect([body.classList.contains('show'), btn.classList.contains('collapsed'), btn.getAttribute('aria-expanded')]).toEqual([true, false, 'true']);
        win.onCollapseToggleClick({ target: btn });
        expect([body.classList.contains('show'), btn.classList.contains('collapsed'), btn.getAttribute('aria-expanded')]).toEqual([false, true, 'false']);
    });
});
