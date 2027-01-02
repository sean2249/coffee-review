import { test, expect } from '@playwright/test';
import { seedAll } from './helpers.js';

const openShare = async (page, path) => {
    await page.goto(`/#/${path}`);
    await page.locator('#detail-share').click();
    await expect(page.locator('#share-go')).toBeEnabled();
};
// 預覽圖某一塊裡，不是底色的像素比例
const inked = (page, [x, y, w, h]) => page.locator('.share-preview').evaluate((img, box) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.naturalWidth, img.naturalHeight];
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(...box);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 246) + Math.abs(data[i + 1] - 247) + Math.abs(data[i + 2] - 248) > 24) n += 1;
    return n / (data.length / 4);
}, [x, y, w, h]);
const TITLE = [84, 140, 500, 90], RADAR = [290, 470, 500, 500], FLAVORS = [84, 1070, 912, 62], NOTE = [84, 1160, 912, 60];

test('分享：先看預覽，標題、雷達圖、風味都有畫；備註勾了才放；下載 1080×1350 的 PNG', async ({ page, request }) => {
    const ids = await seedAll(request);
    await page.addInitScript(() => { navigator.canShare = undefined; });
    await openShare(page, `cupping/${ids.cupping}`);
    for (const box of [TITLE, RADAR, FLAVORS]) expect(await inked(page, box)).toBeGreaterThan(0.05);
    expect(await inked(page, NOTE)).toBe(0);
    await page.getByLabel('放上備註').check();
    await expect.poll(() => inked(page, NOTE)).toBeGreaterThan(0.01);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下載圖片' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^coffee-review-\d{4}-\d\d-\d\d\.png$/);
    const chunks = [];
    for await (const c of await download.createReadStream()) chunks.push(c);
    const png = Buffer.concat(chunks);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
    if (process.env.CARD_OUT) await download.saveAs(process.env.CARD_OUT);
    await page.keyboard.press('Escape');
    await expect(page.locator('#detail-share')).toBeFocused();
});

test('沒有雷達圖的舊紀錄：分數放大在中間，不留空白；沒有 roundRect 的瀏覽器也做得出來', async ({ page, request }) => {
    await page.addInitScript(() => { delete CanvasRenderingContext2D.prototype.roundRect; });
    const res = await request.post('/api/records/cupping', { data: { bean_name: '舊豆', bean_type: 'single', coe_total: 84, evaluations: {}, observation: {}, schema_version: 3 } });
    await openShare(page, `cupping/${(await res.json()).id}`);
    expect(await inked(page, [240, 560, 600, 230])).toBeGreaterThan(0.1);
});

test('系統分享：使用者取消就什麼都不做；系統不准就改成下載', async ({ page, request }) => {
    const ids = await seedAll(request);
    await page.addInitScript(() => {
        navigator.canShare = () => true;
        navigator.share = async d => { window.shared = d.files[0].type; throw new DOMException('no', window.shareError); };
    });
    await openShare(page, `tasting/${ids.tasting}`);
    const downloads = [];
    page.on('download', d => downloads.push(d));
    await page.evaluate(() => { window.shareError = 'AbortError'; });
    await page.locator('#share-go').click();
    await expect.poll(() => page.evaluate(() => window.shared)).toBe('image/png');
    expect(downloads).toHaveLength(0);
    await page.evaluate(() => { window.shareError = 'NotAllowedError'; });
    await page.locator('#share-go').click();
    await expect.poll(() => downloads.length).toBe(1);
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
