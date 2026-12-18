import { useEffect, useMemo, useState } from 'react';
import { BlurText } from '../components/BlurText';
import { addBadWord, listBadWords, removeBadWord, type BadWord } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';

/** Список слов, которые размываются в отзывах. Редактируют администраторы и суперадмин. */
export function ModerationPage() {
  const { isAdmin } = useAuth();
  const [words, setWords] = useState<BadWord[] | null>(null);
  const [input, setInput] = useState('');
  const [filter, setFilter] = useState('');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listBadWords()
      .then(setWords)
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (words ?? []).filter((w) => !f || w.pattern.includes(f));
  }, [words, filter]);

  if (!isAdmin) return <p className="page muted">Сторінка доступна лише адміністраторам.</p>;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const items = input
      .toLowerCase()
      .split(/[\s,;]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    if (!items.length) return;
    void run(async () => {
      for (const w of items) await addBadWord(w);
      setInput('');
    });
  };

  return (
    <div className="page narrow">
      <h1>Модерація відгуків</h1>
      <p className="hint">
        Слова з цього списку у відгуках розмиваються, як спойлер у Telegram: читач може натиснути й побачити слово. Порівняння завжди
        в нижньому регістрі, латинські «двійники» (x, y, a, o, e, p, c…) та ё/і/ї/є прирівнюються до кириличних літер.
      </p>
      <p className="hint">
        Шаблон без зірочки означає «слово починається з…» (<code>бля</code> спрацює і на «блядь»). Зірочка <code>*</code> — будь-які
        символи: <code>*еб*</code> знайде корінь усередині слова, але й зачепить «хлеба», тож обережно.
      </p>

      <form className="card add-admin" onSubmit={add}>
        <input value={input} placeholder="Нові слова через пробіл або кому" onChange={(e) => setInput(e.target.value)} />
        <button type="submit" className="btn btn--primary" disabled={busy || !input.trim()}>
          Додати
        </button>
      </form>

      <div className="card">
        <label className="stack">
          <span className="muted small">Перевірити текст</span>
          <input value={preview} placeholder="Введіть фразу, щоб побачити, що буде приховано" onChange={(e) => setPreview(e.target.value)} />
        </label>
        {preview && (
          <p>
            <BlurText key={words?.length} text={preview} />
          </p>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {!words && !error && <p className="muted">Завантаження…</p>}
      {words && (
        <>
          <div className="row between moderation__words-head">
            <h2>Слова ({words.length})</h2>
            <input className="small-input" value={filter} placeholder="Пошук" onChange={(e) => setFilter(e.target.value)} />
          </div>
          <div className="word-list">
            {shown.map((w) => (
              <span key={w.pattern} className="word-chip" title={`Додано ${fmtDate(w.created_at, false)}`}>
                {w.pattern}
                <button className="icon-btn small" disabled={busy} title="Видалити" onClick={() => run(() => removeBadWord(w.pattern))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
