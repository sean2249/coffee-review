import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

// Advanced records-list filtering (app.js): hydrate from hash query, serialize
// back, multi-tier filtering, and the tasting visit_date/created_at date
// fallback. These lock the deep-link + list-narrowing behaviour so future
// changes can't silently drift them.
let win;

beforeEach(async () => {
    ({ window: win } = await loadApp());
});

// vitest.config.ts 把這組測試固定在台灣時區：在 UTC 的 CI 上這種錯看不出來。
it('台灣早上 8 點前存的，日期是當天，不是 UTC 的前一天', () => {
    const r = { _type: 'cupping', created_at: '2026-10-31T23:30:00.000Z' }; // 台灣 11/1 07:30
    expect(win.recordDateStr(r)).toBe('2026-11-01');
    expect(win.fmtDate(r.created_at)).toBe('2026/11/01');
    win.hydrateFilterFromQuery({ from: '2026-11-01', to: '2026-11-01' });
    expect(win.applyAdvancedFilters([r])).toHaveLength(1);
});

describe('hydrateFilterFromQuery → syncFilterToHash', () => {
    it('parses every dimension out of the query object', () => {
        win.hydrateFilterFromQuery({
            type: 'cupping', q: '啡藏', tier: 'recommend,godly',
            from: '2026-06-01', to: '2026-06-30',
        });
        // syncFilterToHash is the observable for the (module-private) state.
        win.syncFilterToHash();
        const hash = decodeURIComponent(win.location.hash);
        expect(hash).toBe('#/records?type=cupping&q=啡藏&tier=recommend,godly&from=2026-06-01&to=2026-06-30');
    });

    it('defaults missing keys and ignores an invalid type', () => {
        win.hydrateFilterFromQuery({ type: 'bogus' });
        win.syncFilterToHash();
        // type 'bogus' falls back to 'all' (omitted), everything else empty.
        expect(win.location.hash).toBe('#/records');
        expect(win.advancedFilterCount()).toBe(0);
    });

    it('round-trips the empty query to a bare #/records', () => {
        win.hydrateFilterFromQuery({});
        win.syncFilterToHash();
        expect(win.location.hash).toBe('#/records');
    });
});

describe('advancedFilterCount', () => {
    it('counts each selected tier plus the date range as one', () => {
        win.hydrateFilterFromQuery({ tier: 'recommend,amazing,godly', from: '2026-06-01' });
        expect(win.advancedFilterCount()).toBe(4); // 3 tiers + 1 date
    });

    it('counts a from-only date range as one', () => {
        win.hydrateFilterFromQuery({ to: '2026-06-30' });
        expect(win.advancedFilterCount()).toBe(1);
    });
});

describe('applyAdvancedFilters — tiers', () => {
    const rows = [
        { id: 'a', _type: 'cupping', coe_total: 87, created_at: '2026-06-10T00:00:00Z' },
        { id: 'b', _type: 'cupping', coe_total: 81, created_at: '2026-06-10T00:00:00Z' },
        { id: 'c', _type: 'tasting', coe_total: 95, visit_date: '2026-06-10', created_at: '2026-06-11T00:00:00Z' },
    ];

    it('keeps only rows whose tier is in a multi-select', () => {
        win.hydrateFilterFromQuery({ tier: 'b,ss' });
        expect(win.applyAdvancedFilters(rows).map(r => r.id)).toEqual(['a', 'c']);
    });

    it('returns all rows when no tier is selected', () => {
        win.hydrateFilterFromQuery({});
        expect(win.applyAdvancedFilters(rows)).toHaveLength(3);
    });
});

