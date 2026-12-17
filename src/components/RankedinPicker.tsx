import { useState } from 'react';
import { parseRankedinId, rankedinProfileUrl, searchRankedin, type RankedinCandidate } from '../lib/rankedin';

interface Props {
  value: string | null;
  defaultQuery: string;
  onChange: (rankedinId: string | null) => void;
}

export function RankedinPicker({ value, defaultQuery, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RankedinCandidate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    const q = (query || defaultQuery).trim();
    const direct = parseRankedinId(q);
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
        <button type="button" className="btn btn--sm" onClick={() => onChange(null)}>
          Отвязать
        </button>
      </div>
    );
  }

  return (
    <div className="picker">
      <div className="row gap">
        <input
          value={query}
          placeholder={defaultQuery ? `Имя латиницей, например «${defaultQuery}», или ссылка на профиль` : 'Имя латиницей или ссылка на профиль'}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
        <button type="button" className="btn" onClick={search} disabled={loading}>
          {loading ? 'Ищу…' : 'Найти'}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {results && results.length === 0 && <p className="hint">Никого не нашли. Попробуйте имя латиницей или вставьте ссылку на профиль.</p>}
      {results && results.length > 0 && (
        <ul className="picker__list">
          {results.map((r) => (
            <li key={r.rankedinId}>
              <button type="button" onClick={() => onChange(r.rankedinId)}>
                {r.country && <span className="flag">{r.country.toUpperCase()}</span>}
                <b>{r.name}</b>
                <span className="muted">{r.info || r.rankedinId}</span>
              </button>
              <a href={rankedinProfileUrl(r.rankedinId)} target="_blank" rel="noreferrer" title="Открыть профиль">
                ↗
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
