# Резервні копії бази

На Supabase Free власних резервних копій немає, тому раз на 3 дні GitHub Actions (`.github/workflows/backup.yml`)
знімає дамп, шифрує його й надсилає файлом у Telegram. Репозиторій публічний, тому в GitHub
дамп не зберігається; у лозі лише розмір файлу.

## Що в копії

`padel-lvl_<дата>.tar.gz.gpg` — зашифрований (AES-256) архів:

- `public.dump` — усі наші таблиці, функції, політики й дані (схема `public`);
- `auth_storage.dump` — лише дані: користувачі (`auth.users`, `auth.identities`) і список файлів Storage.

Самі файли (фото, голос) до копії не входять: їх небагато, і вони лежать у Storage окремо.

## Увімкнути

1. Supabase → **Connect** → **Session pooler** → скопіювати рядок підключення й підставити пароль БД.
   Direct connection не підійде: на Free він лише через IPv6, а в раннерів GitHub IPv6 немає.
2. GitHub → Settings → Secrets and variables → Actions → **Secrets**:
   - `SUPABASE_DB_URL` — рядок підключення з п. 1;
   - `BACKUP_PASSPHRASE` — довгий випадковий пароль. **Збережіть його в менеджері паролів**: без нього копію не відкрити;
   - `BACKUP_TG_BOT_TOKEN` — токен бота (можна того самого, що для входу);
   - `BACKUP_TG_CHAT_ID` — ваш chat id. Напишіть боту `/start`, інакше він не зможе вам писати.
3. Там само → **Variables** → `BACKUP_ENABLED` = `true`. Щоб вимкнути, поставте `false`.
4. Actions → **Backup DB** → **Run workflow**: у Telegram має прийти файл.

## Відновити

Знадобляться `gpg` і `pg_restore` 17-ї версії. Наприклад, через Docker:
`docker run --rm -it -v "$PWD:/b" -w /b postgres:17 bash`.

```bash
# розшифрувати й розпакувати (запитає BACKUP_PASSPHRASE)
gpg -d padel-lvl_2026-12-19_0130.tar.gz.gpg | tar -xz
cd padel-lvl_2026-12-19_0130

# у ПОРОЖНІЙ проєкт Supabase (або після очищення схеми public):
pg_restore --no-owner --no-privileges -d "$SUPABASE_DB_URL" auth_storage.dump
pg_restore --no-owner -d "$SUPABASE_DB_URL" public.dump
```

Спочатку користувачі, потім `public`: таблиці посилаються на `auth.users`.
У новому проєкті ще треба перенести Edge Functions і їхні секрети, завантажити файли Storage й заново
створити задачі pg_cron з міграцій 022 і 023 (розклад зберігається в схемі `cron`, до дампу не входить).

Окрему таблицю можна дістати, не чіпаючи бази:
`pg_restore -f - -t players --data-only public.dump`.
