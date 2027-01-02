// 等待（await）之後使用者可能已經換頁。這時再換頁、重畫或寫 root，會把人從別頁拉走或蓋掉別頁。
// 規則：await 之後（或 .then / .catch / .finally 的回呼裡）要先確認還在原地，才能呼叫 navigate()、
// renderRoute()、viewNotFound() 或寫 root.innerHTML。
// 算「確認」的：isCurrent()、stillHere()、x.isConnected、document(.body).contains(…)，
// 以及拿 state.currentForm 或名稱以 seq 結尾的序號來比對。條件的方向也要對：
// 「不在了就 return」或「還在才做」。
const PAGE_CALLS = new Set(['navigate', 'renderRoute', 'viewNotFound']);
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);

const isFunction = node => /Function/.test(node.type);
const children = node => Object.entries(node)
    .filter(([key]) => key !== 'parent')
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .filter(value => value && typeof value.type === 'string')
    .sort((a, b) => a.range[0] - b.range[0]);

const nameOf = node => (node.type === 'Identifier' ? node.name : node.type === 'MemberExpression' ? nameOf(node.property) : '');
const isMarker = node => /^currentForm$|seq$/i.test(nameOf(node));

function isCheck(node) {
    if (node.type === 'ChainExpression') return isCheck(node.expression);
    if (node.type === 'MemberExpression') return nameOf(node) === 'isConnected';
    if (node.type !== 'CallExpression') return false;
    if (/^(isCurrent|stillHere)$/.test(nameOf(node.callee))) return true;
    return node.callee.type === 'MemberExpression' && nameOf(node.callee) === 'contains'
        && /^(document|body)$/.test(nameOf(node.callee.object));
}

// 條件算出來是 value 時，能不能確定還在原地。
function confirms(node, value) {
    if (node.type === 'UnaryExpression' && node.operator === '!') return confirms(node.argument, !value);
    if (node.type === 'LogicalExpression' && node.operator !== '??') {
        const [l, r] = [confirms(node.left, value), confirms(node.right, value)];
        return (node.operator === '&&') === value ? l || r : l && r;
    }
    if (node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator)) {
        return (node.operator[0] === '=') === value && (isMarker(node.left) || isMarker(node.right));
    }
    return value && isCheck(node);
}

const leaves = node => ['ReturnStatement', 'ThrowStatement', 'ContinueStatement', 'BreakStatement'].includes(node.type)
    || (node.type === 'BlockStatement' && node.body.length > 0 && leaves(node.body[node.body.length - 1]));

export default {
    meta: {
        type: 'problem',
        docs: { description: 'After an await, confirm the user is still on the same page before navigating or redrawing' },
        messages: { unguarded: '{{what}} runs after an await without checking that the user is still on this page (captureRoute / state.currentForm).' },
        schema: [],
    },
    create(context) {
        const reported = new Set(); // 迴圈會走兩遍

        // 依原始碼順序走一遍，回傳走完之後「有沒有等過而且還沒確認」。
        function walk(node, stale) {
            if (isFunction(node)) return stale; // 裡面的函式另外檢查
            if (node.type === 'IfStatement') {
                const afterTest = walk(node.test, stale);
                const yes = walk(node.consequent, afterTest && !confirms(node.test, true));
                const no = afterTest && !confirms(node.test, false);
                const other = node.alternate ? walk(node.alternate, no) : no;
                if (leaves(node.consequent)) return other;
                if (node.alternate && leaves(node.alternate)) return yes;
                return yes || other;
            }
            if (node.type === 'LogicalExpression' && node.operator !== '??') {
                const left = walk(node.left, stale);
                const right = walk(node.right, left && !confirms(node.left, node.operator === '&&'));
                return left || right;
            }
            if (node.type === 'TryStatement') {
                const tried = walk(node.block, stale);
                // catch 可能從 try 裡任何一個 await 跳過來
                const caught = node.handler ? walk(node.handler.body, stale || hasAwait(node.block)) : false;
                const done = tried || (node.handler && !leaves(node.handler.body) && caught);
                return node.finalizer ? walk(node.finalizer, done) : done;
            }
            if (node.type === 'AwaitExpression') {
                walk(node.argument, stale);
                return true;
            }
            if (LOOPS.has(node.type)) {
                // 第二圈開始時，上一圈可能已經等過
                const once = visit(node, stale || !!node.await);
                return visit(node, once);
            }
            return visit(node, stale);
        }
        function visit(node, stale) {
            for (const child of children(node)) stale = walk(child, stale);
            if (stale) report(node);
            return stale;
        }
        function hasAwait(node) {
            if (isFunction(node)) return false;
            return node.type === 'AwaitExpression' || !!node.await || children(node).some(hasAwait);
        }
        function report(node) {
            let what = null;
            if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && PAGE_CALLS.has(node.callee.name)) what = `${node.callee.name}()`;
            if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression'
                && node.left.property.name === 'innerHTML' && node.left.object.name === 'root') what = 'root.innerHTML';
            if (!what || reported.has(node)) return;
            reported.add(node);
            context.report({ node, messageId: 'unguarded', data: { what } });
        }
        const check = node => {
            const call = node.parent;
            const later = call.type === 'CallExpression' && call.arguments.includes(node)
                && call.callee.type === 'MemberExpression' && /^(then|catch|finally)$/.test(nameOf(call.callee));
            if (node.async || later) walk(node.body, later);
        };
        return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
    },
};
