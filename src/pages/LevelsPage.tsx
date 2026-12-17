import { LevelBadge } from '../components/LevelBadge';
import { LEVELS } from '../lib/levels';
import { SCORE_CONFIG } from '../lib/score';

export function LevelsPage() {
  return (
    <div className="page narrow">
      <h1>Рівні гравців</h1>
      <p>
        Шкала повторює турнірні категорії. Описи приблизні: вони допомагають оцінювати однаково. Колонка «≈ 0–7» показує
        орієнтир за популярною числовою шкалою (Playtomic і подібні застосунки). Шкали різних сервісів напряму одна в одну
        не перекладаються.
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

      <h2>Як рахується оцінка системи</h2>
      <ul>
        <li>
          <b>Оцінки спільноти</b>: голосувати можуть лише зареєстровані гравці з фото, кожен голос прив'язаний до профілю.
          Усі бачать розподіл, користувачі Pro бачать, хто як голосував.
        </li>
        <li>
          <b>Оцінки адміністраторів турнірів</b>: відкриті для всіх, з іменем; вага ×{SCORE_CONFIG.ADMIN_WEIGHT}.
        </li>
        <li>
          <b>Самооцінка</b> показується поруч, але в підсумок не входить.
        </li>
        <li>
          <b>Зовнішні рейтинги</b> (Rankedin, УПФ, Racket ID, PADO, DropBall) показуються для порівняння в Pro і в
          підсумок не входять: у кожного сервісу своя шкала.
        </li>
      </ul>
      <p className="muted">
        Підсумок = зважене середнє індексів рівнів (D = 1 … A = 9), округлюється до найближчої категорії. Якщо оцінок менше{' '}
        {SCORE_CONFIG.MIN_CONFIDENT_VOTES}, бейдж показується блідим.
      </p>
    </div>
  );
}
