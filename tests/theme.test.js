import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { loadApp } from './load-app.js';

const THEME = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'theme.js'), 'utf8');

function load({ saved, systemDark = false, storageThrows = false } = {}) {
    const dom = new JSDOM('<!doctype html><html><head><meta name="theme-color" content="x"></head></html>',
        { url: 'http://localhost/', runScripts: 'outside-only' });
    const win = dom.window;
    const listeners = [];
    const media = { matches: systemDark, addEventListener: (_, fn) => listeners.push(fn) };
    win.matchMedia = () => media;
    if (saved !== undefined) win.localStorage.setItem('coffee-review:theme', saved);
    if (storageThrows) Object.defineProperty(win, 'localStorage', { get() { throw new Error('blocked'); } });
    vm.runInContext(THEME, dom.getInternalVMContext());
    const html = win.document.documentElement;
    return {
        win,
        shown: () => [html.dataset.theme, html.dataset.bsTheme],
        bar: () => win.document.querySelector('meta').content,
        switchSystem: dark => { media.matches = dark; listeners.forEach(fn => fn()); },
    };
}

describe('theme.js', () => {
    it.each([
        ['沒存過、系統淺色', {}, 'light'],
        ['沒存過、系統深色', { systemDark: true }, 'dark'],
        ['手動淺色蓋過系統深色', { saved: 'light', systemDark: true }, 'light'],
        ['手動深色蓋過系統淺色', { saved: 'dark' }, 'dark'],
        ['存了看不懂的值 → 自動', { saved: 'purple', systemDark: true }, 'dark'],
        ['localStorage 不能用 → 自動', { storageThrows: true, systemDark: true }, 'dark'],
    ])('%s → %s', (_, opts, expected) => {
        expect(load(opts).shown()).toEqual([expected, expected]);
    });

    it('自動時系統切換會跟著變，手動時不會', () => {
        const auto = load();
        auto.switchSystem(true);
        expect(auto.shown()[0]).toBe('dark');
        const manual = load({ saved: 'light' });
        manual.switchSystem(true);
        expect(manual.shown()[0]).toBe('light');
    });

    it('切換後立刻套用、存起來，狀態列顏色也換', () => {
        const t = load();
        const before = t.bar();
        t.win.coffeeTheme.set('dark');
        expect(t.shown()[0]).toBe('dark');
        expect(t.bar()).not.toBe(before);
        expect(t.win.localStorage.getItem('coffee-review:theme')).toBe('dark');
    });
});

it('風味色塊上的字，每一種風味顏色對比都 ≥ 4.5', async () => {
    const { window: win } = await loadApp();
    const colors = win.eval('flavors').flatMap(f => [f.color, ...(f.sub || []).map(s => s.color)]).filter(Boolean);
    const lum = hex => {
        const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    for (const color of colors) {
        const [a, b] = [lum(color), lum(win.flavorTextColor(color))].sort((x, y) => y - x);
        expect((a + 0.05) / (b + 0.05), color).toBeGreaterThanOrEqual(4.5);
    }
});

it('設定頁的外觀切換：標出目前的選擇，按了就換', async () => {
    const { window: win, document: doc } = await loadApp();
    win.setSessionUser({ id: 'u1', email: 'a@example.test' });
    let pref = 'auto';
    win.coffeeTheme = { get: () => pref, set: v => { pref = v; } };
    win.viewAccount(doc.getElementById('app'));
    const pressed = () => [...doc.querySelectorAll('[data-theme-pref][aria-pressed="true"]')].map(b => b.dataset.themePref);
    expect(pressed()).toEqual(['auto']);
    doc.querySelector('[data-theme-pref="dark"]').click();
    expect(pref).toBe('dark');
    expect(pressed()).toEqual(['dark']);
});
