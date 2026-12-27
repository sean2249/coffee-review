import { describe, it } from 'vitest';
import { RuleTester } from 'eslint';
import rule from '../eslint-rules/guard-after-await.js';

RuleTester.describe = describe;
RuleTester.it = it;

const bad = code => ({ code, errors: [{ messageId: 'unguarded' }] });

new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'script' } }).run('guard-after-await', rule, {
    valid: [
        'async function f() { navigate("/x"); await save(); }',
        'async function f() { await save(); if (!isCurrent()) return; navigate("/x"); }',
        'async function f() { await save(); if (isCurrent()) navigate("/x"); }',
        'async function f() { await save(); if (state.currentForm === form) navigate("/x"); }',
        'async function f() { try { await save(); } catch (e) { if (!isCurrent()) return; root.innerHTML = ""; } }',
        'async function f() { const s = ++reqSeq; await save(); if (s !== reqSeq) return; root.innerHTML = ""; }',
        'async function f() { await save(); btn.addEventListener("click", () => navigate("/x")); }',
        'function f() { navigate("/x"); }',
    ],
    invalid: [
        bad('async function f() { await save(); navigate("/x"); }'),
        bad('async function f() { const x = await load(); root.innerHTML = x; }'),
        bad('const f = async () => { try { await save(); renderRoute(); } catch {} };'),
        bad('async function f() { try { await save(); } catch { root.innerHTML = "失敗"; } }'),
        // 確認之後又等了一次，要再確認
        bad('async function f() { await a(); if (!isCurrent()) return; await b(); navigate("/x"); }'),
        bad('async function f() { if (x) await a(); renderRoute(); }'),
    ],
});
