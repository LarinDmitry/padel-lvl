# Тема «Файтинг 90-х» — промпт для фону постера

## Як користуватися

1. Відкрийте ChatGPT (генерація зображень) або Google Flow.
2. Вставте один із промптів нижче (англійською — так нейромережі розуміють точніше).
3. Формат — **вертикальний 4:5** (1080×1350). Якщо сервіс не дає 4:5, беріть 3:4 або 2:3 — код обріже по центру.
4. Збережіть найкращий варіант як `bg.webp` у `poster/templates/<ключ>/` (див. `poster/README.md`, розділ «Нова тема»).
5. Перерендерте постер: `node poster/render.mjs <ключ> out.png`.

**Важливо:** просимо лише фон — без людей, тексту й логотипів. Фото гравців, букви, шкали й голоси накладає код: нейромережа плутає літери й цифри та спотворює обличчя.

## Як розташовані елементи на постері (щоб фон не заважав)

- Верх (0–15%) — заголовок «ПРОГНОЗ МАТЧУ».
- Середина (15–47%) — фото гравців і «VS» по центру. Тут фон має бути темним і спокійним.
- Низ (47–100%) — таблички з навичками й голосами, вони напівпрозорі. Тут фон теж має бути темним.
- Яскраве (вогонь, смолоскипи) — по краях і в самому низу.

---

## Промпт 1 — Храмове подвір'я (рекомендую)

```
Vertical 4:5 background for a 1990s arcade fighting game versus screen. Ancient stone temple courtyard at night, massive carved grey-blue stone walls and pillars with cracks and moss, two tall burning braziers on the far left and far right edges, glowing embers and sparks floating in the air, fiery orange glow rising from the bottom edge, cold blue moonlight from above, low fog on the stone floor. Gritty, high-contrast, cinematic, early-90s digitized arcade look mixed with realistic textures. The center of the image is an empty dark stage, calm and uncluttered. No people, no characters, no creatures, no text, no letters, no numbers, no logos, no emblems, no symbols.
```

## Промпт 2 — Тронна зала зі смолоскипами

```
Vertical 4:5 background for a retro 1990s arcade fighting game arena. Dark torch-lit throne hall carved from black stone, tall columns fading into darkness, tattered dark red banners without any symbols hanging on the walls, wall torches on the left and right edges casting warm orange light, dust and embers in the air, polished stone floor with reflections, deep shadows in the center. Moody, menacing, high contrast, cinematic, digitized arcade aesthetic. Empty dark central area. No people, no characters, no text, no letters, no numbers, no logos, no emblems, no symbols.
```

## Промпт 3 — Арена на скелі під червоним місяцем

```
Vertical 4:5 background for a 1990s arcade fighting game versus screen. Ancient stone arena on a cliff edge at night, huge blood-red moon low in a dark stormy sky, jagged mountains in the distance, stone statues silhouettes without faces at the far edges, burning torches on both sides, ash and embers drifting, orange fire glow from below, heavy atmosphere. Gritty, cinematic, high contrast, early-90s arcade style. Center of the image dark and empty. No people, no characters, no text, no letters, no numbers, no logos, no emblems, no symbols.
```

---

## Якщо результат не той

- Забагато деталей у центрі → допишіть: `keep the middle of the image very dark and empty`.
- З'явився текст або знак → допишіть: `absolutely no writing, no runes, no glyphs`.
- Занадто світло → `darker, low-key lighting, deep black shadows`.
- Хочеться більше «аркади» → `pixelated 16-bit sprite-like texture, limited color palette`.