describe('recordDateStr — visit_date / created_at fallback', () => {
    it('uses created_at for cupping', () => {
        expect(win.recordDateStr({ _type: 'cupping', created_at: '2026-06-07T09:00:00Z' })).toBe('2026-06-07');
    });

    it('prefers visit_date for tasting', () => {
        expect(win.recordDateStr({ _type: 'tasting', visit_date: '2026-06-03', created_at: '2026-06-09T00:00:00Z' })).toBe('2026-06-03');
    });

    it('falls back to created_at for tasting without visit_date', () => {
        expect(win.recordDateStr({ _type: 'tasting', visit_date: null, created_at: '2026-06-09T12:00:00Z' })).toBe('2026-06-09');
    });
});

describe('applyAdvancedFilters — date range', () => {
    const rows = [
        { id: 'cup', _type: 'cupping', created_at: '2026-06-02T00:00:00Z' },
        { id: 'tasting-visit', _type: 'tasting', visit_date: '2026-06-04', created_at: '2026-06-20T00:00:00Z' },
        { id: 'tasting-fallback', _type: 'tasting', visit_date: null, created_at: '2026-06-25T00:00:00Z' },
    ];

    it('filters tasting on visit_date, not created_at', () => {
        win.hydrateFilterFromQuery({ from: '2026-06-01', to: '2026-06-05' });
        // tasting-visit (visit_date 06-04) is in range even though created_at (06-20) is not.
        expect(win.applyAdvancedFilters(rows).map(r => r.id)).toEqual(['cup', 'tasting-visit']);
    });

    it('falls back to created_at for tasting without visit_date', () => {
        win.hydrateFilterFromQuery({ from: '2026-06-21', to: '2026-06-30' });
        expect(win.applyAdvancedFilters(rows).map(r => r.id)).toEqual(['tasting-fallback']);
    });
});

describe('杯測場次（session）', () => {
    const session = {
        id: 's1', _type: 'session', session_date: '2026-06-15', created_at: '2026-06-20T00:00:00Z',
        cups: [
            { id: 'k1', code: 'A', shop_id: 'shop-a', coe_total: 82 },
            { id: 'k2', code: 'B', shop_id: 'shop-b', coe_total: 92 },
            { id: 'k3', code: 'C', shop_id: null, coe_tier_id: null, coe_total: null },
        ],
    };
    const cupping = { id: 'c1', _type: 'cupping', shop_id: 'shop-a', coe_total: 87, created_at: '2026-06-02T00:00:00Z' };

    it('round-trips type=session through the hash', () => {
        win.hydrateFilterFromQuery({ type: 'session' });
        win.syncFilterToHash();
        expect(win.location.hash).toBe('#/records?type=session');
    });

    it('matches a tier when any cup has it', () => {
        win.hydrateFilterFromQuery({ tier: 's' });
        expect(win.applyAdvancedFilters([session, cupping]).map(r => r.id)).toEqual(['s1']);
        win.hydrateFilterFromQuery({ tier: 'a' });
        expect(win.applyAdvancedFilters([session, cupping])).toEqual([]);
    });

    it('matches the shop keyword when any cup links to a matching shop', () => {
        win.eval(`state.shops = [
            { id: 'shop-a', name: '甲咖啡' },
            { id: 'shop-b', name: '乙烘豆' },
        ]; state.shopsLoaded = true;`);
        win.hydrateFilterFromQuery({ q: '乙' });
        expect(win.applyAdvancedFilters([session, cupping]).map(r => r.id)).toEqual(['s1']);
        win.hydrateFilterFromQuery({ q: '甲' });
        expect(win.applyAdvancedFilters([session, cupping]).map(r => r.id)).toEqual(['s1', 'c1']);
    });

    it('dates a session by session_date, falling back to created_at', () => {
        expect(win.recordDateStr(session)).toBe('2026-06-15');
        expect(win.recordDateStr({ ...session, session_date: null })).toBe('2026-06-20');
        win.hydrateFilterFromQuery({ from: '2026-06-10', to: '2026-06-16' });
        expect(win.applyAdvancedFilters([session, cupping]).map(r => r.id)).toEqual(['s1']);
    });
});
