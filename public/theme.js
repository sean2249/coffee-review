// 深淺主題。放在 <head>、樣式之前載入：先決定主題再畫，才不會閃一下白。
// 偏好存在這台裝置；'auto' 跟著系統，系統切換時畫面也跟著變。
(() => {
    const KEY = 'coffee-review:theme';
    const PREFS = ['auto', 'light', 'dark'];
    const BAR = { light: '#0e4d4d', dark: '#111315' };
    const system = window.matchMedia?.('(prefers-color-scheme: dark)');

    // 讀不到（無痕、被封鎖）或存了別的值，一律當自動。
    function get() {
        try {
            const v = localStorage.getItem(KEY);
            return PREFS.includes(v) ? v : 'auto';
        } catch {
            return 'auto';
        }
    }

    let pref = get();

    function apply() {
        const theme = pref === 'auto' ? (system?.matches ? 'dark' : 'light') : pref;
        document.documentElement.dataset.theme = theme;
        document.documentElement.dataset.bsTheme = theme; // Bootstrap 的表單、清單
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[theme]);
    }

    function set(next) {
        pref = PREFS.includes(next) ? next : 'auto';
        try {
            localStorage.setItem(KEY, pref);
        } catch { /* 存不了就只在這次有效 */ }
        apply();
    }

    system?.addEventListener?.('change', () => { if (pref === 'auto') apply(); });
    apply();
    window.coffeeTheme = { get: () => pref, set };
})();
