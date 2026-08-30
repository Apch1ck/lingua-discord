// Настройки мода. Отдельный файл рядом с ним, а не внутри данных Discord:
// обновление Discord их не тронет.

"use strict";

const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "settings.json");

const DEFAULTS = {
  enabled: true,          // переводить исходящие
  target: "en",           // на какой язык переводить то, что вы пишете
  readTarget: "ru",       // на какой язык переводить чужие сообщения
  showOriginal: true,     // показывать исходный текст под переводом
  autoIncoming: false,    // переводить входящие сразу, без двойного клика
  autoRecipientLanguage: false, // определять язык собеседника по его сообщениям
  pillPosition: null,     // сохранённое положение кнопки Lingua
  interfaceLanguage: "ru", // язык интерфейса Lingua: ru или en
};

function read() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    if (data && typeof data === "object") return { ...DEFAULTS, ...data };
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
