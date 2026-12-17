# Інструкція тестувальнику (субагенту)

Проєкт: C:\Projects\padel-lvl — Padel LVL (React + Supabase). Інтерфейс українською.
Каталог кейсів: docs/TEST_CASES.md (розділ «Як запускати» описує схему qa). Інструменти: supabase/migrations/015_qa_harness.sql.
Логіка бази: supabase/migrations/001…014 (функції, RLS, представлення) — читай, щоб розуміти, звідки береться поведінка.

## Як виконувати SQL
1. Завантаж інструменти браузера ОДНИМ викликом ToolSearch:
   "select:mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__tabs_close_mcp,mcp__claude-in-chrome__computer"
2. Створи СВОЮ вкладку (tabs_create_mcp) і працюй лише в ній. Інші вкладки не чіпай — паралельно працюють інші тестувальники.
3. Відкрий https://supabase.com/dashboard/project/ukqflzakelwvxioghlsg/sql/new (лише цей проєкт padel-lvl! Інші проєкти, зокрема stalkerz_db, не відкривати й не чіпати). Зачекай ~8 с.
4. Виконуй SQL ЛИШЕ через javascript_tool (не буфер обміну, не клавіатуру — вони спільні з іншими агентами):
   ```js
   const sql = "...твій SQL як JSON-рядок...";
   const ed = window.monaco.editor.getEditors()[0]; ed.setValue(sql); await new Promise(r=>setTimeout(r,300));
   [...document.querySelectorAll('button')].find(b=>/^Run/.test(b.innerText.trim())).click();
   await new Promise(r=>setTimeout(r,2500));
   const conf=[...document.querySelectorAll('button')].find(b=>/^(Run query|Run without RLS)$/.test(b.innerText.trim())); if (conf) conf.click();
   await new Promise(r=>setTimeout(r,5000));
   JSON.stringify({grid: document.querySelector('[role=grid]')?.innerText, err: (document.body.innerText.match(/(ERROR|Error)[^\n]*(\n[^\n]*){0,3}/)||[])[0]})
   ```
   Редактор показує результат лише ОСТАННЬОГО запиту — закінчуй скрипт `select qa.report('<тестувальник>');`.
   Якщо результат ще не готовий — почекай і прочитай grid ще раз. Якщо navigate блокує діалог «Leave site?» — повтори з force: true.
5. Наприкінці закрий свою вкладку (tabs_close_mcp).

## Правила
- Мішені (гравці, на яких тестуєш) — лише через qa.fixture з твоїм префіксом (наприклад qa_f1_…). Нік: ^[a-z0-9_]{4,32}$.
- Можна діяти від імені будь-якого qa-акаунта (qa.login) як «помічника», але НЕ змінюй стан 7 основних акаунтів qa_free_1…qa_super_2:
  не відкликай їм Pro/адмінку, не голосуй/не став позначок/не пиши відгуків про їхніх гравців, не змінюй їхні профілі. Працюй на своїх фікстурах.
  Для перевірок «Pro відкликано», «адміна знято» тощо створюй окремого користувача-фікстуру (qa.fixture / qa.register) і роби це з ним.
- Реальних гравців (larin_dmytro, larin_dmytro_test1..4) не змінювати. Код застосунку й міграції НЕ змінювати.
- Скрипт має бути повторюваним: на початку qa.reset('<тестувальник>') і qa.fixture (вона очищає мішень).
- Помилка всередині DO-блоку скасовує весь блок — обгортай ризиковані виклики в qa.expect_ok / qa.expect_error, а значення читай через qa.val / qa.cnt. Краще кілька невеликих DO-блоків.
- Після qa.login роль діє до qa.logout() (або до кінця запиту). Перевірки від імені postgres (наприклад vote_events) роби після qa.logout().
- Кожен FAIL розбери: помилка в тесті (виправ скрипт і перезапусти) чи в застосунку (вкажи файл міграції й рядок, очікувану й фактичну поведінку).
- Якщо кейс неможливо автоматизувати в SQL (UI/M) — познач як SKIP з причиною, якщо тобі не доручено UI.

## Що здати
1. Фінальний скрипт збережи у C:\Projects\padel-lvl\qa\sql\<тестувальник>.sql (той, що дав фінальний звіт).
2. У відповіді: фінальний текст qa.report, таблицю «ID — PASS/FAIL/SKIP — коротко», і список знайдених дефектів застосунку з доказами. Коротко, без зайвого.
