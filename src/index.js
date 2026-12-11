import { verifyInitData } from './telegram.js';
import { api } from './api.js';
import { handleUpdate, setupBot } from './bot.js';
import { cron } from './cron.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8' },
});

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);

    // Telegram webhook
    if (url.pathname === '/bot') {
      if (req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) return new Response('no', { status: 403 });
      const update = await req.json();
      ctx.waitUntil(handleUpdate(env, update).catch((e) => console.log('update error', e.stack)));
      return new Response('ok');
    }

    // one-time setup: webhook + menu button + commands
    if (url.pathname === '/setup') {
      if (url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('no', { status: 403 });
      return json(await setupBot(env, url.origin));
    }

    if (url.pathname.startsWith('/api/')) {
      let user = await verifyInitData(req.headers.get('x-init-data'), env.BOT_TOKEN);
      if (!user && env.DEV === '1' && req.headers.get('x-dev-user')) {
        user = { id: Number(req.headers.get('x-dev-user')), first_name: 'Dev' };
      }
      if (!user) return json({ error: 'Открой приложение через Telegram' }, 401);
      try {
        return json(await api(env, user, req, url));
      } catch (e) {
        console.log('api error', e.stack);
        return json({ error: e.message || 'Ошибка' }, e.status || 400);
      }
    }

    return env.ASSETS.fetch(req);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(cron(env, event.scheduledTime));
  },
};
