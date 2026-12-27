import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedAll } from './helpers.js';

// 深色主題（#33）：兩種主題每一頁的文字對比都要過 WCAG AA，而且真的有換色。
test.describe.configure({ timeout: 90_000 });

for (const scheme of ['light', 'dark']) test(`${scheme}：各頁文字對比都過 AA`, async ({ page, request }) => {
    const ids = await seedAll(request);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const problems = [];
    // 顏色漸變到一半時掃到會誤判
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        document.head.append(Object.assign(document.createElement('style'), { textContent: '*{transition:none!important}' }));
    }));
    for (const hash of ['records', 'new', 'new/cupping', 'new/tasting', 'new/session', `cupping/${ids.cupping}`,
        `tasting/${ids.tasting}`, `session/${ids.session}`, `session/${ids.session}/edit`, 'shops', 'shops/e2e-shop',
        'plans', 'plans/builtin-hoffmann-ultimate-v60', 'plans/new', 'plans/builtin-hoffmann-1-cup/brew', 'beans', 'cards', 'stats', 'me']) {
        await page.goto(`/#/${hash}`);
        await expect(page.locator('#app .bi-hourglass-split:not(.bp-node *)').filter({ visible: true })).toHaveCount(0);
        if (hash === 'new/cupping') await page.locator('.adjust-expand').nth(1).click();
        if (hash === 'plans/new') {
            await page.locator('#bp-gear-toggle').click();
            await page.locator('#bp-steps-toggle').click();
        }
        const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
        for (const v of violations) {
            for (const n of v.nodes) problems.push(`${hash.slice(0, 14)} ${n.target.join(' ')} ${n.any[0]?.message.match(/of ([\d.]+) .*?color: (#\w+).*?color: (#\w+)/)?.slice(1).join(' ')}`);
        }
    }
    expect(problems).toEqual([]);
});

test('設定頁切換主題：立刻換色，重新整理還在；自動跟著系統', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#/me');
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const light = await bg();
    await page.getByRole('button', { name: '深色' }).click();
    expect(await bg()).not.toBe(light);
    await page.reload();
    await expect(page.getByRole('button', { name: '深色' })).toHaveAttribute('aria-pressed', 'true');
    expect(await bg()).not.toBe(light);
    await page.getByRole('button', { name: '自動' }).click();
    expect(await bg()).toBe(light);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(bg).not.toBe(light);
});
