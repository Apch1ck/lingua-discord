// Интерфейс мода: выполняется внутри страницы Discord.
//
// Как перехватывается отправка
// ----------------------------
// Не через внутренние модули Discord. Их можно достать через webpack, и так
// делает Vencord, но эти модули переименовываются при каждом обновлении клиента,
// и такой мод ломается регулярно.
//
// Здесь перехват на уровне ввода: нажатие Enter в поле сообщения. Поле — это
// contenteditable, оно есть в любой версии клиента и меняется куда реже.
// Порядок такой: перехватили Enter, забрали текст, перевели, подменили
// содержимое поля, отправили заново.
//
// Текст подменяется через execCommand('insertText'). Прямая запись в textContent
// не годится: полем управляет редактор Slate, у него своё состояние, и такая
// правка до него не доходит — Discord отправит то, что было до подмены.

(function () {
  "use strict";

  if (window.__linguaLoaded) return;
  window.__linguaLoaded = true;

  const bridge = window.LinguaBridge;
  if (!bridge) {
    console.error("[Lingua] мост недоступен, перевод работать не будет");
    return;
  }

  let settings = bridge.getSettings();
  const languages = bridge.languages ? bridge.languages() : [];
  let busy = false;
  const recentOutgoing = new Map();
  const outgoingTranslations = new Map();
  const languageByChannel = new Map();

  const EDITOR = 'div[role="textbox"][data-slate-editor="true"], div[role="textbox"]';

  // --- оформление ----------------------------------------------------------

  const style = document.createElement("style");
  style.textContent = `
    .lingua-pill {
      position: fixed; right: 18px; bottom: 92px; z-index: 4000;
      display: flex; align-items: center; gap: 8px;
      padding: 7px 13px; border-radius: 999px; cursor: pointer;
      font: 600 12px/1 "gg sans", "Segoe UI", sans-serif; letter-spacing: .3px;
      color: #fff; background: rgba(30,33,42,.92);
      border: 1px solid rgba(255,255,255,.10);
      box-shadow: 0 6px 20px rgba(0,0,0,.35);
      transition: background .15s ease, opacity .15s ease;
      user-select: none;
      touch-action: none;
    }
    .lingua-pill:hover { background: rgba(42,46,58,.96); }
    .lingua-dot { width: 8px; height: 8px; border-radius: 50%; background: #4e5058; }
    .lingua-pill.on .lingua-dot { background: #23a55a; box-shadow: 0 0 8px #23a55a; }
    .lingua-pill.busy .lingua-dot { background: #f0b132; box-shadow: 0 0 8px #f0b132; }
    .lingua-pill.error .lingua-dot { background: #f23f43; }
    .lingua-gear {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; margin: -7px -9px -7px -2px;
      border-radius: 50%; opacity: .65; font-size: 16px; line-height: 1;
    }
    .lingua-gear:hover { background: rgba(255,255,255,.12); opacity: 1; }

    .lingua-panel, .lingua-menu {
      position: fixed; right: 18px; z-index: 4001;
      border-radius: 12px; background: rgba(24,26,34,.97); color: #f2f3f5;
      border: 1px solid rgba(255,255,255,.10);
      box-shadow: 0 10px 30px rgba(0,0,0,.45);
      font: 14px/1.45 "gg sans", "Segoe UI", sans-serif;
    }
    .lingua-panel {
      bottom: 136px; max-width: 460px; padding: 14px 16px;
      opacity: 0; transform: translateY(6px); pointer-events: none;
      transition: opacity .18s ease, transform .18s ease;
    }
    .lingua-panel.show { opacity: 1; transform: none; }
    .lingua-cap {
      font-size: 11px; letter-spacing: .6px; text-transform: uppercase;
      color: rgba(242,243,245,.45); margin-bottom: 6px;
    }
    .lingua-src {
      margin-top: 8px; padding-top: 8px; font-size: 12px;
      color: rgba(242,243,245,.45);
      border-top: 1px solid rgba(255,255,255,.08);
    }

    .lingua-menu {
      bottom: 136px; width: 280px; max-height: 420px; overflow: auto;
      padding: 10px; display: none;
    }
    .lingua-menu.show { display: block; }
    .lingua-menu h4 {
      margin: 8px 6px 6px; font-size: 11px; font-weight: 600;
      letter-spacing: .6px; text-transform: uppercase;
      color: rgba(242,243,245,.4);
    }
    .lingua-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 7px 10px; border-radius: 7px; cursor: pointer; font-size: 13px;
    }
    button.lingua-row {
      width: 100%; border: 0; color: inherit; background: transparent;
      font: inherit; text-align: left;
    }
    .lingua-row:hover { background: rgba(255,255,255,.07); }
    .lingua-row.active { background: rgba(88,101,242,.22); color: #fff; }
    .lingua-row .code { font-size: 11px; opacity: .4; }
    .lingua-menu::-webkit-scrollbar { width: 8px; }
    .lingua-menu::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,.14); border-radius: 4px;
    }
    .lingua-toggle {
      display: flex; align-items: center; justify-content: space-between;
      padding: 8px 10px; margin-top: 4px; border-radius: 7px;
      font-size: 12px; cursor: pointer;
    }
    .lingua-toggle:hover { background: rgba(255,255,255,.07); }
    .lingua-toggle .state { font-size: 11px; opacity: .55; }

    .lingua-slot {
      display: flex; flex-direction: column; gap: 2px; align-items: flex-start;
      padding: 3px 9px; border: 0; border-radius: 8px; cursor: pointer;
      background: transparent; color: inherit; font: inherit; text-align: left;
    }
    .lingua-slot:hover { background: rgba(255,255,255,.10); }
    .lingua-slot-cap {
      font-size: 9px; font-weight: 500; letter-spacing: .7px;
      text-transform: uppercase; opacity: .45; line-height: 1;
    }
    .lingua-slot-val { font-size: 13px; font-weight: 600; line-height: 1.15; }
    .lingua-slot-val .auto { opacity: .55; font-weight: 500; font-size: 11px; }
    .lingua-sep { width: 1px; align-self: stretch; background: rgba(255,255,255,.12); }
    .lingua-arrow { opacity: .35; font-size: 12px; margin: 0 -3px; }

    .lingua-search {
      width: 100%; box-sizing: border-box; margin: 2px 0 8px;
      padding: 8px 10px; border-radius: 8px;
      border: 1px solid rgba(255,255,255,.12);
      background: rgba(255,255,255,.06); color: #f2f3f5;
      font: 13px "gg sans", "Segoe UI", sans-serif; outline: none;
    }
    .lingua-search:focus { border-color: #5865f2; }
    .lingua-empty { padding: 10px; font-size: 12px; opacity: .5; }
  `;
  document.head.appendChild(style);

  const pill = document.createElement("div");
  pill.className = "lingua-pill";
  // Оба языка видны сразу и нажимаются напрямую.
  //
  // Раньше здесь была одна подпись «→ English», а выбор прятался за стрелкой:
  // чтобы понять, куда переводится входящее, приходилось открывать меню. Теперь
  // видно и то и другое, и каждое — кнопка.
  // Три слота, потому что участвуют три разных языка, и путать их нельзя.
  //
  // Раньше их было два, причём первый назывался «я пишу» и показывал язык, в
  // который сообщение ПРЕВРАЩАЕТСЯ. Читается это ровно наоборот, и языка, на
  // котором человек печатает, в настройках не было вовсе — мод его угадывал.
  pill.innerHTML =
    '<span class="lingua-dot"></span>' +
    '<button class="lingua-slot" data-slot="src">' +
      '<span class="lingua-slot-cap"></span><span class="lingua-slot-val"></span>' +
    '</button>' +
    '<span class="lingua-arrow">→</span>' +
    '<button class="lingua-slot" data-slot="out">' +
      '<span class="lingua-slot-cap"></span><span class="lingua-slot-val"></span>' +
    '</button>' +
    '<span class="lingua-sep"></span>' +
    '<button class="lingua-slot" data-slot="in">' +
      '<span class="lingua-slot-cap"></span><span class="lingua-slot-val"></span>' +
    '</button>' +
    '<span class="lingua-gear">⋯</span>';
  document.body.appendChild(pill);

  const panel = document.createElement("div");
  panel.className = "lingua-panel";
  document.body.appendChild(panel);

  const menu = document.createElement("div");
  menu.className = "lingua-menu";
  document.body.appendChild(menu);

  const label = pill.querySelector(".lingua-label");
  // Подписи мода на 22 языках лежат в ui-strings.js: русский и английский
  // написаны руками, остальные переведены тем же движком. Без этого немец или
  // китаец видел бы настройки на чужом языке и не смог бы их поменять.
  const UI = (bridge.uiStrings ? bridge.uiStrings() : null) || {};
  const UI_FALLBACK = UI.en || UI.ru || {};

  function ui(key) {
    const table = UI[settings.interfaceLanguage] || UI_FALLBACK;
    return table[key] || UI_FALLBACK[key] || key;
  }

  /** Языки, для которых есть подписи мода. */
  function interfaceLanguages() {
    return Object.keys(UI).map((code) => {
      const known = languages.find((item) => item.code === code);
      return { code, native: known ? known.native : code };
    });
  }

  function applyPillPosition() {
    const position = settings.pillPosition;
    if (!position || !Number.isFinite(position.left) || !Number.isFinite(position.top)) {
      pill.style.left = pill.style.top = pill.style.right = pill.style.bottom = "";
      return;
    }
    pill.style.left = position.left + "px";
    pill.style.top = position.top + "px";
    pill.style.right = "auto";
    pill.style.bottom = "auto";
  }

  function nameOf(code) {
    const found = languages.find((item) => item.code === code);
    return found ? found.native : (code || "").toUpperCase();
  }

  function channelKey() {
    const pathname = window.location.pathname;
    const match = pathname.match(/\/channels\/[^/]+\/([^/?]+)/);
    return match ? match[1] : pathname;
  }

  function isSupportedLanguage(code) {
    return languages.some((item) => item.code === code);
  }

  // Язык берётся прямо из настройки. Раньше здесь было три слоя — выбор для
  // чата, определение собеседника, общая настройка, — и понять, почему в этом
  // окне язык один, а в соседнем другой, было нельзя.
  function outgoingTarget() {
    return settings.target;
  }

  function rememberConversationLanguage(code) {
    if (!isSupportedLanguage(code)) return;
    languageByChannel.set(channelKey(), code);
  }

  function refreshPill(state) {
    pill.classList.toggle("on", settings.enabled && !state);
    pill.classList.toggle("busy", state === "busy");
    pill.classList.toggle("error", state === "error");

    const source = pill.querySelector('[data-slot="src"]');
    const out = pill.querySelector('[data-slot="out"]');
    const inbound = pill.querySelector('[data-slot="in"]');

    source.querySelector(".lingua-slot-cap").textContent = ui("iType");
    out.querySelector(".lingua-slot-cap").textContent =
      state === "busy" ? ui("translating") : ui("sendAs");
    inbound.querySelector(".lingua-slot-cap").textContent = ui("toMe");

    source.querySelector(".lingua-slot-val").innerHTML =
      settings.sourceLanguage === "auto"
        ? '<span class="auto">' + ui("autoMark") + "</span>"
        : nameOf(settings.sourceLanguage);

    out.querySelector(".lingua-slot-val").textContent =
      settings.enabled ? nameOf(settings.target) : ui("off");

    inbound.querySelector(".lingua-slot-val").textContent = nameOf(settings.myLanguage);
  }

  let panelTimer = null;
  function showPanel(caption, text, original) {
    panel.innerHTML = "";
    const cap = document.createElement("div");
    cap.className = "lingua-cap";
    cap.textContent = caption;
    const body = document.createElement("div");
    body.textContent = text;
    panel.append(cap, body);
    if (original && settings.showOriginal) {
      const src = document.createElement("div");
      src.className = "lingua-src";
      src.textContent = original;
      panel.appendChild(src);
    }
    panel.classList.add("show");
    clearTimeout(panelTimer);
    panelTimer = setTimeout(() => panel.classList.remove("show"), 9000);
  }

  // --- меню настроек -------------------------------------------------------

  // Меню открывается в трёх видах: список языков для исходящих, список для
  // входящих и общие настройки. Раньше всё это лежало в одном длинном свитке —
  // шестьдесят строк подряд, в которых нужный язык приходилось выискивать.
  let menuMode = null;

  function openMenu(mode) {
    menuMode = mode;
    if (mode === "settings") buildSettings();
    else buildPicker(mode);
    menu.classList.add("show");
  }

  function closeMenu() {
    menu.classList.remove("show");
    menuMode = null;
  }

  function languageRow(item, active, onPick) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "lingua-row" + (active ? " active" : "");
    row.innerHTML =
      "<span>" + item.native + "</span><span class='code'>" + item.code + "</span>";
    row.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onPick();
    });
    return row;
  }

  const SLOTS = {
    src: { key: "sourceLanguage", title: "pickSource", auto: "autoSource" },
    out: { key: "target", title: "pickTarget", auto: null },
    in: { key: "myLanguage", title: "pickMine", auto: null },
  };

  function buildPicker(slot) {
    const spec = SLOTS[slot];
    const outgoing = slot === "out";
    const key = spec.key;
    menu.innerHTML = "";

    const heading = document.createElement("h4");
    heading.textContent = ui(spec.title);
    menu.appendChild(heading);


    // Поиск: тридцать языков листать заметно дольше, чем набрать две буквы.
    const search = document.createElement("input");
    search.className = "lingua-search";
    search.type = "text";
    search.placeholder = ui("search");
    menu.appendChild(search);

    const list = document.createElement("div");
    menu.appendChild(list);

    const render = () => {
      const query = search.value.trim().toLowerCase();
      list.innerHTML = "";

      // «Авто» есть у двух слотов из трёх: у исходящих — подстроиться под
      // собеседника, у моего набора — доверить определение движку. У языка,
      // на который переводят МНЕ, автоматики быть не может: это мой язык, он
      // один и известен только мне.
      // «Авто» осталось только у языка, на котором я печатаю: это значение по
      // умолчанию, и без него пришлось бы выбирать свой язык руками при первом
      // запуске. У остальных слотов особых строк нет — только языки.
      if (spec.auto && !query) {
        list.appendChild(
          languageRow(
            { native: ui(spec.auto), code: "auto" },
            settings[key] === "auto",
            () => {
              settings = bridge.setSettings({ [key]: "auto" });
              buildPicker(slot);
              refreshPill();
            }
          )
        );
      }

      const matches = languages.filter(
        (item) =>
          !query ||
          item.native.toLowerCase().includes(query) ||
          item.name.toLowerCase().includes(query) ||
          item.code.toLowerCase().includes(query)
      );
      if (!matches.length) {
        const empty = document.createElement("div");
        empty.className = "lingua-empty";
        empty.textContent = ui("nothing");
        list.appendChild(empty);
        return;
      }
      for (const item of matches) {
        list.appendChild(
          languageRow(item, settings[key] === item.code, () => {
            settings = bridge.setSettings({ [key]: item.code });
            buildPicker(slot);
            refreshPill();
          })
        );
      }
    };

    search.addEventListener("input", render);
    // Клавиши в поле поиска не должны улетать в Discord как ввод сообщения.
    search.addEventListener("keydown", (event) => event.stopPropagation());
    render();
    setTimeout(() => search.focus(), 0);
  }

  function buildSettings() {
    menu.innerHTML = "";

    const heading = document.createElement("h4");
    heading.textContent = ui("settings");
    menu.appendChild(heading);

    const addToggle = (title, state, onClick) => {
      const row = document.createElement("div");
      row.className = "lingua-toggle";
      row.innerHTML = "<span>" + title + "</span><span class='state'>" + state + "</span>";
      row.addEventListener("click", onClick);
      menu.appendChild(row);
    };

    addToggle(ui("incoming"), settings.autoIncoming ? ui("enabled") : ui("disabledState"), () => {
      settings = bridge.setSettings({ autoIncoming: !settings.autoIncoming });
      buildSettings();
      if (settings.autoIncoming) scanExistingMessages();
    });

    addToggle(ui("showSource"), settings.showOriginal ? ui("enabled") : ui("disabledState"), () => {
      settings = bridge.setSettings({ showOriginal: !settings.showOriginal });
      buildSettings();
    });

    addToggle(ui("reset"), ui("default"), () => {
      settings = bridge.setSettings({ pillPosition: null });
      applyPillPosition();
      buildSettings();
    });

    const interfaceHeading = document.createElement("h4");
    interfaceHeading.textContent = ui("interface");
    menu.appendChild(interfaceHeading);
    for (const item of interfaceLanguages()) {
      menu.appendChild(
        languageRow(item, settings.interfaceLanguage === item.code, () => {
          settings = bridge.setSettings({ interfaceLanguage: item.code });
          buildSettings();
          refreshPill();
        })
      );
    }
  }

  pill.addEventListener("click", (event) => {
    if (ignoreNextClick) return;
    const closest = event.target.closest ? event.target.closest.bind(event.target) : () => null;

    // Каждый язык на панели — своя кнопка со своим списком. Раньше всё
    // открывалось одним меню, и до нужного языка приходилось долистывать.
    const slot = closest(".lingua-slot");
    if (slot) {
      const mode = slot.dataset.slot;
      if (menuMode === mode) closeMenu();
      else openMenu(mode);
      return;
    }
    if (closest(".lingua-gear")) {
      if (menuMode === "settings") closeMenu();
      else openMenu("settings");
      return;
    }
    settings = bridge.setSettings({ enabled: !settings.enabled });
    refreshPill();
  });

  document.addEventListener("click", (event) => {
    if (!menu.contains(event.target) && !pill.contains(event.target)) {
      menu.classList.remove("show");
    }
  });

  refreshPill();
  applyPillPosition();

  // Кнопку можно перетаскивать. Если мышь не сдвигалась, обычный клик и меню
  // работают как раньше.
  let drag = null;
  let ignoreNextClick = false;
  pill.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    // Кнопки не начинают перетаскивание. Панель тянут за фон и точку, а слоты
    // и «⋯» остаются обычными кнопками.
    if (event.target.closest && event.target.closest(".lingua-slot, .lingua-gear")) return;
    const rect = pill.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      left: rect.left, top: rect.top, moved: false, captured: false,
    };
  });

  pill.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (Math.abs(event.clientX - drag.x) <= 4 && Math.abs(event.clientY - drag.y) <= 4) return;

    // Указатель захватываем ТОЛЬКО когда началось настоящее движение.
    //
    // Раньше захват стоял прямо в pointerdown, и это ломало всю панель: после
    // setPointerCapture событие click приходит на захватившую панель, а не на
    // кнопку под пальцем. Нажатие на «отправлять как» не открывало список, а
    // проваливалось в переключатель и выключало перевод.
    if (!drag.captured) {
      pill.setPointerCapture(event.pointerId);
      drag.captured = true;
      drag.moved = true;
    }

    const left = Math.max(8, Math.min(window.innerWidth - pill.offsetWidth - 8, drag.left + event.clientX - drag.x));
    const top = Math.max(8, Math.min(window.innerHeight - pill.offsetHeight - 8, drag.top + event.clientY - drag.y));
    pill.style.left = left + "px";
    pill.style.top = top + "px";
    pill.style.right = "auto";
    pill.style.bottom = "auto";
  });

  pill.addEventListener("pointerup", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const moved = drag.moved;
    if (drag.captured) pill.releasePointerCapture(event.pointerId);
    drag = null;
    if (!moved) return;
    ignoreNextClick = true;
    settings = bridge.setSettings({ pillPosition: { left: Math.round(pill.offsetLeft), top: Math.round(pill.offsetTop) } });
    setTimeout(() => { ignoreNextClick = false; }, 0);
  });

  // --- работа с полем ввода ------------------------------------------------

  function editorText(editor) {
    return (editor.textContent || "").trim();
  }

  /** Заменить содержимое поля через собственное событие Slate. */
  function replaceText(editor, text) {
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);

    // Slate хранит выделение отдельно от DOM. Синхронизируем его и ждём кадр:
    // иначе перевод вставится справа от исходной фразы, а не заменит её.
    document.dispatchEvent(new window.Event("selectionchange"));
    return new Promise((resolve) => window.requestAnimationFrame(() => {
      // Slate сам применяет изменение при beforeinput. execCommand здесь нельзя
      // вызывать: он меняет DOM второй раз и создаёт рассинхронизацию.
      const Input = window.InputEvent || window.Event;
      editor.dispatchEvent(new Input("beforeinput", {
        bubbles: true,
        cancelable: true,
        inputType: "insertText",
        data: text,
      }));
      window.requestAnimationFrame(resolve);
    }));
  }

  function pressEnter(editor) {
    // window.KeyboardEvent, а не голый глобальный: соседняя функция уже берёт
    // конструкторы событий через window, и разнобой тут ничем не оправдан.
    const Keyboard = window.KeyboardEvent;
    const event = new Keyboard("keydown", {
      key: "Enter", code: "Enter", keyCode: 13, which: 13,
      bubbles: true, cancelable: true,
    });
    // Пометка, чтобы собственный перехватчик не поймал это нажатие снова и не
    // ушёл в петлю перевода уже переведённого.
    event.__lingua = true;
    editor.dispatchEvent(event);
  }

  function waitForEditorText(editor, expected) {
    return new Promise((resolve) => {
      let checks = 0;
      const check = () => {
        if (editorText(editor) === expected || checks >= 8) return resolve();
        checks += 1;
        requestAnimationFrame(check);
      };
      check();
    });
  }

  async function translateAndSend(editor, text) {
    busy = true;
    refreshPill("busy");
    const target = outgoingTarget();
    const result = await bridge.translate(text, target, settings.sourceLanguage);
    busy = false;

    if (!result.ok) {
      refreshPill("error");
      showPanel("не удалось перевести", result.error, text);
      // Текст остаётся в поле: потерять написанное из-за сбоя сети — худшее,
      // что мод может сделать. Отправляйте как есть или попробуйте снова.
      setTimeout(() => refreshPill(), 2500);
      return;
    }

    refreshPill();

    // Движок опознал язык и он уже нужный — отправляем как написано. Перевод
    // здесь был бы пересказом: движок переформулирует фразу, и уйдёт не то,
    // что человек написал.
    if (result.skipped) {
      rememberOutgoing(text);
      markProduced(text);
      pressEnter(editor);
      return;
    }

    rememberOutgoing(text);
    rememberOutgoing(result.text);
    markProduced(result.text);
    outgoingTranslations.set(text, { text: result.text, until: Date.now() + 30000 });
    await replaceText(editor, result.text);
    // Slate обрабатывает вставку асинхронно. Ждём, пока в DOM останется именно
    // перевод, и только затем отправляем — иначе Discord иногда берёт старое
    // состояние редактора и отправляет исходный русский текст.
    await waitForEditorText(editor, result.text);
    setTimeout(() => pressEnter(editor), 100);
    showPanel(nameOf(result.detected) + " → " + nameOf(target), result.text, text);
  }

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.__lingua) return;
      if (!settings.enabled || busy) return;

      const editor = event.target.closest && event.target.closest(EDITOR);
      if (!editor) return;

      const text = editorText(editor);
      if (!text) return;

      // Команды Discord не трогаем. Проверки «есть ли кириллица» здесь больше
      // нет: языков теперь тридцать, и решать, нужен ли перевод, должен движок
      // по опознанному языку, а не алфавит.
      if (text.startsWith("/")) return;

      event.preventDefault();
      event.stopPropagation();
      translateAndSend(editor, text);
    },
    true // capture: раньше обработчиков Discord
  );

  function rememberOutgoing(text) {
    recentOutgoing.set(text, Date.now() + 30000);
  }

  function isRecentOutgoing(text) {
    const now = Date.now();
    for (const [value, until] of recentOutgoing) {
      if (until < now) recentOutgoing.delete(value);
    }
    return recentOutgoing.has(text);
  }

  // Готовые переводы, которые мы сами и сделали.
  //
  // Перехват запроса переводит содержимое безусловно, и без этой пометки он
  // переделывал бы наш же результат: отправили разово по-немецки, а постоянный
  // язык английский — и немецкий тут же стал бы английским.
  const producedTexts = new Map();

  function markProduced(text) {
    producedTexts.set(text, Date.now() + 60000);
    for (const [value, until] of producedTexts) {
      if (until < Date.now()) producedTexts.delete(value);
    }
  }

  function isProduced(text) {
    const until = producedTexts.get(text);
    if (!until) return false;
    if (until < Date.now()) {
      producedTexts.delete(text);
      return false;
    }
    return true;
  }

  function knownTranslation(text) {
    const found = outgoingTranslations.get(text);
    if (!found) return null;
    if (found.until < Date.now()) {
      outgoingTranslations.delete(text);
      return null;
    }
    return found.text;
  }

  // Последняя страховка для отправки. Slate иногда держит старое значение
  // редактора, даже если поле уже визуально заменено. Поэтому меняем JSON
  // прямо перед запросом Discord: сервер в любом случае получит перевод.
  const originalFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
  const MESSAGE_ENDPOINT = /\/api\/v\d+\/channels\/\d+\/messages(?:\?|$)/;

  function requestUrl(input) {
    return typeof input === "string" ? input : input && input.url;
  }

  function requestMethod(input, init) {
    return String((init && init.method) || (input && input.method) || "GET").toUpperCase();
  }

  async function translatedRequestBody(body) {
    if (typeof body !== "string") return body;
    let payload;
    try {
      payload = JSON.parse(body);
    } catch (_) {
      return body;
    }
    if (!payload || typeof payload.content !== "string" || !payload.content.trim()) return body;

    // Уже переведено нами — второй раз не надо. Иначе разовый язык из префикса
    // тут же переписывался бы под постоянную настройку.
    if (isProduced(payload.content)) return body;

    const result = await bridge.translate(
      payload.content, outgoingTarget(), settings.sourceLanguage);
    if (!result.ok || result.skipped || !result.changed) return body;
    payload.content = result.text;
    return JSON.stringify(payload);
  }

  if (originalFetch) {
    window.fetch = async function linguaFetch(input, init) {
      const url = requestUrl(input);
      if (!settings.enabled || requestMethod(input, init) !== "POST" || !MESSAGE_ENDPOINT.test(url || "")) {
        return originalFetch(input, init);
      }

      const body = init && init.body;
      if (typeof body !== "string") return originalFetch(input, init);

      try {
        const translated = await translatedRequestBody(body);
        if (translated === body) return originalFetch(input, init);
        return originalFetch(input, { ...init, body: translated });
      } catch (error) {
        // Сбой перевода не должен ломать отправку сообщения.
        console.error("[Lingua] не удалось перехватить отправку:", error);
        return originalFetch(input, init);
      }
    };
    console.log("[Lingua] сетевой перехват отправки включён");
  }

  // Некоторые сборки Discord используют XMLHttpRequest, а не window.fetch.
  // Перевод уже получен при Enter и лежит в коротком кэше, поэтому тело можно
  // заменить синхронно непосредственно в момент отправки XHR.
  const Xhr = window.XMLHttpRequest;
  if (Xhr && Xhr.prototype) {
    const originalOpen = Xhr.prototype.open;
    const originalSend = Xhr.prototype.send;
    Xhr.prototype.open = function linguaOpen(method, url, ...rest) {
      this.__linguaRequest = { method: String(method || "GET").toUpperCase(), url: String(url || "") };
      return originalOpen.call(this, method, url, ...rest);
    };
    Xhr.prototype.send = function linguaSend(body) {
      const request = this.__linguaRequest;
      if (settings.enabled && request && request.method === "POST" && MESSAGE_ENDPOINT.test(request.url) && typeof body === "string") {
        try {
          const payload = JSON.parse(body);
          if (payload && typeof payload.content === "string" && isProduced(payload.content)) {
            return originalSend.call(this, body);
          }
          const translated = payload && typeof payload.content === "string" && knownTranslation(payload.content);
          if (translated) {
            payload.content = translated;
            body = JSON.stringify(payload);
          }
        } catch (_) {
          // Если это не JSON сообщения, отправляем без изменений.
        }
      }
      return originalSend.call(this, body);
    };
    console.log("[Lingua] XHR-перехват отправки включён");
  }

  // --- чужие сообщения -----------------------------------------------------

  const MESSAGE = '[id^="message-content-"], [class*="messageContent"]';

  function messageText(node) {
    // Убираем собственную подпись из текста. Иначе двойной клик по уже
    // переведённому сообщению отправит в переводчик оригинал вместе с нашим
    // предыдущим переводом.
    const copy = node.cloneNode(true);
    for (const note of copy.querySelectorAll(".lingua-translation")) note.remove();
    return (copy.textContent || "").trim();
  }

  async function showTranslation(node) {
    const text = messageText(node);
    if (!text) return;
    showPanel("перевожу…", text.slice(0, 200), null);
    const result = await bridge.translate(text, settings.myLanguage);
    if (result.ok) rememberConversationLanguage(result.detected);
    if (result.ok) {
      showPanel(
        result.skipped ? "уже на нужном языке" : "перевод · " + nameOf(result.detected),
        result.skipped ? text : result.text,
        result.skipped ? null : text
      );
    } else {
      showPanel("не удалось перевести", result.error, text);
    }
  }

  // Двойной клик по сообщению. Кнопки в разметку сообщений не вставляем: она у
  // Discord меняется чаще всего, и такие кнопки отваливаются после обновлений.
  document.addEventListener("dblclick", (event) => {
    if (!event.target.closest) return;
    const node = event.target.closest(MESSAGE);
    if (node) showTranslation(node);
  });

  // Перевод входящих на лету. По умолчанию выключен: это заметный поток
  // запросов, и нужен он не всем.
  const seen = new WeakSet();
  function scanMessages(root) {
    const nodes = root.matches && root.matches(MESSAGE)
      ? [root]
      : Array.from(root.querySelectorAll ? root.querySelectorAll(MESSAGE) : []);
    for (const node of nodes) {
      if (seen.has(node)) continue;
      seen.add(node);
      if (settings.autoIncoming) annotate(node);
    }
  }

  function scanExistingMessages() {
    if (settings.autoIncoming) scanMessages(document.body);
  }

  const observer = new MutationObserver((records) => {
    if (!settings.autoIncoming) return;
    for (const record of records) {
      for (const added of record.addedNodes) {
        if (added.nodeType !== 1) continue;
        scanMessages(added);
      }
    }
  });

  async function annotate(node) {
    const text = messageText(node);
    if (!text || text.length < 2 || isRecentOutgoing(text)) return;
    const result = await bridge.translate(text, settings.myLanguage);
    if (result.ok) rememberConversationLanguage(result.detected);
    if (!result.ok || result.skipped || !result.changed) return;
    // Подпись под сообщением, а не подмена: подменять чужие слова нельзя,
    // человек должен видеть и оригинал.
    const note = document.createElement("div");
    note.className = "lingua-translation";
    note.textContent = result.text;
    note.style.cssText =
      "margin-top:4px;padding-left:8px;border-left:2px solid #5865f2;" +
      "color:#b9bbbe;font-size:0.92em;";
    node.appendChild(note);
  }


  observer.observe(document.body, { childList: true, subtree: true });
  // MutationObserver видит только будущие изменения. Без этого первого
  // прохода включение пункта в уже открытом канале не переводит ни одного
  // видимого сообщения.
  setTimeout(scanExistingMessages, 0);

  // Диагностика для консоли клиента: Lingua.debug()
  //
  // Разметку Discord переименовывает при обновлениях, и если перевод входящих
  // вдруг перестанет появляться, причина почти всегда в селекторе. Гадать об
  // этом по описанию долго — пусть клиент сам скажет, что он видит.
  window.Lingua = {
    settings: () => ({ ...settings }),
    debug() {
      const report = {
        мост: Boolean(window.LinguaBridge),
        языков: languages.length,
        настройки: { ...settings },
        языкСобеседника: languageByChannel.get(channelKey()) || "не определён",
        каналВНастоящий: channelKey(),
        полеВвода: document.querySelectorAll(EDITOR).length,
        сообщенийПоСелектору: document.querySelectorAll(MESSAGE).length,
        подписейПереводаВDOM: document.querySelectorAll(".lingua-translation").length,
        перехватFetch: window.fetch && window.fetch.name === "linguaFetch",
        перехватXHR: window.XMLHttpRequest &&
          window.XMLHttpRequest.prototype.send.name === "linguaSend",
      };
      console.log("[Lingua] диагностика:", report);
      return report;
    },
  };

  console.log("[Lingua] интерфейс загружен, языков: " + languages.length +
              " · для диагностики наберите Lingua.debug()");
})();
