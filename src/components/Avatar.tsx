import { useState } from 'react';

interface Props {
  src: string | null | undefined;
  name: string;
  size?: number;
  /** Головне фото сторінки (LCP): вантажити одразу й з високим пріоритетом. За замовчуванням — ліниво. */
  eager?: boolean;
  /** Поруч уже написане ім'я — alt порожній, щоб читач екрана не повторював його (A11Y-PERF-08). */
  decorative?: boolean;
}

export function Avatar({ src, name, size = 40, eager = false, decorative = false }: Props) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  // фото не завантажилося (видалене зі сховища, битий адрес) — ініціали замість значка битої картинки (GUEST-UI-06)
  const [broken, setBroken] = useState<string | null>(null);
  const showImg = !!src && broken !== src;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {showImg ? (
        <img
          src={src}
          alt={decorative ? '' : name}
          width={size}
          height={size}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setBroken(src)}
          {...(eager ? { fetchpriority: 'high' } : {})}
        />
      ) : (
        initials
      )}
    </span>
  );
}
