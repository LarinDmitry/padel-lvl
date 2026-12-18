// Копия supabase/functions/pay-webhook/apply.ts: функции деплоятся из Dashboard по отдельности. Меняйте обе.
// Общая логика: узнать статус счёта в API mono (источник правды) и применить к заказу.
// Вебхуку не доверяем: даже поддельное уведомление ничего не даст — статус перепроверяется по нашему токену.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export const MONO_API = 'https://api.monobank.ua';
const FINAL = ['success', 'failure', 'reversed', 'expired'];

export async function applyInvoice(admin: SupabaseClient, token: string, invoiceId: string): Promise<string | null> {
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
