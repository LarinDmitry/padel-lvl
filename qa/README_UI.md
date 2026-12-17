# Інструкція UI-тестувальнику (субагенту)

Каталог кейсів: docs/TEST_CASES.md, розділ «3a. Фронтенд (UI)». Виконуй лише свій розділ.

## Браузер
1. Завантаж інструменти ОДНИМ викликом ToolSearch:
   "select:mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__find,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__read_console_messages,mcp__claude-in-chrome__file_upload,mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__tabs_close_mcp"
2. Створи СВОЮ вкладку (tabs_create_mcp) і працюй лише в ній. Паралельно працюють інші тестувальники — чужі вкладки не чіпай.
3. Працюй ЛИШЕ на своєму origin (порт дано в завданні): http://localhost:<порт>/#/ . Сесія зберігається окремо для кожного порту.
   Не відкривай larindmitry.github.io (там увійшов справжній суперадмін), якщо це не твоє завдання.
4. Вхід: #/qa → кнопка ролі. Вікно тестового входу вже відкрите суперадміном. Не натискай «Закрити».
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
