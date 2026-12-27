import { test, expect } from '@playwright/test';
import { seedAll, noHorizontalScroll } from './helpers.js';

test('照內建計劃沖：計時、換步驟、記下這一杯帶入計劃與實際時間', async ({ page }) => {
    await page.clock.install();
    await page.goto('/#/plans/builtin-hoffmann-1-cup');
    await page.getByRole('link', { name: '開始沖煮' }).click();
    await expect(page.locator('.brew-timer-step')).toHaveText('悶蒸，注到 50 g');
    await page.getByRole('button', { name: '開始' }).click();
    await page.clock.runFor(46_000);
    await expect(page.locator('#brew-clock')).toHaveText('0:46');
    await expect(page.locator('.brew-timer-step')).toHaveText('注到 100 g');
    await page.clock.runFor(150_000);
    await expect(page.locator('.brew-timer-step')).toHaveText('完成');
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.getByRole('button', { name: '滴完了，停止' }).click();
    await page.locator('#brew-done').click();
    await expect(page.locator('.brew-plan-summary-name')).toHaveText('James Hoffmann 1 杯 V60');
    await expect(page.locator('#f-notes')).toHaveValue('實際 3:16（計劃 3:00）');
});

test('再沖一次：帶入豆子與參數，評分空白', async ({ page, request }) => {
    const ids = await seedAll(request);
    await page.goto(`/#/cupping/${ids.cupping}`);
    await page.getByRole('link', { name: '再沖' }).click();
    await expect(page.locator('#f-cupping-bean')).toHaveValue('測試 耶加雪菲');
    await expect(page.locator('#f-origin')).toHaveValue('衣索比亞');
    await expect(page.locator('#f-method')).toHaveValue('V60');
    await expect(page.locator('#f-notes')).toHaveValue('');
    await expect(page.locator('#scoreBar')).toContainText('未評分 · 0/8');
    // 只是帶入、還沒改：離開不該問
    await page.locator('.tabbar-btn[data-route="/records"]').click();
    await expect(page.getByRole('group', { name: '記錄類型' })).toBeVisible();
});

test('再沖的資料很慢才回來：這段時間改開空白表單，不會被蓋掉', async ({ page, request }) => {
    const ids = await seedAll(request);
    let release;
    const held = new Promise(r => { release = r; });
    await page.route(`**/api/records/cupping/${ids.cupping}`, async route => { await held; await route.continue(); });
    const asked = page.waitForRequest(`**/api/records/cupping/${ids.cupping}`);
    await page.goto(`/#/new/cupping?from=${ids.cupping}`);
    await asked;
    await page.evaluate(() => { location.hash = '#/new/cupping'; });
    await page.locator('.bean-type-chip[data-bean-type="single"]').first().click();
    await page.locator('#f-cupping-bean').fill('我自己打的');
    const done = page.waitForResponse(`**/api/records/cupping/${ids.cupping}`);
    release();
    await done;
    await page.waitForTimeout(300);
    await expect(page.locator('#f-cupping-bean')).toHaveValue('我自己打的');
});

test('豆子頁：從記錄點進去，看得到參數與分數', async ({ page, request }) => {
    const ids = await seedAll(request);
    await seedAll(request);
    await page.goto(`/#/cupping/${ids.cupping}`);
    await page.getByRole('link', { name: '看這支豆的所有記錄' }).click();
    await expect(page.locator('.bp-title')).toHaveText('測試 耶加雪菲');
    await expect(page.locator('.bean-brews tbody tr').first()).toContainText('2:30');
    expect(await noHorizontalScroll(page)).toBe(true);
});

test('匯出 CSV 與 JSON', async ({ page, request }) => {
    await seedAll(request);
    await page.goto('/#/me');
    for (const [label, start] of [['CSV', '\ufeff類型,日期,店家'], ['JSON', '{']]) {
        const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()]);
        const chunks = [];
        for await (const c of await d.createReadStream()) chunks.push(c);
        const text = Buffer.concat(chunks).toString('utf8');
        expect(text.startsWith(start)).toBe(true);
        expect(text).toContain('測試 耶加雪菲');
    }
});
