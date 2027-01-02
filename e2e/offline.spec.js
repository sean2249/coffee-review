import { test, expect } from '@playwright/test';
import { seedAll } from './helpers.js';

test('斷線後重新開啟：列表與單筆都看得到，標明離線；登出後副本就沒了', async ({ page, request, context }) => {
    const ids = await seedAll(request);
    await page.goto('/?sw=1#/records');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(async () => !!(await (await caches.open('coffee-offline')).match('/offline-copy'))), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.reload();
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('#offline-bar')).toContainText('目前離線');
    await expect(page.locator('.record-card').first()).toBeVisible();
    for (const hash of [`cupping/${ids.cupping}`, `session/${ids.session}`, 'shops/e2e-shop', 'stats', 'beans']) {
        await page.evaluate(h => { location.hash = `#/${h}`; }, hash);
        await expect(page.locator('#app .error, #app .bi-hourglass-split')).toHaveCount(0);
        await expect(page.locator('#app')).toContainText(/測試|記錄過的店家/);
    }
    await context.setOffline(false);
    await expect(page.locator('#offline-bar')).toHaveCount(0);
    await page.route('**/cdn-cgi/access/logout', r => r.fulfill({ body: 'bye' }));
    await page.evaluate(() => { location.hash = '#/me'; });
    await page.locator('#account-signout').click();
    await page.waitForURL('**/cdn-cgi/access/logout');
    expect(await page.evaluate(() => caches.has('coffee-offline'))).toBe(false);
});

test('找附近的店：依距離排', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 25.04, longitude: 121.5 });
    // 假店家沒有座標：讓 API 回兩家有座標的，遠的排前面
    await page.route('**/api/shops', r => r.fulfill({ json: [
        { id: 'far', name: '測試咖啡 遠', lat: 25.1, lng: 121.6 }, { id: 'near', name: '測試咖啡 近', lat: 25.041, lng: 121.5 }] }));
    await page.goto('/#/new/cupping');
    await expect(page.locator('#f-shop-trigger')).toContainText('不指定'); // 店家清單讀完了
    await page.locator('#f-shop-trigger').click();
    await page.getByRole('button', { name: '找附近的店' }).click();
    await expect(page.locator('.shop-picker-near')).toBeEnabled();
    await expect(page.locator('.shop-picker-list-item').nth(1)).toContainText('測試咖啡 近');
    await expect(page.locator('.shop-picker-list-item').last()).toContainText('測試咖啡 遠');
    await expect(page.locator('.shop-picker-distance').first()).toContainText('公尺');
});
