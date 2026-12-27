import { test, expect } from '@playwright/test';

test('開頁：列表和身分同時抓、各只抓一次；之後再進來會重抓', async ({ page }) => {
    const seen = [];
    let releaseMe;
    const meHeld = new Promise(r => { releaseMe = r; });
    page.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) seen.push(u.pathname); });
    await page.route('**/api/me', async route => { await meHeld; await route.continue(); });
    await page.goto('/#/records');
    await expect.poll(() => seen.toSorted()).toEqual(['/api/me', '/api/records', '/api/shops']);
    releaseMe();
    await expect(page.locator('#records-list .bi-hourglass-split')).toHaveCount(0);
    expect(seen).toHaveLength(3);
    await page.evaluate(() => { location.hash = '#/me'; });
    await expect(page.locator('#account-signout')).toBeVisible();
    await page.evaluate(() => { location.hash = '#/records'; });
    await expect.poll(() => seen.filter(p => p === '/api/records').length).toBe(2);
});
