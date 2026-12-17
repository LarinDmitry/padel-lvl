import type { PlayerBadges } from '../lib/types';

/** Значки ролей возле имени: «A» в шестиугольнике — администратор, PRO — действующая подписка. */
export function RoleBadges({ badges, size = 18 }: { badges: PlayerBadges; size?: number }) {
  if (!badges.is_admin && !badges.is_pro) return null;
  return (
    <span className="role-badges">
      {badges.is_admin && (
        <svg className="admin-badge" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Адміністратор">
          <title>Адміністратор</title>
          <path d="M12 1.5 21.1 6.75v10.5L12 22.5 2.9 17.25V6.75Z" />
          <text x="12" y="16.3" textAnchor="middle" fontSize="12" fontWeight="800">
            A
          </text>
        </svg>
      )}
      {badges.is_pro && (
        <span className="pro-tag pro-tag--inline" title="Користувач Pro">
          PRO
        </span>
      )}
    </span>
  );
}
