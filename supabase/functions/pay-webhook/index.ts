// Уведомление monobank об изменении статуса счёта (POST, JSON с invoiceId). Verify JWT — ВЫКЛ (зовёт mono).
// Тело уведомления не используем как факт оплаты: статус перепроверяется запросом в API mono (applyInvoice).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { applyInvoice } from './apply.ts';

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
