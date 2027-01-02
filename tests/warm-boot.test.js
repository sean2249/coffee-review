import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

let win, seen;
beforeEach(async () => {
    ({ window: win } = await loadApp());
    seen = [];
    win.fetch = async path => {
        seen.push(path);
        return { ok: true, status: 200, type: 'basic', json: async () => [path] };
    };
});

describe('開頁時提早抓第一頁的資料', () => {
    it('記錄列表：店家與記錄都先送出，之後同一個路徑不重抓，再下一次才重抓', async () => {
        win.location.hash = '#/records?type=tasting';
        win.warmBoot();
        expect(seen).toEqual(['/api/shops', '/api/records?type=tasting']);
        expect(await win.apiFetch('/api/records?type=tasting')).toEqual(['/api/records?type=tasting']);
        expect(seen).toHaveLength(2);
        await win.apiFetch('/api/records?type=tasting');
        expect(seen).toHaveLength(3);
    });

    it('有搜尋字時列表要帶別的參數，不先抓錯的那份', () => {
        win.location.hash = '#/records?q=x';
        win.warmBoot();
        expect(seen).toEqual(['/api/shops']);
    });

    it('單一店家頁用不到整份店家清單', () => {
        win.location.hash = '#/shops/a';
        win.warmBoot();
        expect(seen).toEqual([]);
    });

    it('設定頁不需要這些資料', () => {
        win.location.hash = '#/me';
        win.warmBoot();
        expect(seen).toEqual([]);
    });
});
