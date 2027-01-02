// D1 沒有陣列與 jsonb：這些欄位在 SQLite 裡是存 JSON 文字的 text。
//
// Worker（src/worker/lib/json.ts）依這份清單在讀寫時轉換 JSON 文字。

const RECORD_ARRAYS = ['defects_tags', 'tag_ids'];
const RECORD_OBJECTS = ['evaluations', 'observation'];

export const JSON_ARRAY_COLS = {
    cupping_records: RECORD_ARRAYS,
    tasting_records: RECORD_ARRAYS,
    // 杯刻意沒有 tag_ids（與線上 schema 一致）。
    cupping_session_cups: ['defects_tags'],
    shop_notes: [
        'facilities',
        'space_materials',
        'menu_food',
        'drink_types',
        'legacy_atmosphere_tags',
        'legacy_decor_tags',
        'legacy_service_tags',
    ],
    brew_plans: ['steps'],
};

export const JSON_OBJECT_COLS = {
    cupping_records: RECORD_OBJECTS,
    tasting_records: RECORD_OBJECTS,
    cupping_session_cups: RECORD_OBJECTS,
    shop_notes: ['ambience_axes', 'service_ratings'],
};
