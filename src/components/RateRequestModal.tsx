import { useEffect, useState } from 'react';
import { TELEGRAM_BOT } from '../config';
import { track } from '../lib/analytics';
import { botInvite, getPlayerCard, type PlayerCardRow } from '../lib/api';
import { drawCard } from '../lib/card';
import { href } from '../lib/router';
import type { Player } from '../lib/types';
import { Modal } from './Modal';
import { cardFromRow } from './PlayerCard';

/** Посилання-прохання: відкриває профіль з банером «просить оцінити». */
export const rateUrl = (playerId: string) => `${location.origin}${location.pathname}${href.rate(playerId)}`;

type BotState = { s: 'idle' | 'sending' | 'blocked' } | { s: 'sent'; card: boolean } | { s: 'error'; msg: string };

/** JPEG збереженої картки — для повідомлення бота. */
async function cardJpeg(row: PlayerCardRow): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  await drawCard(canvas, cardFromRow(row));
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}

/** «Попросити оцінку» (ідея 6): через бота (з карткою, якщо вона є), або посиланням.*/
export function RateRequestModal({ player, onClose }: { player: Pick<Player, 'id'>; onClose: () => void }) {
  const url = rateUrl(player.id);
  // без двокрапки в кінці: Telegram у share/url ставить посилання перед текстом (RATEREQ-05)
  const text = 'Привіт! Оціни, будь ласка, мій рівень у паделі — це займе хвилину 🎾';
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  const [copied, setCopied] = useState(false);
  const [card, setCard] = useState<PlayerCardRow | null | undefined>(undefined);
  const [bot, setBot] = useState<BotState>({ s: 'idle' });
  const botLink = `https://t.me/${TELEGRAM_BOT}`;

  useEffect(() => {
    getPlayerCard(player.id)
      .then(setCard)
      .catch(() => setCard(null));
  }, [player.id]);

  const viaBot = async () => {
    setBot({ s: 'sending' });
    try {
      let jpeg: Blob | null = null;
      if (card) jpeg = await cardJpeg(card).catch(() => null); // не вдалося намалювати — надішлемо без картки
      const r = await botInvite(player.id, jpeg);
      if (r.sent) {
        setBot({ s: 'sent', card: r.card });
        track('rate_request_share', { via: r.card ? 'bot_card' : 'bot' });
      } else if (r.reason === 'blocked') setBot({ s: 'blocked' });
      else setBot({ s: 'error', msg: r.message ?? 'Telegram не прийняв повідомлення' });
    } catch (e) {
      setBot({ s: 'error', msg: e instanceof Error ? e.message : String(e) });
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(`${text} ${url}`);
    track('rate_request_share', { via: 'copy' });
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const systemShare = async () => {
    try {
      await navigator.share({ text, url });
      track('rate_request_share', { via: 'system' });
    } catch {
      /* людина закрила вікно «Поділитися» */
    }
  };

  return (
    <Modal title="Попросити оцінку" onClose={onClose}>
      <div className="stack">
        <p>
          Надішліть посилання тим, з ким грали. Оцінювати можуть лише зареєстровані гравці — сайт проведе їх через вхід і створення
          профілю, а потім поверне до оцінки.
        </p>
        <div className="bot-invite">
          <p>
            <b>Через бота{card ? ' — з вашою карткою гравця' : ''}.</b> Бот надішле вам у Telegram {card ? 'картку' : 'запрошення'} з
            кнопкою «Надіслати знайомому»: виберіть чат — і знайомий отримає {card ? 'картку' : 'запрошення'} з кнопкою «Оцінити».
          </p>
          {bot.s === 'sent' ? (
            <p className="ok">
              ✓ Бот надіслав вам {bot.card ? 'картку' : 'запрошення'}.{' '}
              <a href={botLink} target="_blank" rel="noreferrer">
                Відкрити чат з ботом
              </a>
            </p>
          ) : (
            <button className="btn btn--primary" onClick={viaBot} disabled={bot.s === 'sending' || card === undefined}>
              {bot.s === 'sending' ? 'Надсилаю…' : 'Надіслати через бота'}
            </button>
          )}
          {bot.s === 'blocked' && (
            <p className="error small">
              Бот не може вам написати. Відкрийте{' '}
              <a href={`${botLink}?start=invite`} target="_blank" rel="noreferrer">
                @{TELEGRAM_BOT}
              </a>
              , натисніть «Почати» (Start) і спробуйте ще раз.
            </p>
          )}
          {bot.s === 'error' && <p className="error small">{bot.msg}</p>}
        </div>
        <p className="muted small">Або посиланням:</p>
        <div className="invite-preview">
          {text} <span className="invite-preview__url">{url}</span>
        </div>
        <div className="row gap wrap">
          <a className="btn" href={share} target="_blank" rel="noreferrer" onClick={() => track('rate_request_share', { via: 'telegram' })}>
            Надіслати в Telegram
          </a>
          <button className="btn" onClick={copy}>
            {copied ? '✓ Скопійовано' : 'Скопіювати посилання'}
          </button>
          {canShare && (
            <button className="btn" onClick={systemShare}>
              Поділитися…
            </button>
          )}
        </div>
        <p className="hint">Коли вас оцінять, бот Padel LVL напише вам у Telegram (якщо сповіщення ввімкнені).</p>
      </div>
    </Modal>
  );
}
