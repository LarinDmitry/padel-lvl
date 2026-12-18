// Уведомление monobank об изменении статуса счёта (POST, JSON с invoiceId). Verify JWT — ВЫКЛ (зовёт mono).
// Тело уведомления не используем как факт оплаты: статус перепроверяется запросом в API mono (applyInvoice).
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

// ---- общая с payments логика (однофайловая функция для деплоя из Dashboard; меняйте в обеих) ----
// Общая логика: узнать статус счёта в API mono (источник правды) и применить к заказу.
// Вебхуку не доверяем: даже поддельное уведомление ничего не даст — статус перепроверяется по нашему токену.

const MONO_API = 'https://api.monobank.ua';
const FINAL = ['success', 'failure', 'reversed', 'expired'];

async function applyInvoice(admin: SupabaseClient, token: string, invoiceId: string): Promise<string | null> {
  const { data: order } = await admin.from('payment_orders').select('*').eq('invoice_id', invoiceId).maybeSingle();
  if (!order) return null;

  const res = await fetch(`${MONO_API}/api/merchant/invoice/status?invoiceId=${encodeURIComponent(invoiceId)}`, {
    headers: { 'X-Token': token },
  });
  if (!res.ok) throw new Error(`mono status ${res.status}`);
  const inv = await res.json();
  const status = String(inv.status ?? '');
  if (!status) return order.status;

  // сумма и валюта должны совпасть с заказом — иначе не включаем Pro
  const paidOk = status === 'success' && Number(inv.amount) === order.amount && Number(inv.ccy ?? 980) === 980;
  const patch: Record<string, unknown> = { status: status === 'success' && !paidOk ? 'error' : status, updated_at: new Date().toISOString() };
  if (inv.failureReason) patch.failure_reason = String(inv.failureReason).slice(0, 300);
  if (status === 'success' && !paidOk) patch.failure_reason = `сума ${inv.amount} ≠ ${order.amount}`;

  if (paidOk) {
    const { data: until, error } = await admin.rpc('pro_apply_payment', {
      p_provider: 'monobank', p_order_id: invoiceId, p_user: order.user_id, p_amount: order.amount / 100,
      p_currency: order.currency, p_days: order.days, p_status: 'paid', p_raw: inv,
    });
    if (error) throw error;
    patch.pro_until = until;
  } else if (status === 'reversed') {
    await admin.rpc('pro_apply_payment', {
      p_provider: 'monobank', p_order_id: invoiceId, p_user: order.user_id, p_amount: order.amount / 100,
      p_currency: order.currency, p_days: order.days, p_status: 'refunded', p_raw: inv,
    });
  }
  // финальные статусы не откатываем на промежуточные (уведомления могут прийти не по порядку)
  if (FINAL.includes(order.status) && !FINAL.includes(status)) return order.status;
  await admin.from('payment_orders').update(patch).eq('id', order.id);
  return String(patch.status);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const token = Deno.env.get('MONO_TOKEN');
  if (!token) return new Response('not configured', { status: 503 });
  const body = await req.json().catch(() => null);
  const invoiceId = typeof body?.invoiceId === 'string' ? body.invoiceId : '';
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(invoiceId)) return new Response('bad request', { status: 400 });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const status = await applyInvoice(admin, token, invoiceId);
    return new Response(status ?? 'unknown invoice', { status: 200 });
  } catch (e) {
    // 5xx — mono повторит уведомление позже
    return new Response((e as Error).message, { status: 500 });
  }
});
