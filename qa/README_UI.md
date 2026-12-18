# Інструкція UI-тестувальнику (субагенту)

Каталог кейсів: docs/TEST_CASES.md, розділи «3a» і «3b». Виконуй лише те, що в завданні.

## Браузер
1. Завантаж інструменти ОДНИМ викликом ToolSearch:
   "select:mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__find,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__read_console_messages,mcp__claude-in-chrome__file_upload,mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__tabs_close_mcp"
2. Створи СВОЮ вкладку (tabs_create_mcp) і працюй лише в ній. Чужі вкладки не чіпай (вкладка 140812912 — користувача).
3. Origin: живий сайт https://larindmitry.github.io/padel-lvl/ — у браузері вже увійшов суперадмін. Тестовий вхід доступний лише йому,
   тому роль перемикай на #/qa (кнопки ролей); з тестової ролі можна одразу перейти в іншу. Сесія одна на весь браузер:
   паралельно з тобою ніхто не працює. НЕ натискай «Вийти» (повернутися в суперадміна без Telegram буде неможливо).
   Гостьовий вигляд (без входу) дивись на окремому origin http://localhost:4190/ (локальна збірка, там ніхто не увійшов).
4. НАПРИКІНЦІ ОБОВ'ЯЗКОВО: жовта смуга → «повернутися до @larin_dmytro» (або #/qa → «Повернутися до @larin_dmytro»).
   Перевір, що в шапці «Дмитро SUPERADMIN».
5. Скріншоти з scale ≤ 0.6. Після важливих дій перевіряй консоль (read_console_messages з pattern "error|Error|Refused|CSP").
6. Файл для завантаження фото: C:\Users\larin\AppData\Local\Temp\claude\s\821325729021\scratchpad\ui\test-photo.jpg (file_upload у input[type=file]).
7. Не викликай діалоги alert/confirm. Не відкривай камеру й мікрофон (запис голосу пропусти — SKIP).
8. Наприкінці закрий свою вкладку.

## Правила
- Змінюй дані лише на мішенях qa_uit_* і на своїх нових qa_ui_* акаунтах. Реальних гравців (larin_dmytro, larin_dmytro_test*) не змінюй.
- Код застосунку не змінюй. Знайдену помилку опиши: кроки, очікування, факт, скріншот/текст, консоль; за можливості — файл і рядок у src/.
- Якщо кейс неможливо виконати — SKIP з причиною.

## Що здати
Таблиця «ID — PASS/FAIL/SKIP — коротко» і список дефектів з доказами. Коротко.
