import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

let win, doc;
beforeEach(async () => { ({ window: win, document: doc } = await loadApp()); });
const cards = ids => ids.map(id => ({ id }));

describe('間隔', () => {
    it('記得 → 間隔越來越長，到頂就不再加', () => {
        let e, gaps = [];
        for (let i = 0; i < 7; i++) { e = win.gradeCard(e, 'good', 100); gaps.push(e.due - 100); }
        expect(gaps).toEqual([1, 3, 7, 14, 30, 30, 30]);
    });
    it('忘了 → 回到第 0 盒、今天再來；模糊 → 留在原盒、明天再來', () => {
        expect(win.gradeCard({ box: 4, due: 0 }, 'again', 100)).toEqual({ box: 0, due: 100 });
        expect(win.gradeCard({ box: 4, due: 0 }, 'hard', 100)).toEqual({ box: 4, due: 101 });
    });
    it('存壞的盒號不會炸', () => {
        expect(win.gradeCard({ box: 99 }, 'good', 100)).toEqual({ box: 5, due: 130 });
        expect(win.gradeCard({ box: 'x' }, 'good', 100)).toEqual({ box: 1, due: 101 });
    });
});

it('出題：到期的先（越早越前面），再補新的；還沒到期的不出', () => {
    const progress = { a: { box: 2, due: 105 }, b: { box: 1, due: 100 }, c: { box: 1, due: 98 } };
    const picked = win.pickCards(cards(['a', 'b', 'c', 'd', 'e']), progress, 100, { limit: 4, random: () => 0 });
    expect(picked.map(c => c.id)).toEqual(['c', 'b', 'd', 'e']);
    expect(win.pickCards(cards(['a']), progress, 100)).toEqual([]);
    expect(win.pickCards(cards(['z']), { z: {} }, 100).map(c => c.id)).toEqual(['z']); // 存壞的進度當沒看過
    expect(win.daysUntilNextCard(cards(['a', 'b', 'x']), { a: { due: 109 }, b: { due: 103 } }, 100)).toBe(3);
});

it('詞彙卡：題目不重複，每張都有解釋和練習', () => {
    const all = win.eval('FLASHCARDS');
    expect(new Set(all.map(c => c.id)).size).toBe(all.length);
    all.forEach(c => expect(c.back && c.practice && c.topic, c.front).toBeTruthy());
});

it('自己的記錄：有風味才出題，杯測每一杯各一張', () => {
    const flavor = { flavor: { flavors: ['flavor_flavorList__l1-floral', 'flavor_flavorList__l1-floral__l2-茉莉'] } };
    const out = win.recordCards([
        { _type: 'cupping', id: 'c1', bean_name: '豆', evaluations: flavor },
        { _type: 'cupping', id: 'c2', bean_name: '沒風味', evaluations: {} },
        { _type: 'session', id: 's1', cups: [{ id: 'k1', code: '1', bean_name: '杯豆', evaluations: flavor }] },
    ]);
    expect(out.map(c => [c.front, c.back, c.href])).toEqual([['豆', '茉莉', '#/cupping/c1'], ['杯豆', '茉莉', '#/session/s1']]);
});

it('記錄讀不到時說讀不到，不說「還沒有記錄」', async () => {
    win.setSessionUser({ id: 'u1' });
    win.apiFetch = async () => { throw new Error('boom'); };
    win.console.error = () => {};
    const root = doc.getElementById('app');
    await win.viewFlashcards(root);
    root.querySelector('[data-deck="records"]').click();
    expect(root.textContent).toContain('讀不到記錄');
    expect(root.textContent).not.toContain('還沒有記過');
});

it('翻面 → 自評 → 下一張；忘了的這一輪會再出現；進度存起來', () => {
    const root = doc.createElement('div');
    doc.body.append(root);
    win.mountFlashcards(root, { terms: [{ id: 'x', front: '甲', topic: '用語', back: 'A' }, { id: 'y', front: '乙', topic: '用語', back: 'B' }], records: [] });
    const front = () => root.querySelector('.flashcard-front')?.textContent;
    const grade = g => { root.querySelector('#card-flip').click(); root.querySelector(`[data-grade="${g}"]`).click(); };
    const first = front();
    expect(root.textContent).not.toMatch(/忘了/);
    grade('again');
    expect(front()).not.toBe(first);
    grade('good');
    expect(front()).toBe(first);
    grade('good');
    expect(root.textContent).toContain('這一輪 2 張都看完了');
    expect(Object.keys(JSON.parse(win.localStorage.getItem('coffee-review:cards'))).sort()).toEqual(['x', 'y']);
    root.querySelector('[data-deck="records"]').click();
    expect(root.textContent).toContain('還沒有記過風味的記錄');
});
