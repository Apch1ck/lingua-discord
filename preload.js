// Мост между Discord и переводчиком.
//
// Выполняется в процессе окна, но с доступом к Node. Задача одна: дать
// странице возможность переводить. Сама она этого не может — у Discord строгий
// CSP, и запрос к стороннему переводчику из неё блокируется. Здесь ограничений
// нет, поэтому запрос уходит отсюда, а страница только просит и получает
// результат.
//
// Раньше этот файл первым делом подключал настоящий preload Discord: мод
// занимал его место, и без ручного подключения клиент остался бы без половины
// функций. Сейчас preload регистрируется через сессию (см. main.js), Discord
// свой preload не теряет и запускает его сам, как задумано.
//
// Обратная сторона такой регистрации: preload выполняется в КАЖДОМ фрейме
// каждого окна — включая сплэш и встроенные ролики YouTube. Поэтому здесь
// стоит проверка, что это именно окно с чатом, иначе панель переводчика
// всплывала бы поверх видео.

"use strict";

const { contextBridge, webFrame } = require("electron");

// Окно с чатом — это верхний фрейм, загруженный с домена Discord по https.
// Сплэш живёт на локальном файле, встроенные ролики — во вложенных фреймах,
// и ни там, ни там переводчику делать нечего.
function isChatWindow() {
  try {
    if (window.top !== window) return false;
    if (location.protocol !== "https:") return false;
    return /(^|\.)discord(app)?\.com$/.test(location.hostname);
  } catch (error) {
    return false;
  }
}

if (isChatWindow()) {
  setUpBridge();
}

function setUpBridge() {
  // Всё, что ниже, — уже наше, и Discord от наших ошибок не зависит: любая
  // означает «клиент без перевода», но не «клиент сломан».
  let path;
  let fs;
  let translator;
  let settings;
  try {
    path = require("path");
    fs = require("fs");
    translator = require(path.join(__dirname, "translate.js"));
    settings = require(path.join(__dirname, "settings.js"));
  } catch (error) {
    // Сюда попадём, если окно окажется в песочнице: там Node недоступен.
    console.error("[Lingua] не загрузились модули перевода:", error);
    return;
  }

  const api = {
    async translate(text, target) {
      if (!translator) return { ok: false, error: "модуль перевода не загрузился" };
      try {
        const result = await translator.translate(text, target || "en");
        return { ok: true, ...result };
      } catch (error) {
        return { ok: false, error: String(error && error.message ? error.message : error) };
      }
    },
    languages() {
      return translator ? translator.languages() : [];
    },
    uiStrings() {
      // Подписи мода отдаёт Node: renderer не может ничего прочитать с диска.
      try {
        return require(path.join(__dirname, "ui-strings.js"));
      } catch (error) {
        return {};
      }
    },
    getSettings() {
      return settings ? settings.read() : { enabled: false, target: "en", readTarget: "ru" };
    },
    setSettings(patch) {
      return settings ? settings.write(patch) : {};
    },
  };

  // contextBridge, если контексты разделены; иначе кладём напрямую. Discord
  // меняет contextIsolation от версии к версии, и полагаться на одно поведение
  // нельзя.
  try {
    contextBridge.exposeInMainWorld("LinguaBridge", api);
  } catch (error) {
    try {
      window.LinguaBridge = api;
    } catch (inner) {
      console.error("[Lingua] не удалось отдать мост странице:", inner);
      return;
    }
  }

  // Код интерфейса выполняем в главном мире страницы.
  //
  // Через <script> его не вставить: CSP Discord запрещает и внешние, и
  // встроенные скрипты. webFrame.executeJavaScript выполняет код так, будто он
  // часть самой страницы, и под CSP не попадает.
  function injectRenderer() {
    let source;
    try {
      source = fs.readFileSync(path.join(__dirname, "renderer.js"), "utf8");
    } catch (error) {
      console.error("[Lingua] не найден renderer.js:", error);
      return;
    }
    webFrame.executeJavaScript(source).catch((error) => {
      console.error("[Lingua] ошибка в renderer.js:", error);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectRenderer, { once: true });
  } else {
    injectRenderer();
  }
}
