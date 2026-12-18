// Оплата Pro через интернет-эквайринг monobank. Данных карт мы не видим: человек платит на странице mono.
//  action 'create' {plan}  → заказ в payment_orders + счёт в mono → { pageUrl } (переход на оплату)
//  action 'check'  {order} → перепроверить статус своего заказа в mono (если вебхук ещё не дошёл)
// Нужны секреты (кладёт владелец в Supabase → Edge Functions → Secrets): MONO_TOKEN; по желанию PUBLIC_SITE_URL.
// Вызывается с JWT пользователя (проверяем сами). Цена — из pro_plans, не с клиента.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { applyInvoice, MONO_API } from './apply.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
    const user = caller?.user;
    if (!user) return json({ error: 'Потрібно увійти' }, 401);

    const token = Deno.env.get('MONO_TOKEN');
    const body = await req.json().catch(() => ({}));

    if (body?.action === 'check') {
      const { data: order } = await admin.from('payment_orders').select('*').eq('id', String(body.order ?? '')).eq('user_id', user.id).maybeSingle();
      if (!order) return json({ error: 'Замовлення не знайдено' }, 404);
      if (order.invoice_id && token && !['success', 'failure', 'reversed', 'expired'].includes(order.status)) {
        await applyInvoice(admin, token, order.invoice_id);
      }
      const { data: fresh } = await admin.from('payment_orders').select('id, plan, status, failure_reason, pro_until').eq('id', order.id).single();
      return json(fresh);
    }

    // create
    const { data: enabled } = await admin.rpc('payments_enabled');
    if (!enabled || !token) return json({ error: 'Оплата ще не підключена' }, 503);
    const { data: plan } = await admin.from('pro_plans').select('*').eq('code', String(body?.plan ?? '')).eq('active', true).maybeSingle();
    if (!plan) return json({ error: 'Невідомий тариф' }, 400);

    // не плодим счета: не больше 5 неоплаченных заказов за час
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from('payment_orders').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', hourAgo);
    if ((count ?? 0) >= 5) return json({ error: 'Забагато спроб оплати, спробуйте пізніше' }, 429);

    const { data: order, error: oErr } = await admin
      .from('payment_orders')
      .insert({ user_id: user.id, plan: plan.code, amount: plan.amount, currency: plan.currency, days: plan.days })
      .select('id')
      .single();
    if (oErr) throw oErr;

    const site = (Deno.env.get('PUBLIC_SITE_URL') ?? 'https://larindmitry.github.io/padel-lvl/').replace(/\/?$/, '/');
    const res = await fetch(`${MONO_API}/api/merchant/invoice/create`, {
      method: 'POST',
      headers: { 'X-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: plan.amount,
        ccy: 980,
        merchantPaymInfo: {
          reference: order.id,
          destination: `Padel LVL — ${plan.title}`,
          basketOrder: [{ name: `Padel LVL — ${plan.title}`, qty: 1, sum: plan.amount, total: plan.amount, unit: 'шт.', code: `pro-${plan.code}` }],
        },
        redirectUrl: `${site}#/pro/order/${order.id}`,
        webHookUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/pay-webhook`,
        validity: 3600,
        paymentType: 'debit',
      }),
    });
    const inv = await res.json().catch(() => ({}));
    if (!res.ok || !inv.invoiceId || !inv.pageUrl) {
      await admin.from('payment_orders').update({ status: 'error', failure_reason: String(inv?.errText ?? res.status), updated_at: new Date().toISOString() }).eq('id', order.id);
      return json({ error: 'Не вдалося створити рахунок, спробуйте пізніше' }, 502);
    }
    await admin.from('payment_orders').update({ invoice_id: inv.invoiceId, page_url: inv.pageUrl, status: 'created', updated_at: new Date().toISOString() }).eq('id', order.id);
    return json({ pageUrl: inv.pageUrl, order: order.id });
  } catch (e) {
    return json({ error: (e as Error).message ?? String(e) }, 500);
  }
});
