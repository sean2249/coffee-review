import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// service worker 的 VERSION 沒跟著 app shell 一起加，部署後第一次開仍可能是
// 新的 index.html 配舊的 app.js（#179 的審查把 v29 補成 v30）。#189 又改了
// app.js，sw.js 停在 v40。雜湊鎖住 APP_SHELL 裡的本機檔：內容一變，測試就失敗，
// 並把該寫進 sw.js 的新值印出來。

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SW = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');

function shellRev(files) {
    const hash = createHash('sha256');
    for (const rel of files) {
        hash.update(rel);
        hash.update(fs.readFileSync(path.join(root, 'public', rel.replace(/^\.\//, ''))));
    }
    return hash.digest('hex').slice(0, 12);
}

describe('service worker 的 app shell 修訂', () => {
    it('APP_SHELL 的本機檔一變，VERSION 的尾巴就要換成新雜湊', () => {
        const block = SW.match(/const APP_SHELL = \[([\s\S]*?)\];/);
        expect(block, 'public/sw.js 要有 const APP_SHELL = [...]').toBeTruthy();
        const local = [...block[1].matchAll(/'([^']+)'/g)]
            .map(m => m[1])
            .filter(u => u.startsWith('./') && u !== './');
        expect(local.length).toBeGreaterThan(0);

        const rev = shellRev(local);
        const how = `app shell 變了（現在是 ${rev}）。到 public/sw.js 把 VERSION 改成 'v<數字>-${rev}'。尾巴必須是這個雜湊，舊的 precache 才會被清掉。`;
        const marked = SW.match(/const VERSION = 'v(\d+)-([0-9a-f]{12})'/);
        expect(marked, how).toBeTruthy();
        expect(marked[2], how).toBe(rev);
    });
});
