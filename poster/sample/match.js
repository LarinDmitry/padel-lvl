// Приклад даних для перегляду шаблону (вигадані гравці; без фото — силует-заглушка).
// Справжні дані рендер кладе в poster/match.js (у .gitignore).
window.MATCH = {
  event: 'ТЕСТОВИЙ ТУРНІР · 21.12',
  asOf: 'Дані Padel LVL на 21.12, 20:15',
  votes: { a: 14, b: 9 },
  a: [
    { surname: 'Коваленко', first: 'Андрій', level: 3.67, levelSrc: 'system', skills: [7, 6, 4, 5.5, 3, 3.5], skillsSrc: 'others', cut: null },
    { surname: 'Шевчук', first: 'Олег', level: 6, levelSrc: 'system', skills: [7, 8, 5, 8, 8, 7], skillsSrc: 'others', cut: null },
  ],
  b: [
    { surname: 'Бондар', first: 'Ігор', level: 3, levelSrc: 'self', skills: [7, 5, 4, 5, 5, 7], skillsSrc: 'self', cut: null },
    { surname: '@padel_guest', first: '', inBase: false, level: null, levelSrc: null, skills: null, skillsSrc: null, cut: null },
  ],
};
