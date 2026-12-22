import { useEffect, useMemo, useState } from 'react';
import { getBadWordPatterns } from '../lib/api';
import { compilePatterns, splitProfanity, splitWords } from '../lib/profanity';

/**
 * Текст, у якому слова зі списку модерації розмиті; клік по слову проявляє його.
 * bad — готовий список слів від бази (відгуки); без нього — шаблони зі списку модерації (лише адміністраторам).
 */
export function BlurText({ text, bad }: { text: string; bad?: string[] }) {
  const [patterns, setPatterns] = useState<string[]>([]);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (bad) return;
    getBadWordPatterns().then(setPatterns).catch(() => setPatterns([]));
  }, [bad]);
  const parts = useMemo(
    () => (bad ? splitWords(text, new Set(bad)) : splitProfanity(text, compilePatterns(patterns))),
    [text, patterns, bad],
  );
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
