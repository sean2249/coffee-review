// 杯測杯的資料列，照 GET /api/sessions/:id 回傳的樣子（`select *` 的整列）。
// 測試的杯從這裡做，別手寫：手寫的杯少了 not null 欄位、或評分是空的 {}，
// 會測不到真的資料（#186：沒評分的舊杯被換算成 80 分，651 個測試都沒抓到）。
//
// - newCup：現在的表單存的杯。欄位預設照 migrations/0001_init.sql 的
//   cupping_session_cups；schema_version 是表單送的 2（欄位預設 1 是舊版號，
//   表單一定會送，見 ADJUSTMENT_SCHEMA.session_cup，tests/session-form 鎖住兩邊一致）。
//   evaluations 照 buildAdjustmentPayload：8 項都在，沒判斷的 score 是 null，
//   observation 是 {}。
// - oldCup：#183 之前的表單存的杯（schema_version 1）。舊表單的
//   buildEvaluationPayload 每次存檔都寫齊 8 項參考分與所有選項欄位，
//   沒動過的參考分是滑桿預設 5、單選 ''、多選 []。所以舊杯的 evaluations
//   一定不是 {}，沒評分的舊杯靠 coe_total null 辨認。

const AROMA_CHIPS = { intensity: '', persistence: '', dryVsWet: '' };
const REFERENCE_CHIPS = {
    flavor: { intensity: '', complexity: '', development: [] },
    acidity: { intensity: '', types: [], textures: [] },
    sweetness: { intensity: '', types: [], persistence: '' },
    mouthfeel: { weight: '', texture: [], viscosity: '', touch: [] },
    aftertaste: { length: '', quality: [], finish: [] },
    cleanness: { description: '' },
    balance: { description: '', dominant: [] },
    overall: { impression: '', intent: [] },
};

// 舊表單存的 evaluations；scores 蓋掉個別項目的預設 5，例如 { flavor: 7 }。
export function oldEvaluations(scores = {}) {
    return Object.fromEntries(Object.entries(REFERENCE_CHIPS).map(([key, chips]) => [key, {
        score: scores[key] ?? 5,
        notes: '',
        ...structuredClone(chips),
        ...(key === 'flavor' ? { flavors: [] } : {}),
    }]));
}

// 現在的表單存的 evaluations：8 項調整分，scores 給判斷過的項目，例如 { flavor: 1 }。
// 描述標籤：香氣用舊 observation.aroma 那組，其他照舊項目（adjustChipSpec）。
export function newEvaluations(scores = {}) {
    const keys = ['aroma', 'flavor', 'cleanness', 'acidity', 'sweetness', 'mouthfeel', 'aftertaste', 'balance'];
    return Object.fromEntries(keys.map(key => [key, {
        score: scores[key] ?? null,
        notes: '',
        ...(key === 'aroma' || key === 'flavor' ? { flavors: [] } : {}),
        ...structuredClone(key === 'aroma' ? AROMA_CHIPS : REFERENCE_CHIPS[key]),
    }]));
}

// 舊表單存的 observation；aroma 蓋掉個別欄位，例如 { dryAroma: '花香' }。
export function oldObservation(aroma = {}) {
    return {
        aroma: {
            notes: '', dryAroma: '', wetAroma: '', ...structuredClone(AROMA_CHIPS), flavors: [],
            ...aroma,
        },
    };
}

function baseCup(overrides) {
    return {
        id: 'k1', session_id: 's1', user_id: 'u1', position: 0, code: 'A',
        shop_id: null, bean_name: null, bean_type: null, origin: null, process: null,
        blend_composition: null, roast: null, defects: null, defects_tags: [], notes: null,
        coe_total: null, coe_tier_id: null,
        created_at: '2026-09-01T00:00:00.000Z',
        ...overrides,
    };
}

export function newCup(overrides = {}) {
    return baseCup({ evaluations: newEvaluations(), observation: {}, schema_version: 2, ...overrides });
}

export function oldCup(overrides = {}) {
    return baseCup({ evaluations: oldEvaluations(), observation: oldObservation(), schema_version: 1, ...overrides });
}
