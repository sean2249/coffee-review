import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import guardAfterAwait from './eslint-rules/guard-after-await.js';

const localPlugin = {
    rules: {
        'guard-after-await': guardAfterAwait,
        'require-capture-route': {
            meta: {
                type: 'problem',
                docs: {
                    description: 'Async view functions must guard DOM writes after await with captureRoute()',
                },
                schema: [],
            },
            create(context) {
                return {
                    'FunctionDeclaration[async=true]'(node) {
                        if (!node.id || !/^view[A-Z]/.test(node.id.name)) return;
                        const captured = new Set();
                        const called = new Set();
                        const walk = n => {
                            if (!n || typeof n !== 'object') return;
                            if (
                                n.type === 'VariableDeclarator'
                                && n.id.type === 'Identifier'
                                && n.init?.type === 'CallExpression'
                                && n.init.callee.type === 'Identifier'
                                && n.init.callee.name === 'captureRoute'
                            ) {
                                captured.add(n.id.name);
                            }
                            if (n.type === 'CallExpression' && n.callee.type === 'Identifier') {
                                called.add(n.callee.name);
                            }
                            for (const key of Object.keys(n)) {
                                if (key === 'parent') continue;
                                const val = n[key];
                                if (Array.isArray(val)) val.forEach(walk);
                                else if (val && typeof val.type === 'string') walk(val);
                            }
                        };
                        walk(node.body);
                        if (![...captured].some(name => called.has(name))) {
                            context.report({
                                node: node.id,
                                message: `Async view "${node.id.name}" must call captureRoute() and check the returned guard after await so stale responses cannot overwrite #app after navigation.`,
                            });
                        }
                    },
                };
            },
        },
    },
};

export default [
    {
        ignores: ['node_modules/**', '.wrangler/**', 'src/worker/worker-configuration.d.ts'],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended.map(c => ({ ...c, files: ['src/worker/**/*.ts', 'test/worker/**/*.ts'] })),
    {
        files: ['src/worker/**/*.ts', 'test/worker/**/*.ts'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
        },
    },
    {
        files: ['public/app.js', 'public/theme.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'script',
            globals: {
                ...globals.browser,
            },
        },
        plugins: {
            local: localPlugin,
        },
        rules: {
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
            }],
            'local/require-capture-route': 'error',
            'local/guard-after-await': 'error',
        },
    },
    {
        files: ['public/sw.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'script',
            globals: {
                ...globals.serviceworker,
            },
        },
    },
    {
        files: ['eslint.config.js', 'eslint-rules/**/*.js', 'vitest.config.ts', 'playwright.config.js', 'scripts/**/*.mjs'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node },
        },
    },
    {
        // Playwright：Node 跑測試，page.evaluate 的回呼在瀏覽器裡跑。
        files: ['e2e/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node, ...globals.browser },
        },
    },
    {
        files: ['tests/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node },
        },
    },
];
