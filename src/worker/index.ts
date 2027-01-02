import { Hono } from 'hono';
import type { AppEnv } from './lib/auth';
import { requireAccess } from './lib/auth';
import { withUser } from './lib/users';
import { onError } from './lib/errors';
import brewPlanRoutes from './routes/brew-plans';
import exportRoutes from './routes/export';
import placeRoutes from './routes/places';
import recordRoutes from './routes/records';
import sessionRoutes from './routes/sessions';
import shopRoutes from './routes/shops';
import suggestRoutes from './routes/suggest';

const app = new Hono<AppEnv>();
app.onError(onError);

// 刻意沒有免認證的端點（連 /api/health 都沒有）：那會是唯一能讓未認證流量
// 喚起 Worker 的入口。所有 /api/* 集中在此掛一次 requireAccess + withUser，
// 各子路由不重複註冊，新增端點也不可能漏接認證。
app.use('/api/*', requireAccess, withUser);

app.get('/api/me', (c) =>
    c.json({
        auth: c.get('auth'),
        user_id: c.get('userId'),
        email: c.get('email'),
        // 前端的 isGoogleMapsReady() 改讀這個旗標，key 本身留在 Worker。
        placesEnabled: !!c.env.GOOGLE_MAPS_API_KEY,
        app: c.env.APP_NAME,
    }),
);

app.route('/', brewPlanRoutes);
app.route('/', exportRoutes);
app.route('/', placeRoutes);
app.route('/', recordRoutes);
app.route('/', sessionRoutes);
app.route('/', shopRoutes);
app.route('/', suggestRoutes);

app.notFound((c) => c.json({ error: 'not found' }, 404));

export default app satisfies ExportedHandler<AppEnv['Bindings']>;
