interface Props {
  src: string | null | undefined;
  name: string;
  size?: number;
}

export function Avatar({ src, name, size = 40 }: Props) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {src ? <img src={src} alt={name} loading="lazy" /> : initials}
    </span>
  );
}
