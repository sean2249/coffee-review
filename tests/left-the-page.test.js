import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

// 存檔或同步途中離開頁面：完成後不能把人拉走，也不能說成失敗。
let win, doc, answer;
const tick = () => new Promise(r => setTimeout(r, 0));
beforeEach(async () => {
    ({ window: win, document: doc } = await loadApp());
    win.setSessionUser({ id: 'u1' });
});
const hold = () => { win.apiFetch = () => new Promise(resolve => { answer = resolve; }); };

it('計劃存檔途中去了別頁：不會被拉回計劃頁', async () => {
    win.mountBrewPlanForm(doc.getElementById('app'), { planId: null, draft: { ...win.brewPlanDraft(null), name: '計劃' } });
    hold();
    doc.getElementById('bp-form').dispatchEvent(new win.Event('submit', { cancelable: true }));
    win.location.hash = '#/me';
    await win.renderRoute();
    answer({ id: 'p9' });
    await tick();
    expect(win.location.hash).toBe('#/me');
});

it('店家筆記存檔途中離開：顯示已儲存，不是失敗', async () => {
    const host = doc.createElement('div');
    doc.body.append(host);
    win.mountShopNoteCard(host, 'a', null);
    doc.getElementById('shop-note-edit').click();
    hold();
    doc.getElementById('shop-note-save').click();
    host.remove();
    answer({ id: 'n', intro: 'x' });
    await tick();
    expect(doc.getElementById('toastMsg').textContent).toContain('已儲存');
});

describe('帶入豆子的清單', () => {
    it('連換兩家店，先問的那家比較慢才回：只列後選的那家', async () => {
        doc.body.insertAdjacentHTML('beforeend', '<div data-import-bean="cupping"><select id="f-import-bean-cupping"></select></div>');
        const waiting = {};
        win.apiFetch = path => new Promise(resolve => { waiting[path.split('/')[3]] = resolve; });
        const first = win.refreshImportBeanForShop('cupping', 'a');
        const second = win.refreshImportBeanForShop('cupping', 'b');
        waiting.b([{ id: '2', bean_name: '乙店的豆' }]);
        waiting.a([{ id: '1', bean_name: '甲店的豆' }]);
        await Promise.all([first, second]);
        const options = [...doc.querySelectorAll('#f-import-bean-cupping option')].map(o => o.textContent);
        expect(options).toHaveLength(2);
        expect(options[1]).toContain('乙店的豆');
    });
});
