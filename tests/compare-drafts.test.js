import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';
import { newEvaluations } from './fixtures/rows.js';

let win, doc;
beforeEach(async () => { ({ window: win, document: doc } = await loadApp()); });

const ZERO = { aroma: 0, flavor: 0, cleanness: 0, acidity: 0, sweetness: 0, mouthfeel: 0, aftertaste: 0, balance: 0 };
const rec = (scores, extra = {}) => ({ id: 'x', _type: 'cupping', schema_version: 4, coe_total: 85, evaluations: newEvaluations({ ...ZERO, ...scores }), observation: {}, ...extra });
const withFlavors = (r, names) => { r.evaluations.flavor.flavors = names.map(n => `flavor_flavorList__l1-floral__l2-${n}`); return r; };

describe('比較兩筆', () => {
    it('差 1 分以上才標較高的那邊；一邊沒判斷就不比', () => {
        const d = win.compareRecordPair(rec({ flavor: 1, acidity: 0.5, sweetness: -1, balance: null }), rec({ flavor: 0, acidity: 0, sweetness: 0 }));
        const higher = Object.fromEntries(d.scores.map(s => [s.label, s.higher]));
        expect(higher).toMatchObject({ '風味': 'a', '酸 / 鹹': null, '甜 / 苦': 'b', '平衡 / 和諧': null });
    });
    it('風味依名稱分成都有、只有一邊', () => {
        const d = win.compareRecordPair(withFlavors(rec({}), ['茉莉', '玫瑰']), withFlavors(rec({}), ['茉莉', '桂花']));
        expect(d.flavors).toEqual({ both: ['茉莉'], a: ['玫瑰'], b: ['桂花'] });
    });
    it('沖煮參數只在兩筆都是沖煮時列，兩邊都空的那列不列', () => {
        const a = rec({}, { method: 'V60', grind: '細' });
        expect(win.compareRecordPair(a, rec({}, { method: 'Origami' })).brewing.map(r => [r.label, r.a, r.b]))
            .toEqual([['方法', 'V60', 'Origami'], ['研磨度', '細', '—']]);
        expect(win.compareRecordPair(a, { ...rec({}), _type: 'tasting', schema_version: 6 }).brewing).toEqual([]);
    });
    it('疊圖共用同一組刻度：其中一筆分數很高時，另一筆不會被放大', () => {
        const pts = (html, side) => html.match(new RegExp(`is-${side}" points="([^"]+)"`))[1].split(' ')[0].split(',').map(Number);
        const html = win.compareRadarMarkup(rec({ aroma: 6 }), rec({ aroma: 0 }));
        const [, ya] = pts(html, 'a'), [, yb] = pts(html, 'b');
        expect(ya).toBeCloseTo(34, 0);       // 外圈
        expect(yb).toBeCloseTo(122 - 88 / 4, 0); // (0 − −2) / (6 − −2)
    });
    it('標題裡的 HTML 不會變成元素', () => {
        const box = doc.createElement('div');
        box.innerHTML = win.compareMarkup(rec({}, { bean_name: '<img id=x1>' }), rec({}));
        expect(box.querySelector('#x1')).toBeNull();
    });
});

it.each([[null, '未評分', ''], [82.7, 'D 82.7', 't-d'], [82.97, 'C 83.0', 't-c'], [85.8, 'C 85.8', 't-c']])('店家平均 %s → %s', (avg, text, cls) => {
    const box = doc.createElement('div');
    box.innerHTML = win.shopAverageMarkup(avg);
    expect(box.textContent).toBe(text);
    if (cls) expect(box.firstChild.classList.contains(cls)).toBe(true);
});

describe('表單暫存', () => {
    const KEY = 'coffee-review:unsaved:cupping';
    it('別人的、壞掉的暫存都不拿出來', () => {
        win.setSessionUser({ id: 'u1' });
        win.localStorage.setItem(KEY, JSON.stringify({ userId: 'u2', savedAt: 1, payload: {} }));
        expect(win.readFormDraft('cupping')).toBeNull();
        win.localStorage.setItem(KEY, '{壞');
        expect(win.readFormDraft('cupping')).toBeNull();
        win.localStorage.setItem(KEY, JSON.stringify({ userId: 'u1', savedAt: 1, payload: { bean_name: '豆' } }));
        expect(win.readFormDraft('cupping').payload.bean_name).toBe('豆');
    });
});
