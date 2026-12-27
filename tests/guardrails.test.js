import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 過去的 PR 反覆出現的錯，寫成檢查，不靠人（或 agent）記得。每一條都註明是哪一種錯。

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const list = (dir, ext) => fs.readdirSync(path.join(root, dir), { recursive: true })
    .map(f => path.posix.join(dir, String(f).replaceAll('\\', '/'))).filter(f => f.endsWith(ext));
// 失敗時直接列出是哪幾項
const expectNone = items => expect(items, items.join('\n')).toHaveLength(0);
const worker = list('src/worker', '.ts').filter(f => !f.endsWith('.d.ts'));

describe('使用者之間的隔離', () => {
    const OWNED = ['cupping_records', 'tasting_records', 'cupping_sessions', 'cupping_session_cups', 'shop_notes', 'brew_plans', '\\$\\{table\\}'];
    // 只查擁有者是誰，拿來判斷要不要回 404。
    const ALLOWED = ['select user_id from cupping_sessions where id = ?1'];
    const statements = source => [...source.matchAll(/(['`])((?:select|update|delete)\b[\s\S]*?)\1/g)].map(m => m[2]);
    const unscoped = source => statements(source).filter(sql =>
        new RegExp(`\\b(?:from|update)\\s+(?:${OWNED.join('|')})\\b|\\$\\{table\\}`).test(sql)
        && !/user_id = \?/.test(sql) && !ALLOWED.includes(sql));

    it('抓得到漏掉 user_id 的查詢', () => {
        expect(unscoped("db.prepare('select * from cupping_records where id = ?1')")).toHaveLength(1);
        expect(unscoped('db.prepare(`delete from ${table} where id = ?1`)')).toHaveLength(1);
        expect(unscoped("db.prepare('select * from shops order by name')")).toHaveLength(0);
    });

    it.each(worker)('%s：有擁有者的表，每個查詢都帶 user_id', file => {
        const source = read(file).replace(/update \$\{table\} set[^`]*/, ''); // updateStatement 由型別要求 user_id
        expectNone(unscoped(source));
    });
});

describe('資料庫', () => {
    it('trigger 不在 migrations/（D1 的 migrations apply 解析不了），三個套用的地方都指到同一個檔案', () => {
        for (const file of list('migrations', '.sql')) expect(read(file).replace(/--.*$/gm, ''), file).not.toMatch(/create\s+trigger/i);
        for (const file of ['package.json', 'vitest.config.ts', '.github/workflows/deploy.yml']) expect(read(file), file).toContain('schema/triggers.sql');
    });
});

describe('對外的入口', () => {
    it('workers.dev 關著，沒有不用登入的 API', () => {
        expect(read('wrangler.jsonc')).toMatch(/"workers_dev": false/);
        expect(read('src/worker/index.ts')).toMatch(/app\.use\('\/api\/\*', [^)]*requireAccess, withUser\)/);
        for (const file of worker) {
            for (const [, route] of read(file).matchAll(/\b(?:app|routes)\.(?:get|post|put|patch|delete)\('([^']+)'/g)) expect(route, file).toMatch(/^\/api\//);
        }
    });
});

describe('日期', () => {
    it('不把 UTC 時間戳直接切成日期（台灣早上 8 點前會變前一天）', () => {
        expect(read('public/app.js').match(/(?:created_at|updated_at|toISOString\(\)|recordDateIso\([^)]*\))[^\n;]*\.slice\(0, (?:7|10)\)/g)).toBeNull();
    });
});

describe('樣式', () => {
    const css = read('public/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const markup = read('public/app.js') + read('public/index.html');

    it('顏色只寫在 :root 的 token；元件裡寫死的色碼，深色主題換不到', () => {
        const outside = css.replace(/:root(?:\[[^\]]*\])?\s*\{[^}]*\}/g, '');
        expectNone(outside.split('\n').filter(l => /#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(l)).map(l => l.trim()));
    });

    it('每個 class 都有人用（改名或刪掉元件後，樣式不會留著）', () => {
        // 由程式組出來的名稱
        const composed = [/^type-/, /^t-(?:f|d|c|b|a|s|ss)$/, /^bp-bar-/, /^bp-(?:rail|node|block|step)-/, /^is-[ab]$/];
        const names = [...new Set([...css.matchAll(/\.(-?[a-zA-Z_][\w-]*)(?![^{]*\})/g)].map(m => m[1]))];
        const unused = names.filter(n => !composed.some(re => re.test(n)) && !new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(markup));
        expectNone(unused);
    });
});

describe('註解與文件跟著程式走', () => {
    it.each([...list('public', '.js').filter(f => !f.includes('vendor')), ...list('src', '.ts'), ...list('src', '.js')])('%s 不提已經移除的系統', file => {
        const hits = read(file).split('\n').filter(l => /Supabase|PostgREST|\bRLS\b|\bcoffee\.(?:shops|shop_notes|records)/.test(l));
        expectNone(hits);
    });

    it('agent 文件用反引號寫的函式與常數名稱都還在', () => {
        const code = [...list('public', '.js').filter(f => !f.includes('vendor')), 'public/index.html', 'public/styles.css', ...list('src', '.ts'), ...list('src', '.js'),
            ...list('tests', '.js'), ...list('test', '.ts'), ...list('scripts', '.mjs'), ...list('migrations', '.sql'), ...list('eslint-rules', '.js'),
            'eslint.config.js', 'wrangler.jsonc', 'package.json', 'vitest.config.ts'].map(read).join('\n');
        const missing = ['CLAUDE.md', 'CODING_STANDARDS.md', ...list('docs/agents', '.md')].flatMap(file =>
            [...read(file).matchAll(/`([a-z]+[A-Z]\w*|[A-Z][A-Z0-9]+_[A-Z0-9_]+)(?:\([^`]*\))?`/g)].map(m => m[1])
                .filter(name => !new RegExp(`\\b${name}\\b`).test(code)).map(name => `${file}: ${name}`));
        expectNone(missing);
    });
});
