// Проверка того, на что жаловались: выбор СВОЕГО языка и подписи не только
// на русском с английским.

"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const dom = new JSDOM(
  `<!doctype html><html><body>
     <div id="box" role="textbox" data-slate-editor="true"></div>
   </body></html>`,
  { pretendToBeVisual: true, url: "https://discord.com/channels/1/999" }
);

const { window } = dom;
global.window = window;
global.document = window.document;
global.MutationObserver = window.MutationObserver;
global.requestAnimationFrame = window.requestAnimationFrame;
global.KeyboardEvent = window.KeyboardEvent;

const LANGS = require("../translate.js").languages();
let stored = {
  enabled: true, myLanguage: "ru", target: "en", fallbackTarget: "en",
  sourceLanguage: "auto", showOriginal: true, autoIncoming: false,
  pillPosition: null, interfaceLanguage: "ru",
};

const calls = [];
window.LinguaBridge = {
  languages: () => LANGS,
  uiStrings: () => require("../ui-strings.js"),
  getSettings: () => ({ ...stored }),
  setSettings: (patch) => (stored = { ...stored, ...patch }),
  translate: async (text, target, source) => {
    calls.push({ text, target, source });
    return { ok: true, text: "[" + target + "] " + text, detected: source || "de",
             skipped: false, changed: true };
  },
};

window.eval(fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8"));

const pill = window.document.querySelector(".lingua-pill");
const menu = window.document.querySelector(".lingua-menu");
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const slot = (name) => pill.querySelector('[data-slot="' + name + '"]');
const val = (name) => slot(name).querySelector(".lingua-slot-val").textContent.trim();
const cap = (name) => slot(name).querySelector(".lingua-slot-cap").textContent.trim();

(async () => {
  console.log("=== в панели три языка, а не два ===");
  console.log("  " + cap("src") + ": " + val("src"));
  console.log("  " + cap("out") + ": " + val("out"));
  console.log("  " + cap("in") + ": " + val("in"));
  assert.ok(slot("src") && slot("out") && slot("in"), "должно быть три слота");
  assert.strictEqual(cap("src"), "я пишу на");
  assert.strictEqual(val("src"), "авто");

  console.log();
  console.log("=== могу выбрать язык, на котором ПЕЧАТАЮ ===");
  click(slot("src"));
  console.log("  заголовок списка:", menu.querySelector("h4").textContent);
  assert.strictEqual(menu.querySelector("h4").textContent, "Я печатаю на языке");

  const search = menu.querySelector(".lingua-search");
  search.value = "deutsch";
  search.dispatchEvent(new window.Event("input"));
  const german = menu.querySelector(".lingua-row");
  console.log("  нашёл по «deutsch»:", german.textContent.replace(/\s+/g, " "));
  click(german);
  await wait(50);
  console.log("  sourceLanguage стал:", stored.sourceLanguage);
  console.log("  панель показывает  :", val("src"));
  assert.strictEqual(stored.sourceLanguage, "de");
  assert.strictEqual(val("src"), "Deutsch");

  console.log();
  console.log("=== выбранный язык доходит до переводчика ===");
  calls.length = 0;
  const box = window.document.getElementById("box");
  box.textContent = "guten morgen";
  const enter = new window.KeyboardEvent("keydown", {
    key: "Enter", bubbles: true, cancelable: true,
  });
  box.dispatchEvent(enter);
  await wait(250);
  console.log("  запрос:", JSON.stringify(calls[0]));
  assert.strictEqual(calls[0].source, "de", "исходный язык должен уйти в движок");
  assert.strictEqual(calls[0].target, "en");

  console.log();
  console.log("=== подписи есть не только на русском и английском ===");
  click(pill.querySelector(".lingua-gear"));
  const rows = Array.from(menu.querySelectorAll(".lingua-row"));
  console.log("  языков подписей:", rows.length);
  assert.ok(rows.length >= 20, "нужно заметно больше двух");

  const chinese = rows.find((r) => r.textContent.includes("中文"));
  const germanUi = rows.find((r) => r.textContent.includes("Deutsch"));
  assert.ok(chinese && germanUi, "китайский и немецкий должны быть в списке");

  console.log();
  console.log("=== переключаю подписи на немецкий ===");
  click(germanUi);
  await wait(50);
  console.log("  " + cap("src") + " / " + cap("out") + " / " + cap("in"));
  assert.strictEqual(stored.interfaceLanguage, "de");
  assert.notStrictEqual(cap("src"), "я пишу на", "подписи должны смениться");

  console.log();
  console.log("=== и на китайский ===");
  click(pill.querySelector(".lingua-gear"));
  const zh = Array.from(menu.querySelectorAll(".lingua-row"))
    .find((r) => r.textContent.includes("中文"));
  click(zh);
  await wait(50);
  console.log("  " + cap("src") + " / " + cap("out") + " / " + cap("in"));
  assert.strictEqual(stored.interfaceLanguage, "zh-CN");

  console.log();
  console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
  // Мод следит за сменой чата таймером — без явного выхода процесс не
  // завершится.
  process.exit(0);
})().catch((error) => {
  console.error("ПРОВАЛ:", error.message);
  process.exit(1);
});
