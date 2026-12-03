import { describe, it, expect, beforeAll } from 'vitest';
import { loadApp } from './load-app.js';
import { newCup, newEvaluations, oldCup, oldEvaluations, oldObservation } from './fixtures/rows.js';

// 評分的規則（#189），不掛任何表單：資料列 → 評分 → 要存的欄位。

let win;
beforeAll(async () => {
    ({ window: win } = await loadApp());
});
// app.js 在另一個 vm context：轉成這邊的物件再比。
const plain = v => JSON.parse(JSON.stringify(v));
const ALL_ZERO = Object.fromEntries(
    ['aroma', 'flavor', 'cleanness', 'acidity', 'sweetness', 'mouthfeel', 'aftertaste', 'balance'].map(k => [k, 0]));

describe('readScoring / writeScoring', () => {
    it.each([['cupping', 4], ['tasting', 6], ['session_cup', 2]])('%s：全新的一份未評分', (mode, version) => {
        const s = win.readScoring(mode);
        expect(win.scoringTotal(s)).toBeNull();
        expect(win.scoringPending(s)).toHaveLength(8);
        expect(plain(win.writeScoring(s))).toEqual({
            coe_total: null, coe_tier_id: null, evaluations: newEvaluations(), observation: {}, schema_version: version,
        });
    });

    it('新杯讀進來再寫出去，評分欄位不變', () => {
        const cup = newCup({ evaluations: newEvaluations({ flavor: 1, balance: -1 }) });
        expect(JSON.stringify(win.writeScoring(win.readScoring('session_cup', cup)).evaluations))
            .toBe(JSON.stringify(cup.evaluations));
    });

    it('8 項都判斷完 → 80 + Σ 與等級', () => {
        const s = win.readScoring('session_cup', newCup({ evaluations: newEvaluations({ ...ALL_ZERO, flavor: 1.5 }) }));
        expect(plain(win.scoringPending(s))).toEqual([]);
        expect(win.writeScoring(s)).toMatchObject({ coe_total: 81.5, coe_tier_id: win.tierFromScore(81.5).id });
    });

    it('沒判斷的照畫面順序列出', () => {
        const s = win.readScoring('session_cup', newCup({ evaluations: newEvaluations({ ...ALL_ZERO, balance: null, flavor: null }) }));
        expect(plain(win.scoringPending(s))).toEqual(['flavor', 'balance']);
    });

    it('寫出去的是複本：之後再改評分不會動到它', () => {
        const s = win.readScoring('session_cup', newCup());
        const saved = win.writeScoring(s);
        s.items.flavor.score = 3;
        s.items.flavor.flavors.push('x');
        s.items.acidity.textures.push('活潑');
        expect(plain(saved.evaluations)).toEqual(newEvaluations());
    });

    it('讀進來的評分改了，原本的資料列不變', () => {
        const cup = newCup();
        win.readScoring('session_cup', cup).items.acidity.textures.push('活潑');
        expect(cup.evaluations).toEqual(newEvaluations());
    });
});

describe('舊杯', () => {
    it('顯示換算值，存檔原樣寫回，分數是當時的', () => {
        const cup = oldCup({
            coe_total: 87, coe_tier_id: 'recommend',
            evaluations: oldEvaluations({ flavor: 7, acidity: 4.5 }), observation: oldObservation({ notes: '香' }),
        });
        const s = win.readScoring('session_cup', cup);
        expect(s.items.flavor.score).toBe(2);
        expect(s.items.acidity.score).toBe(-1);
        expect(s.items.aroma).toMatchObject({ score: 0, notes: '香' });
        expect(win.scoringTotal(s)).toBe(87);
        expect(plain(win.writeScoring(s))).toEqual({
            coe_total: 87, coe_tier_id: 'recommend',
            evaluations: cup.evaluations, observation: cup.observation, schema_version: 1,
        });
    });

    it('沒評過的舊杯：未評分，也原樣寫回', () => {
        const cup = oldCup();
        const s = win.readScoring('session_cup', cup);
        expect(win.scoringTotal(s)).toBeNull();
        expect(win.scoringPending(s)).toHaveLength(8);
        expect(plain(win.writeScoring(s).evaluations)).toEqual(cup.evaluations);
    });

    it('剛新增、沒有 schema_version 的杯不是舊杯；沖煮的舊紀錄也不是', () => {
        expect(win.readScoring('session_cup', { id: 'x', code: '' }).legacyCup).toBeNull();
        expect(win.readScoring('cupping', { schema_version: 1 }).legacyCup).toBeNull();
    });
});

// normalizeFlavorIds 自己列一次順序：要和風味輪真的畫出來的一樣。
it('風味的順序和風味輪畫出來的一樣', async () => {
    const { window: w, document: d } = await loadApp({ bodyHtml: '<main id="app"></main><div id="wheel"></div>' });
    w.renderFlavorWheel('wheel', () => {});
    for (let depth = 0; depth < 3; depth++) {
        [...d.querySelectorAll('#wheel .flavor-tag')].map(t => t.dataset.flavorId).forEach(id => {
            const tag = [...d.querySelectorAll('#wheel .flavor-tag')].find(t => t.dataset.flavorId === id);
            if (!tag.classList.contains('selected')) tag.click();
        });
    }
    const drawn = [...w.getSelectedFlavorIds('wheel')];
    expect(drawn.length).toBeGreaterThan(50);
    expect([...w.normalizeFlavorIds('wheel', [...drawn].reverse())]).toEqual(drawn);
});
