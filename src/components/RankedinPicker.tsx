import { useState } from 'react';
import { parseRankedinId, rankedinProfileUrl, searchRankedin, type RankedinCandidate } from '../lib/rankedin';

interface Props {
  value: string | null;
  /** Уже збережений профіль: відв'язати не можна. */
  locked?: boolean;
  defaultQuery: string;
  onChange: (rankedinId: string | null) => void;
}

export function RankedinPicker({ value, locked, defaultQuery, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RankedinCandidate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    const q = (query || defaultQuery).trim();
    const direct = parseRankedinId(q);
    if (!direct && /R\d{13,}/i.test(q)) {
      setError('Rankedin ID — літера R і від 6 до 12 цифр. Перевірте, чи не зайва цифра.');
      return;
    }
    if (direct) {
      onChange(direct);
      setResults(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setResults(await searchRankedin(q));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (value) {
    return (
      <div className="picked">
        <a href={rankedinProfileUrl(value)} target="_blank" rel="noreferrer">
          {value} ↗
        </a>
        {locked ? (
          <span className="muted small">прив'язано, змінити не можна</span>
        ) : (
          <button type="button" className="btn btn--sm" onClick={() => onChange(null)}>
            Відв'язати
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="picker">
      <div className="row gap">
        <input
          value={query}
          placeholder="Ім'я латиницею або посилання на профіль"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
        <button type="button" className="btn" onClick={search} disabled={loading}>
          {loading ? 'Шукаю…' : 'Знайти'}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {results && results.length === 0 && <p className="hint">Нікого не знайшли. Спробуйте ім'я латиницею або вставте посилання на профіль.</p>}
      {results && results.length > 0 && (
        <ul className="picker__list">
          {results.map((r) => (
            <li key={r.rankedinId}>
              <button type="button" onClick={() => onChange(r.rankedinId)}>
                {r.country && <span className="flag">{r.country.toUpperCase()}</span>}
                <b>{r.name}</b>
                <span className="muted">{r.info || r.rankedinId}</span>
              </button>
              <a href={rankedinProfileUrl(r.rankedinId)} target="_blank" rel="noreferrer" title="Відкрити профіль">
                ↗
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
