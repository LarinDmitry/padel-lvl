import { useState } from 'react';
import { track } from '../lib/analytics';
import { href } from '../lib/router';
import type { Player } from '../lib/types';
import { Modal } from './Modal';

/** Посилання-прохання: відкриває профіль з банером «просить оцінити». */
export const rateUrl = (playerId: string) => `${location.origin}${location.pathname}${href.rate(playerId)}`;

/** «Попросити оцінку» (ідея 6): текст-заготовка й три способи поділитися. */
export function RateRequestModal({ player, onClose }: { player: Pick<Player, 'id'>; onClose: () => void }) {
  const url = rateUrl(player.id);
  const text = 'Привіт! Оціни, будь ласка, мій рівень у паделі — це займе хвилину:';
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  const [copied, setCopied] = useState(false);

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
        <div className="invite-preview">
          {text} <span className="invite-preview__url">{url}</span>
        </div>
        <div className="row gap wrap">
          <a className="btn btn--primary" href={share} target="_blank" rel="noreferrer" onClick={() => track('rate_request_share', { via: 'telegram' })}>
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
