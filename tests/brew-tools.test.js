import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

let win, doc;
beforeEach(async () => { ({ window: win, document: doc } = await loadApp()); });

const PLAN = {
    id: 'p1', name: '測試計劃', dripper: 'V60', grind: '中', dose_g: 15, water_temp: 92,
    steps: [{ type: 'pour', seconds: 30, water_g: 45, bloom: true }, { type: 'pour', seconds: 30, water_g: 105 }, { type: 'wait', seconds: 60 }],
};

describe('計時', () => {
    it('每個時間點在哪一步、還剩幾秒；剛好到下一步的那一秒算下一步', () => {
        const b = win.planBlocks(PLAN.steps);
        expect([0, 29.9, 30, 119.9, 120].map(t => { const m = win.brewMoment(b, t); return [m.index, m.remaining, m.done]; }))
            .toEqual([[0, 30, false], [0, 1, false], [1, 30, false], [2, 1, false], [3, 0, true]]);
    });

    it('碼表用時間戳算：中間沒有任何更新（鎖屏）也對；暫停的時間不算', () => {
        let now = 1000;
        const w = win.createStopwatch(() => now);
        w.start(); now += 65_000;
        expect(w.seconds()).toBe(65);
        w.pause(); now += 500_000;
        expect(w.seconds()).toBe(65);
        w.start(); w.start(); now += 5_000;
        expect(w.seconds()).toBe(70);
        w.reset();
        expect([w.seconds(), w.running]).toEqual([0, false]);
    });

    it('開始 → 換步驟提醒一次 → 完成後可以記下這一杯；離開頁面就停', () => {
        let now = 0, cues = 0, closed = 0;
        const root = doc.createElement('div');
        doc.body.append(root);
        const { tick, dispose } = win.mountBrewTimer(root, PLAN,
            { now: () => now, cue: { unlock() {}, play() { cues += 1; }, close() { closed += 1; } } });
        const text = sel => root.querySelector(sel).textContent.trim();
        expect(text('.brew-timer-step')).toBe('悶蒸，注到 45 g');
        expect(root.querySelector('#brew-done').hidden).toBe(true);
        root.querySelector('#brew-toggle').click();
        now = 31_000; tick(); tick();
        expect(text('.brew-timer-step')).toBe('注到 150 g');
        expect(cues).toBe(1);
        now = 125_000; tick();
        expect(text('.brew-timer-step')).toBe('完成');
        // 還在滴：要自己按停，記下的才是實際時間
        expect(root.querySelector('#brew-done').hidden).toBe(true);
        now = 130_000;
        root.querySelector('#brew-toggle').click();
        now = 500_000; tick();
        expect(root.querySelector('#brew-done').getAttribute('href')).toBe('#/new/cupping?plan=p1&time=130');
        dispose();
        expect(closed).toBe(1);
    });

    it('切到背景再回來，螢幕常亮會重新要一次', async () => {
        const locks = [];
        Object.defineProperty(win.navigator, 'wakeLock', { configurable: true, value: { request: async () => {
            const lock = { released: false, release() { this.released = true; } };
            locks.push(lock);
            return lock;
        } } });
        Object.defineProperty(doc, 'visibilityState', { configurable: true, value: 'visible' });
        const root = doc.createElement('div');
        doc.body.append(root);
        const { dispose } = win.mountBrewTimer(root, PLAN, { now: () => 0, cue: { unlock() {}, play() {}, close() {} } });
        root.querySelector('#brew-toggle').click();
        await new Promise(r => setTimeout(r, 0));
        locks[0].released = true; // 系統在背景時放掉
        doc.dispatchEvent(new win.Event('visibilitychange'));
        await new Promise(r => setTimeout(r, 0));
        expect(locks.map(l => l.released)).toEqual([true, false]);
        dispose();
        expect(locks.every(l => l.released)).toBe(true);
    });

    it('暫停後離開頁面也會收掉聲音；忘了按停會自動停', async () => {
        let now = 0;
        const root = doc.createElement('div');
        doc.body.append(root);
        const { tick } = win.mountBrewTimer(root, PLAN, { now: () => now, cue: { unlock() {}, play() {}, close() {} } });
        root.querySelector('#brew-toggle').click();
        now = 800_000; tick();
        expect(root.querySelector('#brew-toggle').textContent).toBe('繼續');
        let cleaned = 0;
        win.eval('routeCleanup = null');
        win.countCleanup = () => { cleaned += 1; };
        win.eval('routeCleanup = countCleanup');
        await win.renderRoute();
        await win.renderRoute();
        expect(cleaned).toBe(1);
    });
});

describe('我的豆子', () => {
    it('大小寫、多餘空白算同一支；杯測的杯也算；沒有豆名的不列', () => {
        const beans = win.summarizeBeans([
            { _type: 'cupping', id: 'a', bean_name: 'Kenya  AA', coe_total: 84, created_at: '2026-01-01' },
            { _type: 'tasting', id: 'b', bean_name: ' kenya aa ', coe_total: 90, created_at: '2026-01-03', origin: '肯亞' },
            { _type: 'session', id: 's', session_date: '2026-01-02', cups: [{ id: 'k', code: '1', bean_name: 'KENYA AA', coe_total: null }] },
            { _type: 'cupping', id: 'c', bean_name: '', created_at: '2026-01-04' },
        ]);
        expect(beans).toHaveLength(1);
        expect(beans[0].rows.map(r => r.id)).toEqual(['b', 'k', 'a']);
        expect([beans[0].avgScore, beans[0].best.id, beans[0].info]).toEqual([87, 'b', '肯亞']);
    });
});

it('口味偏好：不到 3 筆的不列、未評分的不算', () => {
    const r = (origin, coe_total) => ({ origin, coe_total });
    const out = win.tastePreferences([r('肯亞', 88), r('肯亞', 90), r('肯亞', 86), r('肯亞', null), r('巴西', 95), r('巴西', 95), r('', 80)], 'origin');
    expect(out.rows.map(g => [g.label, g.avg, g.count])).toEqual([['肯亞', 88, 3]]);
    expect(out.few).toBe(1);
});

describe('CSV', () => {
    it.each([
        ['=1+1', "'=1+1"], ['@x', "'@x"], ['+a', "'+a"], ['-a', "'-a"], ['a,b', '"a,b"'], ['a"b', '"a""b"'], ['a\nb', '"a\nb"'],
        [-1, '-1'], [null, ''], [0, '0'], ['=a,b', '"\'=a,b"'],
    ])('%j → %j', (input, out) => expect(win.csvCell(input)).toBe(out));

    it('杯測每一杯一列，欄數一致，BOM 開頭', () => {
        const csv = win.exportCsv({
            shops: [{ id: 's1', name: '店' }], tasting_records: [],
            cupping_records: [{ id: 'c', bean_name: '豆', shop_id: 's1', coe_total: 85, created_at: '2026-01-01T00:00:00Z', schema_version: 4 }],
            cupping_sessions: [{ id: 'x', title: '場', session_date: '2026-01-02' }],
            cupping_session_cups: [{ id: 'k1', session_id: 'x', code: '1' }, { id: 'k2', session_id: 'x', code: '2' }],
        });
        expect(csv.charCodeAt(0)).toBe(0xfeff);
        const lines = csv.trim().split('\r\n');
        expect(lines).toHaveLength(4);
        expect(new Set(lines.map(l => l.split(',').length)).size).toBe(1);
        expect(lines[3]).toContain('店,豆');
    });
});
