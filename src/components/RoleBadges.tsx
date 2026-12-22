import type { PlayerBadges } from '../lib/types';

/** Шестикутник з літерою: «A» — адміністратор, «T» — тренер. */
function HexBadge({ letter, label, className, size }: { letter: string; label: string; className: string; size: number }) {
  return (
    <span className="badge-tip" data-tip={label} tabIndex={0}>
      <svg className={className} width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label}>
        <path d="M12 1.5 21.1 6.75v10.5L12 22.5 2.9 17.25V6.75Z" />
        <text x="12" y="16.3" textAnchor="middle" fontSize="12" fontWeight="800">
          {letter}
        </text>
      </svg>
    </span>
  );
}

/** Значки ролей біля імені: «T» — тренер (#12), «A» — адміністратор, PRO — чинна підписка. Підказка — одразу при наведенні. */
export function RoleBadges({ badges, size = 18 }: { badges: PlayerBadges; size?: number }) {
  if (!badges.is_admin && !badges.is_pro && !badges.is_coach) return null;
  return (
    // тап по значку в рядку таблиці показує підказку (фокус), а не відкриває профіль (COACH-04)
    <span className="role-badges" onClick={(e) => e.stopPropagation()}>
      {badges.is_coach && <HexBadge letter="T" label="Тренер" className="admin-badge coach-badge" size={size} />}
      {badges.is_admin && <HexBadge letter="A" label="Адміністратор" className="admin-badge" size={size} />}
      {badges.is_pro && (
        <span className="badge-tip" data-tip="Користувач Pro" tabIndex={0}>
          <span className="pro-tag pro-tag--inline">PRO</span>
        </span>
      )}
    </span>
  );
}
