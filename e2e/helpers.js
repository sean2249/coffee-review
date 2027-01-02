// End-to-end 共用：#173 定案的色盤（作者 2026-11-28 調亮、調淡後的值；期望值直接照規格寫，
// 不從 CSS 讀回來），
// 以及用 API 塞假資料的小工具。
export const PALETTE = {
    F: { bg: '#dcdcdf', fg: '#374151', tint: '#f0f0f2', ink: '#374151' },
    D: { bg: '#626a71', fg: '#ffffff', tint: '#e4edf5', ink: '#626a71' },
    C: { bg: '#4c7454', fg: '#ffffff', tint: '#dbf3de', ink: '#4c7454' },
    B: { bg: '#476d8e', fg: '#ffffff', tint: '#d7effa', ink: '#476d8e' },
    A: { bg: '#6e608b', fg: '#ffffff', tint: '#eee6fa', ink: '#6e608b' },
    S: { bg: '#885e43', fg: '#ffffff', tint: '#fae4d3', ink: '#885e43' },
    SS: { bg: '#905752', fg: '#ffffff', tint: '#f9e1dd', ink: '#905752' },
};

export function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

export const KEYS = ['aroma', 'flavor', 'aftertaste', 'acidity', 'sweetness', 'mouthfeel', 'balance', 'cleanness'];

// 新制沖煮紀錄：8 項全 0，風味補到指定分數（80 + Σ）。
export async function createCupping(request, beanName, score) {
    const evaluations = Object.fromEntries(KEYS.map(k => [k, { score: 0, notes: '' }]));
    evaluations.flavor.score = score - 80;
    const res = await request.post('/api/records/cupping', {
        data: {
            bean_name: beanName,
            bean_type: 'single',
            coe_total: score,
            coe_tier_id: null,
            evaluations,
            observation: {},
            schema_version: 4,
        },
    });
    if (!res.ok()) throw new Error(`create cupping ${res.status()}: ${await res.text()}`);
    return (await res.json()).id;
}

export async function style(locator, prop) {
    return locator.evaluate((el, p) => getComputedStyle(el)[p], prop);
}

export async function noHorizontalScroll(page) {
    return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

// 每一種畫面都有內容的一組假資料：沖煮（含風味、沖煮參數）、品鑑、杯測場次。
export async function seedAll(request) {
    const item = (score, extra = {}) => ({ score, notes: '', ...extra });
    const evaluations = {
        aroma: item(0.5, { flavors: ['aroma_flavorList__l1-floral', 'aroma_flavorList__l1-floral__l2-茉莉'] }),
        flavor: item(2, {
            notes: '放涼後更甜',
            flavors: ['flavor_flavorList__l1-fruit', 'flavor_flavorList__l1-fruit__l2-citrus',
                'flavor_flavorList__l1-fruit__l2-citrus__l3-檸檬', 'flavor_flavorList__l1-nutty_cocoa',
                'flavor_flavorList__l1-nutty_cocoa__l2-chocolate'],
        }),
        cleanness: item(1), acidity: item(1.5), sweetness: item(1), mouthfeel: item(0), aftertaste: item(0.5), balance: item(-1),
    };
    const scored = { coe_total: 85.5, coe_tier_id: null, evaluations, observation: {}, notes: '測試備註' };
    const post = async (path, data) => {
        const res = await request.post(path, { data });
        if (!res.ok()) throw new Error(`${path} ${res.status()}: ${await res.text()}`);
        return (await res.json()).id;
    };
    const cupping = await post('/api/records/cupping', {
        ...scored, schema_version: 4, shop_id: 'e2e-shop', bean_name: '測試 耶加雪菲', bean_type: 'single', origin: '衣索比亞',
        process: '水洗', roast: '淺焙', method: 'V60', grind: '中細', water_temp: '92', ratio: '1:15', extraction_time: '150',
    });
    const tasting = await post('/api/records/tasting', {
        ...scored, schema_version: 6, shop_id: 'e2e-shop', item_ordered: '手沖', bean_name: '測試 藝伎', bean_type: 'single',
        price: 220, visit_date: '2026-12-01',
    });
    const session = crypto.randomUUID();
    const res = await request.put(`/api/sessions/${session}`, { data: {
        session: { session_date: '2026-12-02', title: '測試杯測', code_style: 'manual', stage: 'reveal', schema_version: 1 },
        cups: [
            { id: crypto.randomUUID(), code: '135', shop_id: 'e2e-shop', bean_name: '測試 肯亞', ...scored, schema_version: 2 },
            { id: crypto.randomUUID(), code: '246', bean_name: null, coe_total: null, evaluations: {}, observation: {}, schema_version: 2 },
        ],
    } });
    if (!res.ok()) throw new Error(`session ${res.status()}`);
    return { cupping, tasting, session };
}
