import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApp } from './load-app.js';
import { newCup, newEvaluations, oldCup, oldEvaluations, oldObservation } from './fixtures/rows.js';

// 鎖住「評分存下來長什麼樣」（#189）：只從畫面操作、只看送出的 body，不碰內部函式與變數。
// 比對整段 JSON 字串，所以連 key 的順序也鎖住（順序變了，自動暫存會以為資料改過）。

const here = path.dirname(fileURLToPath(import.meta.url));
const INDEX = fs.readFileSync(path.join(here, '..', 'public', 'index.html'), 'utf8');
const TEMPLATES = INDEX.match(/<template id="[^"]+">[\s\S]*?<\/template>/g).join('');
const SHOP = { id: 'shop1', name: '測試咖啡', location: '台北', lat: 0, lng: 0, google_place_id: 'p1' };
const KEYS = ['aroma', 'flavor', 'cleanness', 'acidity', 'sweetness', 'mouthfeel', 'aftertaste', 'balance'];
const LEMON = [
    'flavor_flavorList__l1-fruit',
    'flavor_flavorList__l1-fruit__l2-citrus',
    'flavor_flavorList__l1-fruit__l2-citrus__l3-檸檬',
];

let win, doc, calls;
const $ = sel => doc.querySelector(sel);
const settle = () => new Promise(r => setTimeout(r, 20));
const row = key => $(`.adjust-item[data-adjust-key="${key}"]`);
const press = (key, action, times = 1) => {
    for (let i = 0; i < times; i++) row(key).querySelector(`[data-adjust="${action}"]`).click();
};
const chip = (name, value) => $(`.chip-group[data-chip-name="${name}"] .chip[data-chip-value="${value}"]`).click();
const flavor = id => $(`[data-flavor-id="${id}"]`).click();
const type = (sel, value) => {
    $(sel).value = value;
    $(sel).dispatchEvent(new win.Event('input', { bubbles: true }));
};
const writes = () => calls.filter(c => c.method !== 'GET');
const json = v => JSON.stringify(v, null, 1);

async function open(hash, cups = []) {
    ({ window: win, document: doc } = await loadApp({ bodyHtml: `<main id="app"></main>${TEMPLATES}` }));
    win.HTMLElement.prototype.scrollIntoView = () => {};
    calls = [];
    win.apiFetch = (p, init = {}) => {
        // body 在送出當下就轉成字串：之後畫面再改，也不會動到這一份
        calls.push({ method: init.method || 'GET', sent: JSON.stringify(init.body) });
        if (init.method === 'POST') return Promise.resolve({ id: 'r1' });
        if (init.method) return Promise.resolve(null);
        if (p === '/api/shops') return Promise.resolve([SHOP]);
        if (p.startsWith('/api/sessions/')) {
            return Promise.resolve({
                id: 's1', session_date: '2026-09-20', title: null, notes: null,
                code_style: 'manual', stage: 'scoring', cups: structuredClone(cups),
            });
        }
        if (p.startsWith('/api/records?') || p.endsWith('/beans')) return Promise.resolve([]);
        return Promise.resolve(null);
    };
    win.setSessionUser({ id: 'u1' });
    win.location.hash = '#/me';
    await settle();
    win.location.hash = hash;
    await settle();
}

const openSession = cups => open('#/session/s1/edit', cups);
const tab = i => $(`#cup-tabbar [data-cup-index="${i}"]`).click();
async function saveSession() {
    $('#f-save').click();
    await settle();
    return JSON.parse(writes().at(-1).sent).cups;
}

const scoredOld = () => {
    const evaluations = oldEvaluations({ flavor: 7, acidity: 4.5, overall: 8 });
    Object.assign(evaluations.flavor, { notes: '檸檬皮', flavors: LEMON, intensity: '已經沒有的選項' });
    return oldCup({
        id: 'k1', code: 'A', coe_total: 87, coe_tier_id: 'recommend', evaluations,
        observation: oldObservation({ dryAroma: '花香', wetAroma: '柑橘', notes: '香' }),
    });
};

// 操作順序故意和畫面順序不同：葡萄柚先於檸檬、水果先於花香、標籤倒著選。
function fillScoring() {
    KEYS.forEach(k => press(k, 'zero'));
    press('flavor', 'plus', 3);
    press('cleanness', 'minus');
    flavor('flavor_flavorList__l1-fruit');
    flavor('flavor_flavorList__l1-fruit__l2-citrus');
    flavor('flavor_flavorList__l1-fruit__l2-citrus__l3-葡萄柚');
    flavor('flavor_flavorList__l1-fruit__l2-citrus__l3-檸檬');
    flavor('flavor_flavorList__l1-fruit__l2-berry');
    flavor('flavor_flavorList__l1-floral');
    flavor('aroma_flavorList__l1-sugar');
    flavor('aroma_flavorList__l1-sugar__l2-焦糖');
    chip('acidity_textures', '多汁');
    chip('acidity_textures', '活潑');
    chip('acidity_intensity', $('.chip-group[data-chip-name="acidity_intensity"] .chip').dataset.chipValue);
    type('#flavor_notes', '  像果汁\n第二行 ');
    type('#balance_notes', '穩');
}

