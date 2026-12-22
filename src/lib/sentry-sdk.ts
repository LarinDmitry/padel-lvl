// Лише те, що потрібно від Sentry: іменовані імпорти дають збирачу викинути решту SDK
// (запис сесій, віджет відгуків, трасування) — чанк у рази менший, ніж import('@sentry/react') цілком.
export { captureException, init, setTag } from '@sentry/browser';
