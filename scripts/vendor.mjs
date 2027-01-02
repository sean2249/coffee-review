// 把前端用的 Bootstrap 與圖示複製進 public/vendor/，網站不必連外部 CDN。
// 版本由 package.json 的 devDependencies 決定；圖示只留 app.js / index.html 用到的。
// 加了新圖示或升級版本後跑一次 `npm run vendor`，忘了跑 tests/vendor.test.js 會失敗。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'vendor');
const pkg = name => path.join(root, 'node_modules', name);
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

const source = read(root, 'public', 'app.js') + read(root, 'public', 'index.html');
const used = [...new Set(source.match(/\bbi-[a-z0-9]+(?:-[a-z0-9]+)*/g))].sort();
const allIcons = read(pkg('bootstrap-icons'), 'font', 'bootstrap-icons.css');
const codes = used.map(name => {
    const code = allIcons.match(new RegExp(`\\.${name}::before \\{ content: "\\\\([0-9a-f]+)"`))?.[1];
    if (!code) throw new Error(`Bootstrap Icons 沒有 ${name}`);
    return [name, code];
});

const font = await subsetFont(
    fs.readFileSync(path.join(pkg('bootstrap-icons'), 'font', 'fonts', 'bootstrap-icons.woff2')),
    codes.map(([, code]) => String.fromCodePoint(parseInt(code, 16))).join(''),
    { targetFormat: 'woff2' },
);

const version = name => JSON.parse(read(pkg(name), 'package.json')).version;
const css = `/* Bootstrap Icons ${version('bootstrap-icons')} (MIT)，只含用到的圖示。由 scripts/vendor.mjs 產生，不要手改。 */
@font-face { font-display: block; font-family: "bootstrap-icons"; src: url("icons.woff2") format("woff2"); }
.bi::before,
[class^="bi-"]::before,
[class*=" bi-"]::before {
    display: inline-block;
    font-family: bootstrap-icons !important;
    font-style: normal;
    font-weight: normal !important;
    font-variant: normal;
    text-transform: none;
    line-height: 1;
    vertical-align: -.125em;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
}
${codes.map(([name, code]) => `.${name}::before { content: "\\${code}"; }`).join('\n')}
`;

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icons.woff2'), font);
fs.writeFileSync(path.join(out, 'icons.css'), css);
fs.writeFileSync(path.join(out, 'bootstrap.min.css'),
    read(pkg('bootstrap'), 'dist', 'css', 'bootstrap.min.css').replace(/\n?\/\*# sourceMappingURL=.*?\*\//, ''));
fs.writeFileSync(path.join(out, 'LICENSE.txt'), ['bootstrap', 'bootstrap-icons'].map(name => {
    const file = fs.readdirSync(pkg(name)).find(f => /^licen[cs]e/i.test(f));
    return `${name} ${version(name)}\n\n${file ? read(pkg(name), file) : 'MIT License'}`;
}).join('\n\n----\n\n'));
console.log(`${used.length} 個圖示，字型 ${font.length} bytes`);
