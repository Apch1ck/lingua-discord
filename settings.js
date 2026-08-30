// Настройки мода. Отдельный файл рядом с ним, а не внутри данных Discord:
// обновление Discord их не тронет.

"use strict";

const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "settings.json");

const DEFAULTS = {
  enabled: true,           // переводить исходящие

  // Мой язык. На него переводится всё, что пишут МНЕ, — независимо от того, на
  // каком языке я отправляю. Это и есть случай «я немец, пишу по-английски, а
  // русскому собеседнику отвечает переводчик»: его слова придут по-немецки.
  myLanguage: "ru",

  // На каком языке Я ПЕЧАТАЮ.
  //
  // "auto" — пусть определяет движок. Но определение по коротким репликам
  // ненадёжно («danke» легко принять за нидерландское), а человек свой язык
  // знает точно. Раньше этой настройки не было вовсе, и подпись «я пишу»
  // означала совсем другое — язык, в который сообщение превращается.
  sourceLanguage: "auto",

  // На какой язык переводить мои сообщения.
  target: "en",

  showOriginal: true,      // показывать исходный текст под переводом
  autoIncoming: true,      // переводить входящие сразу, без двойного клика
  pillPosition: null,      // сохранённое положение панели
  interfaceLanguage: "ru", // язык подписей самого мода: ru или en
};

// Раньше язык входящих назывался readTarget, а режим «под собеседника» был
// отдельным выключателем autoRecipientLanguage. Переносим старые настройки,
// чтобы обновление мода не сбросило то, что человек уже выбрал.
function migrate(data) {
  const result = { ...data };
  if (result.readTarget && !result.myLanguage) {
    result.myLanguage = result.readTarget;
  }
  if (result.autoRecipientLanguage && result.target !== "auto") {
    result.fallbackTarget = result.target;
    result.target = "auto";
  }
  delete result.readTarget;
  delete result.autoRecipientLanguage;
  return result;
}

function read() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    if (data && typeof data === "object") return { ...DEFAULTS, ...migrate(data) };
  } catch (error) {
    // Файла нет или он испорчен — работаем на значениях по умолчанию, а не
    // падаем: мод не должен мешать запуску Discord из-за своих настроек.
  }
  return { ...DEFAULTS };
}

function write(patch) {
  const merged = { ...read(), ...(patch || {}) };
  try {
    fs.writeFileSync(FILE, JSON.stringify(merged, null, 2), "utf8");
  } catch (error) {
    console.error("[Lingua] не удалось сохранить настройки:", error);
  }
  return merged;
}

module.exports = { read, write, DEFAULTS, FILE };
