import { useEffect, useState } from 'react';
import { getCutoutInfo, replaceCutout, type CutoutInfo } from '../lib/api';
import { CUTOUT_MIN_HEIGHT, downloadAsPng, prepareCutout, type PreparedCutout } from '../lib/cutout';

/** Вирізане фото гравця (для картки й постера прогнозу): перегляд і ручна заміна. Лише суперадмін. */
export function CutoutAdmin(props: { playerId: string; surname: string; onChanged?: () => void }) {
  const { playerId, surname, onChanged } = props;
  const [info, setInfo] = useState<CutoutInfo | null>(null);
  const [draft, setDraft] = useState<(PreparedCutout & { preview: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const load = () =>
    getCutoutInfo(playerId)
      .then(setInfo)
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId]);

  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.preview); }, [draft]);

  const pick = async (file: File) => {
    setError(null);
    setDone(false);
    try {
      const p = await prepareCutout(file);
      setDraft({ ...p, preview: URL.createObjectURL(p.blob) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      await replaceCutout(playerId, draft.blob);
      setDraft(null);
      setDone(true);
      await load();
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const dl = (url: string, name: string) => downloadAsPng(url, name).catch((e) => setError((e as Error).message));

  if (!info) return error ? <section className="card"><p className="error">{error}</p></section> : null;

  const status = info.manual_at
    ? `замінено вручну ${new Date(info.manual_at).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' })}`
    : info.error
      ? `помилка вирізання: ${info.error}`
      : info.current
        ? 'вирізано автоматично'
        : info.pending
          ? 'чекає на вирізання'
          : 'немає';

  return (
    <section className="card cutout-admin">
      <h2>
        Вирізане фото <span className="tag">суперадмін</span>
      </h2>
      <p className="hint">
        Використовується на картці гравця й на постері прогнозу матчу. Стан: <b>{status}</b>.
      </p>

      <div className="cutout-admin__row">
        <figure>
          {info.photo_url ? <img src={info.photo_url} alt="" /> : <div className="cutout-admin__empty">—</div>}
          <figcaption>Фото профілю</figcaption>
        </figure>
        <figure>
          <div className="cutout-admin__checker">
            {info.current && info.cutout_url ? <img src={info.cutout_url} alt="" /> : <div className="cutout-admin__empty">—</div>}
          </div>
          <figcaption>Вирізане зараз</figcaption>
        </figure>
        {draft && (
          <figure>
            <div className="cutout-admin__checker cutout-admin__checker--new">
              <img src={draft.preview} alt="" />
            </div>
            <figcaption>
              Нове · {draft.width}×{draft.height}
            </figcaption>
          </figure>
        )}
      </div>

      {draft && draft.height < CUTOUT_MIN_HEIGHT && (
        <p className="hint">
          Висота лише {draft.height} px — на постері й картці може бути нечітко. Якщо є оригінал фото більшого розміру, краще вирізати з
          нього.
        </p>
      )}

      <div className="cutout-admin__actions">
        {info.photo_url && (
          <button className="btn btn--sm" onClick={() => void dl(info.photo_url!, `${surname}-фото.png`)}>
            Завантажити фото профілю
          </button>
        )}
        {info.current && info.cutout_url && (
          <button className="btn btn--sm" onClick={() => void dl(info.cutout_url!, `${surname}-вирізане.png`)}>
            Завантажити вирізане
          </button>
        )}
        <label className="btn btn--sm">
          {draft ? 'Обрати інший файл' : 'Замінити вирізане фото…'}
          <input
            type="file"
            accept="image/png,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pick(f);
              e.target.value = '';
            }}
          />
        </label>
        {draft && (
          <>
            <button className="btn btn--sm btn--primary" disabled={busy} onClick={() => void save()}>
              {busy ? 'Зберігаю…' : 'Зберегти нове'}
            </button>
            <button className="btn btn--sm" disabled={busy} onClick={() => setDraft(null)}>
              Скасувати
            </button>
          </>
        )}
      </div>

      {done && <p className="hint">Готово: нове вирізане фото вже на картці й піде в наступні постери.</p>}
      {error && <p className="error">{error}</p>}

      <details className="hint">
        <summary>Як виправити в Photoshop</summary>
        <ol>
          <li>Завантажте фото профілю (або візьміть оригінал більшого розміру, якщо є).</li>
          <li>«Вибрати об'єкт» або «Видалити фон», потім «Вибрати й маскувати» — підчистіть волосся й плечі.</li>
          <li>Кадр — голова й плечі, як у поточного вирізаного фото.</li>
          <li>Експорт: PNG із прозорістю («Файл → Експорт → Швидкий експорт у PNG»).</li>
          <li>«Замінити вирізане фото…» → перевірте попередній перегляд → «Зберегти нове».</li>
        </ol>
        Нове фото профілю гравця знову виріжеться автоматично й замінить ручне.
      </details>
    </section>
  );
}
