// Мост между Discord и переводчиком.
//
// Выполняется в процессе окна, но с доступом к Node. Отсюда две задачи:
//
//  1. Подключить настоящий preload Discord. Мы заняли его место, и без этого
//     клиент не запустится вовсе — это первое, что здесь делается.
//
//  2. Дать странице возможность переводить. Сама страница этого не может: у
//     Discord строгий CSP, и запрос к стороннему переводчику из неё блокируется.
//     Здесь ограничений нет, поэтому запрос уходит отсюда, а страница только
//     просит и получает результат.

"use strict";

const path = require("path");
const fs = require("fs");
const { contextBridge, ipcRenderer, webFrame } = require("electron");

const ARG_PREFIX = "--lingua-original-preload=";

function originalPreloadPath() {
  const argument = process.argv.find((item) => item.startsWith(ARG_PREFIX));
  return argument ? argument.slice(ARG_PREFIX.length) : null;
}

// Сначала Discord, потом мы. Если его preload упадёт — клиент останется без
// половины функций, поэтому ошибку показываем, но дальше не идём молча.
const original = originalPreloadPath();
if (original) {
  try {
    require(original);
  } catch (error) {
    console.error("[Lingua] не удалось подключить preload Discord:", error);
  }
} else {
  console.warn("[Lingua] путь к preload Discord не передан — Discord может недосчитаться функций");
}

// Всё, что ниже, — уже наше. Discord свой preload получил, поэтому любая наша
// ошибка отсюда и до конца файла означает «клиент без перевода», но не «клиент
// сломан». Оборачиваем, чтобы так и было.
let translator;
let settings;
try {
  translator = require(path.join(__dirname, "translate.js"));
  settings = require(path.join(__dirname, "settings.js"));
} catch (error) {
  console.error("[Lingua] не загрузились модули перевода:", error);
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
  getSettings() {
    return settings ? settings.read() : { enabled: false, target: "en", readTarget: "ru" };
  },
  setSettings(patch) {
    return settings ? settings.write(patch) : {};
  },
};

// contextBridge, если контексты разделены; иначе кладём напрямую. Discord меняет
// contextIsolation от версии к версии, и полагаться на одно поведение нельзя.
try {
  contextBridge.exposeInMainWorld("LinguaBridge", api);
} catch (error) {
  try {
    window.LinguaBridge = api;
  } catch (inner) {
    console.error("[Lingua] не удалось отдать мост странице:", inner);
  }
}

// Код интерфейса выполняем в главном мире страницы.
//
// Через <script> его не вставить: CSP Discord запрещает и внешние, и встроенные
// скрипты. webFrame.executeJavaScript выполняет код так, будто он часть самой
// страницы, и под CSP не попадает.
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
