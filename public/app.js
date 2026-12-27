/* =============================================================================
   Coffee Review — single-page app
   Pages (hash routes):
     #/records             list (filter chips + cards)         [default]
     #/cupping/<id>        read-only detail 沖煮（key 沿用 cupping）
     #/tasting/<id>        read-only detail 品鑑
     #/session/<id>        detail 杯測場次（一場多杯）
     #/session/<id>/edit   edit 杯測場次
     #/new                 mode picker (沖煮 / 品鑑 / 杯測)
     #/new/cupping         new 沖煮
     #/new/tasting         new 品鑑（可附 ?shop=<id>）
     #/new/session         new 杯測場次
     #/shops               shop list / management（含搜尋）
     #/shops/<id>          shop detail + linked records
     #/cards               風味練習（閃卡）
     #/compare/<a>/<b>     比較兩筆，<a> = cupping-<id> 或 tasting-<id>
     #/beans[/<豆名>]       我的豆子：同一支豆的所有記錄
     #/plans[/<id>[/edit]] 沖煮計劃；#/plans/new[?from=<id>] 新增或複製
     #/plans/<id>/brew     照著計劃沖（計時）
     #/me                  設定
     #/stats               我的數據
   ========================================================================== */

// ─── Tier definitions ────────────────────────────────────────────────────────
// 寶物稀有度（#173）：80 = D 普通（8 項調整分全 0），每 3 分一級；F 以下、SS 以上沒有邊界。
// medal = 徽章中心的字母，badgeName = 中文名。顏色不在這裡：見 styles.css 的 tier palette。
const totalScoreTiers = [
    { id: 'f',  medal: 'F',  badgeName: '破損', label: '< 80',  min: 74, description: '有明顯缺點' },
    { id: 'd',  medal: 'D',  badgeName: '普通', label: '80-82', min: 80, description: '可接受的日常一杯' },
    { id: 'c',  medal: 'C',  badgeName: '優良', label: '83-85', min: 83, description: '比日常好一點' },
    { id: 'b',  medal: 'B',  badgeName: '稀有', label: '86-88', min: 86, description: '值得記住' },
    { id: 'a',  medal: 'A',  badgeName: '史詩', label: '89-91', min: 89, description: '會想再喝' },
    { id: 's',  medal: 'S',  badgeName: '傳說', label: '92-94', min: 92, description: '專程也要喝' },
    { id: 'ss', medal: 'SS', badgeName: '神話', label: '≥ 95',  min: 95, description: '念念不忘' },
].map(t => ({ ...t, name: `${t.medal} ${t.badgeName}`, cssClass: `t-${t.id}` }));

// 低於最低級歸最低級、高於最高級歸最高級；兩級之間的空隙（如 79.6，只有舊資料可能出現）
// 歸到下面那一級。不是數字 → null。
function tierFromScore(score) {
    if (!Number.isFinite(score)) return null;
    return [...totalScoreTiers].reverse().find(t => score >= t.min) || totalScoreTiers[0];
}

// 一筆紀錄或一杯的等級：一律依 coe_total 歸級。舊資料存的 coe_tier_id 是改版前的等級
// （例：84 存成銀牌 'like'），不拿來顯示。
function scoreTier(r) {
    return typeof r?.coe_total === 'number' ? tierFromScore(r.coe_total) : null;
}

// 8 項調整分的顏色也用等級（#173）：−1 F、0 D、0.5 C、1 B、1.5 A、2 S、+2.5 起 SS。
function adjustmentTier(value) {
    if (typeof value !== 'number') return null;
    const index = value < 0 ? 0 : Math.min(6, 1 + Math.round(value * 2));
    return totalScoreTiers[index];
}

// 等級的顏色只在 styles.css（.t-* → --tier-bg / --tier-fg，見 tier palette）。這裡只給 class，
// 不帶色碼：顯示等級的地方一律用 tierBadgeHtml，或在元素上掛 tier.cssClass。
// tier 一定要是 totalScoreTiers 裡的一項（tierFromScore / scoreTier 的結果）；cssClass 也照樣 escape。
// tier 為 null = 未評分：灰色膠囊。預設內容是字母＋中文（「C 優良」）；text 換成別的字。
// tint：淡底＋色字（詳情頁標籤）。
function tierBadgeHtml(tier, text = null, { tint = false } = {}) {
    if (!tier) return `<span class="tier-badge">${escapeHtml(text ?? '未評分')}</span>`;
    const cls = ['tier-badge', tier.cssClass, tint && 'is-tint']
        .filter(Boolean).map(escapeHtml).join(' ');
    const body = text != null ? escapeHtml(text)
        : `<span class="tier-badge-letter">${escapeHtml(tier.medal)}</span>${escapeHtml(tier.badgeName)}`;
    return `<span class="${cls}">${body}</span>`;
}

// ─── Evaluation field definitions ────────────────────────────────────────────
// Chip 快選選項：每個 sub-key 為一組 chip 群組
//   type: 'single' → radio 行為，儲存為字串
//   type: 'multi'  → checkbox 行為，儲存為字串陣列
const evaluationOptions = {
    flavor: {
        intensity:   { label: '強度',   type: 'single',
                       options: ['微弱', '中等', '濃郁', '爆發'] },
        complexity:  { label: '複雜度', type: 'single',
                       options: ['單一明確', '雙層次', '多層次', '變化豐富'] },
        development: { label: '發展',   type: 'multi',
                       options: ['靜態', '隨溫度變化', '入口至尾韻變化', '加奶後變化'] },
    },
    acidity: {
        intensity: { label: '強度', type: 'single',
                     options: ['微弱', '中等', '明亮', '銳利'] },
        types:     { label: '類型', type: 'multi',
                     options: ['檸檬酸（柑橘）', '蘋果酸（青蘋果）', '酒石酸（葡萄酒感）',
                               '磷酸（清涼）', '醋酸', '乳酸（優格感）', '發酵酸'] },
        textures:  { label: '質地', type: 'multi',
                     options: ['活潑', '柔和', '圓潤', '刺激', '尖銳', '多汁'] },
    },
    sweetness: {
        intensity:   { label: '強度',   type: 'single',
                       options: ['微甜', '適中', '濃郁', '蜜香'] },
        types:       { label: '類型',   type: 'multi',
                       options: ['蔗糖', '蜂蜜', '焦糖', '紅糖', '麥芽', '果糖', '煉乳感'] },
        persistence: { label: '持久度', type: 'single',
                       options: ['短暫', '中等', '悠長'] },
    },
    mouthfeel: {
        weight:    { label: '重量級別', type: 'single',
                     options: ['輕盈如茶', '圓潤順口', '醇厚飽滿'] },
        texture:   { label: '質地描述', type: 'multi',
                     options: ['絲滑感', '奶油感', '絨布感', '糖漿感', '多汁感',
                               '清脆感', '乾澀感', '氣泡感', '顆粒感'] },
        viscosity: { label: '黏稠度',   type: 'single',
                     options: ['稀薄', '適中', '濃稠'] },
        touch:     { label: '觸感',     type: 'multi',
                     options: ['清涼', '溫潤', '刺激', '礦物感'] },
    },
    aftertaste: {
        length:  { label: '尾韻長度', type: 'single',
                   options: ['短暫', '中等', '悠長', '綿延'] },
        quality: { label: '尾韻質地', type: 'multi',
                   options: ['乾淨', '粗糙 / 乾澀', '富有變化'] },
        finish:  { label: '風味回甘', type: 'multi',
                   options: ['果香殘留', '巧克力尾', '花香尾', '堅果尾',
                             '焦糖尾', '回甘明顯', '苦尾', '酸尾'] },
    },
    cleanness: {
        description: { label: '描述', type: 'single',
                       options: ['透亮乾淨', '純粹', '略帶雜質', '模糊', '混濁'] },
    },
    balance: {
        description: { label: '描述',     type: 'single',
                       options: ['完整協調', '大致平衡', '略偏一邊', '失衡'] },
        dominant:    { label: '突出元素', type: 'multi',
                       options: ['酸主導', '甜主導', '苦主導', '風味主導', '口感主導'] },
    },
    overall: {
        impression: { label: '印象', type: 'single',
                      options: ['驚艷', '出色', '合格', '平凡', '失望'] },
        intent:     { label: '意願', type: 'multi',
                      options: ['想再喝', '想分享', '想推薦給人',
                                '想了解豆況', '不會再點'] },
    },
};

const observationOptions = {
    aroma: {
        intensity:   { label: '強度',     type: 'single',
                       options: ['微弱', '中等', '飽滿', '強烈'] },
        persistence: { label: '持久度',   type: 'single',
                       options: ['短', '中', '長'] },
        dryVsWet:    { label: '乾濕對比', type: 'single',
                       options: ['乾香較強', '濕香較強', '均衡'] },
    },
};

const defectsOptions = [
    '過萃', '萃取不足', '苦澀', '焦味', '酸敗', '紙味', '木味',
    '霉味', '土味', '化學味', '澀感', '雜味', '金屬味', '發酵過度',
];

// 舊制的 8 項參考分（4–8）的 key，只用來判斷舊紀錄 / 舊杯評過沒有。
const referenceFields = [
    'flavor', 'acidity', 'sweetness', 'mouthfeel', 'aftertaste', 'cleanness', 'balance', 'overall',
].map(key => ({ key }));

// ─── 調整分（沖煮 / 品鑑的評分，#169）──────────────────────────────────────────
// 計分參考 CFGC:2026.01（台灣咖啡研究室，CC BY-SA 4.0）。每項從「未判斷」(null) 出發，
// 可選 −1、0、0.5、1 …（0 以上每格 0.5、沒有上限，沒有 −0.5）。分數 = 80 + Σ，
// 8 項都判斷完才有。key 沿用舊參考分的 key（acidity → 酸 / 鹹、sweetness → 甜 / 苦、
// cleanness → 清晰度），新舊紀錄靠 schema_version 區分（ADJUSTMENT_SCHEMA 以上是新制）。
// 杯測每一杯也用這套（#183）。referenceFields 只剩換算舊紀錄 / 舊杯時用。
// 順序照喝的感受：先聞 → 入口 → 口腔 → 吞下後 → 整體。
const adjustmentFields = [
    { key: 'aroma',      label: '香氣',       hasFlavorWheel: true },
    { key: 'flavor',     label: '風味',       hasFlavorWheel: true },
    { key: 'cleanness',  label: '清晰度' },
    { key: 'acidity',    label: '酸 / 鹹' },
    { key: 'sweetness',  label: '甜 / 苦' },
    { key: 'mouthfeel',  label: '口感' },
    { key: 'aftertaste', label: '尾韻' },
    { key: 'balance',    label: '平衡 / 和諧' },
];
const ADJUSTMENT_BASE = 80;
const ADJUSTMENT_SCHEMA = { cupping: 4, tasting: 6, session_cup: 2 };

// action：'plus' | 'minus' | 'zero'（點數值本身 = 普通 0）。
function stepAdjustment(value, action) {
    if (action === 'zero') return 0;
    if (value == null) return action === 'plus' ? 0.5 : -1;
    if (action === 'plus') return value === -1 ? 0 : value + 0.5;
    return value <= 0 ? -1 : value - 0.5;
}

function formatAdjustment(value) {
    if (typeof value !== 'number') return '—';
    return value < 0 ? `−${Math.abs(value).toFixed(1)}` : value.toFixed(1);
}

// values：{ key: number|null }。任何一項未判斷 → null（未評分）。
function scoreFromAdjustments(values) {
    let sum = 0;
    for (const f of adjustmentFields) {
        const v = values?.[f.key];
        if (typeof v !== 'number') return null;
        sum += v;
    }
    return ADJUSTMENT_BASE + sum;
}

// 舊參考分（4–8，普通 5）→ 調整分：減 5，得到 −0.5（含以下）的歸到 −1。
function legacyAdjustment(score) {
    const v = score - 5;
    return v < 0 ? -1 : v;
}

function isAdjustmentRecord(mode, r) {
    return (r?.schema_version ?? 0) >= (ADJUSTMENT_SCHEMA[mode] ?? Infinity);
}

// 一筆沖煮 / 品鑑紀錄 8 項的調整分（顯示用；舊紀錄在這裡換算，資料庫不改寫）。
// 舊紀錄的香氣沒有分數 → 0；「整體」不在 adjustmentFields 裡，自然不出現。
// 舊紀錄一項參考分都沒有 = 從沒評過 → 8 項都是未判斷；只缺幾項 → 缺的當舊預設 5（= 0）。
// 舊杯：以前的表單每次都存 8 項參考分（沒動就是預設 5）。沒有總分、參考分又全是預設 5 = 沒評過；
// 沒有總分但動過參考分的照樣換算顯示（分數仍是未評分）。
function recordAdjustments(mode, r) {
    const legacy = !isAdjustmentRecord(mode, r);
    const scoreOf = key => r?.evaluations?.[key]?.score;
    // 「整體」不在 8 項裡，只動它不算評過（否則會顯示 8 個 0.0）。
    const untouchedCup = mode === 'session_cup' && typeof r?.coe_total !== 'number'
        && referenceFields.every(f => f.key === 'overall' || [undefined, null, 5].includes(scoreOf(f.key)));
    const legacyRated = legacy && !untouchedCup
        && referenceFields.some(f => typeof scoreOf(f.key) === 'number');
    const out = {};
    for (const f of adjustmentFields) {
        const score = scoreOf(f.key);
        if (!legacy) out[f.key] = typeof score === 'number' ? score : null;
        else if (!legacyRated) out[f.key] = null;
        else out[f.key] = f.key === 'aroma' ? 0 : legacyAdjustment(typeof score === 'number' ? score : 5);
    }
    return out;
}

// 分數列的進度環：在本級裡往下一級走了多少（0–1）、還差幾分。最高級沒有下一級 → 滿環。
function tierProgress(score) {
    const tier = tierFromScore(score);
    const idx = totalScoreTiers.indexOf(tier);
    const next = totalScoreTiers[idx + 1] || null;
    if (!next) return { tier, next: null, fraction: 1, toNext: 0 };
    const fraction = Math.min(1, Math.max(0, (score - tier.min) / (next.min - tier.min)));
    return { tier, next, fraction, toNext: next.min - score };
}

// ─── Flavor wheel data ───────────────────────────────────────────────────────
const flavors = [
    { id: 'floral', name: '花香類', color: '#d6336c',
      sub: ['茉莉', '玫瑰', '蘭花', '桂花', '紫羅蘭', '薰衣草'] },
    { id: 'fruit', name: '水果類', color: '#e8590c', sub: [
        { id: 'citrus',         name: '柑橘類',   color: '#f59f00', sub: ['檸檬', '橘子', '葡萄柚'] },
        { id: 'berry',          name: '莓果類',   color: '#c2255c', sub: ['草莓', '藍莓', '黑莓'] },
        { id: 'stone_fruit',    name: '核果類',   color: '#e8590c', sub: ['桃子', '杏桃', '櫻桃'] },
        { id: 'tropical_fruit', name: '熱帶水果', color: '#d9480f', sub: ['鳳梨', '芒果', '百香果'] },
    ]},
    { id: 'sugar', name: '糖香類', color: '#b06d2e',
      sub: ['蜂蜜', '焦糖', '黑糖', '楓糖', '太妃糖'] },
    { id: 'nutty_cocoa', name: '堅果/巧克力類', color: '#7a4f33', sub: [
        { id: 'nut',       name: '堅果類',   color: '#a67c52', sub: ['杏仁', '核桃', '榛果', '花生', '腰果'] },
        { id: 'chocolate', name: '巧克力類', color: '#5c3317', sub: ['牛奶巧克力', '黑巧克力', '可可粉'] },
    ]},
    { id: 'spice',  name: '香料類', color: '#c1530c', sub: ['肉桂', '丁香', '胡椒', '薑', '八角'] },
    { id: 'herbal', name: '草本類', color: '#2f9e44', sub: ['薄荷', '羅勒', '茶感', '青草', '香草'] },
    { id: 'roast',  name: '焙烤',   color: '#495057', sub: ['穀物味', '焦味', '菸草味'] },
    { id: 'other',  name: '其他',   color: '#868e96', sub: ['化合物', '霉味 / 土味', '紙味'] },
];

// ─── 探訪心得 config (schema_version 4) ──────────────────────────────────────
// 雙極 3 點量表：1 = 左、2 = 適中、3 = 右；null = 未評。對立詞用單軸避免同時勾選矛盾。
const ambienceAxes = [
    { key: 'quiet_lively',  label: '氛圍',   left: '安靜', right: '熱鬧' },
    { key: 'bright_dim',    label: '採光',   left: '明亮', right: '昏黃' },
    { key: 'spacious_cozy', label: '空間感', left: '寬敞', right: '緊湊' },
];
const facilityOptions = ['有音樂', '有閱讀區', '有插座', 'Wi-Fi', '不限時', '戶外座位', '寵物友善'];
const styleOptions    = ['工業風', '日式', '文青', '極簡', '復古', '北歐'];
const materialOptions = ['木質', '水泥', '磚牆', '金屬', '玻璃', '植栽'];
const serviceAxes = [
    { key: 'greeting', left: '被動', right: '主動', label: '招呼' },
    { key: 'speed',    left: '慢',   right: '快',   label: '出杯' },
];
const foodOptions  = ['輕食', '甜點', '早午餐', '義大利麵'];
const drinkOptions = ['義式咖啡', '手沖/單品', '茶', '無咖啡因', '氣泡/果汁', '酒精/調酒'];
const drinkDefaults = ['義式咖啡']; // 新紀錄預設勾選（幾乎每家都有）；編輯時由 load 覆蓋

function axisValueLabel(axis, val) {
    return { 1: axis.left, 2: '適中', 3: axis.right }[val] || '';
}

// 舊版多選標籤 (schema_version <= 3)：唯讀，只用於詳情頁顯示既有紀錄，新紀錄不再寫入。
const legacyTagSections = [
    { key: 'atmosphere', label: '氛圍', icon: 'bi-music-note-beamed' },
    { key: 'decor',      label: '裝潢', icon: 'bi-easel' },
    { key: 'service',    label: '服務', icon: 'bi-person-check' },
];

// ─── Lightweight in-memory state ─────────────────────────────────────────────
const state = {
    shops: [],          // [{id, name, location, intro, ...}]
    shopsLoaded: false, // true after first successful fetch — distinguishes "deleted" from "not loaded yet"
    listFilter: { type: 'all', q: '', tiers: [], dateFrom: '', dateTo: '', sort: 'date-desc', group: 'none' },
    currentForm: null,  // { mode, recordId|null }
    // 表單 datalist 的歷史值（GET /api/suggest，已依使用次數排序）。存檔成功後
    // suggestLoaded 設回 false，下次掛載表單會重抓。
    suggest: { origins: [], processes: [], methods: [], beans: [], items: [] },
    suggestLoaded: false,
    suggestGen: 0,      // 每次失效 +1；請求期間被失效就不把 suggestLoaded 設回 true
    user: null,         // { id, email }（/api/me），還不知道是誰時是 null
};

const COMMON_COUNTRIES = [
    '衣索比亞', '哥倫比亞', '巴西', '肯亞', '瓜地馬拉',
    '哥斯大黎加', '巴拿馬', '印尼', '葉門', '薩爾瓦多',
    '宏都拉斯', '盧安達', '蒲隆地', '雲南', '台灣',
];

const COMMON_PROCESSES = [
    '水洗', '日曬', '蜜處理', '厭氧發酵', '半水洗', '濕刨法',
];

// 品鑑「點用品項」分層清單：先選分類、再選品項，減少同時顯示的按鈕數。
// 自訂值仍可直接打字，會被記住。分類僅為選取輔助，入庫只存單一 item_ordered 字串。
const ITEM_GROUPS = [
    { key: 'espresso', label: '義式系列', items: ['濃縮', '冰美式', '熱美式'] },
    { key: 'milk',     label: '奶系列',   items: ['冰拿鐵', '熱拿鐵', '卡布奇諾', '馥列白', '摩卡'] },
    { key: 'pourover', label: '手沖',     items: ['手沖', '冰手沖'] },
    { key: 'coldbrew', label: '冷萃',     items: ['冰萃', '冰滴'] },
    { key: 'other',    label: '其他',     items: [] },
];
// 扁平清單供 datalist 自動補全使用。
const COMMON_ITEMS = ITEM_GROUPS.flatMap(g => g.items);

const wheelState = new Map();

// ─── Helpers ─────────────────────────────────────────────────────────────────
function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
}

function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(+d)) return '';
    return d.toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

// 螢幕閱讀器只念「已在 DOM 裡的 live region 內容變了」，所以啟動時就建好空節點，
// 第一則 toast 才念得出來。錯誤 toast 共用同一節點、同樣 polite（動態換屬性各家表現不一）。
function ensureToastNode() {
    let el = document.getElementById('toastMsg');
    if (!el) {
        el = document.createElement('div');
        el.id = 'toastMsg';
        el.className = 'toast-msg';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-atomic', 'true');
        document.body.appendChild(el);
    }
    return el;
}

function showToast(msg, ms = 2000, isError = false) {
    const el = ensureToastNode();
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.classList.add('show');
    clearTimeout(el._t);
    clearTimeout(el._tClear);
    el._t = setTimeout(() => {
        el.classList.remove('show');
        // 淡出（0.2s）後清空：opacity 0 不會把文字移出無障礙樹，留著會讓人在 status 區念到過期訊息。
        el._tClear = setTimeout(() => { el.textContent = ''; }, 200);
    }, ms);
}

function showErrorToast(msg) {
    showToast(msg, 4000, true);
}

// 失敗只告訴使用者「哪個動作失敗、怎麼辦」；err.message 是程式或 Worker 的內部
// 訊息（例：null is not an object…、UNIQUE constraint failed），一律不上畫面，只進 console。
// 只有 app.js 自己寫給使用者看的 err.userMessage 會原樣顯示。429 目前只有 /api/places/* 的
// 每人限流會回，所以換成「稍候再試」；之後別的路徑也限流時要重看這句。
function failureText(action, err) {
    if (err?.userMessage) return `${action}失敗：${err.userMessage}`;
    if (err?.status === 429) return `${action}太頻繁，請稍候再試`;
    return `${action}失敗，請再試一次`;
}

function showFailureToast(action, err) {
    console.error(err);
    showErrorToast(failureText(action, err));
}

// 對話框開著時把背景設成 inert：Tab、點擊、螢幕閱讀器都進不去。#toastMsg 不設，
// 對話框開著時跳出的 toast 才念得出來。回傳還原函式；只還原這次設的
// （疊兩層時外層的 inert 不受影響）。
function inertBackground(backdrop) {
    const set = [...document.body.children].filter(el =>
        el !== backdrop && el.id !== 'toastMsg' && !el.hasAttribute('inert'));
    set.forEach(el => el.setAttribute('inert', ''));
    return () => set.forEach(el => el.removeAttribute('inert'));
}

// 取代原生 confirm()：resolve(true) = 確認。message 以 textContent 塞入，
// 換行靠 .confirm-dialog-message 的 white-space: pre-line 呈現。
function confirmDialog({ title = '確認', message = '', confirmText = '確認', cancelText = '取消', danger = false } = {}) {
    return new Promise(resolve => {
        const opener = document.activeElement;
        const backdrop = document.createElement('div');
        backdrop.className = 'modal-backdrop-custom';
        backdrop.innerHTML = `
            <div class="modal-shell confirm-dialog" role="dialog" aria-modal="true"
                 aria-labelledby="confirm-dialog-title">
                <header class="modal-header">
                    <h3 id="confirm-dialog-title">${escapeHtml(title)}</h3>
                </header>
                <div class="modal-body">
                    <p class="confirm-dialog-message"></p>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-outline-secondary" data-confirm="cancel">${escapeHtml(cancelText)}</button>
                        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="ok">${escapeHtml(confirmText)}</button>
                    </div>
                </div>
            </div>`;
        backdrop.querySelector('.confirm-dialog-message').textContent = message;

        const onKey = e => { if (e.key === 'Escape') close(false); };
        const close = result => {
            document.removeEventListener('keydown', onKey);
            backdrop.remove();
            document.body.classList.remove('modal-open-custom');
            restoreBackground();
            opener?.focus?.();
            resolve(result);
        };
        backdrop.addEventListener('click', e => { if (e.target === backdrop) close(false); });
        backdrop.querySelector('[data-confirm="cancel"]').addEventListener('click', () => close(false));
        backdrop.querySelector('[data-confirm="ok"]').addEventListener('click', () => close(true));
        document.addEventListener('keydown', onKey);

        document.body.appendChild(backdrop);
        document.body.classList.add('modal-open-custom');
        const restoreBackground = inertBackground(backdrop);
        backdrop.querySelector('[data-confirm="cancel"]').focus();
    });
}

// ─── API client ──────────────────────────────────────────────────────────────
// 前端與 API 同源（同一支 Worker 同時服務 public/ 與 /api/*），所以沒有 base URL、
// 沒有 CORS，也沒有任何憑證留在瀏覽器裡。
// 認證失敗時的重載只做一次。Access 的 session 正常過期會收斂（頂層導航去 Google
// 再回來），但「Access 放行、Worker 拒絕」不會 —— ACCESS_AUD 設錯或 JWKS 抓不到時
// Worker 一直回 401，無條件重載就變成打不完的迴圈，而且使用者看不到任何訊息。
// 第二次起讓錯誤浮上來，由 renderAccessGate 顯示，console 也留得下線索。
const AUTH_RELOAD_KEY = 'coffee-review:auth-reloaded';

function shouldReloadForAuth() {
    try {
        if (sessionStorage.getItem(AUTH_RELOAD_KEY) === '1') return false;
        sessionStorage.setItem(AUTH_RELOAD_KEY, '1');
        return true;
    } catch {
        // 無痕模式等情況下 sessionStorage 可能不可用。寧可不自動重載（使用者還有
        // 擋板上的「重新載入」按鈕），也不要冒迴圈的風險。
        return false;
    }
}

// 成功拿到身分就把記號清掉，下一次真的過期時才還能自動重載。
function clearAuthReloadMark() {
    try {
        sessionStorage.removeItem(AUTH_RELOAD_KEY);
    } catch {
        // 讀不到就算了，這只是最佳化。
    }
}

// 開頁時和 /api/me 同時送出的請求（warmBoot），第一次有人要同一個路徑就直接拿它。
const bootRequests = new Map();

// 第一頁要的資料不必等身分回來才開始抓，省一趟往返；沒登入時 Worker 照樣擋。
function warmBoot() {
    const { parts, query } = parseHash();
    if (['me', 'new', 'plans'].includes(parts[0]) || (parts[0] === 'shops' && parts[1])) return;
    const paths = ['/api/shops'];
    if (!parts.length || parts[0] === 'records') {
        const type = ['cupping', 'tasting', 'session'].includes(query.type) ? query.type : 'all';
        if (!query.q && !query.shop) paths.push(`/api/records?type=${type}`);
    }
    for (const path of paths) {
        const p = apiFetch(path);
        p.catch(() => {}); // 失敗由之後拿它的那一頁處理
        bootRequests.set(path, p);
    }
}

// fresh：一定要伺服器的現況（編輯用），離線時不拿副本頂替。
async function apiFetch(path, { method = 'GET', body, keepalive = false, fresh = false } = {}) {
    if (method === 'GET' && bootRequests.has(path)) {
        const early = bootRequests.get(path);
        bootRequests.delete(path);
        // 提早送的那次失敗就照正常流程再來一次（離線時，那次還不知道是誰，不能用副本）。
        return early.catch(() => apiFetch(path, { fresh }));
    }
    const hasBody = body !== undefined;
    if (method !== 'GET') { // 送出前就標：回應遺失時可能其實寫進去了
        offlineWrites += 1;
        setOfflineStale(true);
    }
    let res;
    try {
        res = await fetch(path, {
            method,
            headers: hasBody
                ? { accept: 'application/json', 'content-type': 'application/json' }
                : { accept: 'application/json' },
            body: hasBody ? JSON.stringify(body) : undefined,
            credentials: 'same-origin',   // 帶上 Cloudflare Access 的 CF_Authorization cookie
            keepalive,                    // app 切到背景時的暫存：頁面被收起也要送完
            // Access 的 session 過期時 /api/* 會 302 到 team domain。預設的 follow 會讓
            // fetch 跟過去，然後因為跨來源沒有 CORS 標頭而 reject 成 TypeError —— 那樣
            // 就偵測不到「該重新登入了」。manual 讓它回一個 type 'opaqueredirect' 的空
            // 回應，判斷得出來。/api/* 自己從不重導，所以不會誤擋正常回應。
            redirect: 'manual',
        });
    } catch (e) {
        return answerOffline(path, { method, fresh }, e);
    }
    if (path === '/api/me') identityFromCopy = false;
    if (!identityFromCopy) showOfflineBar(null);
    if (method !== 'GET') scheduleOfflineRefresh();
    if (identityFromCopy && path !== '/api/me') onBackOnline();
    // 需要重新登入：重新載入整頁，讓瀏覽器走完 Access 的流程。403 是 Access 的「你不在
    // allow-list」頁，同樣只能重走一次。
    if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
        await clearOfflineCopy(); // 登入過期：重新登入後會再存一份
        if (shouldReloadForAuth()) window.location.reload();
        throw new Error('session_expired');
    }
    if (res.status === 204) return null;
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
        // code：23505 = 重複（unique）、23503 = 還有別的資料連著（foreign key）。
        throw Object.assign(new Error(payload.error || res.statusText), {
            code: payload.code,
            status: res.status,
        });
    }
    return payload;
}

const enc = encodeURIComponent;

// ─── 離線副本（#148） ────────────────────────────────────────────────────────
// 有網路時存一份自己的全部資料（GET /api/export）在這台裝置；斷線時唯讀頁面從這份回答。
// 會編輯的畫面不准用（apiFetch 的 fresh）：拿舊副本去改，連上後存檔會蓋掉伺服器上較新的內容。
// 登出、換人、登入過期都會刪掉；超過 OFFLINE_KEEP_MS 沒更新就不再使用。
const OFFLINE_CACHE = 'coffee-offline';
const OFFLINE_KEY = '/offline-copy';
const OFFLINE_REFRESH_MS = 60 * 60 * 1000;
const OFFLINE_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
// 有寫入還沒反映到副本。放 localStorage：存檔後馬上關掉 app，下次開也知道要更新。
const OFFLINE_STALE_KEY = 'coffee-review:offline-stale';

let offlineWrites = 0;          // 寫入次數；更新途中又有寫入，就還是舊的
let offlineTimer = null;
let offlineSaving = null;
let identityFromCopy = false;   // 目前的身分是從副本來的，還沒向伺服器確認

function setOfflineStale(stale) {
    try {
        if (stale) localStorage.setItem(OFFLINE_STALE_KEY, '1');
        else localStorage.removeItem(OFFLINE_STALE_KEY);
    } catch { /* 存不了：最慢一小時後照樣更新 */ }
}

function isOfflineStale() {
    try {
        return localStorage.getItem(OFFLINE_STALE_KEY) === '1';
    } catch {
        return false;
    }
}

async function readOfflineCopy() {
    try {
        const res = await caches.match(OFFLINE_KEY, { cacheName: OFFLINE_CACHE });
        const copy = res ? await res.json() : null;
        if (copy && Date.now() - copy.savedAt >= OFFLINE_KEEP_MS) {
            await clearOfflineCopy();
            return null;
        }
        return copy;
    } catch {
        return null; // 沒有 Cache API 或被封鎖：就是沒有離線副本
    }
}

async function clearOfflineCopy() {
    try {
        await caches.delete(OFFLINE_CACHE);
    } catch { /* 沒有 Cache API 就沒有東西要刪 */ }
}

// 連續存檔（例如杯測暫存）只在停下來之後更新一次。
function scheduleOfflineRefresh(ms = 5000) {
    clearTimeout(offlineTimer);
    offlineTimer = setTimeout(refreshOfflineCopy, ms);
}

function refreshOfflineCopy() {
    offlineSaving ??= saveOfflineCopy().finally(() => { offlineSaving = null; });
    return offlineSaving;
}

async function saveOfflineCopy() {
    const user = state.user;
    if (!user || identityFromCopy || !('caches' in window)) return;
    const old = await readOfflineCopy();
    if (old && old.user.id !== user.id) await clearOfflineCopy();
    else if (old && !isOfflineStale() && Date.now() - old.savedAt < OFFLINE_REFRESH_MS) return;
    const writes = offlineWrites;
    try {
        const data = await apiFetch('/api/export', { fresh: true });
        // 這個分頁以為的人和伺服器認得的人不同（別的分頁換人登入了）：不能存成他的。
        if (data.user_id !== user.id || currentUserId() !== user.id) return;
        const body = JSON.stringify({ user, savedAt: Date.now(), data });
        await (await caches.open(OFFLINE_CACHE)).put(OFFLINE_KEY, new Response(body, { headers: { 'content-type': 'application/json' } }));
        // 存的時候剛好登出：這個分頁或別的分頁刪過了，不能又留一份。
        if (currentUserId() !== user.id) await clearOfflineCopy();
        else if (writes === offlineWrites) setOfflineStale(false);
    } catch (e) {
        console.warn('離線副本沒有更新：', e);
    }
}

// 別的分頁登出時，這個分頁也停手（它手上可能正有一份要寫回去）。
const signOutChannel = 'BroadcastChannel' in window ? new BroadcastChannel('coffee-review:sign-out') : null;
signOutChannel?.addEventListener('message', async () => {
    clearTimeout(offlineTimer);
    state.user = null;
    ['cupping', 'tasting'].forEach(clearFormDraft);
    await offlineSaving;
    await clearOfflineCopy();
});

// 用副本回答一個 GET，形狀和 Worker 一樣；答不出來回 undefined。
function offlineAnswer(copy, path) {
    const { data, user } = copy;
    const url = new URL(path, location.origin);
    const [, , kind, a, b] = url.pathname.split('/').map(decodeURIComponent);
    const byId = (rows, id) => rows.find(r => r.id === id) || null;
    const withCups = s => ({ ...s, cups: data.cupping_session_cups.filter(c => c.session_id === s.id).sort((x, y) => x.position - y.position) });
    if (kind === 'me') return { user_id: user.id, email: user.email, placesEnabled: false };
    if (kind === 'shops' && !a) return data.shops;
    if (kind === 'shops' && b === 'note') return data.shop_notes.find(n => n.shop_id === a) || null;
    if (kind === 'shops' && b === 'beans') return data.cupping_records.filter(r => r.shop_id === a);
    if (kind === 'shops' && !b) return byId(data.shops, a);
    if (kind === 'brew-plans') {
        return a ? byId(data.brew_plans, a) : [...data.brew_plans].sort((x, y) => String(y.updated_at || '').localeCompare(String(x.updated_at || '')));
    }
    if (kind === 'sessions' && a) {
        const s = byId(data.cupping_sessions, a);
        return s && withCups(s);
    }
    if (kind !== 'records') return undefined;
    if (a) return byId(a === 'tasting' ? data.tasting_records : data.cupping_records, b);
    const type = url.searchParams.get('type') || 'all';
    const shop = url.searchParams.get('shop');
    const tag = (rows, _type) => (type === 'all' || type === _type ? rows.map(r => ({ ...r, _type })) : []);
    const atShop = r => !shop || r.shop_id === shop;
    return [
        ...tag(data.cupping_records.filter(atShop), 'cupping'),
        ...tag(data.tasting_records.filter(atShop), 'tasting'),
        ...tag(data.cupping_sessions.map(withCups)
            .map(s => ({ ...s, cups: s.cups.filter(atShop) })).filter(s => !shop || s.cups.length), 'session'),
    ].sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')));
}

function showOfflineBar(savedAt) {
    let bar = document.getElementById('offline-bar');
    if (!savedAt) {
        bar?.remove();
        return;
    }
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'offline-bar';
        bar.className = 'offline-bar';
        bar.setAttribute('role', 'status');
        document.body.prepend(bar);
    }
    const at = new Date(savedAt);
    bar.textContent = `目前離線，只能查看。資料是 ${fmtDate(at.toISOString())} ${formatClockTime(at)} 存的。`;
}

// 連不上時：唯讀頁面的 GET 用副本回答；其他的說清楚原因，畫面上的內容還在，連上再試即可。
async function answerOffline(path, { method, fresh }, error) {
    if (method !== 'GET' || fresh) throw Object.assign(error, { userMessage: '目前離線，連上網路後再試一次' });
    const copy = await readOfflineCopy();
    // 身分還沒確定時只回答「我是誰」；其他請求要等身分確定而且是同一個人。
    const allowed = copy && (path === '/api/me' ? !state.user : state.user?.id === copy.user.id);
    const answer = allowed ? offlineAnswer(copy, path) : undefined;
    if (answer === undefined) throw error;
    if (path === '/api/me') identityFromCopy = true;
    showOfflineBar(copy.savedAt);
    return answer;
}

// 網路回來：先確認身分，再重畫目前這頁。只有「正在顯示副本」的唯讀頁面才重畫，
// 表單、計劃編輯、計時中的畫面都不動。
// 好幾個請求可能同時成功，只跑一次；身分還沒確認到就先不重畫，下一個成功的請求會再試。
let goingOnline = null;
function onBackOnline() {
    goingOnline ??= confirmOnline().finally(() => { goingOnline = null; });
    return goingOnline;
}

async function confirmOnline() {
    if (!identityFromCopy && !document.getElementById('offline-bar')) return;
    showOfflineBar(null);
    const before = currentUserId();
    await initAuth();
    if (identityFromCopy) return;
    scheduleOfflineRefresh();
    if (currentUserId() !== before) return; // 換人時 setSessionUser 已經重畫過
    const { parts } = parseHash();
    const busy = state.currentForm || ['new', 'plans'].includes(parts[0]) || parts[2] === 'edit';
    // eslint-disable-next-line local/guard-after-await -- 就是要重畫「現在」這一頁，busy 已排除會丟內容的頁面
    if (!busy) renderRoute();
}

// ─── Google Places（經 Worker 代理） ─────────────────────────────────────────
// API key 只在 Worker。回來的地點已經攤平：displayName 是字串、location 是 { lat, lng }。
let placesEnabled = false;
function isGoogleMapsReady() {
    return placesEnabled;
}

// near：有位置時優先找附近的。只給到小數第 3 位（約 100 公尺）。
async function placesSearchText(query, near = null) {
    const round = n => Math.round(n * 1000) / 1000;
    const body = near ? { query, near: { lat: round(near.lat), lng: round(near.lng) } } : { query };
    const res = await apiFetch('/api/places/search', { method: 'POST', body });
    return res?.places || [];
}

function placesDetails(placeId) {
    return apiFetch(`/api/places/${enc(placeId)}`);
}

// ─── API layer ───────────────────────────────────────────────────────────────
// 擁有者（user_id / created_by）由 Worker 從登入身分蓋上；前端送了也會被白名單濾掉。
const api = {
    listShops() {
        return apiFetch('/api/shops');
    },

    // 找不到時是 null（Worker 回 200 null）。
    getShop(id) {
        return apiFetch(`/api/shops/${enc(id)}`);
    },

    createShop(payload) {
        return apiFetch('/api/shops', { method: 'POST', body: payload });
    },

    updateShop(id, payload) {
        return apiFetch(`/api/shops/${enc(id)}`, { method: 'PATCH', body: payload });
    },

    deleteShop(id) {
        return apiFetch(`/api/shops/${enc(id)}`, { method: 'DELETE' });
    },

    // withEvaluations：多拉 evaluations / observation（體積大），場次內嵌的杯也一起。算風味才需要。
    // withSearch：記錄列表有搜尋字時才帶，多拉全文搜尋要比對的文字欄位（隱含 withEvaluations）。
    // withBrew：多拉豆子資訊與沖煮參數（我的豆子、口味偏好）。
    // shopId：只要連到這家店的（場次只帶連到這家店的杯）。
    // 三種類型的合併與排序都在 Worker 做。
    listRecords({ type = 'all', withEvaluations = false, withSearch = false, withBrew = false, shopId = null } = {}) {
        const qs = new URLSearchParams({ type });
        if (withEvaluations) qs.set('withEvaluations', '1');
        if (withSearch) qs.set('withSearch', '1');
        if (withBrew) qs.set('withBrew', '1');
        if (shopId) qs.set('shop', shopId);
        return apiFetch(`/api/records?${qs}`);
    },

    getRecord(type, id) {
        return apiFetch(`/api/records/${enc(type)}/${enc(id)}`);
    },

    createRecord(type, payload) {
        return apiFetch(`/api/records/${enc(type)}`, { method: 'POST', body: payload });
    },

    updateRecord(type, id, payload) {
        return apiFetch(`/api/records/${enc(type)}/${enc(id)}`, { method: 'PATCH', body: payload });
    },

    deleteRecord(type, id) {
        return apiFetch(`/api/records/${enc(type)}/${enc(id)}`, { method: 'DELETE' });
    },

    // 杯測場次：場次 + 內嵌的杯（Worker 已依 position 排好）。
    getSession(id, { fresh } = {}) {
        return apiFetch(`/api/sessions/${enc(id)}`, { fresh });
    },

    // 新增與編輯共用。場次與杯的 id 都由前端產生，Worker 端是一個交易：失敗（含「寫入成功但
    // 回應遺失」）不會留下半截場次，按儲存重送即可。cups 至少一杯。
    saveSession(id, session, cups, { keepalive } = {}) {
        return apiFetch(`/api/sessions/${enc(id)}`, { method: 'PUT', body: { session, cups }, keepalive });
    },

    deleteSession(id) {
        return apiFetch(`/api/sessions/${enc(id)}`, { method: 'DELETE' });
    },

    // 店家筆記：每人每店最多一筆，擁有者由 Worker 決定。
    getShopNote(shopId, { fresh } = {}) {
        return apiFetch(`/api/shops/${enc(shopId)}/note`, { fresh });
    },

    upsertShopNote(shopId, payload) {
        return apiFetch(`/api/shops/${enc(shopId)}/note`, { method: 'PUT', body: payload });
    },

    // 沖煮計劃（#145）。內建手沖法不在 API，是 BUILTIN_BREW_PLANS。
    listBrewPlans() {
        return apiFetch('/api/brew-plans');
    },

    getBrewPlan(id, { fresh } = {}) {
        return apiFetch(`/api/brew-plans/${enc(id)}`, { fresh });
    },

    createBrewPlan(payload) {
        return apiFetch('/api/brew-plans', { method: 'POST', body: payload });
    },

    updateBrewPlan(id, payload) {
        return apiFetch(`/api/brew-plans/${enc(id)}`, { method: 'PATCH', body: payload });
    },

    deleteBrewPlan(id) {
        return apiFetch(`/api/brew-plans/${enc(id)}`, { method: 'DELETE' });
    },
};

// ─── Auth (Cloudflare Access) ────────────────────────────────────────────────
// 登入完全由 Cloudflare Access 處理：未認證的請求在邊緣就被導去 Google，app.js
// 根本不會執行到。這裡只負責把「我是誰」讀回來給 UI 與擋板用。
function currentUserId() {
    return state.user?.id ?? null;
}

function isSignedIn() {
    return !!state.user;
}

// bootstrap 期間（initAuth 尚未回來）先不重繪：首次 render 由 bootstrap 自己發。
let authBootstrapped = false;

function setSessionUser(user) {
    const nextId = user?.id ?? null;
    const changed = currentUserId() !== nextId;
    state.user = user || null;
    // 身分改變會改變每一頁能看到什麼，所以一律重繪。
    if (authBootstrapped && changed) renderRoute();
}

// 登入頁不在這支 app 裡。重新載入會讓邊緣的 Access 接手，把使用者送去 Google。
function retrySignIn() {
    window.location.reload();
}

// 先刪再等：等的時候頁面被關掉也已經刪過；還在路上的更新結束後再刪一次。
async function signOutUser() {
    clearTimeout(offlineTimer);
    state.user = null;
    signOutChannel?.postMessage('bye');
    ['cupping', 'tasting'].forEach(clearFormDraft);
    await clearOfflineCopy();
    if (offlineSaving) {
        await Promise.race([offlineSaving, new Promise(resolve => setTimeout(resolve, 2000))]);
        await clearOfflineCopy();
    }
    window.location.assign('/cdn-cgi/access/logout');
}

async function initAuth() {
    // 開場 fire-and-forget；失敗就維持未登入狀態、由擋板顯示訊息，不打斷首屏，
    // 也不冒 unhandled rejection。
    try {
        const me = await apiFetch('/api/me');
        clearAuthReloadMark();
        placesEnabled = !!me?.placesEnabled;
        setSessionUser(me?.user_id ? { id: me.user_id, email: me.email } : null);
    } catch (e) {
        console.error('initAuth 失敗：', e);
    }
}

// ─── 加入主畫面（#172）──────────────────────────────────────────────────────
// 只在設定頁顯示，絕不主動提醒。iPadOS 的 Safari 回報桌面 Mac 的 UA，靠觸控點數分辨。
function installStatus({ standalone, installed, hasPrompt, userAgent, maxTouchPoints }) {
    if (standalone || installed) return 'installed';
    if (hasPrompt) return 'prompt';
    const ua = userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return 'ios';
    return null;
}

// 攔下的 beforeinstallprompt；prompt() 只能用一次，用完就丟。
let deferredInstallPrompt = null;
let appInstalledThisVisit = false;

function currentInstallStatus() {
    return installStatus({
        standalone: window.matchMedia?.('(display-mode: standalone)').matches
            || window.navigator.standalone === true,
        installed: appInstalledThisVisit,
        hasPrompt: !!deferredInstallPrompt,
        userAgent: window.navigator.userAgent,
        maxTouchPoints: window.navigator.maxTouchPoints || 0,
    });
}

// 設定頁開著才重繪；其他頁面一律不動。看路由而不是 .account-card：登入擋板也用那個 class。
function rerenderSettingsIfOpen() {
    if (parseHash().parts[0] !== 'me') return;
    const root = document.getElementById('app');
    if (root) viewAccount(root);
}

async function promptInstall() {
    const evt = deferredInstallPrompt;
    if (!evt) return;
    deferredInstallPrompt = null;
    try {
        await evt.prompt();
        const { outcome } = await evt.userChoice;
        if (outcome === 'accepted') appInstalledThisVisit = true;
    } catch (e) {
        console.error('安裝提示失敗：', e);
    } finally {
        rerenderSettingsIfOpen();
    }
}

// 在啟動時就掛上：事件可能在使用者打開設定頁之前觸發。
// preventDefault() 壓掉瀏覽器自己的安裝提示，安裝只從設定頁進入。
window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    rerenderSettingsIfOpen();
});
window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    appInstalledThisVisit = true;
    rerenderSettingsIfOpen();
});

// 設定頁清單裡的一列；沒有可提供的（Firefox、桌面 Safari）就整列不出現。
function installRowMarkup(install) {
    if (!install) return '';
    let detail = '';
    if (install === 'installed') {
        detail = '<span class="account-row-end"><i class="bi bi-check-circle me-1" aria-hidden="true"></i>已安裝</span>';
    } else if (install === 'prompt') {
        detail = `<button type="button" class="btn btn-sm btn-outline-primary account-row-end" id="account-install-btn">
            <i class="bi bi-download me-1" aria-hidden="true"></i>安裝
        </button>`;
    }
    const iosHint = install === 'ios'
        ? `<p class="account-row-hint">點瀏覽器的分享按鈕
            <i class="bi bi-box-arrow-up" aria-hidden="true"></i>，再選「加入主畫面」。</p>`
        : '';
    return `<div class="list-group-item account-row">
        <div class="account-row-main"><i class="bi bi-phone" aria-hidden="true"></i>加入主畫面${detail}</div>
        ${iosHint}
    </div>`;
}

// ─── View: 設定 ──────────────────────────────────────────────────────────────
// Cloudflare Access 的 application token 只帶 email，沒有姓名與頭像
// （那些要另外打 get-identity，為了一張頭像不值得多一次 subrequest）。
const THEME_OPTIONS = [['auto', '自動'], ['light', '淺色'], ['dark', '深色']];

// 偏好的讀寫在 theme.js（要比樣式先跑）；這裡只有設定頁的切換列。
function themeRowMarkup(theme) {
    if (!theme) return '';
    return `<div class="list-group-item account-row">
        <div class="theme-row"><i class="bi bi-circle-half" aria-hidden="true"></i><span id="theme-label">外觀</span>
            <div class="stats-toggle" role="group" aria-labelledby="theme-label">${THEME_OPTIONS.map(([id, label]) =>
        `<button type="button" class="stats-toggle-btn" data-theme-pref="${id}" aria-pressed="${id === theme}">${label}</button>`).join('')}</div>
        </div>
        <p class="account-row-hint">自動：跟著手機或電腦的系統設定。</p>
    </div>`;
}

function accountMarkup({ user, install = null, theme = null }) {
    if (!user) {
        return `<div class="card account-card"><div class="card-body text-center">
            <i class="bi bi-person-circle account-avatar-placeholder" aria-hidden="true"></i>
            <h2 class="card-title">設定</h2>
            <p class="text-muted">尚未取得登入身分，重新載入即可。</p>
            <button type="button" class="btn btn-primary" id="account-signin">
                <i class="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>重新載入
            </button>
        </div></div>`;
    }
    const email = user.email || '';
    return `<div class="card account-card"><div class="card-body text-center">
        <i class="bi bi-person-circle account-avatar-placeholder" aria-hidden="true"></i>
        <h2 class="card-title">設定</h2>
        ${email ? `<p class="text-muted account-email mb-0">${escapeHtml(email)}</p>` : ''}
    </div></div>
    <div class="list-group account-list">
        <a class="list-group-item list-group-item-action account-row" href="#/stats">
            <div class="account-row-main"><i class="bi bi-bar-chart-line" aria-hidden="true"></i>我的數據<i class="bi bi-chevron-right account-row-end" aria-hidden="true"></i></div>
        </a>
        <a class="list-group-item list-group-item-action account-row" href="#/beans">
            <div class="account-row-main"><i class="bi bi-cup-hot" aria-hidden="true"></i>我的豆子<i class="bi bi-chevron-right account-row-end" aria-hidden="true"></i></div>
        </a>
        <a class="list-group-item list-group-item-action account-row" href="#/cards">
            <div class="account-row-main"><i class="bi bi-lightbulb" aria-hidden="true"></i>風味練習<i class="bi bi-chevron-right account-row-end" aria-hidden="true"></i></div>
        </a>
        ${themeRowMarkup(theme)}
        ${installRowMarkup(install)}
        ${exportRowMarkup()}
    </div>
    <div class="list-group account-list">
        <button type="button" class="list-group-item list-group-item-action account-row" id="account-signout">
            <div class="account-row-main"><i class="bi bi-box-arrow-right" aria-hidden="true"></i>登出</div>
        </button>
    </div>`;
}

function viewAccount(root) {
    root.innerHTML = accountMarkup({
        user: state.user, install: currentInstallStatus(), theme: window.coffeeTheme?.get(),
    });
    root.querySelectorAll('[data-theme-pref]').forEach(btn => btn.addEventListener('click', () => {
        window.coffeeTheme.set(btn.dataset.themePref);
        root.querySelectorAll('[data-theme-pref]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    }));
    root.querySelectorAll('[data-export]').forEach(btn =>
        btn.addEventListener('click', () => exportMyData(btn.dataset.export, btn)));
    document.getElementById('account-signin')?.addEventListener('click', retrySignIn);
    document.getElementById('account-signout')?.addEventListener('click', signOutUser);
    document.getElementById('account-install-btn')?.addEventListener('click', promptInstall);
}

// ─── View: 我的數據 (#/stats) ────────────────────────────────────────────────
function statsMarkup(stats) {
    const avg = typeof stats.avgScore === 'number' ? stats.avgScore.toFixed(1) : '—';
    const empty = stats.total === 0
        ? `<div class="empty-state">
            <i class="bi bi-journal-plus" aria-hidden="true"></i>還沒有任何記錄
            <div><a class="btn btn-primary mt-3" href="#/new">
                新增第一筆記錄
            </a></div>
        </div>`
        : '';
    return `
        <div class="stats-header">
            <h2 class="stats-title">我的數據</h2>
        </div>
        <div class="card stats-list">
            <div class="stats-row">
                <span class="stats-label"><i class="bi bi-shop" aria-hidden="true"></i>記錄過的店家</span>
                <span class="stats-num">${stats.shopCount}</span>
            </div>
            <div class="stats-row">
                <span class="stats-label"><i class="bi bi-collection" aria-hidden="true"></i>已完成記錄</span>
                <span class="stats-num">${stats.total}</span>
            </div>
            <div class="stats-row stats-row-sub">
                <span class="stats-label">${TYPE_LABELS.cupping}</span>
                <span class="stats-num">${stats.cupping}</span>
            </div>
            <div class="stats-row stats-row-sub">
                <span class="stats-label">${TYPE_LABELS.tasting}</span>
                <span class="stats-num">${stats.tasting}</span>
            </div>
            <div class="stats-row stats-row-sub">
                <span class="stats-label">${TYPE_LABELS.session}</span>
                <span class="stats-num">${stats.sessions} <small>場 · ${stats.sessionCups} 杯</small></span>
            </div>
            <div class="stats-row">
                <span class="stats-label"><i class="bi bi-award" aria-hidden="true"></i>我的平均分數</span>
                <span class="stats-num">${avg}</span>
            </div>
        </div>
        ${empty}`;
}

const STATS_TABS = [
    { id: 'dist', label: '分數分布' },
    { id: 'trend', label: '每月平均' },
    { id: 'rank', label: '店家排行' },
    { id: 'flavor', label: '風味偏好' },
];

function statsChartEmpty(text) {
    return `<div class="stats-chart-empty"><i class="bi bi-bar-chart" aria-hidden="true"></i>${text}</div>`;
}

function statsDistMarkup(distribution) {
    const max = Math.max(...distribution.map(d => d.count));
    const body = max === 0
        ? statsChartEmpty('還沒有評分過的記錄')
        : distribution.map(({ tier, count }) => `
            <div class="stats-dist-row">
                <span class="stats-dist-medal ${tier.cssClass}">${tier.medal}</span>
                <span class="stats-dist-range">${tier.label}</span>
                <span class="stats-dist-track"><span class="stats-dist-bar ${tier.cssClass}" style="width: ${(count / max) * 100}%"></span></span>
                <span class="stats-dist-count">${count}</span>
            </div>`).join('');
    return `<p class="stats-note">杯測場次以每一杯計；未評分的不算</p>${body}`;
}

// 12 個月的折線：只連相鄰且都有值的月份，沒有評分的月份留空、線斷開。
// 縱軸依資料上下各留 1 分，格線只標整數偶數分。
function statsTrendMarkup(months) {
    const values = months.map(m => m.avg).filter(v => v !== null);
    if (!values.length) {
        return `<p class="stats-note">最近 12 個月</p>${statsChartEmpty('最近 12 個月沒有評分記錄')}`;
    }
    const W = 320, H = 150, left = 24, right = 8, top = 8, bottom = 22;
    const lo = Math.floor(Math.min(...values) - 1);
    const hi = Math.ceil(Math.max(...values) + 1);
    const x = i => left + (i * (W - left - right)) / (months.length - 1);
    const y = v => top + ((hi - v) * (H - top - bottom)) / (hi - lo);
    let grid = '';
    for (let v = Math.ceil(lo / 2) * 2; v <= hi; v += 2) {
        grid += `<line class="stats-trend-grid" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}"></line>
            <text class="stats-trend-axis" x="${left - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text>`;
    }
    let path = '';
    let dots = '';
    months.forEach((m, i) => {
        if (m.avg === null) return;
        path += `${i > 0 && months[i - 1].avg !== null ? 'L' : 'M'}${x(i)} ${y(m.avg)} `;
        dots += `<circle class="stats-trend-dot" cx="${x(i)}" cy="${y(m.avg)}" r="3"><title>${m.label} ${m.avg.toFixed(1)}</title></circle>`;
    });
    const labels = months.map((m, i) =>
        `<text class="stats-trend-axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${m.label}</text>`).join('');
    return `<p class="stats-note">最近 12 個月</p>
        <svg class="stats-trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="最近 12 個月每月平均分數">
            ${grid}<path class="stats-trend-line" d="${path.trim()}"></path>${dots}${labels}
        </svg>
        <p class="stats-note stats-trend-foot">空白的月份 = 那個月沒有評分記錄</p>`;
}

function statsRankMarkup(rankings, mode) {
    if (!rankings.count.length) return statsChartEmpty('還沒有記錄過店家');
    const toggle = [['avg', '平均分'], ['count', '筆數']].map(([id, label]) =>
        `<button type="button" class="stats-toggle-btn" data-stats-mode="${id}" aria-pressed="${id === mode}">${label}</button>`).join('');
    const rows = rankings[mode];
    const body = rows.length
        ? rows.map((r, i) => {
            const avg = r.avgScore !== null ? r.avgScore.toFixed(1) : '—';
            const [main, sub] = mode === 'avg' ? [avg, `${r.total} 筆`] : [`${r.total} 筆`, avg];
            return `<a class="stats-rank-row" href="#/shops/${encodeURIComponent(r.shopId)}">
                <span class="stats-rank-no">${i + 1}</span>
                <span class="stats-rank-name">${escapeHtml(shopName(r.shopId))}</span>
                <span class="stats-rank-main">${main}</span>
                <span class="stats-rank-sub">${sub}</span>
            </a>`;
        }).join('')
        : statsChartEmpty('還沒有評分過的店家記錄');
    return `<div class="stats-rank-head">
            <p class="stats-note">前 5 家 · 點店名看店家頁</p>
            <div class="stats-toggle" role="group" aria-label="排行依據">${toggle}</div>
        </div>${body}`;
}

// SVG 文字的估計寬度：中文字一個字號寬，數字約 0.56 個，其他符號（空白、·、%）抓 4px。
function svgTextWidth(text, fontSize) {
    return [...text].reduce((w, ch) => w + (/[0-9]/.test(ch) ? fontSize * 0.56 : ch.charCodeAt(0) > 0x2e80 ? fontSize : 4), 0);
}

// 8 個大類的 treemap：面積 = 次數，色塊照風味輪的大類顏色、白字，不能點。
// 文字分三級：放得下兩行就「類別名」＋「N 次 · P%」，只放得下名稱就只有名稱，再小就沒字
// （數字靠 <title> 和整張圖的 aria-label 補）。
function statsFlavorMarkup(categories) {
    const note = '<p class="stats-note">風味＋香氣的勾選次數；杯測場次以每一杯計</p>';
    const total = categories.reduce((n, c) => n + c.count, 0);
    if (total === 0) return note + statsChartEmpty('還沒有勾選過風味');
    const W = 320, H = 200;
    const items = categories.filter(c => c.count > 0).sort((a, b) => b.count - a.count);
    const blocks = treemapLayout(items, W, H).map(b => {
        // 色塊之間留 2px 縫：四邊各內縮 1px。
        const x = b.x + 1, y = b.y + 1, w = Math.max(0, b.w - 2), h = Math.max(0, b.h - 2);
        const name = escapeHtml(b.name);
        const sub = `${b.count} 次 · ${Math.round((b.count / total) * 100)}%`;
        const nameW = b.name.length * 11 + 12;
        const cx = x + w / 2, cy = y + h / 2;
        let text = '';
        if (h >= 36 && w >= Math.max(56, nameW, svgTextWidth(sub, 10) + 8)) {
            text = `<text class="stats-flavor-name" x="${cx}" y="${cy - 2}" text-anchor="middle">${name}</text>
                <text class="stats-flavor-sub" x="${cx}" y="${cy + 11}" text-anchor="middle">${sub}</text>`;
        } else if (h >= 20 && w >= nameW) {
            text = `<text class="stats-flavor-name" x="${cx}" y="${cy + 4}" text-anchor="middle">${name}</text>`;
        }
        return `<g fill="${flavorTextColor(b.color)}"><title>${name} ${b.count} 次</title>
            <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${b.color}"></rect>${text}</g>`;
    }).join('');
    const label = `風味類別占比：${items.map(c => `${escapeHtml(c.name)} ${c.count} 次`).join('、')}`;
    return `${note}<svg class="stats-flavor-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${blocks}</svg>`;
}

function statsChartsMarkup({ tab, mode, distribution, months, rankings, flavorCategories }) {
    // 只有選中的分頁在 Tab 順序裡，分頁之間用方向鍵移動（ARIA tabs 的鍵盤模型）。
    const tabs = STATS_TABS.map(t => `<button type="button" role="tab" class="stats-tab"
        id="stats-tab-${t.id}" data-stats-tab="${t.id}" aria-controls="stats-panel"
        aria-selected="${t.id === tab}" tabindex="${t.id === tab ? 0 : -1}">${t.label}</button>`).join('');
    const panel = tab === 'trend' ? statsTrendMarkup(months)
        : tab === 'rank' ? statsRankMarkup(rankings, mode)
        : tab === 'flavor' ? statsFlavorMarkup(flavorCategories)
        : statsDistMarkup(distribution);
    return `<div class="card stats-charts">
        <div class="stats-tabs" role="tablist">${tabs}</div>
        <div class="stats-panel" id="stats-panel" role="tabpanel" aria-labelledby="stats-tab-${tab}">${panel}</div>
    </div>`;
}

// 分頁與排序只存在這次進頁的區域變數裡：切換只重畫卡片、不重打 API，
// 離開再進 #/stats 一律從「分數分布」「平均分」開始。
function mountStatsCharts(box, records) {
    const flat = flattenSessionCups(records);
    const charts = {
        tab: 'dist',
        mode: 'avg',
        distribution: scoreDistribution(flat),
        months: monthlyAverages(flat),
        rankings: { avg: rankShops(flat, 'avg'), count: rankShops(flat, 'count') },
        flavorCategories: flavorCategoryCounts(flat),
    };
    const draw = (focusSelector) => {
        box.innerHTML = statsChartsMarkup(charts);
        if (focusSelector) box.querySelector(focusSelector)?.focus();
    };
    // 監聽掛在容器上（事件委派），重畫內容不會疊加監聽。
    box.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-stats-tab]');
        if (tab) {
            charts.tab = tab.dataset.statsTab;
            draw(`[data-stats-tab="${charts.tab}"]`);
            return;
        }
        const mode = e.target.closest('[data-stats-mode]');
        if (mode) {
            charts.mode = mode.dataset.statsMode;
            draw(`[data-stats-mode="${charts.mode}"]`);
        }
    });
    box.addEventListener('keydown', (e) => {
        if (!e.target.closest('[data-stats-tab]') || e.altKey || e.ctrlKey || e.metaKey) return;
        const i = STATS_TABS.findIndex(t => t.id === charts.tab);
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: STATS_TABS.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        charts.tab = STATS_TABS[(next + STATS_TABS.length) % STATS_TABS.length].id;
        draw(`[data-stats-tab="${charts.tab}"]`);
    });
    draw();
}

async function viewStats(root) {
    if (renderAccessGate(root)) return;
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    const isCurrent = captureRoute();
    try {
        // refreshShopsCache 失敗只會 warn：排行照樣顯示，店名留空。
        // 風味偏好要 evaluations / observation，沒帶旗標 Worker 不回這兩欄。
        const [records] = await Promise.all([api.listRecords({ type: 'all', withEvaluations: true, withBrew: true }), refreshShopsCache()]);
        if (!isCurrent()) return;
        const stats = summarizePersonalStats(records);
        root.innerHTML = statsMarkup(stats) + (stats.total > 0 ? '<div id="stats-charts"></div><div id="stats-taste"></div>' : '');
        if (stats.total > 0) {
            mountStatsCharts(document.getElementById('stats-charts'), records);
            mountTaste(document.getElementById('stats-taste'), flattenSessionCups(records));
        }
    } catch (e) {
        console.error(e);
        if (!isCurrent()) return;
        root.innerHTML = `<div class="empty-state error">
            <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
            <div><button type="button" class="btn btn-outline-secondary mt-3" id="stats-retry">
                重新載入
            </button></div>
        </div>`;
        document.getElementById('stats-retry').addEventListener('click', () => renderRoute());
    }
}

// ─── 沖煮計劃 (#/plans) ──────────────────────────────────────────────────────
// 資料形狀見 docs/adr/0003（每一步存自己的秒數與本次水量）；詞彙見 GLOSSARY.md「沖煮計劃」。
// 畫面規格是 #146 的「UI 定案」。

function formatBrewRatio(total, dose) {
    if (!dose) return '—';
    const r = Math.round(total / dose * 10) / 10;
    return `1:${Number.isInteger(r) ? r : r.toFixed(1)}`;
}

// 總水量 = 各注本次的加總（四捨五入到 0.1 g）；總時間 = 各步秒數的加總（GLOSSARY）。
function planSummary(plan) {
    const steps = plan.steps || [];
    const pours = steps.filter(s => s.type === 'pour');
    const total = pours.reduce((t, s) => Math.round((t + s.water_g) * 10) / 10, 0);
    return {
        total,
        ratio: formatBrewRatio(total, plan.dose_g),
        pourCount: pours.length,
        endSeconds: steps.reduce((t, s) => t + s.seconds, 0),
    };
}

// 唯讀頁與時間條共用的分塊：一步一塊，開始 = 前面各步秒數的加總，長度 = 自己的秒數。
// cum 是這一步結束時的累計水量，from 是注水前的累計。
function planBlocks(steps) {
    let start = 0;
    let cum = 0;
    return steps.map(s => {
        const end = start + s.seconds;
        const block = s.type === 'wait'
            ? { kind: 'wait', start, end, cum, note: s.note || '' }
            : {
                kind: 'pour', start, end, inc: s.water_g, cum: Math.round((cum + s.water_g) * 10) / 10, from: cum,
                bloom: !!s.bloom, temp: s.water_temp ?? null, note: s.note || '',
            };
        start = end;
        cum = block.cum;
        return block;
    });
}

// 清單、詳細、編輯的時間條。數字都是秒，畫成百分比由呼叫端做。
// 每一步至少 1 秒；編輯中還不合法的格子（空白、0）長度不是正數，就不畫。
function planBar(steps) {
    const blocks = planBlocks(steps);
    const end = planSummary({ steps }).endSeconds;
    const times = [...new Set([...blocks.map(b => b.start), end])];
    return {
        segments: blocks.filter(b => b.end > b.start).map(b => ({ kind: b.kind, start: b.start, end: b.end })),
        amounts: blocks.filter(b => b.kind === 'pour' && b.end > b.start)
            .map(b => ({ at: (b.start + b.end) / 2, text: `+${b.inc} g` })),
        times,
        end,
    };
}

// 清單每一列的「{濾杯} {水溫} 粉 N g 水 N g」。
function brewPlanMeta(plan) {
    const fmt = n => String(Number.isInteger(n) ? n : Math.round(n * 10) / 10);
    return {
        dripper: plan.dripper || '',
        temp: plan.water_temp == null ? '' : plan.water_temp >= 100 ? '沸騰' : `${fmt(plan.water_temp)}°C`,
        dose: fmt(plan.dose_g),
        water: fmt(planSummary(plan).total),
    };
}

// 沖煮記錄的「所依計劃」（#147，docs/adr/0004）：存計劃 id 與名稱，參數抄進記錄既有的五欄，
// 之後計劃改了或刪了，記錄都不變。這五欄在 DB 是 text。沒填濾杯就用計劃名稱當方法。
function brewPlanRecordFields(plan) {
    const s = planSummary(plan);
    return {
        brew_plan_id: plan.id,
        brew_plan_name: plan.name,
        method: plan.dripper || plan.name,
        grind: plan.grind || null,
        water_temp: plan.water_temp == null ? null : String(plan.water_temp),
        ratio: s.ratio,
        extraction_time: String(s.endSeconds),
    };
}

// 內建手沖法：寫死、唯讀，形狀和 API 的一列相同（#143 的表格，作者 2026-10-27 確認）。
// 「複製成我的」以這些值預填新增頁。
const BUILTIN_BREW_PLANS = [
    {
        id: 'builtin-kasuya-4-6', builtin: true, name: '粕谷哲 4:6',
        description: '前 40%（兩注）調甜度與酸度，後 60%（三注）調濃度。',
        dripper: 'V60', grind: '粗', dose_g: 20, water_temp: 92,
        steps: [
            { type: 'pour', seconds: 45, water_g: 60 },
            { type: 'pour', seconds: 45, water_g: 60 },
            { type: 'pour', seconds: 45, water_g: 60 },
            { type: 'pour', seconds: 45, water_g: 60 },
            { type: 'pour', seconds: 30, water_g: 60, note: '移開濾杯' },
        ],
    },
    {
        id: 'builtin-hoffmann-ultimate-v60', builtin: true, name: 'James Hoffmann Ultimate V60（2 杯）',
        description: '悶蒸後分兩段注水，每段 30 秒內注完；最後攪拌、旋轉讓粉床平整。',
        dripper: 'V60', grind: '中細', dose_g: 30, water_temp: 100,
        steps: [
            { type: 'pour', seconds: 45, water_g: 60, bloom: true, note: '輕搖，讓粉全部浸濕' },
            { type: 'pour', seconds: 30, water_g: 240 },
            { type: 'pour', seconds: 30, water_g: 200 },
            { type: 'wait', seconds: 105, note: '湯匙順、逆時針各輕攪一下，再輕轉濾杯，等待滴完' },
        ],
    },
    {
        id: 'builtin-hoffmann-1-cup', builtin: true, name: 'James Hoffmann 1 杯 V60',
        description: '1 杯量；悶蒸後分 4 次小注。',
        dripper: 'V60', grind: '中細', dose_g: 15, water_temp: 100,
        steps: [
            { type: 'pour', seconds: 45, water_g: 50, bloom: true, note: '輕搖' },
            { type: 'pour', seconds: 25, water_g: 50 },
            { type: 'pour', seconds: 20, water_g: 50 },
            { type: 'pour', seconds: 20, water_g: 50 },
            { type: 'pour', seconds: 20, water_g: 50 },
            { type: 'wait', seconds: 50, note: '輕轉濾杯，等待滴完' },
        ],
    },
    {
        id: 'builtin-scott-rao-v60', builtin: true, name: 'Scott Rao V60',
        description: '悶蒸後用力旋轉；第二段等滴落約 70% 才注；最後旋轉讓粉床平整。',
        dripper: 'V60', grind: '中細', dose_g: 20, water_temp: 96,
        steps: [
            { type: 'pour', seconds: 40, water_g: 60, bloom: true, note: '用力旋轉濾杯' },
            { type: 'pour', seconds: 50, water_g: 140, note: '等到滴落約 70%' },
            { type: 'pour', seconds: 30, water_g: 130 },
            { type: 'wait', seconds: 135, note: '輕轉濾杯，等待滴完' },
        ],
    },
];

// 編輯頁的草稿：rows 就是存檔形狀的步驟（複本，改它不會動到內建常數）。copy：「複製成我的」。
function brewPlanDraft(plan, { copy = false } = {}) {
    if (!plan) {
        return {
            name: '', description: '', dripper: '', grind: '', dose_g: 15, water_temp: 93,
            rows: [{ type: 'pour', seconds: 45, water_g: 45 }],
        };
    }
    return {
        name: copy ? `${plan.name}（複製）` : plan.name,
        description: plan.description || '',
        dripper: plan.dripper || '',
        grind: plan.grind || '',
        dose_g: plan.dose_g,
        water_temp: plan.water_temp,
        rows: plan.steps.map(s => ({ ...s })),
    };
}

const textOrNull = v => (typeof v === 'string' && v.trim() ? v.trim() : null);

// 草稿 → POST / PATCH 的 body。選填鍵只在有值時送（與 Worker 的 normalizeStep 一致）。
function brewPlanPayload(draft) {
    const steps = draft.rows.map(r => {
        const note = textOrNull(r.note);
        if (r.type === 'wait') return { type: 'wait', seconds: r.seconds, ...(note ? { note } : {}) };
        return {
            type: 'pour', seconds: r.seconds, water_g: Number(r.water_g),
            ...(r.bloom ? { bloom: true } : {}),
            ...(r.water_temp == null || r.water_temp === '' ? {} : { water_temp: Number(r.water_temp) }),
            ...(note ? { note } : {}),
        };
    });
    return {
        name: draft.name.trim(),
        description: textOrNull(draft.description),
        dripper: textOrNull(draft.dripper),
        grind: textOrNull(draft.grind),
        dose_g: Number(draft.dose_g),
        water_temp: Number(draft.water_temp),
        steps,
        schema_version: 2,
    };
}

const charCount = s => [...(s || '')].length;
const isNum = v => v !== null && v !== '' && Number.isFinite(Number(v));

// 和 Worker 的 normalizePlan 同一套規則，先在畫面上擋（field 是欄位 / 步驟的位置）。
function validateBrewPlanDraft(draft) {
    const errors = [];
    const add = (field, message) => errors.push({ field, message });
    const name = (draft.name || '').trim();
    if (!name) add('name', '請填名稱');
    else if (charCount(name) > 40) add('name', '名稱最多 40 字');
    if (charCount((draft.description || '').trim()) > 500) add('description', '說明最多 500 字');
    if (!isNum(draft.dose_g) || Number(draft.dose_g) <= 0 || Number(draft.dose_g) > 100) add('dose_g', '粉量要大於 0、最多 100 g');
    if (!isNum(draft.water_temp) || Number(draft.water_temp) < 0 || Number(draft.water_temp) > 100) add('water_temp', '水溫要在 0–100°C');
    const rows = draft.rows || [];
    if (rows[0]?.type !== 'pour') add('rows', '第一步要是注水');
    if (rows.length > 30) add('rows', '最多 30 步');
    let total = 0;
    rows.forEach((r, i) => {
        const msgs = [];
        if (!Number.isInteger(r.seconds) || r.seconds < 1 || r.seconds > 600) msgs.push('秒數要是 1–600 的整數');
        if (r.type === 'pour') {
            if (!isNum(r.water_g) || Number(r.water_g) <= 0 || Number(r.water_g) > 2000) msgs.push('這注的水量要大於 0、最多 2000 g');
            else total += Number(r.water_g);
            if (isNum(r.water_temp) && (Number(r.water_temp) < 0 || Number(r.water_temp) > 100)) msgs.push('水溫要在 0–100°C');
        }
        if (charCount((r.note || '').trim()) > 100) msgs.push('備註最多 100 字');
        if (msgs.length) add(`rows.${i}`, msgs.join('；'));
    });
    if (total > 2000) add('rows', '總水量最多 2000 g');
    return errors;
}

function fmtClock(sec) {
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// 秒數框只收整數秒（「90」）；其他（含「1:30」）回 NaN，存檔時擋下。
function parseSeconds(text) {
    const t = String(text ?? '').trim();
    return /^\d+$/.test(t) ? Number(t) : NaN;
}

// 一段多久：N 秒／N 分／N 分 M 秒（不寫 1:30，免得和時間點混淆）。
function fmtSpan(sec) {
    if (sec < 60) return `${sec} 秒`;
    return `${Math.floor(sec / 60)} 分${sec % 60 ? ` ${sec % 60} 秒` : ''}`;
}

function fmtGrams(n) {
    return String(Number.isInteger(n) ? n : Math.round(n * 10) / 10);
}

const BREW_DRIPPERS = ['V60', 'Kalita Wave 185', 'Origami', '聰明濾杯', 'Chemex'];
const BREW_GRINDS = ['細', '中細', '中', '中粗', '粗'];
// 粉量滑桿不等距：10–20 g 每格 0.5 g、佔左邊 2/3；20–40 g 每格 2 g（#146）。
const BREW_DOSES = [
    ...Array.from({ length: 21 }, (_, i) => 10 + i * 0.5),
    ...Array.from({ length: 10 }, (_, i) => 22 + i * 2),
];
const BREW_MAX_STEPS = 30;

function brewTempLabel(t) {
    return t >= 100 ? '沸騰' : `${fmtGrams(t)}°C`;
}

// 時間條。labels：上方標每注 +N g、下方標每個時間點（詳細頁、編輯頁）；清單不標。
function brewBarMarkup(steps, { labels = false } = {}) {
    const bar = planBar(steps);
    const end = bar.end || 1;
    const pct = t => `${(t / end * 100).toFixed(2)}%`;
    const shift = t => (t / end < 0.03 ? '0' : t / end > 0.97 ? '-100%' : '-50%');
    const place = t => `left:${pct(t)};transform:translateX(${shift(t)})`;
    const segs = bar.segments.map(s => `<span class="bp-bar-seg bp-bar-${s.kind}"
        style="left:calc(${pct(s.start)} + 1.5px);width:calc(${pct(s.end - s.start)} - 3px)"></span>`).join('');
    if (!labels) return `<div class="bp-bar" aria-hidden="true">${segs}</div>`;
    return `<div class="bp-bar-labels bp-bar-amounts" aria-hidden="true">${bar.amounts
        .map(a => `<span style="${place(a.at)}">${escapeHtml(a.text)}</span>`).join('')}</div>
        <div class="bp-bar bp-bar-lg" aria-hidden="true">${segs}</div>
        <div class="bp-bar-labels bp-bar-times" aria-hidden="true">${bar.times
        .map(t => `<span style="${place(t)}">${fmtClock(t)}</span>`).join('')}</div>`;
}

// href 為 null：清單頁是主要入口，沒有上一層可回。
function brewBackHeader(href, title, right = '') {
    return `<div class="stats-header bp-header">
        ${href ? `<a class="stats-back" href="${href}" aria-label="返回"><i class="bi bi-chevron-left" aria-hidden="true"></i></a>` : ''}
        <h2 class="stats-title bp-title">${escapeHtml(title)}</h2>
        ${right}
    </div>`;
}

function brewLoadError(root, e) {
    console.error(e);
    root.innerHTML = `<div class="empty-state error">
        <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
        <div><button type="button" class="btn btn-outline-secondary mt-3" id="bp-retry">重新載入</button></div>
    </div>`;
    document.getElementById('bp-retry').addEventListener('click', () => renderRoute());
}

// ─── View: 沖煮計劃清單 (#/plans) ────────────────────────────────────────────
function brewPlanRowMarkup(p) {
    const s = planSummary(p);
    const m = brewPlanMeta(p);
    const lock = p.builtin ? '<i class="bi bi-lock" role="img" aria-label="內建"></i>' : '';
    return `<a class="bp-row" href="#/plans/${enc(p.id)}">
        <span class="bp-row-head">
            <span class="bp-row-name">${lock}${escapeHtml(p.name)}</span>
            <span class="bp-ratio">${s.ratio}</span>
        </span>
        ${brewBarMarkup(p.steps)}
        <span class="bp-row-ends"><span>0:00</span><span>${fmtClock(s.endSeconds)}</span></span>
        <span class="bp-row-meta">
            <span class="bp-row-dripper">${escapeHtml(m.dripper)}</span><span>${m.temp}</span>
            <span>粉 ${m.dose} g</span><span>水 ${m.water} g</span>
        </span>
    </a>`;
}

function brewPlansListMarkup(mine) {
    const mineBody = mine.length
        ? mine.map(brewPlanRowMarkup).join('')
        : '<p class="bp-empty">還沒有自己的計劃。可以從下面的內建手沖法「複製成我的」。</p>';
    return brewBackHeader(null, '沖煮計劃',
        '<a class="btn btn-primary btn-sm bp-new" href="#/plans/new"><i class="bi bi-plus-lg" aria-hidden="true"></i>新增</a>') + `
        <h3 class="bp-section-title">我的計劃</h3>
        <div class="card bp-list">${mineBody}</div>
        <h3 class="bp-section-title">內建手沖法</h3>
        <div class="card bp-list">${BUILTIN_BREW_PLANS.map(brewPlanRowMarkup).join('')}</div>`;
}

async function viewBrewPlans(root) {
    if (renderAccessGate(root)) return;
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    const isCurrent = captureRoute();
    try {
        const mine = await api.listBrewPlans();
        if (!isCurrent()) return;
        root.innerHTML = brewPlansListMarkup(mine || []);
    } catch (e) {
        if (isCurrent()) brewLoadError(root, e);
    }
}

// 自己的計劃找 API；內建的找常數。找不到回 null。
async function findBrewPlan(id) {
    return BUILTIN_BREW_PLANS.find(p => p.id === id) || api.getBrewPlan(id);
}

// ─── View: 沖煮計劃詳細 (#/plans/<id>) ───────────────────────────────────────
function brewTimelineMarkup(plan) {
    const blocks = planBlocks(plan.steps);
    const s = planSummary(plan);
    const items = blocks.map((b, k) => {
        const isPour = b.kind === 'pour';
        const node = isPour && b.bloom
            ? '<span class="bp-node bp-node-bloom" role="img" aria-label="悶蒸"><i class="bi bi-cloud-haze2" aria-hidden="true"></i></span>'
            : isPour ? '<span class="bp-node bp-node-dot"></span>'
                : '<span class="bp-node bp-node-wait" role="img" aria-label="等待"><i class="bi bi-hourglass-split" aria-hidden="true"></i></span>';
        const after = blocks[k + 1];
        const railBelow = after && after.kind === 'wait' ? 'bp-rail-wait' : 'bp-rail-pour';
        const note = [b.temp != null ? `${fmtGrams(b.temp)}°C` : '', b.note].filter(Boolean).join(' · ');
        const body = isPour
            ? `<div class="bp-block bp-block-pour">
                <div class="bp-block-head"><span class="bp-inc">+${fmtGrams(b.inc)} g</span><span class="bp-dur">${b.end - b.start} 秒</span></div>
                ${note ? `<div class="bp-block-note">${escapeHtml(note)}</div>` : ''}
            </div>`
            : `<div class="bp-block bp-block-wait">
                <div class="bp-block-head"><span>等待</span><span class="bp-dur">${fmtSpan(b.end - b.start)}</span></div>
                ${b.note ? `<div class="bp-block-note">${escapeHtml(b.note)}</div>` : ''}
            </div>`;
        return `<li class="bp-point">
            <div class="bp-point-time"><span class="bp-clock">${fmtClock(b.start)}</span><span class="bp-cum">${fmtGrams(isPour ? b.from : b.cum)} g</span></div>
            <div class="bp-point-rail ${k === 0 ? 'bp-rail-first' : ''} ${railBelow}">${node}</div>
            <div class="bp-point-body">${body}</div>
        </li>`;
    }).join('');
    return `<ol class="bp-timeline">${items}
        <li class="bp-point bp-point-end">
            <div class="bp-point-time"><span class="bp-clock">${fmtClock(s.endSeconds)}</span></div>
            <div class="bp-point-rail bp-rail-last"><span class="bp-node bp-node-end"></span></div>
            <div class="bp-point-body bp-end-label">完成 <span class="bp-end-total">${fmtGrams(s.total)} g</span></div>
        </li>
    </ol>`;
}

function brewPlanDetailMarkup(plan) {
    const s = planSummary(plan);
    const right = plan.builtin
        ? '<span class="bp-badge"><i class="bi bi-lock" aria-hidden="true"></i>內建</span>'
        : `<a class="btn btn-outline-secondary btn-sm" href="#/plans/${enc(plan.id)}/edit"><i class="bi bi-pencil" aria-hidden="true"></i>編輯</a>`;
    const meta = [['濾杯', plan.dripper || '—'], ['研磨', plan.grind || '—'], ['粉量', `${fmtGrams(plan.dose_g)} g`],
        ['水溫', plan.water_temp == null ? '—' : brewTempLabel(plan.water_temp)]];
    return brewBackHeader('#/plans', plan.name, right) + `
        ${plan.description ? `<p class="bp-desc">${escapeHtml(plan.description)}</p>` : ''}
        <dl class="bp-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
        <div class="card bp-overview">
            <div class="bp-overview-head"><span class="bp-overview-title">沖煮總覽</span>
                <span class="bp-overview-sum">${s.ratio} · ${fmtGrams(s.total)} g 總水量</span></div>
            ${brewBarMarkup(plan.steps, { labels: true })}
        </div>
        <a class="btn btn-primary bp-copy" href="#/plans/${enc(plan.id)}/brew">
            <i class="bi bi-play-fill" aria-hidden="true"></i>開始沖煮</a>
        ${brewTimelineMarkup(plan)}
        ${plan.builtin ? `<a class="btn btn-outline-secondary bp-copy" href="#/plans/new?from=${enc(plan.id)}">
            <i class="bi bi-copy" aria-hidden="true"></i>複製成我的</a>` : ''}`;
}

async function viewBrewPlanDetail(root, id) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    try {
        const plan = await findBrewPlan(id);
        if (!isCurrent()) return;
        if (!plan) { viewNotFound(root); return; }
        root.innerHTML = brewPlanDetailMarkup(plan);
    } catch (e) {
        if (isCurrent()) brewLoadError(root, e);
    }
}

// ─── View: 新增 / 編輯沖煮計劃 ───────────────────────────────────────────────
function brewStepper(field, index, value, label, unit = '') {
    return `<span class="bp-stepper" role="group" aria-label="${label}">
        <button type="button" class="bp-step-btn" data-act="dec" data-field="${field}" data-index="${index}" aria-label="${label}減少">−</button>
        <input class="bp-step-input" data-field="${field}" data-index="${index}" value="${escapeHtml(value)}"
            inputmode="${field === 'water_g' ? 'decimal' : 'numeric'}" aria-label="${label}">${unit ? `<span class="bp-unit" aria-hidden="true">${unit}</span>` : ''}
        <button type="button" class="bp-step-btn" data-act="inc" data-field="${field}" data-index="${index}" aria-label="${label}增加">＋</button>
    </span>`;
}

// 畫面上一步一列：每一列都有「這一步幾秒」，注水另有「本次 g」（第一注也有，docs/adr/0003）。
// starts / cums：每一步的開始時間與注完後的累計，由各步加總算出。
function brewStepRowMarkup(rows, i, starts, cums, open, errors) {
    const r = rows[i];
    const isPour = r.type === 'pour';
    const isOpen = open.has(i);
    const node = isPour && r.bloom
        ? '<span class="bp-node bp-node-bloom" role="img" aria-label="悶蒸"><i class="bi bi-cloud-haze2" aria-hidden="true"></i></span>'
        : isPour ? '<span class="bp-node bp-node-dot"></span>'
            : '<span class="bp-node bp-node-wait" role="img" aria-label="等待"><i class="bi bi-hourglass-split" aria-hidden="true"></i></span>';
    const seconds = brewStepper('seconds', i, Number.isNaN(r.seconds) ? '' : r.seconds, '這一步幾秒', '秒');
    // 375px 下列上放不下 ✕：「刪除這步」收在 ⚙ 面板裡（注水、等待都一樣）。
    const controls = isPour
        ? `${seconds}${brewStepper('water_g', i, r.water_g ?? '', '這注的水量', 'g')}`
        : `<span class="bp-wait-label">等待</span>${seconds}`;
    const tags = [];
    if (isPour && r.water_temp != null && r.water_temp !== '') tags.push(`<span class="bp-tag bp-tag-temp">水溫 ${escapeHtml(r.water_temp)}°</span>`);
    if (r.note && r.note.trim()) tags.push(`<span class="bp-tag">${escapeHtml(r.note)}</span>`);
    const panel = !isOpen ? '' : `<div class="bp-step-panel">
        ${i === 0 && isPour ? `<label class="bp-check"><input type="checkbox" data-field="bloom" data-index="0" ${r.bloom ? 'checked' : ''}>悶蒸</label>` : ''}
        ${isPour ? `<label class="bp-temp"><i class="bi bi-thermometer-half" aria-hidden="true"></i>
            <input data-field="water_temp" data-index="${i}" value="${escapeHtml(r.water_temp ?? '')}" inputmode="decimal" placeholder="—" aria-label="這注的水溫（°C）">°C</label>` : ''}
        <input class="bp-note" data-field="note" data-index="${i}" value="${escapeHtml(r.note || '')}"
            placeholder="${isPour ? '備註（例：繞圈、輕搖）' : '備註（例：等待滴完）'}" aria-label="備註">
        ${i > 0 ? `<button type="button" class="btn btn-link btn-sm bp-danger" data-act="remove" data-index="${i}">刪除這步</button>` : ''}
    </div>`;
    const err = errors.filter(e => e.field === `rows.${i}`);
    return `<li class="bp-step ${isPour ? 'bp-step-pour' : 'bp-step-wait'} ${err.length ? 'bp-step-error' : ''}">
        <div class="bp-point-time"><span class="bp-clock" data-start-index="${i}">${fmtClock(starts[i])}</span>
            ${isPour ? `<span class="bp-cum" data-cum-index="${i}">${fmtGrams(cums[i])} g</span>` : ''}</div>
        <div class="bp-point-rail ${i === 0 ? 'bp-rail-first' : ''} ${isPour ? 'bp-rail-pour' : 'bp-rail-wait'}">${node}</div>
        <div class="bp-step-body">
            <div class="bp-step-main">${controls}
                <button type="button" class="bp-icon-btn ${isOpen ? 'active' : ''}" data-act="gear" data-index="${i}" aria-label="這一步的設定" aria-expanded="${isOpen}"><i class="bi bi-sliders" aria-hidden="true"></i></button>
            </div>
            ${!isOpen && tags.length ? `<div class="bp-tags">${tags.join('')}</div>` : ''}
            ${panel}
            ${err.map(problem => `<div class="bp-error">${escapeHtml(problem.message)}</div>`).join('')}
        </div>
    </li>`;
}

function brewChips(name, options, value, { blocks = false } = {}) {
    return options.map(o => `<button type="button" class="${blocks ? 'bp-seg' : 'chip'} ${o === value ? 'active' : ''}"
        data-chip="${name}" data-value="${escapeHtml(o)}" aria-pressed="${o === value}">${escapeHtml(o)}</button>`).join('');
}

function brewFormMarkup(draft, { planId }) {
    const isNew = !planId;
    const right = isNew ? '' : `<button type="button" class="bp-icon-btn bp-danger" id="bp-delete" aria-label="刪除計劃"><i class="bi bi-trash" aria-hidden="true"></i></button>`;
    const doseIdx = BREW_DOSES.reduce((best, g, k) => (Math.abs(g - draft.dose_g) < Math.abs(BREW_DOSES[best] - draft.dose_g) ? k : best), 0);
    const otherDripper = draft.dripper && !BREW_DRIPPERS.includes(draft.dripper);
    return brewBackHeader(isNew ? '#/plans' : `#/plans/${enc(planId)}`, isNew ? '新增計劃' : '編輯計劃', right) + `
    <form id="bp-form" novalidate>
        <div class="card bp-card">
            <label class="bp-label" for="bp-name">名稱 *</label>
            <input class="form-control bp-name" id="bp-name" value="${escapeHtml(draft.name)}" maxlength="40" required>
            <div class="bp-error" data-error="name"></div>
            <label class="bp-label" for="bp-desc">說明</label>
            <textarea class="form-control" id="bp-desc" rows="2" maxlength="500">${escapeHtml(draft.description)}</textarea>
            <div class="bp-error" data-error="description"></div>
        </div>
        <div class="card bp-card">
            <button type="button" class="bp-fold" id="bp-gear-toggle" aria-expanded="false" aria-controls="bp-gear">
                <span class="bp-fold-title">器材與參數</span><span class="bp-fold-sum" id="bp-gear-sum"></span>
                <i class="bi bi-chevron-down" aria-hidden="true"></i></button>
            <div id="bp-gear" hidden>
                <div class="bp-label">濾杯</div>
                <div class="bp-chips">${brewChips('dripper', [...BREW_DRIPPERS, '其他'], otherDripper ? '其他' : draft.dripper)}</div>
                <label class="bp-other" ${otherDripper ? '' : 'hidden'}>其他濾杯
                    <input class="form-control" id="bp-dripper-other" value="${escapeHtml(otherDripper ? draft.dripper : '')}" placeholder="輸入濾杯名稱"></label>
                <div class="bp-label" id="bp-grind-label">研磨度</div>
                <div class="bp-segs" role="group" aria-labelledby="bp-grind-label">${brewChips('grind', BREW_GRINDS, draft.grind, { blocks: true })}</div>
                <label class="bp-slider"><span class="bp-slider-head"><span class="bp-label">粉量 *</span><span class="bp-slider-val" id="bp-dose-val"></span></span>
                    <input type="range" id="bp-dose" min="0" max="${BREW_DOSES.length - 1}" step="1" value="${doseIdx}" aria-label="粉量">
                    <span class="bp-ticks" aria-hidden="true"><span style="left:0">10</span><span style="left:33.3%">15</span><span style="left:66.7%">20</span><span style="left:83.3%">30</span><span style="left:100%">40 g</span></span></label>
                <div class="bp-error" data-error="dose_g"></div>
                <label class="bp-slider"><span class="bp-slider-head"><span class="bp-label">水溫 *<small>每注可另設</small></span><span class="bp-slider-val bp-temp-val" id="bp-temp-val"></span></span>
                    <input type="range" id="bp-temp" min="80" max="100" step="1" value="${Math.min(100, Math.max(80, draft.water_temp))}" aria-label="水溫">
                    <span class="bp-ticks" aria-hidden="true"><span style="left:0">80</span><span style="left:25%">85</span><span style="left:50%">90</span><span style="left:75%">95</span><span style="left:100%">沸騰</span></span></label>
                <div class="bp-error" data-error="water_temp"></div>
            </div>
        </div>
        <div class="card bp-card">
            <button type="button" class="bp-fold" id="bp-steps-toggle" aria-expanded="false" aria-controls="bp-steps">
                <span class="bp-fold-title">沖煮總覽</span><span class="bp-overview-sum" id="bp-overview-sum"></span>
                <i class="bi bi-chevron-down" aria-hidden="true"></i></button>
            <div id="bp-overview-bar"></div>
            <div id="bp-steps" hidden></div>
            <div class="bp-error" data-error="rows"></div>
        </div>
        <button type="submit" class="btn btn-primary bp-save" id="bp-save">儲存</button>
    </form>`;
}

async function viewBrewPlanForm(root, { planId = null, fromId = null } = {}) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    let plan = null;
    try {
        if (planId) plan = await api.getBrewPlan(planId, { fresh: true });
        else if (fromId) plan = await findBrewPlan(fromId);
    } catch (e) {
        if (isCurrent()) brewLoadError(root, e);
        return;
    }
    if (!isCurrent()) return;
    if ((planId || fromId) && !plan) { viewNotFound(root); return; }
    mountBrewPlanForm(root, { planId, draft: brewPlanDraft(plan, { copy: !!fromId }) });
}

function mountBrewPlanForm(root, { planId, draft }) {
    const isCurrent = captureRoute();
    const isNew = !planId;
    const open = new Set();
    let errors = [];
    root.innerHTML = brewFormMarkup(draft, { planId });
    const $ = id => document.getElementById(id);
    const form = $('bp-form');

    const gearSummary = () => [draft.dripper, draft.grind, `${fmtGrams(draft.dose_g)} g`, brewTempLabel(draft.water_temp)]
        .filter(Boolean).join(' · ');
    // 只給畫面看的步驟：還不合法的格子（空白、打到一半）先當 0。
    const previewSteps = () => draft.rows.map(r => ({
        ...r,
        seconds: Number.isInteger(r.seconds) && r.seconds > 0 ? r.seconds : 0,
        ...(r.type === 'pour' ? { water_g: Number(r.water_g) || 0 } : {}),
    }));

    function renderSummaries() {
        $('bp-gear-sum').textContent = gearSummary();
        $('bp-dose-val').textContent = `${fmtGrams(draft.dose_g)} g`;
        $('bp-temp-val').textContent = brewTempLabel(draft.water_temp);
        const steps = previewSteps();
        const s = planSummary({ dose_g: draft.dose_g, steps });
        $('bp-overview-sum').textContent = `${s.ratio} · ${fmtGrams(s.total)} g 總水量`;
        $('bp-overview-bar').innerHTML = brewBarMarkup(steps, { labels: true });
    }

    function renderSteps() {
        const steps = previewSteps();
        const blocks = planBlocks(steps);
        const starts = blocks.map(b => b.start);
        const cums = blocks.map(b => b.cum);
        const s = planSummary({ dose_g: draft.dose_g, steps });
        const full = draft.rows.length >= BREW_MAX_STEPS;
        $('bp-steps').innerHTML = `<ol class="bp-timeline bp-edit-steps">
            ${draft.rows.map((_, i) => brewStepRowMarkup(draft.rows, i, starts, cums, open, errors)).join('')}
        </ol>
        <div class="bp-add">
            <button type="button" class="btn btn-outline-primary btn-sm" data-act="add-pour" ${full ? 'disabled' : ''}><i class="bi bi-droplet-fill" aria-hidden="true"></i>注水</button>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-act="add-wait" ${full ? 'disabled' : ''}><i class="bi bi-hourglass-split" aria-hidden="true"></i>等待</button>
        </div>
        <ol class="bp-timeline"><li class="bp-point bp-point-end">
            <div class="bp-point-time"><span class="bp-clock">${fmtClock(s.endSeconds)}</span></div>
            <div class="bp-point-rail bp-rail-last"><span class="bp-node bp-node-end"></span></div>
            <div class="bp-point-body bp-end-label">完成 <span class="bp-end-total">${fmtGrams(s.total)} g</span></div>
        </li></ol>`;
    }

    // 打字時就更新左欄的開始時間與累計（不重畫整列，避免輸入框失焦）。
    function renderTimes() {
        const blocks = planBlocks(previewSteps());
        $('bp-steps').querySelectorAll('[data-start-index]').forEach(el => {
            el.textContent = fmtClock(blocks[Number(el.dataset.startIndex)].start);
        });
        $('bp-steps').querySelectorAll('[data-cum-index]').forEach(el => {
            el.textContent = `${fmtGrams(blocks[Number(el.dataset.cumIndex)].cum)} g`;
        });
    }

    function renderErrors() {
        form.querySelectorAll('[data-error]').forEach(el => {
            el.textContent = errors.filter(p => p.field === el.dataset.error).map(p => p.message).join('；');
        });
    }

    function toggleFold(btn, panel, show = panel.hidden) {
        panel.hidden = !show;
        btn.setAttribute('aria-expanded', String(show));
        btn.classList.toggle('open', show);
    }

    renderSummaries();
    renderSteps();

    $('bp-gear-toggle').addEventListener('click', () => toggleFold($('bp-gear-toggle'), $('bp-gear')));
    $('bp-steps-toggle').addEventListener('click', () => toggleFold($('bp-steps-toggle'), $('bp-steps')));
    $('bp-name').addEventListener('input', e => { draft.name = e.target.value; });
    $('bp-desc').addEventListener('input', e => { draft.description = e.target.value; });
    $('bp-dose').addEventListener('input', e => { draft.dose_g = BREW_DOSES[Number(e.target.value)]; renderSummaries(); });
    $('bp-temp').addEventListener('input', e => { draft.water_temp = Number(e.target.value); renderSummaries(); });
    $('bp-dripper-other').addEventListener('input', e => { draft.dripper = e.target.value; renderSummaries(); });

    form.addEventListener('click', e => {
        const chip = e.target.closest('[data-chip]');
        if (chip) {
            const group = chip.dataset.chip;
            const value = chip.dataset.value;
            form.querySelectorAll(`[data-chip="${group}"]`).forEach(b => {
                const on = b === chip && !(group === 'grind' && draft.grind === value);
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', String(on));
            });
            if (group === 'grind') draft.grind = draft.grind === value ? '' : value;
            if (group === 'dripper') {
                const other = value === '其他';
                form.querySelector('.bp-other').hidden = !other;
                draft.dripper = other ? $('bp-dripper-other').value : value;
            }
            renderSummaries();
            return;
        }
        const btn = e.target.closest('[data-act]');
        if (!btn || !$('bp-steps').contains(btn)) return;
        const i = Number(btn.dataset.index);
        const rows = draft.rows;
        switch (btn.dataset.act) {
        case 'gear': if (!open.delete(i)) open.add(i); break;
        case 'remove': rows.splice(i, 1); open.clear(); break;
        case 'add-pour': rows.push({ type: 'pour', seconds: 30, water_g: 50 }); break;
        case 'add-wait': rows.push({ type: 'wait', seconds: 30 }); break;
        case 'dec':
        case 'inc': {
            const d = btn.dataset.act === 'inc' ? 1 : -1;
            const r = rows[i];
            if (btn.dataset.field === 'water_g') r.water_g = Math.max(5, Math.round(((Number(r.water_g) || 0) + d * 5) * 10) / 10);
            else r.seconds = Math.min(600, Math.max(1, (Number.isInteger(r.seconds) ? r.seconds : 0) + d * 5));
            break;
        }
        default: return;
        }
        renderSteps();
        renderSummaries();
    });

    // 打字時只更新數字與時間條，不重畫列（重畫會讓輸入框失焦）。
    $('bp-steps').addEventListener('input', e => {
        const el = e.target;
        const i = Number(el.dataset.index);
        const r = draft.rows[i];
        if (!r) return;
        if (el.dataset.field === 'water_g') r.water_g = el.value.trim() === '' ? '' : Number(el.value);
        else if (el.dataset.field === 'seconds') r.seconds = parseSeconds(el.value);
        else if (el.dataset.field === 'note') r.note = el.value;
        else if (el.dataset.field === 'water_temp') r.water_temp = el.value.trim() === '' ? null : Number(el.value);
        else if (el.dataset.field === 'bloom') { r.bloom = el.checked; renderSteps(); }
        renderSummaries();
        renderTimes();
    });
    $('bp-steps').addEventListener('change', e => { if (e.target.dataset.field !== 'bloom') renderSteps(); });

    $('bp-delete')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '刪除計劃', message: `確定要刪除「${draft.name}」嗎？`, confirmText: '刪除', danger: true });
        if (!ok) return;
        try {
            await api.deleteBrewPlan(planId);
            showToast('已刪除');
            if (isCurrent()) navigate('/plans');
        } catch (e) {
            showFailureToast('刪除', e);
        }
    });

    form.addEventListener('submit', async e => {
        e.preventDefault();
        errors = validateBrewPlanDraft(draft);
        renderErrors();
        renderSteps();
        if (errors.length) {
            if (errors.some(x => x.field.startsWith('rows'))) toggleFold($('bp-steps-toggle'), $('bp-steps'), true);
            if (errors.some(x => x.field === 'dose_g' || x.field === 'water_temp')) toggleFold($('bp-gear-toggle'), $('bp-gear'), true);
            return;
        }
        const save = $('bp-save');
        save.disabled = true;
        try {
            const body = brewPlanPayload(draft);
            const saved = isNew ? await api.createBrewPlan(body) : await api.updateBrewPlan(planId, body);
            showToast('已儲存');
            if (isCurrent()) navigate(`/plans/${saved?.id || planId}`);
        } catch (err) {
            if (err.code === '23505') {
                errors = [{ field: 'name', message: '已有同名計劃' }];
                renderErrors();
            } else {
                showFailureToast('儲存', err);
            }
        } finally {
            save.disabled = false;
        }
    });
}

async function refreshShopsCache() {
    try {
        state.shops = await api.listShops();
        state.shopsLoaded = true;
    } catch (e) {
        console.warn('refreshShopsCache failed:', e);
    }
}

function shopName(id) {
    if (!id) return '';
    const shop = state.shops.find(s => s.id === id);
    if (shop) return shop.name;
    // Don't claim a shop is deleted until we've successfully loaded the
    // shops list at least once — otherwise a transient fetch failure
    // would mislabel every record.
    return state.shopsLoaded ? '(已刪除店家)' : '';
}

// ─── Router ──────────────────────────────────────────────────────────────────
function parseHash() {
    const raw = (location.hash || '#/records').replace(/^#\/?/, '');
    const [pathPart, queryPart = ''] = raw.split('?');
    const parts = pathPart.split('/').filter(Boolean);
    const query = Object.fromEntries(new URLSearchParams(queryPart));
    return { parts, raw, query };
}

// 手打或壞掉的網址可能不是合法的編碼（例：#/beans/%）。
function decodePart(part) {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}

function navigate(path) {
    if (location.hash === `#${path}`) {
        renderRoute();
    } else {
        location.hash = path;
    }
}

let routeGen = 0;

// renderRoute 每進來一次就把世代加一。非同步 view 在 await 之後呼叫回傳的函式：
// 換了頁，或 A → B → A 重入同一個 hash，較早的那次都是 false，不能再寫 #app。
function captureRoute() {
    const gen = routeGen;
    return () => gen === routeGen;
}

// 離開目前頁面時要停掉的東西（計時、聲音、螢幕常亮），由那一頁自己登記。
let routeCleanup = null;

async function renderRoute() {
    routeGen += 1;
    routeCleanup?.();
    routeCleanup = null;
    const { parts, query } = parseHash();
    const root = document.getElementById('app');

    announceRoute(parts);

    // Cleanup transient form state when leaving a form route
    state.currentForm = null;
    wheelState.clear();

    if (parts.length === 0 || parts[0] === 'records') {
        await viewRecordsList(root, query);
    } else if (parts[0] === 'new' && !parts[1]) {
        viewNewModePicker(root);
    } else if (parts[0] === 'new' && (parts[1] === 'cupping' || parts[1] === 'tasting')) {
        await viewForm(root, {
            mode: parts[1], recordId: null, prefillShopId: query.shop || null,
            prefill: parts[1] === 'cupping' ? { fromId: query.from, planId: query.plan, seconds: Number(query.time) || null } : null,
        });
    } else if (parts[0] === 'cupping' && parts[1]) {
        await viewRecordDetail(root, { mode: 'cupping', recordId: parts[1] });
    } else if (parts[0] === 'tasting' && parts[1]) {
        await viewRecordDetail(root, { mode: 'tasting', recordId: parts[1] });
    } else if (parts[0] === 'new' && parts[1] === 'session') {
        await viewSessionForm(root, {});
    } else if (parts[0] === 'session' && parts[1] && parts[2] === 'edit') {
        await viewSessionForm(root, { sessionId: parts[1] });
    } else if (parts[0] === 'session' && parts[1]) {
        await viewSessionDetail(root, parts[1]);
    } else if (parts[0] === 'shops' && !parts[1]) {
        await viewShopsList(root);
    } else if (parts[0] === 'shops' && parts[1]) {
        await viewShopDetail(root, parts[1]);
    } else if (parts[0] === 'me') {
        viewAccount(root);
    } else if (parts[0] === 'compare') {
        await viewCompare(root, parts.slice(1));
    } else if (parts[0] === 'beans') {
        await viewBeans(root, parts[1] ? decodePart(parts[1]) : null);
    } else if (parts[0] === 'cards') {
        await viewFlashcards(root);
    } else if (parts[0] === 'stats') {
        await viewStats(root);
    } else if (parts[0] === 'plans' && !parts[1]) {
        await viewBrewPlans(root);
    } else if (parts[0] === 'plans' && parts[1] === 'new') {
        await viewBrewPlanForm(root, { fromId: query.from || null });
    } else if (parts[0] === 'plans' && parts[2] === 'edit') {
        await viewBrewPlanForm(root, { planId: parts[1] });
    } else if (parts[0] === 'plans' && parts[2] === 'brew') {
        await viewBrewTimer(root, parts[1]);
    } else if (parts[0] === 'plans') {
        await viewBrewPlanDetail(root, parts[1]);
    } else {
        viewNotFound(root);
    }

    updateTabbarActive();
}

const APP_NAME = '咖啡記錄';
const PAGE_TITLES = {
    records: '記錄', stats: '我的數據', beans: '我的豆子', cards: '風味練習', me: '設定', compare: '比較',
};

function pageTitle(parts) {
    const [page = 'records', id, action] = parts;
    if (page === 'new') return id ? `新增${TYPE_LABELS[id] || '記錄'}` : '新增記錄';
    if (page === 'plans') {
        if (!id) return '沖煮計劃';
        if (action === 'brew') return '沖煮計時';
        return action === 'edit' ? '編輯計劃' : id === 'new' ? '新增計劃' : '計劃內容';
    }
    if (page === 'shops') return id ? '店家內容' : '店家';
    if (TYPE_LABELS[page]) return action === 'edit' ? `編輯${TYPE_LABELS[page]}` : `${TYPE_LABELS[page]}內容`;
    return PAGE_TITLES[page] || '找不到頁面';
}

// 換頁：分頁標題換成這一頁，焦點移到（看不見的）標題，讓螢幕閱讀器念出來。
// 第一次載入不搶焦點；同一頁重畫（重新同步、重新載入）也不動。
let announcedPage = null;
function announceRoute(parts) {
    const title = pageTitle(parts);
    document.title = `${title} · ${APP_NAME}`;
    const heading = document.getElementById('page-title');
    if (!heading) return;
    heading.textContent = title;
    // 只看路徑：搜尋與篩選會改網址的參數，那不算換頁。
    const page = parts.join('/');
    if (announcedPage !== null && announcedPage !== page) heading.focus({ preventScroll: true });
    announcedPage = page;
}

function updateTabbarActive() {
    const { parts } = parseHash();
    const links = [...document.querySelectorAll('.tabbar-btn')];
    // 路由第一段就是導覽的 data-route；沒有對應入口的（沖煮、品鑑、杯測的單筆頁）都算在「記錄」底下。
    // 我的數據、風味練習是設定底下的子頁（#172 / #164）。
    const first = ['stats', 'cards', 'beans'].includes(parts[0]) ? '/me' : `/${parts[0] || 'records'}`;
    const activeRoute = links.some(a => a.dataset.route === first) ? first : '/records';
    links.forEach(a => {
        const isActive = a.dataset.route === activeRoute;
        a.classList.toggle('active', isActive);
        if (isActive) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });
}

function viewNotFound(root) {
    root.innerHTML = `
        <div class="card"><div class="card-body">
            <h2 class="card-title"><i class="bi bi-question-circle" aria-hidden="true"></i>找不到頁面</h2>
            <p class="text-muted">這個網址沒有對應的頁面。</p>
            <a class="btn btn-primary" href="#/records">回到記錄列表</a>
        </div></div>`;
}

// ─── 杯測場次（session）helpers ─────────────────────────────────────────────
// 記錄類型 key → 顯示名稱。key 'cupping' 沿用舊表名，畫面上叫「沖煮」；
// 'session' 是一場多杯的杯測，'session_cup' 是店家頁攤平後的單杯。
const TYPE_LABELS = { cupping: '沖煮', tasting: '品鑑', session: '杯測', session_cup: '杯測' };


// 字母編號：A…Z、AA、AB…（雙射 26 進位）
function letterCodeToNumber(code) {
    return [...code].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
}

function numberToLetterCode(n) {
    let s = '';
    while (n > 0) {
        const r = (n - 1) % 26;
        s = String.fromCharCode(65 + r) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

// 「＋ 新增一杯」預填的編號：比現有最大的再下一個。刪掉中間的杯不回填、不重編
// （實體杯上的標籤不會跟著變）。手動模式回空字串，交給使用者自己打。
function nextCupCode(style, codes) {
    if (style === 'number') {
        const nums = codes.map(c => c.trim()).filter(c => /^\d+$/.test(c)).map(Number);
        return String(Math.max(0, ...nums) + 1);
    }
    if (style === 'letter') {
        const nums = codes.map(c => c.trim().toUpperCase())
            .filter(c => /^[A-Z]+$/.test(c)).map(letterCodeToNumber);
        return numberToLetterCode(Math.max(0, ...nums) + 1);
    }
    return '';
}

// 切換編碼方式只「補空白」，絕不覆蓋已填的編號。
function fillBlankCupCodes(style, codes) {
    const out = [...codes];
    out.forEach((c, i) => {
        if (!c.trim()) out[i] = nextCupCode(style, out);
    });
    return out;
}

// 存檔前驗證：每杯都要有編號，且不重複（比對時忽略大小寫與前後空白）。
function findCupCodeProblem(cups) {
    const seen = new Set();
    for (let i = 0; i < cups.length; i++) {
        const code = (cups[i].code || '').trim();
        if (!code) return { index: i, message: `第 ${i + 1} 杯還沒有編號` };
        const key = code.toUpperCase();
        if (seen.has(key)) return { index: i, message: `編號「${code}」重複了` };
        seen.add(key);
    }
    return null;
}

// 三位數的隨機編號：三個數字都不同，相鄰兩位也不能是連續數字（123、457、870 都不行），
// 杯上的標籤才不容易看錯、記混。
function isAcceptableRandomCode(code) {
    if (!/^\d{3}$/.test(code)) return false;
    const [a, b, c] = [...code].map(Number);
    if (a === b || b === c || a === c) return false;
    return Math.abs(a - b) !== 1 && Math.abs(b - c) !== 1;
}

// 從還沒用過的合格編號裡隨機挑一個；全部用完時回空字串。
function randomCupCode(existing, random = Math.random) {
    const used = new Set(existing.map(c => String(c || '').trim()));
    const pool = [];
    for (let n = 0; n < 1000; n++) {
        const code = String(n).padStart(3, '0');
        if (isAcceptableRandomCode(code) && !used.has(code)) pool.push(code);
    }
    return pool.length ? pool[Math.floor(random() * pool.length)] : '';
}

// DB 只有 manual / number / letter；三位數存成 manual，載入時看編號長相還原。
function inferCodeStyle(style, codes) {
    if (style === 'number' || style === 'letter') return style;
    return codes.every(c => /^(\d{3})?$/.test(String(c || '').trim())) ? 'three' : 'manual';
}

// 有分數的杯依 coe_total 由高到低（同分同名次、維持杯序）；未評分的杯排最後、不給名次。
function rankCups(cups) {
    const rows = cups.map((cup, index) => ({ cup, index, rank: null }));
    const scored = rows.filter(r => typeof r.cup.coe_total === 'number')
        .sort((a, b) => b.cup.coe_total - a.cup.coe_total);
    scored.forEach(r => {
        r.rank = 1 + scored.filter(o => o.cup.coe_total > r.cup.coe_total).length;
    });
    return [...scored, ...rows.filter(r => r.rank === null)];
}

function bestSessionCup(cups) {
    const top = rankCups(cups || [])[0];
    return top && top.rank ? top.cup : null;
}

function formatCupScore(c) {
    return typeof c.coe_total === 'number' ? c.coe_total.toFixed(1) : '—';
}

// 店家頁的單位是「杯」：場次裡的每一杯各算一筆（_type 'session_cup'），連回所屬場次。
function flattenSessionCups(records) {
    return records.flatMap(r => r._type !== 'session' ? [r] : (r.cups || []).map(c => ({
        ...c,
        _type: 'session_cup',
        session_id: r.id,
        session_title: r.title,
        session_notes: r.notes,
        session_date: r.session_date,
        created_at: r.created_at,
    })));
}

// 記錄的「日期」依類型而異：品鑑用 visit_date、杯測用 session_date，缺漏時 fallback created_at。
function recordDateIso(r) {
    if (r._type === 'tasting' && r.visit_date) return r.visit_date;
    if ((r._type === 'session' || r._type === 'session_cup') && r.session_date) return r.session_date;
    return r.created_at;
}

function recordHref(r) {
    if (r._type === 'session_cup') return `#/session/${encodeURIComponent(r.session_id)}`;
    return `#/${r._type}/${r.id}`;
}

// ─── Records list filtering ──────────────────────────────────────────────────
// 進階篩選一律在前端套用（記錄量級小，且日期欄位依類型而異）。
// created_at 是 UTC 時間戳，要換成裝置時區的日期：台灣早上 8 點前存的，UTC 還是前一天。
function localDateStr(iso) {
    if (!iso || iso.length <= 10) return iso || '';
    const d = new Date(iso);
    const pad = n => String(n).padStart(2, '0');
    return Number.isNaN(+d) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function recordDateStr(r) {
    return localDateStr(recordDateIso(r));
}

// 全文搜尋：kw 已去頭尾空白並轉小寫，整串當一個子字串比對。回傳第一個命中的
// { label, value, flavor?, cupCode? } 或 null；欄位依固定順序檢查（「符合：」只列第一個）。
// 一筆沖煮 / 品鑑 / 杯共用這段；場次與攤平的杯在 searchHit 另外處理。
function searchHitInRecord(r, kw) {
    const has = v => v != null && v !== '' && String(v).toLowerCase().includes(kw);
    const text = (label, v) => (has(v) ? { label, value: String(v) } : null);
    const flavorName = (label, ids) => {
        for (const id of Array.isArray(ids) ? ids : []) {
            const m = decodeFlavorMeta(id);
            if (m && has(m.name)) return { label, value: m.name, flavor: true };
        }
        return null;
    };
    // 店家清單尚未成功載入時 shopName() 會回傳空字串，只略過店家這一項。
    const shop = state.shopsLoaded ? text('店家', shopName(r.shop_id)) : null;
    const hit = text('標題', r.title) || text('豆名', r.bean_name) || text('品項', r.item_ordered) || shop
        || text('產地', r.origin) || text('處理法', r.process)
        || text('配方', r.blend_composition) || text('烘焙度', r.roast);
    if (hit) return hit;
    // 新制紀錄的香氣在 evaluations.aroma（#169），標成香氣；其他評分項目都是風味。
    for (const [key, entry] of Object.entries(r.evaluations || {})) {
        const m = flavorName(key === 'aroma' ? '香氣' : '風味', entry?.flavors);
        if (m) return m;
    }
    const aroma = r.observation?.aroma;
    if (aroma) {
        const m = flavorName('香氣', aroma.flavors);
        if (m) return m;
        for (const subKey of Object.keys(observationOptions.aroma)) {
            const vals = Array.isArray(aroma[subKey]) ? aroma[subKey] : [aroma[subKey]];
            const v = vals.find(has);
            if (v) return { label: '香氣', value: String(v), flavor: true };
        }
        const a = text('乾香', aroma.dryAroma) || text('濕香', aroma.wetAroma) || text('香氣備註', aroma.notes);
        if (a) return a;
    }
    // 「瑕疵」只用在杯測；沖煮、品鑑的 defects 叫負面風味（#169）。
    return text('備註', r.notes) || text(r._type === 'session_cup' ? '瑕疵' : '負面風味', r.defects);
}

function searchHit(r, kw) {
    const text = (label, v) => (v && String(v).toLowerCase().includes(kw) ? { label, value: String(v) } : null);
    if (r._type === 'session') {
        // 場次標題 / 備註，或任一杯符合就算（與徽章「任一杯符合」一致）。
        const own = text('標題', r.title) || text('備註', r.notes);
        if (own) return own;
        for (const c of r.cups || []) {
            const hit = searchHitInRecord(c, kw);
            if (hit) return { ...hit, cupCode: c.code };
        }
        return null;
    }
    const hit = searchHitInRecord(r, kw);
    if (hit || r._type !== 'session_cup') return hit;
    return text('場次標題', r.session_title) || text('場次備註', r.session_notes);
}

function applyAdvancedFilters(rows) {
    const f = state.listFilter;
    const kw = f.q.trim().toLowerCase();
    return rows.filter(r => {
        // 杯測場次沒有自己的徽章：任一杯符合就算。
        const cups = r._type === 'session' ? (r.cups || []) : [r];
        if (kw && !searchHit(r, kw)) return false;
        if (f.tiers.length && !cups.some(c => f.tiers.includes(scoreTier(c)?.id))) return false;
        if (f.dateFrom || f.dateTo) {
            const d = recordDateStr(r);
            if (!d) return false;
            if (f.dateFrom && d < f.dateFrom) return false;
            if (f.dateTo && d > f.dateTo) return false;
        }
        return true;
    });
}

// ─── Records list sorting / grouping ─────────────────────────────────────────
// 排序、分組只改變呈現順序，不縮小結果 —— 所以不算進 hasAnyFilter / advancedFilterCount。
const SORT_OPTIONS = {
    'date-desc': '日期（新 → 舊）',
    'date-asc': '日期（舊 → 新）',
    'score-desc': '分數（高 → 低）',
    'score-asc': '分數（低 → 高）',
    'shop': '店家名稱',
};
const GROUP_OPTIONS = {
    none: '不分組',
    shop: '依店家',
    bean: '依單品 / 配方',
};

// 場次卡顯示的是最高分那杯，排序也跟著用它。
function recordScore(r) {
    const src = r._type === 'session' ? bestSessionCup(r.cups) : r;
    return src && typeof src.coe_total === 'number' ? src.coe_total : null;
}

function compareByDateDesc(a, b) {
    return (recordDateIso(b) || '').localeCompare(recordDateIso(a) || '')
        || String(b.created_at || '').localeCompare(String(a.created_at || ''));
}

// 缺值（未評分 / 沒有店家）不論升降冪都排最後；同值再依日期新 → 舊。
function compareRecords(a, b, sort) {
    if (sort === 'date-asc') return -compareByDateDesc(a, b);
    if (sort === 'score-desc' || sort === 'score-asc') {
        const sa = recordScore(a);
        const sb = recordScore(b);
        if (sa === null || sb === null) return (sa === null) - (sb === null) || compareByDateDesc(a, b);
        return (sort === 'score-desc' ? sb - sa : sa - sb) || compareByDateDesc(a, b);
    }
    if (sort === 'shop') {
        const na = shopName(a.shop_id);
        const nb = shopName(b.shop_id);
        if (!na || !nb) return !na - !nb || compareByDateDesc(a, b);
        return na.localeCompare(nb, 'zh-Hant') || compareByDateDesc(a, b);
    }
    return compareByDateDesc(a, b);
}

function sortRecords(rows, sort) {
    return [...rows].sort((a, b) => compareRecords(a, b, sort));
}

function recordGroupKey(r, group) {
    if (group === 'shop') return r.shop_id || '';
    return r.bean_type === 'single' || r.bean_type === 'blend' ? r.bean_type : '';
}

function recordGroupLabel(key, group) {
    if (group === 'shop') return key ? shopName(key) : '未指定店家';
    if (key === 'single') return '單品';
    if (key === 'blend') return '配方豆';
    return '未填豆子類型';
}

// 分組前場次已被攤平成杯（店家 / 豆子類型都在杯上）。組內依目前排序；
// 組與組之間：分數排序看組平均，店家排序看組名，日期排序看各組排第一的那筆。
// 「未指定」那組永遠放最後。
function groupRecords(rows, group, sort) {
    const map = new Map();
    for (const r of rows) {
        const key = recordGroupKey(r, group);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(r);
    }
    const groups = [...map].map(([key, list]) => {
        const scores = list.map(recordScore).filter(v => v !== null);
        return {
            key,
            label: recordGroupLabel(key, group),
            rows: sortRecords(list, sort),
            avgScore: scores.length ? scores.reduce((sum, v) => sum + v, 0) / scores.length : null,
        };
    });
    const byLabel = (a, b) => a.label.localeCompare(b.label, 'zh-Hant');
    return groups.sort((a, b) => {
        if (!a.key || !b.key) return !a.key - !b.key;
        if (sort === 'score-desc' || sort === 'score-asc') {
            if (a.avgScore === null || b.avgScore === null) {
                return (a.avgScore === null) - (b.avgScore === null) || byLabel(a, b);
            }
            return (sort === 'score-desc' ? b.avgScore - a.avgScore : a.avgScore - b.avgScore) || byLabel(a, b);
        }
        if (sort === 'shop') return byLabel(a, b);
        return compareRecords(a.rows[0], b.rows[0], sort);
    });
}

function renderRecordGroup(g, kw = '') {
    const avg = g.avgScore === null ? '' : ` · 平均 ${g.avgScore.toFixed(1)}`;
    return `
        <section class="records-group">
            <header class="records-group-header">
                <span class="records-group-title">${escapeHtml(g.label)}</span>
                <span class="records-group-meta">${g.rows.length} 筆${avg}</span>
            </header>
            ${g.rows.map(r => renderRecordCard(r, kw)).join('')}
        </section>`;
}

// 進階條件數（抽屜內的維度）— 用於 badge 與 empty state 判斷。
// 徽章逐一計數（選 3 個徽章 → 3），日期範圍有任一 from/to 即算 1。
function advancedFilterCount() {
    const f = state.listFilter;
    let n = f.tiers.length;
    if (f.dateFrom || f.dateTo) n += 1;
    return n;
}

function hasAnyFilter() {
    const f = state.listFilter;
    return f.type !== 'all' || f.q.trim() !== '' || advancedFilterCount() > 0;
}

function hydrateFilterFromQuery(query) {
    state.listFilter = {
        type: ['cupping', 'tasting', 'session'].includes(query.type) ? query.type : 'all',
        // 舊連結的 ?shop=（只搜店家名稱）當成 ?q= 讀進來。
        q: query.q || query.shop || '',
        tiers: query.tier ? query.tier.split(',').filter(Boolean) : [],
        dateFrom: query.from || '',
        dateTo: query.to || '',
        sort: Object.hasOwn(SORT_OPTIONS, query.sort) ? query.sort : 'date-desc',
        group: Object.hasOwn(GROUP_OPTIONS, query.group) ? query.group : 'none',
    };
}

// 序列化篩選條件到 hash query。用 replaceState 避免觸發 hashchange → 整頁重繪。
function syncFilterToHash() {
    const f = state.listFilter;
    const params = new URLSearchParams();
    if (f.type && f.type !== 'all') params.set('type', f.type);
    if (f.q.trim()) params.set('q', f.q.trim());
    if (f.tiers.length) params.set('tier', f.tiers.join(','));
    if (f.dateFrom) params.set('from', f.dateFrom);
    if (f.dateTo) params.set('to', f.dateTo);
    if (f.sort !== 'date-desc') params.set('sort', f.sort);
    if (f.group !== 'none') params.set('group', f.group);
    const qs = params.toString();
    history.replaceState(null, '', '#/records' + (qs ? `?${qs}` : ''));
}

function updateAdvBadge() {
    const badge = document.getElementById('filter-adv-badge');
    if (!badge) return;
    const n = advancedFilterCount();
    badge.textContent = n > 0 ? String(n) : '';
    badge.hidden = n === 0;
}

// 篩選變更後的共同流程：序列化 → 更新 badge → 重繪卡片。
function onFilterChange() {
    syncFilterToHash();
    updateAdvBadge();
    loadAndRenderCards();
}

function openFilterDrawer() {
    const f = state.listFilter;
    const tierChips = totalScoreTiers.map(t => `
        <button type="button" class="filter-chip ${t.cssClass} ${f.tiers.includes(t.id) ? 'selected' : ''}"
                aria-pressed="${f.tiers.includes(t.id)}" data-tier-id="${t.id}">${t.medal} ${escapeHtml(t.badgeName)} · ${escapeHtml(t.label)}</button>`).join('');

    const opener = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop-custom filter-drawer-backdrop';
    backdrop.innerHTML = `
        <div class="filter-drawer" role="dialog" aria-modal="true" aria-label="進階篩選">
            <header class="modal-header">
                <h3>進階篩選</h3>
                <button type="button" class="modal-close" aria-label="關閉"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
            </header>
            <div class="modal-body">
                <div class="filter-group">
                    <div class="filter-group-title">徽章 / 分數區間</div>
                    <div class="filter-chip-row filter-tier-row">${tierChips}</div>
                </div>
                <div class="filter-group">
                    <div class="filter-group-title">日期範圍</div>
                    <div class="filter-date-row">
                        <input type="date" class="form-control form-control-sm" id="filter-date-from"
                               aria-label="起始日期" value="${f.dateFrom}">
                        <span class="filter-date-sep">→</span>
                        <input type="date" class="form-control form-control-sm" id="filter-date-to"
                               aria-label="結束日期" value="${f.dateTo}">
                    </div>
                </div>
            </div>
            <footer class="modal-actions filter-drawer-actions">
                <button type="button" class="btn btn-sm btn-link" id="filter-clear-all">清除全部</button>
                <button type="button" class="btn btn-sm btn-primary" id="filter-drawer-done">完成</button>
            </footer>
        </div>`;

    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open-custom');
    const restoreBackground = inertBackground(backdrop);
    requestAnimationFrame(() => backdrop.classList.add('show'));
    backdrop.querySelector('.modal-close').focus();

    const close = () => {
        backdrop.remove();
        document.body.classList.remove('modal-open-custom');
        restoreBackground();
        if (opener?.isConnected) opener.focus?.();
    };
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.querySelector('.modal-close').addEventListener('click', close);
    backdrop.querySelector('#filter-drawer-done').addEventListener('click', close);

    backdrop.querySelectorAll('[data-tier-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.tierId;
            const i = state.listFilter.tiers.indexOf(id);
            if (i >= 0) state.listFilter.tiers.splice(i, 1);
            else state.listFilter.tiers.push(id);
            setSelected(btn, i < 0);
            onFilterChange();
        });
    });

    const fromEl = backdrop.querySelector('#filter-date-from');
    const toEl = backdrop.querySelector('#filter-date-to');
    fromEl.addEventListener('change', () => { state.listFilter.dateFrom = fromEl.value; onFilterChange(); });
    toEl.addEventListener('change', () => { state.listFilter.dateTo = toEl.value; onFilterChange(); });

    backdrop.querySelector('#filter-clear-all').addEventListener('click', () => {
        // 排序 / 分組只是呈現方式，不算篩選，保留原值。
        state.listFilter = { ...state.listFilter, type: 'all', q: '', tiers: [], dateFrom: '', dateTo: '' };
        backdrop.querySelectorAll('[data-tier-id]').forEach(b => setSelected(b, false));
        fromEl.value = '';
        toEl.value = '';
        const qEl = document.getElementById('filter-q');
        if (qEl) qEl.value = '';
        document.querySelectorAll('.filter-chip[data-filter-type]').forEach(b =>
            setSelected(b, b.dataset.filterType === 'all'));
        onFilterChange();
    });
}

// ─── View: records list ─────────────────────────────────────────────────────
async function viewRecordsList(root, query = {}) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();

    hydrateFilterFromQuery(query);

    root.innerHTML = `
        <div class="filter-bar">
            <div class="filter-chip-row" role="group" aria-label="記錄類型">
                <button type="button" class="filter-chip" data-filter-type="all">全部</button>
                <button type="button" class="filter-chip" data-filter-type="cupping">${TYPE_LABELS.cupping}</button>
                <button type="button" class="filter-chip" data-filter-type="tasting">${TYPE_LABELS.tasting}</button>
                <button type="button" class="filter-chip" data-filter-type="session">${TYPE_LABELS.session}</button>
            </div>
            <div class="filter-q-wrap">
                <input type="search" class="form-control form-control-sm" id="filter-q"
                       placeholder="搜尋豆名、店家、風味、備註…" aria-label="搜尋記錄" autocomplete="off">
            </div>
            <button type="button" class="btn btn-sm btn-outline-secondary filter-adv-btn" id="filter-adv-btn">
                <i class="bi bi-sliders" aria-hidden="true"></i>進階篩選<span class="filter-adv-badge" id="filter-adv-badge" hidden></span>
            </button>
        </div>
        <div class="list-order-bar">
            <select class="form-select form-select-sm" id="list-sort" aria-label="排序">
                ${Object.entries(SORT_OPTIONS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
            </select>
            <select class="form-select form-select-sm" id="list-group" aria-label="分組">
                ${Object.entries(GROUP_OPTIONS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm btn-outline-secondary" id="list-compare" aria-pressed="false">比較</button>
        </div>
        <p class="compare-hint" id="compare-hint" role="status"></p>
        <div id="records-list" class="records-list"></div>`;
    comparePicks = null;
    document.getElementById('list-compare').addEventListener('click', () => {
        comparePicks = comparePicks ? null : [];
        drawCompareMode();
    });
    document.getElementById('records-list').addEventListener('click', onCompareClick);

    // 舊連結 ?shop= 已讀成 q，網址也改寫成 ?q=。
    if (query.shop && !query.q) syncFilterToHash();

    // 店家和記錄一起抓，不先等店家；每次 loadAndRenderCards 都會等它（見下）。
    listShopsReady = refreshShopsCache();

    // Full-text search (debounce 200ms)
    const qEl = document.getElementById('filter-q');
    qEl.value = state.listFilter.q;
    let qTimer;
    qEl.addEventListener('input', () => {
        clearTimeout(qTimer);
        qTimer = setTimeout(() => {
            // 若 debounce 期間已離開 records 視圖（輸入框被移出 DOM），
            // 就不要再重繪 / replaceState，避免改回 #/records 網址。
            if (!document.body.contains(qEl)) return;
            state.listFilter.q = qEl.value;
            syncFilterToHash();
            updateAdvBadge();
            // 搜尋欄位只在第一次需要時抓一次；之後改搜尋字只重繪，不重打 API。
            // listRows 還是 null（請求在途）時 renderCards 不做事，回應回來會用當下的 q 重繪。
            if (state.listFilter.q.trim() && !listRowsHaveSearch && !listPendingSearch) loadAndRenderCards();
            else renderCards();
        }, 200);
    });

    // Type chips
    document.querySelectorAll('.filter-chip[data-filter-type]').forEach(btn => {
        setSelected(btn, btn.dataset.filterType === state.listFilter.type);
        btn.addEventListener('click', () => {
            state.listFilter.type = btn.dataset.filterType;
            document.querySelectorAll('.filter-chip[data-filter-type]').forEach(b =>
                setSelected(b, b === btn));
            onFilterChange();
        });
    });

    // Sort / group
    for (const [id, key] of [['list-sort', 'sort'], ['list-group', 'group']]) {
        const el = document.getElementById(id);
        el.value = state.listFilter[key];
        el.addEventListener('change', () => {
            state.listFilter[key] = el.value;
            syncFilterToHash();
            renderCards();
        });
    }

    // Advanced filter drawer
    document.getElementById('filter-adv-btn').addEventListener('click', openFilterDrawer);

    updateAdvBadge();
    await loadAndRenderCards();
    if (!isCurrent()) return;
}

// 最近一次抓到、尚未篩選的列表。排序 / 分組只是重排，直接拿它重繪，不再打 API ——
// 否則較慢的舊請求晚回來，會用舊的排序 / 分組蓋掉新的畫面。
let listRows = null;
// listRows 是否含搜尋欄位（withSearch），只由勝出的回應設定。
let listRowsHaveSearch = false;
// 每次請求 +1；回來時序號不是最新的就丟掉，免得較早的回應蓋掉新的。
let listReqSeq = 0;
// 在途的那個請求是否帶 withSearch：等它回來時繼續打字，不必再發一次。
let listPendingSearch = false;
// 進列表頁時發出的店家請求。卡片的店名與店家關鍵字都要店家清單，所以每次畫卡片前都等它
// （refreshShopsCache 不會 reject）；掛載那次因此可能比之後的請求晚回，由 listReqSeq 丟掉。
let listShopsReady = Promise.resolve();

async function loadAndRenderCards() {
    const container = document.getElementById('records-list');
    if (!container) return;
    const seq = ++listReqSeq;
    const withSearch = state.listFilter.q.trim() !== '';
    listRows = null;
    listRowsHaveSearch = false;
    listPendingSearch = withSearch;
    container.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    try {
        const [rows] = await Promise.all([api.listRecords({ type: state.listFilter.type, withSearch }), listShopsReady]);
        if (seq !== listReqSeq || !container.isConnected) return;
        listRows = rows;
        listRowsHaveSearch = withSearch;
        listPendingSearch = false;
        renderCards();
    } catch (e) {
        if (seq !== listReqSeq) return;
        listPendingSearch = false;
        console.error(e);
        container.innerHTML = `<div class="empty-state error">
            <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
        </div>`;
    }
}

// 分組時先把場次攤平成杯再篩選，才不會把同場次裡不符合的杯也帶進來。
// 還沒有杯的場次保留原樣（落在「未指定」組），不然它會從分組清單裡消失。
function rowsForGrouping(rows) {
    return rows.flatMap(r => (r._type === 'session' && !(r.cups || []).length ? [r] : flattenSessionCups([r])));
}

// 讀的是當下的 sort / group，所以請求途中改了排序，回來時也會用新的。
function renderCards() {
    const container = document.getElementById('records-list');
    if (!container || !listRows) return;
    const { sort, group } = state.listFilter;
    const q = state.listFilter.q.trim();
    const kw = q.toLowerCase();
    const rows = applyAdvancedFilters(group === 'none' ? listRows : rowsForGrouping(listRows));
    if (rows.length === 0 && q) {
        container.innerHTML = `<div class="empty-state">
            <i class="bi bi-search" aria-hidden="true"></i>
            <p>找不到含「${escapeHtml(q)}」的記錄</p>
            <p class="empty-state-hint">換個關鍵字，或清除搜尋看看</p>
            <button type="button" class="btn btn-outline-secondary btn-sm" id="records-clear-search">清除搜尋</button>
        </div>`;
        // 只清搜尋字；類型 / 進階篩選 / 排序 / 分組都保留。
        document.getElementById('records-clear-search').addEventListener('click', () => {
            state.listFilter.q = '';
            const qEl = document.getElementById('filter-q');
            if (qEl) qEl.value = '';
            syncFilterToHash();
            renderCards();
            if (qEl) qEl.focus();
        });
        return;
    }
    if (rows.length === 0) {
        container.innerHTML = hasAnyFilter()
            ? `<div class="empty-state">
                <i class="bi bi-funnel" aria-hidden="true"></i>
                <p>找不到符合條件的記錄</p>
            </div>`
            : `<div class="empty-state">
                <i class="bi bi-inbox" aria-hidden="true"></i>
                <p>還沒有記錄</p>
                <a class="btn btn-primary btn-sm" href="#/new">新增第一筆</a>
            </div>`;
        return;
    }
    container.innerHTML = group === 'none'
        ? sortRecords(rows, sort).map(r => renderRecordCard(r, kw)).join('')
        : groupRecords(rows, group, sort).map(g => renderRecordGroup(g, kw)).join('');
    drawCompareMode();
}

// 沒取名的場次用建立時間當名字：同一天的好幾場在清單上才分得出來。
function sessionTitle(s) {
    if (s.title) return s.title;
    const t = s.created_at ? new Date(s.created_at) : null;
    if (!t || Number.isNaN(+t)) return '(未命名杯測)';
    return `杯測 ${t.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

function deriveTitle(r) {
    if (r._type === 'cupping') {
        return r.bean_name || r.origin || '(未命名沖煮)';
    }
    if (r._type === 'session') return sessionTitle(r);
    if (r._type === 'session_cup') return r.bean_name || '(未填豆名)';
    return r.item_ordered || r.bean_name || '(未指定品項)';
}

// 「符合：」提示行的片段，關鍵字以 <mark> 標出。先在原字串上切出「前 / 命中 / 後」
// 三段再各自 escape —— 先 escape 整串再找位置的話，&amp; 之類的實體會讓索引錯位。
function renderHitSnippet(value, kw) {
    const text = String(value).replace(/\r?\n/g, ' ');
    const lower = text.toLowerCase();
    // toLowerCase() 改變了長度（極少數字元）時，小寫字串的索引對不上原字串：不標 mark。
    const at = lower.length === text.length ? lower.indexOf(kw) : -1;
    if (at < 0) return escapeHtml(text);
    const end = at + kw.length;
    const clip = text.length > 20;
    const from = clip ? Math.max(0, at - 8) : 0;
    const to = clip ? Math.min(text.length, end + 8) : text.length;
    return (from > 0 ? '…' : '')
        + escapeHtml(text.slice(from, at))
        + `<mark class="search-hit">${escapeHtml(text.slice(at, end))}</mark>`
        + escapeHtml(text.slice(end, to))
        + (to < text.length ? '…' : '');
}

function renderSearchHit(hit, kw) {
    const cup = hit.cupCode ? `${escapeHtml(hit.cupCode)} · ` : '';
    const body = hit.flavor
        ? `${escapeHtml(hit.label)} ${renderHitSnippet(hit.value, kw)}`
        : `${escapeHtml(hit.label)}「${renderHitSnippet(hit.value, kw)}」`;
    return `符合：${cup}${body}`;
}

// kw：記錄列表的搜尋字（已轉小寫），有值且命中時卡片多一行「符合：…」。店家頁不傳。
function renderRecordCard(r, kw = '') {
    const type = r._type;
    // 場次卡的獎牌 / 分數取最高分那杯；沒有任何杯評過分時顯示「—」。
    const best = type === 'session' ? bestSessionCup(r.cups) : null;
    const scoreSrc = type === 'session' ? (best || {}) : r;
    const tier = scoreTier(scoreSrc);
    const score = typeof scoreSrc.coe_total === 'number' ? scoreSrc.coe_total.toFixed(1) : '—';
    const shop = shopName(r.shop_id);
    const date = fmtDate(recordDateIso(r));
    const title = deriveTitle(r);
    const hit = kw ? searchHit(r, kw) : null;
    let extraMeta = '';
    if (type === 'session') {
        extraMeta = `<span><i class="bi bi-cup" aria-hidden="true"></i>${(r.cups || []).length} 杯</span>`
            + (best ? `<span><i class="bi bi-trophy" aria-hidden="true"></i>${escapeHtml(best.code)}${best.bean_name ? ` · ${escapeHtml(best.bean_name)}` : ''}</span>` : '');
    } else if (type === 'session_cup') {
        extraMeta = `<span><i class="bi bi-grid-3x3-gap" aria-hidden="true"></i>${escapeHtml(r.session_title || TYPE_LABELS.session)} · ${escapeHtml(r.code)}</span>`;
    }
    return `
        <a class="record-card" href="${recordHref(r)}">
            <div class="record-card-medal ${tier ? tier.cssClass : ''}">
                <span class="record-card-medal-text">${tier ? tier.medal : '?'}</span>
                <span class="record-card-medal-score">${score}</span>
            </div>
            <div class="record-card-body">
                <div class="record-card-top">
                    <span class="record-card-type-badge type-${type}">${TYPE_LABELS[type] || ''}</span>
                    <span class="record-card-title">${escapeHtml(title)}</span>
                </div>
                <div class="record-card-meta">
                    ${shop ? `<span><i class="bi bi-shop" aria-hidden="true"></i>${escapeHtml(shop)}</span>` : ''}
                    ${extraMeta}
                    ${date ? `<span><i class="bi bi-calendar3" aria-hidden="true"></i>${escapeHtml(date)}</span>` : ''}
                </div>
                ${hit ? `<div class="record-card-hit">${renderSearchHit(hit, kw)}</div>` : ''}
            </div>
            <i class="bi bi-chevron-right record-card-chevron" aria-hidden="true"></i>
        </a>`;
}

// 未登入時的統一擋板。資料頁一律走這裡，不發任何查詢 —— Worker 也會擋，但前端先擋
// 才不會讓使用者看到一片空清單、以為資料不見了。
// Access 已經在邊緣擋掉未認證的請求，所以走到這裡只有兩種情況：/api/me 還沒回來，
// 或它失敗了。兩種都是「重新載入」能解的。
function renderSignInRequired() {
    return `<div class="card account-card"><div class="card-body text-center">
        <i class="bi bi-lock account-avatar-placeholder" aria-hidden="true"></i>
        <h2 class="card-title">請先登入</h2>
        <p class="text-muted">你的記錄與店家筆記只有登入後才看得到。</p>
        <button type="button" class="btn btn-primary" id="gate-signin">
            <i class="bi bi-arrow-clockwise me-2" aria-hidden="true"></i>重新載入
        </button>
    </div></div>`;
}

// 所有資料頁共用的前置檢查。回傳 true 代表已經接手渲染，呼叫端應直接 return。
function renderAccessGate(root) {
    if (!isSignedIn()) {
        root.innerHTML = renderSignInRequired();
        document.getElementById('gate-signin')?.addEventListener('click', retrySignIn);
        return true;
    }
    return false;
}

// ─── New record mode picker (shared by #/new page and shop dialog) ───────────
// Returns the record-type option anchors. Pass a shopId to carry it into the
// form via ?shop= so the new record is pre-linked to that shop. 杯測場次沒有場次層級
// 的店家，所以店家頁（有 shopId）只提供沖煮 / 品鑑兩種。
function newModePickerOptions(shopId = null) {
    const suffix = shopId ? `?shop=${encodeURIComponent(shopId)}` : '';
    return `
        <div class="new-mode-picker">
            <a class="new-mode-picker-btn" href="#/new/cupping${suffix}">
                <span class="new-mode-picker-icon"><i class="bi bi-cup-hot" aria-hidden="true"></i></span>
                <span class="new-mode-picker-label">${TYPE_LABELS.cupping}</span>
                <span class="new-mode-picker-desc">記錄自家或樣品豆，含沖煮參數與評分</span>
            </a>
            <a class="new-mode-picker-btn" href="#/new/tasting${suffix}">
                <span class="new-mode-picker-icon"><i class="bi bi-shop" aria-hidden="true"></i></span>
                <span class="new-mode-picker-label">${TYPE_LABELS.tasting}</span>
                <span class="new-mode-picker-desc">記錄店家飲用體驗，含氛圍、裝潢、服務</span>
            </a>
            ${shopId ? '' : `
            <a class="new-mode-picker-btn" href="#/new/session">
                <span class="new-mode-picker-icon"><i class="bi bi-grid-3x3-gap" aria-hidden="true"></i></span>
                <span class="new-mode-picker-label">${TYPE_LABELS.session}</span>
                <span class="new-mode-picker-desc">一次比較多支豆，每杯以編號或 A、B、C 編碼</span>
            </a>`}
        </div>`;
}

// ─── View: new record mode picker ───────────────────────────────────────────
function viewNewModePicker(root) {
    if (renderAccessGate(root)) return;
    root.innerHTML = `
        <div class="card new-mode-picker-card">
            <div class="card-body">
                <h2 class="card-title"><i class="bi bi-plus-circle" aria-hidden="true"></i>新增記錄</h2>
                <p class="new-mode-picker-hint">請先選擇記錄類型，建立後無法變更。</p>
                ${newModePickerOptions()}
            </div>
        </div>`;
}

// ─── View: 比較兩筆 (#/compare/<type>-<id>/<type>-<id>，#28) ─────────────────
// 差 1 分以上才標出來：調整分每格 0.5，差半格多半只是當天的感覺。
const COMPARE_GAP = 1;

function compareRecordPair(a, b) {
    const [va, vb] = [a, b].map(r => recordAdjustments(r._type, r));
    const names = r => [...new Set(recordFlavorLeafIds(r).map(decodeFlavorMeta).filter(Boolean).map(m => m.name))];
    const [fa, fb] = [names(a), names(b)];
    return {
        scores: adjustmentFields.map(({ key, label }) => {
            const both = typeof va[key] === 'number' && typeof vb[key] === 'number';
            const gap = both ? va[key] - vb[key] : 0;
            return { label, a: va[key], b: vb[key], higher: Math.abs(gap) < COMPARE_GAP ? null : gap > 0 ? 'a' : 'b' };
        }),
        flavors: { both: fa.filter(n => fb.includes(n)), a: fa.filter(n => !fb.includes(n)), b: fb.filter(n => !fa.includes(n)) },
        brewing: a._type === 'cupping' && b._type === 'cupping'
            ? brewingRows(a, { showEmpty: true }).map(([label, v], i) => ({ label, a: v, b: brewingRows(b, { showEmpty: true })[i][1] }))
                .filter(row => row.a !== '—' || row.b !== '—')
            : [],
    };
}

// 兩筆疊在同一組刻度上；第二筆用虛線，不只靠顏色分。
function compareRadarMarkup(a, b) {
    const values = [a, b].map(r => recordAdjustments(r._type, r));
    const box = { cx: 150, cy: 122, radius: 88 };
    const top = Math.max(...values.flatMap(v => Object.values(v)).filter(v => typeof v === 'number'), 2);
    const shapes = values.map(v => radarGeometry(v, box, top));
    if (shapes.some(g => !g)) return '';
    return `<svg class="radar compare-radar" viewBox="0 0 300 244" role="img" aria-label="兩筆的 8 項評分疊圖，數字見下表">
        ${shapes[0].rings.map(({ value, points }) => `<polygon class="radar-ring${value === 0 ? ' is-zero' : ''}" points="${radarPoints(points)}"></polygon>`).join('')}
        ${shapes.map((g, i) => `<polygon class="compare-shape is-${i ? 'b' : 'a'}" points="${radarPoints(g.shape)}"></polygon>`).join('')}
        ${shapes[0].labels.map(l => `<text class="radar-label" x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${l.text}</text>`).join('')}
    </svg>`;
}

function compareHeadMarkup(r, side) {
    const tier = scoreTier(r);
    const shop = shopName(r.shop_id);
    return `<th scope="col"><a class="compare-title" href="${recordHref(r)}"><span class="compare-key is-${side}" aria-hidden="true"></span>${escapeHtml(deriveTitle(r))}</a>
        <span class="compare-sub">${escapeHtml([shop, fmtDate(recordDateIso(r))].filter(Boolean).join(' · '))}</span>
        ${tierBadgeHtml(tier, tier ? `${tier.medal} ${formatCupScore(r)}` : null)}</th>`;
}

function compareMarkup(a, b) {
    const d = compareRecordPair(a, b);
    const cell = (text, win) => `<td class="${win ? 'is-higher' : ''}">${escapeHtml(text)}${win ? '<span class="visually-hidden">（較高）</span>' : ''}</td>`;
    const row = (label, x, y, higher = null) => `<tr><th scope="row">${escapeHtml(label)}</th>${cell(x, higher === 'a')}${cell(y, higher === 'b')}</tr>`;
    const flavorRow = (label, names) => (names.length ? `<div class="detail-eval-row"><span class="detail-eval-key">${label}</span><span class="detail-eval-val">${names.map(escapeHtml).join('、')}</span></div>` : '');
    const { both, a: onlyA, b: onlyB } = d.flavors;
    return `${brewBackHeader('#/records', '比較')}
        <div class="card"><div class="card-body">
            ${compareRadarMarkup(a, b)}
            <table class="compare-table">
                <thead><tr><td></td>${compareHeadMarkup(a, 'a')}${compareHeadMarkup(b, 'b')}</tr></thead>
                <tbody>${d.scores.map(s => row(s.label, formatAdjustment(s.a), formatAdjustment(s.b), s.higher)).join('')}
                    ${d.brewing.map(p => row(p.label, p.a, p.b)).join('')}</tbody>
            </table>
        </div></div>
        ${both.length + onlyA.length + onlyB.length ? `<div class="card"><div class="card-body">
            <h3 class="card-title"><i class="bi bi-tags" aria-hidden="true"></i>風味</h3>
            ${flavorRow('都有', both)}${flavorRow('只有左邊', onlyA)}${flavorRow('只有右邊', onlyB)}
        </div></div>` : ''}`;
}

async function viewCompare(root, refs) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    const parsed = refs.map(ref => String(ref || '').match(/^(cupping|tasting)-(.+)$/));
    if (parsed.length !== 2 || parsed.some(m => !m)) { viewNotFound(root); return; }
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    try {
        const [, ...rows] = await Promise.all([refreshShopsCache(), ...parsed.map(([, type, id]) => api.getRecord(type, id))]);
        if (!isCurrent()) return;
        if (rows.some(r => !r)) { viewNotFound(root); return; }
        const [a, b] = rows.map((r, i) => ({ ...r, _type: parsed[i][1] }));
        root.innerHTML = compareMarkup(a, b);
    } catch (e) {
        if (isCurrent()) brewLoadError(root, e);
    }
}

// 列表的比較模式：點卡片是選取，選滿兩筆就過去。離開列表頁自動結束。
let comparePicks = null;

function drawCompareMode() {
    const btn = document.getElementById('list-compare');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(!!comparePicks));
    btn.textContent = comparePicks ? '取消比較' : '比較';
    const hint = document.getElementById('compare-hint');
    hint.textContent = comparePicks ? `點兩筆沖煮或品鑑來比較（${comparePicks.length} / 2）` : '';
    document.querySelectorAll('#records-list .record-card').forEach(card =>
        card.classList.toggle('is-picked', !!comparePicks?.includes(card.getAttribute('href'))));
}

function onCompareClick(e) {
    const card = comparePicks && e.target.closest('.record-card');
    if (!card || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const href = card.getAttribute('href');
    if (!/^#\/(cupping|tasting)\//.test(href)) {
        showToast('杯測請到場次頁看排名；這裡只比較沖煮和品鑑');
        return;
    }
    comparePicks = comparePicks.includes(href) ? comparePicks.filter(h => h !== href) : [...comparePicks, href];
    if (comparePicks.length === 2) {
        navigate(`/compare/${comparePicks.map(h => h.slice(2).replace('/', '-')).join('/')}`);
        return;
    }
    drawCompareMode();
}

// ─── View: record detail (read-only) ───────────────────────────────────────
async function viewRecordDetail(root, { mode, recordId }) {
    if (renderAccessGate(root)) return;
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    const isCurrent = captureRoute();
    try {
        const [, r] = await Promise.all([refreshShopsCache(), api.getRecord(mode, recordId)]);
        if (!isCurrent()) return;
        if (!r) {
            root.innerHTML = `<div class="card"><div class="card-body">
                <h2 class="card-title"><i class="bi bi-exclamation-circle" aria-hidden="true"></i>找不到記錄</h2>
                <a class="btn btn-primary" href="#/records">回到記錄列表</a>
            </div></div>`;
            return;
        }
        const planStatus = await brewPlanStatus(r);
        if (!isCurrent()) return;
        root.innerHTML = renderRecordDetail(mode, r, { planStatus });
        document.getElementById('detail-share')?.addEventListener('click', () => openShareDialog(mode, r));
    } catch (e) {
        console.error(e);
        if (!isCurrent()) return;
        root.innerHTML = `<div class="empty-state error">
            <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
        </div>`;
    }
}

// 所依計劃還在不在（#147）：'exists' | 'deleted' | 'unknown'（讀取失敗）；沒有所依計劃是 null。
// 內建手沖法在程式裡，不用問 API。
async function brewPlanStatus(r) {
    if (!r.brew_plan_id) return null;
    if (BUILTIN_BREW_PLANS.some(p => p.id === r.brew_plan_id)) return 'exists';
    try {
        return (await api.getBrewPlan(r.brew_plan_id)) ? 'exists' : 'deleted';
    } catch {
        return 'unknown';
    }
}

function renderRecordDetail(mode, r, { planStatus = null } = {}) {
    const tier = scoreTier(r);
    const score = typeof r.coe_total === 'number' ? r.coe_total.toFixed(1) : '—';
    const title = deriveTitle({ ...r, _type: mode });
    const shop = shopName(r.shop_id);
    const shopLinkable = !!(r.shop_id && state.shops.find(s => s.id === r.shop_id));
    const date = mode === 'tasting' && r.visit_date ? fmtDate(r.visit_date) : fmtDate(r.created_at);

    return `
        <div class="detail-back-bar">
            <a class="detail-back-link" href="#/records">
                <i class="bi bi-chevron-left" aria-hidden="true"></i>返回記錄列表
            </a>
            <span class="detail-back-actions">
                ${mode === 'cupping' ? `<a class="btn btn-sm btn-outline-secondary" href="#/new/cupping?from=${enc(r.id)}"><i class="bi bi-arrow-repeat" aria-hidden="true"></i>再沖</a>` : ''}
                ${tier ? '<button type="button" class="btn btn-sm btn-outline-secondary" id="detail-share"><i class="bi bi-box-arrow-up" aria-hidden="true"></i>分享</button>' : ''}
                <span class="record-card-type-badge type-${mode}">${TYPE_LABELS[mode]}</span>
            </span>
        </div>

        <div class="card detail-header-card">
            <div class="card-body">
                <h2 class="detail-title">${escapeHtml(title)}</h2>
                <div class="detail-meta">
                    ${shop ? (shopLinkable
                        ? `<a class="detail-meta-shop" href="#/shops/${r.shop_id}"><i class="bi bi-shop" aria-hidden="true"></i>${escapeHtml(shop)}</a>`
                        : `<span><i class="bi bi-shop" aria-hidden="true"></i>${escapeHtml(shop)}</span>`) : ''}
                    ${date ? `<span><i class="bi bi-calendar3" aria-hidden="true"></i>${escapeHtml(date)}</span>` : ''}
                    ${mode === 'tasting' && r.price != null
                        ? `<span><i class="bi bi-cash-coin" aria-hidden="true"></i>$${escapeHtml(String(r.price))}</span>`
                        : ''}
                </div>
                ${r.bean_name ? `<a class="detail-bean-link" href="${beanHref(r.bean_name)}">看這支豆的所有記錄</a>` : ''}
            </div>
        </div>

        ${renderDetailBasicCard(mode, r)}
        ${mode === 'cupping' ? renderDetailBrewingCard(r, planStatus) : ''}
        ${mode === 'tasting' ? renderShopNoteLinkCard(r) : ''}

        <div class="card coe-card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-award-fill" aria-hidden="true"></i>分數</h3>
                <div class="coe-total-block">
                    <span class="coe-total-display detail-score-value">${score}</span>
                    <span class="coe-total-of">/ 100</span>
                    ${tier ? tierBadgeHtml(tier, null, { tint: true }) : ''}
                    ${tier ? `<span class="coe-total-desc">${escapeHtml(tier.description)}</span>` : ''}
                </div>
            </div>
        </div>

        <div class="card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-bookmark-star-fill" aria-hidden="true"></i>評分</h3>
                ${radarMarkup(mode, r)}
                ${renderDetailAdjustments(mode, r)}
                ${(r.defects || (Array.isArray(r.defects_tags) && r.defects_tags.length))
                    ? renderDetailDefectsNotes(r, '負面風味與備註')
                    : renderDetailDefectsNotes(r, '備註', 'bi-pencil')}
            </div>
        </div>`;
}

// 沖煮 / 品鑑詳細頁的 8 項（#169）。分數一律是紀錄上的 coe_total（舊紀錄是當時親手選的），
// 這裡只顯示各項調整分；舊紀錄的參考分在 recordAdjustments 換算，不標「舊制」。
// 舊紀錄的香氣內容在 observation.aroma；描述標籤新舊紀錄都列出（adjustChipSpec）。
function renderDetailAdjustments(mode, r) {
    const values = recordAdjustments(mode, r);
    const legacy = !isAdjustmentRecord(mode, r);
    const flavorChips = ids => (Array.isArray(ids) ? ids : [])
        .map(decodeFlavorMeta).filter(Boolean)
        .map(m => `<span class="detail-flavor-chip" style="${flavorChipStyle(m.color)}">${escapeHtml(m.name)}</span>`).join('');
    return `<div class="detail-adjust-list">${adjustmentFields.map(f => {
        const data = (legacy && f.key === 'aroma' ? r.observation?.aroma : r.evaluations?.[f.key]) || {};
        const chips = flavorChips(data.flavors);
        const chipRows = renderChipDetailRows(adjustChipSpec(f.key), data);
        const v = values[f.key];
        return `
            <div class="detail-adjust-item">
                <div class="detail-adjust-row${adjustmentTier(v) ? ` ${adjustmentTier(v).cssClass}` : ''}" data-level="${adjustmentTier(v) ? 'set' : 'none'}">
                    <span class="adjust-dot" aria-hidden="true"></span>
                    <span class="detail-adjust-label">${escapeHtml(f.label)}</span>
                    <span class="detail-adjust-value">${formatAdjustment(v)}</span>
                </div>
                ${data.dryAroma ? `<div class="detail-eval-row"><span class="detail-eval-key">乾香</span><span class="detail-eval-val">${escapeHtml(data.dryAroma)}</span></div>` : ''}
                ${data.wetAroma ? `<div class="detail-eval-row"><span class="detail-eval-key">濕香</span><span class="detail-eval-val">${escapeHtml(data.wetAroma)}</span></div>` : ''}
                ${chipRows}
                ${chips ? `<div class="detail-flavor-row">${chips}</div>` : ''}
                ${data.notes ? `<p class="detail-eval-notes">${escapeHtml(data.notes)}</p>` : ''}
            </div>`;
    }).join('')}</div>`;
}

// 豆子基本資訊列（沖煮詳細頁與杯測場次的每一杯共用）。
function beanInfoRows(r) {
    const rows = [];
    if (r.bean_type) rows.push(['豆子類型', r.bean_type === 'blend' ? '配方豆' : '單品']);
    if (r.bean_type !== 'blend') {
        if (r.origin) rows.push(['產地', r.origin]);
        if (r.process) rows.push(['處理法', r.process]);
    } else if (r.blend_composition) {
        rows.push(['配方組成', r.blend_composition]);
    }
    if (r.roast) rows.push(['烘焙度', r.roast]);
    return rows;
}

function renderDetailBasicCard(mode, r) {
    if (mode === 'cupping') {
        const rows = beanInfoRows(r);
        if (rows.length === 0) return '';
        return `
            <div class="card">
                <div class="card-body">
                    <h3 class="card-title"><i class="bi bi-info-circle" aria-hidden="true"></i>咖啡資訊</h3>
                    <dl class="detail-list">
                        ${rows.map(([k, v]) =>
                            `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}
                    </dl>
                </div>
            </div>`;
    }
    // tasting
    const rows = [];
    if (r.bean_type) rows.push(['豆子類型', r.bean_type === 'blend' ? '配方豆' : '單品']);
    if (r.item_ordered) rows.push(['點用品項', r.item_ordered]);
    if (r.bean_name) rows.push(['品項豆子名', r.bean_name]);
    if (r.brewing_method) rows.push(['沖煮方式', r.brewing_method]);
    if (rows.length === 0) return '';
    return `
        <div class="card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-journal-text" aria-hidden="true"></i>品鑑資訊</h3>
                <dl class="detail-list">
                    ${rows.map(([k, v]) =>
                        `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}
                </dl>
            </div>
        </div>`;
}

// 沖煮記錄的五個參數，詳細頁與表單的計劃摘要共用。詳細頁略過空的；摘要（showEmpty）顯示「—」。
function brewingRows(r, { showEmpty = false } = {}) {
    const rows = [
        ['方法', r.method],
        ['研磨度', r.grind],
        ['水溫', r.water_temp && `${r.water_temp} °C`],
        ['粉水比', r.ratio],
        ['萃取時間', r.extraction_time && `${r.extraction_time} 秒`],
    ];
    return showEmpty ? rows.map(([k, v]) => [k, v || '—']) : rows.filter(([, v]) => v);
}

function renderDetailBrewingCard(r, planStatus = null) {
    const rows = brewingRows(r);
    if (rows.length === 0 && !r.brew_plan_id) return '';
    const name = escapeHtml(r.brew_plan_name || '');
    let planRef = '';
    if (planStatus === 'exists') {
        planRef = `<a class="brew-plan-ref" href="#/plans/${enc(r.brew_plan_id)}">
            <span class="brew-plan-summary-label">依計劃</span><span class="brew-plan-summary-name">${name}</span>
            <i class="bi bi-chevron-right" aria-hidden="true"></i></a>`;
    } else if (planStatus) {
        const suffix = planStatus === 'deleted' ? '（計劃已刪除）' : '';
        planRef = `<p class="brew-plan-ref">
            <span class="brew-plan-summary-label">依計劃</span><span>${name}${suffix}</span></p>`;
    }
    return `
        <div class="card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-sliders" aria-hidden="true"></i>沖煮參數</h3>
                ${planRef}
                <dl class="detail-list">
                    ${rows.map(([k, v]) =>
                        `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}
                </dl>
            </div>
        </div>`;
}

// 店家體驗已不屬於單次品鑑，品鑑詳情頁只留一個往店家頁的入口。
function renderShopNoteLinkCard(r) {
    if (!r.shop_id) return '';
    return `
        <div class="card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-emoji-smile" aria-hidden="true"></i>店家體驗</h3>
                <p class="text-muted">環境、設施、服務等體驗屬於店家而非單次品鑑，記在店家頁。</p>
                <a class="btn btn-outline-secondary btn-sm" href="#/shops/${encodeURIComponent(r.shop_id)}">
                    <i class="bi bi-shop" aria-hidden="true"></i>查看我對這家店的筆記
                </a>
            </div>
        </div>`;
}

// 店家體驗的唯讀渲染，吃 shop_notes 的一列。空字串 = 這份筆記還沒填任何體驗欄位。
function renderShopNoteSections(n) {
    if (!n) return '';
    const notesP = s => s ? `<p class="detail-tag-notes">${escapeHtml(s)}</p>` : '';
    const evalRow = (k, v) => `<div class="detail-eval-row">
        <span class="detail-eval-key">${escapeHtml(k)}</span>
        <span class="detail-eval-val">${escapeHtml(v)}</span></div>`;
    const section = (icon, label, body) => body
        ? `<div class="detail-tag-section">
            <div class="detail-tag-section-title"><i class="bi ${icon}" aria-hidden="true"></i>${escapeHtml(label)}</div>
            ${body}</div>` : '';

    const ax = n.ambience_axes || {};
    const ambienceBody = ambienceAxes.filter(a => ax[a.key])
        .map(a => evalRow(a.label, axisValueLabel(a, ax[a.key]))).join('')
        + renderChipRow(n.facilities) + notesP(n.ambience_notes);

    const styleBody = (n.space_style ? renderChipRow([n.space_style]) : '')
        + renderChipRow(n.space_materials) + notesP(n.style_notes);

    const chipGroup = (label, arr) => arr && arr.length
        ? evalRow(label, arr.join('、')) : '';
    const sr = n.service_ratings || {};
    const serviceBody = serviceAxes.filter(a => sr[a.key])
        .map(a => evalRow(a.label, axisValueLabel(a, sr[a.key]))).join('')
        + chipGroup('餐點', n.menu_food)
        + chipGroup('飲料', n.drink_types)
        + notesP(n.service_notes);

    const legacy = legacyTagSections.map(sec => {
        const tags = n[`legacy_${sec.key}_tags`] || [];
        return tags.length ? section(sec.icon, `${sec.label}（舊版）`, renderChipRow(tags)) : '';
    }).join('');

    return section('bi-music-note-beamed', '環境感受', ambienceBody)
        + section('bi-easel', '空間風格', styleBody)
        + section('bi-person-check', '服務', serviceBody)
        + legacy;
}

function renderChipRow(values) {
    if (!values || values.length === 0) return '';
    return `<div class="detail-tag-row">${values.map(v =>
        `<span class="detail-tag-pill">${escapeHtml(v)}</span>`).join('')}</div>`;
}

function renderChipDetailRows(spec, data) {
    if (!spec || !data) return '';
    let html = '';
    Object.entries(spec).forEach(([subKey, sub]) => {
        const v = data[subKey];
        if (sub.type === 'single') {
            if (v) {
                html += `<div class="detail-eval-row">
                    <span class="detail-eval-key">${escapeHtml(sub.label)}</span>
                    <span class="detail-eval-val">${escapeHtml(v)}</span>
                </div>`;
            }
        } else {
            const arr = Array.isArray(v) ? v : (v ? [v] : []);
            if (arr.length > 0) {
                html += `<div class="detail-eval-row">
                    <span class="detail-eval-key">${escapeHtml(sub.label)}</span>
                    <span class="detail-eval-val">${arr.map(escapeHtml).join('、')}</span>
                </div>`;
            }
        }
    });
    return html;
}

// label：杯測叫「瑕疵與備註」；沖煮 / 品鑑叫「負面風味與備註」（「瑕疵」只用在杯測，#169）。
function renderDetailDefectsNotes(r, label = '瑕疵與備註', icon = 'bi-exclamation-diamond') {
    const defectsTags = Array.isArray(r.defects_tags) ? r.defects_tags : [];
    if (!r.defects && !r.notes && defectsTags.length === 0) return '';
    return `
        <div class="detail-eval-section">
            <h4 class="detail-eval-section-title">
                <span class="eval-icon"><i class="bi ${icon}" aria-hidden="true"></i></span>
                <span class="detail-eval-section-label">${escapeHtml(label)}</span>
            </h4>
            ${renderChipRow(defectsTags)}
            ${r.defects ? `<div class="detail-eval-row"><span class="detail-eval-key">補充</span><span class="detail-eval-val">${escapeHtml(r.defects)}</span></div>` : ''}
            ${r.notes ? `<p class="detail-eval-notes">${escapeHtml(r.notes)}</p>` : ''}
        </div>`;
}

function recordFlavorLeafIds(r) {
    const ids = [];
    if (r.evaluations) {
        for (const v of Object.values(r.evaluations)) {
            if (Array.isArray(v?.flavors)) ids.push(...v.flavors);
        }
    }
    const aroma = r.observation?.aroma;
    if (Array.isArray(aroma?.flavors)) ids.push(...aroma.flavors);
    // 只留葉節點：祖先 id 會是某個更深 id 的 `id + '__'` 前綴
    return ids.filter(id => typeof id === 'string'
        && !ids.some(other => typeof other === 'string' && other !== id && other.startsWith(id + '__')));
}

function summarizeRecords(records) {
    const cupping = records.filter(r => r._type === 'cupping').length;
    const tasting = records.filter(r => r._type === 'tasting').length;
    const sessionCup = records.filter(r => r._type === 'session_cup').length;
    const counts = { total: records.length, cupping, tasting, sessionCup };

    const scored = records.filter(r => typeof r.coe_total === 'number');
    const avgScore = scored.length
        ? scored.reduce((sum, r) => sum + r.coe_total, 0) / scored.length
        : null;
    const highest = scored.length
        ? scored.reduce((a, b) => (b.coe_total > a.coe_total ? b : a))
        : null;
    const lowest = scored.length
        ? scored.reduce((a, b) => (b.coe_total < a.coe_total ? b : a))
        : null;

    let lastDate = null;
    for (const r of records) {
        const d = recordDateIso(r);
        if (d && (!lastDate || d > lastDate)) lastDate = d;
    }

    const flavorCounts = new Map();
    for (const r of records) {
        for (const id of recordFlavorLeafIds(r)) {
            const meta = decodeFlavorMeta(id);
            if (!meta) continue;
            const prev = flavorCounts.get(meta.name);
            if (prev) prev.count += 1;
            else flavorCounts.set(meta.name, { name: meta.name, color: meta.color, count: 1 });
        }
    }
    const topFlavors = [...flavorCounts.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

    return {
        counts,
        avgScore,
        highest: highest ? { record: highest, score: highest.coe_total } : null,
        lowest: lowest ? { record: lowest, score: lowest.coe_total } : null,
        lastDate,
        topFlavors,
    };
}

// 個人數據頁（#/stats）的數字。輸入是 listRecords({ type: 'all' }) 的原始結果（場次未攤平）：
// 記錄數算「場次」，杯數、平均分與店家則以每一杯為單位（豆源店家掛在杯上）。
function summarizePersonalStats(records) {
    const sessions = records.filter(r => r._type === 'session').length;
    const flat = flattenSessionCups(records);
    const { counts, avgScore } = summarizeRecords(flat);
    const shopCount = new Set(flat.map(r => r.shop_id).filter(Boolean)).size;
    return {
        shopCount,
        cupping: counts.cupping,
        tasting: counts.tasting,
        sessions,
        sessionCups: counts.sessionCup,
        total: counts.cupping + counts.tasting + sessions,
        avgScore,
    };
}

// Per-shop counts + merged average for the shops list cards (issue #55).
// Keyed by shop_id; cupping/tasting/session_cup counted separately but the average
// merges all types and only includes numeric coe_total (matching summarizeRecords).
// 杯測場次要先經 flattenSessionCups 攤成單杯，店家是掛在杯上的。
function aggregateShopStats(records) {
    const byShop = new Map();
    for (const r of records) {
        if (!r.shop_id) continue;
        let s = byShop.get(r.shop_id);
        if (!s) {
            s = { cupping: 0, tasting: 0, sessionCup: 0, total: 0, scoreSum: 0, scoreCount: 0 };
            byShop.set(r.shop_id, s);
        }
        s.total += 1;
        if (r._type === 'tasting') s.tasting += 1;
        else if (r._type === 'cupping') s.cupping += 1;
        else if (r._type === 'session_cup') s.sessionCup += 1;
        if (typeof r.coe_total === 'number') {
            s.scoreSum += r.coe_total;
            s.scoreCount += 1;
        }
    }
    for (const s of byShop.values()) {
        s.avgScore = s.scoreCount ? s.scoreSum / s.scoreCount : null;
        delete s.scoreSum;
        delete s.scoreCount;
    }
    return byShop;
}

// 個人數據頁的分頁卡（issue #23）。輸入都是 flattenSessionCups 後的結果：杯測每一杯各算一筆，
// 沒有 CoE 總分的不進分布、趨勢與平均。
function scoreDistribution(flat) {
    const counts = new Map(totalScoreTiers.map(t => [t.id, 0]));
    for (const r of flat) {
        if (typeof r.coe_total !== 'number') continue;
        const id = tierFromScore(r.coe_total).id;
        counts.set(id, counts.get(id) + 1);
    }
    return totalScoreTiers.map(tier => ({ tier, count: counts.get(tier.id) }));
}

// recordDateIso 的月份（YYYY-MM）。visit_date / session_date 是純日期字串，直接取前 7 字；
// fallback 的 created_at 是 UTC 時間戳，要換成裝置時區的月份，才和以 now 算出的「本月」一致。
function recordMonthKey(r) {
    return recordDateStr(r).slice(0, 7);
}

// 最近 12 個曆月（由舊到新，最後一個是 now 的月份），依 recordMonthKey 分組；
// 沒有評分的月份 avg 為 null（圖上留空、不補 0）。
function monthlyAverages(flat, now = new Date()) {
    const months = [];
    for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const m = d.getMonth() + 1;
        months.push({ month: `${d.getFullYear()}-${String(m).padStart(2, '0')}`, label: `${m}月`, sum: 0, n: 0 });
    }
    const byMonth = new Map(months.map(m => [m.month, m]));
    for (const r of flat) {
        if (typeof r.coe_total !== 'number') continue;
        const m = byMonth.get(recordMonthKey(r));
        if (!m) continue;
        m.sum += r.coe_total;
        m.n += 1;
    }
    return months.map(({ month, label, sum, n }) => ({ month, label, avg: n ? sum / n : null }));
}

// 店家排行前 5 名，數字和店家列表卡片同源（aggregateShopStats）。
// 'avg'：只排有評分的店，平均分高的在前、同分筆數多的在前。
// 'count'：筆數多的在前、同筆數平均分高的在前，沒有評分的排最後。
function rankShops(flat, mode) {
    const rows = [...aggregateShopStats(flat)].map(([shopId, s]) => ({ shopId, avgScore: s.avgScore, total: s.total }));
    const byAvg = (a, b) => (a.avgScore === null) - (b.avgScore === null) || (b.avgScore ?? 0) - (a.avgScore ?? 0);
    const sorted = mode === 'avg'
        ? rows.filter(r => r.avgScore !== null).sort((a, b) => byAvg(a, b) || b.total - a.total)
        : rows.sort((a, b) => b.total - a.total || byAvg(a, b));
    return sorted.slice(0, 5);
}

// 風味輪 8 個大類的勾選次數（issue #25），照 `flavors` 的順序、0 次也回傳。
// 計數規則同店家頁「常見風味」：每筆取 recordFlavorLeafIds，只算 decodeFlavorMeta 解得出來的 id，
// 記到 id 裡 `__l1-<slug>` 那一段的大類。
function flavorCategoryCounts(flat) {
    const counts = new Map(flavors.map(f => [f.id, 0]));
    for (const r of flat) {
        for (const id of recordFlavorLeafIds(r)) {
            if (!decodeFlavorMeta(id)) continue;
            const slug = id.slice(id.indexOf('__l1-') + '__l1-'.length).split('__')[0];
            counts.set(slug, counts.get(slug) + 1);
        }
    }
    return flavors.map(f => ({ id: f.id, name: f.name, color: f.color, count: counts.get(f.id) }));
}

// Squarified treemap：items 須已濾掉 0 次並由大到小排好，回傳每項加上 { x, y, w, h }，
// 面積和 count 成比例、剛好鋪滿 width × height。
function treemapLayout(items, width, height) {
    const total = items.reduce((n, it) => n + it.count, 0);
    let rest = items.map(item => ({ item, area: (item.count * width * height) / total }));
    let x = 0, y = 0, w = width, h = height;
    const out = [];
    // 一列沿短邊排開時，最扁那一塊的長寬比（越接近 1 越好）。
    const worst = (row, side) => {
        const sum = row.reduce((n, r) => n + r.area, 0);
        const max = Math.max(...row.map(r => r.area));
        const min = Math.min(...row.map(r => r.area));
        return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
    };
    while (rest.length) {
        const side = Math.min(w, h);
        let n = 1;
        while (n < rest.length && worst(rest.slice(0, n + 1), side) <= worst(rest.slice(0, n), side)) n++;
        const row = rest.slice(0, n);
        rest = rest.slice(n);
        const sum = row.reduce((s, r) => s + r.area, 0);
        if (w >= h) {
            const t = sum / h;
            let yy = y;
            for (const r of row) {
                out.push({ ...r.item, x, y: yy, w: t, h: r.area / t });
                yy += r.area / t;
            }
            x += t;
            w -= t;
        } else {
            const t = sum / w;
            let xx = x;
            for (const r of row) {
                out.push({ ...r.item, x: xx, y, w: r.area / t, h: t });
                xx += r.area / t;
            }
            y += t;
            h -= t;
        }
    }
    return out;
}

// Trim a Taiwan postal-code + 縣市 prefix off a free-text address for compact
// display on the shops list cards (e.g. "105台灣臺北市松山區民有里…" →
// "松山區民有里…"). Every strip is guarded so it only fires on Chinese-format
// addresses: the postal code is only removed when followed by a CJK char (so
// a Latin "123 Main St" is left alone), and the 縣市 token only when it
// precedes a 區/鄉/鎮/市 token (so overseas "日本名古屋市…" stays intact).
function formatShopLocation(location) {
    if (!location) return '';
    return location
        .trim()
        .replace(/^\d{3,6}\s*(?=[一-龥])/, '')
        .replace(/^(台灣|臺灣)/, '')
        .replace(/^[一-龥]{2,3}[縣市](?=[一-龥]{1,3}[區鄉鎮市])/, '')
        .trim();
}

// 風味色塊上的字用黑或白，看哪個對比高（柑橘的黃底配白字只有 2.1）。
function flavorTextColor(hex) {
    const [r, g, b] = [1, 3, 5].map(i => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 1.05 / (luminance + 0.05) >= 4.5 ? '#ffffff' : '#000000';
}

function flavorChipStyle(color) {
    return `--ft-color:${color};--ft-fg:${flavorTextColor(color)}`;
}

function decodeFlavorMeta(id) {
    if (!id || typeof id !== 'string') return null;
    const l1Start = id.indexOf('__l1-');
    if (l1Start < 0) return null;
    const rest = id.slice(l1Start + '__l1-'.length);
    const l2Start = rest.indexOf('__l2-');
    const l1Slug = l2Start < 0 ? rest : rest.slice(0, l2Start);
    const l1 = flavors.find(f => f.id === l1Slug);
    if (!l1) return null;
    if (l2Start < 0) return { name: l1.name, color: l1.color };

    const afterL2 = rest.slice(l2Start + '__l2-'.length);
    const l3Start = afterL2.indexOf('__l3-');
    const l2Slug = l3Start < 0 ? afterL2 : afterL2.slice(0, l3Start);

    let l2Obj = null;
    if (Array.isArray(l1.sub)) {
        for (const s of l1.sub) {
            if (typeof s === 'string') {
                if (s.replace(/[/\s]/g, '') === l2Slug) {
                    return { name: s, color: l1.color };
                }
            } else if (s.id === l2Slug) {
                l2Obj = s;
                break;
            }
        }
    }
    if (!l2Obj) return null;
    if (l3Start < 0) return { name: l2Obj.name, color: l2Obj.color || l1.color };

    const l3Slug = afterL2.slice(l3Start + '__l3-'.length);
    if (Array.isArray(l2Obj.sub)) {
        for (const s of l2Obj.sub) {
            if (typeof s === 'string' && s.replace(/[/\s]/g, '') === l3Slug) {
                return { name: s, color: l2Obj.color || l1.color };
            }
        }
    }
    return null;
}

// ─── 雷達圖（#24）與分享圖卡（#35） ──────────────────────────────────────────
// 兩者共用 radarGeometry：詳情頁畫成 SVG，圖卡畫在 canvas 上，形狀一定一樣。
const RADAR_LABELS = {
    aroma: '香氣', flavor: '風味', cleanness: '清晰', acidity: '酸', sweetness: '甜', mouthfeel: '口感', aftertaste: '尾韻', balance: '平衡',
};
// 最低分 −1 畫在第一圈、不塌到中心；外圈至少到 2，分數更高就跟著放大到整數。
const RADAR_MIN = -2;

// values：recordAdjustments 的結果。有任何一項未判斷就回 null（形狀會誤導，不畫）。
// top：和別筆疊圖時共用的最高分。
function radarGeometry(values, { cx, cy, radius }, top = 2) {
    const scores = adjustmentFields.map(f => values[f.key]);
    if (scores.some(v => typeof v !== 'number')) return null;
    const max = Math.ceil(Math.max(top, ...scores));
    const at = (i, v) => {
        const angle = (Math.PI * 2 * i) / adjustmentFields.length - Math.PI / 2;
        const r = (radius * (v - RADAR_MIN)) / (max - RADAR_MIN);
        return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
    };
    const ring = v => adjustmentFields.map((_, i) => at(i, v));
    const levels = Array.from({ length: max - RADAR_MIN }, (_, i) => RADAR_MIN + 1 + i);
    return {
        rings: levels.map(v => ({ value: v, points: ring(v) })),
        shape: scores.map((v, i) => at(i, v)),
        labels: adjustmentFields.map((f, i) => {
            const angle = (Math.PI * 2 * i) / adjustmentFields.length - Math.PI / 2;
            return { text: RADAR_LABELS[f.key], x: cx + radius * 1.2 * Math.cos(angle), y: cy + radius * 1.15 * Math.sin(angle) };
        }),
    };
}

const radarPoints = points => points.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

function radarMarkup(mode, r) {
    const values = recordAdjustments(mode, r);
    const g = radarGeometry(values, { cx: 150, cy: 122, radius: 88 });
    if (!g) return '';
    const label = adjustmentFields.map(f => `${RADAR_LABELS[f.key]} ${formatAdjustment(values[f.key])}`).join('、');
    const tier = scoreTier(r);
    return `<svg class="radar${tier ? ` ${tier.cssClass}` : ''}" viewBox="0 0 300 244" role="img" aria-label="8 項評分雷達圖：${label}">
        ${g.rings.map(({ value, points }) => `<polygon class="radar-ring${value === 0 ? ' is-zero' : ''}" points="${radarPoints(points)}"></polygon>`).join('')}
        ${g.rings[g.rings.length - 1].points.map(p => `<line class="radar-ring" x1="150" y1="122" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}"></line>`).join('')}
        <polygon class="radar-shape" points="${radarPoints(g.shape)}"></polygon>
        ${g.shape.map(p => `<circle class="radar-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.6"></circle>`).join('')}
        ${g.labels.map(l => `<text class="radar-label" x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${l.text}</text>`).join('')}
    </svg>`;
}

// 圖卡要畫的內容；缺的欄位是空字串或空陣列，畫的時候整塊略過。
function shareCardModel(mode, r) {
    const note = String(r.notes || '').replace(/\s+/g, ' ').trim();
    const seen = new Map();
    recordFlavorLeafIds(r).map(decodeFlavorMeta).filter(Boolean).forEach(m => { if (!seen.has(m.name)) seen.set(m.name, m); });
    const bean = [r.origin, r.process, r.roast].filter(Boolean).join(' · ');
    return {
        title: deriveTitle({ ...r, _type: mode }),
        type: TYPE_LABELS[mode],
        shop: shopName(r.shop_id),
        detail: mode === 'cupping' ? bean : (r.bean_name && r.item_ordered ? r.bean_name : ''),
        date: fmtDate(recordDateIso({ ...r, _type: mode })),
        score: typeof r.coe_total === 'number' ? r.coe_total.toFixed(1) : '',
        tier: scoreTier(r),
        values: recordAdjustments(mode, r),
        flavors: [...seen.values()].slice(0, 5),
        note: [...note].length > 40 ? `${[...note].slice(0, 40).join('')}…` : note,
    };
}

const SHARE_SIZE = { width: 1080, height: 1350 };
const SHARE_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", sans-serif';

// 一行放得下就原樣，放不下就截斷加「…」。
function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    const chars = [...text];
    while (chars.length && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop();
    return `${chars.join('')}…`;
}

function wrapText(ctx, text, maxWidth, maxLines) {
    const lines = [''];
    for (const ch of text) {
        if (ctx.measureText(lines[lines.length - 1] + ch).width > maxWidth) {
            if (lines.length === maxLines) return [...lines.slice(0, -1), fitText(ctx, `${lines[maxLines - 1]}${ch}`, maxWidth)];
            lines.push('');
        }
        lines[lines.length - 1] += ch;
    }
    return lines;
}

// 圖卡固定淺色：貼到哪裡都一樣。等級色從樣式表讀，不另外抄一份。
function drawShareCard(ctx, m) {
    const { width: W, height: H } = SHARE_SIZE;
    const pad = 84;
    const probe = document.createElement('span');
    probe.className = m.tier.cssClass;
    document.body.appendChild(probe);
    const css = getComputedStyle(probe);
    const tierBg = css.getPropertyValue('--tier-bg').trim();
    const tierFg = css.getPropertyValue('--tier-fg').trim();
    probe.remove();
    // F 的底色太淡，線條與文字改用它的深色前景。
    const ink = m.tier.id === 'f' ? tierFg : tierBg;
    const font = (size, weight = 400) => { ctx.font = `${weight} ${size}px ${SHARE_FONT}`; };
    const text = (s, x, y, color, align = 'left') => {
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.fillText(s, x, y);
    };
    const pill = (x, y, w, h, color) => {
        // 不用 ctx.roundRect：Safari 15 沒有。
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x + h / 2, y + h / 2, h / 2, Math.PI / 2, -Math.PI / 2);
        ctx.arc(x + w - h / 2, y + h / 2, h / 2, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fill();
    };

    ctx.fillStyle = '#f6f7f8';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, W, 16);
    ctx.textBaseline = 'alphabetic';

    font(34, 600);
    text([m.type, m.date].filter(Boolean).join(' · '), pad, 118, '#5f6672');
    font(66, 800);
    const radar = radarGeometry(m.values, { cx: W / 2, cy: m.flavors.length || m.note ? 720 : 800, radius: 250 });
    // 沒有雷達圖（早期的紀錄）就把分數放大放中間，不留一塊空白。
    const scoreInMiddle = !radar;
    const titleWidth = W - pad * 2 - (scoreInMiddle ? 0 : 300);
    const titleLines = wrapText(ctx, m.title, titleWidth, 2);
    titleLines.forEach((line, i) => text(line, pad, 208 + i * 78, '#111418'));
    let y = 208 + (titleLines.length - 1) * 78;
    font(36, 500);
    for (const line of [m.shop, m.detail].filter(Boolean)) {
        y += 56;
        text(fitText(ctx, line, titleWidth), pad, y, '#4b5563');
    }
    font(scoreInMiddle ? 300 : 104, 800);
    text(m.score, scoreInMiddle ? W / 2 : W - pad, scoreInMiddle ? 780 : 214, ink, scoreInMiddle ? 'center' : 'right');
    font(36, 700);
    const tierWidth = ctx.measureText(m.tier.name).width + 56;
    const tierX = scoreInMiddle ? (W - tierWidth) / 2 : W - pad - tierWidth;
    const tierY = scoreInMiddle ? 850 : 244;
    pill(tierX, tierY, tierWidth, 62, tierBg);
    text(m.tier.name, tierX + tierWidth / 2, tierY + 44, tierFg, 'center');

    if (radar) {
        const path = points => {
            ctx.beginPath();
            points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.closePath();
        };
        for (const { value, points } of radar.rings) {
            path(points);
            ctx.strokeStyle = value === 0 ? '#9ca3af' : '#d9dde2';
            ctx.lineWidth = value === 0 ? 3 : 2;
            ctx.stroke();
        }
        path(radar.shape);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = ink;
        ctx.lineWidth = 6;
        ctx.lineJoin = 'round';
        ctx.stroke();
        font(32, 600);
        radar.labels.forEach(l => text(l.text, l.x, l.y + 11, '#4b5563', 'center'));
    }

    // 風味一排（放不下的就不畫），置中。
    font(34, 600);
    const chips = [];
    let used = 0;
    for (const f of m.flavors) {
        const w = ctx.measureText(f.name).width + 52;
        if (used + w > W - pad * 2) break;
        chips.push({ ...f, w });
        used += w + 16;
    }
    let x = (W - (used - 16)) / 2;
    for (const c of chips) {
        pill(x, 1070, c.w, 62, c.color);
        text(c.name, x + c.w / 2, 1113, flavorTextColor(c.color), 'center');
        x += c.w + 16;
    }

    if (m.note) {
        font(38, 400);
        wrapText(ctx, `「${m.note}」`, W - pad * 2, 2).forEach((line, i) => text(line, W / 2, 1200 + i * 52, '#111418', 'center'));
    }
    font(26, 500);
    text('Coffee Review', W / 2, H - 40, '#5f6672', 'center');
}

function shareCardBlob(mode, r, { withNote }) {
    const canvas = Object.assign(document.createElement('canvas'), SHARE_SIZE);
    const model = shareCardModel(mode, r);
    drawShareCard(canvas.getContext('2d'), withNote ? model : { ...model, note: '' });
    return new Promise((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob returned null'))), 'image/png');
    });
}

// 先看到圖再決定要不要送出去。備註是寫給自己看的，預設不放上圖卡。
// 圖在按「分享」之前就畫好：iOS 只有在點擊當下才准開分享選單，點了再畫會太晚。
function openShareDialog(mode, r) {
    const opener = document.activeElement;
    const name = `coffee-review-${recordDateStr({ ...r, _type: mode }) || todayLocalIso()}.png`;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop-custom';
    backdrop.innerHTML = `
        <div class="modal-shell" role="dialog" aria-modal="true" aria-labelledby="share-title">
            <header class="modal-header">
                <h3 id="share-title">分享圖卡</h3>
                <button type="button" class="modal-close" aria-label="關閉"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
            </header>
            <div class="modal-body">
                <img class="share-preview" alt="圖卡預覽" width="${SHARE_SIZE.width}" height="${SHARE_SIZE.height}">
                ${r.notes ? `<label class="share-note"><input type="checkbox" class="form-check-input" id="share-with-note">放上備註</label>` : ''}
                <button type="button" class="btn btn-primary w-100" id="share-go" disabled>產生中…</button>
            </div>
        </div>`;
    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open-custom');
    const restoreBackground = inertBackground(backdrop);
    const img = backdrop.querySelector('.share-preview');
    const go = backdrop.querySelector('#share-go');
    let file = null;
    let drawSeq = 0;

    const onKey = e => { if (e.key === 'Escape') close(); };
    function close() {
        URL.revokeObjectURL(img.src);
        backdrop.remove();
        document.body.classList.remove('modal-open-custom');
        document.removeEventListener('keydown', onKey);
        restoreBackground();
        if (opener?.isConnected) opener.focus?.();
    }
    const canShare = () => !!navigator.canShare?.({ files: [file] });
    async function draw() {
        const seq = ++drawSeq;
        go.disabled = true;
        try {
            const withNote = !!backdrop.querySelector('#share-with-note')?.checked;
            const blob = await shareCardBlob(mode, r, { withNote });
            if (seq !== drawSeq || !backdrop.isConnected) return;
            file = new File([blob], name, { type: 'image/png' });
            URL.revokeObjectURL(img.src);
            img.src = URL.createObjectURL(blob);
            go.textContent = canShare() ? '分享' : '下載圖片';
            go.disabled = false;
        } catch (e) {
            if (seq === drawSeq) showFailureToast('產生圖卡', e);
        }
    }
    async function send() {
        if (!canShare()) {
            downloadFile(file, name);
            showToast('圖卡已下載');
            return;
        }
        try {
            await navigator.share({ files: [file] });
        } catch (e) {
            // AbortError = 使用者自己關掉分享選單。其他情況（系統不准）改成下載。
            if (e.name !== 'AbortError') downloadFile(file, name);
        }
    }
    go.addEventListener('click', send);
    backdrop.querySelector('#share-with-note')?.addEventListener('change', draw);
    backdrop.querySelector('.modal-close').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    backdrop.querySelector('.modal-close').focus();
    draw();
}

function downloadFile(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ─── 風味練習（#/cards） ─────────────────────────────────────────────────────
// 閃卡：先回想、再翻面、自評。間隔複習用固定的盒子（Leitner）：記得就往下一盒、隔更久再出現。
// 進度只存在這台裝置。說明文字是自己寫的日常描述，不取自 SCA 風味輪或 WCR 詞典。
const FLASHCARDS = [
    ['檸檬', '風味', '尖而亮的酸，帶果皮的清香。', '切開檸檬，先聞皮、再聞果肉。'],
    ['橘子', '風味', '圓一點的酸，甜味跟得很近。', '剝橘子時噴出來的皮油。'],
    ['葡萄柚', '風味', '酸裡帶一點苦，尾巴乾爽。', '帶白膜的葡萄柚果肉。'],
    ['草莓', '風味', '甜香明顯，像果醬。', '草莓果醬和新鮮草莓各聞一次，比較差別。'],
    ['藍莓', '風味', '深色莓果的甜，帶一點酒感。', '壓碎的藍莓，或藍莓乾。'],
    ['黑莓', '風味', '比藍莓更沉，酸和澀都多一點。', '黑莓或桑椹。'],
    ['桃子', '風味', '軟的甜，香氣像絨毛。', '熟透的水蜜桃皮。'],
    ['杏桃', '風味', '桃子加一點酸，口感偏厚。', '杏桃乾。'],
    ['櫻桃', '風味', '深紅水果的甜，微微的杏仁味。', '新鮮櫻桃靠近核的地方。'],
    ['鳳梨', '風味', '很亮的酸甜，容易聯想到發酵。', '熟鳳梨的心和外圈，比較酸度。'],
    ['芒果', '風味', '濃厚的熱帶甜香，酸度低。', '熟芒果靠近皮的果肉。'],
    ['百香果', '風味', '香氣衝、酸度高，一聞就認得。', '現挖的百香果汁。'],
    ['茉莉', '風味', '輕的白花香，吐氣時最清楚。', '茉莉綠茶，放溫再聞。'],
    ['玫瑰', '風味', '甜的花香，帶一點粉感。', '玫瑰花茶或玫瑰醬。'],
    ['桂花', '風味', '花香裡有杏桃和蜂蜜。', '桂花釀。'],
    ['蜂蜜', '風味', '柔和的甜，尾巴帶花香。', '同一匙蜂蜜，直接吃和泡溫水各一次。'],
    ['焦糖', '風味', '糖加熱後的甜，帶一點苦。', '把白糖煮到琥珀色時的氣味。'],
    ['黑糖', '風味', '比焦糖厚，像糖蜜。', '黑糖塊。'],
    ['杏仁', '風味', '乾淨的堅果香，微甜。', '生杏仁和烤過的杏仁，比較差別。'],
    ['榛果', '風味', '油脂感的堅果香，偏甜。', '烤榛果，或榛果醬。'],
    ['花生', '風味', '厚實的烘烤堅果味。常見於烘焙不足時的生花生味。', '生花生和熟花生各一顆。'],
    ['牛奶巧克力', '風味', '甜、奶、可可混在一起，苦味低。', '牛奶巧克力在舌面上慢慢化開。'],
    ['黑巧克力', '風味', '可可的苦和一點果酸。', '70% 以上的黑巧克力。'],
    ['肉桂', '風味', '溫暖的甜辛香。', '肉桂棒折斷的地方。'],
    ['丁香', '風味', '強而集中的辛香，帶一點麻。', '一顆丁香就夠，靠近就聞得到。'],
    ['胡椒', '風味', '乾的辛香，刺激鼻腔。', '現磨黑胡椒。'],
    ['薄荷', '風味', '涼感比味道先到。', '揉過的薄荷葉。'],
    ['茶感', '風味', '輕、乾淨，尾巴有一點收斂。', '沖得淡一點的紅茶。'],
    ['青草', '風味', '剛割過的草味。太明顯時常是烘焙不足。', '折斷的草莖。'],
    ['菸草味', '風味', '乾燥葉子的甜與煙燻感。', '未點燃的菸絲，或濃的普洱茶。'],
    ['過萃', '沖煮問題', '苦、乾、澀留在舌頭後段。', '磨粗一點，或縮短時間。'],
    ['萃取不足', '沖煮問題', '尖酸、鹹、空，尾韻很快就沒了。', '磨細一點，或拉長時間。'],
    ['澀感', '口感', '嘴巴裡發乾、發皺。是觸感，不是味道。', '泡過久的紅茶，專心感覺臉頰內側。'],
    ['酸和澀', '分辨', '酸讓口水變多，澀讓嘴巴變乾。', '檸檬水和濃紅茶輪流喝。'],
    ['苦和澀', '分辨', '苦是舌頭嚐到的味道，澀是整個口腔的觸感。', '黑巧克力和沒熟的香蕉。'],
    ['尾韻', '用語', '吞下之後留在嘴裡的味道，看長短，也看舒不舒服。', '吞下後默數，記下幾秒還嚐得到。'],
    ['清晰度', '用語', '每個味道分得開，不混在一起。', '同一支豆放涼後再喝一次，看味道有沒有糊掉。'],
    ['平衡', '用語', '沒有一項特別搶，合在一起舒服。', '喝完馬上問自己：最先想到的是哪一項？'],
    ['悶蒸', '沖煮', '第一注少量的水，讓粉裡的氣體先跑掉，之後吃水才均勻。', '看粉床冒泡多不多；越新鮮的豆子冒越多。'],
    ['粉水比', '沖煮', '粉和水的重量比。1:15 是 1 g 粉配 15 g 水，數字越大越淡。', '同一支豆沖 1:14 和 1:17，比較濃淡。'],
    ['水洗', '處理法', '去掉果肉再乾燥，味道通常乾淨、酸比較亮。', '找同產區的水洗和日曬一起喝。'],
    ['日曬', '處理法', '帶著果肉一起曬乾，甜感和果香較重。', '和水洗並排聞乾香，最容易分。'],
    ['蜜處理', '處理法', '留一部分果膠去乾燥，介於水洗和日曬之間，甜感較明顯。', '留意甜感的厚度。'],
    ['厭氧發酵', '處理法', '在缺氧的桶子裡發酵，香氣強烈，常有酒香或熱帶水果味。', '先聞再喝，比較香氣和味道差多少。'],
].map(([front, topic, back, practice]) => ({ id: `term:${front}`, front, topic, back, practice }));

const CARDS_KEY = 'coffee-review:cards';
// 第 n 盒隔幾天再出現。0 = 還沒記住，今天就再來一次。
const CARD_BOX_DAYS = [0, 1, 3, 7, 14, 30];
const CARDS_PER_ROUND = 10;

function localDayNumber(d = new Date()) {
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

function loadCardProgress() {
    try {
        const v = JSON.parse(localStorage.getItem(CARDS_KEY));
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
        return {};
    }
}

function saveCardProgress(progress) {
    try {
        localStorage.setItem(CARDS_KEY, JSON.stringify(progress));
    } catch { /* 存不了就只在這次有效 */ }
}

// 記得 → 下一盒；模糊 → 留在原盒、明天再來；忘了 → 回到第 0 盒，這一輪最後再出現一次。
function gradeCard(entry, grade, today) {
    const box = Number.isInteger(entry?.box) ? Math.min(Math.max(entry.box, 0), CARD_BOX_DAYS.length - 1) : 0;
    if (grade === 'again') return { box: 0, due: today };
    if (grade === 'hard') return { box, due: today + 1 };
    const next = Math.min(box + 1, CARD_BOX_DAYS.length - 1);
    return { box: next, due: today + CARD_BOX_DAYS[next] };
}

// 這一輪的卡：到期的先（越早到期越前面），不夠再補沒看過的。
function pickCards(cards, progress, today, { limit = CARDS_PER_ROUND, random = Math.random } = {}) {
    const seen = c => Number.isFinite(progress[c.id]?.due); // 存壞的當作沒看過
    const due = cards.filter(c => seen(c) && progress[c.id].due <= today)
        .sort((a, b) => progress[a.id].due - progress[b.id].due);
    const fresh = cards.filter(c => !seen(c))
        .map(card => ({ card, order: random() }))
        .sort((a, b) => a.order - b.order)
        .map(x => x.card);
    return [...due, ...fresh].slice(0, limit);
}

// 用自己的記錄出題：看豆子資訊，回想當時記下的風味。沒有記風味的不出。
function recordCards(records) {
    return flattenSessionCups(records).flatMap(r => {
        const names = [...new Set(recordFlavorLeafIds(r).map(decodeFlavorMeta).filter(Boolean).map(m => m.name))];
        const title = r.bean_name || r.item_ordered;
        if (!names.length || !title) return [];
        const info = [r.origin, r.process, r.roast].filter(Boolean).join(' · ');
        return [{
            id: `rec:${r.id}`, front: title, topic: '我的記錄',
            hint: [info, fmtDate(recordDateIso(r))].filter(Boolean).join(' · '),
            back: names.join('、'), practice: r.notes || '', href: recordHref(r),
        }];
    });
}

const CARD_DECKS = [['terms', '咖啡詞彙'], ['records', '我的記錄']];

function cardMarkup(card, flipped) {
    const question = card.id.startsWith('rec:') ? '當時喝到哪些風味？' : card.topic === '風味' ? '這是什麼感覺？' : '是什麼意思？';
    return `<article class="card flashcard" aria-live="polite">
        <span class="flashcard-topic">${escapeHtml(card.topic)}</span>
        <h3 class="flashcard-front">${escapeHtml(card.front)}</h3>
        ${card.hint ? `<p class="flashcard-hint">${escapeHtml(card.hint)}</p>` : ''}
        ${flipped ? `<div class="flashcard-back">
            <p class="flashcard-answer">${escapeHtml(card.back)}</p>
            ${card.practice ? `<p class="flashcard-practice"><i class="bi ${card.href ? 'bi-journal-text' : 'bi-cup-hot'}" aria-hidden="true"></i><span>${escapeHtml(card.practice)}</span></p>` : ''}
            ${card.href ? `<a class="flashcard-link" href="${escapeHtml(card.href)}">看這筆記錄</a>` : ''}
        </div>` : `<p class="flashcard-question">${question}</p>`}
    </article>
    ${flipped ? `<div class="flashcard-grades" role="group" aria-label="記得多少">
        <button type="button" class="btn btn-outline-secondary" data-grade="again">忘了</button>
        <button type="button" class="btn btn-outline-secondary" data-grade="hard">模糊</button>
        <button type="button" class="btn btn-primary" data-grade="good">記得</button>
    </div>` : '<button type="button" class="btn btn-primary flashcard-flip" id="card-flip">先想一下，再翻面</button>'}`;
}

// 還沒到期的裡面最早的那張是幾天後；沒有就是 null。
function daysUntilNextCard(cards, progress, today) {
    const days = cards.map(c => progress[c.id]?.due - today).filter(n => n > 0);
    return days.length ? Math.min(...days) : null;
}

// decks.records 是 null = 記錄讀不到。
function mountFlashcards(root, decks) {
    let today = localDayNumber();
    const progress = loadCardProgress();
    const s = { deck: 'terms', queue: [], total: 0, done: 0, flipped: false };
    const start = deck => {
        today = localDayNumber(); // 開著過了午夜，換題組或再來一輪就用新的日期
        s.deck = deck;
        s.queue = pickCards(decks[deck] || [], progress, today);
        s.total = s.queue.length;
        s.done = 0;
        s.flipped = false;
    };
    const emptyText = () => {
        if (s.deck === 'records' && !decks.records) return '讀不到記錄，請重新整理再試一次。';
        if (s.deck === 'records' && !decks.records.length) return '還沒有記過風味的記錄。評分時展開「香氣」或「風味」就能勾選。';
        if (s.total) return `這一輪 ${s.total} 張都看完了。`;
        return `今天沒有要複習的，下一張在 ${daysUntilNextCard(decks[s.deck], progress, today)} 天後。`;
    };
    const draw = focus => {
        const card = s.queue[0];
        const more = !card && pickCards(decks[s.deck] || [], progress, today).length > 0;
        root.innerHTML = `${brewBackHeader('#/me', '風味練習')}
            <div class="flashcard-bar">
                <div class="stats-toggle" role="group" aria-label="題目來源">${CARD_DECKS.map(([id, label]) =>
        `<button type="button" class="stats-toggle-btn" data-deck="${id}" aria-pressed="${id === s.deck}">${label}</button>`).join('')}</div>
                ${s.total ? `<span class="flashcard-count">${s.done} / ${s.total}</span>` : ''}
            </div>
            ${card ? cardMarkup(card, s.flipped) : `<div class="empty-state">
                <i class="bi ${s.total ? 'bi-check-circle' : 'bi-cup-hot'}" aria-hidden="true"></i><p>${emptyText()}</p>
                ${more ? '<button type="button" class="btn btn-primary btn-sm" id="card-more">再來一輪</button>' : ''}
            </div>`}`;
        if (focus) root.querySelector(focus)?.focus();
    };
    // 監聽掛在這一次的容器上，重畫內容不會疊加。
    root.onclick = e => {
        const deck = e.target.closest('[data-deck]')?.dataset.deck;
        if (deck) { start(deck); draw(`[data-deck="${deck}"]`); return; }
        if (e.target.closest('#card-more')) { start(s.deck); draw('#card-flip'); return; }
        if (e.target.closest('#card-flip')) { s.flipped = true; draw('[data-grade="good"]'); return; }
        const grade = e.target.closest('[data-grade]')?.dataset.grade;
        if (!grade) return;
        const card = s.queue.shift();
        progress[card.id] = gradeCard(progress[card.id], grade, localDayNumber());
        saveCardProgress(progress);
        if (grade === 'again') s.queue.push(card);
        else s.done += 1;
        s.flipped = false;
        draw('#card-flip');
    };
    start('terms');
    draw();
}

async function viewFlashcards(root) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    // 讀不到記錄時，咖啡詞彙照樣能練。
    const records = await api.listRecords({ type: 'all', withSearch: true }).catch(e => {
        console.error(e);
        return null;
    });
    if (!isCurrent()) return;
    const host = document.createElement('div');
    root.replaceChildren(host);
    mountFlashcards(host, { terms: FLASHCARDS, records: records && recordCards(records) });
}

// ─── View: 照著計劃沖 (#/plans/<id>/brew) ────────────────────────────────────
// 時間一律由時間戳算，不靠計數：手機鎖屏或切走再回來，秒數還是對的。
// t 秒時在哪一步；超過最後一步就是 done。
function brewMoment(blocks, t) {
    const index = blocks.findIndex(b => t < b.end);
    if (index < 0) return { done: true, index: blocks.length, block: null, next: null, remaining: 0 };
    const block = blocks[index];
    return { done: false, index, block, next: blocks[index + 1] || null, remaining: Math.ceil(block.end - t) };
}

function createStopwatch(now = Date.now) {
    let banked = 0;
    let startedAt = null;
    return {
        get running() { return startedAt !== null; },
        seconds: () => (banked + (startedAt === null ? 0 : now() - startedAt)) / 1000,
        start() { startedAt ??= now(); },
        pause() {
            if (startedAt === null) return;
            banked += now() - startedAt;
            startedAt = null;
        },
        reset() {
            banked = 0;
            startedAt = null;
        },
    };
}

// 計劃結束後還在滴，讓使用者自己按停；忘了按就在這之後自動停。
const BREW_OVERTIME_SECONDS = 600;

function brewStepTitle(b) {
    if (b.kind === 'wait') return '等待';
    return b.bloom ? `悶蒸，注到 ${fmtGrams(b.cum)} g` : `注到 ${fmtGrams(b.cum)} g`;
}

function brewTimerMarkup(plan) {
    return `${brewBackHeader(`#/plans/${enc(plan.id)}`, plan.name)}
        <section class="card brew-timer" aria-label="沖煮計時">
            <div class="brew-timer-clock" id="brew-clock" role="timer">0:00</div>
            <div id="brew-now" aria-live="polite"></div>
            <div class="brew-timer-count" id="brew-count"></div>
            ${brewBarMarkup(plan.steps)}
            <div class="brew-timer-track" aria-hidden="true"><span id="brew-progress"></span></div>
            <p class="brew-timer-next" id="brew-next"></p>
        </section>
        <div class="brew-timer-actions">
            <button type="button" class="btn btn-outline-secondary" id="brew-reset" disabled>重來</button>
            <button type="button" class="btn btn-primary" id="brew-toggle">開始</button>
        </div>
        <a class="btn btn-outline-primary brew-timer-done" id="brew-done" hidden></a>`;
}

// 換步驟時的提醒：短震動＋一聲短音。裝置不支援就只有畫面。
function createBrewCue() {
    let audio = null;
    return {
        // 瀏覽器要求在使用者點擊時才能啟用聲音，所以由「開始」按鈕呼叫。
        unlock() {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (Ctx) audio ??= new Ctx();
            audio?.resume?.();
        },
        play() {
            navigator.vibrate?.(200);
            if (!audio) return;
            const osc = audio.createOscillator();
            const gain = audio.createGain();
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.2, audio.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
            osc.connect(gain).connect(audio.destination);
            osc.start();
            osc.stop(audio.currentTime + 0.25);
        },
        close() { audio?.close?.(); },
    };
}

function mountBrewTimer(root, plan, { now = Date.now, cue = createBrewCue() } = {}) {
    const blocks = planBlocks(plan.steps);
    const { endSeconds } = planSummary(plan);
    const watch = createStopwatch(now);
    root.innerHTML = brewTimerMarkup(plan);
    const $ = id => root.querySelector(`#${id}`);
    let shownStep = null;
    let timer = null;
    let wakeLock = null;

    // 沖煮時螢幕不要暗。切走時系統會自動放掉，回來要再要一次。
    const keepAwake = async () => {
        if (!watch.running || document.visibilityState !== 'visible') return;
        try {
            const lock = await navigator.wakeLock?.request('screen');
            // 切到背景時系統已經放掉的那個不算數
            const held = wakeLock && !wakeLock.released;
            if (held || !watch.running) lock?.release(); // 等的時候已經暫停，或另一次先要到了
            else wakeLock = lock;
        } catch { /* 省電模式等情況會拒絕，計時照常 */ }
    };
    const stop = () => {
        clearInterval(timer);
        timer = null;
        wakeLock?.release?.();
        wakeLock = null;
    };

    const draw = () => {
        const t = watch.seconds();
        const m = brewMoment(blocks, t);
        $('brew-clock').textContent = fmtClock(Math.floor(t));
        $('brew-count').textContent = m.done ? '' : `${m.remaining} 秒`;
        $('brew-progress').style.width = `${Math.min(100, (t / endSeconds) * 100)}%`;
        if (shownStep !== m.index) {
            const changed = shownStep !== null && watch.running;
            shownStep = m.index;
            const note = m.block && [m.block.temp != null ? `${fmtGrams(m.block.temp)}°C` : '', m.block.note].filter(Boolean).join(' · ');
            $('brew-now').innerHTML = m.done
                ? '<p class="brew-timer-step">完成</p>'
                : `<p class="brew-timer-step">${escapeHtml(brewStepTitle(m.block))}</p>
                    <p class="brew-timer-note">${m.block.kind === 'pour' ? `這一注 +${fmtGrams(m.block.inc)} g` : ''}${note ? `${m.block.kind === 'pour' ? ' · ' : ''}${escapeHtml(note)}` : ''}</p>`;
            $('brew-next').textContent = m.done ? '' : m.next ? `接著：${brewStepTitle(m.next)}（${fmtClock(m.next.start)}）` : '接著：完成';
            if (changed) cue.play();
        }
        const done = $('brew-done');
        done.hidden = t < 1 || watch.running;
        if (!done.hidden) {
            done.href = `#/new/cupping?plan=${enc(plan.id)}&time=${Math.round(t)}`;
            done.textContent = `記下這一杯（${fmtClock(Math.round(t))}）`;
        }
        $('brew-toggle').textContent = watch.running ? (m.done ? '滴完了，停止' : '暫停') : t > 0 ? '繼續' : '開始';
        $('brew-reset').disabled = t === 0;
    };
    const pause = () => {
        watch.pause();
        stop();
    };
    const dispose = () => {
        pause();
        cue.close();
        document.removeEventListener('visibilitychange', keepAwake);
    };
    const tick = () => {
        if (watch.seconds() > endSeconds + BREW_OVERTIME_SECONDS) pause();
        draw();
    };

    $('brew-toggle').addEventListener('click', () => {
        if (watch.running) {
            pause();
        } else {
            cue.unlock();
            watch.start();
            timer = setInterval(tick, 200);
            keepAwake();
        }
        draw();
    });
    $('brew-reset').addEventListener('click', () => {
        watch.reset();
        stop();
        shownStep = null;
        draw();
        $('brew-toggle').focus();
    });
    document.addEventListener('visibilitychange', keepAwake);
    draw();
    return { tick, dispose };
}

async function viewBrewTimer(root, id) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    try {
        const plan = await findBrewPlan(id);
        if (!isCurrent()) return;
        if (!plan) { viewNotFound(root); return; }
        routeCleanup = mountBrewTimer(root, plan).dispose;
    } catch (e) {
        if (isCurrent()) brewLoadError(root, e);
    }
}

// ─── View: 我的豆子 (#/beans、#/beans/<名稱>) ────────────────────────────────
// 豆子沒有自己的資料表，用豆名把沖煮、品鑑、杯測的杯歸在一起；大小寫與多餘空白不算不同。
function beanKey(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function summarizeBeans(records) {
    const map = new Map();
    for (const r of flattenSessionCups(records)) {
        const key = beanKey(r.bean_name);
        if (!key) continue;
        if (!map.has(key)) map.set(key, { key, rows: [] });
        map.get(key).rows.push(r);
    }
    return [...map.values()].map(({ key, rows }) => {
        const sorted = sortRecords(rows, 'date-desc');
        const scored = rows.filter(r => typeof r.coe_total === 'number');
        return {
            key,
            name: sorted[0].bean_name.trim(),
            rows: sorted,
            avgScore: scored.length ? scored.reduce((s, r) => s + r.coe_total, 0) / scored.length : null,
            best: scored.length ? sortRecords(scored, 'score-desc')[0] : null,
            info: ['origin', 'process', 'roast'].map(k => sorted.find(r => r[k])?.[k]).filter(Boolean).join(' · '),
        };
    }).sort((a, b) => compareByDateDesc(a.rows[0], b.rows[0]));
}

const beanHref = name => `#/beans/${enc(beanKey(name))}`;

function beanRowMarkup(b) {
    const tier = b.best ? scoreTier(b.best) : null;
    return `<a class="record-card" href="${beanHref(b.name)}">
        <div class="record-card-medal ${tier ? tier.cssClass : ''}">
            <span class="record-card-medal-text">${tier ? tier.medal : '?'}</span>
            <span class="record-card-medal-score">${b.best ? b.best.coe_total.toFixed(1) : '—'}</span>
        </div>
        <div class="record-card-body">
            <div class="record-card-top"><span class="record-card-title">${escapeHtml(b.name)}</span></div>
            <div class="record-card-meta">
                <span>${b.rows.length} 筆</span>
                ${b.avgScore !== null && b.rows.length > 1 ? `<span>平均 ${b.avgScore.toFixed(1)}</span>` : ''}
                ${b.info ? `<span>${escapeHtml(b.info)}</span>` : ''}
            </div>
        </div>
        <i class="bi bi-chevron-right record-card-chevron" aria-hidden="true"></i>
    </a>`;
}

// 每一次怎麼沖、得幾分，分數高的在前。只有一次或都沒記參數就不列。
function beanBrewsMarkup(rows) {
    const brews = sortRecords(rows.filter(r => r._type === 'cupping' && (r.grind || r.water_temp || r.ratio || r.extraction_time)), 'score-desc');
    if (brews.length < 2) return '';
    const cell = v => `<td>${escapeHtml(v || '—')}</td>`;
    return `<div class="card"><div class="card-body">
        <h3 class="card-title"><i class="bi bi-sliders" aria-hidden="true"></i>參數與分數</h3>
        <div class="bean-brews-wrap" tabindex="0" role="region" aria-label="參數與分數">
            <table class="bean-brews">
                <thead><tr><th scope="col">分數</th><th scope="col">方法</th><th scope="col">研磨</th><th scope="col">水溫</th><th scope="col">粉水比</th><th scope="col">時間</th></tr></thead>
                <tbody>${brews.map(r => `<tr>
                    <th scope="row"><a href="${recordHref(r)}">${formatCupScore(r)}</a></th>
                    ${cell(r.method)}${cell(r.grind)}${cell(r.water_temp && `${r.water_temp}°C`)}${cell(r.ratio)}
                    ${cell(/^\d+$/.test(r.extraction_time || '') ? fmtClock(Number(r.extraction_time)) : r.extraction_time)}
                </tr>`).join('')}</tbody>
            </table>
        </div>
    </div></div>`;
}

function beanDetailMarkup(b) {
    const lastBrew = b.rows.find(r => r._type === 'cupping');
    const bestBrew = b.best?._type === 'cupping' ? b.best : null;
    const again = bestBrew || lastBrew;
    return `${brewBackHeader('#/beans', b.name)}
        <div class="card"><div class="card-body">
            ${b.info ? `<p class="bean-info">${escapeHtml(b.info)}</p>` : ''}
            <div class="shop-summary-grid">
                <div class="shop-summary-stat"><span class="shop-summary-stat-num">${b.rows.length}</span><span class="shop-summary-stat-label">筆記錄</span></div>
                <div class="shop-summary-stat"><span class="shop-summary-stat-num">${b.avgScore === null ? '—' : b.avgScore.toFixed(1)}</span><span class="shop-summary-stat-label">平均分數</span></div>
                <div class="shop-summary-stat"><span class="shop-summary-stat-num">${b.best ? b.best.coe_total.toFixed(1) : '—'}</span><span class="shop-summary-stat-label">最高分</span></div>
            </div>
            ${again ? `<a class="btn btn-primary w-100" href="#/new/cupping?from=${enc(again.id)}">
                <i class="bi bi-arrow-repeat me-1" aria-hidden="true"></i>${bestBrew ? '照最高分那次再沖' : '照上次再沖'}</a>` : ''}
        </div></div>
        ${beanBrewsMarkup(b.rows)}
        <h3 class="bp-section-title">全部記錄</h3>
        <div class="records-list">${b.rows.map(r => renderRecordCard(r)).join('')}</div>`;
}

async function viewBeans(root, key = null) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    try {
        const [records] = await Promise.all([api.listRecords({ type: 'all', withBrew: true }), refreshShopsCache()]);
        if (!isCurrent()) return;
        const beans = summarizeBeans(records);
        if (key !== null) {
            const bean = beans.find(b => b.key === beanKey(key));
            if (bean) root.innerHTML = beanDetailMarkup(bean);
            else viewNotFound(root);
            return;
        }
        root.innerHTML = brewBackHeader('#/me', '我的豆子') + (beans.length
            ? `<div class="records-list">${beans.map(beanRowMarkup).join('')}</div>`
            : `<div class="empty-state"><i class="bi bi-inbox" aria-hidden="true"></i><p>記錄裡填了豆名，就會出現在這裡。</p>
                <a class="btn btn-primary btn-sm" href="#/new">新增記錄</a></div>`);
    } catch (e) {
        if (isCurrent()) brewLoadError(root, e);
    }
}

// ─── 口味偏好（我的數據） ────────────────────────────────────────────────────
const TASTE_FIELDS = [['origin', '產地'], ['process', '處理法'], ['roast', '烘焙度']];
// 只有一兩筆的平均會誤導，至少 3 筆才列。
const TASTE_MIN = 3;

function tastePreferences(flat, field) {
    const groups = new Map();
    for (const r of flat) {
        const label = String(r[field] || '').trim();
        if (!label || typeof r.coe_total !== 'number') continue;
        const g = groups.get(label) || { label, sum: 0, count: 0 };
        g.sum += r.coe_total;
        g.count += 1;
        groups.set(label, g);
    }
    const all = [...groups.values()].map(({ label, sum, count }) => ({ label, count, avg: sum / count }));
    return {
        rows: all.filter(g => g.count >= TASTE_MIN).sort((a, b) => b.avg - a.avg || b.count - a.count).slice(0, 6),
        few: all.filter(g => g.count < TASTE_MIN).length,
    };
}

function tasteMarkup(flat, field) {
    const { rows, few } = tastePreferences(flat, field);
    const toggle = TASTE_FIELDS.map(([id, label]) =>
        `<button type="button" class="stats-toggle-btn" data-taste="${id}" aria-pressed="${id === field}">${label}</button>`).join('');
    // 長條從 74 分（最低級）起算，差幾分才看得出來；數字照寫。
    const width = avg => Math.min(100, Math.max(4, ((avg - 74) / 24) * 100));
    return `<div class="card"><div class="card-body">
        <h3 class="card-title"><i class="bi bi-heart" aria-hidden="true"></i>口味偏好</h3>
        <div class="stats-toggle taste-toggle" role="group" aria-label="依什麼比較">${toggle}</div>
        ${rows.length ? rows.map(g => `<div class="taste-row">
            <span class="taste-label">${escapeHtml(g.label)}</span>
            <span class="stats-dist-track"><span class="stats-dist-bar ${tierFromScore(g.avg).cssClass}" style="width: ${width(g.avg)}%"></span></span>
            <span class="taste-avg">${g.avg.toFixed(1)}</span><span class="taste-count">${g.count} 筆</span>
        </div>`).join('') : `<p class="stats-note">同一種至少要有 ${TASTE_MIN} 筆評分才會列出來。</p>`}
        ${rows.length && few ? `<p class="stats-note mt-2 mb-0">另有 ${few} 種不到 ${TASTE_MIN} 筆，先不列。</p>` : ''}
    </div></div>`;
}

function mountTaste(host, flat) {
    const draw = (field, focus) => {
        host.innerHTML = tasteMarkup(flat, field);
        if (focus) host.querySelector(`[data-taste="${field}"]`).focus();
    };
    host.addEventListener('click', e => {
        const field = e.target.closest('[data-taste]')?.dataset.taste;
        if (field) draw(field, true);
    });
    draw('origin', false);
}

// ─── 匯出我的資料（設定） ────────────────────────────────────────────────────
const CSV_COLUMNS = [
    ['類型', r => TYPE_LABELS[r._type]], ['日期', r => recordDateStr(r)], ['店家', r => r.shop_name],
    ['豆名', r => r.bean_name], ['品項', r => r.item_ordered], ['分數', r => r.coe_total],
    ['等級', r => scoreTier(r)?.name], ['豆子類型', r => ({ single: '單品', blend: '配方豆' })[r.bean_type]],
    ['產地', r => r.origin], ['處理法', r => r.process], ['配方', r => r.blend_composition], ['烘焙度', r => r.roast],
    ['方法', r => r.method || r.brewing_method], ['研磨度', r => r.grind], ['水溫', r => r.water_temp],
    ['粉水比', r => r.ratio], ['萃取秒數', r => r.extraction_time], ['沖煮計劃', r => r.brew_plan_name], ['價格', r => r.price],
    ['風味', r => [...new Set(recordFlavorLeafIds(r).map(decodeFlavorMeta).filter(Boolean).map(m => m.name))].join('、')],
    ['杯測場次', r => r.session_title], ['杯號', r => r.code], ['備註', r => r.notes],
];

// 試算表會把 = + - @ 開頭的格子當公式執行；文字前面加一個單引號就只是文字。數字不動。
function csvCell(value) {
    if (value === null || value === undefined) return '';
    const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportCsv(data) {
    const names = new Map(data.shops.map(s => [s.id, s.name]));
    const rows = flattenSessionCups([
        ...data.cupping_records.map(r => ({ ...r, _type: 'cupping' })),
        ...data.tasting_records.map(r => ({ ...r, _type: 'tasting' })),
        ...data.cupping_sessions.map(s => ({ ...s, _type: 'session', cups: data.cupping_session_cups.filter(c => c.session_id === s.id).sort((a, b) => a.position - b.position) })),
    ]).map(r => ({ ...r, shop_name: names.get(r.shop_id) }));
    const lines = [CSV_COLUMNS.map(([label]) => label), ...sortRecords(rows, 'date-desc').map(r => CSV_COLUMNS.map(([, get]) => get(r)))];
    // 開頭的 BOM 讓 Excel 用 UTF-8 開，中文才不會變亂碼。
    return `\ufeff${lines.map(l => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

async function exportMyData(format, btn) {
    btn.disabled = true;
    try {
        const data = await apiFetch('/api/export');
        delete data.user_id;
        const [body, type] = format === 'csv' ? [exportCsv(data), 'text/csv;charset=utf-8'] : [JSON.stringify(data, null, 2), 'application/json'];
        downloadFile(new Blob([body], { type }), `coffee-review-${todayLocalIso()}.${format}`);
        showToast('已匯出');
    } catch (e) {
        showFailureToast('匯出', e);
    } finally {
        btn.disabled = false;
    }
}

function exportRowMarkup() {
    return `<div class="list-group-item account-row">
        <div class="theme-row"><i class="bi bi-download" aria-hidden="true"></i><span>匯出我的資料</span>
            <span class="export-actions">
                <button type="button" class="btn btn-sm btn-outline-secondary" data-export="csv">CSV</button>
                <button type="button" class="btn btn-sm btn-outline-secondary" data-export="json">JSON</button>
            </span>
        </div>
        <p class="account-row-hint">CSV 用試算表開；JSON 是完整備份。</p>
    </div>`;
}

// ─── View: record form (沖煮 / 品鑑) ─────────────────────────────────────────
// 「再沖一次」與「記下這一杯」：帶入豆子與參數，評分與備註從空白開始。
// 資料在掛表單之前就讀好，套用時不用等：否則晚到的回應會蓋掉使用者已經打的字。
async function loadCuppingPrefill({ fromId, planId, seconds }) {
    const [record, plan] = await Promise.all([
        fromId ? api.getRecord('cupping', fromId) : null,
        planId ? findBrewPlan(planId) : null,
    ]);
    return { record, plan, seconds };
}

function applyCuppingPrefill({ record, plan, seconds }) {
    if (record) {
        applyRecordToForm('cupping', { ...record, notes: null });
        loadScoring(null);
    }
    if (plan) {
        setFormBrewPlan(brewPlanRecordFields(plan));
        const planned = planSummary(plan).endSeconds;
        // 記錄上的參數是計劃當下的值；這次實際不一樣的寫在備註（docs/adr/0004）。
        if (seconds && Math.abs(seconds - planned) >= 5) {
            document.getElementById('f-notes').value = `實際 ${fmtClock(seconds)}（計劃 ${fmtClock(planned)}）`;
        }
    }
    setCardExpanded(document.querySelector('[data-collapse-toggle="brewingParams"]'), true);
}

async function viewForm(root, { mode, recordId, prefillShopId = null, prefill = null }) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();

    const wantsPrefill = !!(prefill?.fromId || prefill?.planId);
    let prefillData = null;
    if (wantsPrefill) {
        root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
        const loading = loadCuppingPrefill(prefill).catch(e => {
            if (isCurrent()) showFailureToast('帶入', e);
            return null;
        });
        [prefillData] = await Promise.all([loading, refreshShopsCache()]);
        if (!isCurrent()) return;
    }

    // Mount the template
    const tpl = document.getElementById('tpl-form');
    root.innerHTML = '';
    root.appendChild(tpl.content.cloneNode(true));

    const form = { mode, recordId, prefillShopId };
    state.currentForm = form;

    setFormMode(mode);
    initAdjustmentWidget(mode);
    bindFormHandlers();
    const formEl = document.querySelector('.record-form');
    formEl.addEventListener('input', scheduleFormDraft);
    formEl.addEventListener('click', scheduleFormDraft);

    const blank = formPayloadSnapshot(mode);
    if (!wantsPrefill) await refreshShopsCache();
    if (!isCurrent() || state.currentForm !== form) return;
    // 等店家清單時使用者可能已經開始填：那也算「有輸入」，不能當成表單原本的樣子。
    const typedEarly = formPayloadSnapshot(mode) !== blank;
    populateShopSelect(document.getElementById('f-shop'), mode === 'tasting');
    applyShopPrefill(prefillShopId);

    // Process chip row is cupping-only; item picker (category row) is tasting-only.
    if (mode === 'cupping') {
        renderProcessChips();
    } else {
        renderItemCats();
    }
    loadSuggestions().then(populateSuggestDatalists);
    populateSuggestDatalists();

    const initialShopId = document.getElementById('f-shop')?.value || '';
    refreshImportBeanForShop(mode, initialShopId);
    // 沖煮傳空字串進去 = 重置狀態並收起卡片（避免沿用上一張品鑑表單的店家）。
    refreshFormShopNote(mode === 'tasting' ? initialShopId : '');

    if (recordId) {
        document.getElementById('f-save-label').textContent = '儲存變更';
        document.getElementById('f-delete').hidden = false;
        await loadRecordIntoForm(mode, recordId);
    } else {
        document.getElementById('f-save-label').textContent = '儲存';
        document.getElementById('f-delete').hidden = true;
        if (prefillData) applyCuppingPrefill(prefillData);
    }
    if (!isCurrent() || state.currentForm !== form) return;
    guardFormLeave(form);
    if (typedEarly) {
        formLeaveGuard.baseline = blank;
        scheduleFormDraft();
    }
    if (!recordId) offerFormDraft(mode);
}

// ─── 表單暫存（沖煮 / 品鑑，#178） ───────────────────────────────────────────
// 防的是 app 被系統關掉、分頁當掉：打到一半的內容留在這台裝置，下次開同一種表單時問要不要接著填。
// 存檔成功、或自己選擇離開，就刪掉。店家筆記不在裡面。
const DRAFT_PREFIX = 'coffee-review:unsaved:';
let draftTimer = null;

function readFormDraft(mode) {
    try {
        const d = JSON.parse(localStorage.getItem(DRAFT_PREFIX + mode));
        return d && d.userId === currentUserId() && d.payload && typeof d.payload === 'object' ? d : null;
    } catch {
        return null;
    }
}

function clearFormDraft(mode) {
    clearTimeout(draftTimer);
    try {
        localStorage.removeItem(DRAFT_PREFIX + mode);
    } catch { /* 沒得存就沒得刪 */ }
}

// 還沒回答要不要接著填舊的那份：這段時間不覆蓋、不刪掉它。
const draftOfferOpen = () => !!document.querySelector('.draft-offer');

function saveFormDraft() {
    clearTimeout(draftTimer);
    const form = formLeaveGuard?.form;
    if (!form || !state.user || draftOfferOpen() || form.recordId || state.currentForm !== form || formPayloadSnapshot(form.mode) === formLeaveGuard.baseline) return;
    try {
        localStorage.setItem(DRAFT_PREFIX + form.mode,
            JSON.stringify({ userId: currentUserId(), savedAt: Date.now(), payload: buildFormPayload(form.mode) }));
    } catch { /* 存不了就跟以前一樣，只有離開提醒 */ }
}

function scheduleFormDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveFormDraft, 500);
}

// 「接著填」要套在全新的空白表單上：套在已經帶入別筆的表單，草稿裡空著的欄位會留下那一筆的值。
let draftToRestore = null;

function offerFormDraft(mode) {
    const draft = readFormDraft(mode);
    const restore = draftToRestore === mode;
    draftToRestore = null;
    if (!draft) return;
    if (restore) {
        applyRecordToForm(mode, draft.payload);
        return;
    }
    const at = new Date(draft.savedAt);
    const box = document.createElement('div');
    box.className = 'card draft-offer';
    box.innerHTML = `<p>有一份還沒存的${TYPE_LABELS[mode]}（${fmtDate(at.toISOString())} ${formatClockTime(at)}）</p>
        <div class="modal-actions">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-draft="drop">不要了</button>
            <button type="button" class="btn btn-sm btn-primary" data-draft="restore">接著填</button>
        </div>`;
    box.addEventListener('click', async e => {
        const action = e.target.closest('[data-draft]')?.dataset.draft;
        if (!action) return;
        if (action === 'restore' && formHasUnsavedInput()) {
            const ok = await confirmDialog({ title: '接著填', message: '會換掉你剛剛填的內容，確定嗎？', confirmText: '換掉' });
            if (!ok || !box.isConnected) return;
        }
        box.remove();
        if (action === 'restore') {
            draftToRestore = mode;
            formLeaveGuard = null; // 換掉現在的內容已經問過了
            navigate(`/new/${mode}`);
            return;
        }
        clearFormDraft(mode);
        scheduleFormDraft();
    });
    document.querySelector('.record-form').prepend(box);
}

// ─── 離開提醒（沖煮 / 品鑑，#169） ──────────────────────────────────────────
// 表單有任何輸入時，換頁（hashchange）或關分頁（beforeunload）前要確認。不做草稿
// 或自動暫存（#137 刻意拿掉了）。「有輸入」= payload 和掛載完成那一刻不同，或店家
// 筆記改過。按下儲存且通過檢查後就拆掉，存檔中離開不會再問。
let formLeaveGuard = null; // { form, hash, baseline }

function formPayloadSnapshot(mode) {
    return JSON.stringify(buildFormPayload(mode));
}

function guardFormLeave(form) {
    formLeaveGuard = { form, hash: location.hash, baseline: formPayloadSnapshot(form.mode) };
}

function formHasUnsavedInput() {
    const g = formLeaveGuard;
    if (!g || state.currentForm !== g.form) return false;
    return formPayloadSnapshot(g.form.mode) !== g.baseline || formShopNoteIsDirty();
}

function confirmFormLeave() {
    return confirmDialog({
        title: '離開表單',
        message: '尚未儲存，確定離開？',
        confirmText: '離開',
        danger: true,
    });
}

let leavePromptOpen = false;

// 問一次，true = 離開。對話框開著時又按了上一頁，網址已經不是表單：取消就 push 一格
// 回表單（Back 之後 = […, 列表, 表單]，再按 Back 回得去）。前進、手打網址後取消會
// 多留一格，要逐格記序號才分得出方向，不值得。
async function askFormLeave(guard) {
    leavePromptOpen = true;
    const ok = await confirmFormLeave();
    leavePromptOpen = false;
    if (formLeaveGuard !== guard) return false;
    if (ok && !draftOfferOpen()) clearFormDraft(guard.form.mode);
    if (!ok && location.hash !== guard.hash) history.pushState(history.state, '', guard.hash);
    return ok;
}

// App 內的路由連結（tabbar…）在換 hash 之前就攔下來問，瀏覽紀錄完全不動。
// 修飾鍵 / 非左鍵是開新分頁，照瀏覽器的來。
async function onLeaveLinkClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest?.('a[href^="#/"]');
    if (!link || !formHasUnsavedInput()) return;
    const target = link.getAttribute('href');
    if (target === location.hash) return;
    e.preventDefault();
    const guard = formLeaveGuard;
    if (!(await askFormLeave(guard))) return;
    formLeaveGuard = null;
    // navigate：對話框開著時若已按上一頁到同一個 hash，就不會有 hashchange，得自己畫。
    // eslint-disable-next-line local/guard-after-await -- 等的是使用者自己按「離開」
    navigate(target.slice(1));
}

// 上一頁、手打網址：hash 已經換了才知道。對話框開著時再換的 hash 不另外問，
// 等那一個對話框決定（離開就畫最後停的那一頁）。
async function onHashChange() {
    if (leavePromptOpen) return;
    const guard = formLeaveGuard;
    if (guard && location.hash !== guard.hash && formHasUnsavedInput()) {
        if (!(await askFormLeave(guard))) return;
    }
    formLeaveGuard = null;
    // eslint-disable-next-line local/guard-after-await -- 等的是使用者自己按「離開」，畫的是現在的網址
    renderRoute();
}

function onBeforeUnload(e) {
    if (!formHasUnsavedInput()) return;
    e.preventDefault();
    e.returnValue = '';
}

function applyShopPrefill(shopId) {
    if (!shopId) return;
    const sel = document.getElementById('f-shop');
    if (!sel) return;
    if (state.shops.some(s => s.id === shopId)) {
        sel.value = shopId;
        renderShopTriggerLabel();
    }
}

function setFormMode(mode) {
    document.querySelectorAll('[data-mode-only]').forEach(el => {
        el.style.display = el.dataset.modeOnly === mode ? '' : 'none';
    });
    document.querySelectorAll('[data-mode-text]').forEach(el => {
        el.style.display = el.dataset.modeText === mode ? '' : 'none';
    });
    const shopSel = document.getElementById('f-shop');
    if (shopSel) shopSel.required = mode === 'tasting';
    applyBeanTypeVisibility(mode);
}

function getBeanType(mode) {
    const row = document.querySelector(`.bean-type-chip-row[data-bean-type-group="${mode}"]`);
    return row?.querySelector('.bean-type-chip.selected')?.dataset.beanType || '';
}

function setBeanType(mode, value) {
    const row = document.querySelector(`.bean-type-chip-row[data-bean-type-group="${mode}"]`);
    if (!row) return;
    row.querySelectorAll('.bean-type-chip').forEach(chip => {
        const selected = chip.dataset.beanType === value;
        chip.classList.toggle('selected', selected);
        chip.setAttribute('aria-pressed', String(selected));
    });
    applyBeanTypeVisibility(mode);
}

function applyBeanTypeVisibility(mode) {
    const beanType = getBeanType(mode);
    document.querySelectorAll('[data-bean-type-only]').forEach(el => {
        const [scope, type] = el.dataset.beanTypeOnly.split(':');
        if (scope !== mode) return; // visibility for the other mode is governed by data-mode-only
        const visible = type === 'any' ? !!beanType : beanType === type;
        el.style.display = visible ? '' : 'none';
    });
    document.querySelectorAll('[data-bean-type-text]').forEach(el => {
        const [scope, type] = el.dataset.beanTypeText.split(':');
        if (scope !== mode) return;
        el.style.display = beanType === type ? '' : 'none';
    });
}

// ─── Suggestion datalists (國家 / 處理法 / 方法 / 豆名 / 品項) ────────────────
// [datalist id, state.suggest key, 內建常見值]
const SUGGEST_DATALISTS = [
    ['origin-options', 'origins', COMMON_COUNTRIES],
    ['process-options', 'processes', COMMON_PROCESSES],
    ['method-options', 'methods', []],
    ['bean-options', 'beans', []],
    ['item-options', 'items', COMMON_ITEMS],
];

async function loadSuggestions() {
    if (state.suggestLoaded) return;
    const gen = state.suggestGen;
    // 去重、去空白、依次數排序都在 Worker 的 SQL 裡做。
    try {
        const res = await apiFetch('/api/suggest');
        // 請求期間有存檔（invalidateSuggestions）的話這份是存檔前的快照：整份丟掉，
        // 免得蓋過較新的請求結果；下次掛載會重抓。
        if (gen !== state.suggestGen) return;
        SUGGEST_DATALISTS.forEach(([, key]) => {
            state.suggest[key] = res?.[key] || [];
        });
        state.suggestLoaded = true;
    } catch (e) {
        console.warn('loadSuggestions failed:', e);
    }
}

// 存檔成功後呼叫：下次掛載表單會重抓 /api/suggest。
function invalidateSuggestions() {
    state.suggestLoaded = false;
    state.suggestGen++;
}

// 歷史值（已依頻率）在前，內建值中歷史沒出現過的接在後面；比對不分大小寫。
function mergeSuggestions(history, builtins) {
    const seen = new Set(history.map(v => v.toLowerCase()));
    return [...history, ...builtins.filter(v => !seen.has(v.toLowerCase()))];
}

function populateSuggestDatalists() {
    SUGGEST_DATALISTS.forEach(([id, key, builtins]) => {
        const dl = document.getElementById(id);
        if (!dl) return;
        dl.innerHTML = '';
        mergeSuggestions(state.suggest[key], builtins).forEach(v => {
            const opt = document.createElement('option');
            opt.value = v;
            dl.appendChild(opt);
        });
    });
}

// ─── Process chip row ────────────────────────────────────────────────────────
function renderProcessChips() {
    const row = document.querySelector('.process-chip-row');
    if (!row) return;
    row.innerHTML = '';
    COMMON_PROCESSES.forEach(p => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'process-chip';
        chip.dataset.process = p;
        chip.setAttribute('aria-pressed', 'false');
        chip.textContent = p;
        chip.addEventListener('click', () => {
            const input = document.getElementById('f-process');
            if (input) input.value = p;
            setProcessChip(p);
        });
        row.appendChild(chip);
    });
}

function setProcessChip(value) {
    document.querySelectorAll('.process-chip').forEach(c => {
        const sel = c.dataset.process === value;
        c.classList.toggle('selected', sel);
        c.setAttribute('aria-pressed', String(sel));
    });
}

// ─── Item picker (品鑑點用品項：分類 → 品項兩層) ──────────────────────────────
function renderItemCats() {
    const row = document.querySelector('.item-cat-row');
    if (!row) return;
    row.innerHTML = '';
    ITEM_GROUPS.forEach(g => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'item-cat-chip';
        chip.dataset.cat = g.key;
        chip.setAttribute('aria-pressed', 'false');
        chip.textContent = g.label;
        chip.addEventListener('click', () => {
            // 只有「切換到不同分類」才清空文字框（落實「切走就清空」，進「其他」也給
            // 乾淨起點）；重複點同一個分類則保留既有選取，避免誤清。
            const switching = !chip.classList.contains('selected');
            activateItemCat(g.key);
            if (switching) {
                const input = document.getElementById('f-item_ordered');
                if (input) input.value = '';
                setItemChip('');
            }
        });
        row.appendChild(chip);
    });
    // 預設隱藏文字框，待點「其他」才顯示。
    const input = document.getElementById('f-item_ordered');
    if (input) input.classList.add('d-none');
}

function activateItemCat(key) {
    document.querySelectorAll('.item-cat-chip').forEach(c => {
        const sel = c.dataset.cat === key;
        c.classList.toggle('selected', sel);
        c.setAttribute('aria-pressed', String(sel));
    });
    renderItemChips(key);
    // 只有「其他」分類顯示自由輸入文字框。
    const input = document.getElementById('f-item_ordered');
    if (input) input.classList.toggle('d-none', key !== 'other');
}

function renderItemChips(catKey) {
    const row = document.querySelector('.item-chip-row');
    if (!row) return;
    row.innerHTML = '';
    const group = ITEM_GROUPS.find(g => g.key === catKey);
    if (!group) return;
    group.items.forEach(p => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'item-chip';
        chip.dataset.item = p;
        chip.setAttribute('aria-pressed', 'false');
        chip.textContent = p;
        chip.addEventListener('click', () => {
            const input = document.getElementById('f-item_ordered');
            if (input) input.value = p;
            setItemChip(p);
        });
        row.appendChild(chip);
    });
    // Re-highlight the current value if it belongs to this category (edit/restore).
    setItemChip(document.getElementById('f-item_ordered')?.value || '');
}

function setItemChip(value) {
    document.querySelectorAll('.item-chip').forEach(c => {
        const sel = c.dataset.item === value;
        c.classList.toggle('selected', sel);
        c.setAttribute('aria-pressed', String(sel));
    });
}

// Activate the category that contains `value` and highlight it (used on edit-load).
function applyItemValue(value) {
    if (!value) { clearItemCats(); return; }   // 空值 → 不選分類、隱藏文字框
    const group = ITEM_GROUPS.find(g => g.items.includes(value));
    if (group) {
        activateItemCat(group.key);
        setItemChip(value);
        return;
    }
    // 自訂值 → 視為「其他」，顯示文字框（value 已由呼叫端 set）。
    activateItemCat('other');
}

// Clear category + item rows and hide the free-text box.
function clearItemCats() {
    document.querySelectorAll('.item-cat-chip').forEach(c => {
        c.classList.remove('selected');
        c.setAttribute('aria-pressed', 'false');
    });
    const row = document.querySelector('.item-chip-row');
    if (row) row.innerHTML = '';
    const input = document.getElementById('f-item_ordered');
    if (input) input.classList.add('d-none');
}

// ─── Import existing bean (per shop) ─────────────────────────────────────────
let importBeanSeq = 0;
async function refreshImportBeanForShop(mode, shopId) {
    const seq = ++importBeanSeq;
    const block = document.querySelector(`[data-import-bean="${mode}"]`);
    const sel = document.getElementById(`f-import-bean-${mode}`);
    if (!block || !sel) return;

    // Reset
    sel.innerHTML = '<option value="">— 不帶入 —</option>';

    if (!shopId) {
        block.hidden = true;
        return;
    }

    // Always pull from cupping_records (richer fields incl. origin/process/roast).
    let beans;
    try {
        beans = await apiFetch(`/api/shops/${enc(shopId)}/beans`);
    } catch (e) {
        console.warn('refreshImportBeanForShop failed:', e);
        if (seq === importBeanSeq) block.hidden = true;
        return;
    }
    if (seq !== importBeanSeq) return; // 途中換了店家：較慢的那份不能混進來

    // Exclude the record being edited first — otherwise it could "claim" its
    // bean's signature in the dedupe pass below, hiding older duplicates and
    // then disappearing itself, leaving the bean unavailable for import.
    const currentId = state.currentForm?.recordId;
    const candidates = currentId ? beans.filter(b => b.id !== currentId) : beans;

    if (!candidates.length) {
        block.hidden = true;
        return;
    }

    // Deduplicate by (bean_name + bean_type + origin/blend_composition) to avoid
    // listing the same bean once per cupping session.
    const seen = new Set();
    candidates.forEach(b => {
        const name = (b.bean_name || '').trim();
        if (!name) return;
        const sig = `${b.bean_type || ''}|${name}|${(b.origin || '').trim()}|${(b.blend_composition || '').trim()}`;
        if (seen.has(sig)) return;
        seen.add(sig);
        const detail = b.bean_type === 'blend'
            ? '配方豆'
            : (b.origin ? b.origin : '單品');
        const opt = document.createElement('option');
        opt.value = b.id;
        opt.textContent = `${name}（${detail}）`;
        sel.appendChild(opt);
    });

    block.hidden = sel.options.length <= 1;
}

async function applyImportedBean(mode, recordId) {
    if (!recordId) return;
    try {
        const r = await api.getRecord('cupping', recordId);
        if (!r) return;
        // Legacy rows may lack bean_type. Only auto-derive 'blend' when there's an
        // unambiguous signal (blend_composition present); otherwise leave the
        // type empty so the user picks consciously — same policy as loadRecordIntoForm.
        const fallbackType = r.blend_composition ? 'blend' : '';
        const beanType = r.bean_type || fallbackType;
        if (mode === 'cupping') {
            setBeanType('cupping', beanType);
            document.getElementById('f-cupping-bean').value = r.bean_name || '';
            document.getElementById('f-origin').value = r.origin || '';
            const processEl = document.getElementById('f-process');
            if (processEl) processEl.value = r.process || '';
            setProcessChip(r.process || '');
            document.getElementById('f-blend_composition').value = r.blend_composition || '';
            if (r.roast) {
                const roastRadio = document.querySelector(`input[name="roast"][value="${CSS.escape(r.roast)}"]`);
                if (roastRadio) roastRadio.checked = true;
            }
            populateSuggestDatalists();
        } else {
            setBeanType('tasting', beanType);
            const beanEl = document.getElementById('f-tasting-bean');
            if (beanEl) beanEl.value = r.bean_name || '';
        }
    } catch (e) {
        console.warn('applyImportedBean failed:', e);
    }
}

// The form's 店家 field is a hidden input (#f-shop) holding the shop id, fronted
// by a trigger button that opens the searchable picker. This keeps every existing
// read/write of #f-shop.value working unchanged; we only refresh the visible label.
function populateShopSelect(sel, required) {
    if (!sel) return;
    const trigger = document.getElementById('f-shop-trigger');
    if (trigger) trigger.dataset.placeholder = required ? '— 請選擇 —' : '— 不指定 —';
    renderShopTriggerLabel();
}

// Render the visible label of a shop-picker trigger from its hidden input's value.
function renderShopPickerLabel(triggerId, hiddenId) {
    const trigger = document.getElementById(triggerId);
    const hidden = document.getElementById(hiddenId);
    if (!trigger || !hidden) return;
    const labelEl = trigger.querySelector('.shop-picker-label');
    if (!labelEl) return;
    const val = hidden.value;
    if (!val) {
        labelEl.textContent = trigger.dataset.placeholder || '';
        labelEl.classList.add('is-placeholder');
        return;
    }
    labelEl.classList.remove('is-placeholder');
    const shop = state.shops.find(s => s.id === val);
    if (shop) {
        const pin = shop.google_place_id ? '<i class="bi bi-geo-alt-fill" aria-hidden="true"></i> ' : '';
        const loc = shop.location ? ` · ${escapeHtml(shop.location)}` : '';
        labelEl.innerHTML = pin + escapeHtml(shop.name) + loc;
    } else {
        // Value set but shop not in cache — deleted, or the cache never loaded.
        labelEl.textContent = state.shopsLoaded ? '(已刪除店家)' : '(店家載入失敗)';
    }
}

function renderShopTriggerLabel() {
    renderShopPickerLabel('f-shop-trigger', 'f-shop');
}

// ─── 附近的店家（#154） ──────────────────────────────────────────────────────
// 只有按了「找附近的店」才要位置。清單在裝置上排；送給 Google 的座標先四捨五入到約 100 公尺。
function distanceMeters(a, b) {
    const rad = d => (d * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
        + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatDistance(m) {
    if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} 公尺`;
    return `${m < 10_000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} 公里`;
}

const hasPosition = p => typeof p?.lat === 'number' && typeof p?.lng === 'number';

// 有座標的依距離由近到遠；沒座標的維持原順序放最後。
function sortByDistance(shops, here) {
    return shops
        .map(shop => ({ shop, meters: hasPosition(shop) ? distanceMeters(here, shop) : null }))
        .sort((a, b) => (a.meters === null) - (b.meters === null) || (a.meters ?? 0) - (b.meters ?? 0));
}

function currentPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(Object.assign(new Error('no geolocation'), { userMessage: '這個瀏覽器不支援定位' }));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
            e => reject(Object.assign(new Error('geolocation failed', { cause: e }), {
                userMessage: e.code === 1 ? '沒有取得定位權限，可以在瀏覽器設定裡開啟' : '抓不到目前位置，請再試一次',
            })),
            { timeout: 10_000, maximumAge: 60_000 },
        );
    });
}

// Searchable shop picker modal. Reuses the custom-modal idiom (see openNewRecordPicker)
// and the same name/location substring filter as the /shops list view.
//
// 兩層查找：先過濾本地 registry（state.shops），本地完全找不到才問 Google Places。
// 店家是共享 registry，身分由 google_place_id 定義，name/location/lat/lng 全是
// Google 的投影 —— 所以這裡（以及整個 app）都沒有任何手動輸入店名/位置的欄位，
// 新增店家的唯一途徑就是從 Google 結果挑一筆。
function openShopPicker({ currentId = '', allowEmpty = true, emptyLabel = '— 不指定 —', onPick } = {}) {
    // Remember the control that opened the dialog so focus can return to it on
    // close — otherwise keyboard users are stranded on the removed search input.
    const opener = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop-custom';
    backdrop.innerHTML = `
        <div class="modal-shell" role="dialog" aria-modal="true" aria-label="選擇或新增店家">
            <header class="modal-header">
                <h3>選擇或新增店家</h3>
                <button type="button" class="modal-close" aria-label="關閉">
                    <i class="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </header>
            <div class="modal-body">
                <input type="search" class="form-control shop-picker-search"
                       placeholder="搜尋店家；找不到會自動查 Google 地圖" autocomplete="off">
                <button type="button" class="btn btn-sm btn-outline-secondary shop-picker-near">
                    <i class="bi bi-geo-alt" aria-hidden="true"></i>找附近的店
                </button>
                <div class="shop-picker-list"></div>
                <div class="shop-picker-google" hidden>
                    <div class="shop-picker-google-title">Google 地圖結果</div>
                    <div class="shop-picker-google-list"></div>
                </div>
            </div>
        </div>`;
    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open-custom');
    const restoreBackground = inertBackground(backdrop);

    const listEl = backdrop.querySelector('.shop-picker-list');
    const searchEl = backdrop.querySelector('.shop-picker-search');
    const googleEl = backdrop.querySelector('.shop-picker-google');
    const googleListEl = backdrop.querySelector('.shop-picker-google-list');
    const googleTitleEl = backdrop.querySelector('.shop-picker-google-title');
    const nearBtn = backdrop.querySelector('.shop-picker-near');

    let googleTimer;
    let googleSeq = 0;          // 只有最新一次查詢的回應可以寫進 DOM
    let lastGoogleQuery = '';   // 同一個關鍵字不重複問 Google
    let googlePlaces = [];      // 目前顯示的候選，索引對應 data-idx
    let creating = false;       // 新增中就擋掉其他列，避免建出兩家店
    let here = null;            // 按了「找附近的店」才有
    let nearbyPlaces = null;    // 附近搜尋的結果；清空搜尋字時回到這份

    const onKey = e => { if (e.key === 'Escape') close(); };
    function close() {
        clearTimeout(googleTimer);
        backdrop.remove();
        document.body.classList.remove('modal-open-custom');
        document.removeEventListener('keydown', onKey);
        restoreBackground();
        if (opener && typeof opener.focus === 'function') opener.focus();
    }
    // 第二個引數只在「這次新建出來的店家」時才帶，呼叫端靠它區分「找到既有店家」
    // 與「剛建立一家店」。既有（含 23505 恢復）一律只傳 id。
    const pick = (id, created = null) => {
        close();
        if (typeof onPick === 'function') onPick(id, created);
    };

    const renderList = q => {
        const query = q.toLowerCase();
        const matches = query
            ? state.shops.filter(s =>
                (s.name || '').toLowerCase().includes(query) ||
                (s.location || '').toLowerCase().includes(query))
            : state.shops;
        // Options are real <button>s so they're focusable and Enter/Space-activatable.
        let html = '';
        if (allowEmpty) {
            const sel = currentId ? '' : ' selected';
            html += `<button type="button" class="shop-picker-list-item${sel}" data-shop-id="">${escapeHtml(emptyLabel)}</button>`;
        }
        if (state.shops.length === 0) {
            html += '<div class="shop-picker-empty">尚無店家，輸入店名即可從 Google 地圖新增。</div>';
        } else if (matches.length === 0) {
            html += '<div class="shop-picker-empty">找不到符合的店家。</div>';
        } else {
            const ordered = here ? sortByDistance(matches, here) : matches.map(shop => ({ shop, meters: null }));
            html += ordered.map(({ shop: s, meters }) => {
                const far = meters === null ? '' : `<span class="shop-picker-distance">${formatDistance(meters)}</span>`;
                const sel = s.id === currentId ? ' selected' : '';
                const pin = s.google_place_id ? '<i class="bi bi-geo-alt-fill" aria-hidden="true"></i> ' : '';
                const loc = s.location ? ` · ${escapeHtml(s.location)}` : '';
                return `<button type="button" class="shop-picker-list-item${sel}" data-shop-id="${escapeHtml(s.id)}">${far}${pin}${escapeHtml(s.name)}${loc}</button>`;
            }).join('');
        }
        listEl.innerHTML = html;
        // 注意傳原始字串而不是 lower-case 過的 query：Places 要收使用者打的原文。
        if (here && !q) { showNearby(); return; }
        scheduleGoogle(q, matches.length);
    };

    function hideGoogle() {
        clearTimeout(googleTimer);
        googleSeq += 1;   // 作廢還在飛的回應，否則它會把區塊重新打開
        googleEl.hidden = true;
        googleListEl.innerHTML = '';
        googlePlaces = [];
        lastGoogleQuery = '';
    }

    function showGoogleNote(html) {
        googleListEl.innerHTML = `<div class="shop-picker-empty shop-picker-google-note">${html}</div>`;
        googleEl.hidden = false;
    }

    // Google 只在本地完全找不到時才問，而且 debounce 得比 app 其他地方久 ——
    // 每個按鍵打一次 Places API 既慢又要錢。
    function scheduleGoogle(query, localCount) {
        clearTimeout(googleTimer);
        if (!query || localCount > 0) { hideGoogle(); return; }
        if (query === lastGoogleQuery) return;   // 結果還在畫面上，別重問
        googleTimer = setTimeout(() => {
            if (!document.body.contains(backdrop)) return;
            runGoogleSearch(query);
        }, 400);
    }

    async function runGoogleSearch(query, nearby = false) {
        googleTitleEl.textContent = nearby ? '附近、還沒在清單裡的店' : 'Google 地圖結果';
        if (!isGoogleMapsReady()) {
            showGoogleNote('需先設定 Google Maps API key 才能從地圖新增店家。');
            return;
        }
        const seq = ++googleSeq;
        lastGoogleQuery = query;
        showGoogleNote('<i class="bi bi-hourglass-split" aria-hidden="true"></i> Google 搜尋中…');
        try {
            // 位置只用在「找附近的店」；自己打字搜尋時不送。
            const places = await placesSearchText(query, nearby ? here : null);
            // 附近的結果先記著：查的時候使用者去打字，清空後還要看得到。
            if (nearby) nearbyPlaces = places || [];
            // 使用者已改字或關掉 modal → 這是過期回應，不能蓋掉現在的畫面。
            if (!document.body.contains(backdrop)) return;
            if (seq !== googleSeq && !(nearby && !searchEl.value.trim())) return;
            if (nearby) {
                showNearby();
                return;
            }
            googlePlaces = places || [];
            renderGoogleResults();
        } catch (err) {
            if (seq !== googleSeq || !document.body.contains(backdrop)) return;
            lastGoogleQuery = '';   // 失敗不算查過，讓使用者能再試一次
            console.error(err);
            showGoogleNote(escapeHtml(failureText('Google 搜尋', err)));
        }
    }

    function renderGoogleResults(nearby = false) {
        if (googlePlaces.length === 0) {
            showGoogleNote(nearby
                ? '附近沒有其他找得到的店。'
                : '<i class="bi bi-inbox" aria-hidden="true"></i> Google 地圖也找不到這家店。');
            return;
        }
        googleListEl.innerHTML = googlePlaces.map((p, i) => {
            const known = p.id ? state.shops.find(s => s.google_place_id === p.id) : null;
            const badge = known ? '<span class="shop-picker-badge">已在清單中</span>' : '';
            return `
                <button type="button" class="bf-option shop-picker-google-item" data-idx="${i}">
                    <div>
                        <div class="bf-option-name">${escapeHtml(p.displayName || '')}${badge}${here && hasPosition(p.location)
                ? `<span class="shop-picker-distance">${formatDistance(distanceMeters(here, p.location))}</span>` : ''}</div>
                        <div class="bf-option-addr">${escapeHtml(p.formattedAddress || '')}</div>
                    </div>
                </button>`;
        }).join('');
        googleEl.hidden = false;
    }

    // 兩層查找的收口：Google 找到的地點可能其實早就在 registry 裡（本地關鍵字搜尋
    // 漏掉了，例如店名拼法不同）。這種情況必須連結既有店家而不是 createShop ——
    // 否則就只是撞上 google_place_id unique 然後報錯，使用者無路可走。
    async function chooseGooglePlace(place, btn) {
        if (creating || !place || !place.id || !place.displayName) return;
        const known = state.shops.find(s => s.google_place_id === place.id);
        if (known) { pick(known.id); return; }

        // location 是 Worker 攤平過的 { lat, lng }。
        const addrEl = btn.querySelector('.bf-option-addr');
        const addrText = addrEl ? addrEl.textContent : '';
        creating = true;
        btn.disabled = true;
        if (addrEl) addrEl.textContent = '新增中…';
        try {
            const saved = await api.createShop({
                name: place.displayName,
                location: place.formattedAddress || null,
                google_place_id: place.id,
                lat: place.location?.lat ?? null,
                lng: place.location?.lng ?? null,
                google_data_fetched_at: new Date().toISOString(),
            });
            await refreshShopsCache();
            // refreshShopsCache 失敗只會 console.warn，快取會停在舊的一份 —— 那會讓
            // 剛建好的店家被 renderShopPickerLabel 標成「已刪除店家」。補進去。
            if (!state.shops.some(s => s.id === saved.id)) state.shops.push(saved);
            showToast('✓ 已新增店家');
            pick(saved.id, saved);
        } catch (err) {
            // 23505 = google_place_id 撞 unique：這家店其實已經存在，只是本地快取
            // 沒有（別人剛建、或連點兩下）。重抓快取後改成連結既有店家。
            if (err.code === '23505') {
                await refreshShopsCache();
                const found = state.shops.find(s => s.google_place_id === place.id);
                if (found) { pick(found.id); return; }
            }
            creating = false;
            btn.disabled = false;
            if (addrEl) addrEl.textContent = addrText;
            showFailureToast('新增店家', err);
        }
    }

    function showNearby() {
        hideGoogle();
        if (!nearbyPlaces) return;
        const known = new Set(state.shops.map(s => s.google_place_id));
        googlePlaces = nearbyPlaces.filter(p => !known.has(p.id));
        googleTitleEl.textContent = '附近、還沒在清單裡的店';
        renderGoogleResults(true);
    }

    async function findNearby() {
        nearBtn.disabled = true;
        clearTimeout(googleTimer);
        try {
            const [found] = await Promise.all([currentPosition(), state.shopsLoaded ? null : refreshShopsCache()]);
            if (!document.body.contains(backdrop)) return;
            here = found;
            nearbyPlaces = null;
            searchEl.value = '';
            renderList('');
            listEl.scrollTop = 0;
            if (isGoogleMapsReady()) await runGoogleSearch('咖啡店', true);
        } catch (e) {
            showFailureToast('定位', e);
        } finally {
            nearBtn.disabled = false;
        }
    }

    renderList('');
    nearBtn.addEventListener('click', findNearby);

    searchEl.addEventListener('input', e => renderList(e.target.value.trim()));
    listEl.addEventListener('click', e => {
        const item = e.target.closest('.shop-picker-list-item');
        if (item) pick(item.dataset.shopId);
    });
    googleListEl.addEventListener('click', e => {
        const btn = e.target.closest('.shop-picker-google-item');
        if (btn) chooseGooglePlace(googlePlaces[Number(btn.dataset.idx)], btn);
    });
    backdrop.querySelector('.modal-close').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    searchEl.focus();
}

// ─── 評分的規則（#189） ──────────────────────────────────────────────────────
// 一份「評分」= 一筆沖煮 / 品鑑或杯測一杯的 8 項，不碰畫面：
//   { mode, legacyCup, items: { [key]: { score, notes, flavors?, …標籤 } } }
// items 的形狀與 key 順序就是存下來的 evaluations。legacyCup：舊杯的原始資料列，其他是 null。
// 舊杯唯讀：items 只是換算後給人看的，存檔時評分欄位照 legacyCup 原樣寫回（#183）。

// 剛在表單新增、還沒存過的杯沒有 schema_version，不算舊杯。
function isLegacyCup(c) {
    return typeof c?.schema_version === 'number' && c.schema_version < ADJUSTMENT_SCHEMA.session_cup;
}

// 每一項展開後的描述標籤：沿用 #169 之前的選項（香氣用 observationOptions），只做記錄、不影響分數。
function adjustChipSpec(key) {
    return key === 'aroma' ? observationOptions.aroma : evaluationOptions[key];
}

// 標籤照選項的順序、只留清單裡有的。容忍舊資料型別不一致（多選存成字串、單選存成陣列）。
function normalizeChipValue({ type, options }, value) {
    if (type !== 'multi') {
        const v = Array.isArray(value) ? value[0] : value;
        return options.includes(v) ? v : '';
    }
    const picked = Array.isArray(value) ? value : [value];
    return options.filter(o => picked.includes(o));
}

// 風味 id 照風味輪畫出來的順序（先全部第一層，再逐類第二、三層），不重複、只留風味輪上有的。
function normalizeFlavorIds(containerId, ids) {
    const slug = s => s.replace(/[/\s]/g, '');
    const l1Id = l1 => `${containerId}__l1-${l1.id}`;
    const l2Id = (l1, l2) => `${l1Id(l1)}__l2-${typeof l2 === 'string' ? slug(l2) : l2.id}`;
    const order = flavors.map(l1Id);
    flavors.forEach(l1 => {
        (l1.sub || []).forEach(l2 => order.push(l2Id(l1, l2)));
        // 字串的第二層沒有第三層（字串自己有 .sub 這個內建方法，不能直接讀）。
        (l1.sub || []).filter(l2 => typeof l2 !== 'string').forEach(l2 => {
            (l2.sub || []).forEach(l3 => order.push(`${l2Id(l1, l2)}__l3-${slug(l3)}`));
        });
    });
    const picked = new Set(ids);
    return order.filter(id => picked.has(id));
}

// 資料列 → 評分。不給 row = 全新的一份（8 項都未判斷）。
function readScoring(mode, row = null) {
    const legacy = !isAdjustmentRecord(mode, row);
    const values = recordAdjustments(mode, row);
    const items = {};
    adjustmentFields.forEach(f => {
        // 舊紀錄的香氣記在 observation。
        const data = (legacy && f.key === 'aroma' ? row?.observation?.aroma : row?.evaluations?.[f.key]) || {};
        const item = { score: values[f.key], notes: String(data.notes || '').replace(/\r\n?/g, '\n') };
        if (f.hasFlavorWheel) {
            item.flavors = normalizeFlavorIds(`${f.key}_flavorList`, Array.isArray(data.flavors) ? data.flavors : []);
        }
        Object.entries(adjustChipSpec(f.key) || {}).forEach(([sub, spec]) => {
            item[sub] = normalizeChipValue(spec, data[sub]);
        });
        items[f.key] = item;
    });
    return { mode, legacyCup: mode === 'session_cup' && isLegacyCup(row) ? row : null, items };
}

// 分數；未評分是 null。舊杯用當時的分數。
function scoringTotal(s) {
    if (s.legacyCup) return s.legacyCup.coe_total ?? null;
    return scoreFromAdjustments(Object.fromEntries(Object.entries(s.items).map(([k, item]) => [k, item.score])));
}

// 還沒判斷的項目（key，照畫面順序）。
function scoringPending(s) {
    return adjustmentFields.map(f => f.key).filter(key => typeof s.items[key].score !== 'number');
}

// 評分 → 要存的欄位。回傳的是複本：之後再改評分，不會動到已經拿去存的那一份。
function writeScoring(s) {
    const old = s.legacyCup;
    if (old) {
        return {
            coe_total: old.coe_total,
            coe_tier_id: old.coe_tier_id ?? null,
            evaluations: old.evaluations ?? {},
            observation: old.observation ?? {},
            schema_version: old.schema_version,
        };
    }
    const score = scoringTotal(s);
    return {
        coe_total: score,
        coe_tier_id: score == null ? null : tierFromScore(score).id,
        evaluations: JSON.parse(JSON.stringify(s.items)),
        observation: {},
        schema_version: ADJUSTMENT_SCHEMA[s.mode],
    };
}

// ─── 調整分元件（#169、#189） ─────────────────────────────────────────
// 沖煮 / 品鑑 / 杯測共用的評分畫面，每次掛載呼叫一次 initAdjustmentWidget(mode)。之後只有
// loadScoring（放入一筆資料）和 currentScoring（取出要存的欄位）。畫面只顯示 adjustState.scoring：
// 操作先改它再畫，存檔不從畫面撈。
const adjustState = { scoring: null };

// 舊杯的提示列：顯示保留的原分數，提供「重新評分」。
function renderAdjustLegacy() {
    const box = document.getElementById('adjustLegacy');
    if (!box) return;
    const legacy = adjustState.scoring.legacyCup;
    box.hidden = !legacy;
    if (legacy) {
        document.getElementById('adjustLegacyText').textContent = typeof legacy.coe_total === 'number'
            ? `舊制評分，保留原分數 ${legacy.coe_total.toFixed(1)}`
            : '舊制的杯，當時沒有評分';
    }
}

// 杯測舊杯的「重新評分」：8 項清成未判斷、筆記與標籤清空，這一杯改用新制。
function resetAdjustments() {
    loadScoring(null);
}

// 放入一筆資料列（null = 全新的一份），每個元件都重設成它的值。
function loadScoring(row) {
    adjustState.scoring = readScoring(adjustState.scoring.mode, row);
    renderScoring();
}

// 取出要存的評分欄位（複本）。
function currentScoring() {
    return writeScoring(adjustState.scoring);
}

// 還沒判斷的項目（key）。
function pendingAdjustments() {
    return scoringPending(adjustState.scoring);
}

function renderScoring() {
    adjustmentFields.forEach(f => {
        const item = adjustState.scoring.items[f.key];
        const notesEl = document.getElementById(`${f.key}_notes`);
        if (notesEl) notesEl.value = item.notes;
        syncNotesSlot(`${f.key}_notes`, item.notes);
        if (f.hasFlavorWheel) applyFlavorSelections(`${f.key}_flavorList`, item.flavors);
        Object.keys(adjustChipSpec(f.key) || {}).forEach(sub => writeChipGroup(`${f.key}_${sub}`, item[sub]));
        renderAdjustRow(f.key);
    });
    renderAdjustLegacy();
    renderScoreBar();
}

function adjustRowHtml(f) {
    const k = f.key;
    const label = escapeHtml(f.label);
    const wheel = f.hasFlavorWheel
        ? `<span class="form-label">風味（點選後展開細項）</span>
           <div id="${k}_flavorList" class="flavor-wheel"></div>`
        : '';
    return `<div class="adjust-item" data-adjust-key="${k}" data-level="none">
        <div class="adjust-row">
            <span class="adjust-dot" aria-hidden="true"></span>
            <span class="adjust-name">
                <span class="adjust-label">${label}</span>
                <span class="adjust-summary" id="${k}_adjSummary"></span>
            </span>
            <span class="adjust-stepper" role="group" aria-label="${label}">
                <button type="button" class="adjust-btn" data-adjust="minus" aria-label="${label} 減分">−</button>
                <button type="button" class="adjust-value" data-adjust="zero">—</button>
                <button type="button" class="adjust-btn" data-adjust="plus" aria-label="${label} 加分">＋</button>
            </span>
            <button type="button" class="adjust-expand" aria-expanded="false"
                    aria-controls="adjust_body_${k}" aria-label="${label} 筆記">
                <i class="bi bi-chevron-down" aria-hidden="true"></i>
            </button>
        </div>
        <div class="adjust-body" id="adjust_body_${k}" hidden>
            ${wheel}
            ${Object.entries(adjustChipSpec(k) || {})
                .map(([sub, o]) => chipGroupHtml(`${k}_${sub}`, o.label, o.type, o.options)).join('')}
            ${notesSlotHtml(`${k}_notes`)}
        </div>
    </div>`;
}

function initAdjustmentWidget(mode) {
    adjustState.scoring = readScoring(mode); // 上一個表單的評分（含舊杯的唯讀）不會留下來
    const list = document.getElementById('adjustList');
    if (!list) return;
    list.innerHTML = adjustmentFields.map(adjustRowHtml).join('');

    adjustmentFields.filter(f => f.hasFlavorWheel).forEach(f => {
        const id = `${f.key}_flavorList`;
        renderFlavorWheel(id, () => {
            adjustState.scoring.items[f.key].flavors = normalizeFlavorIds(id, getSelectedFlavorIds(id));
            updateAdjustSummary(f.key);
        });
    });
    renderScoring();
    document.getElementById('f-adjust-reset')?.addEventListener('click', resetAdjustments);

    list.addEventListener('click', e => {
        const item = e.target.closest('.adjust-item');
        if (!item) return;
        const key = item.dataset.adjustKey;
        const chip = e.target.closest('.chip[data-chip-value]');
        if (chip) {
            const name = chip.closest('.chip-group').dataset.chipName;
            toggleAdjustChip(key, name.slice(key.length + 1), chip.dataset.chipValue);
            return;
        }
        const stepBtn = e.target.closest('[data-adjust]');
        if (stepBtn) {
            setAdjustment(key, stepAdjustment(adjustState.scoring.items[key].score, stepBtn.dataset.adjust));
            return;
        }
        const expand = e.target.closest('.adjust-expand');
        if (expand) {
            const open = expand.getAttribute('aria-expanded') !== 'true';
            expand.setAttribute('aria-expanded', String(open));
            item.classList.toggle('is-open', open);
            document.getElementById(`adjust_body_${key}`).hidden = !open;
        }
    });
    list.addEventListener('input', e => {
        const key = e.target.closest('.adjust-item')?.dataset.adjustKey;
        if (!key || e.target.id !== `${key}_notes`) return;
        adjustState.scoring.items[key].notes = e.target.value;
        updateAdjustSummary(key);
    });
}

function setAdjustment(key, value) {
    adjustState.scoring.items[key].score = value;
    renderAdjustRow(key);
    renderScoreBar();
}

function toggleAdjustChip(key, sub, value) {
    const spec = adjustChipSpec(key)[sub];
    const item = adjustState.scoring.items[key];
    if (spec.type === 'multi') {
        const picked = item[sub].includes(value) ? item[sub].filter(v => v !== value) : [...item[sub], value];
        item[sub] = normalizeChipValue(spec, picked);
    } else {
        item[sub] = value;
    }
    writeChipGroup(`${key}_${sub}`, item[sub]);
}

function renderAdjustRow(key) {
    const item = document.querySelector(`.adjust-item[data-adjust-key="${key}"]`);
    if (!item) return;
    const value = adjustState.scoring.items[key].score;
    const label = adjustmentFields.find(f => f.key === key).label;
    // 顏色用等級（adjustmentTier）；未判斷沒有等級 class，圓點空心。
    const tier = adjustmentTier(value);
    item.classList.remove(...totalScoreTiers.map(t => t.cssClass));
    if (tier) item.classList.add(tier.cssClass);
    item.dataset.level = tier ? 'set' : 'none';
    const valueBtn = item.querySelector('.adjust-value');
    valueBtn.textContent = formatAdjustment(value);
    valueBtn.setAttribute('aria-label',
        `${label}：${value == null ? '未判斷' : formatAdjustment(value)}，點一下設為普通 0`);
    // 舊杯的評分唯讀：按鍵停用、展開區收起（筆記與標籤要按「重新評分」後才能改）。
    const legacy = !!adjustState.scoring.legacyCup;
    item.querySelectorAll('[data-adjust]').forEach(b => {
        b.disabled = legacy || (b.dataset.adjust === 'minus' && value === -1);
    });
    const expand = item.querySelector('.adjust-expand');
    expand.hidden = legacy;
    if (legacy && expand.getAttribute('aria-expanded') === 'true') expand.click();
    updateAdjustSummary(key);
}

// 折疊時和名稱同一行的摘要：選了的風味用該類別顏色的小點，有筆記就一個筆記圖示。
function updateAdjustSummary(key) {
    const el = document.getElementById(`${key}_adjSummary`);
    if (!el) return;
    const item = adjustState.scoring.items[key];
    const ids = item.flavors || [];
    const leaves = ids.filter(id => !ids.some(o => o !== id && o.startsWith(id + '__')));
    const dots = leaves.map(decodeFlavorMeta).filter(Boolean).slice(0, 6)
        .map(m => `<span class="adjust-flavor-dot" style="--ft-color:${m.color}" title="${escapeHtml(m.name)}"></span>`)
        .join('');
    const hasNotes = !!item.notes.trim();
    el.innerHTML = dots + (hasNotes ? '<i role="img" class="bi bi-journal-text adjust-note-icon" aria-label="有筆記"></i>' : '');
}

function renderScoreBar() {
    const bar = document.getElementById('scoreBar');
    if (!bar) return;
    const total = adjustmentFields.length;
    const score = scoringTotal(adjustState.scoring);
    const judged = total - pendingAdjustments().length;
    const done = adjustState.scoring.legacyCup && score != null ? total : judged;
    if (score == null) {
        bar.className = 'score-bar is-unscored';
        bar.style.setProperty('--ring', String(done / total));
        bar.innerHTML = `
            <span class="score-ring"><span class="score-ring-text">${done}</span></span>
            <span class="score-bar-value">未評分 · ${done}/${total}</span>`;
        return;
    }
    const { tier, next, fraction, toNext } = tierProgress(score);
    bar.className = `score-bar is-scored ${tier.cssClass}`;
    bar.style.setProperty('--ring', String(fraction));
    bar.innerHTML = `
        <span class="score-ring"><span class="score-ring-text">${escapeHtml(tier.medal)}</span></span>
        <span class="score-bar-value">${score.toFixed(1)}</span>
        <span class="score-bar-desc">${escapeHtml(tier.badgeName)} · ${escapeHtml(tier.description)}</span>
        ${next ? `<span class="score-bar-next">距${escapeHtml(next.badgeName)}還差 ${toNext.toFixed(1)}</span>` : ''}`;
}

// ─── Chip groups and notes slots ─────────────────────────────────────────────
// 共用：渲染 button-style chip 群組（single / multi）
// 兩種型別都用 role="group"：children 是 toggle button（aria-pressed），
// 不符合 radiogroup 的 ARIA 規範（後者期望 role="radio" + aria-checked + 鍵盤導覽）。
function chipGroupHtml(name, label, type, options) {
    return `
        <span class="chip-group-label" id="${escapeHtml(name)}_label">${escapeHtml(label)}</span>
        <div class="chip-group" role="group" aria-labelledby="${escapeHtml(name)}_label"
             data-chip-name="${escapeHtml(name)}" data-chip-type="${type}">
            ${options.map(opt => `
                <button type="button" class="chip"
                        data-chip-value="${escapeHtml(opt)}"
                        aria-pressed="false">${escapeHtml(opt)}</button>
            `).join('')}
        </div>`;
}

// 從 DOM 讀取 chip group 已選值：single → 字串、multi → 字串陣列
function readChipGroup(name) {
    const group = document.querySelector(`.chip-group[data-chip-name="${CSS.escape(name)}"]`);
    if (!group) return null;
    const isMulti = group.dataset.chipType === 'multi';
    const pressed = group.querySelectorAll('button[aria-pressed="true"]');
    if (!isMulti) return pressed[0]?.dataset.chipValue || '';
    return Array.from(pressed).map(b => b.dataset.chipValue);
}

// 把資料寫入 chip group（用於載入既有記錄）。
// 容忍舊資料型別不一致：multi 期望陣列但拿到字串會自動包成陣列。
function writeChipGroup(name, value) {
    const group = document.querySelector(`.chip-group[data-chip-name="${CSS.escape(name)}"]`);
    if (!group) return;
    const isMulti = group.dataset.chipType === 'multi';
    let values;
    if (isMulti) {
        values = Array.isArray(value) ? value : (value ? [value] : []);
    } else {
        values = [Array.isArray(value) ? value[0] : value].filter(Boolean);
    }
    const selected = new Set(values);
    group.querySelectorAll('button[data-chip-value]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(selected.has(btn.dataset.chipValue)));
    });
}

function notesSlotHtml(textareaId, { rows = 2 } = {}) {
    const bodyId = `${textareaId}_body`;
    return `<div class="notes-slot" data-notes-slot="${textareaId}">
        <button type="button" class="notes-toggle" data-notes-target="${textareaId}"
                aria-controls="${bodyId}" aria-expanded="false">
            <i class="bi bi-plus-circle" aria-hidden="true"></i> 加上備註
        </button>
        <div id="${bodyId}" class="notes-body" hidden>
            <label class="form-label" for="${textareaId}">備註:</label>
            <textarea id="${textareaId}" class="form-control" rows="${rows}"></textarea>
        </div>
    </div>`;
}

function expandNotesSlot(textareaId, { focus = true } = {}) {
    const slot = document.querySelector(`[data-notes-slot="${textareaId}"]`);
    if (!slot || slot.classList.contains('is-open')) return;
    slot.classList.add('is-open');
    slot.querySelector('.notes-toggle')?.setAttribute('aria-expanded', 'true');
    const body = slot.querySelector('.notes-body');
    if (body) body.hidden = false;
    if (focus) slot.querySelector('textarea')?.focus();
}

// 杯測場次一組備註欄要輪流裝不同的杯：沒有筆記的杯必須把展開過的欄位收回去，
// 否則空的備註框會看起來像上一杯還有內容。
function collapseNotesSlot(textareaId) {
    const slot = document.querySelector(`[data-notes-slot="${textareaId}"]`);
    if (!slot || !slot.classList.contains('is-open')) return;
    slot.classList.remove('is-open');
    slot.querySelector('.notes-toggle')?.setAttribute('aria-expanded', 'false');
    const body = slot.querySelector('.notes-body');
    if (body) body.hidden = true;
}

// 依內容決定展開或收合（載入既有資料用，不搶焦點）。
function syncNotesSlot(textareaId, value) {
    if (value) expandNotesSlot(textareaId, { focus: false });
    else collapseNotesSlot(textareaId);
}

// 只剩杯測在用（word = 「瑕疵」）；沖煮 / 品鑑已不記負面風味。
function defectsBodyHtml(word) {
    return `
        ${chipGroupHtml('defects_tags', `常見${word}`, 'multi', defectsOptions)}
        <label for="f-defects" class="form-label mt-2">補充說明</label>
        <textarea id="f-defects" class="form-control mb-2" rows="2"
                  placeholder="其他${word}描述（選填）..."></textarea>
        <div class="notes-slot" data-notes-slot="f-notes">
            <button type="button" class="notes-toggle" data-notes-target="f-notes"
                    aria-controls="f-notes-body" aria-expanded="false">
                <i class="bi bi-plus-circle" aria-hidden="true"></i> 加上最終備註
            </button>
            <div id="f-notes-body" class="notes-body" hidden>
                <label for="f-notes" class="form-label">最終備註</label>
                <textarea id="f-notes" class="form-control" rows="3"
                          placeholder="請輸入額外的備註..."></textarea>
            </div>
        </div>`;
}

function getSelectedFlavorIds(containerId) {
    return Array.from(document.querySelectorAll(`#${containerId} .flavor-tag.selected`))
        .map(t => t.dataset.flavorId);
}

// ─── Flavor wheel ───────────────────────────────────────────────────────────
function renderFlavorWheel(containerId, onChange) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (!wheelState.has(containerId)) {
        wheelState.set(containerId, {
            selected: new Set(),
            expandedL1: new Set(),
            expandedL2: new Set(),
            callback: onChange,
        });
    } else {
        wheelState.get(containerId).callback = onChange;
    }
    drawFlavorWheel(containerId);
}

function drawFlavorWheel(containerId) {
    const container = document.getElementById(containerId);
    const ws = wheelState.get(containerId);
    if (!container || !ws) return;
    container.innerHTML = '';

    const l1Row = document.createElement('div');
    l1Row.className = 'flavor-row flavor-row-l1';
    flavors.forEach(l1 => {
        const l1Id = `${containerId}__l1-${l1.id}`;
        const tag = makeTag({
            text: l1.name, id: l1Id, color: l1.color,
            selected: ws.selected.has(l1Id),
            onClick: () => toggleFlavor(containerId, { level: 1, l1: l1.id, color: l1.color }),
        });
        tag.dataset.flavorName = l1.name;
        l1Row.appendChild(tag);
    });
    container.appendChild(l1Row);

    flavors.forEach(l1 => {
        const l1Id = `${containerId}__l1-${l1.id}`;
        const isL1Active = ws.expandedL1.has(l1.id) || hasSelectedDescendant(containerId, l1);
        if (!isL1Active || !l1.sub || l1.sub.length === 0) return;

        const l2Row = document.createElement('div');
        l2Row.className = 'flavor-row flavor-row-l2';

        l1.sub.forEach(l2 => {
            if (typeof l2 === 'string') {
                const l2Id = `${l1Id}__l2-${l2.replace(/[/\s]/g, '')}`;
                const tag = makeTag({
                    text: l2, id: l2Id, color: l1.color,
                    selected: ws.selected.has(l2Id),
                    onClick: () => toggleFlavor(containerId,
                        { level: 2, l1: l1.id, l2: l2, color: l1.color, leaf: true, id: l2Id }),
                });
                tag.dataset.flavorName = l2;
                l2Row.appendChild(tag);
            } else {
                const l2Id = `${l1Id}__l2-${l2.id}`;
                const l2Color = l2.color || l1.color;
                const tag = makeTag({
                    text: l2.name, id: l2Id, color: l2Color,
                    selected: ws.selected.has(l2Id),
                    onClick: () => toggleFlavor(containerId,
                        { level: 2, l1: l1.id, l2: l2.id, color: l2Color }),
                });
                tag.dataset.flavorName = l2.name;
                l2Row.appendChild(tag);
            }
        });
        container.appendChild(l2Row);

        l1.sub.forEach(l2 => {
            if (typeof l2 === 'string' || !l2.sub) return;
            const l2KeyForExpand = `${l1.id}::${l2.id}`;
            const isL2Active = ws.expandedL2.has(l2KeyForExpand) || hasSelectedDescendantL2(containerId, l1, l2);
            if (!isL2Active) return;

            const l2Id = `${l1Id}__l2-${l2.id}`;
            const l3Row = document.createElement('div');
            l3Row.className = 'flavor-row flavor-row-l3';

            l2.sub.forEach(l3 => {
                const l3Id = `${l2Id}__l3-${l3.replace(/[/\s]/g, '')}`;
                const tag = makeTag({
                    text: l3, id: l3Id, color: l2.color || l1.color,
                    selected: ws.selected.has(l3Id),
                    onClick: () => toggleFlavor(containerId,
                        { level: 3, l1: l1.id, l2: l2.id, l3: l3, color: l2.color || l1.color, id: l3Id }),
                });
                tag.dataset.flavorName = l3;
                l3Row.appendChild(tag);
            });
            container.appendChild(l3Row);
        });
    });
}

function makeTag({ text, id, color, selected, onClick }) {
    const tag = document.createElement('button');
    tag.type = 'button';
    tag.className = 'flavor-tag' + (selected ? ' selected' : '');
    tag.dataset.flavorId = id;
    tag.style.setProperty('--ft-color', color);
    tag.style.setProperty('--ft-fg', flavorTextColor(color));
    tag.setAttribute('aria-pressed', selected ? 'true' : 'false');
    tag.innerText = text;
    tag.addEventListener('click', onClick);
    return tag;
}

function toggleFlavor(containerId, ev) {
    const ws = wheelState.get(containerId);
    if (!ws) return;

    if (ev.level === 1) {
        const l1Id = `${containerId}__l1-${ev.l1}`;
        if (ws.selected.has(l1Id)) {
            ws.selected.delete(l1Id);
            ws.expandedL1.delete(ev.l1);
            removeDescendantSelections(ws, containerId, ev.l1);
        } else {
            ws.selected.add(l1Id);
            ws.expandedL1.add(ev.l1);
        }
    } else if (ev.level === 2) {
        const l2Id = ev.id || `${containerId}__l1-${ev.l1}__l2-${ev.l2}`;
        if (ws.selected.has(l2Id)) {
            ws.selected.delete(l2Id);
            if (!ev.leaf) {
                ws.expandedL2.delete(`${ev.l1}::${ev.l2}`);
                removeDescendantSelectionsL2(ws, containerId, ev.l1, ev.l2);
            }
        } else {
            ws.selected.add(l2Id);
            if (!ev.leaf) ws.expandedL2.add(`${ev.l1}::${ev.l2}`);
            ws.selected.add(`${containerId}__l1-${ev.l1}`);
            ws.expandedL1.add(ev.l1);
        }
    } else if (ev.level === 3) {
        const l3Id = ev.id;
        if (ws.selected.has(l3Id)) {
            ws.selected.delete(l3Id);
        } else {
            ws.selected.add(l3Id);
            const l2Id = `${containerId}__l1-${ev.l1}__l2-${ev.l2}`;
            const l1Id = `${containerId}__l1-${ev.l1}`;
            ws.selected.add(l2Id);
            ws.selected.add(l1Id);
            ws.expandedL1.add(ev.l1);
            ws.expandedL2.add(`${ev.l1}::${ev.l2}`);
        }
    }

    drawFlavorWheel(containerId);
    if (ws.callback) ws.callback();
}

function hasSelectedDescendant(containerId, l1) {
    const ws = wheelState.get(containerId);
    if (!ws) return false;
    const prefix = `${containerId}__l1-${l1.id}__`;
    for (const id of ws.selected) if (id.startsWith(prefix)) return true;
    return false;
}

function hasSelectedDescendantL2(containerId, l1, l2) {
    const ws = wheelState.get(containerId);
    if (!ws) return false;
    const prefix = `${containerId}__l1-${l1.id}__l2-${l2.id}__`;
    for (const id of ws.selected) if (id.startsWith(prefix)) return true;
    return false;
}

function removeDescendantSelections(ws, containerId, l1Slug) {
    const prefix = `${containerId}__l1-${l1Slug}__`;
    for (const id of [...ws.selected]) if (id.startsWith(prefix)) ws.selected.delete(id);
    for (const k of [...ws.expandedL2]) if (k.startsWith(`${l1Slug}::`)) ws.expandedL2.delete(k);
}

function removeDescendantSelectionsL2(ws, containerId, l1Slug, l2Slug) {
    const prefix = `${containerId}__l1-${l1Slug}__l2-${l2Slug}__`;
    for (const id of [...ws.selected]) if (id.startsWith(prefix)) ws.selected.delete(id);
}

function applyFlavorSelections(containerId, ids) {
    const ws = wheelState.get(containerId);
    if (!ws) return;
    ws.selected = new Set(ids || []);
    ws.expandedL1 = new Set();
    ws.expandedL2 = new Set();
    for (const id of ws.selected) {
        const rest = id.slice(containerId.length);
        const l1Start = rest.indexOf('__l1-');
        if (l1Start < 0) continue;
        const afterL1 = rest.slice(l1Start + '__l1-'.length);
        const l2Start = afterL1.indexOf('__l2-');
        const l1Slug = l2Start < 0 ? afterL1 : afterL1.slice(0, l2Start);
        ws.expandedL1.add(l1Slug);
        if (l2Start >= 0) {
            const afterL2 = afterL1.slice(l2Start + '__l2-'.length);
            const l3Start = afterL2.indexOf('__l3-');
            const l2Slug = l3Start < 0 ? afterL2 : afterL2.slice(0, l3Start);
            ws.expandedL2.add(`${l1Slug}::${l2Slug}`);
        }
    }
    drawFlavorWheel(containerId);
}

// ─── 探訪心得 widgets (氣氛量表 / 設施 / 風格 / 材質 / 服務) ─────────────────
// Toggle .selected + keep aria-pressed in sync (chips/segs are toggle controls).
function setSelected(el, on) {
    el.classList.toggle('selected', on);
    el.setAttribute('aria-pressed', String(on));
}

function scaleRowHtml(axis) {
    const labels = [axis.left, '適中', axis.right];
    const segs = [1, 2, 3].map((n, i) =>
        `<button type="button" class="scale-seg" data-scale-val="${n}" aria-pressed="false">${escapeHtml(labels[i])}</button>`).join('');
    return `<div class="scale-row" data-scale="${axis.key}">
        ${axis.label ? `<span class="scale-label">${escapeHtml(axis.label)}</span>` : ''}
        <div class="scale-segs">${segs}</div>
    </div>`;
}

function chipRowHtml(key, options, mode, withCustom = false) {
    return `<div class="tag-chip-row" data-tag-chips="${key}" data-tag-mode="${mode}">
        ${options.map(opt =>
            `<button type="button" class="tag-chip" data-value="${escapeHtml(opt)}" aria-pressed="false">${escapeHtml(opt)}<i class="bi bi-check-circle-fill tag-chip-check" aria-hidden="true"></i></button>`).join('')}
        ${withCustom ? `<button type="button" class="tag-chip tag-chip-add" data-tag-add="${key}"><i class="bi bi-plus" aria-hidden="true"></i>自訂</button>` : ''}
    </div>`;
}

function sectionTitle(icon, label, multi = false) {
    return `<div class="tag-section-title">
        <i class="bi ${icon}" aria-hidden="true"></i><span>${escapeHtml(label)}</span>
        ${multi ? '<span class="tag-multi-hint">可複選</span>' : ''}
    </div>`;
}

// 店家體驗編輯器：屬於「我對這家店」，不屬於某一次品鑑。店家頁和品鑑表單都會掛載。
function initTagSections(root) {
    if (!root) return;
    root.innerHTML = `
        <div class="tag-section">
            ${sectionTitle('bi-music-note-beamed', '環境感受')}
            ${ambienceAxes.map(scaleRowHtml).join('')}
            <div class="mt-2">${notesSlotHtml('sn-ambience-notes')}</div>
        </div>
        <div class="tag-section">
            ${sectionTitle('bi-shop', '設施', true)}
            ${chipRowHtml('facilities', facilityOptions, 'multi')}
        </div>
        <div class="tag-section">
            ${sectionTitle('bi-easel', '空間風格')}
            ${chipRowHtml('style', styleOptions, 'single', true)}
            <div class="mt-2">${notesSlotHtml('sn-style-notes')}</div>
        </div>
        <div class="tag-section">
            ${sectionTitle('bi-bricks', '材質', true)}
            ${chipRowHtml('materials', materialOptions, 'multi')}
        </div>
        <div class="tag-section">
            ${sectionTitle('bi-person-check', '服務')}
            ${serviceAxes.map(scaleRowHtml).join('')}
            <div class="mt-2">${notesSlotHtml('sn-service-notes')}</div>
        </div>
        <div class="tag-section">
            ${sectionTitle('bi-egg-fried', '餐點', true)}
            ${chipRowHtml('food', foodOptions, 'multi', true)}
        </div>
        <div class="tag-section">
            ${sectionTitle('bi-cup-straw', '飲料類型', true)}
            ${chipRowHtml('drinks', drinkOptions, 'multi', true)}
        </div>`;

    setChipValues('drinks', drinkDefaults); // 新筆記預設；載入既有筆記時會被覆蓋

    root.addEventListener('click', e => {
        // 這裡自帶備註展開的委派：店家頁沒有 .record-form 可以掛。
        const toggle = e.target.closest('.notes-toggle');
        if (toggle) { expandNotesSlot(toggle.dataset.notesTarget); return; }
        const seg = e.target.closest('.scale-seg');
        if (seg) {
            const sel = seg.classList.contains('selected');
            seg.closest('.scale-row').querySelectorAll('.scale-seg')
                .forEach(s => setSelected(s, false));
            if (!sel) setSelected(seg, true); // 再點一次取消 = 未評
            return;
        }
        const add = e.target.closest('[data-tag-add]');
        if (add) { addCustomChip(add.dataset.tagAdd); return; }
        const chip = e.target.closest('.tag-chip');
        if (!chip || chip.classList.contains('tag-chip-add')) return;
        const rowEl = chip.closest('.tag-chip-row');
        if (rowEl?.dataset.tagMode === 'single') {
            const wasSel = chip.classList.contains('selected');
            rowEl.querySelectorAll('.tag-chip').forEach(c => setSelected(c, false));
            if (!wasSel) setSelected(chip, true);
        } else {
            setSelected(chip, !chip.classList.contains('selected'));
        }
    });
}

function makeChipEl(value, selected) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tag-chip' + (selected ? ' selected' : '');
    chip.dataset.value = value;
    chip.setAttribute('aria-pressed', String(!!selected));
    chip.textContent = value;
    const check = document.createElement('i');
    check.className = 'bi bi-check-circle-fill tag-chip-check';
    chip.appendChild(check);
    return chip;
}

function addCustomChip(key) {
    const val = (window.prompt('輸入自訂項目') || '').trim();
    if (!val) return;
    const row = document.querySelector(`[data-tag-chips="${key}"]`);
    if (!row) return;
    if (row.dataset.tagMode === 'single') row.querySelectorAll('.tag-chip').forEach(c => setSelected(c, false));
    let chip = row.querySelector(`.tag-chip[data-value="${CSS.escape(val)}"]`);
    if (!chip) {
        chip = makeChipEl(val, false);
        row.insertBefore(chip, row.querySelector('[data-tag-add]'));
    }
    setSelected(chip, true);
}

function getChipValues(key) {
    return Array.from(document.querySelectorAll(`[data-tag-chips="${key}"] .tag-chip.selected`))
        .map(c => c.dataset.value);
}

function setChipValues(key, values) {
    const row = document.querySelector(`[data-tag-chips="${key}"]`);
    if (!row) return;
    const set = new Set(values || []);
    row.querySelectorAll('.tag-chip').forEach(c => {
        if (c.classList.contains('tag-chip-add')) return;
        setSelected(c, set.has(c.dataset.value));
    });
    // 自訂值 (不在 preset 清單) — 補上 chip
    const addBtn = row.querySelector('[data-tag-add]');
    (values || []).forEach(v => {
        if (row.querySelector(`.tag-chip[data-value="${CSS.escape(v)}"]`)) return;
        const chip = makeChipEl(v, true);
        if (addBtn) row.insertBefore(chip, addBtn); else row.appendChild(chip);
    });
}

function getScaleValue(key) {
    const sel = document.querySelector(`[data-scale="${key}"] .scale-seg.selected`);
    return sel ? Number(sel.dataset.scaleVal) : null;
}

function setScaleValue(key, val) {
    const row = document.querySelector(`[data-scale="${key}"]`);
    if (!row) return;
    const n = val == null ? null : Number(val); // tolerate string values from JSON
    row.querySelectorAll('.scale-seg').forEach(d => {
        setSelected(d, Number(d.dataset.scaleVal) === n);
    });
}

// ─── 品鑑表單裡的店家筆記 ───────────────────────────────────────────────────
// 品鑑一定綁店家，店家體驗存在 shop_notes。在表單就地掛一份編輯器：沒填過就展開，填過就收合。
// 存記錄時有改才寫回，沒動過就不留一筆空筆記。
const formShopNote = { shopId: null, baseline: null };

// 初始收合狀態靠 class 設定（.collapse.show + 按鈕的 collapsed / aria）；
// 之後使用者自己點開點關由 onCollapseToggleClick 接手。
function setFormShopNoteExpanded(expanded) {
    setCardExpanded(document.getElementById('form-shop-note-toggle'), expanded);
}

// note 為 null = 這家店還沒填過筆記。
function mountFormShopNote(note) {
    const host = document.getElementById('form-shop-note-sections');
    if (!host) return;
    // initTagSections 每次都會在 host 上再掛一層 click 委派，而表單的 host 節點
    // 是固定的（店家頁則是每次重建）。換店家重掛前先換成乾淨節點，否則第二次起
    // 每個 chip 會被處理兩次而互相抵銷，整個編輯器等於點不動。
    const freshHost = host.cloneNode(false);
    host.replaceWith(freshHost);
    // 換店家時 applyShopNoteToEditor(null) 會直接 return，intro 得自己清。
    const introEl = document.getElementById('sn-intro');
    if (introEl) introEl.value = '';
    initTagSections(freshHost);
    applyShopNoteToEditor(note);
    formShopNote.baseline = JSON.stringify(buildShopNotePayload());

    const status = document.getElementById('form-shop-note-status');
    if (status) {
        const when = note ? fmtDate(note.updated_at || note.created_at) : '';
        status.textContent = note ? (when ? `已填寫 · ${when}` : '已填寫') : '還沒填過';
        status.classList.toggle('is-empty', !note);
    }
    setFormShopNoteExpanded(!note);
}

// 依目前選到的店家載入筆記。沒選店家、或讀取失敗就整張卡收起來 —— 空白編輯器
// 加上存檔會把讀不到的既有筆記蓋掉。
async function refreshFormShopNote(shopId) {
    const card = document.getElementById('form-shop-note-card');
    if (!card) return;
    formShopNote.shopId = shopId || null;
    formShopNote.baseline = null;
    if (!shopId) {
        card.hidden = true;
        return;
    }
    let note = null;
    try {
        note = await api.getShopNote(shopId, { fresh: true });
    } catch (e) {
        console.warn('getShopNote failed:', e);
        card.hidden = true;
        return;
    }
    if (formShopNote.shopId !== shopId) return; // 途中換了店家 → 丟掉這次結果
    card.hidden = false;
    mountFormShopNote(note);
}

function formShopNoteIsDirty() {
    if (formShopNote.baseline === null) return false;
    return JSON.stringify(buildShopNotePayload()) !== formShopNote.baseline;
}

// 記錄與筆記分屬兩張表：記錄存完才寫筆記。筆記要在送出記錄「之前」先快照：記錄
// 回來時使用者可能已離開表單，那時的 DOM 已不是這張表單。沒有要存的筆記 → null。
function snapshotFormShopNote() {
    if (!formShopNote.shopId || !formShopNoteIsDirty()) return null;
    return { shopId: formShopNote.shopId, payload: buildShopNotePayload() };
}

// 筆記失敗不該讓已存檔的記錄看起來失敗，但也不能無聲無息 —— toast 只有一個節點，
// 這裡自己跳提示會馬上被 submitForm 的成功訊息蓋掉，所以只回傳成敗，由 submitForm
// 決定最後顯示哪一句。updateBaseline：表單還在時才重拍 baseline（離開後 formShopNote
// 可能已屬於別張表單）。
async function saveShopNoteSnapshot(snapshot, { updateBaseline }) {
    if (!snapshot) return true;
    try {
        await api.upsertShopNote(snapshot.shopId, snapshot.payload);
        if (updateBaseline) formShopNote.baseline = JSON.stringify(snapshot.payload);
        return true;
    } catch (e) {
        console.error(e);
        return false;
    }
}

// 卡片標題的收合：按鈕上的 data-collapse-toggle 是內容區塊的 id。
function setCardExpanded(toggle, expanded) {
    const body = toggle && document.getElementById(toggle.dataset.collapseToggle);
    if (!body) return;
    body.classList.toggle('show', expanded);
    toggle.classList.toggle('collapsed', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
}

function onCollapseToggleClick(e) {
    const toggle = e.target.closest?.('[data-collapse-toggle]');
    if (toggle) setCardExpanded(toggle, toggle.getAttribute('aria-expanded') !== 'true');
}

// ─── Form event wiring + data flow ──────────────────────────────────────────
// 杯測場次表單共用這套綁定（店家選擇、豆子類型、處理法、瑕疵筆記⋯），只換掉送出 / 刪除。
function bindFormHandlers({ onSubmit = submitForm, onDelete = deleteCurrentRecord } = {}) {
    const form = document.querySelector('.record-form');

    document.querySelectorAll('.bean-type-chip-row').forEach(row => {
        const groupMode = row.dataset.beanTypeGroup;
        row.querySelectorAll('.bean-type-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                setBeanType(groupMode, chip.dataset.beanType);
            });
        });
    });

    document.querySelectorAll('.brewing-method-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const methodEl = document.getElementById('f-method');
            methodEl.value = chip.dataset.method;
            setBrewingMethodChip(chip.dataset.method);
        });
    });
    const methodEl = document.getElementById('f-method');
    if (methodEl) {
        methodEl.addEventListener('input', e => setBrewingMethodChip(e.target.value));
    }
    document.getElementById('f-brew-plan-open')?.addEventListener('click', openBrewPlanPicker);

    // Process method: chip row + free-text input two-way binding
    const processEl = document.getElementById('f-process');
    if (processEl) {
        processEl.addEventListener('input', e => setProcessChip(e.target.value));
    }

    // Item ordered (品鑑): chip row + free-text input two-way binding.
    // `input` highlights live within the active category; `change` (commit/blur,
    // incl. datalist pick) reconciles the category — a custom value clears the
    // category selection, an exact match re-activates the owning category.
    const itemEl = document.getElementById('f-item_ordered');
    if (itemEl) {
        itemEl.addEventListener('input', e => setItemChip(e.target.value));
        itemEl.addEventListener('change', e => applyItemValue(e.target.value));
    }

    // Import existing bean — one selector per mode
    ['cupping', 'tasting'].forEach(m => {
        const importSel = document.getElementById(`f-import-bean-${m}`);
        if (!importSel) return;
        importSel.addEventListener('change', async () => {
            const id = importSel.value;
            if (!id) return;
            // Keep the selected bean visible in the dropdown — resetting it back
            // to "— 不帶入 —" here made it look like nothing was imported.
            // Disable while importing so a rapid re-select can't start a second,
            // overlapping fetch that resolves out of order and leaves the form
            // showing a different bean than the dropdown.
            importSel.disabled = true;
            try {
                await applyImportedBean(m, id);
            } finally {
                importSel.disabled = false;
            }
        });
    });

    // Shop change → refresh import-bean selector for the current mode
    const shopSel = document.getElementById('f-shop');
    if (shopSel) {
        shopSel.addEventListener('change', () => {
            const mode = state.currentForm?.mode;
            if (mode) refreshImportBeanForShop(mode, shopSel.value);
            if (mode === 'tasting') refreshFormShopNote(shopSel.value);
        });
    }

    // Scope notes-toggle delegation to the form so the listener is GC'd
    // when the form is replaced on navigation.
    form.addEventListener('click', e => {
        const toggle = e.target.closest('.notes-toggle');
        if (toggle) expandNotesSlot(toggle.dataset.notesTarget);
    });

    document.getElementById('f-shop-trigger').addEventListener('click', () => {
        const hidden = document.getElementById('f-shop');
        openShopPicker({
            currentId: hidden.value,
            allowEmpty: state.currentForm?.mode !== 'tasting',
            emptyLabel: '— 不指定 —',
            onPick: id => {
                hidden.value = id || '';
                renderShopTriggerLabel();
                hidden.dispatchEvent(new Event('change', { bubbles: true }));
            },
        });
    });

    form.addEventListener('submit', e => {
        e.preventDefault();
        onSubmit();
    });

    document.getElementById('f-delete').addEventListener('click', () => onDelete());
}

function setBrewingMethodChip(value) {
    document.querySelectorAll('.brewing-method-chip').forEach(c => {
        const sel = c.dataset.method === value;
        c.classList.toggle('selected', sel);
        c.setAttribute('aria-pressed', String(sel));
    });
}

// 沖煮表單的所依計劃（#147，docs/adr/0004）。fields = brewPlanRecordFields 的結果（或從記錄讀回的
// 同樣形狀），null = 不用計劃，只記方法。存檔時 buildFormPayload 直接用這份。
function setFormBrewPlan(fields) {
    if (!state.currentForm) return;
    state.currentForm.brewPlan = fields;
    const summary = document.getElementById('f-brew-plan-summary');
    document.getElementById('f-brew-free').hidden = !!fields;
    summary.hidden = !fields;
    if (!fields) {
        summary.innerHTML = '';
        return;
    }
    summary.innerHTML = `
        <div class="brew-plan-summary-head">
            <div class="brew-plan-summary-title">
                <span class="brew-plan-summary-label">依計劃</span>
                <span class="brew-plan-summary-name">${escapeHtml(fields.brew_plan_name || '')}</span>
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm" id="f-brew-plan-change">換一個</button>
            <button type="button" class="btn btn-outline-danger btn-sm" id="f-brew-plan-clear">不用計劃</button>
        </div>
        <dl class="detail-list">
            ${brewingRows(fields, { showEmpty: true }).map(([k, v]) =>
                `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}
        </dl>`;
    summary.querySelector('#f-brew-plan-change').addEventListener('click', openBrewPlanPicker);
    summary.querySelector('#f-brew-plan-clear').addEventListener('click', () => {
        setFormBrewPlan(null);
        document.getElementById('f-brew-plan-open').focus();
    });
}

function brewPlanOptionMarkup(p) {
    const m = brewPlanMeta(p);
    const s = planSummary(p);
    const meta = [m.dripper, m.temp, p.grind, fmtClock(s.endSeconds)].filter(Boolean).join(' · ');
    const lock = p.builtin ? '<i class="bi bi-lock" role="img" aria-label="內建"></i>' : '';
    return `<button type="button" class="brew-plan-option" data-plan-id="${escapeHtml(p.id)}">
        <span class="brew-plan-option-main">
            <span class="brew-plan-option-name">${lock}<span>${escapeHtml(p.name)}</span></span>
            <span class="brew-plan-option-meta">${escapeHtml(meta)}</span>
        </span>
        <span class="bp-ratio">${escapeHtml(s.ratio)}</span>
    </button>`;
}

// 底部面板：我的計劃 + 內建手沖法，點一列就選定並關掉。讀不到我的計劃時仍可選內建。
async function openBrewPlanPicker() {
    const opener = document.activeElement;
    let mine = [];
    let loadError = false;
    try {
        mine = (await api.listBrewPlans()) || [];
    } catch (e) {
        console.error(e);
        loadError = true;
    }
    if (!state.currentForm) return; // 讀取中已離開表單
    const plans = [...mine, ...BUILTIN_BREW_PLANS];
    const mineBody = loadError
        ? '<p class="bp-empty">讀不到我的計劃，請再試一次。</p>'
        : mine.length ? mine.map(brewPlanOptionMarkup).join('') : '<p class="bp-empty">還沒有自己的計劃。</p>';

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop-custom brew-plan-sheet-backdrop';
    backdrop.innerHTML = `
        <div class="modal-shell brew-plan-sheet" role="dialog" aria-modal="true" aria-labelledby="brew-plan-sheet-title">
            <header class="modal-header">
                <h3 id="brew-plan-sheet-title">依哪個計劃沖？</h3>
                <button type="button" class="modal-close" aria-label="關閉"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
            </header>
            <div class="modal-body">
                <p class="brew-plan-sheet-hint">選了計劃，這筆記錄就照計劃當下的參數記下來。這次不一樣的地方寫在備註。</p>
                <h4 class="bp-section-title">我的計劃</h4>
                <div class="bp-list">${mineBody}</div>
                <h4 class="bp-section-title">內建手沖法</h4>
                <div class="bp-list">${BUILTIN_BREW_PLANS.map(brewPlanOptionMarkup).join('')}</div>
            </div>
        </div>`;
    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open-custom');
    const restoreBackground = inertBackground(backdrop);

    const onKey = e => { if (e.key === 'Escape') close(); };
    // 選定後焦點交給摘要的「換一個」，就不還給開啟者。
    function close(restoreFocus = true) {
        backdrop.remove();
        document.body.classList.remove('modal-open-custom');
        document.removeEventListener('keydown', onKey);
        restoreBackground();
        if (restoreFocus && opener?.isConnected) opener.focus?.();
    }
    document.addEventListener('keydown', onKey);
    backdrop.querySelector('.modal-close').addEventListener('click', () => close());
    backdrop.addEventListener('click', e => {
        if (e.target === backdrop) close();
    });
    backdrop.querySelectorAll('.brew-plan-option').forEach(btn => btn.addEventListener('click', () => {
        const plan = plans.find(p => p.id === btn.dataset.planId);
        close(false);
        setFormBrewPlan(brewPlanRecordFields(plan));
        document.getElementById('f-brew-plan-change')?.focus();
    }));
    backdrop.querySelector('.brew-plan-option')?.focus();
}

function buildFormPayload(mode) {
    const shopId = document.getElementById('f-shop').value || null;
    const notes = document.getElementById('f-notes').value;

    const ev = currentScoring();

    if (mode === 'cupping') {
        const beanName = document.getElementById('f-cupping-bean').value.trim() || null;
        const beanType = getBeanType('cupping');
        const isBlend = beanType === 'blend';
        return {
            shop_id: shopId,
            bean_name: beanName,
            bean_type: beanType || null,
            // Clear origin/process when blend; clear blend_composition when single.
            origin: isBlend ? null : (document.getElementById('f-origin').value || null),
            process: isBlend ? null : (document.getElementById('f-process').value || null),
            blend_composition: isBlend
                ? (document.getElementById('f-blend_composition').value.trim() || null)
                : null,
            roast: document.querySelector('input[name="roast"]:checked')?.value || null,
            // 有所依計劃就用抄下來的參數；沒有就只記方法（#147）。沒有路由會編輯既有記錄，
            // 所以舊記錄的研磨度等四欄不會被這裡清掉；之後若加編輯頁，要先保留它們。
            ...(state.currentForm?.brewPlan || {
                brew_plan_id: null,
                brew_plan_name: null,
                method: document.getElementById('f-method').value || null,
                grind: null,
                water_temp: null,
                ratio: null,
                extraction_time: null,
            }),
            notes: notes || null,
            schema_version: ev.schema_version, // 位置固定在評分欄位前面
            ...ev,
        };
    }

    // tasting
    const priceRaw = document.getElementById('f-price').value;
    const dateRaw = document.getElementById('f-visit_date').value;
    return {
        shop_id: shopId,
        visit_date: dateRaw || null,
        price: priceRaw === '' ? null : Number(priceRaw),
        item_ordered: document.getElementById('f-item_ordered').value.trim() || null,
        bean_name: document.getElementById('f-tasting-bean').value.trim() || null,
        bean_type: getBeanType('tasting') || null,
        // 店家體驗不在品鑑記錄裡，存在 shop_notes（每人每店一筆）。
        notes: notes || null,
        schema_version: ev.schema_version,
        ...ev,
    };
}

async function submitForm() {
    if (!state.currentForm) return;
    const form = state.currentForm;
    const { mode, recordId } = form;

    // 8 項都要判斷過才能存（#169）：沖煮、品鑑不會存出未評分的紀錄。
    const [pending] = pendingAdjustments();
    if (pending) {
        document.querySelector(`.adjust-item[data-adjust-key="${pending}"] .adjust-value`)?.focus();
        showToast('尚未填完：8 項評分都要判斷');
        return;
    }

    // Bean type must be validated next — bean-name inputs are now hidden
    // until a type is chosen, so focusing them before that would be confusing.
    if (!getBeanType(mode)) {
        const firstChip = document.querySelector(
            `.bean-type-chip-row[data-bean-type-group="${mode}"] .bean-type-chip`);
        firstChip?.focus();
        showToast('請選擇豆子類型（單品 / 配方豆）');
        return;
    }
    if (mode === 'cupping') {
        const beanEl = document.getElementById('f-cupping-bean');
        if (!beanEl.value.trim()) {
            beanEl.focus();
            showToast('請輸入咖啡名稱 / 豆名');
            return;
        }
    }
    const shopId = document.getElementById('f-shop').value;
    if (mode === 'tasting' && !shopId) {
        document.getElementById('f-shop-trigger').focus();
        showToast('品鑑記錄必須指定店家');
        return;
    }
    if (mode === 'tasting') {
        const itemEl = document.getElementById('f-item_ordered');
        if (!itemEl.value.trim()) {
            const selectedCat = document.querySelector('.item-cat-chip.selected');
            // 文字框已展開（其他）→ 聚焦文字框；已選分類 → 聚焦品項列；都沒選 → 聚焦分類列
            const focusTarget = !itemEl.classList.contains('d-none')
                ? itemEl
                : (selectedCat
                    ? document.querySelector('.item-chip-row .item-chip')
                    : document.querySelector('.item-cat-row .item-cat-chip'));
            focusTarget?.focus();
            showToast('請選擇或輸入點用品項');
            return;
        }
    }

    // 電腦版還有分數面板裡的儲存鈕：全部停用，連按或按 Enter 才不會送出第二筆。
    const saveBtns = [...document.querySelectorAll('.record-form button[type="submit"]')];
    saveBtns.forEach(b => { b.disabled = true; });
    // 存檔中離開不再問（送出的就是畫面上的內容）；存失敗而人還在 → 裝回去。
    const leaveGuard = formLeaveGuard;
    formLeaveGuard = null;
    // 存檔期間使用者可能已離開：店家筆記送出前先快照，回來後不管還在不在都用快照存；
    // 也不把人從別頁拉回記錄頁。
    const stillHere = () => state.currentForm === form;
    const keepOldDraft = draftOfferOpen(); // 存的是新的這筆，舊的那份還沒決定
    const noteSnapshot = snapshotFormShopNote();
    const saveNote = () => saveShopNoteSnapshot(noteSnapshot, { updateBaseline: stillHere() });
    try {
        const payload = buildFormPayload(mode);
        if (recordId) {
            await api.updateRecord(mode, recordId, payload);
            invalidateSuggestions();
            const noteSaved = await saveNote();
            if (noteSaved) showToast('✓ 已更新');
            else showErrorToast('記錄已更新，但店家筆記沒存起來，請再存一次');
        } else {
            const created = await api.createRecord(mode, payload);
            if (!keepOldDraft) clearFormDraft(mode);
            invalidateSuggestions();
            const noteSaved = await saveNote();
            // 接著就離開表單：筆記沒存成功的話編輯內容也跟著消失，得說清楚。
            if (noteSaved) showToast('✓ 已儲存');
            else showErrorToast('記錄已儲存，但店家筆記沒存起來，請到店家頁再填一次');
            if (stillHere()) navigate(`/${mode}/${created.id}`);
            return;
        }
    } catch (e) {
        showFailureToast('儲存', e);
        if (stillHere()) formLeaveGuard = leaveGuard;
    } finally {
        saveBtns.forEach(b => { b.disabled = false; });
    }
}

async function deleteCurrentRecord() {
    if (!state.currentForm || !state.currentForm.recordId) return;
    const form = state.currentForm;
    const { mode, recordId } = form;
    const display = mode === 'cupping'
        ? (document.getElementById('f-cupping-bean').value.trim() || '此沖煮記錄')
        : (document.getElementById('f-item_ordered').value.trim()
            || document.getElementById('f-tasting-bean').value.trim()
            || '此品鑑記錄');
    const ok = await confirmDialog({
        title: '刪除記錄',
        message: `刪除「${display}」？此操作無法復原。`,
        confirmText: '刪除',
        danger: true,
    });
    if (!ok) return;
    try {
        await api.deleteRecord(mode, recordId);
        showToast('✓ 已刪除');
        if (state.currentForm === form) navigate('/records');
    } catch (e) {
        showFailureToast('刪除', e);
    }
}

// 把一份 record 形狀物件（來自 api）套進目前掛載的表單 DOM。
function applyRecordToForm(mode, r) {
    // shop — the hidden input holds any id regardless of cache, so a deleted
    // shop's FK is preserved on save; renderShopTriggerLabel shows the fallback.
    const shopSel = document.getElementById('f-shop');
    shopSel.value = r.shop_id || '';
    renderShopTriggerLabel();
    refreshImportBeanForShop(mode, shopSel.value);

    // common fields
    document.getElementById('f-notes').value = r.notes || '';
    if (r.notes) expandNotesSlot('f-notes', { focus: false });

    if (mode === 'cupping') {
        document.getElementById('f-cupping-bean').value = r.bean_name || '';
        ['origin', 'process', 'method', 'blend_composition']
            .forEach(k => {
                const el = document.getElementById(`f-${k}`);
                if (el && r[k] != null) el.value = r[k];
            });
        setBrewingMethodChip(r.method || '');
        if (r.brew_plan_id) {
            setFormBrewPlan({
                brew_plan_id: r.brew_plan_id, brew_plan_name: r.brew_plan_name, method: r.method ?? null,
                grind: r.grind ?? null, water_temp: r.water_temp ?? null,
                ratio: r.ratio ?? null, extraction_time: r.extraction_time ?? null,
            });
        }
        setProcessChip(r.process || '');
        populateSuggestDatalists();
        if (r.roast != null) {
            const roastRadio = document.querySelector(`input[name="roast"][value="${CSS.escape(r.roast)}"]`);
            if (roastRadio) roastRadio.checked = true;
        }
        // Legacy rows have no bean_type. Only auto-pick when there's an
        // unambiguous signal (a blend_composition); otherwise force the
        // user to choose on save.
        const fallback = r.blend_composition ? 'blend' : '';
        setBeanType('cupping', r.bean_type || fallback);
    } else {
        const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };
        set('f-visit_date', r.visit_date || '');
        set('f-price', r.price ?? '');
        set('f-item_ordered', r.item_ordered || '');
        applyItemValue(r.item_ordered || '');
        set('f-tasting-bean', r.bean_name || '');
        // Legacy tasting rows have no bean_type — leave empty so the user picks one on edit.
        setBeanType('tasting', r.bean_type || '');
        // 店家體驗由店家筆記卡依 shop_id 自行載入。
        refreshFormShopNote(shopSel.value);
    }

    loadScoring(r);
}

async function loadRecordIntoForm(mode, recordId) {
    const isCurrent = captureRoute();
    try {
        const r = await api.getRecord(mode, recordId);
        if (!isCurrent()) return;
        if (!r) {
            showErrorToast('找不到記錄');
            navigate('/records');
            return;
        }

        applyRecordToForm(mode, r);
    } catch (e) {
        if (!isCurrent()) return;
        showFailureToast('讀取', e);
    }
}

// ─── View: 杯測場次 form ─────────────────────────────────────────────────────
// 三個階段只往前走：setup（日期 + 杯數 + 編號）→ scoring（只評分）→ reveal（全部都能改）。
// 一場多杯，但 DOM 裡同時只有「目前這一杯」的評分元件（#cup-editor：評分只有一份、
// 全域 id、initAdjustmentWidget 重複呼叫會疊 listener），其他杯存在 state.currentForm.cups。
// 杯的 code 由編號格子直接寫進 cups，不經過元件；其餘欄位在切換、存檔、暫存前一律先 syncActiveCup()。
// 每杯只有 id + code + readCupFromForm() 的 key，絕不含 created_at / user_id / session_id / position。
const SESSION_STAGES = {
    setup: { name: '① 設定', save: '開始杯測 ›', next: 'scoring' },
    scoring: { name: '② 評分', save: '完成評分 ›', next: 'reveal' },
    reveal: { name: '③ 揭曉', save: '儲存', next: 'reveal' },
};

function newCup(code = '') {
    // id 由前端產生：新增與編輯共用同一個可重送的 upsert（見 api.saveSession）。
    return { id: crypto.randomUUID(), code };
}

function todayLocalIso() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function readCupFromForm() {
    const beanType = getBeanType('session');
    const isBlend = beanType === 'blend';
    const text = id => document.getElementById(id).value.trim() || null;
    return {
        shop_id: document.getElementById('f-shop').value || null,
        bean_name: text('f-cup-bean'),
        bean_type: beanType || null,
        // Clear origin/process when blend; clear blend_composition when not blend.
        origin: isBlend ? null : text('f-origin'),
        process: isBlend ? null : text('f-process'),
        blend_composition: isBlend ? text('f-blend_composition') : null,
        roast: document.querySelector('input[name="roast"]:checked')?.value || null,
        defects: document.getElementById('f-defects').value || null,
        defects_tags: readChipGroup('defects_tags') || [],
        notes: document.getElementById('f-notes').value || null,
        ...currentScoring(),
    };
}

function syncActiveCup() {
    const f = state.currentForm;
    const cup = f.cups[f.activeIndex];
    if (!cup) return; // 表單還在載入，或還沒選杯數
    f.cups[f.activeIndex] = { id: cup.id, code: cup.code ?? '', ...readCupFromForm() };
}

// 把一杯寫進表單：每個元件都要「重設」成這杯的值，不能留著上一杯的。
function writeCupToForm(c) {
    const set = (id, val) => { document.getElementById(id).value = val || ''; };
    set('f-shop', c.shop_id);
    renderShopTriggerLabel();
    set('f-cup-bean', c.bean_name);
    setBeanType('session', c.bean_type || '');
    set('f-origin', c.origin);
    set('f-process', c.process);
    setProcessChip(c.process || '');
    set('f-blend_composition', c.blend_composition);
    document.querySelectorAll('input[name="roast"]').forEach(r => { r.checked = r.value === c.roast; });
    set('f-defects', c.defects);
    set('f-notes', c.notes);
    syncNotesSlot('f-notes', c.notes);

    writeChipGroup('defects_tags', Array.isArray(c.defects_tags) ? c.defects_tags : []);

    loadScoring(c);
}

// 由後往前逐杯 write → sync：每杯補成同一組 key、同樣的 key 順序，否則「只切分頁」也會被當成
// 修改，自動暫存會多送一次。最後回到原本那一杯。
// 呼叫前目前這杯要已經 sync 過（或 cups 是剛換上的整批資料）。
function normalizeCups() {
    const f = state.currentForm;
    if (!f.cups.length) return;
    const keep = Math.min(Math.max(f.activeIndex, 0), f.cups.length - 1);
    for (let i = f.cups.length - 1; i >= 0; i--) {
        f.activeIndex = i;
        writeCupToForm(f.cups[i]);
        syncActiveCup();
    }
    f.activeIndex = keep;
    if (keep !== 0) writeCupToForm(f.cups[keep]);
}

function switchCup(i) {
    const f = state.currentForm;
    if (i === f.activeIndex || !f.cups[i]) return;
    syncActiveCup();
    f.activeIndex = i;
    writeCupToForm(f.cups[i]);
    refreshSessionCups();
    autosaveSession();
}

function cupTier(c) {
    return scoreTier(c);
}

// ─── 杯數與編號格子（① 與 ③ 的場次卡共用） ───
const CUP_COUNT_MAX = 20; // 下拉選單的選項數；載入的場次杯數更多時照樣列出

function getCodeStyle() {
    return document.getElementById('f-code-style')?.value || 'three';
}

function setCodeStyle(style) {
    document.getElementById('f-code-style').value = style;
}

function onCodeStyleChange(style) {
    const f = state.currentForm;
    syncActiveCup();
    const codes = fillBlankCupCodes(style, f.cups.map(c => c.code || ''));
    f.cups.forEach((c, i) => { c.code = codes[i]; });
    renderSessionCups();
}

// 自動編號（1、2、3 / A、B、C）的編號不是使用者打的，減少杯數時不必為它確認。
function cupHasData(c) {
    const autoCode = ['number', 'letter'].includes(getCodeStyle());
    return typeof c.coe_total === 'number' || !!c.bean_name || (!autoCode && !!(c.code || '').trim());
}

async function setCupCount(n) {
    const f = state.currentForm;
    if (n < 1) return;
    syncActiveCup();
    if (n < f.cups.length) {
        await removeCups(f.cups.slice(n).map(c => c.id));
        return;
    }
    if (n === f.cups.length) return;
    const style = getCodeStyle();
    while (f.cups.length < n) f.cups.push(newCup(nextCupCode(style, f.cups.map(c => c.code || ''))));
    normalizeCups();
    renderSessionCups();
    [...document.querySelectorAll('.cup-grid-code')].find(el => !el.value)?.focus();
}

// 依 id 移除（確認框開著時杯的順序可能已經變了）。
async function removeCups(ids) {
    const form = state.currentForm;
    syncActiveCup();
    const remaining = () => form.cups.filter(c => !ids.includes(c.id));
    if (!remaining().length) {
        showToast('至少要有一杯');
        return;
    }
    const targets = form.cups.filter(c => ids.includes(c.id));
    if (targets.some(cupHasData)) {
        const label = targets.map((c, i) => c.code || `第 ${form.cups.indexOf(targets[i]) + 1} 杯`).join('、');
        const ok = await confirmDialog({
            title: '移除杯',
            message: `移除「${label}」？已填的內容會一起移除，儲存後才會生效。`,
            confirmText: '移除',
            danger: true,
        });
        if (!ok || state.currentForm !== form || !remaining().length) return;
    }
    const activeId = form.cups[form.activeIndex]?.id;
    const oldIndex = form.activeIndex;
    form.cups = remaining();
    const idx = form.cups.findIndex(c => c.id === activeId);
    if (idx >= 0) {
        form.activeIndex = idx;
    } else {
        form.activeIndex = Math.min(oldIndex, form.cups.length - 1);
        writeCupToForm(form.cups[form.activeIndex]);
    }
    if (ids.includes(form.revealOpenId)) form.revealOpenId = null;
    renderSessionCups();
}

function fillRandomCupCodes() {
    const f = state.currentForm;
    f.cups.forEach(c => {
        if (!(c.code || '').trim()) c.code = randomCupCode(f.cups.map(x => x.code || ''));
    });
    renderCupGrid();
    refreshSessionCups();
}

function renderCupGrid() {
    const grid = document.getElementById('cup-grid');
    if (!grid) return;
    const f = state.currentForm;
    const three = getCodeStyle() === 'three';
    const withBeanType = f.stage === 'setup'; // ③ 由咖啡資訊卡負責豆子類型
    grid.innerHTML = f.cups.map((c, i) => {
        const beanChips = !withBeanType ? '' : `<div class="cup-grid-bean" role="group" aria-label="豆子類型">
            ${[['single', '單品'], ['blend', '配方']].map(([type, label]) => {
                const sel = c.bean_type === type;
                return `<button type="button" class="cup-grid-bean-chip${sel ? ' selected' : ''}"
                    data-cup-bean="${type}" aria-pressed="${sel}">${label}</button>`;
            }).join('')}
        </div>`;
        return `<div class="cup-grid-cell">
            <div class="cup-grid-code-row">
                <input type="text" class="form-control cup-grid-code" data-cup-index="${i}"
                       value="${escapeHtml(c.code || '')}" aria-label="第 ${i + 1} 杯編號" autocomplete="off"
                       placeholder="${three ? '000' : `#${i + 1}`}"
                       ${three ? 'inputmode="numeric" pattern="[0-9]*" maxlength="3"' : 'maxlength="12"'}>
                <button type="button" class="cup-grid-remove" data-cup-remove="${i}"
                        aria-label="移除第 ${i + 1} 杯"><i class="bi bi-x" aria-hidden="true"></i></button>
            </div>
            ${beanChips}
        </div>`;
    }).join('');
    renderCupCountSelect();
    document.getElementById('cup-code-random').hidden = !three || !f.cups.length;
}

function renderCupCountSelect() {
    const select = document.getElementById('f-cup-count');
    const n = state.currentForm.cups.length;
    const options = Array.from({ length: Math.max(CUP_COUNT_MAX, n) }, (_, i) =>
        `<option value="${i + 1}">${i + 1} 杯</option>`);
    // 新場次還沒選：放一個選不回去的提示項
    if (!n) options.unshift('<option value="" disabled selected>選擇杯數</option>');
    select.innerHTML = options.join('');
    select.value = n ? String(n) : '';
}

function onCupGridInput(e) {
    const el = e.target.closest('.cup-grid-code');
    if (!el) return;
    const f = state.currentForm;
    const i = Number(el.dataset.cupIndex);
    if (!f.cups[i]) return;
    const three = getCodeStyle() === 'three';
    if (three) {
        const digits = el.value.replace(/\D/g, '').slice(0, 3);
        if (digits !== el.value) el.value = digits;
    }
    f.cups[i].code = el.value.trim();
    // 三位數打滿就跳下一格：六杯可以一路打完，不用每格點一次。
    if (three && el.value.length === 3) {
        const next = document.querySelector(`.cup-grid-code[data-cup-index="${i + 1}"]`);
        if (next) next.focus();
        else el.blur();
    }
}

function onCupGridKeydown(e) {
    const el = e.target.closest('.cup-grid-code');
    if (!el) return;
    // 編號欄按 Enter 不送出整場
    if (e.key === 'Enter') e.preventDefault();
    if (e.key === 'Backspace' && !el.value) {
        const prev = document.querySelector(`.cup-grid-code[data-cup-index="${Number(el.dataset.cupIndex) - 1}"]`);
        if (prev) {
            e.preventDefault();
            prev.focus();
        }
    }
}

function onCupGridClick(e) {
    const f = state.currentForm;
    const remove = e.target.closest('[data-cup-remove]');
    if (remove) {
        const cup = f.cups[Number(remove.dataset.cupRemove)];
        if (cup) removeCups([cup.id]);
        return;
    }
    const chip = e.target.closest('[data-cup-bean]');
    if (!chip) return;
    const i = Number(chip.closest('.cup-grid-cell').querySelector('.cup-grid-code').dataset.cupIndex);
    const cup = f.cups[i];
    if (!cup) return;
    cup.bean_type = cup.bean_type === chip.dataset.cupBean ? null : chip.dataset.cupBean; // 選填：再點一次取消
    // 目前這杯的豆子類型以元件為準（syncActiveCup 從元件讀），要一起改。
    if (i === f.activeIndex) setBeanType('session', cup.bean_type || '');
    chip.parentElement.querySelectorAll('[data-cup-bean]').forEach(b => {
        const sel = b.dataset.cupBean === cup.bean_type;
        b.classList.toggle('selected', sel);
        b.setAttribute('aria-pressed', String(sel));
    });
}

// ─── ② 評分：頂端只放編號 ───
function renderCupTabs() {
    const f = state.currentForm;
    const bar = document.getElementById('cup-tabbar');
    if (!bar) return;
    const hadFocus = bar.contains(document.activeElement);
    bar.innerHTML = f.cups.map((c, i) => {
        const active = i === f.activeIndex;
        const scored = typeof c.coe_total === 'number';
        return `<button type="button" class="cup-tab${active ? ' active' : ''}${scored ? ' is-scored' : ''}" data-cup-index="${i}" aria-pressed="${active}">
            <span class="cup-tab-code${c.code ? '' : ' is-placeholder'}">${escapeHtml(c.code || `#${i + 1}`)}</span>
        </button>`;
    }).join('');
    // 重畫會換掉按鈕；焦點原本在分頁列裡就跟著 active 分頁走，鍵盤操作才不會掉到 body。
    if (hadFocus) bar.querySelector('.cup-tab.active')?.focus();
}

// ─── ③ 揭曉：依分數排名的杯卡，點開的那張下面掛 #cup-editor ───
function renderRevealCardHead(cup, rank) {
    const tier = cupTier(cup);
    const scored = typeof cup.coe_total === 'number';
    return `<span class="reveal-cup-rank">${rank ?? '—'}</span>
        <span><span class="cup-code-badge">${escapeHtml(cup.code || '—')}</span></span>
        <span class="reveal-cup-medal ${scored ? tier.cssClass : 'is-empty'}">${scored ? `${tier.medal} ${formatCupScore(cup)}` : '未評分'}</span>
        <span class="reveal-cup-bean${cup.bean_name ? '' : ' is-placeholder'}">${escapeHtml(cup.bean_name || '未填豆名')}</span>
        <i class="bi bi-chevron-down reveal-cup-caret" aria-hidden="true"></i>`;
}

function renderRevealCards() {
    const list = document.getElementById('reveal-cup-cards');
    if (!list) return;
    const f = state.currentForm;
    const editor = document.getElementById('cup-editor');
    // 先把元件搬回家，重畫卡片才不會把它們一起清掉。
    document.getElementById('cup-editor-home').appendChild(editor);
    const ranked = rankCups(f.cups);
    const ranks = new Map(ranked.map(r => [r.cup.id, r.rank]));
    let order = ranked.map(r => r.cup.id);
    // 有卡片展開時凍結順序：改分數時卡片不會在手指底下跳走，收合才重新排序。
    if (f.revealOpenId && f.revealOrder) {
        const kept = f.revealOrder.filter(id => ranks.has(id));
        order = [...kept, ...order.filter(id => !kept.includes(id))];
    }
    f.revealOrder = order;
    const byId = new Map(f.cups.map(c => [c.id, c]));
    list.innerHTML = order.map(id => {
        const open = id === f.revealOpenId;
        return `<div class="reveal-cup${open ? ' is-open' : ''}">
            <button type="button" class="reveal-cup-head" data-reveal-cup="${escapeHtml(id)}" aria-expanded="${open}">
                ${renderRevealCardHead(byId.get(id), ranks.get(id))}
            </button>
            <div class="reveal-cup-slot"></div>
        </div>`;
    }).join('');
    if (f.revealOpenId) list.querySelector('.reveal-cup.is-open .reveal-cup-slot')?.appendChild(editor);
}

// 輸入時只換卡片標頭的字，不整個重畫（重畫會把 #cup-editor 搬走、輸入框失焦）。
function refreshRevealCardHeads() {
    const f = state.currentForm;
    const ranks = new Map(rankCups(f.cups).map(r => [r.cup.id, r.rank]));
    const byId = new Map(f.cups.map(c => [c.id, c]));
    document.querySelectorAll('#reveal-cup-cards .reveal-cup-head').forEach(head => {
        const cup = byId.get(head.dataset.revealCup);
        if (cup) head.innerHTML = renderRevealCardHead(cup, ranks.get(cup.id));
    });
}

function toggleRevealCard(id) {
    const f = state.currentForm;
    if (f.revealOpenId === id) {
        f.revealOpenId = null;
    } else {
        const i = f.cups.findIndex(c => c.id === id);
        if (i < 0) return;
        switchCup(i);
        f.revealOpenId = id;
        setCollapsed('cup-score', true); // 分數預設收合，點開才改得到
    }
    renderRevealCards();
    refreshSessionSummaries();
    document.querySelector(`#reveal-cup-cards [data-reveal-cup="${CSS.escape(id)}"]`)?.focus();
}

// ─── 收合區塊（③ 的場次卡與每杯評分） ───
function setCollapsed(name, collapsed) {
    const toggle = document.getElementById(`${name}-toggle`);
    const body = document.getElementById(`${name}-body`);
    if (!toggle || !body) return;
    body.hidden = collapsed;
    toggle.setAttribute('aria-expanded', String(!collapsed));
}

function refreshSessionSummaries() {
    const f = state.currentForm;
    const info = document.getElementById('session-info-summary');
    if (info) {
        const date = document.getElementById('f-session-date').value;
        info.textContent = `${date || '未填日期'} · ${f.cups.length} 杯`;
    }
    const score = document.getElementById('cup-score-summary');
    const cup = f.cups[f.activeIndex];
    if (score && cup) {
        score.innerHTML = typeof cup.coe_total === 'number'
            ? `評分 ${escapeHtml(formatCupScore(cup))} ${tierBadgeHtml(cupTier(cup), cupTier(cup).medal)}`
            : `評分 ${tierBadgeHtml(null)}`;
    }
}

function setSessionStage(stage) {
    const f = state.currentForm;
    const s = SESSION_STAGES[stage] ? stage : 'setup';
    f.stage = s;
    document.querySelectorAll('.session-form [data-session-stage]').forEach(el => {
        el.hidden = !el.dataset.sessionStage.split(' ').includes(s);
    });
    document.getElementById('session-stage-name').textContent = SESSION_STAGES[s].name;
    document.getElementById('f-save-label').textContent = SESSION_STAGES[s].save;
    // ① 場次卡、② 評分都直接攤開；③ 兩者都收合，避免誤改。
    setCollapsed('session-info', s === 'reveal');
    setCollapsed('cup-score', s === 'reveal');
    f.revealOpenId = null;
    f.revealOrder = null;
    renderSessionCups();
}

// 結構有變（階段、杯數、編號方式）時整個重畫。
function renderSessionCups() {
    const stage = state.currentForm.stage;
    if (stage === 'scoring') renderCupTabs();
    else renderCupGrid();
    if (stage === 'reveal') renderRevealCards();
    refreshSessionSummaries();
}

// 每次輸入 / 點擊後的輕量更新：不重畫編號格子與杯卡，輸入中的欄位才不會失焦。
function refreshSessionCups() {
    const stage = state.currentForm.stage;
    if (stage === 'scoring') renderCupTabs();
    if (stage === 'reveal') refreshRevealCardHeads();
    refreshSessionSummaries();
}

function bindSessionHandlers() {
    const form = document.querySelector('.session-form');

    // 頂端的階段列本身是黏住的：分數列要黏在它下面，不然捲動時會被它蓋住（作者 2026-11-28）。
    // 階段列的高度會變（杯號分頁、暫存時間），所以量實際高度寫進 --sticky-offset。
    const stageBar = document.getElementById('session-stage-bar');
    if (stageBar && 'ResizeObserver' in window) {
        new ResizeObserver(() => {
            form.style.setProperty('--sticky-offset', `${stageBar.offsetHeight}px`);
        }).observe(stageBar);
    }

    document.getElementById('f-code-style').addEventListener('change', e => onCodeStyleChange(e.target.value));
    document.getElementById('f-cup-count').addEventListener('change', async e => {
        const current = state.currentForm;
        await setCupCount(Number(e.target.value));
        // 減少杯數時按了取消：選單要回到實際的杯數（確認框開著時已換頁就不動）
        if (state.currentForm === current) renderCupCountSelect();
    });
    const grid = document.getElementById('cup-grid');
    grid.addEventListener('input', onCupGridInput);
    grid.addEventListener('keydown', onCupGridKeydown);
    grid.addEventListener('click', onCupGridClick);
    document.getElementById('cup-code-random').addEventListener('click', fillRandomCupCodes);

    document.getElementById('cup-tabbar').addEventListener('click', e => {
        const tab = e.target.closest('[data-cup-index]');
        if (!tab) return;
        switchCup(Number(tab.dataset.cupIndex));
        // 換杯後回到最上面，從總分開始填，不用自己往上滑。
        form.scrollIntoView?.({ block: 'start' });
    });
    document.getElementById('reveal-cup-cards').addEventListener('click', e => {
        const head = e.target.closest('[data-reveal-cup]');
        if (head) toggleRevealCard(head.dataset.revealCup);
    });
    ['session-info', 'cup-score'].forEach(name => {
        document.getElementById(`${name}-toggle`).addEventListener('click', () => {
            setCollapsed(name, !document.getElementById(`${name}-body`).hidden);
        });
    });

    // 任何輸入 / 點擊（分數、chip、風味輪…）後，同步目前這杯並更新分頁、杯卡與摘要。
    // 子元素上的 handler 先跑完才輪到這裡。
    const refresh = () => {
        syncActiveCup();
        refreshSessionCups();
    };
    form.addEventListener('input', refresh);
    form.addEventListener('click', refresh);
}

function initSessionForm() {
    initAdjustmentWidget('session_cup'); // 每次掛載只能呼叫一次（重複呼叫會疊 listener）
    initCupDefects();
    renderProcessChips();
    bindFormHandlers({ onSubmit: submitSessionForm, onDelete: deleteCurrentSession });
    bindSessionHandlers();
}

// 杯測的瑕疵記錄（標籤、補充說明）與最終備註：和評分分開的一張卡。
function initCupDefects() {
    const box = document.getElementById('cupDefectsSection');
    box.innerHTML = defectsBodyHtml('瑕疵');
    box.addEventListener('click', e => {
        const chip = e.target.closest('.chip[data-chip-value]');
        if (chip) chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
    });
}

// 把場次（來自 api）套進表單。
function applySessionToForm(s) {
    const f = state.currentForm;
    document.getElementById('f-session-date').value = s.session_date || '';
    document.getElementById('f-session-title').value = s.title || '';
    document.getElementById('f-session-notes').value = s.notes || '';
    f.cups = (s.cups || []).map(c => ({ ...c }));
    setCodeStyle(inferCodeStyle(s.code_style, f.cups.map(c => c.code)));
    f.activeIndex = 0;
    normalizeCups();
    setSessionStage(s.stage || f.stage);
    // 存檔鏈與「上次存到伺服器的內容」：載入的就是伺服器上的版本。
    f.saveChain ??= Promise.resolve();
    f.savedSnapshot = sessionSnapshot();
    f.pendingSnapshot = null;
    f.closing = false;
}

function buildSessionPayload() {
    const text = id => document.getElementById(id).value.trim() || null;
    const style = getCodeStyle();
    return {
        session_date: document.getElementById('f-session-date').value || null,
        title: text('f-session-title'),
        notes: text('f-session-notes'),
        code_style: style === 'three' ? 'manual' : style, // 三位數在 DB 裡就是手動編號
        stage: state.currentForm.stage,
        schema_version: 1,
    };
}

// ─── ② 評分的自動暫存 ───
// 暫存 = 帶目前 stage（scoring）的 saveSession：存進伺服器但不換階段。切杯與 app 切到背景時觸發。
// 暫存、完成評分、刪除排在同一條鏈上：否則晚到的暫存會把場次退回 ②，或把剛刪的場次重建
// （PUT 是 upsert）。完成評分 / 刪除送出時設 form.closing，之後不再排暫存。
function sessionSnapshot() {
    return JSON.stringify({ session: buildSessionPayload(), cups: state.currentForm.cups });
}

function queueSessionWrite(form, fn) {
    form.saveChain = form.saveChain.then(fn, fn);
    return form.saveChain;
}

function formatClockTime(d) {
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 完成評分 / 刪除沒拿到回應：可能其實已寫進去，也可能沒有。伺服器有回應（e.status）或
// 需要重新登入（session_expired）才確定沒寫；否則標成 'unsure'，下次暫存前先問伺服器。
// 已知且接受的時間窗：連線斷了但請求還在 Worker 裡跑，GET 先讀到 scoring，之後的暫存
// 可能在完成評分寫入後才到，把場次退回 ②（要完全擋掉得由伺服器拒絕降級）。
function closingAfterFailure(e) {
    return e.status || e.message === 'session_expired' ? false : 'unsure';
}

// 'unsure' 時：場次還在 ② 才繼續暫存；已到 ③ 或已刪除 → 之後都不暫存。讀不到就維持 'unsure'。
async function sessionStillScoring(form) {
    const s = await api.getSession(form.id, { fresh: true });
    if (form.closing === 'unsure') form.closing = s?.stage === 'scoring' ? false : true;
    return form.closing === false;
}

// 失敗只跳錯誤 toast、不擋切杯；比對的是上次「成功」的內容，所以下次切杯會再送。
// 還在路上的那份也不重送（pendingSnapshot），除非是切到背景：那時要另外送一份帶 keepalive 的。
// 每份暫存都是整場的完整內容，所以排隊中、還沒送出的舊暫存一旦有更新的一份，就不必送了（saveGen）。
function autosaveSession({ keepalive = false } = {}) {
    const form = state.currentForm;
    if (form?.mode !== 'session' || form.stage !== 'scoring' || form.closing === true || !form.saveChain) return;
    // 'unsure' 時要先 await 一次 GET，背景暫存等不到那時就可能被凍結；留給下次切杯。
    if (keepalive && form.closing === 'unsure') return;
    syncActiveCup();
    const snap = sessionSnapshot();
    if (snap === form.savedSnapshot || (!keepalive && snap === form.pendingSnapshot)) return;
    const { session, cups } = JSON.parse(snap);
    // keepalive 的 body 上限約 64KB；超過就照一般請求送（背景時可能被中斷）。
    const useKeepalive = keepalive && new TextEncoder().encode(snap).length <= 60000;
    const gen = form.saveGen = (form.saveGen || 0) + 1;
    form.pendingSnapshot = snap;
    const send = async () => {
        try {
            if (gen !== form.saveGen) return; // 已有更新的一份
            if (form.closing === 'unsure' && !(await sessionStillScoring(form))) return;
            if (gen !== form.saveGen) return; // 等 GET 時又排進了更新的一份
            await api.saveSession(form.id, session, cups, { keepalive: useKeepalive });
            // 後回來的視為伺服器上最後寫入的版本；比它新的若先回來，下次切杯會再送一次。
            form.savedSnapshot = snap;
            if (state.currentForm === form) {
                const status = document.getElementById('session-autosave-status');
                if (status) status.textContent = `已自動暫存 ${formatClockTime(new Date())}`;
            }
        } catch (e) {
            showFailureToast('暫存', e);
        } finally {
            if (form.pendingSnapshot === snap) form.pendingSnapshot = null;
        }
    };
    // 切到背景：頁面隨時會被凍結，不能等前一個請求回來才送，所以立刻送出；
    // 存檔鏈照樣等它回來，完成評分 / 刪除仍排在它後面。
    if (keepalive) {
        const sent = send();
        return queueSessionWrite(form, () => sent);
    }
    return queueSessionWrite(form, send);
}

function renderSessionNotFound() {
    return `<div class="card"><div class="card-body">
        <h2 class="card-title"><i class="bi bi-exclamation-circle" aria-hidden="true"></i>找不到記錄</h2>
        <a class="btn btn-primary" href="#/records">回到記錄列表</a>
    </div></div>`;
}

async function viewSessionForm(root, { sessionId = null } = {}) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();

    // 先讀完資料才掛表單：載入中就能點的話，按儲存會把空白場次蓋回去。
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    const form = state.currentForm = {
        mode: 'session',
        recordId: sessionId,
        id: sessionId || crypto.randomUUID(),
        cups: [],
        activeIndex: 0,
        savedCupCount: 0,
        stage: 'setup',
        revealOpenId: null,
        revealOrder: null,
    };

    // 店家和場次一起抓；掛表單前（店家下拉要用）才等店家。
    const shopsReady = refreshShopsCache();

    let session;
    if (sessionId) {
        try {
            session = await api.getSession(sessionId, { fresh: true });
        } catch (e) {
            if (!isCurrent() || state.currentForm !== form) return;
            console.error(e);
            root.innerHTML = `<div class="empty-state error">
                <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
            </div>`;
            return;
        }
        if (!isCurrent() || state.currentForm !== form) return;
        if (!session) {
            root.innerHTML = renderSessionNotFound();
            return;
        }
        form.savedCupCount = session.cups.length;
        form.stage = session.stage || 'reveal'; // 沒有 stage 時沿用
    } else {
        // 新場次先不放杯：選杯數才長出編號格子。
        session = { session_date: todayLocalIso(), code_style: 'manual', stage: 'setup', cups: [] };
    }

    await shopsReady;
    if (!isCurrent() || state.currentForm !== form) return;

    const tpl = document.getElementById('tpl-session-form');
    root.innerHTML = '';
    root.appendChild(tpl.content.cloneNode(true));
    initSessionForm();
    populateShopSelect(document.getElementById('f-shop'), false);
    loadSuggestions().then(populateSuggestDatalists);
    populateSuggestDatalists();

    applySessionToForm(session);
    document.getElementById('f-delete').hidden = !sessionId;
}

// ① → 存成 scoring、② → 存成 reveal：每次換階段都寫回伺服器，再從伺服器重新載入。
// ③ 存完回到場次頁。
async function submitSessionForm() {
    const form = state.currentForm;
    if (!form) return;
    syncActiveCup();
    const dateEl = document.getElementById('f-session-date');
    if (!dateEl.value) {
        setCollapsed('session-info', false);
        dateEl.focus();
        showToast('請先填日期');
        return;
    }
    if (!form.cups.length) {
        showToast('請先選擇杯數');
        return;
    }
    const problem = findCupCodeProblem(form.cups);
    if (problem) {
        setCollapsed('session-info', false);
        document.querySelector(`.cup-grid-code[data-cup-index="${problem.index}"]`)?.focus();
        showToast(problem.message);
        return;
    }

    const stage = form.stage;
    const saveBtn = document.getElementById('f-save');
    saveBtn.disabled = true;
    // 內容在按下當下就定案：排在暫存後面送出時，畫面可能已經換了杯或離開頁面。
    const session = { ...buildSessionPayload(), stage: SESSION_STAGES[stage].next };
    const cups = form.cups.slice();
    form.closing = true;
    try {
        await queueSessionWrite(form, () => api.saveSession(form.id, session, cups));
        // 只有正式存檔才刷新建議；自動暫存（autosaveSession）不動它。
        invalidateSuggestions();
        showToast(stage === 'reveal' && form.recordId ? '✓ 已更新' : '✓ 已儲存');
        // 存檔期間已經離開頁面就別把人硬拉回場次頁。
        if (state.currentForm === form) {
            navigate(stage === 'reveal' ? `/session/${form.id}` : `/session/${form.id}/edit`);
        }
    } catch (e) {
        // 表單與記憶體都原封不動，直接再按一次儲存即可重試。
        form.closing = closingAfterFailure(e);
        showFailureToast('儲存', e);
    } finally {
        saveBtn.disabled = false;
    }
}

async function deleteCurrentSession() {
    const form = state.currentForm;
    if (!form?.recordId) return;
    const title = document.getElementById('f-session-title').value.trim() || '此杯測場次';
    const ok = await confirmDialog({
        title: '刪除杯測',
        message: `刪除「${title}」與其中 ${form.savedCupCount} 杯？此操作無法復原。`,
        confirmText: '刪除',
        danger: true,
    });
    if (!ok || state.currentForm !== form) return;
    form.closing = true;
    try {
        await queueSessionWrite(form, () => api.deleteSession(form.recordId));
        showToast('✓ 已刪除');
        if (state.currentForm === form) navigate('/records');
    } catch (e) {
        form.closing = closingAfterFailure(e);
        showFailureToast('刪除', e);
    }
}

// 場次詳細頁的排名。
function renderCupRanking(cups) {
    const rows = rankCups(cups).map(({ cup, index, rank }) => {
        const tier = cupTier(cup);
        return `<div class="cup-ranking-row">
            <span class="cup-ranking-rank">${rank ?? '—'}</span>
            <span><span class="cup-code-badge">${escapeHtml(cup.code || `#${index + 1}`)}</span></span>
            <span class="cup-ranking-bean">${escapeHtml(cup.bean_name || '')}</span>
            <span class="cup-ranking-score${tier ? ` tier-badge ${tier.cssClass}` : ''}">${formatCupScore(cup)}</span>
        </div>`;
    });
    return `<div class="cup-ranking">${rows.join('')}</div>`;
}

// ─── View: 杯測場次 detail (read-only) ───────────────────────────────────────
async function viewSessionDetail(root, sessionId) {
    if (renderAccessGate(root)) return;
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    const isCurrent = captureRoute();
    try {
        const [, s] = await Promise.all([refreshShopsCache(), api.getSession(sessionId)]);
        if (!isCurrent()) return;
        root.innerHTML = s ? renderSessionDetail(s) : renderSessionNotFound();
    } catch (e) {
        console.error(e);
        if (!isCurrent()) return;
        root.innerHTML = `<div class="empty-state error">
            <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
        </div>`;
    }
}

function renderSessionDetail(s) {
    const cups = s.cups || [];
    const date = fmtDate(s.session_date || s.created_at);
    return `
        <div class="detail-back-bar">
            <a class="detail-back-link" href="#/records">
                <i class="bi bi-chevron-left" aria-hidden="true"></i>返回記錄列表
            </a>
            <span class="record-card-type-badge type-session">${TYPE_LABELS.session}</span>
        </div>

        <div class="card detail-header-card">
            <div class="card-body">
                <h2 class="detail-title">${escapeHtml(sessionTitle(s))}</h2>
                <div class="detail-meta">
                    ${date ? `<span><i class="bi bi-calendar3" aria-hidden="true"></i>${escapeHtml(date)}</span>` : ''}
                    <span><i class="bi bi-cup" aria-hidden="true"></i>${cups.length} 杯</span>
                </div>
                ${s.notes ? `<p class="detail-eval-notes">${escapeHtml(s.notes)}</p>` : ''}
                <a class="btn btn-outline-secondary btn-sm mt-2" href="#/session/${encodeURIComponent(s.id)}/edit">
                    ${s.stage && s.stage !== 'reveal'
        ? '<i class="bi bi-play-fill me-1" aria-hidden="true"></i>繼續杯測'
        : '<i class="bi bi-pencil me-1" aria-hidden="true"></i>編輯'}
                </a>
            </div>
        </div>

        <div class="card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-trophy" aria-hidden="true"></i>排名</h3>
                ${renderCupRanking(cups)}
            </div>
        </div>

        ${cups.map(renderSessionCupDetail).join('')}`;
}

function renderSessionCupDetail(c) {
    const scored = typeof c.coe_total === 'number';
    const tier = scoreTier(c);
    const shop = shopName(c.shop_id);
    const shopLinkable = !!(c.shop_id && state.shops.find(x => x.id === c.shop_id));
    const rows = beanInfoRows(c);
    return `
        <div class="card session-cup">
            <div class="card-body">
                <div class="session-cup-head">
                    <span class="cup-code-badge">${escapeHtml(c.code)}</span>
                    <span class="session-cup-title">${escapeHtml(c.bean_name || '(未填豆名)')}</span>
                    ${scored
                        ? `<span class="session-cup-score">${c.coe_total.toFixed(1)}${tier ? ` ${tierBadgeHtml(tier, null, { tint: true })}` : ''}</span>`
                        : tierBadgeHtml(null)}
                </div>
                ${shop ? `<div class="detail-meta">${shopLinkable
                    ? `<a class="detail-meta-shop" href="#/shops/${c.shop_id}"><i class="bi bi-shop" aria-hidden="true"></i>${escapeHtml(shop)}</a>`
                    : `<span><i class="bi bi-shop" aria-hidden="true"></i>${escapeHtml(shop)}</span>`}</div>` : ''}
                ${rows.length ? `<dl class="detail-list">
                    ${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}
                </dl>` : ''}
                ${radarMarkup('session_cup', c)}
                ${renderDetailAdjustments('session_cup', c)}
                ${renderDetailDefectsNotes(c)}
            </div>
        </div>`;
}

// ─── Google Places 同步 ─────────────────────────────────────────────────────
// shops 是 Google Places 的投影，快取的內容有保存期限：
//
//   * Places 內容（name / location / lat / lng）依條款最多快取 30 天
//   * place_id 可永久保存，但 Google 建議超過 12 個月要 refresh 一次（id 會退役）
//
// 用既有的 place_id 重抓完整 Place Details 就同時解掉兩件事：內容被刷新，也驗證了
// 一次 place_id，所以不需要另一條 12 個月的檢查。
const SHOP_CONTENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// google_data_fetched_at 是由瀏覽器寫的（new Date().toISOString()），所以它是
// 「使用者的時鐘」而不是權威時間。容許小幅誤差，超過就當壞資料處理。
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

function isShopDataStale(shop, now = Date.now()) {
    if (!shop?.google_place_id) return false;   // 沒綁地點就無從刷新
    const ts = shop.google_data_fetched_at;
    if (!ts) return true;                       // 從沒抓過 = 一定要抓
    const at = new Date(ts).getTime();
    if (Number.isNaN(at)) return true;          // 壞掉的時間戳當成過期
    // 落在未來太多 = 時鐘漂移或壞資料。不能信，否則 now - at 恆為負，
    // 這一列會永遠被判定 fresh、再也不會刷新（卡死，不是暫時性問題）。
    if (at - now > CLOCK_SKEW_TOLERANCE_MS) return true;
    // >= 而非 >：條款是「最多快取 30 天」，滿 30 天當下就不該再用。
    return now - at >= SHOP_CONTENT_TTL_MS;
}

// 純資料層：抓 Google → 寫 DB → 回傳更新後的 shop。不碰任何 UI，失敗就 throw。
async function fetchShopFromGoogle(shop) {
    if (!shop.google_place_id) throw Object.assign(new Error('no place id'), { userMessage: '此店家沒有綁定 Google 地點' });
    const place = await placesDetails(shop.google_place_id);
    if (!place) throw Object.assign(new Error('place not found'), { userMessage: 'Google 查無此地點' });

    // place_id 退役時 Google 會回一個不同的 id。DB trigger 凍結 google_place_id，
    // 所以這裡不能自動改寫 —— 那等於允許偷換店家。只回報，讓人決定。
    if (place.id && place.id !== shop.google_place_id) {
        throw Object.assign(new Error('place superseded'), { userMessage: '這個 Google 地點已被取代，需要重新綁定' });
    }

    // 刻意不送 google_place_id：店家身分不可變（DB trigger 也擋）。
    return api.updateShop(shop.id, {
        name:     place.displayName || shop.name,
        location: place.formattedAddress || shop.location,
        lat: place.location?.lat ?? null,
        lng: place.location?.lng ?? null,
        google_data_fetched_at: new Date().toISOString(),
    });
}

// 手動按鈕：按了就同步，沒有確認 dialog。成功不特別通知（新資料會直接反映在
// 畫面上），只有失敗才跳 toast。
async function resyncShopFromGoogle(shop, btn) {
    const isCurrent = captureRoute();
    const restore = btn ? btn.innerHTML : null;
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="bi bi-arrow-repeat" aria-hidden="true"></i>同步中…';
    }
    try {
        await fetchShopFromGoogle(shop);
        await refreshShopsCache();
        if (isCurrent()) renderRoute();   // 重繪即是回饋：有變更就會直接看到
    } catch (err) {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = restore;
        }
        showFailureToast('同步', err);
    }
}

// 自動刷新：店家頁載入時，快取過期才跑，而且在 render 之前 await 完 ——
// 背景跑會跟「編輯店家筆記」搶 renderRoute，把使用者打到一半的內容洗掉。
// 一家店一個月最多一次，這點延遲換掉整組競態問題是划算的。
// 失敗一律吞掉：這是使用者沒要求的自動行為，離線時不該每次開頁都噴錯。
async function refreshShopIfStale(shop) {
    if (!isShopDataStale(shop) || !isGoogleMapsReady()) return shop;
    try {
        const updated = await fetchShopFromGoogle(shop);
        await refreshShopsCache();
        return updated || shop;
    } catch (err) {
        console.warn('店家自動同步失敗，改用快取資料：', err);
        return shop;
    }
}

// 平均分落在哪一級就用那一級的徽章（#64）；沒有評分過是灰色的「未評分」。
function shopAverageMarkup(avg) {
    // 先取到畫面上的一位小數再分級：82.97 顯示 83.0，就要是 83 分那一級。
    const tier = tierFromScore(avg === null ? null : Number(avg.toFixed(1)));
    return tierBadgeHtml(tier, tier ? `${tier.medal} ${avg.toFixed(1)}` : null);
}

// ─── View: shops list ───────────────────────────────────────────────────────
async function viewShopsList(root) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    root.innerHTML = `
        <div class="page-action-bar shops-action-bar">
            <input type="search" class="form-control shops-search-input" id="shops-search"
                   placeholder="搜尋店名或位置…" autocomplete="off">
            <button type="button" class="btn btn-primary" id="shops-new">
                <i class="bi bi-plus-lg me-1" aria-hidden="true"></i>搜尋 / 新增店家
            </button>
        </div>
        <div id="shops-grid" class="shops-grid">
            <div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>
        </div>`;

    // 選到既有店家 = 在找店，直接去那家店的頁面；剛建立的重繪清單，順手問要不要記一筆。
    const onShopPicked = (id, created) => {
        if (created) {
            renderRoute();
            openNewRecordPicker(created);
        } else {
            location.hash = `#/shops/${id}`;
        }
    };
    const openShopSearch = () => openShopPicker({ allowEmpty: false, onPick: onShopPicked });
    document.getElementById('shops-new').addEventListener('click', openShopSearch);

    const grid = document.getElementById('shops-grid');
    const renderGrid = (shops, stats) => {
        if (shops.length === 0) {
            grid.innerHTML = `<div class="empty-state">
                <i class="bi bi-search" aria-hidden="true"></i>沒有符合的店家
            </div>`;
            return;
        }
        grid.innerHTML = shops.map(s => {
            const st = stats.get(s.id) || { cupping: 0, tasting: 0, sessionCup: 0, avgScore: null };
            const loc = formatShopLocation(s.location);
            return `
            <a class="shop-card" href="#/shops/${s.id}">
                <div class="shop-card-header">
                    <i class="bi bi-shop shop-card-icon" aria-hidden="true"></i>
                    <span class="shop-card-name">${escapeHtml(s.name)}</span>
                    ${s.google_place_id ? '<i role="img" class="bi bi-geo-alt-fill shop-place-badge" title="已綁定 Google 地點" aria-label="已綁定 Google 地點"></i>' : ''}
                </div>
                ${loc ? `<div class="shop-card-loc">${escapeHtml(loc)}</div>` : ''}
                <div class="shop-card-stats">
                    <span title="沖煮"><i class="bi bi-cup" aria-hidden="true"></i>${st.cupping}</span>
                    <span title="品鑑"><i class="bi bi-clipboard" aria-hidden="true"></i>${st.tasting}</span>
                    <span title="杯測"><i class="bi bi-grid-3x3-gap" aria-hidden="true"></i>${st.sessionCup}</span>
                    <span title="平均分數">${shopAverageMarkup(st.avgScore)}</span>
                </div>
            </a>`;
        }).join('');
    };

    try {
        // Records are best-effort: a transient records-fetch failure must not
        // take down the whole shops list — fall back to empty stats (counts 0,
        // no average) and still render the shops.
        const [shops, records] = await Promise.all([
            api.listShops(),
            api.listRecords({ type: 'all' }).catch(() => []),
        ]);
        if (!isCurrent()) return;
        const stats = aggregateShopStats(flattenSessionCups(records));
        state.shops = shops;
        state.shopsLoaded = true;
        if (shops.length === 0) {
            grid.innerHTML = `<div class="empty-state">
                <i class="bi bi-shop" aria-hidden="true"></i>
                <p>還沒有店家</p>
                <button type="button" class="btn btn-primary btn-sm" id="shops-new-inline">
                    <i class="bi bi-plus-lg me-1" aria-hidden="true"></i>新增第一個店家
                </button>
            </div>`;
            document.getElementById('shops-new-inline')
                .addEventListener('click', openShopSearch);
            return;
        }
        renderGrid(shops, stats);

        document.getElementById('shops-search').addEventListener('input', e => {
            const q = e.target.value.trim().toLowerCase();
            const filtered = q
                ? shops.filter(s =>
                    (s.name || '').toLowerCase().includes(q) ||
                    (s.location || '').toLowerCase().includes(q))
                : shops;
            renderGrid(filtered, stats);
        });
    } catch (e) {
        console.error(e);
        if (!isCurrent()) return;
        grid.innerHTML =
            `<div class="empty-state error"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次</div>`;
    }
}

// ─── Dialog: pick record type for a shop ────────────────────────────────────
function openNewRecordPicker(shop) {
    // 店家列表新增店家後才開的話，開啟者已被重繪移除，關閉時就不還焦點。
    const opener = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop-custom';
    backdrop.innerHTML = `
        <div class="modal-shell" role="dialog" aria-modal="true" aria-labelledby="new-record-picker-title">
            <header class="modal-header">
                <h3 id="new-record-picker-title">新增記錄 — ${escapeHtml(shop.name)}</h3>
                <button type="button" class="modal-close" aria-label="關閉">
                    <i class="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </header>
            <div class="modal-body">
                <p class="new-mode-picker-hint">請先選擇記錄類型，建立後無法變更。</p>
                ${newModePickerOptions(shop.id)}
            </div>
        </div>`;
    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open-custom');
    const restoreBackground = inertBackground(backdrop);
    backdrop.querySelector('.new-mode-picker-btn')?.focus();

    const close = (restoreFocus = true) => {
        backdrop.remove();
        document.body.classList.remove('modal-open-custom');
        restoreBackground();
        if (restoreFocus && opener?.isConnected) opener.focus?.();
    };
    backdrop.querySelector('.modal-close').addEventListener('click', () => close());
    backdrop.addEventListener('click', e => {
        if (e.target === backdrop) close();
    });
    // Anchors navigate via the hash router; close the dialog so it doesn't linger.
    // 一般點擊會在本頁導頁、開啟者馬上被重繪掉，就不還焦點；Cmd / Ctrl / Shift 點擊開新分頁或
    // 新視窗，本頁不動，照常還。
    backdrop.querySelectorAll('.new-mode-picker-btn').forEach(btn =>
        btn.addEventListener('click', e => close(e.metaKey || e.ctrlKey || e.shiftKey)));
}

// ─── View: shop detail ──────────────────────────────────────────────────────
function renderShopSummaryCard(summary) {
    if (summary.counts.total === 0) {
        return `
            <div class="card">
                <div class="card-body">
                    <h3 class="card-title"><i class="bi bi-bar-chart-line" aria-hidden="true"></i>統計摘要</h3>
                    <div class="empty-state">
                        <i class="bi bi-cup-hot" aria-hidden="true"></i>
                        <p>還沒有這家店的記錄</p>
                        <button type="button" class="btn btn-primary btn-sm" id="shop-summary-cta">新增第一筆品鑑</button>
                    </div>
                </div>
            </div>`;
    }

    const { counts, avgScore, highest, lowest, lastDate, topFlavors } = summary;

    const scoreLink = (entry, label) => {
        if (!entry) return '';
        const r = entry.record;
        return `<a class="shop-summary-record" href="${recordHref(r)}">
            <span class="shop-summary-record-label">${label}</span>
            <span class="shop-summary-record-title">${escapeHtml(deriveTitle(r))}</span>
            <span class="shop-summary-record-score">${entry.score.toFixed(1)}</span>
        </a>`;
    };

    const flavorChips = topFlavors
        .map(f => `<span class="detail-flavor-chip" style="${flavorChipStyle(f.color)}">${escapeHtml(f.name)} ×${f.count}</span>`)
        .join('');

    const recordsHtml = [scoreLink(highest, '最高'), scoreLink(lowest, '最低')].join('');

    return `
        <div class="card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-bar-chart-line" aria-hidden="true"></i>統計摘要</h3>
                <div class="shop-summary-grid">
                    <div class="shop-summary-stat">
                        <span class="shop-summary-stat-num">${counts.total}</span>
                        <span class="shop-summary-stat-label">總記錄（沖煮 ${counts.cupping} / 品鑑 ${counts.tasting} / 杯測 ${counts.sessionCup}）</span>
                    </div>
                    <div class="shop-summary-stat">
                        <span class="shop-summary-stat-num">${avgScore != null ? avgScore.toFixed(1) : '—'}</span>
                        <span class="shop-summary-stat-label">平均分數</span>
                    </div>
                    <div class="shop-summary-stat">
                        <span class="shop-summary-stat-num">${lastDate ? escapeHtml(fmtDate(lastDate)) : '—'}</span>
                        <span class="shop-summary-stat-label">最近一次</span>
                    </div>
                </div>
                ${recordsHtml ? `<div class="shop-summary-records">${recordsHtml}</div>` : ''}
                ${topFlavors.length ? `
                <div class="shop-summary-flavors">
                    <span class="shop-summary-sub-label"><i class="bi bi-tags" aria-hidden="true"></i>常見風味</span>
                    <div class="detail-tag-row">${flavorChips}</div>
                </div>` : ''}
            </div>
        </div>`;
}

// ─── Shop note card (我對這家店的個人筆記 + 店家體驗) ────────────────────────
// 唯讀態。note 為 null 代表還沒建立。
function renderShopNoteCard(note) {
    const sections = renderShopNoteSections(note);
    const intro = note?.intro
        ? `<p class="shop-detail-intro">${escapeHtml(note.intro)}</p>` : '';
    const body = (intro || sections)
        ? intro + sections
        : '<div class="empty-state"><i class="bi bi-journal-plus" aria-hidden="true"></i><p>還沒有這家店的筆記</p></div>';
    return `
        <div class="card" id="shop-note-card">
            <div class="card-body">
                <h3 class="card-title">
                    <i class="bi bi-emoji-smile" aria-hidden="true"></i>我的店家筆記
                    <button type="button" class="btn btn-outline-secondary btn-sm ms-auto" id="shop-note-edit">
                        <i class="bi bi-pencil" aria-hidden="true"></i>${note ? '編輯' : '新增'}
                    </button>
                </h3>
                ${body}
            </div>
        </div>`;
}

// 編輯態的空殼。欄位值一律由 applyShopNoteToEditor 填，這裡不插值 —— 避免
// intro 由樣板填、其他欄位由 apply 填的雙頭馬車。
function renderShopNoteEditor() {
    return `
        <div class="card" id="shop-note-card">
            <div class="card-body">
                <h3 class="card-title"><i class="bi bi-emoji-smile" aria-hidden="true"></i>我的店家筆記</h3>
                <div class="mb-3">
                    <label class="form-label" for="sn-intro">介紹 / 備註</label>
                    <textarea class="form-control" id="sn-intro" rows="3"></textarea>
                </div>
                <div id="shop-note-sections"></div>
                <div class="modal-actions mt-3">
                    <button type="button" class="btn btn-outline-secondary" id="shop-note-cancel">取消</button>
                    <button type="button" class="btn btn-primary" id="shop-note-save">
                        <i class="bi bi-cloud-arrow-up me-1" aria-hidden="true"></i>儲存
                    </button>
                </div>
            </div>
        </div>`;
}

function buildShopNotePayload() {
    return {
        intro: document.getElementById('sn-intro')?.value.trim() || null,
        ambience_axes: {
            quiet_lively:  getScaleValue('quiet_lively'),
            bright_dim:    getScaleValue('bright_dim'),
            spacious_cozy: getScaleValue('spacious_cozy'),
        },
        facilities:      getChipValues('facilities'),
        space_style:     getChipValues('style')[0] || null,
        space_materials: getChipValues('materials'),
        service_ratings: {
            greeting: getScaleValue('greeting'),
            speed:    getScaleValue('speed'),
        },
        menu_food:   getChipValues('food'),
        drink_types: getChipValues('drinks'),
        ambience_notes: document.getElementById('sn-ambience-notes')?.value || null,
        style_notes:    document.getElementById('sn-style-notes')?.value || null,
        service_notes:  document.getElementById('sn-service-notes')?.value || null,
        schema_version: 1,
    };
}

function applyShopNoteToEditor(note) {
    if (!note) return;
    const introEl = document.getElementById('sn-intro');
    if (introEl) introEl.value = note.intro || '';
    const ax = note.ambience_axes || {};
    setScaleValue('quiet_lively',  ax.quiet_lively ?? null);
    setScaleValue('bright_dim',    ax.bright_dim ?? null);
    setScaleValue('spacious_cozy', ax.spacious_cozy ?? null);
    setChipValues('facilities', note.facilities || []);
    setChipValues('style',      note.space_style ? [note.space_style] : []);
    setChipValues('materials',  note.space_materials || []);
    const sr = note.service_ratings || {};
    setScaleValue('greeting', sr.greeting ?? null);
    setScaleValue('speed',    sr.speed ?? null);
    setChipValues('food',   note.menu_food || []);
    setChipValues('drinks', note.drink_types || []);

    const setNotes = (id, val) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.value = val ?? '';
        if (val) expandNotesSlot(id, { focus: false });
    };
    setNotes('sn-ambience-notes', note.ambience_notes);
    setNotes('sn-style-notes',    note.style_notes);
    setNotes('sn-service-notes',  note.service_notes);
}

// 讀不到伺服器上的筆記就改看副本，但不給編輯：拿舊的去改，存檔會蓋掉較新的。
async function loadShopNote(shopId) {
    try {
        return { note: await api.getShopNote(shopId, { fresh: true }), readOnly: false };
    } catch {
        return { note: await api.getShopNote(shopId), readOnly: true };
    }
}

// 掛載唯讀卡並接上「編輯」；編輯完存檔後重新掛回唯讀卡，不整頁重繪。
function mountShopNoteCard(host, shopId, note, { readOnly = false } = {}) {
    host.innerHTML = renderShopNoteCard(note);
    document.getElementById('shop-note-edit').hidden = readOnly;
    document.getElementById('shop-note-edit').addEventListener('click', () => {
        host.innerHTML = renderShopNoteEditor();
        initTagSections(document.getElementById('shop-note-sections'));
        applyShopNoteToEditor(note);
        document.getElementById('shop-note-cancel').addEventListener('click', () =>
            mountShopNoteCard(host, shopId, note));
        const saveBtn = document.getElementById('shop-note-save');
        saveBtn.addEventListener('click', async () => {
            saveBtn.disabled = true;
            try {
                const saved = await api.upsertShopNote(shopId, buildShopNotePayload());
                showToast('✓ 已儲存筆記');
                if (!host.isConnected) return; // 存的時候已經換頁
                mountShopNoteCard(host, shopId, saved);
            } catch (e) {
                saveBtn.disabled = false;
                showFailureToast('儲存', e);
            }
        });
    });
}

async function viewShopDetail(root, shopId) {
    if (renderAccessGate(root)) return;
    const isCurrent = captureRoute();
    root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>讀取中…</div>';
    try {
        const [fetched, allRecords, { note: shopNote, readOnly: noteReadOnly }] = await Promise.all([
            api.getShop(shopId),
            api.listRecords({ type: 'all', withEvaluations: true, shopId }),
            loadShopNote(shopId),
        ]);
        if (!isCurrent()) return;
        // 杯測場次攤成單杯：豆源店家掛在杯上，連到這家店的每一杯各算一筆。
        const records = flattenSessionCups(allRecords).filter(r => r.shop_id === shopId);
        if (!fetched) {
            root.innerHTML = `<div class="card"><div class="card-body">
                <h2 class="card-title"><i class="bi bi-exclamation-circle" aria-hidden="true"></i>找不到店家</h2>
                <a class="btn btn-primary" href="#/shops">回到店家列表</a>
            </div></div>`;
            return;
        }

        // Places 內容有 30 天快取上限；過期就在這裡補抓一次再渲染。
        const shop = await refreshShopIfStale(fetched);
        if (!isCurrent()) return;

        const mapsLink = shop.google_place_id
            ? `<a class="btn btn-outline-secondary btn-sm" target="_blank" rel="noopener noreferrer"
                  href="https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(shop.google_place_id)}">
                <i class="bi bi-geo-alt" aria-hidden="true"></i>在 Google Maps 開啟
               </a>`
            : '';

        root.innerHTML = `
            <div class="card">
                <div class="card-body">
                    <div class="shop-detail-header">
                        <h2 class="shop-detail-name"><i class="bi bi-shop" aria-hidden="true"></i>${escapeHtml(shop.name)}${shop.google_place_id ? '<i role="img" class="bi bi-geo-alt-fill shop-place-badge" title="已綁定 Google 地點" aria-label="已綁定 Google 地點"></i>' : ''}</h2>
                        <div class="shop-detail-actions">
                            <button type="button" class="btn btn-primary btn-sm" id="shop-new-record">
                                <i class="bi bi-plus-lg" aria-hidden="true"></i>新增記錄
                            </button>
                            ${mapsLink}
                            <button type="button" class="btn btn-outline-secondary btn-sm" id="shop-resync">
                                <i class="bi bi-arrow-repeat" aria-hidden="true"></i>從 Google 重新同步
                            </button>
                            <button type="button" class="btn btn-outline-danger btn-sm" id="shop-delete">
                                <i class="bi bi-trash" aria-hidden="true"></i>刪除
                            </button>
                        </div>
                    </div>
                    ${shop.location ? `<div class="shop-detail-loc"><i class="bi bi-geo-alt" aria-hidden="true"></i>${escapeHtml(shop.location)}</div>` : ''}
                </div>
            </div>

            <div id="shop-note-host"></div>

            ${renderShopSummaryCard(summarizeRecords(records))}

            <div class="card">
                <div class="card-body">
                    <h3 class="card-title">
                        <i class="bi bi-collection" aria-hidden="true"></i>相關記錄
                        <span class="text-muted small ms-auto">${records.length} 筆</span>
                    </h3>
                    <div class="records-list">
                        ${records.length === 0
                            ? `<div class="empty-state"><i class="bi bi-inbox" aria-hidden="true"></i>還沒有相關記錄</div>`
                            : records.map(r => renderRecordCard(r)).join('')}
                    </div>
                </div>
            </div>`;

        document.getElementById('shop-new-record').addEventListener('click', () => {
            openNewRecordPicker(shop);
        });
        document.getElementById('shop-summary-cta')?.addEventListener('click', () =>
            openNewRecordPicker(shop));
        // 店家的客觀欄位一律來自 Google Places，唯一的更新路徑就是重新同步。
        document.getElementById('shop-resync').addEventListener('click', e =>
            resyncShopFromGoogle(shop, e.currentTarget));
        mountShopNoteCard(document.getElementById('shop-note-host'), shopId, shopNote, { readOnly: noteReadOnly });
        document.getElementById('shop-delete').addEventListener('click', async () => {
            // 有記錄的店家刪不掉（FK 是 RESTRICT），先在這裡說清楚原因。
            if (records.length > 0) {
                showErrorToast(`「${shop.name}」還有 ${records.length} 筆記錄，請先刪掉記錄再刪店家`);
                return;
            }
            const ok = await confirmDialog({
                title: '刪除店家',
                message: `刪除店家「${shop.name}」？`,
                confirmText: '刪除',
                danger: true,
            });
            if (!ok) return;
            try {
                await api.deleteShop(shopId);
                await refreshShopsCache();
                showToast('✓ 已刪除店家');
                if (isCurrent()) navigate('/shops');
            } catch (e) {
                // 23503 = FK violation：別人的記錄還連著這家店（自己看不到別人的）。
                if (e.code === '23503') {
                    showErrorToast('這家店還有其他人的記錄連著，無法刪除');
                } else {
                    showFailureToast('刪除', e);
                }
            }
        });
    } catch (e) {
        console.error(e);
        if (!isCurrent()) return;
        root.innerHTML = `<div class="empty-state error">
            <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>讀取失敗，請重新整理再試一次
        </div>`;
    }
}

// ─── Init ────────────────────────────────────────────────────────────────────
// 清掉很早以前的草稿 key；現在的暫存用 DRAFT_PREFIX。
function purgeLegacyDrafts() {
    try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith('coffee-review:draft:')) keys.push(key);
        }
        keys.forEach(key => localStorage.removeItem(key));
    } catch { /* localStorage 不可用 → 略過 */ }
}

document.addEventListener('DOMContentLoaded', async () => {
    purgeLegacyDrafts();
    ensureToastNode();
    if (!location.hash) location.hash = '#/records';
    const root = document.getElementById('app');
    if (root) root.innerHTML = '<div class="empty-state"><i class="bi bi-hourglass-split" aria-hidden="true"></i>載入中…</div>';
    // 等知道是誰才畫第一頁，否則已登入的人會先看到「請先登入」。
    warmBoot();
    await initAuth();
    authBootstrapped = true;
    // 在 auth 就緒後才掛 hashchange，避免 bootstrap 期間的 hash 設定觸發一次半成品 render。
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onLeaveLinkClick, true);
    document.addEventListener('click', onCollapseToggleClick);
    // iOS 可能直接關掉背景的 PWA：切到背景時先把 ② 評分到一半的內容暫存起來。
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') autosaveSession({ keepalive: true });
        if (document.visibilityState === 'hidden') saveFormDraft();
    });
    // eslint-disable-next-line local/guard-after-await -- 開機後的第一次繪製
    renderRoute();
    bootRequests.clear(); // 第一頁沒用到的就丟掉，免得之後拿到舊資料
    scheduleOfflineRefresh(3000);
    window.addEventListener('online', onBackOnline);
});
