import { track } from '../lib/analytics';
import { useState } from 'react';
import { href } from '../lib/router';
import { telegramUrl } from '../lib/telegram';
import type { Player } from '../lib/types';
import { Modal } from './Modal';

/** Повна адреса сторінки-запрошення: гість бачить свій профіль і кнопку входу через Telegram. */
export const inviteUrl = (playerId: string) => `${location.origin}${location.pathname}${href.invite(playerId)}`;

export function InviteModal({ player, onClose }: { player: Player; onClose: () => void }) {
  const url = inviteUrl(player.id);
  const text = `Привіт! Тебе додали в Padel LVL — базу рівнів гравців у падел. Подивись свій профіль і увійди через Telegram, щоб він став твоїм:`;
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(`${text} ${url}`);
    track('invite_share', { via: 'copy' });
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal title="Запросити гравця" onClose={onClose}>
      <div className="stack">
        <p>
          Надішліть <b>{player.full_name}</b> посилання. Коли гравець увійде через Telegram як{' '}
          <b>@{player.telegram}</b>, профіль автоматично стане його: він зможе додати самооцінку, записати голос і вказати свої навички.
        </p>
        <div className="invite-preview">
          {text} <span className="invite-preview__url">{url}</span>
        </div>
        <div className="row gap wrap">
          <a className="btn btn--primary" href={share} target="_blank" rel="noreferrer" onClick={() => track('invite_share', { via: 'telegram' })}>
            Надіслати в Telegram
          </a>
          <button className="btn" onClick={copy}>
            {copied ? '✓ Скопійовано' : 'Копіювати текст'}
          </button>
          <a className="btn btn--ghost" href={telegramUrl(player.telegram)} target="_blank" rel="noreferrer">
            Відкрити чат @{player.telegram}
          </a>
        </div>
        <p className="hint">
          «Надіслати в Telegram» відкриє вибір чату з готовим текстом. Якщо гравця немає у ваших контактах — скопіюйте текст і відкрийте
          чат з ним.
        </p>
      </div>
    </Modal>
  );
}
