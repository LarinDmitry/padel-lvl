import { LevelBadge } from '../components/LevelBadge';
import { LEVELS } from '../lib/levels';
import { SCORE_CONFIG } from '../lib/score';

export function LevelsPage() {
  return (
    <div className="page narrow">
      <h1>Рівні гравців</h1>
      <p>
        Шкала повторює турнірні категорії. Описи приблизні: вони допомагають оцінювати однаково.
      </p>
      <div className="levels">
        {LEVELS.map((l) => (
          <article key={l.value} className="card level-card">
            <LevelBadge value={l.value} size="lg" />
            <div>
              <h2>
                {l.title} <span className="muted small">· індекс {l.value}</span>
              </h2>
              <p>{l.description}</p>
            </div>
          </article>
        ))}
      </div>

      <h2>Як рахується оцінка системи</h2>
      <ul className="levels-how">
        <li>
          <b>Оцінки спільноти</b>: оцінювати можуть лише зареєстровані гравці з фото, кожна оцінка прив'язана до профілю.
          Усі бачать розподіл, користувачі Pro бачать, хто як оцінив.
        </li>
        <li>
          <b>Оцінки адміністраторів турнірів</b> теж входять у підсумок.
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
        Підсумок — середнє всіх оцінок за шкалою D = 1 … A = 9, округлене до найближчого рівня шкали: число біля рівня в
        списку й у профілі (напр. «C 4,6») — саме це середнє. Якщо оцінок менше{' '}
        {SCORE_CONFIG.MIN_CONFIDENT_VOTES}, значок рівня блідий.
      </p>
    </div>
  );
}
