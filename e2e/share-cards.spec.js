import { test, expect } from '@playwright/test';
import { seedAll } from './helpers.js';

test('詳情頁：雷達圖，分享按鈕下載 1080×1350 的 PNG', async ({ page, request }) => {
    const ids = await seedAll(request);
    await page.goto(`/#/cupping/${ids.cupping}`);
    await expect(page.locator('.radar')).toBeVisible();
    await page.evaluate(() => { navigator.canShare = () => false; });
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#detail-share').click()]);
    expect(download.suggestedFilename()).toMatch(/^coffee-review-\d{4}-\d\d-\d\d\.png$/);
    const chunks = [];
    for await (const c of await download.createReadStream()) chunks.push(c);
    const png = Buffer.concat(chunks);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
    if (process.env.CARD_OUT) await download.saveAs(process.env.CARD_OUT);
    await expect(page.locator('#detail-share')).toBeEnabled();
});

test('能分享檔案的裝置走系統分享，取消不算失敗', async ({ page, request }) => {
    const ids = await seedAll(request);
    await page.goto(`/#/tasting/${ids.tasting}`);
    await page.evaluate(() => {
        navigator.canShare = () => true;
        navigator.share = async d => { window.shared = d.files[0].type; throw new DOMException('cancel', 'AbortError'); };
    });
    await page.locator('#detail-share').click();
    await expect.poll(() => page.evaluate(() => window.shared)).toBe('image/png');
    await expect(page.locator('#detail-share')).toBeEnabled();
    await expect(page.locator('#toastMsg')).not.toHaveClass(/show/);
});

test('風味練習：從設定進入，翻面、自評、進度往前', async ({ page }) => {
    await page.goto('/#/me');
    await page.getByRole('link', { name: '風味練習' }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('0 / 10');
    await page.locator('#card-flip').click();
    await page.getByRole('button', { name: '記得', exact: true }).click();
    await expect(page.locator('.flashcard-count')).toHaveText('1 / 10');
    await expect(page.locator('#card-flip')).toBeFocused();
});
