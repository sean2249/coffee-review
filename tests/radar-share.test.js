import { describe, it, expect, beforeAll } from 'vitest';
import { loadApp } from './load-app.js';
import { newEvaluations } from './fixtures/rows.js';

let win;
beforeAll(async () => { ({ window: win } = await loadApp()); });

const EVEN = { aroma: 0, flavor: 0, cleanness: 0, acidity: 0, sweetness: 0, mouthfeel: 0, aftertaste: 0, balance: 0 };
const record = (scores, extra = {}) => ({ schema_version: 4, coe_total: 85, evaluations: newEvaluations({ ...EVEN, ...scores }), observation: {}, ...extra });
const dist = (p, c) => Math.hypot(p.x - c.cx, p.y - c.cy);

describe('雷達圖', () => {
    const c = { cx: 0, cy: 0, radius: 90 };
    it('最高分在外圈、−1 離中心還有一段，第一軸（香氣）朝正上方', () => {
        const g = win.radarGeometry({ ...EVEN, aroma: 2, flavor: -1 }, c);
        expect(dist(g.shape[0], c)).toBeCloseTo(90);
        expect(g.shape[0].x).toBeCloseTo(0);
        expect(g.shape[0].y).toBeCloseTo(-90);
        expect(dist(g.shape[1], c)).toBeCloseTo(22.5);
        expect(dist(g.shape[2], c)).toBeCloseTo(45); // 0 分 = 一半
    });
    it('分數超過 2 就放大刻度，不會畫出外圈', () => {
        const g = win.radarGeometry({ ...EVEN, flavor: 4.5 }, c);
        g.shape.forEach(p => expect(dist(p, c)).toBeLessThanOrEqual(90.001));
        expect(g.rings.at(-1).value).toBe(5);
    });
    it('有一項沒判斷就不畫', () => {
        expect(win.radarGeometry({ ...EVEN, balance: null }, c)).toBeNull();
        expect(win.radarMarkup('cupping', { schema_version: 4, evaluations: {} })).toBe('');
    });
    it('舊制紀錄用換算後的分數畫；每一項的分數寫在 aria-label', () => {
        const old = { schema_version: 3, coe_total: 84, evaluations: { flavor: { score: 7 }, acidity: { score: 4 } }, observation: {} };
        const html = win.radarMarkup('cupping', old);
        expect(html).toContain('風味 2.0');
        expect(html).toContain('酸 −1.0');
        expect(html).toContain('t-c');
    });
});

describe('分享圖卡的內容', () => {
    it('風味不重複、最多 5 個，備註超過 40 字截斷', () => {
        const ids = ['茉莉', '玫瑰', '蘭花', '桂花', '紫羅蘭', '薰衣草'].map(n => `flavor_flavorList__l1-floral__l2-${n}`);
        const r = record({}, { bean_name: '豆', notes: '一'.repeat(50), origin: '肯亞', roast: '淺焙' });
        r.evaluations.flavor.flavors = ids;
        r.evaluations.aroma.flavors = ['aroma_flavorList__l1-floral__l2-茉莉'];
        const m = win.shareCardModel('cupping', r);
        expect(m.flavors).toHaveLength(5);
        expect(new Set(m.flavors.map(f => f.name)).size).toBe(5);
        expect([...m.note]).toHaveLength(41);
        expect(m.detail).toBe('肯亞 · 淺焙');
    });
    it('什麼都沒填也不會壞，也不留 undefined / null 字樣', () => {
        const m = win.shareCardModel('tasting', { created_at: '2026-01-02T00:00:00Z', evaluations: {}, observation: {} });
        expect([m.shop, m.detail, m.score, m.note]).toEqual(['', '', '', '']);
        expect(m.flavors).toEqual([]);
        expect(m.tier).toBeNull();
    });
});
