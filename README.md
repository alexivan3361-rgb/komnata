# Комната — сайт и помощник «Иванов НейроМен»

Статический сайт **https://generalskay.site** (GitHub Pages, ветка `main`, кастомный домен из файла `CNAME`).

## Что где

- `index.html`, `app.js`, `styles.css`, `guide.html` — основной сайт «Комната» (`/`).
- `neyromen/` — веб-страница помощника **https://generalskay.site/neyromen/** (PWA: `manifest.webmanifest`, `sw.js`, иконки).
  - Режимы чата: «Зеркало», «Стратег-Навигатор», «В журнал / Парковка».
  - Журнал и «Парковка идей», задачи, чек-ин энергии, ритуалы, настройки.
  - Работает автономно (localStorage + ключ Gemini) или с синхронизацией с облачным Telegram-ботом **@my_BossAIbot** (Cloudflare Worker `https://bot.generalskay.site`, API `/api/*` с заголовком `X-Sync-Token`).
  - Подключение синхронизации: ссылка вида `https://generalskay.site/neyromen/#sync=<токен>` либо вручную в «Настройки → Синхронизация с Telegram-ботом». Токен в репозитории не хранится.

## Обновление

1. Меняйте файлы в `neyromen/` (или корне сайта).
2. При изменениях HTML/CSS/JS поднимите версию кэша в `neyromen/sw.js` (`neyromen-shell-v2` → `v3`).
3. Коммит и push в `main` — GitHub Pages пересоберёт сайт за 1–3 минуты.
