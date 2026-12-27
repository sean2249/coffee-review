import { test, expect } from '@playwright/test';

test('不連外部網站也畫得出來：樣式、圖示、卡片收合', async ({ page }) => {
    const outside = [];
    await page.route(url => url.hostname !== 'localhost', route => { outside.push(route.request().url()); return route.abort(); });
    await page.goto('/#/new/cupping');
    const toggle = page.locator('[data-collapse-toggle="brewingParams"]');
    const body = page.locator('#brewingParams');
    await expect(body).toBeHidden();
    await toggle.click();
    await expect(body).toBeVisible();
    await toggle.click();
    await expect(body).toBeHidden();
    expect(await page.locator('.card').first().evaluate(el => getComputedStyle(el).display)).toBe('flex');
    expect(await page.evaluate(() => document.fonts.check('16px bootstrap-icons', '\uf52a'))).toBe(true);
    expect(outside).toEqual([]);
});
