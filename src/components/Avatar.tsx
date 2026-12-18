interface Props {
  src: string | null | undefined;
  name: string;
  size?: number;
  /** Головне фото сторінки (LCP): вантажити одразу й з високим пріоритетом. За замовчуванням — ліниво. */
  eager?: boolean;
}

export function Avatar({ src, name, size = 40, eager = false }: Props) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {src ? (
        <img
          src={src}
          alt={name}
          width={size}
          height={size}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          {...(eager ? { fetchpriority: 'high' } : {})}
        />
      ) : (
        initials
      )}
    </span>
  );
}
