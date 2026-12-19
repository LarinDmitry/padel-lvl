import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { track } from '../lib/analytics';
import { getCardPreview, savePlayerCard, type CardPreview, type PlayerCardRow } from '../lib/api';
import { CARD_H, CARD_W, drawCard, preloadCard, type CardData } from '../lib/card';
import { fmtDate } from '../lib/format';
import { href } from '../lib/router';
import { Modal } from './Modal';

// Картка гравця (ідея 7): зображення, перегляд на весь екран і вікно «Моя картка».

export function cardFromRow(c: PlayerCardRow): CardData {
  return {
    category: c.category,
    overall: c.overall,
    skills: c.skills,
    surname: c.surname,
    country: c.country,
    photo_url: c.photo_url,
    photo_cutout: c.photo_cutout,
    photo_x: c.photo_x,
    photo_y: c.photo_y,
    photo_scale: c.photo_scale,
  };
}

/** Картка, намальована на canvas; розмір задає CSS (пропорції 1061:1482). */
export function CardCanvas({ data, className, label }: { data: CardData; className?: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let alive = true;
    // малюємо в окремий canvas і копіюємо: без блимання, поки вантажаться фото й шрифти
    const off = document.createElement('canvas');
    drawCard(off, data)
      .then(() => {
        if (!alive) return;
        canvas.width = CARD_W;
        canvas.height = CARD_H;
        canvas.getContext('2d')!.drawImage(off, 0, 0);
        setReady(true);
      })
      .catch((e) => console.warn(e));
    return () => {
      alive = false;
    };
  }, [data]);
  return (
    <canvas
      ref={ref}
      width={CARD_W}
      height={CARD_H}
      className={`card-canvas${ready ? '' : ' card-canvas--loading'}${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={label}
    />
  );
}

/** Картка на весь екран. Власнику — підказка про оновлення, іншим — «Хочу таку картку». */
export function CardLightbox({ data, surname, isOwner, onClose }: { data: CardData; surname: string; isOwner: boolean; onClose: () => void }) {
  useEffect(() => track('card_view', { own: isOwner }), [isOwner]);
  return (
    <Modal title={`Картка гравця — ${surname}`} onClose={onClose}>
      <div className="card-lightbox">
        <CardCanvas data={data} label={`Картка гравця ${surname}`} />
        {!isOwner && (
          <a className="btn btn--primary" href={href.pro()} data-from="card">
            Хочу таку картку
          </a>
        )}
      </div>
    </Modal>
  );
}

const DEFAULT_POS = { x: 0, y: 0, scale: 1 };
const sameSkills = (a: CardPreview['skills'], b: PlayerCardRow['skills']) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Чи відрізняються поточні цифри/фото від збереженого знімка (тоді картку можна оновити). */
export function cardOutdated(p: CardPreview): boolean {
  const c = p.card;
  if (!c || !p.confirmed) return false;
  const photo = p.cutout_url ?? p.avatar_url;
  return (
    c.category !== p.category ||
    c.overall !== p.overall ||
    !sameSkills(p.skills, c.skills) ||
    c.photo_url !== photo ||
    c.surname !== p.surname ||
    c.country !== p.country
  );
}

/** Вікно «Моя картка» (власник із Pro) або «Картка гравця» (суперадмін — для будь-кого). */
export function CardEditor({ playerId, title, onClose, onSaved }: { playerId: string; title: string; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState<CardPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(DEFAULT_POS);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const preview = await getCardPreview(playerId);
      setP(preview);
      return preview;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, [playerId]);

  useEffect(() => {
    track('card_open');
    void load().then((preview) => {
      const c = preview?.card;
      if (c) setPos({ x: c.photo_x, y: c.photo_y, scale: c.photo_scale });
    });
  }, [load]);

  // фото без фону ще готується — перевіряємо кожні 15 с (до 10 хвилин)
  useEffect(() => {
    if (p?.photo_status !== 'pending') return;
    let n = 0;
    const t = setInterval(() => {
      if (++n > 40) return clearInterval(t);
      void load();
    }, 15000);
    return () => clearInterval(t);
  }, [p?.photo_status, load]);

  const data = useMemo<CardData | null>(
    () =>
      p && p.confirmed && p.category != null && p.overall != null
        ? {
          category: p.category,
          overall: p.overall,
          skills: p.skills,
          surname: p.surname,
          country: p.country,
          photo_url: p.cutout_url ?? p.avatar_url,
          photo_cutout: !!p.cutout_url,
          photo_x: pos.x,
          photo_y: pos.y,
          photo_scale: pos.scale,
        }
        : null,
    [p, pos],
  );
  useEffect(() => {
    if (data) preloadCard(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.photo_url]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await savePlayerCard(playerId, pos);
      track('card_save', { first: !p?.card });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  let body: React.ReactNode;
  if (!p) {
    body = error ? <p className="error">{error}</p> : <p className="muted">Завантаження…</p>;
  } else if (!p.confirmed || !data) {
    body = (
      <div className="stack">
        <p>
          <b>Картка відкриється, коли інші гравці оцінять і рівень, і навички.</b>
        </p>
        <ul className="card-editor__reqs">
          <li className={p.level_votes >= p.min_votes ? 'done' : ''}>
            Оцінки рівня: {Math.min(p.level_votes, p.min_votes)} з {p.min_votes}
          </li>
          <li className={p.skill_raters >= p.min_skill_raters ? 'done' : ''}>
            Оцінки навичок: {Math.min(p.skill_raters, p.min_skill_raters)} з {p.min_skill_raters}
          </li>
        </ul>
        <p className="hint">
          Так цифри на картці будуть підтверджені іншими гравцями. Попросіть тих, з ким ви грали, оцінити ваш рівень і навички на
          сторінці вашого профілю.
        </p>
      </div>
    );
  } else {
    const outdated = cardOutdated(p);
    const waitUntil = p.next_update_at && new Date(p.next_update_at) > new Date() ? p.next_update_at : null;
    const blocked = !!p.card && outdated && !p.unlimited && !!waitUntil;
    const pending = p.photo_status === 'pending';
    const posChanged = !!p.card && (p.card.photo_x !== pos.x || p.card.photo_y !== pos.y || p.card.photo_scale !== pos.scale);
    const nothingToSave = !!p.card && !outdated && !posChanged;
    body = (
      <div className="card-editor">
        <div className="card-editor__preview">
          <CardCanvas data={data} label={`Картка гравця ${p.surname}`} />
        </div>
        <div className="card-editor__side stack">
          {pending && (
            <p className="notice">
              ⏳ Готуємо фото без фону — зазвичай 1–3 хвилини. Вікно оновиться саме. Поки що на картці фото профілю.
            </p>
          )}
          {p.photo_status === 'failed' && (
            <p className="notice">
              Не вдалося прибрати фон із фото профілю, тому на картці звичайне фото. Спробуйте інше фото профілю — чітке, де добре видно
              голову й плечі.
            </p>
          )}
          {!p.skills && (
            <p className="hint">
              Навички оцінили {p.skill_raters} з {p.min_skill_raters} людей — поки замість цифр «—». Коли оцінять, цифри з'являться.
            </p>
          )}
          {p.card && outdated && (
            <p className="notice">
              {waitUntil && !p.unlimited
                ? `Ваш рівень змінився. Оновити картку можна раз на добу — після ${fmtDate(waitUntil)}.`
                : 'Ваш рівень, навички чи фото змінилися — збережіть, щоб оновити картку.'}
            </p>
          )}
          <fieldset className="card-editor__pos">
            <legend>Фото на картці</legend>
            <label>
              Масштаб
              <input type="range" min={0.6} max={1.6} step={0.01} value={pos.scale} onChange={(e) => setPos({ ...pos, scale: Number(e.target.value) })} />
            </label>
            <label>
              Ліворуч — праворуч
              <input type="range" min={-1} max={1} step={0.01} value={pos.x} onChange={(e) => setPos({ ...pos, x: Number(e.target.value) })} />
            </label>
            <label>
              Вгору — вниз
              <input type="range" min={-1} max={1} step={0.01} value={pos.y} onChange={(e) => setPos({ ...pos, y: Number(e.target.value) })} />
            </label>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setPos(DEFAULT_POS)}>
              Скинути положення
            </button>
          </fieldset>
          <p className="hint">
            Цифри рахуються лише з оцінок інших гравців: рівень — {p.level_votes} оцінок, навички — {p.skill_raters}. Рамка — за
            категорією. Інше фото — змініть фото профілю.
          </p>
          {error && <p className="error">{error}</p>}
          <button className="btn btn--primary" onClick={save} disabled={saving || pending || blocked || nothingToSave}>
            {saving ? 'Зберігаю…' : !p.card ? 'Створити картку' : outdated && !blocked ? 'Оновити картку' : 'Зберегти'}
          </button>
          {p.card && <p className="hint small">Збережено: {fmtDate(p.card.updated_at)}</p>}
        </div>
      </div>
    );
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      {body}
    </Modal>
  );
}
