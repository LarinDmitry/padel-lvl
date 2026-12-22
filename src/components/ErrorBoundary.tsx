import { Component, type ReactNode } from 'react';
import { reportError } from '../lib/sentry';

/**
 * Якщо сторінка впала під час рендера (або не завантажився її код) — замість білого екрана показуємо
 * зрозуміле повідомлення з кнопкою. Скидається, коли змінюється resetKey (перехід на іншу сторінку).
 */
export class ErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    reportError(error);
  }

  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    return (
      <div className="page narrow stack">
        <h1>{offline ? "Немає з'єднання" : 'Сторінку не вдалося відкрити'}</h1>
        <p className="muted">
          {offline
            ? "Перевірте інтернет і спробуйте ще раз."
            : 'Можливо, сайт щойно оновився. Оновіть сторінку — зазвичай це допомагає.'}
        </p>
        <p>
          <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
            Оновити сторінку
          </button>
        </p>
      </div>
    );
  }
}
