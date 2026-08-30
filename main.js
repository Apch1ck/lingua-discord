// Главный процесс мода.
//
// Discord — это Electron, и точка входа у него одна: index.js в модуле
// discord_desktop_core, где написано ровно `module.exports = require('./core.asar')`.
// Установщик дописывает туда подключение этого файла раньше самого Discord.
// Дальше остаётся встроиться в создание окон.
//
// Способ встраивания
// ------------------
// Прямо подменить preload нельзя: Discord задаёт свой, и без него клиент не
// запустится. Поэтому BrowserWindow оборачивается: наш preload ставится вместо
// оригинального, а путь к оригинальному уходит в аргументах, и наш preload
// подключает его первым делом. У Electron нет API «добавить ещё один preload»,
// так что этот путь единственный — им же пользуются Vencord и BetterDiscord.
//
// Почему всё в try/catch
// ----------------------
// Этот файл подключается ИЗ точки входа Discord. Если он бросит исключение,
// упадёт не мод, а весь клиент — Discord просто не запустится, и пользователь
// останется без мессенджера, не понимая почему. Поэтому любая наша ошибка
// заканчивается записью в консоль и работой Discord без мода.

"use strict";

try {
  const electron = require("electron");
  const path = require("path");
  const Module = require("module");

  const PRELOAD = path.join(__dirname, "preload.js");
  const ARG_PREFIX = "--lingua-original-preload=";

  class LinguaBrowserWindow extends electron.BrowserWindow {
    constructor(options) {
      try {
        const preferences = options && options.webPreferences;

        // Окон Discord создаёт несколько (сплэш, основное, оверлей). Трогаем
        // только те, у которых есть свой preload: остальным мод не нужен, а
        // лишнее вмешательство ломает сплэш.
        if (preferences && preferences.preload) {
          const original = preferences.preload;
          preferences.preload = PRELOAD;

          // Аргументы командной строки — надёжный канал до preload: он живёт в
          // другом процессе, и переменные окружения туда доходят не всегда.
          preferences.additionalArguments = (preferences.additionalArguments || []).concat(
            ARG_PREFIX + original
          );

          // Без этого наш preload не получит Node и не сможет ходить в сеть
          // мимо CSP страницы.
          preferences.sandbox = false;
        }
      } catch (error) {
        // Окно всё равно должно открыться — пусть и без перевода.
        console.error("[Lingua] не удалось встроиться в окно:", error);
      }

      super(options);
    }
  }

  // Подменяем экспорт electron для всего, что подключится ПОСЛЕ нас, то есть
  // для самого Discord. Proxy, а не копия: у electron есть геттеры с побочными
  // эффектами, и копирование их ломает.
  const patched = new Proxy(electron, {
    get(target, property) {
      if (property === "BrowserWindow") return LinguaBrowserWindow;
      return Reflect.get(target, property);
    },
  });

  let replaced = false;
  try {
    const electronPath = require.resolve("electron");
    if (require.cache[electronPath]) {
      require.cache[electronPath].exports = patched;
      replaced = true;
    }
  } catch (error) {
    // В Electron это встроенный модуль и resolve обычно работает; если нет —
    // ниже есть запасной путь через перехват загрузки.
  }

  if (!replaced) {
    const originalLoad = Module._load;
    Module._load = function (request) {
      if (request === "electron") return patched;
      return originalLoad.apply(this, arguments);
    };
  }

  console.log("[Lingua] главный процесс подключён");
} catch (error) {
  // Discord должен запуститься в любом случае.
  console.error("[Lingua] мод не загрузился, Discord работает без него:", error);
}
