import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 沒寫 type 的 <button> 預設是 submit。杯測場次的表單裡，這種按鈕一點就送出整場
// （public/index.html 的 #tpl-session-form、docs/agents/architecture.md）。
// 註解擋不住：後來長在 app.js 字串裡的按鈕又漏了 type。

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function bareButtons(source) {
    // 先拿掉行註解。`/api/places/*` 這類字樣裡的 /* 不是區塊註解，
    // 若先切區塊註解會從這裡一直吃到檔案後面的第一個 */。
    const code = source
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')
        .replace(/\/\*[\s\S]*?\*\//g, '');
    return [...code.matchAll(/<button\b[^>]*>/g)]
        .map(m => m[0].replace(/\s+/g, ' '))
        .filter(tag => !/\btype\s*=/.test(tag));
}

describe('按鈕都要寫 type', () => {
    it('抓得到表單裡漏掉 type 的按鈕', () => {
        const sample = '<form><button class="btn" id="cup-code-random">隨機產生</button></form>';
        expect(bareButtons(sample)).toEqual(['<button class="btn" id="cup-code-random">']);
        expect(bareButtons('<button type="button" id="ok">')).toEqual([]);
        expect(bareButtons('<button type="submit" id="f-save">')).toEqual([]);
        // 註解裡提到 <button> 不算。
        expect(bareButtons('// Options are real <button>s\n<button type="button">')).toEqual([]);
    });

    it.each(['public/app.js', 'public/index.html'])('%s 的 <button> 都有 type', file => {
        const bare = bareButtons(fs.readFileSync(path.join(root, file), 'utf8'));
        expect(bare, '加上 type="button"（要送出表單才用 type="submit"）。沒寫 type 的按鈕在 <form> 裡一點就送出整張表單。').toEqual([]);
    });
});
