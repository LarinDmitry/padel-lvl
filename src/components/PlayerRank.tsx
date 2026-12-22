import { useEffect, useState } from 'react';
import { getPlayerRank, type PlayerRank as Rank } from '../lib/api';
import { fmtNum, plural } from '../lib/format';
import { LEVELS, levelByValue } from '../lib/levels';
import { regionShort } from '../lib/regions';
import { href } from '../lib/router';
import { RANK_MIN_GROUP } from '../lib/score';

/**
 * Місце в рейтингу (ідея 2): «3-й з 12 серед C · 2-й з 8 · Київська обл. · сильніший за 70% гравців C · ↑2 за тиждень».
 * Своє місце бачить кожен власник, чуже — Pro і суперадмін; решті — замок.
 * Показується лише рейтинговим гравцям (≥ 3 оцінки рівня).
 */
export function PlayerRank({ playerId, system, canSee }: { playerId: string; system: number | null; canSee: boolean }) {
  // undefined — ще завантажується, null — немає даних
  const [rank, setRank] = useState<Rank | null | undefined>(undefined);

  useEffect(() => {
    setRank(undefined);
    if (!canSee) return;
    getPlayerRank(playerId)
      .then(setRank)
      .catch(() => setRank(null));
  }, [playerId, canSee, system]);

  if (!canSee) {
    return (
      <p className="rank rank--locked small">
        <span className="label">Місце в рейтингу</span>
        <span aria-hidden="true">🔒 </span>
        <a href={href.pro()} data-from="rank">
          доступне в Pro
        </a>
      </p>
    );
  }
  // поки завантажується — тримаємо місце під блоком, щоб опис рівня нижче не стрибав (PRO-CARD-12)
  if (rank === undefined) {
    return (
      <p className="rank small" aria-busy="true">
        <span className="label">Місце в рейтингу</span>
        <span className="rank__item muted">…</span>
      </p>
    );
  }
  if (!rank || !rank.rated) return null;

  const { letter, place, total, weaker, region, region_place, region_total, week_change, sys } = rank;
  const parts: React.ReactNode[] = [];
  if (total >= RANK_MIN_GROUP) {
    parts.push(
      <span key="cat">
        <b>{place}-й</b> з {total} серед {letter}
      </span>,
    );
    if (region && region_place != null && region_total != null) {
      parts.push(
        region_total >= RANK_MIN_GROUP ? (
          <span key="reg">
            <b>{region_place}-й</b> з {region_total} · {regionShort(region)}
          </span>
        ) : (
          <span key="reg" className="muted">
            {regionShort(region)}: поки мало гравців {letter}
          </span>
        ),
      );
    }
    // «вище за X%» — частка інших гравців букви з нижчим рівнем; без роду (TEXTS-03), і в лідера теж (PRO-CARD-03)
    if (weaker > 0) parts.push(<span key="pct">вище за {Math.round((weaker / (total - 1)) * 100)}% гравців {letter}</span>);
    if (week_change) {
      parts.push(
        <span key="week" className={week_change > 0 ? 'rank__up' : 'rank__down'}>
          {week_change > 0 ? '↑' : '↓'}
          {' '}на {Math.abs(week_change)} {plural(Math.abs(week_change), ['місце', 'місця', 'місць'])} за тиждень
        </span>,
      );
    }
  } else {
    parts.push(
      <span key="few" className="muted">
        у категорії {letter} поки мало рейтингових гравців
      </span>,
    );
  }

  // до наступного ступеня шкали (C → C+): межа округлення рівня системи
  const cur = levelByValue(sys);
  const next = cur && LEVELS.find((l) => l.value === cur.value + 1);
  if (cur && next) parts.push(<span key="next">до {next.code} — ще {fmtNum(cur.value + 0.5 - sys, 2)} ступеня шкали</span>);

  return (
    <p className="rank small">
      <span className="label">Місце в рейтингу</span>
      {parts.map((p, i) => (
        <span key={i} className="rank__item">
          {p}
        </span>
      ))}
    </p>
  );
}
