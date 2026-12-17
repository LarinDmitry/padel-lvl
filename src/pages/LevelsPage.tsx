import { LevelBadge } from '../components/LevelBadge';
import { LEVELS } from '../lib/levels';
import { SCORE_CONFIG } from '../lib/score';

export function LevelsPage() {
  return (
    <div className="page narrow">
      <h1>Уровни игроков</h1>
      <p>
        Шкала повторяет турнирные категории. Описания примерные: они помогают оценивать одинаково. Колонка «≈ 0–7»
        показывает ориентир по популярной числовой шкале (Playtomic и похожие приложения). Шкалы разных сервисов
        напрямую не переводятся друг в друга.
      </p>
      <div className="levels">
        {LEVELS.map((l) => (
          <article key={l.value} className="card level-card">
            <LevelBadge value={l.value} size="lg" />
            <div>
              <h3>
                {l.title} <span className="muted small">{l.approx}</span>
              </h3>
              <p>{l.description}</p>
            </div>
          </article>
        ))}
      </div>

      <h2>Как считается оценка системы</h2>
      <ul>
        <li>
          <b>Оценки сообщества</b>: анонимные, видно только распределение.
        </li>
        <li>
          <b>Оценки администраторов турниров</b> (2-й этап): открытые, с именем; вес ×{SCORE_CONFIG.ADMIN_WEIGHT}.
        </li>
        <li>
          <b>Самооценка</b> показывается рядом, но в итог не входит.
        </li>
        <li>
          <b>Внешние рейтинги</b> (Rankedin, УПФ, Racket ID, PADO, DropBall) показываются для сравнения и в итог не
          входят: у каждого сервиса своя шкала.
        </li>
      </ul>
      <p className="muted">
        Итог = взвешенное среднее индексов уровней (D = 1 … A = 9), округляется до ближайшей категории. Если оценок
        меньше {SCORE_CONFIG.MIN_CONFIDENT_VOTES}, бейдж показывается бледным.
      </p>
    </div>
  );
}
