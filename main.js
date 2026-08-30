// Главный процесс мода.
//
// Discord — это Electron, и точка входа у него одна: index.js в модуле
// discord_desktop_core, где написано ровно `module.exports = require('./core.asar')`.
// Установщик дописывает туда подключение этого файла раньше самого Discord.
// Дальше нужно добиться, чтобы в каждом окне выполнялся наш preload.
//
// Почему не подмена BrowserWindow
// -------------------------------
// Раньше здесь был подкласс BrowserWindow и Proxy на require("electron"):
// наш preload вставал на место оригинального, а путь к оригинальному уезжал в
// additionalArguments. Так делают Vencord и BetterDiscord, и это работает —
// пока не приглядишься к тому, что мод при этом ломает.
//
// Из-за этого не сворачивалось окно. Кнопки заголовка у Discord нарисованные,
// и команда идёт через IPC в главный процесс:
//
//     WINDOW_MINIMIZE, (_, key) => { let win = injectedGetWindow(key); win.minimize() }
//     injectGetWindow(key => key == null
//       ? electron_1.BrowserWindow.fromId(mainScreen.getMainWindowId())
//       : getPopoutWindowByKey(key))
//
// То есть Discord каждый раз ищет окно заново через BrowserWindow.fromId — а
// BrowserWindow там уже наш подкласс, и main-окно создано им же. Вся эта
// цепочка держалась на том, что подмена класса нигде себя не проявит.
//
// Сейчас окно не трогается вообще. У Electron есть штатный способ добавить
// preload, не отбирая чужой: session.registerPreloadScript. Discord продолжает
// создавать окна своим настоящим BrowserWindow со своим настоящим preload и
// своими настоящими additionalArguments, а наш код просто выполняется рядом.
//
// Побочно это чинит ещё две вещи, которые прежний способ ломал молча:
// оригинальный preload Discord больше не подключается через require (он
// запускается сам, как задумано), и в additionalArguments не дописывается
// лишний аргумент.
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

  const PRELOAD = path.join(__dirname, "preload.js");
  const ID = "lingua";

  // Регистрируем в конкретной сессии. Вызывается для каждой, какая появится:
  // у основного окна, поп-аутов и оверлея сессии могут различаться.
  function register(session) {
    if (!session) return;

    // registerPreloadScript — с Electron 35. setPreloads — старый способ,
    // оставлен на случай, если Discord откатится на прошлый Electron.
    if (typeof session.registerPreloadScript === "function") {
      // Повторная регистрация с тем же id бросает исключение, а сюда легко
      // прийти дважды: defaultSession может приехать и из session-created.
      const already = (session.getPreloadScripts ? session.getPreloadScripts() : [])
        .some((script) => script.id === ID);
      if (already) return;

      session.registerPreloadScript({ type: "frame", id: ID, filePath: PRELOAD });
      return;
    }

    if (typeof session.setPreloads === "function") {
      const current = session.getPreloads ? session.getPreloads() : [];
      if (!current.includes(PRELOAD)) session.setPreloads(current.concat(PRELOAD));
    }
  }

  function safeRegister(session) {
    try {
      register(session);
    } catch (error) {
      // Окно должно открыться в любом случае — пусть и без перевода.
      console.error("[Lingua] не удалось добавить preload в сессию:", error);
    }
  }

  // Сессии, созданные позже: поп-ауты и всё, что Discord заводит на отдельном
  // разделе. Подписываемся до whenReady, иначе часть событий уже пройдёт мимо.
  electron.app.on("session-created", safeRegister);

  // defaultSession трогаем только после готовности приложения: до неё
  // обращение к ней бросает исключение.
  electron.app.whenReady().then(() => {
    safeRegister(electron.session.defaultSession);
    console.log("[Lingua] preload зарегистрирован");
  }).catch((error) => {
    console.error("[Lingua] не дождались готовности Electron:", error);
  });

  console.log("[Lingua] главный процесс подключён");
} catch (error) {
  // Discord должен запуститься в любом случае.
  console.error("[Lingua] мод не загрузился, Discord работает без него:", error);
}
