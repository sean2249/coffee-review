import { test, expect } from '@playwright/test';
import { noHorizontalScroll } from './helpers.js';

// 沖煮計劃編輯：每一步的秒數、本次 g、⚙ 要留在卡片裡（320px 時換行，不往右撐出去）。
test('沖煮計劃的步驟列不超出卡片', async ({ page }) => {
    await page.goto('/#/plans/new');
    await page.locator('#bp-steps-toggle').click();
    await page.getByRole('button', { name: '注水' }).click();
    const card = await page.locator('#bp-steps').evaluate(el => el.closest('.bp-card').getBoundingClientRect());
    const rows = page.locator('.bp-step-main');
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) {
        const r = await row.evaluate(el => ({ fits: el.scrollWidth <= el.clientWidth, right: el.getBoundingClientRect().right }));
        expect(r.fits).toBe(true);
        expect(r.right).toBeLessThanOrEqual(card.right);
        await expect(row.getByRole('button', { name: '這一步的設定' })).toBeInViewport();
    }
    expect(await noHorizontalScroll(page)).toBe(true);
});
