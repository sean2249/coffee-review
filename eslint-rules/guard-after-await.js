// 等待（await）之後使用者可能已經換頁。這時再換頁、重畫或寫 root，會把人從別頁拉走或蓋掉別頁。
// 規則：async 函式裡，await 之後要先確認還在原地，才能呼叫 navigate() / renderRoute() 或寫 root.innerHTML。
// 算「確認」的：if 的條件裡用到 isCurrent()、stillHere()、state.currentForm、isConnected、
// document.contains()，或名稱以 seq 結尾的序號。
const GUARD = /^(isCurrent|stillHere|currentForm|isConnected|contains)$|seq$/i;
const PAGE_CALLS = new Set(['navigate', 'renderRoute']);

const isFunction = node => /Function/.test(node.type);
const children = node => Object.entries(node)
    .filter(([key]) => key !== 'parent')
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .filter(value => value && typeof value.type === 'string')
    .sort((a, b) => a.range[0] - b.range[0]);

function mentionsGuard(node) {
    if (node.type === 'Identifier') return GUARD.test(node.name);
    return children(node).some(mentionsGuard);
}

const leaves = node => node.type === 'ReturnStatement' || node.type === 'ThrowStatement'
    || (node.type === 'BlockStatement' && node.body.length > 0 && leaves(node.body[node.body.length - 1]));

export default {
    meta: {
        type: 'problem',
        docs: { description: 'After an await, confirm the user is still on the same page before navigating or redrawing' },
        messages: { unguarded: '{{what}} runs after an await without checking that the user is still on this page (captureRoute / state.currentForm).' },
        schema: [],
    },
    create(context) {
        // 依原始碼順序走一遍，回傳走完之後「有沒有等過而且還沒確認」。
        function walk(node, stale) {
            if (isFunction(node)) return stale; // 裡面的函式另外檢查
            if (node.type === 'IfStatement') {
                const afterTest = walk(node.test, stale);
                const guarded = mentionsGuard(node.test);
                const inside = walk(node.consequent, guarded ? false : afterTest);
                const other = node.alternate ? walk(node.alternate, guarded ? false : afterTest) : afterTest;
                if (guarded && leaves(node.consequent)) return false;
                if (leaves(node.consequent)) return other;
                return guarded ? afterTest || inside : inside || other;
            }
            if (node.type === 'TryStatement') {
                const tried = walk(node.block, stale);
                // catch 可能從 try 裡任何一個 await 跳過來
                const caught = node.handler ? walk(node.handler.body, tried || hasAwait(node.block)) : false;
                const done = tried || (node.handler && !leaves(node.handler.body) && caught);
                return node.finalizer ? walk(node.finalizer, done) : done;
            }
            if (node.type === 'AwaitExpression') {
                walk(node.argument, stale);
                return true;
            }
            for (const child of children(node)) stale = walk(child, stale);
            if (stale) report(node);
            return stale;
        }
        function hasAwait(node) {
            if (isFunction(node)) return false;
            return node.type === 'AwaitExpression' || children(node).some(hasAwait);
        }
        function report(node) {
            if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && PAGE_CALLS.has(node.callee.name)) {
                context.report({ node, messageId: 'unguarded', data: { what: `${node.callee.name}()` } });
            }
            if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression'
                && node.left.property.name === 'innerHTML' && node.left.object.name === 'root') {
                context.report({ node, messageId: 'unguarded', data: { what: 'root.innerHTML' } });
            }
        }
        const check = node => { if (node.async) walk(node.body, false); };
        return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
    },
};
