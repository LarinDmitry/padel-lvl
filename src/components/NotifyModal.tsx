import { useEffect, useState } from 'react';
import { getNotifyPrefs, setNotifyPrefs, setNotifyRerate, type NotifyPrefs } from '../lib/api';
import { TELEGRAM_BOT } from '../config';
import { useAuth } from '../lib/auth';
import { Modal } from './Modal';

const BOT_URL = `https://t.me/${TELEGRAM_BOT}?start=notify`;

/** Налаштування сповіщень у Telegram (ідея 4): що надсилати, увімкнено/вимкнено, чи може бот писати. */
export function NotifyModal({ onClose }: { onClose: () => void }) {
  const [p, setP] = useState<NotifyPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // кнопки «Зберегти» немає — коротке «✓ Збережено» після кожної зміни (RATEREQ-06)
  const [saved, setSaved] = useState(false);
  const { isPro } = useAuth();

  useEffect(() => {
    getNotifyPrefs()
      .then(setP)
      .catch((e) => setError((e as Error).message));
  }, []);

  const update = async (patch: Partial<NotifyPrefs>) => {
    if (!p) return;
    const next = { ...p, ...patch };
    setP(next);
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      if ('rerate' in patch) await setNotifyRerate(next.rerate);
      else await setNotifyPrefs(next);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
      setP(p);
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: 'votes' | 'card' | 'level' | 'rerate', label: string, hint: string) =>
    p && (
      <label className="switch-row">
        {/* вимкнено все — галочки знімаються й візуально, щоб не здавалося, що окремі пункти ще працюють */}
        <input type="checkbox" checked={p[key] && !p.stopped} disabled={saving || p.stopped} onChange={(e) => update({ [key]: e.target.checked })} />
        <span>
          <b>{label}</b>
          <span className="hint small">{hint}</span>
        </span>
      </label>
    );

  return (
    <Modal title="Сповіщення в Telegram" onClose={onClose}>
      {!p ? (
        error ? <p className="error">{error}</p> : <p className="muted">Завантаження…</p>
      ) : (
        <div className="stack">
          <p className="hint">
            Пише бот <a href={`https://t.me/${TELEGRAM_BOT}`} target="_blank" rel="noreferrer">@{TELEGRAM_BOT}</a>. Не частіше разу на
            годину (події збираються в одне повідомлення) і не з 22:00 до 10:00. Хто й як вас оцінив, бот не пише.
          </p>
          {p.blocked && (
            <p className="notice">
              Бот не може вам написати: його заблоковано або під час входу не дозволено писати. Відкрийте{' '}
              <a href={BOT_URL} target="_blank" rel="noreferrer">
                @{TELEGRAM_BOT}
              </a>{' '}
              і натисніть «Почати» (Start) або «Розблокувати».
            </p>
          )}
          <label className="switch-row">
            <input type="checkbox" checked={!p.stopped} disabled={saving} onChange={(e) => update({ stopped: !e.target.checked })} />
            <span>
              <b>Надсилати сповіщення</b>
              <span className="hint small">Те саме, що команди /start і /stop у боті.</span>
            </span>
          </label>
          <div className={`stack${p.stopped ? ' is-disabled' : ''}`}>
            {toggle('votes', 'Вас оцінили', 'Нові оцінки рівня й навичок.')}
            {toggle(
              'card',
              'Картка гравця',
              isPro ? 'Один раз — коли оцінок вистачить для картки.' : 'Один раз — коли оцінок вистачить для картки (сама картка — у Pro).',
            )}
            {toggle('level', 'Зміна категорії', 'Коли змінюється буква: D, C, B чи A.')}
            {toggle('rerate', 'Переоцінка', 'Раз на тиждень — гравці, яких ви оцінювали понад 3 місяці тому: чи змінився їхній рівень.')}
          </div>
          {error && <p className="error small">{error}</p>}
          <p className="hint small" aria-live="polite">
            {saving ? 'Зберігаю…' : saved ? '✓ Збережено' : 'Зміни зберігаються одразу.'}
          </p>
        </div>
      )}
    </Modal>
  );
}
