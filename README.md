# Padel LVL

Открытая база игроков падел. Помогает организаторам понять, соответствует ли игрок категории турнира (D, D+, C-, C, C+, B-, B, B+, A).

Для каждого игрока собраны:

- **самооценка** игрока;
- **оценки сообщества**: анонимные, видно только распределение;
- **оценки администраторов турниров** (этап 2): открытые, с подписью, вес ×2;
- **оценка системы**: взвешенное среднее оценок сообщества и администраторов (самооценка в итог не входит);
- **рейтинги из других сервисов**: Rankedin, рейтинг УПФ, Racket ID, PADO, DropBall.

## Архитектура

| Слой | Решение | Почему |
|---|---|---|
| Фронтенд | Vite + React + TypeScript, статический сайт | Хостится бесплатно на GitHub Pages |
| Хостинг | GitHub Pages, деплой через GitHub Actions | Бесплатно, деплой на каждый push в `main` |
| База | Supabase (Postgres + Storage + Auth + Edge Functions), Free plan | 500 МБ БД, 1 ГБ файлов, встроенная авторизация для этапа 2, серверные функции для прокси |
| Без базы | Демо-режим: localStorage | Сайт работает сразу, ещё до подключения Supabase |

На бесплатном плане Supabase усыпляет проект после 7 дней без запросов. Workflow `keepalive.yml` раз в 3 дня делает лёгкий запрос, чтобы этого не случилось.

### Источники рейтингов (исследование)

| Сервис | Что есть | Как интегрировано |
|---|---|---|
| **Rankedin** | Публичный API `api.rankedin.com/v1` без ключа, CORS открыт | Поиск игрока по имени → привязка `R000…` → `Skill Rating Padel` + рейтинг федерации. Автоматически, из браузера |
| **Рейтинг УПФ** | Официальный рейтинг УПФ ведётся в Rankedin (организация 3551), DropBall показывает его же. ID игроков совпадают с Rankedin ID | Очки, место и категория берутся из `Ranking/GetRankingsAsync` по Rankedin ID. Сохраняются только для игроков из нашей базы |
| **DropBall** | Публичная страница игрока `dropball.app/player/<key>` с рейтингом и уровнем, но без CORS | Edge Function `ext-proxy` разбирает страницу по ссылке. Без функции значение вводится вручную |
| **Racket ID** | Firebase/Firestore, данные только после входа, публичных профилей нет | Ручной ввод |
| **PADO** | `api.pado.app`: поиск игроков и рейтинг (ELO и LVL = ELO/1000) только с авторизацией | Ручной ввод (ELO + LVL) |
| **Telegram** | Аватар доступен на `t.me/<username>`, если он открыт | Edge Function или `unavatar.io` → обрезка на клиенте → Storage |

Поиск в других системах по Telegram-нику невозможен: ни один сервис его не хранит публично. Поэтому Rankedin ищется по имени, а остальные сервисы привязываются ссылкой или значением.

## Структура

```
src/
  config.ts            — подключение Supabase (через env или константы)
  lib/levels.ts        — шкала уровней и описания
  lib/score.ts         — формула оценки системы (веса настраиваются)
  lib/store.ts         — хранилище: Supabase или localStorage
  lib/rankedin.ts      — Rankedin + рейтинг УПФ
  lib/telegram.ts      — @username и аватар
  lib/dropball.ts      — DropBall через прокси
  lib/sync.ts          — обновление внешних рейтингов игрока
  pages/, components/  — интерфейс
supabase/
  migrations/001_init.sql   — таблицы, view, RPC, RLS, бакет для фото
  functions/ext-proxy/      — Edge Function для DropBall и Telegram
.github/workflows/          — деплой на Pages и keep-alive
```

## Подключение базы (Supabase)

1. Зарегистрироваться на [supabase.com](https://supabase.com) и создать проект (Free).
2. **SQL Editor** → вставить `supabase/migrations/001_init.sql` → **Run**.
3. **Project Settings → API**: скопировать `Project URL` и ключ `anon public`.
4. В GitHub-репозитории: **Settings → Secrets and variables → Actions → Variables**, добавить переменные `SUPABASE_URL` и `SUPABASE_ANON_KEY`.
5. Перезапустить workflow **Deploy to GitHub Pages**. Демо-баннер пропадёт.
6. Необязательно, для DropBall и фото из Telegram через свой сервер:
   ```bash
   npx supabase login
   npx supabase functions deploy ext-proxy --no-verify-jwt --project-ref <ref>
   ```

Anon key публичный по своей природе: что можно делать с данными, определяют RLS-политики в SQL.

## Локальная разработка

```bash
npm install
npm run dev
```

Для работы с настоящей базой создайте `.env.local`:

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
```

## План

- **Этап 1 (сейчас)**: открытая таблица, добавление игроков (фото обязательно), анонимные оценки (1 браузер = 1 голос), самооценка, внешние рейтинги, шкала уровней.
- **Этап 2**: вход через Telegram (Login Widget + проверка подписи в Edge Function), голосовать могут только зарегистрированные пользователи с фото, роль «администратор турниров» с открытой оценкой, закрытие анонимной правки (RLS по `auth.uid()`), модерация.
- **Этап 3**: автообновление внешних рейтингов по расписанию (GitHub Actions или pg_cron), история уровня, проверка заявок на турнир списком, импорт участников турнира из Rankedin.
