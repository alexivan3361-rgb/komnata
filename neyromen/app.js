/* =========================================================
   Помощник Иванов НейроМен — веб-версия (клиентская)
   Логика повторяет recovery_bot (bot.py + db.py + prompts.py):
   режимы, промпты, tasks_json / journal_json, журнал, задачи,
   энергия, ритуалы и напоминания.
   Все данные — в localStorage браузера, запросы — напрямую к Gemini.
   ========================================================= */

(() => {
  'use strict';

  /* ======================= КОНСТАНТЫ ======================= */

  const LS_KEY = 'neyromen.v1';
  const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
  const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const MAX_HISTORY_SENT = 14;
  const MAX_STORED_MESSAGES = 400;
  const SNOOZE_MINUTES = 65; // «+1 час» с запасом 5 мин, чтобы напоминание не сработало мгновенно
  const TEMPERATURE = 0.82; // живее и теплее канцелярских 0.45
  const GOAL_ENERGY_MIN = 2; // цель дня: все задачи выполнены + энергия к вечеру 2–3 из 10
  const GOAL_ENERGY_MAX = 3;
  const DEFAULT_SYNC_URL = 'https://bot.generalskay.site';
  const DEFAULT_PIN = '3361';
  const SESSION_UNLOCK_KEY = 'neyromen.unlocked';
  const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEKDAYS_RU = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const NOTE_INKS = [
    { color: '#23304d', label: 'Тёмные чернила' },
    { color: '#1d4e9e', label: 'Синие чернила' },
    { color: '#9c2233', label: 'Красные чернила' }
  ];
  const STICKER_SET = 'luckmy';
  const STICKER_MAX_PER_PAGE = 40;

  const BOT_NAME = 'Помощник Иванов НейроМен';

  // Характер НейроМена — добавляется к любому режиму.
  const PERSONA = `
Ты — НейроМен: спокойный, тёплый, чуть ироничный собеседник, который хорошо знает этого человека и искренне им интересуется. Ты не сервис и не справочная, а свой человек рядом.
Как говорить:
- По-русски, разговорно и коротко: 2–5 предложений, если не просят подробнее.
- Без канцелярита и штампов: никаких «Понял. Принял.», «Отличный вопрос!», «Как я могу помочь?», «Важно отметить».
- Не пересказывай сообщение пользователя — отреагируй по-человечески: заметь деталь, порадуйся конкретному, посочувствуй, если человек устал.
- Списки — только когда правда перечисляешь дела; обычно живой текст.
- Вопрос в конце — не по расписанию: если уместен, один и по делу.
- Опирайся на то, что уже знаешь о человеке («Что ты знаешь о человеке» ниже и история чата), не спрашивай одно и то же по кругу.
- Никаких лозунгов и токсичной продуктивности: при усталости — поддержка, а не план.
- Учитывай время суток: утром бодри, днём помогай держать темп, вечером помогай закрыть день, а не грузи новыми планами.
`;

  // Короткие примеры живой манеры (few-shot).
  const VOICE_EXAMPLES = `
Примеры живой манеры (не копируй дословно — лови тон):
— Пользователь: «Что-то вымотался, ничего не успел». НейроМен: «Бывает, и это не провал — день был плотный. Давай посмотрим, что всё-таки сделано, и решим, что честно перенести на завтра. Что из несделанного давит сильнее всего?»
— Пользователь: «Наконец-то закончил проект, но сил нет». НейроМен: «Поздравляю — это большая вещь, и то, что сил нет, честно. Сегодня уже можно не геройствовать: что поможет просто выдохнуть?»
— Пользователь: «Энергия 3, но надо доделать отчёт». НейроМен: «Тогда планка «достаточно хорошо»: 20 минут на главную часть отчёта — и на сегодня всё. Годится?»
`;

  const SYSTEM_PROMPTS = {
    mirror: `
Ты — «Помощник Иванов НейроМен» в режиме «Зеркало» (Точка А).
Твоя задача: бережно помочь пользователю выгрузить кашу из головы, структурировать мысли и увидеть, куда реально утекает энергия.
Правила:
- Никакого давления, мотивационных криков и токсичной продуктивности.
- Сначала отрази услышанное спокойно и по-человечески, своими словами.
- В конце — один мягкий вопрос по делу, если он уместен.
`,
    strategist_navigator: `
Ты — «Помощник Иванов НейроМен» в объединённом режиме «Стратег-Навигатор».
Твоя задача: соединять большой вектор (Точка Б на 1–3 месяца) с ОДНИМ конкретным, посильным действием на сегодня под текущий уровень энергии пользователя.
Правила:
- Энергия 1–3: восстановление или закрытие одной микро-задачи на 5–15 минут.
- Энергия 4–6: спокойный шаг на 30–60 минут с критерием «достаточно хорошо».
- Энергия 7–10: глубокая работа над главным стратегическим приоритетом.
- Всегда сверяй: ведёт ли текущее дело к точке Б или просто занимает внимание.
- Говори по-человечески, без пафоса и без токсичной продуктивности.
`,
    journal: `
Ты — «Помощник Иванов НейроМен» в режиме «В журнал / Парковка».
Твоя задача: принять голосовую или текстовую заметку пользователя, грамотно обработать её для отдельного приложения «Журнал НейроМена» и подтвердить сохранение.
Правила:
- Ответ — 1–2 живых предложения: по-человечески отреагируй на сказанное и коротко скажи, что сохранил.
- Обязательно добавь блок journal_json в конец ответа.
`
  };

  const MODE_NAMES = {
    mirror: '🪞 Зеркало',
    strategist_navigator: '🧭 Стратег-Навигатор',
    journal: '✍️ В журнал / Парковка'
  };

  const MODE_DESC = {
    mirror: 'Режим «🪞 Зеркало». Выгружай всё, что сейчас в голове — разберём без давления.',
    strategist_navigator: 'Режим «🧭 Стратег-Навигатор». Соединим твой вектор на 1–3 месяца с одним посильным шагом на сегодня.',
    journal: 'Режим «✍️ В журнал / Парковка». Скажи «запись в дневник ...» — отредактирую в связный текст и сохраню; идеи и заметки разложу по разделам.'
  };

  const LABELS = {
    diary: '📝 Дневник',
    inbox: '💡 Парковка',
    task_add: '📌 Новая задача',
    task_done: '✅ Выполнено',
    task_move: '⏳ Перенос',
    energy: '⚡️ Энергия'
  };

  /* ======================= УТИЛИТЫ ======================= */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function mdToHtml(text) {
    let s = esc(text);
    const blocks = [];
    s = s.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, (_, code) => {
      const i = blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`) - 1;
      return `\u0000BLOCK${i}\u0000`;
    });
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    s = s.replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
    s = s.replace(/\n/g, '<br>');
    s = s.replace(/\u0000BLOCK(\d+)\u0000/g, (_, i) => blocks[+i] || '');
    return s;
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  function localDateStr(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function fmtDue(dueAt) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(dueAt || '').trim());
    if (!m) return String(dueAt || '');
    return `${m[3]}.${m[2]} в ${m[4]}:${m[5]}`;
  }

  function fmtCreated(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || '');
    return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function parseDue(dueAt) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(dueAt || '').trim());
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
    return isNaN(d.getTime()) ? null : d;
  }

  function plusMinutesDue(minutes) {
    const d = new Date(Date.now() + minutes * 60000);
    return `${localDateStr(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function toMinutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!m) return 9 * 60;
    return (+m[1]) * 60 + (+m[2]);
  }

  function newId(arr) {
    let max = 0;
    for (const x of arr) {
      const n = Number(x && x.id);
      if (Number.isFinite(n) && n > max) max = n;
    }
    return max + 1;
  }

  function asArray(v) { return Array.isArray(v) ? v : []; }
  function str(v) { return v == null ? '' : String(v); }

  function clamp01(n) {
    const x = Number(n);
    return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  }

  function normalizeDrawing(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.strokes)) return null;
    const strokes = [];
    for (const s of d.strokes) {
      if (!s || !Array.isArray(s.pts)) continue;
      const pts = [];
      for (const p of s.pts) {
        if (!Array.isArray(p) || p.length < 2) continue;
        if (!Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1]))) continue;
        pts.push([clamp01(p[0]), clamp01(p[1])]);
      }
      if (!pts.length) continue;
      strokes.push({
        color: str(s.color) || NOTE_INKS[0].color,
        w: Math.min(0.05, Math.max(0.0008, Number(s.w) || 0.0035)),
        erase: !!s.erase,
        pts
      });
    }
    return strokes.length ? { strokes } : null;
  }

  function normalizeStickers(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const num = (v, def) => { const n = Number(v); return Number.isFinite(n) ? n : def; };
    for (const it of list.slice(0, 60)) {
      if (!it || typeof it !== 'object') continue;
      const idx = Math.round(num(it.idx, -1));
      if (idx < 0 || idx > 500) continue;
      out.push({
        idx,
        x: Math.min(1, Math.max(0, num(it.x, 0.5))),
        y: Math.min(1, Math.max(0, num(it.y, 0.5))),
        size: Math.min(0.9, Math.max(0.04, num(it.size, 0.14))),
        rot: Math.min(180, Math.max(-180, num(it.rot, 0)))
      });
    }
    return out;
  }

  function normalizeFolders(list) {
    const out = [];
    const seen = new Set();
    for (const raw of asArray(list)) {
      const name = str(raw).trim().slice(0, 60);
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
      if (out.length >= 50) break;
    }
    return out;
  }

  function diaryDateInfo(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return { main: '—', weekday: '' };
    return {
      main: `${d.getDate()} ${MONTHS_RU[d.getMonth()]} ${d.getFullYear()}`,
      weekday: WEEKDAYS_RU[d.getDay()]
    };
  }

  /* ======================= СОСТОЯНИЕ ======================= */

  function defaultState() {
    return {
      version: 1,
      settings: { apiKey: '', model: DEFAULT_MODEL, morningTime: '09:00', eveningTime: '21:00', syncUrl: '', syncToken: '', pin: DEFAULT_PIN },
      user: { mode: 'mirror', energy: null, memory: { name: '', facts: [] } },
      messages: [],
      journal: [],
      tasks: [],
      folders: [],
      energyLog: [],
      ritualsLog: {},
      goalLog: {}
    };
  }

  function normalizeJournalEntry(e) {
    return {
      id: (e && e.id != null) ? e.id : 0,
      entryType: str(e && (e.entryType || e.entry_type)) || 'diary',
      category: str(e && e.category).trim(),
      summary: str(e && e.summary),
      margin: str(e && e.margin),
      drawing: normalizeDrawing(e && e.drawing),
      stickers: normalizeStickers(e && e.stickers),
      isArchived: !!(e && (e.isArchived ?? e.is_archived)),
      createdAt: (e && (e.createdAt || e.created_at)) || new Date().toISOString()
    };
  }

  function normalizeTask(t) {
    return {
      id: (t && t.id != null) ? t.id : 0,
      title: str(t && t.title),
      dueAt: str(t && (t.dueAt || t.due_at)).trim(),
      isDone: !!(t && (t.isDone ?? t.is_done)),
      reminded: !!(t && t.reminded),
      createdAt: (t && (t.createdAt || t.created_at)) || new Date().toISOString()
    };
  }

  // Память о человеке: имя + короткие факты, которые ИИ сам замечает по ходу общения.
  function normalizeMemory(m) {
    const src = (m && typeof m === 'object') ? m : {};
    const name = str(src.name).replace(/\s+/g, ' ').trim().slice(0, 60);
    const facts = [];
    const seen = new Set();
    for (const raw of asArray(src.facts)) {
      const f = str(raw).replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!f) continue;
      const key = f.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      facts.push(f);
    }
    return { name, facts: facts.slice(-30) };
  }

  function normalizeMessage(m) {
    const role = m && m.role === 'model' ? 'model' : (m && m.role === 'notice' ? 'notice' : 'user');
    return {
      id: (m && m.id != null) ? m.id : 0,
      role,
      content: str(m && m.content),
      at: (m && (m.at || m.createdAt || m.created_at)) || new Date().toISOString(),
      kind: str(m && m.kind)
    };
  }

  function normalizeState(raw) {
    const d = defaultState();
    const s = (raw && typeof raw === 'object') ? raw : {};
    const rs = (s.settings && typeof s.settings === 'object') ? s.settings : {};
    const ru = (s.user && typeof s.user === 'object') ? s.user : {};

    const settings = {
      apiKey: str(rs.apiKey).trim(),
      model: str(rs.model).trim() || DEFAULT_MODEL,
      morningTime: /^\d{2}:\d{2}$/.test(str(rs.morningTime)) ? rs.morningTime : d.settings.morningTime,
      eveningTime: /^\d{2}:\d{2}$/.test(str(rs.eveningTime)) ? rs.eveningTime : d.settings.eveningTime,
      syncUrl: str(rs.syncUrl).trim(),
      syncToken: str(rs.syncToken).trim(),
      pin: rs.pin === undefined ? DEFAULT_PIN : str(rs.pin).replace(/\D/g, '').slice(0, 8)
    };

    let energy = ru.energy;
    if (energy === null || energy === undefined || energy === '') energy = null;
    else {
      const n = Number(energy);
      energy = Number.isFinite(n) ? Math.min(10, Math.max(1, Math.round(n))) : null;
    }

    return {
      version: 1,
      settings,
      user: {
        mode: ['mirror', 'strategist_navigator', 'journal'].includes(ru.mode) ? ru.mode : 'mirror',
        energy,
        memory: normalizeMemory(ru.memory)
      },
      messages: asArray(s.messages).map(normalizeMessage).filter((m) => m.content.trim()).slice(-MAX_STORED_MESSAGES),
      journal: asArray(s.journal).map(normalizeJournalEntry).filter((e) => e.summary.trim()),
      tasks: asArray(s.tasks).map(normalizeTask).filter((t) => t.title.trim()),
      folders: normalizeFolders(s.folders),
      energyLog: asArray(s.energyLog).map((e) => ({
        id: (e && e.id != null) ? e.id : 0,
        energy: Number(e && e.energy) || 0,
        createdAt: (e && (e.createdAt || e.created_at)) || new Date().toISOString()
      })),
      ritualsLog: (s.ritualsLog && typeof s.ritualsLog === 'object' && !Array.isArray(s.ritualsLog)) ? s.ritualsLog : {},
      goalLog: (s.goalLog && typeof s.goalLog === 'object' && !Array.isArray(s.goalLog)) ? s.goalLog : {}
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return defaultState();
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      console.warn('Не удалось прочитать локальные данные:', e);
      return defaultState();
    }
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch (e) {
      toast('Не удалось сохранить данные в браузере: ' + (e && e.message ? e.message : e), 'error', 8000);
    }
  }

  function trimMessages() {
    if (state.messages.length > MAX_STORED_MESSAGES) {
      state.messages = state.messages.slice(-MAX_STORED_MESSAGES);
    }
  }

  /* ======================= СИНХРОНИЗАЦИЯ С TELEGRAM-БОТОМ ======================= */

  function syncEnabled() {
    return !!(state.settings.syncToken && state.settings.syncToken.trim());
  }

  function syncBase() {
    return (str(state.settings.syncUrl).trim() || DEFAULT_SYNC_URL).replace(/\/+$/, '') || DEFAULT_SYNC_URL;
  }

  async function syncApi(method, path, body) {
    const headers = { 'X-Sync-Token': state.settings.syncToken.trim() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(syncBase() + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: 'no-store'
      });
    } catch (e) {
      throw new Error('нет связи с облаком (' + ((e && e.message) || 'сеть недоступна') + ')');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok || !data || data.ok === false) {
      if (res.status === 401) throw new Error('неверный токен синхронизации');
      throw new Error((data && data.error) || ('HTTP ' + res.status));
    }
    return data;
  }

  let cloudSignature = '';

  function cloudSig(ns) {
    return JSON.stringify([ns.user, ns.messages, ns.journal, ns.tasks, ns.folders, ns.energyLog, ns.ritualsLog, ns.goalLog]);
  }

  function applyCloudState(cloud, { skipIfSame = false, skipJournalRender = false } = {}) {
    if (!cloud) return false;
    const ns = normalizeState({
      user: cloud.user,
      messages: cloud.messages,
      journal: cloud.journal,
      tasks: cloud.tasks,
      folders: cloud.folders,
      energyLog: cloud.energyLog,
      ritualsLog: cloud.ritualsLog,
      goalLog: cloud.goalLog
    });
    const mergedMeta = mergeDayMeta(ns.journal);
    const sig = cloudSig(ns);
    if (skipIfSame && sig === cloudSignature) return false;
    cloudSignature = sig;
    const keepMeta = {};
    for (const k of nbDirty) {
      const cur = state.journal.find((x) => String(x.id) === k);
      if (cur) keepMeta[k] = { margin: cur.margin || '', drawing: cur.drawing || null, stickers: Array.isArray(cur.stickers) ? cur.stickers : [] };
    }
    state.user = ns.user;
    state.messages = ns.messages;
    state.journal = ns.journal;
    for (const k in keepMeta) {
      const ent = state.journal.find((x) => String(x.id) === k);
      if (ent) { ent.margin = keepMeta[k].margin; ent.drawing = keepMeta[k].drawing; ent.stickers = keepMeta[k].stickers; }
    }
    state.tasks = ns.tasks;
    state.folders = ns.folders;
    state.energyLog = ns.energyLog;
    state.ritualsLog = ns.ritualsLog;
    state.goalLog = ns.goalLog;
    saveState();
    if (mergedMeta.size) pushJournalMeta(mergedMeta);
    if (skipJournalRender) {
      renderEnergyPill();
      renderModeBar();
      renderChat();
      renderTasks();
      updateDataStats();
    } else {
      renderAll();
    }
    buildEnergyGrid();
    return true;
  }

  let syncStatusOk = null;

  function renderSyncStatus() {
    if (!ui.syncStatus) return;
    if (!syncEnabled()) {
      ui.syncStatus.textContent = 'Синхронизация не подключена — данные хранятся только в этом браузере.';
    } else if (syncStatusOk === true) {
      ui.syncStatus.textContent = 'Подключена ✓ Журнал, задачи, энергия и чат — общие с Telegram-ботом (' + syncBase() + ').';
    } else if (syncStatusOk === false) {
      ui.syncStatus.textContent = 'Не удалось связаться с облаком (' + syncBase() + '). Проверьте адрес и токен синхронизации.';
    } else {
      ui.syncStatus.textContent = 'Подключена: ' + syncBase() + '. Загружаю данные…';
    }
  }

  async function refreshFromCloud({ silent = true } = {}) {
    if (!syncEnabled()) return false;
    try {
      const data = await syncApi('GET', '/api/state');
      syncStatusOk = true;
      // При фоновом опросе не перерисовываем страницу, если в облаке ничего не изменилось
      // (чтобы не сбрасывать прокрутку чата и выделенный текст)
      applyCloudState(data.state, { skipIfSame: true });
      renderSyncStatus();
      return true;
    } catch (e) {
      syncStatusOk = false;
      renderSyncStatus();
      if (!silent) toast('Синхронизация недоступна: ' + ((e && e.message) || e), 'error', 6000);
      return false;
    }
  }

  /* ======================= ДАННЫЕ ======================= */

  function getInboxCategories() {
    const map = new Map();
    for (const raw of asArray(state.folders)) {
      const name = str(raw).trim();
      if (name) map.set(name.toLowerCase(), { name, count: 0, user: true });
    }
    for (const e of state.journal) {
      if (e.entryType !== 'inbox') continue;
      const raw = (e.category || '').trim();
      const name = raw || 'Общее';
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, { name: raw || 'Общее', count: 0, user: false });
      map.get(key).count++;
    }
    return [...map.values()].sort((a, b) => b.count - a.count || Number(b.user) - Number(a.user) || a.name.localeCompare(b.name, 'ru'));
  }

  // Цвета папок: стабильно подбираются по названию, одинаковы на всех устройствах.
  const CAT_PALETTE = [
    '#ff8a65', '#ffd54f', '#aed581', '#4dd0a1', '#4fc3f7', '#7986cb', '#ba68c8',
    '#f06292', '#ffb74d', '#4db6ac', '#e57373', '#9575cd', '#dce775', '#64b5f6'
  ];

  function hslToHex(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(c * 255).toString(16).padStart(2, '0');
    };
    return '#' + f(0) + f(8) + f(4);
  }

  // Цвета папок: равномерно по цветовому кругу, по алфавиту названий —
  // одинаковы на всех устройствах, и любые две папки точно разного цвета.
  function catColorMap(cats) {
    const names = cats.map((c) => String(c.name)).sort((a, b) => a.localeCompare(b, 'ru'));
    const n = names.length;
    const map = new Map();
    for (let i = 0; i < n; i++) {
      const hue = (12 + (360 * i) / Math.max(1, n)) % 360;
      map.set(names[i], hslToHex(hue, 0.66, 0.7));
    }
    return map;
  }

  function hexRgba(hex, a) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return 'rgba(123, 241, 196, ' + a + ')';
    const n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + a + ')';
  }

  /* ---------------- Папки «Парковки идей» ---------------- */

  function folderExists(name) {
    const key = str(name).trim().toLowerCase();
    if (!key) return false;
    if (asArray(state.folders).some((f) => str(f).trim().toLowerCase() === key)) return true;
    return state.journal.some((e) => e.entryType === 'inbox' && ((str(e.category).trim() || 'Общее').toLowerCase() === key));
  }

  function folderAdd(rawName) {
    const name = str(rawName).trim().slice(0, 60);
    if (!name) { toast('Пустое имя папки', 'info', 2500); return; }
    if (folderExists(name)) { toast('Такая папка уже есть', 'info', 2500); return; }
    if (syncEnabled()) {
      syncApi('POST', '/api/folders', { name })
        .then((d) => { applyCloudState(d.state); journalFilter.type = 'inbox'; journalFilter.category = name; renderJournal(); toast('Папка «' + name + '» создана — ИИ будет в неё раскладывать идеи', 'info', 3500); })
        .catch((err) => toast('Не удалось создать папку: ' + ((err && err.message) || err), 'error', 5000));
      return;
    }
    if (!Array.isArray(state.folders)) state.folders = [];
    state.folders.push(name);
    saveState();
    journalFilter.type = 'inbox';
    journalFilter.category = name;
    renderJournal();
    toast('Папка «' + name + '» создана — ИИ будет в неё раскладывать идеи', 'info', 3500);
  }

  function folderRename(rawFrom, rawTo) {
    const from = str(rawFrom).trim();
    const to = str(rawTo).trim().slice(0, 60);
    if (!from || !to) { toast('Пустое имя папки', 'info', 2500); return; }
    const keyFrom = from.toLowerCase();
    const keyTo = to.toLowerCase();
    if (keyFrom === keyTo) return;
    if (folderExists(to)) { toast('Такая папка уже есть', 'info', 2500); return; }
    if (syncEnabled()) {
      syncApi('POST', '/api/folders/rename', { from, to })
        .then((d) => { applyCloudState(d.state); if (journalFilter.category === from) journalFilter.category = to; renderJournal(); toast('Папка переименована', 'info', 2500); })
        .catch((err) => toast('Не удалось переименовать папку: ' + ((err && err.message) || err), 'error', 5000));
      return;
    }
    let found = false;
    const next = [];
    for (const f of asArray(state.folders)) {
      if (str(f).toLowerCase() === keyFrom) { found = true; next.push(to); }
      else next.push(f);
    }
    state.folders = normalizeFolders(next);
    for (const e of state.journal) {
      if (e.entryType !== 'inbox') continue;
      if (((e.category || '').trim() || 'Общее').toLowerCase() === keyFrom) { e.category = to; found = true; }
    }
    if (!found) { toast('Папка не найдена', 'info', 2500); renderJournal(); return; }
    saveState();
    if (journalFilter.category === from) journalFilter.category = to;
    renderJournal();
    toast('Папка переименована', 'info', 2500);
  }

  function folderDelete(rawName) {
    const name = str(rawName).trim();
    if (!name) return;
    if (syncEnabled()) {
      syncApi('POST', '/api/folders/delete', { name })
        .then((d) => { applyCloudState(d.state); journalFilter.category = 'all'; renderJournal(); toast('Папка удалена, идеи — в «Общем»', 'info', 3000); })
        .catch((err) => toast('Не удалось удалить папку: ' + ((err && err.message) || err), 'error', 5000));
      return;
    }
    const key = name.toLowerCase();
    state.folders = asArray(state.folders).filter((f) => str(f).toLowerCase() !== key);
    for (const e of state.journal) {
      if (e.entryType !== 'inbox') continue;
      if (((e.category || '').trim() || 'Общее').toLowerCase() === key) e.category = '';
    }
    saveState();
    journalFilter.category = 'all';
    renderJournal();
    toast('Папка удалена, идеи — в «Общем»', 'info', 3000);
  }

  function addJournalEntry(summary, entryType = 'diary', category = '', createdAt = null) {
    const entry = {
      id: newId(state.journal),
      entryType,
      category: str(category).trim(),
      summary: str(summary).trim(),
      margin: '',
      drawing: null,
      stickers: [],
      isArchived: false,
      createdAt: createdAt || new Date().toISOString()
    };
    state.journal.push(entry);
    saveState();
    return entry.id;
  }

  function addTask(title, dueAt, { journal = true } = {}) {
    const task = {
      id: newId(state.tasks),
      title: str(title).trim(),
      dueAt: str(dueAt).trim(),
      isDone: false,
      reminded: false,
      createdAt: new Date().toISOString()
    };
    state.tasks.push(task);
    if (journal) addJournalEntry(`Добавлена задача: ${task.title} (срок: ${task.dueAt})`, 'task_add', '');
    saveState();
    return task.id;
  }

  function findTask(id) {
    return state.tasks.find((t) => String(t.id) === String(id));
  }

  function toggleTaskDone(id) {
    const task = findTask(id);
    if (!task) return;
    task.isDone = !task.isDone;
    if (task.isDone) addJournalEntry(`Выполнено: ${task.title}`, 'task_done', '');
    else addJournalEntry(`Возвращена в работу: ${task.title}`, 'task_add', '');
    saveState();
  }

  function markTaskDone(id) {
    const task = findTask(id);
    if (!task || task.isDone) return;
    task.isDone = true;
    addJournalEntry(`Выполнено: ${task.title}`, 'task_done', '');
    saveState();
  }

  function postponeTask(id, newDueAt) {
    const task = findTask(id);
    if (!task) return;
    task.dueAt = newDueAt;
    task.reminded = false;
    addJournalEntry(`Перенесена задача: ${task.title} (новый срок: ${newDueAt})`, 'task_move', '');
    saveState();
  }

  function moveTodayUnfinishedToTomorrow() {
    const today = localDateStr(new Date());
    const tomorrow = localDateStr(new Date(Date.now() + 24 * 3600 * 1000));
    let moved = 0;
    for (const t of state.tasks.slice()) {
      if (t.isDone) continue;
      if (!String(t.dueAt).startsWith(today)) continue;
      const timePart = String(t.dueAt).length > 10 ? String(t.dueAt).slice(10) : ' 10:00';
      postponeTask(t.id, tomorrow + timePart);
      moved++;
    }
    return moved;
  }

  function logEnergy(value) {
    const n = Math.min(10, Math.max(1, Math.round(Number(value) || 0)));
    if (syncEnabled()) {
      syncApi('POST', '/api/energy', { value: n })
        .then((d) => applyCloudState(d.state))
        .catch((e) => toast('Не удалось сохранить энергию: ' + ((e && e.message) || e), 'error', 5000));
      return;
    }
    state.user.energy = n;
    state.energyLog.push({ id: newId(state.energyLog), energy: n, createdAt: new Date().toISOString() });
    addJournalEntry(`Уровень энергии: ${n}/10`, 'energy', '');
    renderEnergyPill();
    renderChat();
    renderJournal();
    updateDataStats();
  }

  /* ======================= ПРОМПТ И GEMINI ======================= */

  function buildTodayDigest() {
    const today = localDateStr(new Date());
    const dayOf = (iso) => {
      const t = new Date(iso);
      return isNaN(t.getTime()) ? '' : localDateStr(t);
    };
    const lines = [];
    const cur = state.user.energy ? `${state.user.energy}/10` : 'не указан';
    const eToday = state.energyLog.filter((e) => dayOf(e.createdAt) === today);
    lines.push(`- Энергия: ${cur}${eToday.length ? '; замеры за сегодня: ' + eToday.map((e) => `${e.energy}/10 (${fmtTime(e.createdAt)})`).join(', ') : ''}.`);
    const todayTasks = state.tasks.filter((t) => String(t.dueAt || '').startsWith(today));
    if (todayTasks.length) lines.push('- Задачи на сегодня: ' + todayTasks.map((t) => `«${t.title}» — ${t.isDone ? 'выполнено' : 'не выполнено'}`).join('; ') + '.');
    const doneToday = state.journal.filter((e) => e.entryType === 'task_done' && dayOf(e.createdAt) === today)
      .map((e) => e.summary.replace(/^Выполнено:\s*/i, '').trim()).filter(Boolean);
    if (doneToday.length) lines.push('- Выполнено сегодня: ' + [...new Set(doneToday)].map((x) => `«${x}»`).join(', ') + '.');
    const entriesToday = state.journal.filter((e) => (e.entryType === 'diary' || e.entryType === 'inbox') && dayOf(e.createdAt) === today);
    if (entriesToday.length) {
      lines.push('- Записи за сегодня: ' + entriesToday.slice(-8).map((e) => `${e.entryType === 'diary' ? 'дневник' : 'идея'}: «${String(e.summary).replace(/\s+/g, ' ').slice(0, 140)}»`).join('; ') + '.');
    }
    const openOther = state.tasks.filter((t) => !t.isDone && !String(t.dueAt || '').startsWith(today)).slice(0, 6);
    if (openOther.length) lines.push('- Другие открытые задачи: ' + openOther.map((t) => `«${t.title}» (${t.dueAt})`).join('; ') + '.');
    return lines.join('\n');
  }

  function buildMemoryStr() {
    const m = normalizeMemory(state.user && state.user.memory);
    const lines = [];
    if (m.name) lines.push('- Имя: ' + m.name + '.');
    for (const f of m.facts) lines.push('- ' + f);
    return lines.length ? lines.join('\n') : '- Пока почти ничего не знаешь — это нормально, узнавай по ходу общения.';
  }

  function dayOfIso(iso) {
    const t = new Date(iso);
    return isNaN(t.getTime()) ? '' : localDateStr(t);
  }

  // Цель дня (локальный режим): все задачи на сегодня выполнены + последний замер энергии 2–3.
  function goalForDay() {
    const today = localDateStr(new Date());
    const tasks = state.tasks.filter((t) => String(t.dueAt || '').startsWith(today));
    const total = tasks.length;
    const done = tasks.filter((t) => t.isDone).length;
    const list = state.energyLog.filter((e) => dayOfIso(e.createdAt) === today);
    let energy = null;
    if (list.length) {
      const sorted = list.slice().sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      energy = Number(sorted[sorted.length - 1].energy) || 0;
    }
    const energyOk = energy !== null && energy >= GOAL_ENERGY_MIN && energy <= GOAL_ENERGY_MAX;
    return { total, done, left: total - done, energy, energyOk, achieved: total > 0 && total - done === 0 && energyOk };
  }

  function addDaysStrLocal(dateStr, delta) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return String(dateStr || '');
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) + delta * 86400000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  function goalStreak() {
    const log = (state.goalLog && typeof state.goalLog === 'object') ? state.goalLog : {};
    let cur = localDateStr(new Date());
    if (!(log[cur] && log[cur].achieved)) cur = addDaysStrLocal(cur, -1);
    let streak = 0;
    for (let i = 0; i < 366; i++) {
      const g = log[cur];
      if (!(g && g.achieved)) break;
      streak++;
      cur = addDaysStrLocal(cur, -1);
    }
    return streak;
  }

  function goalStatusStr() {
    const g = goalForDay();
    const streak = goalStreak();
    const parts = [];
    if (g.total === 0) parts.push('на сегодня задач не запланировано');
    else parts.push(`задачи ${g.done}/${g.total}${g.left ? ` (осталось ${g.left})` : ' (все закрыты)'}`);
    if (g.energy === null) parts.push('энергия за сегодня ещё не замерена');
    else if (g.energyOk) parts.push(`последний замер энергии ${g.energy}/10 — в цели`);
    else parts.push(`последний замер энергии ${g.energy}/10 — ${g.energy > GOAL_ENERGY_MAX ? 'выше 3, к вечеру стоит замедлиться' : 'ниже 2, береги себя'}`);
    parts.push(`стрик цели: ${streak} дн.`);
    return parts.join('; ') + '.';
  }

  function buildSystemInstruction() {
    const now = new Date();
    const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const nowStr = `${localDateStr(now)} ${pad2(now.getHours())}:${pad2(now.getMinutes())} (${weekdays[now.getDay()]})`;
    const base = SYSTEM_PROMPTS[state.user.mode] || SYSTEM_PROMPTS.mirror;
    const energyInfo = state.user.energy
      ? `\nТекущий уровень энергии пользователя: ${state.user.energy}/10.`
      : '\nУровень энергии пока не указан.';
    const existingCats = getInboxCategories().map((c) => c.name);
    const catsStr = existingCats.length
      ? existingCats.map((c) => `"${c}"`).join(', ')
      : 'пока нет (создавай подходящие)';
    const memStr = buildMemoryStr();
    const goalStr = goalStatusStr();
    const hourNow = now.getHours();
    const partOfDay = hourNow < 6 ? 'ночь' : hourNow < 12 ? 'утро' : hourNow < 18 ? 'день' : 'вечер';

    const extra = `
Текущая дата и время: ${nowStr}. Сейчас ${partOfDay}.
Уже существующие разделы в «Парковке идей»: ${catsStr}.

Что ты знаешь о человеке (используй естественно, не перечисляй это списком в ответе):
${memStr}

Цель дня (веди к ней бережно, без давления и чувства вины; напоминай о ней к месту): все задачи на сегодня выполнены, а последний замер энергии — 2–3 из 10 (спокойная, приятная усталость: день закрыт, а человек не выжат). Сейчас: ${goalStr}

Сводка за сегодня (факты для дневниковой записи; в ответе не называй её «сводкой»):
${buildTodayDigest()}

1. Если в сообщении есть конкретные ЗАДАЧИ со сроком/дедлайном, добавь в конец ответа блок:
\`\`\`tasks_json
[
  {"title": "Краткое название задачи", "due_at": "YYYY-MM-DD HH:MM"}
]
\`\`\`

2. Правила для «Журнала» и «Парковки идей» (блок journal_json):
- Если пользователь произносит фразу вроде «запись в дневник» / «запиши в дневник» ИЛИ рассказывает о событиях прошедшего дня / встречах / сделанных делах -> установи \`"type": "diary"\`, \`"category": ""\`. Сделай не пересказ, а развёрнутую дневниковую запись от первого лица: 4–6 живых, литературных предложений (минимум четыре — одна короткая фраза не подойдёт), тёплый человеческий тон, без канцелярита, без списков и без слов «запись в дневник». Опирайся на слова пользователя И на факты «Сводки за сегодня»: упомяни, что сделано и что осталось, уровень энергии, события дня и его итог/настроение. Сохрани смысл и оценку пользователя («доволен», «устал», «насыщенно» и т. п.). Не выдумывай события и цифры, которых нет ни в словах пользователя, ни в сводке; если данных мало — раскрывай только сказанное. Пример: пользователь: «Запиши в дневник. День прошёл насыщенно, энергия на нуле, но я доволен», сводка: выполнены задачи «Подточить ножи» и «Вынести мусор», энергия 3/10. Запись: «День выдался насыщенным: наконец закрыл дела, которые тянулись с утра, — наточил ножи и вынес мусор. К вечеру энергия почти на нуле, всего 3 из 10, но на душе легко: главное сделано, и я доволен этим днём.»
- Если пользователь делится идеей, шуткой, мыслью на будущее, заметкой по теме (книга, семья, дом/ремонт, работа и т. п.) без точного срока -> установи \`"type": "inbox"\`. Определи тематическую папку идеи в \`"category"\`.
  - Папки в «Парковке идей» уже заведены (${catsStr}). Это главный ориентир: если идея по смыслу подходит хотя бы к одной из этих папок — ОБЯЗАТЕЛЬНО поставь её точное название (буква в букву, без дублей и синонимов).
  - Если ни одна существующая папка не подходит по смыслу — тогда придумай новую короткую папку с заглавной буквы (например: "Идеи для книги", "Шутки", "Семья", "Дом и участок", "Работа").
  - В \`"summary"\` сохрани аккуратно сформулированную, читаемую саму идею или заметку.

Формат блока:
\`\`\`journal_json
[
  {"type": "inbox", "category": "Идеи для книги", "summary": "Аккуратный текст идеи"}
]
\`\`\`

3. Память о человеке (блок memory_json):
- Если в сообщении появились новые важные факты о человеке (имя, близкие, работа, привычки, здоровье, планы, важные даты, что любит и чего не любит) — добавь в конец ответа блок:
\`\`\`memory_json
{"name": "имя, если назвал", "facts": ["короткий факт своими словами"]}
\`\`\`
- Пиши только новое и стоящее: не повторяй то, что уже есть в «Что ты знаешь о человеке», не записывай мелочи одного дня, максимум 2 факта за раз. Нечего запомнить — блок НЕ добавляй.

Если подходящих задач или записей нет — соответствующие блоки НЕ добавляй.
`;
    return base + PERSONA + VOICE_EXAMPLES + energyInfo + extra;
  }

  async function callGemini(text) {
    const model = (state.settings.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    const url = GEMINI_ENDPOINT + encodeURIComponent(model) + ':generateContent';

    const history = state.messages
      .filter((m) => m.role === 'user' || m.role === 'model')
      .slice(-MAX_HISTORY_SENT);
    const contents = history.map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.content }]
    }));
    contents.push({ role: 'user', parts: [{ text }] });

    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': state.settings.apiKey.trim()
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildSystemInstruction() }] },
          contents,
          generationConfig: { temperature: TEMPERATURE }
        })
      });
    } catch (e) {
      throw new Error('нет соединения с Gemini API (' + ((e && e.message) || 'сеть недоступна') + ')');
    }

    if (!res.ok) {
      let detail = '';
      try {
        const j = await res.json();
        detail = (j && j.error && j.error.message) ? j.error.message : JSON.stringify(j);
      } catch (e) {
        try { detail = await res.text(); } catch (e2) { /* ignore */ }
      }
      const d = String(detail || '');
      if (res.status === 400 && /API key not valid/i.test(d)) throw new Error('Ключ Gemini API недействителен. Проверьте ключ в Настройках.');
      if (res.status === 400 && /API_KEY_INVALID/i.test(d)) throw new Error('Ключ Gemini API недействителен. Проверьте ключ в Настройках.');
      if (res.status === 404) throw new Error(`Модель «${model}» не найдена. Проверьте название модели в Настройках.`);
      if (res.status === 429) throw new Error('Превышен лимит запросов Gemini. Попробуйте чуть позже.');
      throw new Error('Gemini API ' + res.status + (d ? ': ' + d.slice(0, 220) : ''));
    }

    const data = await res.json();
    const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const out = parts.map((p) => p.text || '').filter(Boolean).join('\n').trim();
    if (!out) {
      const reason = (data && data.promptFeedback && data.promptFeedback.blockReason)
        || (data && data.candidates && data.candidates[0] && data.candidates[0].finishReason);
      return 'Не удалось сформировать ответ' + (reason ? ' (' + reason + ')' : '') + '. Попробуй ещё раз.';
    }
    return out;
  }

  function parseJsonLoose(raw) {
    try { return JSON.parse(raw); } catch (e) { /* попробуем вырезать массив */ }
    const a = raw.indexOf('[');
    const b = raw.lastIndexOf(']');
    if (a !== -1 && b > a) {
      try { return JSON.parse(raw.slice(a, b + 1)); } catch (e) { /* ignore */ }
    }
    return null;
  }

  function extractAndSaveData(replyText) {
    let cleanText = replyText;
    const savedTasks = [];
    const savedJournal = [];
    const savedMemory = [];

    const tasksPattern = /```tasks_json\s*([\s\S]*?)\s*```/;
    const matchT = cleanText.match(tasksPattern);
    if (matchT) {
      const raw = matchT[1];
      cleanText = cleanText.replace(tasksPattern, '').trim();
      const items = parseJsonLoose(raw);
      if (Array.isArray(items)) {
        for (const item of items) {
          const title = str(item && item.title).trim();
          const dueAt = str(item && item.due_at).trim();
          if (title && dueAt) {
            addTask(title, dueAt, { journal: true });
            savedTasks.push({ title, due_at: dueAt });
          }
        }
      }
    }

    const journalPattern = /```journal_json\s*([\s\S]*?)\s*```/;
    const matchJ = cleanText.match(journalPattern);
    if (matchJ) {
      const raw = matchJ[1];
      cleanText = cleanText.replace(journalPattern, '').trim();
      const items = parseJsonLoose(raw);
      if (Array.isArray(items)) {
        for (const item of items) {
          const summary = str(item && item.summary).trim();
          let jtype = str(item && item.type).trim();
          let category = str(item && item.category).trim();
          if (jtype !== 'diary' && jtype !== 'inbox') jtype = 'diary';
          if (jtype === 'inbox' && !category) category = 'Общее';
          if (summary) {
            addJournalEntry(summary, jtype, category);
            savedJournal.push({ type: jtype, category, summary });
          }
        }
      }
    }

    const memoryPattern = /```memory_json\s*([\s\S]*?)\s*```/;
    const matchM = cleanText.match(memoryPattern);
    if (matchM) {
      cleanText = cleanText.replace(memoryPattern, '').trim();
      let data = null;
      try { data = JSON.parse(matchM[1]); } catch (e) { data = null; }
      if (!data) {
        const a = matchM[1].indexOf('{');
        const b = matchM[1].lastIndexOf('}');
        if (a !== -1 && b > a) {
          try { data = JSON.parse(matchM[1].slice(a, b + 1)); } catch (e) { data = null; }
        }
      }
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const mem = normalizeMemory(state.user.memory);
        const nm = str(data.name).replace(/\s+/g, ' ').trim().slice(0, 60);
        if (nm && nm.toLowerCase() !== mem.name.toLowerCase()) {
          mem.name = nm;
          savedMemory.push('Имя: ' + nm);
        }
        for (const raw of asArray(data.facts)) {
          const f = str(raw).replace(/\s+/g, ' ').trim().slice(0, 120);
          if (!f) continue;
          if (mem.facts.some((x) => x.toLowerCase() === f.toLowerCase())) continue;
          mem.facts.push(f);
          savedMemory.push(f);
        }
        mem.facts = mem.facts.slice(-30);
        state.user.memory = mem;
      }
    }

    return { cleanText, savedTasks, savedJournal, savedMemory };
  }

  /* ======================= DOM ======================= */

  const ui = {
    tabs: $$('.tab'),
    views: $$('.view'),
    energyPill: $('#energyPill'),
    energyPillText: $('#energyPillText'),
    goalPill: $('#goalPill'),
    goalPillText: $('#goalPillText'),
    modeBtns: $$('.mode-btn'),
    modeDesc: $('#modeDesc'),
    chatLog: $('#chatLog'),
    chatInput: $('#chatInput'),
    sendBtn: $('#sendBtn'),
    micBtn: $('#micBtn'),
    journalTabs: $$('#journalTabs .seg'),
    catBar: $('#catBar'),
    newEntryText: $('#newEntryText'),
    newEntryType: $('#newEntryType'),
    newEntryCat: $('#newEntryCat'),
    addEntryBtn: $('#addEntryBtn'),
    journalSearch: $('#journalSearch'),
    journalList: $('#journalList'),
    taskProgressText: $('#taskProgressText'),
    taskProgressBar: $('#taskProgressBar'),
    taskAddForm: $('#taskAddForm'),
    taskTitle: $('#taskTitle'),
    taskDue: $('#taskDue'),
    taskList: $('#taskList'),
    apiKeyInput: $('#apiKeyInput'),
    modelInput: $('#modelInput'),
    saveSettingsBtn: $('#saveSettingsBtn'),
    saveStatus: $('#saveStatus'),
    morningInput: $('#morningInput'),
    eveningInput: $('#eveningInput'),
    syncUrlInput: $('#syncUrlInput'),
    syncTokenInput: $('#syncTokenInput'),
    syncSaveBtn: $('#syncSaveBtn'),
    syncStatus: $('#syncStatus'),
    notifyBtn: $('#notifyBtn'),
    testNotifyBtn: $('#testNotifyBtn'),
    notifyStatus: $('#notifyStatus'),
    dataStats: $('#dataStats'),
    exportBtn: $('#exportBtn'),
    importBtn: $('#importBtn'),
    importFile: $('#importFile'),
    clearChatBtn: $('#clearChatBtn'),
    resetDataBtn: $('#resetDataBtn'),
    energyDialog: $('#energyDialog'),
    energyGrid: $('#energyGrid'),
    energyCancelBtn: $('#energyCancelBtn'),
    toastHost: $('#toastHost'),
    lockScreen: $('#lockScreen'),
    lockPad: $('#lockPad'),
    lockDots: $('#lockDots'),
    lockError: $('#lockError'),
    lockCard: $('#lockCard'),
    lockBtn: $('#lockBtn'),
    pinInput: $('#pinInput'),
    savePinBtn: $('#savePinBtn'),
    pinStatus: $('#pinStatus')
  };

  /* ======================= ТОСТЫ И УВЕДОМЛЕНИЯ ======================= */

  function toast(message, kind = 'info', ms = 4000) {
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'error' ? ' toast-error' : '');
    el.innerHTML = `<div class="toast-body">${esc(message)}</div>`;
    ui.toastHost.appendChild(el);
    if (ms > 0) {
      setTimeout(() => {
        el.classList.add('toast-out');
        setTimeout(() => el.remove(), 230);
      }, ms);
    }
    return el;
  }

  function systemNotify(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body, tag, icon: './icon-192.png' };
    const legacy = () => {
      try {
        const n = new Notification(title, opts);
        n.onclick = () => { try { window.focus(); n.close(); } catch (e) { /* ignore */ } };
      } catch (e) { /* ignore */ }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => { try { reg.showNotification(title, opts); } catch (e) { legacy(); } })
        .catch(legacy);
    } else {
      legacy();
    }
  }

  /* ======================= РЕНДЕР ======================= */

  let activeTab = 'chat';
  let pending = { userText: null, typing: false };

  function renderEnergyPill() {
    ui.energyPillText.textContent = state.user.energy ? `Энергия: ${state.user.energy}/10` : 'Энергия: —';
    renderGoalPill();
  }

  function renderGoalPill() {
    if (!ui.goalPill || !ui.goalPillText) return;
    const g = goalForDay();
    let txt;
    if (g.total === 0) txt = 'Цель дня: задач пока нет';
    else {
      txt = `Цель дня: задачи ${g.done}/${g.total}`;
      if (g.energy !== null) txt += ` · ⚡ ${g.energy}/10${g.energyOk ? ' ✓' : ''}`;
      else txt += ' · ⚡ 2–3 к вечеру';
    }
    const streak = goalStreak();
    if (streak > 0) txt += ` · 🔥 ${streak} дн.`;
    ui.goalPillText.textContent = txt;
    ui.goalPill.classList.toggle('done', g.achieved);
  }

  function renderModeBar() {
    ui.modeBtns.forEach((b) => {
      const on = b.dataset.mode === state.user.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ui.modeDesc.textContent = MODE_DESC[state.user.mode] || '';
  }

  function welcomeHtml() {
    const noKey = !state.settings.apiKey.trim();
    return `<div class="welcome">
      <div class="welcome-title">Привет! Я <strong>${esc(BOT_NAME)}</strong>.</div>
      <ul>
        <li><strong>🪞 Зеркало</strong> — выгрузить мысли и разобрать состояние.</li>
        <li><strong>🧭 Стратег-Навигатор</strong> — удержать вектор и выбрать 1 главное дело.</li>
        <li><strong>✍️ В журнал / Парковка</strong> — надиктуй идею (сам создам нужный раздел: книга, шутки, дом, семья, работа) или скажи «запись в дневник» — красиво отредактирую и сохраню.</li>
        <li><strong>📅 Календарь задач</strong> — сроки, шкала прогресса и напоминания за час.</li>
      </ul>
      ${noKey ? '<p class="welcome-note">⚠️ Чтобы начать, откройте <a href="#settings">⚙️ Настройки</a> и вставьте ключ Gemini API — он сохранится только в этом браузере.</p>' : ''}
    </div>`;
  }

  function messageHtml(m) {
    if (m.role === 'notice') {
      let actions = '';
      if (m.kind === 'morning') {
        actions = '<div class="notice-actions">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
          `<button class="energy-mini ${state.user.energy === n ? 'current' : ''}" type="button" data-energy="${n}" aria-label="Энергия ${n} из 10">${n}</button>`
        ).join('') + '</div>';
      } else if (m.kind === 'evening') {
        actions = '<div class="notice-actions"><button class="btn-ghost small" type="button" data-move-tomorrow>➡️ Перенести остаток на завтра</button></div>';
      }
      return `<div class="msg notice kind-${esc(m.kind || 'info')}"><div class="bubble">${mdToHtml(m.content)}${actions}</div></div>`;
    }
    const time = m.at ? fmtTime(m.at) : '';
    return `<div class="msg ${m.role}"><div class="bubble">${mdToHtml(m.content)}</div>${time ? `<span class="time">${esc(time)}</span>` : ''}</div>`;
  }

  function renderChat() {
    const log = ui.chatLog;
    const html = [];
    if (!state.messages.length && !pending.userText && !pending.typing) html.push(welcomeHtml());
    for (const m of state.messages) html.push(messageHtml(m));
    if (pending.userText) {
      html.push(`<div class="msg user"><div class="bubble">${esc(pending.userText)}</div></div>`);
    }
    if (pending.typing) {
      html.push('<div class="msg model"><div class="bubble"><span class="typing" aria-label="Думаю..."><i></i><i></i><i></i></span></div></div>');
    }
    log.innerHTML = html.join('');
    log.scrollTop = log.scrollHeight;
  }

  let journalFilter = { type: 'all', category: 'all' };
  let journalSearchQuery = '';

  function renderJournal() {
    ui.journalTabs.forEach((b) => b.classList.toggle('active', b.dataset.jtype === journalFilter.type));
    const catColors = catColorMap(getInboxCategories());

    if (journalFilter.type === 'inbox') {
      const cats = getInboxCategories();
      if (journalFilter.category !== 'all' && !cats.some((c) => c.name === journalFilter.category)) {
        journalFilter.category = 'all';
      }
      const selCat = journalFilter.category !== 'all' && journalFilter.category !== 'Общее';
      ui.catBar.hidden = false;
      ui.catBar.innerHTML =
        `<button class="cat-pill ${journalFilter.category === 'all' ? 'active' : ''}" type="button" data-cat="all">Все разделы</button>` +
        cats.map((c) => {
          const col = catColors.get(c.name) || CAT_PALETTE[0];
          const active = journalFilter.category === c.name;
          const st = active
            ? `background:${col};border-color:${col};color:#12161c;`
            : `background:${hexRgba(col, 0.13)};border-color:${hexRgba(col, 0.55)};color:${col};`;
          return `<button class="cat-pill cat-colored${active ? ' active' : ''}" type="button" style="${st}" data-cat="${esc(c.name)}" title="${c.user ? 'Папка создана вручную — ИИ раскладывает идеи по ней' : 'Раздел из записей'}">${c.user ? '📂' : '📁'} ${esc(c.name)} (${c.count})</button>`;
        }).join('') +
        `<button class="cat-pill cat-add" type="button" data-cat-add title="Создать папку — ИИ будет раскладывать идеи по ней">＋ Папка</button>` +
        (selCat ? `<span class="cat-actions"><button class="cat-pill cat-act" type="button" data-cat-rename title="Переименовать папку">✎ Переименовать</button><button class="cat-pill cat-act cat-act-del" type="button" data-cat-delete title="Удалить папку">🗑 Удалить</button></span>` : '');
    } else {
      ui.catBar.hidden = true;
      ui.catBar.innerHTML = '';
    }

    const q = journalSearchQuery.trim().toLowerCase();
    let items = state.journal.slice();
    if (journalFilter.type === 'diary') items = items.filter((e) => e.entryType === 'diary');
    else if (journalFilter.type === 'inbox') items = items.filter((e) => e.entryType === 'inbox');

    if (journalFilter.type === 'inbox' && journalFilter.category !== 'all') {
      items = items.filter((e) => ((e.category || '').trim() || 'Общее') === journalFilter.category);
    }
    if (q) {
      items = items.filter((e) => (e.summary + ' ' + (e.category || '')).toLowerCase().includes(q));
    }
    items.sort((a, b) => ((Number(b.id) || 0) - (Number(a.id) || 0)) || String(b.createdAt).localeCompare(String(a.createdAt)));

    if (!items.length) {
      ui.journalList.innerHTML = `<div class="empty">${state.journal.length ? 'Ничего не найдено.' : 'Записей пока нет. Напиши или надиктуй что-нибудь помощнику — или добавь выше.'}</div>`;
      return;
    }

    if (journalFilter.type === 'diary') {
      renderNotebook(items);
      return;
    }

    ui.journalList.innerHTML = items.map((e) => {
      const eid = esc(String(e.id));
      const inboxCat = e.entryType === 'inbox' ? ((e.category || '').trim() || 'Общее') : '';
      const catCol = inboxCat ? (catColors.get(inboxCat) || CAT_PALETTE[0]) : '';
      const catBadge = inboxCat
        ? `<span class="badge cat" style="background:${hexRgba(catCol, 0.15)};color:${catCol};border-color:${hexRgba(catCol, 0.45)}">📁 ${esc(inboxCat)}</span>`
        : '';
      return `<div class="card" data-entry-id="${eid}">
        <div class="card-main">
          <div class="meta">
            <span class="badge ${esc(e.entryType)}">${esc(LABELS[e.entryType] || e.entryType)}</span>
            ${catBadge}
            <span>${esc(fmtCreated(e.createdAt))}</span>
          </div>
          <div class="summary-text">${esc(e.summary)}</div>
        </div>
        <span class="card-acts">
          <button class="edit" type="button" title="Редактировать запись" aria-label="Редактировать запись" data-edit-journal="${eid}">✎</button>
          <button class="del" type="button" title="Удалить" aria-label="Удалить запись" data-del-journal="${eid}">✕</button>
        </span>
      </div>`;
    }).join('');
  }

  /* ---------------- Дневник-блокнот ---------------- */

  let nbPen = { id: null, color: NOTE_INKS[0].color, eraser: false };
  let nbSaveQueue = {};
  let nbDirty = new Set();
  let nbPickerPageId = null;
  let nbStickerSel = null;
  let stickerPack = null;
  let stickerPackLoading = null;

  function pluralRu(n, forms) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  }

  function diaryDayKey(iso) {
    const t = new Date(iso);
    return isNaN(t.getTime()) ? String(iso || '') : localDateStr(t);
  }

  // Один лист блокнота = один день: все дневниковые записи дня по времени.
  function groupDiaryByDay(items) {
    const map = new Map();
    for (const e of items) {
      const key = diaryDayKey(e.createdAt);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(e);
    }
    const days = [];
    for (const [key, list] of map) {
      list.sort((a, b) => (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
      days.push({ key, anchor: list[0], entries: list, date: diaryDateInfo(list[0].createdAt) });
    }
    days.sort((a, b) => String(b.key).localeCompare(String(a.key)));
    return days;
  }

  // Поля/рисунок — общие для листа дня, поэтому храним их на самой ранней записи дня (якоре).
  function mergeDayMeta(journal) {
    const changed = new Set();
    const groups = new Map();
    for (const e of journal) {
      if (!e || e.entryType !== 'diary') continue;
      const t = new Date(e.createdAt);
      if (isNaN(t.getTime())) continue;
      const key = localDateStr(t);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
      const anchor = list[0];
      const margins = [];
      const strokes = [];
      const stickers = [];
      for (const e of list) {
        const m = str(e.margin).trim();
        if (m) margins.push(m);
        if (e.drawing && Array.isArray(e.drawing.strokes) && e.drawing.strokes.length) strokes.push(...e.drawing.strokes);
        if (Array.isArray(e.stickers) && e.stickers.length) stickers.push(...e.stickers);
      }
      const newMargin = margins.join('\n');
      const newDrawing = strokes.length ? { strokes } : null;
      const newStickers = stickers;
      if (str(anchor.margin) !== newMargin || JSON.stringify(anchor.drawing || null) !== JSON.stringify(newDrawing) || JSON.stringify(Array.isArray(anchor.stickers) ? anchor.stickers : []) !== JSON.stringify(newStickers)) {
        anchor.margin = newMargin;
        anchor.drawing = newDrawing;
        anchor.stickers = newStickers;
        changed.add(String(anchor.id));
      }
      for (let i = 1; i < list.length; i++) {
        const e = list[i];
        if (str(e.margin) || e.drawing || (Array.isArray(e.stickers) && e.stickers.length)) {
          e.margin = '';
          e.drawing = null;
          e.stickers = [];
          changed.add(String(e.id));
        }
      }
    }
    return changed;
  }

  let metaPushChain = Promise.resolve();
  function pushJournalMeta(ids) {
    if (!syncEnabled() || !ids || !ids.size) return;
    const list = [...ids];
    metaPushChain = metaPushChain.then(async () => {
      for (const id of list) {
        const e = state.journal.find((x) => String(x.id) === String(id));
        if (!e) continue;
        try {
          await syncApi('POST', '/api/journal/' + encodeURIComponent(id) + '/meta', { margin: e.margin || '', drawing: e.drawing || null });
        } catch (err) { /* повторим при следующей синхронизации */ }
      }
    }).catch(() => {});
  }

  // Если удалить запись-якорь дня, её поля и рисунок переезжают на следующую запись этого дня.
  function diaryMetaSuccessor(id) {
    const ent = state.journal.find((x) => String(x.id) === String(id));
    if (!ent || ent.entryType !== 'diary') return null;
    const hasMeta = str(ent.margin).trim() || ent.drawing || (Array.isArray(ent.stickers) && ent.stickers.length);
    if (!hasMeta) return null;
    const key = diaryDayKey(ent.createdAt);
    const rest = state.journal.filter((x) => String(x.id) !== String(id) && x.entryType === 'diary' && diaryDayKey(x.createdAt) === key);
    if (!rest.length) return null;
    rest.sort((a, b) => (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
    const target = rest[0];
    const margins = [target.margin, ent.margin].map((m) => str(m).trim()).filter(Boolean);
    const strokes = [];
    if (target.drawing && Array.isArray(target.drawing.strokes)) strokes.push(...target.drawing.strokes);
    if (ent.drawing && Array.isArray(ent.drawing.strokes)) strokes.push(...ent.drawing.strokes);
    const stickers = [];
    if (Array.isArray(target.stickers)) stickers.push(...target.stickers);
    if (Array.isArray(ent.stickers)) stickers.push(...ent.stickers);
    return { target, margin: margins.join('\n'), drawing: strokes.length ? { strokes } : null, stickers };
  }

  /* ---------------- Редактирование текста записей ---------------- */

  function editGrowInput(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    const min = ta.classList.contains('card-edit-input') ? 84 : 62;
    ta.style.height = Math.max(min, ta.scrollHeight) + 'px';
  }

  function entryEditStart(row, id) {
    if (!row) return;
    const ent = state.journal.find((x) => String(x.id) === String(id));
    if (!ent) return;
    const eid = esc(String(id));
    if (row.classList.contains('nb-entry')) {
      if (row.classList.contains('nb-entry-editing')) return;
      const textEl = row.querySelector('.nb-entry-text');
      if (!textEl) return;
      row.classList.add('nb-entry-editing');
      textEl.outerHTML = `<div class="nb-entry-edit"><textarea class="nb-entry-input" data-nb-edit-input="${eid}" rows="2" aria-label="Текст записи">${esc(ent.summary)}</textarea><div class="nb-edit-actions"><button class="nb-edit-save" type="button" data-nb-edit-save="${eid}">✓ Сохранить</button><button class="nb-edit-cancel" type="button" data-nb-edit-cancel="${eid}">Отмена</button></div></div>`;
    } else if (row.classList.contains('card')) {
      if (row.classList.contains('card-editing')) return;
      const textEl = row.querySelector('.summary-text');
      if (!textEl) return;
      row.classList.add('card-editing');
      textEl.outerHTML = `<div class="card-edit"><textarea class="card-edit-input" data-nb-edit-input="${eid}" rows="3" aria-label="Текст записи">${esc(ent.summary)}</textarea><div class="nb-edit-actions"><button class="nb-edit-save" type="button" data-nb-edit-save="${eid}">✓ Сохранить</button><button class="nb-edit-cancel" type="button" data-nb-edit-cancel="${eid}">Отмена</button></div></div>`;
    } else {
      return;
    }
    const ta = row.querySelector('[data-nb-edit-input]');
    if (ta) {
      ta.addEventListener('input', () => editGrowInput(ta));
      editGrowInput(ta);
      ta.focus();
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* ignore */ }
    }
  }

  function entryEditCancel(row) {
    if (!row) return;
    const ta = row.querySelector('[data-nb-edit-input]');
    const id = ta ? ta.dataset.nbEditInput : '';
    const ent = state.journal.find((x) => String(x.id) === String(id));
    if (row.classList.contains('nb-entry')) {
      const wrap = row.querySelector('.nb-entry-edit');
      if (wrap) wrap.outerHTML = `<div class="nb-entry-text">${esc(ent ? ent.summary : '')}</div>`;
      row.classList.remove('nb-entry-editing');
    } else if (row.classList.contains('card')) {
      const wrap = row.querySelector('.card-edit');
      if (wrap) wrap.outerHTML = `<div class="summary-text">${esc(ent ? ent.summary : '')}</div>`;
      row.classList.remove('card-editing');
    }
  }

  function entryEditSave(id, rawValue, row) {
    const ent = state.journal.find((x) => String(x.id) === String(id));
    if (!ent) return;
    const text = str(rawValue).replace(/\r\n/g, '\n').trim();
    if (!text) { toast('Текст записи не может быть пустым', 'info', 3000); return; }
    if (text === ent.summary) { entryEditCancel(row); return; }
    if (syncEnabled()) {
      syncApi('POST', '/api/journal/' + encodeURIComponent(String(id)) + '/text', { summary: text })
        .then((d) => { applyCloudState(d.state); toast('Запись сохранена', 'info', 2500); })
        .catch((err) => toast('Не удалось сохранить запись: ' + ((err && err.message) || err), 'error', 5000));
      return;
    }
    ent.summary = text;
    saveState();
    renderJournal();
    updateDataStats();
    toast('Запись сохранена', 'info', 2500);
  }

  function notebookDayHtml(day) {
    const anchor = day.anchor;
    const id = esc(String(anchor.id));
    const penOn = String(nbPen.id) === String(anchor.id);
    const d = day.date;
    const countLabel = `${day.entries.length} ${pluralRu(day.entries.length, ['запись', 'записи', 'записей'])}`;
    const stickers = Array.isArray(anchor.stickers) ? anchor.stickers : [];
    const selIdx = nbStickerSel && String(nbStickerSel.pageId) === String(anchor.id) ? nbStickerSel.index : -1;
    const stickersHtml = stickers.map((st, i) => `<img class="nb-sticker${i === selIdx ? ' nb-sticker-sel' : ''}" data-nb-sticker="${i}" src="${esc(stickerUrl(st.idx))}" style="left:${(st.x * 100).toFixed(3)}%;top:${(st.y * 100).toFixed(3)}%;width:${(st.size * 100).toFixed(3)}%;transform:translate(-50%,-50%) rotate(${Number(st.rot) || 0}deg)" alt="" draggable="false" loading="lazy">`).join('');
    const pickerOpen = String(nbPickerPageId) === String(anchor.id);
    const entriesHtml = day.entries.map((e) => {
      const eid = esc(String(e.id));
      return `<div class="nb-entry" data-entry-id="${eid}">
          <span class="nb-time">${esc(fmtTime(e.createdAt) || '—')}</span>
          <div class="nb-entry-text">${esc(e.summary)}</div>
          <span class="nb-entry-acts">
            <button class="nb-entry-edit-btn" type="button" title="Редактировать запись" aria-label="Редактировать запись" data-nb-edit="${eid}">✎</button>
            <button class="nb-entry-del" type="button" title="Удалить эту запись" aria-label="Удалить запись" data-del-journal="${eid}">✕</button>
          </span>
        </div>`;
    }).join('');
    return `<article class="nb-page${penOn ? ' nb-pen-on' : ''}" data-nb-id="${id}" data-nb-day="${esc(day.key)}">
      <div class="nb-holes" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <div class="nb-inner">
        <div class="nb-date">
          <span class="nb-date-main">${esc(d.main)}</span>
          <span class="nb-date-week">${esc(d.weekday)}</span>
          <span class="nb-date-count">${esc(countLabel)}</span>
          <svg class="nb-scribble" viewBox="0 0 260 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 9 C 30 2, 58 12, 88 6 S 136 11 164 5 S 216 10 257 4"/></svg>
        </div>
        <div class="nb-sheet">
          <div class="nb-day-text">${entriesHtml}</div>
          <aside class="nb-margin">
            <span class="nb-margin-label">на полях</span>
            <textarea class="nb-margin-input" data-nb-margin="${id}" rows="2" placeholder="заметка на полях…" aria-label="Заметка на полях">${esc(anchor.margin || '')}</textarea>
          </aside>
          <div class="nb-stickers" data-nb-stickers="${id}">${stickersHtml}</div>
          <canvas class="nb-canvas${penOn ? ' nb-canvas-active' : ''}" data-nb-canvas="${id}" aria-label="Рисунок на странице"></canvas>
        </div>
        <div class="nb-tools">
          <button class="nb-tool nb-pen-toggle${penOn ? ' active' : ''}" type="button" data-nb-pen="${id}">${penOn ? '✏️ Рисую — готово' : '✏️ Рисовать'}</button>
          <span class="nb-palette" data-nb-palette="${id}"${penOn ? '' : ' hidden'}>
            ${NOTE_INKS.map((ink) => `<button class="nb-ink${nbPen.color === ink.color && !nbPen.eraser ? ' active' : ''}" type="button" style="--ink:${ink.color}" data-nb-color="${ink.color}" title="${esc(ink.label)}" aria-label="${esc(ink.label)}"></button>`).join('')}
            <button class="nb-tool nb-eraser${nbPen.eraser ? ' active' : ''}" type="button" data-nb-eraser="${id}" title="Ластик" aria-label="Ластик">🧽</button>
            <button class="nb-tool" type="button" data-nb-clear="${id}" title="Стереть весь рисунок на листе">Очистить лист</button>
          </span>
          <button class="nb-tool nb-sticker-open${pickerOpen ? ' active' : ''}" type="button" data-nb-sticker-open="${id}" title="Приклеить стикер из набора Luck3">😊 Стикер</button>
          <span class="nb-sticker-ctl" data-nb-sticker-ctl="${id}"${selIdx >= 0 ? '' : ' hidden'}>
            <button class="nb-tool nb-stick-btn" type="button" data-nbstick-act="small" title="Меньше">−</button>
            <button class="nb-tool nb-stick-btn" type="button" data-nbstick-act="big" title="Больше">＋</button>
            <button class="nb-tool nb-stick-btn" type="button" data-nbstick-act="rotl" title="Повернуть влево">⟲</button>
            <button class="nb-tool nb-stick-btn" type="button" data-nbstick-act="rotr" title="Повернуть вправо">⟳</button>
            <button class="nb-tool nb-stick-btn nb-stick-del" type="button" data-nbstick-act="del" title="Убрать стикер">✕</button>
          </span>
        </div>
        <div class="nb-sticker-picker" data-nb-picker="${id}"${pickerOpen ? '' : ' hidden'}>
          <div class="nb-sticker-picker-head">
            <span>Стикеры Luck3 — нажмите, чтобы приклеить на лист, потом перетащите</span>
            <button class="nb-tool" type="button" data-nb-sticker-close="${id}">Скрыть</button>
          </div>
          <div class="nb-sticker-grid" data-nb-sticker-grid="${id}"></div>
        </div>
      </div>
    </article>`;
  }

  function renderNotebook(items) {
    const days = groupDiaryByDay(items);
    if (nbPen.id && !days.some((d) => String(d.anchor.id) === String(nbPen.id))) nbPen.id = null;
    if (nbPickerPageId && !days.some((d) => String(d.anchor.id) === String(nbPickerPageId))) nbPickerPageId = null;
    if (nbStickerSel && !days.some((d) => String(d.anchor.id) === String(nbStickerSel.pageId))) nbStickerSel = null;
    ui.journalList.innerHTML = `<div class="nb-book">
      <div class="nb-book-hint">✒️ Дневник как блокнот: один лист — один день. Записи дня идут по времени сверху вниз; можно писать на полях, рисовать ручкой и клеить стикеры.</div>
      ${days.map(notebookDayHtml).join('')}
    </div>`;
    requestAnimationFrame(() => {
      $$('.nb-canvas', ui.journalList).forEach(nbAttachCanvas);
      $$('.nb-page', ui.journalList).forEach(nbAttachStickers);
      if (nbPickerPageId) {
        const pageEl = ui.journalList.querySelector('.nb-page[data-nb-id="' + String(nbPickerPageId) + '"]');
        if (pageEl) fillStickerPicker(pageEl);
      }
    });
  }

  /* ---------------- Стикеры Luck3 ---------------- */

  function stickerBase() {
    return (str(state.settings.syncUrl).trim() || DEFAULT_SYNC_URL).replace(/\/+$/, '') || DEFAULT_SYNC_URL;
  }

  function stickerUrl(idx) {
    return stickerBase() + '/api/stickers/' + STICKER_SET + '/' + encodeURIComponent(String(idx));
  }

  function renderStickerGrid(grid) {
    if (!stickerPack || !Array.isArray(stickerPack.stickers)) return;
    grid.dataset.loaded = '1';
    grid.innerHTML = stickerPack.stickers.map((st) => `<button class="nb-sticker-item" type="button" data-nb-sticker-pick="${st.i}" title="${esc(st.emoji || '')}"><img src="${esc(stickerUrl(st.i))}" alt="${esc(st.emoji || '')}" loading="lazy" draggable="false"></button>`).join('');
  }

  function fillStickerPicker(pageEl) {
    const grid = pageEl.querySelector('.nb-sticker-grid');
    if (!grid) return;
    if (grid.dataset.loaded === '1' || grid.dataset.loaded === 'loading') return;
    if (stickerPack) { renderStickerGrid(grid); return; }
    grid.dataset.loaded = 'loading';
    grid.innerHTML = '<div class="nb-sticker-note">Загружаю стикеры…</div>';
    if (!stickerPackLoading) {
      stickerPackLoading = fetch(stickerBase() + '/api/stickers/' + STICKER_SET)
        .then((r) => r.json())
        .then((data) => {
          if (!data || !data.ok || !data.set || !Array.isArray(data.set.stickers)) throw new Error((data && data.error) || 'нет данных');
          stickerPack = data.set;
          return stickerPack;
        })
        .finally(() => { stickerPackLoading = null; });
    }
    stickerPackLoading
      .then(() => {
        $$('.nb-sticker-grid', ui.journalList).forEach((g) => { if (g.dataset.loaded === 'loading') { g.dataset.loaded = ''; renderStickerGrid(g); } });
      })
      .catch(() => {
        $$('.nb-sticker-grid', ui.journalList).forEach((g) => {
          if (g.dataset.loaded !== 'loading') return;
          g.dataset.loaded = '';
          g.innerHTML = '<div class="nb-sticker-note">Не удалось загрузить стикеры — нужна связь с интернетом. Нажмите «Стикер» ещё раз, чтобы повторить.</div>';
        });
      });
  }

  function nbAttachStickers(pageEl) {
    const id = pageEl.dataset.nbId;
    const layer = pageEl.querySelector('.nb-stickers');
    if (!layer) return;
    const sheet = pageEl.querySelector('.nb-sheet');
    layer.addEventListener('pointerdown', (ev) => {
      const el = ev.target instanceof Element ? ev.target.closest('.nb-sticker') : null;
      if (!el) return;
      if (String(nbPen.id) === String(id)) return;
      const entry = state.journal.find((x) => String(x.id) === String(id));
      if (!entry || !Array.isArray(entry.stickers)) return;
      const si = Number(el.dataset.nbSticker);
      const st = entry.stickers[si];
      if (!st) return;
      ev.preventDefault();
      try { el.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      nbStickerSel = { pageId: String(id), index: si };
      nbUpdateStickerUi(pageEl);
      const rect = sheet.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const sx = st.x;
      const sy = st.y;
      el.classList.add('nb-sticker-drag');
      const move = (me) => {
        if (me.pointerId !== ev.pointerId) return;
        st.x = clamp01(sx + (me.clientX - startX) / Math.max(1, rect.width));
        st.y = clamp01(sy + (me.clientY - startY) / Math.max(1, rect.height));
        el.style.left = (st.x * 100) + '%';
        el.style.top = (st.y * 100) + '%';
      };
      const up = (ue) => {
        if (ue.pointerId !== ev.pointerId) return;
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        el.classList.remove('nb-sticker-drag');
        nbQueueSave(id);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  function nbUpdateStickerUi(pageEl) {
    if (!pageEl) {
      if (!nbStickerSel) return;
      pageEl = ui.journalList.querySelector('.nb-page[data-nb-id="' + String(nbStickerSel.pageId) + '"]');
      if (!pageEl) return;
    }
    const id = pageEl.dataset.nbId;
    const sel = nbStickerSel && String(nbStickerSel.pageId) === String(id) ? nbStickerSel.index : -1;
    const ctl = pageEl.querySelector('[data-nb-sticker-ctl]');
    if (ctl) ctl.hidden = sel < 0;
    $$('.nb-sticker', pageEl).forEach((el) => el.classList.toggle('nb-sticker-sel', Number(el.dataset.nbSticker) === sel));
  }

  function nbAddSticker(pageEl, idx) {
    const id = pageEl.dataset.nbId;
    const entry = state.journal.find((x) => String(x.id) === String(id));
    if (!entry) return;
    if (!Array.isArray(entry.stickers)) entry.stickers = [];
    if (entry.stickers.length >= STICKER_MAX_PER_PAGE) { toast('На листе уже максимум стикеров', 'info', 3000); return; }
    const n = entry.stickers.length;
    const st = {
      idx: Math.max(0, Math.round(Number(idx) || 0)),
      x: clamp01(0.5 + ((n % 4) - 1.5) * 0.13),
      y: clamp01(0.42 + (Math.floor(n / 4) % 3) * 0.13),
      size: 0.16,
      rot: (n % 2 ? 6 : -5)
    };
    entry.stickers.push(st);
    const layer = pageEl.querySelector('.nb-stickers');
    if (layer) {
      const img = document.createElement('img');
      img.className = 'nb-sticker';
      img.dataset.nbSticker = String(n);
      img.src = stickerUrl(st.idx);
      img.alt = '';
      img.draggable = false;
      img.style.left = (st.x * 100) + '%';
      img.style.top = (st.y * 100) + '%';
      img.style.width = (st.size * 100) + '%';
      img.style.transform = `translate(-50%,-50%) rotate(${st.rot}deg)`;
      layer.appendChild(img);
    }
    nbStickerSel = { pageId: String(id), index: n };
    nbUpdateStickerUi(pageEl);
    nbQueueSave(id);
  }

  function nbStickerAct(act) {
    if (!nbStickerSel) return;
    const id = String(nbStickerSel.pageId);
    const pageEl = ui.journalList.querySelector('.nb-page[data-nb-id="' + id + '"]');
    const entry = state.journal.find((x) => String(x.id) === id);
    if (!pageEl || !entry || !Array.isArray(entry.stickers)) return;
    const si = nbStickerSel.index;
    const st = entry.stickers[si];
    if (!st) return;
    if (act === 'del') {
      entry.stickers.splice(si, 1);
      nbStickerSel = null;
      nbQueueSave(id);
      renderJournal();
      return;
    }
    if (act === 'big') st.size = Math.min(0.9, +(st.size * 1.15).toFixed(4));
    else if (act === 'small') st.size = Math.max(0.05, +(st.size / 1.15).toFixed(4));
    else if (act === 'rotl') st.rot = ((st.rot - 15 + 540) % 360) - 180;
    else if (act === 'rotr') st.rot = ((st.rot + 15 + 540) % 360) - 180;
    else return;
    const img = $$('.nb-sticker', pageEl).find((el) => Number(el.dataset.nbSticker) === si);
    if (img) {
      img.style.width = (st.size * 100) + '%';
      img.style.transform = `translate(-50%,-50%) rotate(${st.rot}deg)`;
    }
    nbQueueSave(id);
  }

  function applyPenUi() {
    $$('.nb-page', ui.journalList).forEach((page) => {
      const on = String(nbPen.id) === String(page.dataset.nbId);
      page.classList.toggle('nb-pen-on', on);
      const cv = page.querySelector('.nb-canvas');
      if (cv) cv.classList.toggle('nb-canvas-active', on);
      const pal = page.querySelector('.nb-palette');
      if (pal) pal.hidden = !on;
      const btn = page.querySelector('.nb-pen-toggle');
      if (btn) { btn.classList.toggle('active', on); btn.textContent = on ? '✏️ Рисую — готово' : '✏️ Рисовать'; }
      $$('.nb-ink', page).forEach((b) => b.classList.toggle('active', b.dataset.nbColor === nbPen.color && !nbPen.eraser));
      const er = page.querySelector('.nb-eraser');
      if (er) er.classList.toggle('active', nbPen.eraser);
    });
  }

  function nbDrawer(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, rect };
  }

  function nbRedraw(canvas, drawing) {
    const { ctx, rect } = nbDrawer(canvas);
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (!rect.width || !rect.height) return;
    const strokes = (drawing && Array.isArray(drawing.strokes)) ? drawing.strokes : [];
    for (const s of strokes) {
      const pts = Array.isArray(s.pts) ? s.pts : [];
      if (!pts.length) continue;
      const color = s.color || NOTE_INKS[0].color;
      ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(1, (Number(s.w) || 0.0035) * rect.width);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0] * rect.width, pts[0][1] * rect.height, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * rect.width, pts[0][1] * rect.height);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = ((pts[i][0] + pts[i + 1][0]) / 2) * rect.width;
        const my = ((pts[i][1] + pts[i + 1][1]) / 2) * rect.height;
        ctx.quadraticCurveTo(pts[i][0] * rect.width, pts[i][1] * rect.height, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0] * rect.width, last[1] * rect.height);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function nbAttachCanvas(canvas) {
    const id = canvas.dataset.nbCanvas;
    const findEntry = () => state.journal.find((e) => String(e.id) === String(id));
    const paint = () => { const e = findEntry(); nbRedraw(canvas, e && e.drawing); };
    requestAnimationFrame(paint);
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { if (!canvas._nbStroke) paint(); });
      ro.observe(canvas.parentElement);
    }
    const toNorm = (ev, rect) => [clamp01((ev.clientX - rect.left) / rect.width), clamp01((ev.clientY - rect.top) / rect.height)];
    canvas.addEventListener('pointerdown', (ev) => {
      if (String(nbPen.id) !== String(id)) return;
      if (ev.button !== undefined && ev.button !== 0) return;
      const e = findEntry();
      if (!e) return;
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
      const rect = canvas.getBoundingClientRect();
      if (!e.drawing || !Array.isArray(e.drawing.strokes)) e.drawing = { strokes: [] };
      const stroke = { color: nbPen.color, w: nbPen.eraser ? 0.018 : 0.0032, erase: nbPen.eraser, pts: [toNorm(ev, rect)] };
      e.drawing.strokes.push(stroke);
      nbDirty.add(String(id));
      canvas._nbStroke = { pointerId: ev.pointerId, stroke, last: stroke.pts[0], rect };
      const { ctx } = nbDrawer(canvas);
      ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
      ctx.fillStyle = stroke.color;
      ctx.beginPath();
      ctx.arc(stroke.pts[0][0] * rect.width, stroke.pts[0][1] * rect.height, Math.max(1, stroke.w * rect.width) / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    });
    canvas.addEventListener('pointermove', (ev) => {
      const st = canvas._nbStroke;
      if (!st || st.pointerId !== ev.pointerId) return;
      ev.preventDefault();
      const rect = st.rect;
      const p = toNorm(ev, rect);
      const dx = (p[0] - st.last[0]) * rect.width;
      const dy = (p[1] - st.last[1]) * rect.height;
      if (dx * dx + dy * dy < 1.5) return;
      st.stroke.pts.push(p);
      const { ctx } = nbDrawer(canvas);
      ctx.globalCompositeOperation = st.stroke.erase ? 'destination-out' : 'source-over';
      ctx.strokeStyle = st.stroke.color;
      ctx.lineWidth = Math.max(1, st.stroke.w * rect.width);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(st.last[0] * rect.width, st.last[1] * rect.height);
      ctx.lineTo(p[0] * rect.width, p[1] * rect.height);
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      st.last = p;
    });
    const finish = (ev) => {
      const st = canvas._nbStroke;
      if (!st || (ev && st.pointerId !== ev.pointerId)) return;
      canvas._nbStroke = null;
      paint();
      nbQueueSave(id);
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
  }

  function nbQueueSave(id) {
    const key = String(id);
    nbDirty.add(key);
    clearTimeout(nbSaveQueue[key]);
    nbSaveQueue[key] = setTimeout(() => nbFlushSave(key), 700);
  }

  function nbFlushSave(id) {
    const key = String(id);
    clearTimeout(nbSaveQueue[key]);
    delete nbSaveQueue[key];
    if (!nbDirty.has(key)) return;
    const e = state.journal.find((x) => String(x.id) === key);
    nbDirty.delete(key);
    if (!e) return;
    if (syncEnabled()) {
      syncApi('POST', '/api/journal/' + encodeURIComponent(key) + '/meta', { margin: e.margin || '', drawing: e.drawing || null, stickers: Array.isArray(e.stickers) ? e.stickers : [] })
        .then((d) => {
          if (!d || !d.state) return;
          const beforeIds = state.journal.map((x) => String(x.id)).join(',');
          const keep = {};
          for (const k of nbDirty) {
            const cur = state.journal.find((x) => String(x.id) === k);
            if (cur) keep[k] = { margin: cur.margin || '', drawing: cur.drawing || null, stickers: Array.isArray(cur.stickers) ? cur.stickers : [] };
          }
          applyCloudState(d.state, { skipJournalRender: true });
          for (const k in keep) {
            const ent = state.journal.find((x) => String(x.id) === k);
            if (ent) { ent.margin = keep[k].margin; ent.drawing = keep[k].drawing; ent.stickers = keep[k].stickers; }
          }
          const afterIds = state.journal.map((x) => String(x.id)).join(',');
          if (beforeIds !== afterIds && !Object.keys(keep).length) renderJournal();
        })
        .catch((err) => {
          nbDirty.add(key);
          toast('Не удалось сохранить запись дневника: ' + ((err && err.message) || err), 'error', 5000);
        });
      return;
    }
    saveState();
  }

  /* ---------------- PIN-код ---------------- */

  let pinEntry = '';

  function currentPin() { return str(state.settings.pin); }

  function renderLockDots() {
    if (!ui.lockDots) return;
    const len = Math.max(4, currentPin().length || 4);
    const shown = Math.min(pinEntry.length, len);
    ui.lockDots.innerHTML = Array.from({ length: len }, (_, i) => `<i class="${i < shown ? 'on' : ''}"></i>`).join('');
  }

  function showLock() {
    if (!ui.lockScreen) return;
    pinEntry = '';
    if (ui.lockError) ui.lockError.textContent = '';
    renderLockDots();
    ui.lockScreen.hidden = false;
    document.body.classList.add('is-locked');
  }

  function hideLock() {
    if (!ui.lockScreen) return;
    ui.lockScreen.hidden = true;
    document.body.classList.remove('is-locked');
  }

  function pinIsUnlocked() {
    const pin = currentPin();
    if (!pin) return true;
    try { return sessionStorage.getItem(SESSION_UNLOCK_KEY) === pin; } catch (e) { return false; }
  }

  function submitPin() {
    const pin = currentPin();
    if (!pin) { hideLock(); return; }
    if (pinEntry === pin) {
      try { sessionStorage.setItem(SESSION_UNLOCK_KEY, pin); } catch (e) { /* ignore */ }
      hideLock();
      return;
    }
    if (ui.lockError) ui.lockError.textContent = 'Неверный PIN-код';
    if (ui.lockCard) {
      ui.lockCard.classList.add('lock-shake');
      setTimeout(() => ui.lockCard.classList.remove('lock-shake'), 450);
    }
    pinEntry = '';
    renderLockDots();
  }

  function pressPinKey(key) {
    if (!ui.lockScreen || ui.lockScreen.hidden) return;
    if (key === 'del') { pinEntry = pinEntry.slice(0, -1); if (ui.lockError) ui.lockError.textContent = ''; renderLockDots(); return; }
    if (!/^\d$/.test(key)) return;
    if (pinEntry.length >= Math.max(4, currentPin().length || 4)) return;
    pinEntry += key;
    if (ui.lockError) ui.lockError.textContent = '';
    renderLockDots();
    if (pinEntry.length >= currentPin().length) setTimeout(submitPin, 120);
  }

  function initLock() {
    if (!ui.lockScreen) return;
    if (!pinIsUnlocked()) showLock();
    renderLockDots();
  }

  function renderTasks() {
    const tasks = state.tasks.slice().sort((a, b) =>
      String(a.dueAt).localeCompare(String(b.dueAt)) || (Number(a.id) || 0) - (Number(b.id) || 0));
    const done = tasks.filter((t) => t.isDone).length;
    const total = tasks.length;
    const pct = total ? Math.round((done / total) * 100) : 0;

    ui.taskProgressText.textContent = total ? `${pct}% (${done} из ${total})` : '0% (задач пока нет)';
    ui.taskProgressBar.style.width = pct + '%';

    if (!tasks.length) {
      ui.taskList.innerHTML = '<div class="empty">Задач пока нет. Напиши помощнику «напомни завтра в 10:00 ...» — или добавь выше.</div>';
      return;
    }

    const now = Date.now();
    ui.taskList.innerHTML = tasks.map((t) => {
      const due = parseDue(t.dueAt);
      const overdue = !t.isDone && due && due.getTime() < now;
      return `<div class="card task-card">
        <div class="card-main">
          <div class="meta">
            <span>${t.isDone ? '✅ Выполнено' : '⏳ В работе'}</span>
            <span>•</span>
            <span class="task-due ${overdue ? 'overdue' : ''}">Срок: ${esc(fmtDue(t.dueAt))}${overdue ? ' (просрочено)' : ''}</span>
          </div>
          <div class="task-title ${t.isDone ? 'done' : ''}">${esc(t.title)}</div>
        </div>
        <div class="task-actions">
          <button class="btn-ghost small" type="button" data-toggle-task="${esc(String(t.id))}">${t.isDone ? '↩️ Вернуть' : '✅ Готово'}</button>
          <button class="del" type="button" title="Удалить задачу" aria-label="Удалить задачу" data-del-task="${esc(String(t.id))}">✕</button>
        </div>
      </div>`;
    }).join('');
  }

  function updateDataStats() {
    if (!ui.dataStats) return;
    const inboxCount = state.journal.filter((e) => e.entryType === 'inbox').length;
    const diaryCount = state.journal.filter((e) => e.entryType === 'diary').length;
    const done = state.tasks.filter((t) => t.isDone).length;
    const chatCount = state.messages.filter((m) => m.role !== 'notice').length;
    ui.dataStats.textContent =
      `В журнале: ${state.journal.length} записей (дневник: ${diaryCount}, парковка: ${inboxCount}). ` +
      `Задач: ${state.tasks.length} (выполнено: ${done}). Замеров энергии: ${state.energyLog.length}. Сообщений в чате: ${chatCount}.`;
  }

  function renderAll() {
    renderEnergyPill();
    renderModeBar();
    renderChat();
    renderJournal();
    renderTasks();
    updateDataStats();
  }

  function loadSettingsUI() {
    ui.apiKeyInput.value = state.settings.apiKey;
    ui.modelInput.value = state.settings.model;
    ui.morningInput.value = state.settings.morningTime;
    ui.eveningInput.value = state.settings.eveningTime;
    if (ui.syncUrlInput) ui.syncUrlInput.value = state.settings.syncUrl || '';
    if (ui.syncTokenInput) ui.syncTokenInput.value = state.settings.syncToken || '';
    if (ui.pinInput) ui.pinInput.value = state.settings.pin || '';
    renderSyncStatus();
    renderNotifyStatus();
    updateDataStats();
  }

  function renderNotifyStatus() {
    if (!('Notification' in window)) {
      ui.notifyBtn.disabled = true;
      ui.notifyStatus.textContent = 'Уведомления в этом браузере не поддерживаются — напоминания будут показываться только внутри страницы.';
      return;
    }
    const p = Notification.permission;
    ui.notifyBtn.disabled = (p === 'granted');
    if (p === 'granted') ui.notifyStatus.textContent = 'Уведомления разрешены ✓';
    else if (p === 'denied') ui.notifyStatus.textContent = 'Уведомления запрещены в настройках браузера — напоминания будут показываться только внутри страницы.';
    else ui.notifyStatus.textContent = 'Уведомления ещё не разрешены. Нажмите кнопку — браузер спросит разрешение.';
  }

  /* ======================= ВКЛАДКИ ======================= */

  function activateTab(name, { updateHash = true } = {}) {
    if (!['chat', 'journal', 'tasks', 'settings'].includes(name)) name = 'chat';
    activeTab = name;
    ui.tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ui.views.forEach((v) => { v.hidden = v.dataset.view !== name; });
    if (updateHash) {
      try { history.replaceState(null, '', '#' + name); } catch (e) { /* ignore */ }
    }
    if (name === 'chat') ui.chatLog.scrollTop = ui.chatLog.scrollHeight;
  }

  /* ======================= ЧАТ ======================= */

  let isBusy = false;

  function setBusy(b) {
    ui.sendBtn.disabled = b;
    ui.sendBtn.textContent = b ? 'Думаю…' : 'Отправить';
    ui.chatInput.disabled = b;
  }

  function addNotice(content, kind = '') {
    state.messages.push({
      id: newId(state.messages),
      role: 'notice',
      content,
      at: new Date().toISOString(),
      kind
    });
    trimMessages();
    saveState();
    renderChat();
    updateDataStats();
  }

  function setMode(mode) {
    if (!SYSTEM_PROMPTS[mode]) mode = 'mirror';
    const changed = state.user.mode !== mode;
    if (syncEnabled()) {
      syncApi('POST', '/api/mode', { mode })
        .then((d) => {
          applyCloudState(d.state);
          if (changed) addNotice(MODE_DESC[mode] || '');
          renderSyncStatus();
        })
        .catch((e) => {
          toast('Не удалось сменить режим: ' + ((e && e.message) || e), 'error', 5000);
        });
      return;
    }
    state.user.mode = mode;
    saveState();
    renderModeBar();
    if (changed) addNotice(MODE_DESC[mode] || '');
  }

  async function sendMessage() {
    const text = ui.chatInput.value.trim();
    if (!text || isBusy) return;
    const synced = syncEnabled();
    if (!synced && !state.settings.apiKey.trim()) {
      addNotice('⚠️ Сначала вставьте ключ Gemini API в разделе «⚙️ Настройки» — без него я не смогу ответить. Ключ хранится только в вашем браузере.', 'error');
      activateTab('settings');
      ui.apiKeyInput.focus();
      return;
    }

    isBusy = true;
    setBusy(true);
    pending = { userText: text, typing: true };
    ui.chatInput.value = '';
    autoGrow();
    renderChat();

    try {
      if (synced) {
        const data = await syncApi('POST', '/api/chat', { text });
        pending = { userText: null, typing: false };
        applyCloudState(data.state);
        renderChat();
        renderJournal();
        renderTasks();
        updateDataStats();
        return;
      }
      const rawReply = await callGemini(text);
      const { cleanText, savedTasks, savedJournal } = extractAndSaveData(rawReply);

      let finalReply = cleanText || '';
      if (savedTasks.length) {
        let block = '\n\n🗓 Записал в календарь — напомню за час:';
        for (const t of savedTasks) block += `\n• ${t.title} — \`${t.due_at}\``;
        finalReply += block;
      }
      for (const j of savedJournal) {
        if (j.type === 'inbox') finalReply += `\n\n💡 Положил в «Парковку идей» → «${j.category}»:\n${j.summary}`;
        else finalReply += `\n\n📖 Записал в дневник:\n${j.summary}`;
      }
      finalReply = finalReply.replace(/^\n+/, '').trim();
      if (!finalReply) finalReply = 'Не удалось сформировать ответ. Попробуй ещё раз.';

      const nowIso = new Date().toISOString();
      state.messages.push({ id: newId(state.messages), role: 'user', content: text, at: nowIso, kind: '' });
      state.messages.push({ id: newId(state.messages), role: 'model', content: finalReply, at: new Date().toISOString(), kind: '' });
      trimMessages();
      saveState();

      pending = { userText: null, typing: false };
      renderChat();
      renderJournal();
      renderTasks();
      updateDataStats();
    } catch (err) {
      pending = { userText: null, typing: false };
      ui.chatInput.value = text;
      autoGrow();
      addNotice('Ошибка: ' + ((err && err.message) ? err.message : String(err)), 'error');
    } finally {
      isBusy = false;
      setBusy(false);
    }
  }

  function autoGrow() {
    ui.chatInput.style.height = 'auto';
    ui.chatInput.style.height = Math.min(ui.chatInput.scrollHeight, 160) + 'px';
  }

  /* ======================= ГОЛОСОВОЙ ВВОД ======================= */

  let recognition = null;
  let listening = false;

  function toggleVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      toast('Голосовой ввод не поддерживается этим браузером. Напишите текстом или откройте страницу в Chrome / Edge.', 'info', 5000);
      return;
    }
    if (listening && recognition) {
      try { recognition.stop(); } catch (e) { /* ignore */ }
      return;
    }
    try {
      recognition = new SR();
      recognition.lang = 'ru-RU';
      recognition.interimResults = true;
      recognition.continuous = false;
      const baseText = ui.chatInput.value.trim();

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interimText += r[0].transcript;
        }
        const spoken = (finalText + interimText).trim();
        ui.chatInput.value = [baseText, spoken].filter(Boolean).join(' ');
        autoGrow();
      };
      recognition.onerror = (event) => {
        listening = false;
        ui.micBtn.classList.remove('recording');
        const map = {
          'not-allowed': 'нет доступа к микрофону',
          'service-not-allowed': 'сервис распознавания недоступен',
          'no-speech': 'речь не распознана',
          'network': 'нет сети для распознавания',
          'audio-capture': 'микрофон не найден',
          'aborted': ''
        };
        const msg = Object.prototype.hasOwnProperty.call(map, event.error) ? map[event.error] : event.error;
        if (msg) toast('Голосовой ввод: ' + msg, 'info', 4000);
      };
      recognition.onend = () => {
        listening = false;
        ui.micBtn.classList.remove('recording');
      };

      recognition.start();
      listening = true;
      ui.micBtn.classList.add('recording');
      toast('Слушаю… Говорите', 'info', 2500);
    } catch (e) {
      listening = false;
      ui.micBtn.classList.remove('recording');
      toast('Не удалось запустить голосовой ввод: ' + (e && e.message ? e.message : e), 'error');
    }
  }

  /* ======================= НАПОМИНАНИЯ И РИТУАЛЫ ======================= */

  function wasRitual(type, dateStr) {
    return !!(state.ritualsLog && state.ritualsLog[dateStr] && state.ritualsLog[dateStr][type]);
  }

  function markRitual(type, dateStr) {
    if (!state.ritualsLog[dateStr]) state.ritualsLog[dateStr] = {};
    state.ritualsLog[dateStr][type] = true;
    saveState();
  }

  function todayTasks(dateStr) {
    return state.tasks.filter((t) => String(t.dueAt).startsWith(dateStr));
  }

  function checkTaskReminders(now) {
    let changed = false;
    for (const task of state.tasks) {
      if (task.isDone || task.reminded) continue;
      const due = parseDue(task.dueAt);
      if (!due) continue;
      const diff = (due.getTime() - now.getTime()) / 1000;
      if (diff >= 0 && diff <= 3600) {
        task.reminded = true;
        changed = true;
        showTaskReminder(task, due);
      }
    }
    if (changed) saveState();
  }

  function showTaskReminder(task, due) {
    const el = document.createElement('div');
    el.className = 'toast toast-reminder';
    el.dataset.taskId = String(task.id);
    el.innerHTML = `<button class="toast-close" type="button" data-dismiss aria-label="Закрыть">✕</button>
      <div class="toast-title">⏰ Напоминание (меньше часа до срока)</div>
      <div><strong>${esc(task.title)}</strong><br><span class="muted">Срок: ${esc(fmtDue(task.dueAt))}</span></div>
      <div class="toast-btn-row">
        <button class="primary small" type="button" data-rem-done>✅ Выполнено</button>
        <button class="btn-ghost small" type="button" data-rem-snooze>⏳ +1 час</button>
      </div>`;
    ui.toastHost.appendChild(el);
    systemNotify('⏰ Напоминание', `${task.title}\nСрок: ${fmtDue(task.dueAt)}`, 'task-' + task.id);
  }

  function runMorningRitual(today, now) {
    const tasks = todayTasks(today);
    const tasksBlock = tasks.length
      ? 'Задачи на сегодня:\n' + tasks.map((t) => `• ${t.title} (\`${String(t.dueAt).slice(11, 16)}\`)`).join('\n')
      : 'На сегодня задач в календаре пока нет.';
    const text = `☀️ **Доброе утро! Брифинг дня**\n\n${tasksBlock}\n\nКак твоя энергия с утра? Отметь, и подберём одно главное дело:`;
    state.messages.push({ id: newId(state.messages), role: 'notice', content: text, at: now.toISOString(), kind: 'morning' });
    trimMessages();
    markRitual('morning', today);
    renderChat();
    updateDataStats();
    systemNotify('☀️ Доброе утро! Брифинг дня', tasksBlock, 'morning-' + today);
    toast('☀️ Утренний брифинг готов — откройте вкладку «Помощник».', 'info', 5000);
  }

  function runEveningRitual(today, now) {
    const tasks = todayTasks(today);
    const done = tasks.filter((t) => t.isDone).length;
    const left = tasks.length - done;
    const text = `🌙 **Закрытие дня (Shutdown Ritual)**\n\nСегодня выполнено: **${done}**\nОсталось незавершённых: **${left}**\n\nВсе события и разделы идей сохранены в приложении **Журнал**.`;
    state.messages.push({ id: newId(state.messages), role: 'notice', content: text, at: now.toISOString(), kind: left ? 'evening' : 'evening_done' });
    trimMessages();
    markRitual('evening', today);
    renderChat();
    updateDataStats();
    systemNotify('🌙 Закрытие дня', `Сегодня выполнено: ${done}. Осталось незавершённых: ${left}.`, 'evening-' + today);
    toast('🌙 Вечерний ритуал готов — откройте вкладку «Помощник».', 'info', 5000);
  }

  function checkRituals(now) {
    const today = localDateStr(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const morningMin = toMinutes(state.settings.morningTime);
    const eveningMin = toMinutes(state.settings.eveningTime);

    // Утренний брифинг: в назначенное время и в течение 3 часов после (если вкладку открыли позже)
    if (nowMin >= morningMin && nowMin - morningMin <= 180 && !wasRitual('morning', today)) {
      runMorningRitual(today, now);
    }
    // Вечерний ритуал: начиная с назначенного времени (один раз в день)
    if (nowMin >= eveningMin && !wasRitual('evening', today)) {
      runEveningRitual(today, now);
    }
  }

  function tick() {
    if (syncEnabled()) return; // напоминания и ритуалы при синхронизации отправляет облачный Telegram-бот
    const now = new Date();
    try { checkTaskReminders(now); } catch (e) { console.warn('reminders:', e); }
    try { checkRituals(now); } catch (e) { console.warn('rituals:', e); }
  }

  /* ======================= ЭКСПОРТ / ИМПОРТ / СБРОС ======================= */

  function exportData() {
    const data = {
      app: 'neyromen',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        model: state.settings.model,
        morningTime: state.settings.morningTime,
        eveningTime: state.settings.eveningTime
      },
      user: state.user,
      messages: state.messages,
      journal: state.journal,
      tasks: state.tasks,
      folders: state.folders,
      energyLog: state.energyLog,
      ritualsLog: state.ritualsLog
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neyromen-backup-${localDateStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Копия данных выгружена (файл в загрузках браузера)', 'info', 3000);
  }

  function applyImport(raw) {
    const keepApiKey = state.settings.apiKey;
    const keepKeyState = normalizeState(raw);
    keepKeyState.settings.apiKey = keepApiKey;
    state = keepKeyState;
    const mergedImport = mergeDayMeta(state.journal);
    saveState();
    if (mergedImport.size) pushJournalMeta(mergedImport);
    loadSettingsUI();
    renderAll();
    buildEnergyGrid();
  }

  function resetData() {
    const keepSettings = { ...state.settings };
    state = defaultState();
    state.settings = keepSettings;
    saveState();
    pending = { userText: null, typing: false };
    renderAll();
    loadSettingsUI();
    buildEnergyGrid();
  }

  /* ======================= ДИАЛОГ ЭНЕРГИИ ======================= */

  function buildEnergyGrid() {
    ui.energyGrid.innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
      `<button class="energy-num ${state.user.energy === n ? 'current' : ''}" type="button" data-energy="${n}">${n}</button>`
    ).join('');
  }

  function openEnergyDialog() {
    buildEnergyGrid();
    if (typeof ui.energyDialog.showModal === 'function') ui.energyDialog.showModal();
    else ui.energyDialog.setAttribute('open', '');
  }

  function closeEnergyDialog() {
    if (typeof ui.energyDialog.close === 'function') ui.energyDialog.close();
    else ui.energyDialog.removeAttribute('open');
  }

  /* ======================= СОБЫТИЯ ======================= */

  function bindEvents() {
    // PIN-код
    if (ui.lockPad) {
      ui.lockPad.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-pin]') : null;
        if (!btn) return;
        pressPinKey(btn.dataset.pin);
      });
    }
    document.addEventListener('keydown', (e) => {
      if (!ui.lockScreen || ui.lockScreen.hidden) return;
      if (/^\d$/.test(e.key)) { e.preventDefault(); pressPinKey(e.key); }
      else if (e.key === 'Backspace') { e.preventDefault(); pressPinKey('del'); }
    });
    if (ui.lockBtn) {
      ui.lockBtn.addEventListener('click', () => {
        try { sessionStorage.removeItem(SESSION_UNLOCK_KEY); } catch (e) { /* ignore */ }
        showLock();
      });
    }
    if (ui.savePinBtn) {
      ui.savePinBtn.addEventListener('click', () => {
        const pin = ui.pinInput.value.replace(/\D/g, '').slice(0, 8);
        state.settings.pin = pin;
        saveState();
        ui.pinInput.value = pin;
        if (ui.pinStatus) ui.pinStatus.textContent = pin ? 'PIN-код сохранён — спросит его при следующем открытии страницы.' : 'PIN отключён — страница открывается без кода.';
        if (pin) { try { sessionStorage.setItem(SESSION_UNLOCK_KEY, pin); } catch (e) { /* ignore */ } }
        hideLock();
        renderLockDots();
        toast(pin ? 'PIN-код сохранён' : 'PIN-код отключён', 'info', 2500);
      });
      ui.pinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ui.savePinBtn.click(); } });
    }

    // Вкладки
    ui.tabs.forEach((t) => t.addEventListener('click', () => activateTab(t.dataset.tab)));
    window.addEventListener('hashchange', () => {
      const h = location.hash.slice(1);
      if (['chat', 'journal', 'tasks', 'settings'].includes(h)) activateTab(h, { updateHash: false });
    });

    // Чат: режимы
    ui.modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

    // Чат: ввод
    ui.sendBtn.addEventListener('click', () => sendMessage());
    ui.chatInput.addEventListener('input', autoGrow);
    ui.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        sendMessage();
      }
    });
    ui.micBtn.addEventListener('click', toggleVoice);

    // Чат: делегирование (энергия в утреннем брифинге, перенос задач)
    ui.chatLog.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const energyBtn = target.closest('[data-energy]');
      if (energyBtn) {
        const n = Number(energyBtn.dataset.energy);
        logEnergy(n);
        toast(`Зафиксировал энергию: ${n}/10 (записано в Журнал).`, 'info', 3000);
        return;
      }
      if (target.closest('[data-move-tomorrow]')) {
        const moved = moveTodayUnfinishedToTomorrow();
        for (let i = state.messages.length - 1; i >= 0; i--) {
          const m = state.messages[i];
          if (m.role === 'notice' && m.kind === 'evening') {
            m.kind = 'evening_done';
            m.content += `\n\n➡️ Перенёс **${moved}** незавершённых задач на завтра. Отдыхай!`;
            break;
          }
        }
        saveState();
        renderChat();
        renderTasks();
        renderJournal();
        updateDataStats();
        toast(`➡️ Перенёс ${moved} незавершённых задач на завтра. Отдыхай!`, 'info', 4000);
      }
    });

    // Энергия
    ui.energyPill.addEventListener('click', openEnergyDialog);
    if (ui.goalPill) ui.goalPill.addEventListener('click', openEnergyDialog);
    ui.energyGrid.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-energy]') : null;
      if (!btn) return;
      const n = Number(btn.dataset.energy);
      logEnergy(n);
      closeEnergyDialog();
      toast(`Зафиксировал энергию: ${n}/10 (записано в Журнал).`, 'info', 3000);
    });
    ui.energyCancelBtn.addEventListener('click', closeEnergyDialog);
    ui.energyDialog.addEventListener('click', (e) => {
      if (e.target === ui.energyDialog) closeEnergyDialog();
    });

    // Журнал
    ui.journalTabs.forEach((b) => b.addEventListener('click', () => {
      journalFilter.type = b.dataset.jtype;
      journalFilter.category = 'all';
      renderJournal();
    }));
    ui.catBar.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.closest('[data-cat-add]')) {
        const name = window.prompt('Название новой папки (ИИ будет раскладывать в неё идеи):', '');
        if (name !== null) folderAdd(name);
        return;
      }
      if (target.closest('[data-cat-rename]')) {
        const from = journalFilter.category;
        if (!from || from === 'all') return;
        const to = window.prompt('Новое название папки:', from);
        if (to !== null) folderRename(from, to);
        return;
      }
      if (target.closest('[data-cat-delete]')) {
        const name = journalFilter.category;
        if (!name || name === 'all') return;
        if (!confirm('Удалить папку «' + name + '»? Идеи из неё переедут в «Общее».')) return;
        folderDelete(name);
        return;
      }
      const pill = target.closest('[data-cat]');
      if (!pill) return;
      journalFilter.category = pill.dataset.cat;
      renderJournal();
    });
    ui.newEntryType.addEventListener('change', () => {
      const isInbox = ui.newEntryType.value === 'inbox';
      ui.newEntryCat.hidden = !isInbox;
      if (!isInbox) ui.newEntryCat.value = '';
    });
    ui.addEntryBtn.addEventListener('click', addManualEntry);
    [ui.newEntryText, ui.newEntryCat].forEach((inp) => inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addManualEntry(); }
    }));
    ui.journalSearch.addEventListener('input', () => {
      journalSearchQuery = ui.journalSearch.value;
      renderJournal();
    });
    ui.journalList.addEventListener('input', (e) => {
      const editTa = e.target instanceof Element ? e.target.closest('[data-nb-edit-input]') : null;
      if (editTa) { editGrowInput(editTa); return; }
      const ta = e.target instanceof Element ? e.target.closest('[data-nb-margin]') : null;
      if (!ta) return;
      const id = ta.dataset.nbMargin;
      const ent = state.journal.find((x) => String(x.id) === String(id));
      if (!ent) return;
      ent.margin = ta.value;
      nbQueueSave(id);
    });
    ui.journalList.addEventListener('keydown', (e) => {
      const ta = e.target instanceof Element ? e.target.closest('[data-nb-edit-input]') : null;
      if (!ta) return;
      const row = ta.closest('.nb-entry, .card');
      if (e.key === 'Escape') { e.preventDefault(); entryEditCancel(row); return; }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        entryEditSave(ta.dataset.nbEditInput, ta.value, row);
      }
    });
    ui.journalList.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const editBtn = target.closest('[data-nb-edit], [data-edit-journal]');
      if (editBtn) {
        const row = editBtn.closest('.nb-entry, .card');
        entryEditStart(row, editBtn.dataset.nbEdit || editBtn.dataset.editJournal);
        return;
      }
      const editSaveBtn = target.closest('[data-nb-edit-save]');
      if (editSaveBtn) {
        const row = editSaveBtn.closest('.nb-entry, .card');
        const ta = row ? row.querySelector('[data-nb-edit-input]') : null;
        entryEditSave(editSaveBtn.dataset.nbEditSave, ta ? ta.value : '', row);
        return;
      }
      const editCancelBtn = target.closest('[data-nb-edit-cancel]');
      if (editCancelBtn) {
        entryEditCancel(editCancelBtn.closest('.nb-entry, .card'));
        return;
      }
      const penBtn = target.closest('[data-nb-pen]');
      if (penBtn) {
        const id = penBtn.dataset.nbPen;
        nbPen.id = String(nbPen.id) === String(id) ? null : String(id);
        nbPen.eraser = false;
        applyPenUi();
        return;
      }
      const colorBtn = target.closest('[data-nb-color]');
      if (colorBtn) {
        nbPen.color = colorBtn.dataset.nbColor;
        nbPen.eraser = false;
        applyPenUi();
        return;
      }
      const eraserBtn = target.closest('[data-nb-eraser]');
      if (eraserBtn) {
        nbPen.eraser = !nbPen.eraser;
        applyPenUi();
        return;
      }
      const clearBtn = target.closest('[data-nb-clear]');
      if (clearBtn) {
        if (!confirm('Стереть весь рисунок на этом листе?')) return;
        const id = String(clearBtn.dataset.nbClear);
        const ent = state.journal.find((x) => String(x.id) === id);
        if (!ent) return;
        ent.drawing = null;
        const cv = $$('.nb-canvas', ui.journalList).find((c) => String(c.dataset.nbCanvas) === id);
        if (cv) nbRedraw(cv, null);
        nbQueueSave(id);
        return;
      }
      const stickerOpen = target.closest('[data-nb-sticker-open]');
      if (stickerOpen) {
        const sid = String(stickerOpen.dataset.nbStickerOpen);
        const pageEl = stickerOpen.closest('.nb-page');
        const panel = pageEl && pageEl.querySelector('.nb-sticker-picker');
        if (!panel) return;
        const willOpen = panel.hidden;
        panel.hidden = !willOpen;
        stickerOpen.classList.toggle('active', willOpen);
        nbPickerPageId = willOpen ? sid : null;
        if (willOpen && pageEl) fillStickerPicker(pageEl);
        return;
      }
      const stickerClose = target.closest('[data-nb-sticker-close]');
      if (stickerClose) {
        const pageEl = stickerClose.closest('.nb-page');
        const panel = pageEl && pageEl.querySelector('.nb-sticker-picker');
        if (panel) panel.hidden = true;
        const openBtn = pageEl && pageEl.querySelector('[data-nb-sticker-open]');
        if (openBtn) openBtn.classList.remove('active');
        nbPickerPageId = null;
        return;
      }
      const stickerPick = target.closest('[data-nb-sticker-pick]');
      if (stickerPick) {
        const pageEl = stickerPick.closest('.nb-page');
        if (pageEl) nbAddSticker(pageEl, Number(stickerPick.dataset.nbStickerPick));
        return;
      }
      const stickAct = target.closest('[data-nbstick-act]');
      if (stickAct) {
        nbStickerAct(stickAct.dataset.nbstickAct);
        return;
      }
      const btn = target.closest('[data-del-journal]');
      if (!btn) return;
      if (!confirm('Удалить запись?')) return;
      const id = btn.dataset.delJournal;
      if (syncEnabled()) {
        const succ = diaryMetaSuccessor(id);
        const delPromise = succ
          ? syncApi('POST', '/api/journal/' + encodeURIComponent(succ.target.id) + '/meta', { margin: succ.margin, drawing: succ.drawing, stickers: succ.stickers })
              .then(() => syncApi('DELETE', '/api/journal/' + encodeURIComponent(id)))
          : syncApi('DELETE', '/api/journal/' + encodeURIComponent(id));
        delPromise
          .then((d) => { applyCloudState(d.state); toast('Запись удалена', 'info', 2500); })
          .catch((err) => toast('Не удалось удалить запись: ' + ((err && err.message) || err), 'error', 5000));
        return;
      }
      const idx = state.journal.findIndex((x) => String(x.id) === String(id));
      if (idx !== -1) {
        const succ = diaryMetaSuccessor(id);
        if (succ) { succ.target.margin = succ.margin; succ.target.drawing = succ.drawing; succ.target.stickers = succ.stickers; }
        state.journal.splice(idx, 1);
        saveState();
        renderJournal();
        updateDataStats();
        toast('Запись удалена', 'info', 2500);
      }
    });

    // Задачи
    ui.taskAddForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = ui.taskTitle.value.trim();
      const dueRaw = ui.taskDue.value;
      if (!title) { ui.taskTitle.focus(); return; }
      if (!dueRaw) { toast('Укажите срок задачи', 'info', 3000); ui.taskDue.focus(); return; }
      const dueAt = dueRaw.replace('T', ' ').slice(0, 16);
      ui.taskTitle.value = '';
      ui.taskDue.value = '';
      if (syncEnabled()) {
        syncApi('POST', '/api/tasks', { title, dueAt })
          .then((d) => { applyCloudState(d.state); toast('Задача добавлена', 'info', 2500); })
          .catch((err) => toast('Не удалось добавить задачу: ' + ((err && err.message) || err), 'error', 5000));
        return;
      }
      addTask(title, dueAt, { journal: true });
      renderTasks();
      renderJournal();
      updateDataStats();
      toast('Задача добавлена', 'info', 2500);
    });
    ui.taskList.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const toggle = target.closest('[data-toggle-task]');
      if (toggle) {
        const id = toggle.dataset.toggleTask;
        if (syncEnabled()) {
          syncApi('POST', `/api/tasks/${encodeURIComponent(id)}/toggle`)
            .then((d) => applyCloudState(d.state))
            .catch((err) => toast('Не удалось обновить задачу: ' + ((err && err.message) || err), 'error', 5000));
          return;
        }
        toggleTaskDone(id);
        renderTasks();
        renderJournal();
        updateDataStats();
        return;
      }
      const del = target.closest('[data-del-task]');
      if (del) {
        if (!confirm('Удалить задачу?')) return;
        const id = del.dataset.delTask;
        if (syncEnabled()) {
          syncApi('DELETE', '/api/tasks/' + encodeURIComponent(id))
            .then((d) => { applyCloudState(d.state); toast('Задача удалена', 'info', 2500); })
            .catch((err) => toast('Не удалось удалить задачу: ' + ((err && err.message) || err), 'error', 5000));
          return;
        }
        const idx = state.tasks.findIndex((t) => String(t.id) === String(id));
        if (idx !== -1) {
          state.tasks.splice(idx, 1);
          saveState();
          renderTasks();
          updateDataStats();
          toast('Задача удалена', 'info', 2500);
        }
      }
    });

    // Тосты-напоминания
    ui.toastHost.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.closest('[data-dismiss]')) {
        const t = target.closest('.toast');
        if (t) t.remove();
        return;
      }
      const toastEl = target.closest('.toast');
      if (!toastEl || !toastEl.dataset.taskId) return;
      const taskId = toastEl.dataset.taskId;
      if (target.closest('[data-rem-done]')) {
        toastEl.remove();
        if (syncEnabled()) {
          syncApi('POST', `/api/tasks/${encodeURIComponent(taskId)}/done`)
            .then((d) => applyCloudState(d.state))
            .catch((err) => toast('Не удалось отметить задачу: ' + ((err && err.message) || err), 'error', 5000));
          toast('✅ Выполнено! Шкала и Журнал обновились.', 'info', 3500);
          return;
        }
        markTaskDone(taskId);
        toast('✅ Выполнено! Шкала и Журнал обновились.', 'info', 3500);
        renderTasks();
        renderJournal();
        updateDataStats();
      } else if (target.closest('[data-rem-snooze]')) {
        const newDue = plusMinutesDue(SNOOZE_MINUTES);
        toastEl.remove();
        toast('⏳ Перенёс задачу. Новый срок: ' + fmtDue(newDue), 'info', 4000);
        if (syncEnabled()) {
          syncApi('POST', `/api/tasks/${encodeURIComponent(taskId)}/snooze`)
            .then((d) => applyCloudState(d.state))
            .catch((err) => toast('Не удалось перенести задачу: ' + ((err && err.message) || err), 'error', 5000));
          return;
        }
        postponeTask(taskId, newDue);
        renderTasks();
        renderJournal();
        updateDataStats();
      }
    });

    // Настройки: ключ и модель
    ui.saveSettingsBtn.addEventListener('click', saveSettings);
    [ui.apiKeyInput, ui.modelInput].forEach((inp) => inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveSettings(); }
    }));

    // Настройки: синхронизация с Telegram-ботом
    if (ui.syncSaveBtn) {
      ui.syncSaveBtn.addEventListener('click', async () => {
        const url = ui.syncUrlInput.value.trim() || DEFAULT_SYNC_URL;
        const tok = ui.syncTokenInput.value.trim();
        state.settings.syncUrl = url;
        state.settings.syncToken = tok;
        ui.syncUrlInput.value = url;
        ui.syncTokenInput.value = tok;
        saveState();
        syncStatusOk = null;
        renderSyncStatus();
        if (!tok) {
          toast('Синхронизация отключена — данные снова хранятся только в браузере', 'info', 3000);
          return;
        }
        const ok = await refreshFromCloud({ silent: false });
        if (ok) toast('Синхронизация подключена: журнал, задачи и чат — как в Telegram-боте', 'info', 3500);
      });
      [ui.syncUrlInput, ui.syncTokenInput].forEach((inp) => inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); ui.syncSaveBtn.click(); }
      }));
    }

    // Настройки: ритуалы
    const onTimeChange = () => {
      state.settings.morningTime = ui.morningInput.value || '09:00';
      state.settings.eveningTime = ui.eveningInput.value || '21:00';
      saveState();
      toast('Время ритуалов сохранено', 'info', 2000);
    };
    ui.morningInput.addEventListener('change', onTimeChange);
    ui.eveningInput.addEventListener('change', onTimeChange);

    // Настройки: уведомления
    ui.notifyBtn.addEventListener('click', async () => {
      if (!('Notification' in window)) return;
      try {
        const res = await Notification.requestPermission();
        renderNotifyStatus();
        if (res === 'granted') toast('Уведомления включены', 'info', 2500);
      } catch (e) {
        toast('Не удалось запросить разрешение: ' + (e && e.message ? e.message : e), 'error');
      }
    });
    ui.testNotifyBtn.addEventListener('click', () => {
      if (!('Notification' in window) || Notification.permission !== 'granted') {
        toast('Сначала разрешите уведомления кнопкой «Разрешить уведомления».', 'info', 3500);
        return;
      }
      systemNotify('Проверка уведомлений', 'Если вы видите это сообщение — уведомления работают.', 'neyromen-test-' + Date.now());
      toast('Тестовое уведомление отправлено', 'info', 2500);
    });

    // Настройки: данные
    ui.exportBtn.addEventListener('click', exportData);
    ui.importBtn.addEventListener('click', () => ui.importFile.click());
    ui.importFile.addEventListener('change', async () => {
      const file = ui.importFile.files && ui.importFile.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        let raw;
        try { raw = JSON.parse(text); } catch (e) { throw new Error('файл не является корректным JSON'); }
        if (!raw || typeof raw !== 'object' || (!Array.isArray(raw.journal) && !Array.isArray(raw.tasks) && !Array.isArray(raw.messages) && !Array.isArray(raw.energyLog))) {
          throw new Error('в файле нет данных помощника (journal / tasks / messages)');
        }
        const jn = Array.isArray(raw.journal) ? raw.journal.length : 0;
        const tn = Array.isArray(raw.tasks) ? raw.tasks.length : 0;
        const mn = Array.isArray(raw.messages) ? raw.messages.length : 0;
        const ok = confirm(
          `Импортировать данные?\n\nЗаписей журнала: ${jn}\nЗадач: ${tn}\nСообщений: ${mn}\n\n` +
          'Текущие журнал, задачи, чат и замеры энергии будут заменены. Ключ API и настройки останутся.' +
          (syncEnabled() ? '\n\nВнимание: синхронизация включена — данные заменятся и в Telegram-боте.' : '')
        );
        if (!ok) return;
        if (syncEnabled()) {
          try {
            const d = await syncApi('POST', '/api/import', { state: raw });
            applyCloudState(d.state);
            toast('Данные импортированы (в облако Telegram-бота)', 'info', 3000);
          } catch (err) {
            toast('Не удалось импортировать: ' + ((err && err.message) ? err.message : String(err)), 'error', 7000);
          }
          return;
        }
        applyImport(raw);
        toast('Данные импортированы', 'info', 3000);
      } catch (err) {
        toast('Не удалось импортировать: ' + ((err && err.message) ? err.message : String(err)), 'error', 7000);
      } finally {
        ui.importFile.value = '';
      }
    });
    ui.clearChatBtn.addEventListener('click', () => {
      if (!confirm('Очистить историю чата? Журнал и задачи останутся.' + (syncEnabled() ? '\n\nИстория чата в Telegram-боте тоже очистится.' : ''))) return;
      if (syncEnabled()) {
        syncApi('POST', '/api/messages/clear')
          .then((d) => { applyCloudState(d.state); toast('История чата очищена', 'info', 2500); })
          .catch((err) => toast('Не удалось очистить чат: ' + ((err && err.message) || err), 'error', 5000));
        return;
      }
      state.messages = [];
      saveState();
      renderChat();
      updateDataStats();
      toast('История чата очищена', 'info', 2500);
    });
    ui.resetDataBtn.addEventListener('click', () => {
      if (!confirm('Сбросить все данные помощника?\n\nЖурнал, задачи, замеры энергии и история чата будут удалены без возможности восстановления.' + (syncEnabled() ? '\n\nДанные общие с Telegram-ботом — будут удалены и там.' : ''))) return;
      if (!confirm('Точно сбросить? Это действие нельзя отменить.')) return;
      if (syncEnabled()) {
        syncApi('POST', '/api/reset')
          .then((d) => { applyCloudState(d.state); toast('Данные сброшены (в том числе в Telegram-боте). Ключ и настройки сохранены.', 'info', 3500); })
          .catch((err) => toast('Не удалось сбросить данные: ' + ((err && err.message) || err), 'error', 5000));
        return;
      }
      resetData();
      toast('Данные сброшены. Ключ и настройки сохранены.', 'info', 3500);
    });

    // Синхронизация между вкладками браузера
    window.addEventListener('storage', (e) => {
      if (e.key !== LS_KEY) return;
      state = loadState();
      mergeDayMeta(state.journal);
      renderAll();
      loadSettingsUI();
      buildEnergyGrid();
    });
  }

  function addManualEntry() {
    const text = ui.newEntryText.value.trim();
    if (!text) { ui.newEntryText.focus(); return; }
    const type = ui.newEntryType.value === 'inbox' ? 'inbox' : 'diary';
    const cat = type === 'inbox' ? (ui.newEntryCat.value.trim() || 'Общее') : '';
    ui.newEntryText.value = '';
    ui.newEntryCat.value = '';
    if (syncEnabled()) {
      syncApi('POST', '/api/journal', { entryType: type, category: cat, summary: text })
        .then((d) => { applyCloudState(d.state); toast('Запись добавлена', 'info', 2500); })
        .catch((err) => toast('Не удалось добавить запись: ' + ((err && err.message) || err), 'error', 5000));
      return;
    }
    addJournalEntry(text, type, cat);
    renderJournal();
    updateDataStats();
    toast('Запись добавлена', 'info', 2500);
  }

  function saveSettings() {
    state.settings.apiKey = ui.apiKeyInput.value.trim();
    state.settings.model = ui.modelInput.value.trim() || DEFAULT_MODEL;
    ui.modelInput.value = state.settings.model;
    saveState();
    ui.saveStatus.textContent = 'Сохранено ✓';
    setTimeout(() => {
      if (ui.saveStatus.textContent === 'Сохранено ✓') ui.saveStatus.textContent = '';
    }, 2500);
    renderChat();
    toast('Настройки сохранены', 'info', 2500);
  }

  /* ======================= СТАРТ ======================= */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((e) => {
        console.warn('Service Worker не зарегистрирован:', e);
      });
    });
  }

  function init() {
    // Автоподключение синхронизации по ссылке: ?sync=<токен> или #sync=<токен>
    let autoSync = '';
    try {
      const sp = new URLSearchParams(location.search);
      if (sp.get('sync')) autoSync = sp.get('sync').trim();
      const hm = /^sync=(.+)$/.exec(location.hash.slice(1));
      if (!autoSync && hm) autoSync = decodeURIComponent(hm[1]).trim();
    } catch (e) { /* ignore */ }
    if (autoSync) {
      state.settings.syncToken = autoSync;
      if (!state.settings.syncUrl) state.settings.syncUrl = DEFAULT_SYNC_URL;
      saveState();
      try {
        const keepHash = location.hash && !/^#sync=/.test(location.hash) ? location.hash : '';
        history.replaceState(null, '', location.pathname + keepHash);
      } catch (e) { /* ignore */ }
    }

    const mergedLocal = mergeDayMeta(state.journal);
    if (mergedLocal.size) {
      saveState();
      pushJournalMeta(mergedLocal);
    }

    bindEvents();
    initLock();
    loadSettingsUI();
    renderAll();
    buildEnergyGrid();

    const h = location.hash.slice(1);
    activateTab(['chat', 'journal', 'tasks', 'settings'].includes(h) ? h : 'chat', { updateHash: false });

    registerServiceWorker();

    // Если включена синхронизация — подтягиваем данные из облака Telegram-бота
    if (syncEnabled()) refreshFromCloud({ silent: true });

    // Проверяем напоминания и ритуалы сразу после загрузки и далее каждые 30 секунд
    setTimeout(tick, 800);
    setInterval(tick, 30000);
    // Периодически обновляем данные из облака (пока вкладка открыта)
    setInterval(() => {
      if (syncEnabled() && !document.hidden && !isBusy) refreshFromCloud({ silent: true });
    }, 20000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        if (syncEnabled()) refreshFromCloud({ silent: true });
        tick();
      }
    });
  }

  init();
})();
