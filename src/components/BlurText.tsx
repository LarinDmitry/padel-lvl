import { useEffect, useMemo, useState } from 'react';
import { getBadWordPatterns } from '../lib/api';
import { compilePatterns, splitProfanity } from '../lib/profanity';

/** Текст, в котором слова из списка модерации размыты; клик по слову проявляет его. */
export function BlurText({ text }: { text: string }) {
  const [patterns, setPatterns] = useState<string[]>([]);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  useEffect(() => {
    getBadWordPatterns().then(setPatterns).catch(() => setPatterns([]));
  }, []);
  const parts = useMemo(() => splitProfanity(text, compilePatterns(patterns)), [text, patterns]);
  return (
    <>
      {parts.map((p, i) =>
        p.bad && !revealed.has(i) ? (
          <span
            key={i}
            className="spoiler"
            role="button"
            tabIndex={0}
            title="Приховане слово — натисніть, щоб показати"
            onClick={() => setRevealed(new Set(revealed).add(i))}
            onKeyDown={(e) => e.key === 'Enter' && setRevealed(new Set(revealed).add(i))}
          >
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
