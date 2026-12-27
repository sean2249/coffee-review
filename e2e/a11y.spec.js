import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedAll } from './helpers.js';

// 每一頁、每一種對話框都過 axe 的 WCAG 2.1 A / AA 與 best-practice。顏色對比在 theme.spec.js（兩種主題都掃）。
test.describe.configure({ timeout: 120_000 });

test('各頁與對話框沒有無障礙問題', async ({ page, request }) => {
    const ids = await seedAll(request);
    const problems = [];
    const scan = async name => {
        const { violations } = await new AxeBuilder({ page }).disableRules(['color-contrast']).analyze();
        for (const v of violations) problems.push(`${name} · ${v.id} · ${v.nodes.length} · ${v.nodes[0].target.join(' ')}`);
    };
    const open = async hash => {
        await page.goto(`/#/${hash}`);
        await expect(page.locator('#app').getByText(/讀取中|載入中/)).toHaveCount(0);
    };
    for (const [name, hash] of Object.entries({
        列表: 'records', 新增: 'new', 沖煮表單: 'new/cupping', 品鑑表單: 'new/tasting', 杯測表單: 'new/session',
        沖煮詳情: `cupping/${ids.cupping}`, 品鑑詳情: `tasting/${ids.tasting}`, 杯測詳情: `session/${ids.session}`,
        杯測編輯: `session/${ids.session}/edit`, 比較: `compare/cupping-${ids.cupping}/tasting-${ids.tasting}`,
        店家: 'shops', 店家頁: 'shops/e2e-shop', 計劃: 'plans', 計劃詳情: 'plans/builtin-hoffmann-1-cup',
        計時: 'plans/builtin-hoffmann-1-cup/brew', 計劃編輯: 'plans/new', 豆子: 'beans', 練習: 'cards', 數據: 'stats', 設定: 'me', 找不到: 'nope',
    })) {
        await open(hash);
        await scan(name);
    }
    const dialogs = [
        ['篩選', 'records', '#filter-adv-btn'], ['選店家', 'new/cupping', '#f-shop-trigger'],
        ['分享', `cupping/${ids.cupping}`, '#detail-share'], ['店家新增記錄', 'shops/e2e-shop', '#shop-new-record'],
        ['店家筆記', 'shops/e2e-shop', '#shop-note-edit'],
    ];
    for (const [name, hash, button] of dialogs) {
        await open('nope');
        await open(hash);
        await page.locator(button).click();
        await page.waitForTimeout(300);
        await scan(name);
    }
    expect(problems).toEqual([]);
});
