import { test, expect } from '@playwright/test';
import { seedAll, createCupping, noHorizontalScroll } from './helpers.js';

test('列表選兩筆比較；杯測不能選；離開列表後點卡片恢復正常', async ({ page, request }) => {
    await seedAll(request);
    await createCupping(request, '比較用', 90);
    await page.goto('/#/records');
    const card = text => page.locator('.record-card', { hasText: text }).first();
    await expect(card('比較用')).toBeVisible();
    await page.getByRole('button', { name: '比較', exact: true }).click();
    await card('測試杯測').click();
    await expect(page.locator('#toastMsg')).toContainText('只比較沖煮和品鑑');
    await card('比較用').click();
    await expect(page.locator('#compare-hint')).toContainText('1 / 2');
    await expect(card('比較用')).toHaveClass(/is-picked/);
    await card('測試 耶加雪菲').click();
    await expect(page.locator('.compare-table')).toBeVisible();
    await expect(page.locator('.compare-radar')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
    await page.goBack();
    await card('比較用').click();
    await expect(page.locator('.detail-title')).toHaveText('比較用');
});

test('app 被關掉：打到一半的沖煮下次可以接著填；存檔後就沒有了', async ({ page }) => {
    await page.goto('/#/new/cupping');
    await page.locator('.bean-type-chip[data-bean-type="single"]').first().click();
    await page.locator('#f-cupping-bean').fill('打到一半');
    await page.locator('[data-adjust-key="flavor"] [data-adjust="plus"]').click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('coffee-review:unsaved:cupping'))).toContain('0.5');
    page.on('dialog', d => d.accept());
    await page.goto('about:blank');
    await page.goto('/#/new/tasting');
    await expect(page.locator('#f-item_ordered')).toBeAttached();
    await expect(page.locator('.draft-offer')).toHaveCount(0); // 品鑑和沖煮分開
    await page.goto('/#/new/cupping');
    await page.getByRole('button', { name: '接著填' }).click();
    await expect(page.locator('#f-cupping-bean')).toHaveValue('打到一半');
    await expect(page.locator('#scoreBar')).toContainText('1/8');
    for (const k of ['aroma', 'cleanness', 'acidity', 'sweetness', 'mouthfeel', 'aftertaste', 'balance']) {
        await page.locator(`[data-adjust-key="${k}"] [data-adjust="zero"]`).click();
    }
    await page.locator('.record-form button[type="submit"]:visible').first().click();
    await expect(page.locator('.detail-title')).toHaveText('打到一半');
    await page.goto('/#/new/cupping');
    await expect(page.locator('#f-shop-trigger')).toContainText('不指定');
    await expect(page.locator('.draft-offer')).toHaveCount(0);
});

test('還沒回答要不要接著填：打新的不會蓋掉舊的，要換掉時會先問', async ({ page, request }) => {
    const { cupping } = await seedAll(request);
    const KEY = 'coffee-review:unsaved:cupping';
    await page.goto('/#/new/cupping');
    await expect(page.locator('#f-shop-trigger')).toContainText('不指定');
    await page.locator('.bean-type-chip[data-bean-type="single"]').first().click();
    await page.locator('#f-cupping-bean').fill('舊的草稿');
    await expect.poll(() => page.evaluate(k => localStorage.getItem(k), KEY)).toContain('舊的草稿');
    page.once('dialog', d => d.accept());
    await page.goto('about:blank');
    await page.goto(`/#/new/cupping?from=${cupping}`); // 從「再沖」進來也會問
    await expect(page.locator('.draft-offer')).toBeVisible();
    await page.locator('#f-cupping-bean').fill('新打的');
    await page.waitForTimeout(700);
    expect(await page.evaluate(k => localStorage.getItem(k), KEY)).toContain('舊的草稿');
    await page.getByRole('button', { name: '接著填' }).click();
    await page.getByRole('button', { name: '換掉' }).click();
    await expect(page.locator('#f-cupping-bean')).toHaveValue('舊的草稿');
    // 「再沖」帶進來的產地不能留在草稿裡
    await expect(page.locator('#f-origin')).toHaveValue('');
    await expect(page.locator('.draft-offer')).toHaveCount(0);
});

test('店家清單還沒讀完就開始打字：離開一樣會問', async ({ page }) => {
    let release;
    const held = new Promise(r => { release = r; });
    await page.route('**/api/shops', async route => { await held; await route.continue(); });
    await page.goto('/#/new/cupping');
    await page.locator('.bean-type-chip[data-bean-type="single"]').first().click();
    await page.locator('#f-cupping-bean').fill('很早就打');
    release();
    await expect(page.locator('#f-shop-trigger')).toContainText('不指定');
    await page.locator('.tabbar-btn[data-route="/records"]').click();
    await expect(page.getByRole('dialog', { name: '離開表單' })).toBeVisible();
});

test('自己選擇離開：暫存也丟掉', async ({ page }) => {
    await page.goto('/#/new/cupping');
    await expect(page.locator('#f-shop-trigger')).toContainText('不指定');
    await page.locator('#f-cupping-bean').evaluate(el => { el.value = '不要了'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('coffee-review:unsaved:cupping'))).toContain('不要了');
    await page.locator('.tabbar-btn[data-route="/records"]').click();
    await page.getByRole('button', { name: '離開' }).click();
    await expect(page.getByRole('group', { name: '記錄類型' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('coffee-review:unsaved:cupping'))).toBeNull();
});
