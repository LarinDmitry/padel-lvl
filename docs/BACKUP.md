# Бэкапы базы

На Supabase Free своих бэкапов нет, поэтому раз в 3 дня GitHub Actions (`.github/workflows/backup.yml`)
снимает дамп, шифрует его и присылает файлом в Telegram. Репозиторий публичный, поэтому в GitHub
дамп не сохраняется; в логе только размер файла.

## Что в бэкапе

`padel-lvl_<дата>.tar.gz.gpg` — зашифрованный (AES-256) архив:

- `public.dump` — все наши таблицы, функции, политики и данные (схема `public`);
- `auth_storage.dump` — только данные: пользователи (`auth.users`, `auth.identities`) и список файлов Storage.

Сами файлы (фото, голос) в бэкап не входят: их немного, и они лежат в Storage отдельно.

## Включить

1. Supabase → **Connect** → **Session pooler** → скопировать строку подключения и подставить пароль БД.
   Direct connection не подойдёт: на Free он только по IPv6, а у раннеров GitHub IPv6 нет.
2. GitHub → Settings → Secrets and variables → Actions → **Secrets**:
   - `SUPABASE_DB_URL` — строка подключения из п.1;
   - `BACKUP_PASSPHRASE` — длинный случайный пароль. **Сохраните его в менеджере паролей**: без него бэкап не открыть;
   - `BACKUP_TG_BOT_TOKEN` — токен бота (можно того же, что для входа);
   - `BACKUP_TG_CHAT_ID` — ваш chat id. Напишите боту `/start`, иначе он не сможет вам писать.
3. Там же → **Variables** → `BACKUP_ENABLED` = `true`. Чтобы выключить, поставьте `false`.
4. Actions → **Backup DB** → **Run workflow**: в Telegram должен прийти файл.

## Восстановить

Понадобятся `gpg` и `pg_restore` 17-й версии. Например, через Docker:
`docker run --rm -it -v "$PWD:/b" -w /b postgres:17 bash`.

```bash
# расшифровать и распаковать (спросит BACKUP_PASSPHRASE)
gpg -d padel-lvl_2026-12-19_0130.tar.gz.gpg | tar -xz
cd padel-lvl_2026-12-19_0130

# в ПУСТОЙ проект Supabase (или после очистки схемы public):
pg_restore --no-owner --no-privileges -d "$SUPABASE_DB_URL" auth_storage.dump
pg_restore --no-owner -d "$SUPABASE_DB_URL" public.dump
```

Сначала пользователи, потом `public`: таблицы ссылаются на `auth.users`.
В новом проекте ещё нужно перенести Edge Functions и их секреты, загрузить файлы Storage и заново
создать задачу pg_cron из миграции 022 (расписание хранится в схеме `cron`, в дамп не входит).

Отдельную таблицу можно достать, не трогая базу:
`pg_restore -f - -t players --data-only public.dump`.