describe('沖煮 / 品鑑存檔', () => {
    it.each(['cupping', 'tasting'])('%s：整份評分', async mode => {
        await open(mode === 'tasting' ? '#/new/tasting?shop=shop1' : '#/new/cupping');
        $(`.bean-type-chip-row[data-bean-type-group="${mode}"] .bean-type-chip`).click();
        type(mode === 'cupping' ? '#f-cupping-bean' : '#f-item_ordered', '耶加');
        fillScoring();
        $('#f-save').click();
        await settle();
        const { sent } = writes().find(c => c.method === 'POST');
        expect(json(JSON.parse(sent))).toMatchSnapshot();
    });
});

describe('杯測存檔', () => {
    it('沒動過：舊杯原樣寫回，新杯照原樣', async () => {
        await openSession([
            scoredOld(),
            oldCup({ id: 'k2', code: 'B', observation: oldObservation({ notes: '舊筆記' }) }),
            newCup({ id: 'k3', code: 'C' }),
            newCup({ id: 'k4', code: 'D', evaluations: newEvaluations({ flavor: 1, balance: -1 }) }),
        ]);
        expect(json(await saveSession())).toMatchSnapshot();
    });

    it('舊資料形狀不齊：補齊欄位、照畫面順序、清單裡沒有的丟掉', async () => {
        await openSession([newCup({
            id: 'k1', code: 'A',
            evaluations: {
                balance: { score: 0.5 },
                flavor: {
                    flavors: ['flavor_flavorList__l1-other', 'flavor_flavorList__l1-fruit__l2-citrus__l3-檸檬',
                        'flavor_flavorList__l1-fruit__l2-berry', 'flavor_flavorList__l1-沒有這類',
                        'flavor_flavorList__l1-fruit', 'flavor_flavorList__l1-fruit'],
                    notes: 'a\r\nb', score: 1, extra: 'x',
                },
                acidity: { score: 0, textures: ['多汁', '沒有這個', '活潑'], types: '柑橘', intensity: ['沒有這個'] },
                aroma: { score: null, notes: null, flavors: null },
            },
        })]);
        expect(json(await saveSession())).toMatchSnapshot();
    });

    it('新杯評完、舊杯重新評分、再評一半', async () => {
        await openSession([
            newCup({ id: 'k1', code: 'A' }),
            { ...scoredOld(), id: 'k2', code: 'B' },
            { ...scoredOld(), id: 'k3', code: 'C' },
        ]);
        fillScoring();
        tab(1);
        $('#f-adjust-reset').click();
        fillScoring();
        tab(2);
        $('#f-adjust-reset').click();
        press('aroma', 'plus');
        type('#aroma_notes', '花');
        expect(json(await saveSession())).toMatchSnapshot();
    });

    it('來回切杯、展開又收合，都不算修改（不送暫存）', async () => {
        await openSession([
            scoredOld(),
            newCup({
                id: 'k2', code: 'B',
                evaluations: { flavor: { flavors: [...LEMON].reverse(), score: 1 }, acidity: { textures: ['多汁', '活潑'] } },
            }),
            newCup({ id: 'k3', code: 'C' }),
        ]);
        for (const i of [1, 2, 1, 0, 2, 0]) tab(i);
        tab(1);
        row('flavor').querySelector('.adjust-expand').click();
        row('flavor').querySelector('.adjust-expand').click();
        tab(0);
        await settle();
        expect(writes()).toEqual([]);
    });

    it('改了再改回來：值一樣，就不送暫存', async () => {
        await openSession([
            newCup({ id: 'k1', code: 'A', evaluations: newEvaluations({ flavor: 1 }) }),
            newCup({ id: 'k2', code: 'B' }),
        ]);
        press('flavor', 'plus');
        press('flavor', 'minus');
        chip('acidity_textures', '活潑');
        chip('acidity_textures', '活潑');
        flavor('flavor_flavorList__l1-fruit');
        flavor('flavor_flavorList__l1-fruit');
        tab(1);
        await settle();
        expect(writes()).toEqual([]);
    });

    // 儲存排在暫存後面時才送出；按下之後的修改不能混進那一份。
    it('按下儲存後再改畫面，送出的仍是按下當下的內容', async () => {
        await openSession([newCup({ id: 'k1', code: 'A' }), newCup({ id: 'k2', code: 'B' })]);
        let release;
        const base = win.apiFetch;
        win.apiFetch = (p, init = {}) => {
            if (init.method !== 'PUT') return base(p, init);
            const wait = release ? Promise.resolve() : new Promise(r => { release = r; });
            base(p, init);
            return wait.then(() => null);
        };
        press('flavor', 'plus');
        tab(1);                          // 第一次暫存卡住
        await settle();
        press('flavor', 'plus', 2);
        chip('acidity_textures', '活潑');
        flavor('flavor_flavorList__l1-floral');
        $('#f-save').click();
        press('flavor', 'plus', 4);
        chip('acidity_textures', '多汁');
        flavor('flavor_flavorList__l1-fruit');
        type('#flavor_notes', '太晚了');
        expect(writes()).toHaveLength(1);
        release();
        await settle();
        expect(writes()).toHaveLength(2);
        const cup = JSON.parse(writes().at(-1).sent).cups[1];
        expect(cup.evaluations.flavor).toMatchObject({ score: 1, notes: '', flavors: ['flavor_flavorList__l1-floral'] });
        expect(cup.evaluations.acidity.textures).toEqual(['活潑']);
    });
});
