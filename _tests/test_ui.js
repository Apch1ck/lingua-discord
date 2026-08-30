// Проверка нового интерфейса и языковой логики без запуска Discord.

"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");

const dom = new JSDOM(
  `<!doctype html><html><body>
     <div id="box" role="textbox" data-slate-editor="true"></div>
     <div id="msg" class="messageContent">wie geht es dir</div>
   </body></html>`,
  { pretendToBeVisual: true, url: "https://discord.com/channels/1/999" }
);

const { window } = dom;
global.window = window;
global.document = window.document;
global.MutationObserver = window.MutationObserver;
global.requestAnimationFrame = window.requestAnimationFrame;

const LANGS = [
  { code: "en", name: "English", native: "English" },
  { code: "ru", name: "Russian", native: "Русский" },
  { code: "de", name: "German", native: "Deutsch" },
  { code: "es", name: "Spanish", native: "Español" },
];

let stored = {
  enabled: true, myLanguage: "de", target: "en", fallbackTarget: "en",
  sourceLanguage: "auto", chatTargets: {}, showOriginal: true,
  autoIncoming: true, pillPosition: null, interfaceLanguage: "ru",
};

const calls = [];
window.LinguaBridge = {
  languages: () => LANGS,
  uiStrings: () => require("../ui-strings.js"),
  getSettings: () => ({ ...stored }),
  setSettings: (patch) => {
    stored = { ...stored, ...patch };
    return { ...stored };
  },
  translate: async (text, target, source) => {
    calls.push({ text, target, source });
    const detected = /[А-Яа-я]/.test(text) ? "ru" : text.includes("geht") ? "de" : "en";
    if (detected === target) {
      return { ok: true, text, detected, skipped: true, changed: false };
    }
    return { ok: true, text: "[" + target + "] " + text, detected, skipped: false, changed: true };
  },
};

window.eval(fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8"));

const pill = window.document.querySelector(".lingua-pill");
const menu = window.document.querySelector(".lingua-menu");
const out = pill.querySelector('[data-slot="out"]');
const inbound = pill.querySelector('[data-slot="in"]');

const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log("=== оба языка видны сразу ===");
  console.log("  я пишу   :", out.querySelector(".lingua-slot-cap").textContent,
              "→", out.querySelector(".lingua-slot-val").textContent);
  console.log("  мне пишут:", inbound.querySelector(".lingua-slot-cap").textContent,
              "→", inbound.querySelector(".lingua-slot-val").textContent);
  assert.strictEqual(out.querySelector(".lingua-slot-val").textContent, "English");
  assert.strictEqual(inbound.querySelector(".lingua-slot-val").textContent, "Deutsch");

  console.log();
  console.log("=== клик по слоту открывает свой список ===");
  click(out);
  console.log("  меню открыто     :", menu.classList.contains("show"));
  console.log("  заголовок        :", menu.querySelector("h4").textContent);
  const rowsOut = menu.querySelectorAll(".lingua-row");
  console.log("  строк в списке   :", rowsOut.length);
  assert.ok(menu.classList.contains("show"));
  assert.strictEqual(rowsOut.length, LANGS.length, "в списке только языки");

  console.log();
  console.log("=== поиск по языкам ===");
  const search = menu.querySelector(".lingua-search");
  search.value = "рус";
  search.dispatchEvent(new window.Event("input"));
  const filtered = menu.querySelectorAll(".lingua-row");
  console.log("  по запросу «рус»:", filtered.length, "→",
              filtered[0].textContent.replace(/\s+/g, " "));
  assert.strictEqual(filtered.length, 1);

  search.value = "de";
  search.dispatchEvent(new window.Event("input"));
  console.log("  по запросу «de» :", menu.querySelectorAll(".lingua-row").length);

  console.log();
  console.log("=== у входящих тоже только языки ===");
  click(inbound);
  const rowsIn = menu.querySelectorAll(".lingua-row");
  console.log("  строк:", rowsIn.length);
  assert.strictEqual(rowsIn.length, LANGS.length);

  console.log();
  console.log("=== пункт 5: чужое переводится на МОЙ язык, а не на язык отправки ===");
  console.log("  настройки: я пишу на", stored.target, "| мой язык", stored.myLanguage);
  calls.length = 0;
  const message = window.document.getElementById("msg");
  message.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  await wait(200);
  console.log("  запрошен перевод на:", calls[0].target, "(ожидали de)");
  assert.strictEqual(calls[0].target, "de");

  console.log();
  console.log("=== выбор языка применяется сразу и везде ===");
  click(out);
  const spanish = Array.from(menu.querySelectorAll(".lingua-row"))
    .find((r) => r.textContent.includes("Español"));
  click(spanish);
  await wait(50);
  console.log("  target:", stored.target, "| панель:",
              out.querySelector(".lingua-slot-val").textContent.trim());
  assert.strictEqual(stored.target, "es");
  assert.strictEqual(out.querySelector(".lingua-slot-val").textContent.trim(), "Español");

  console.log();
  console.log("=== настройки открываются отдельно ===");
  click(pill.querySelector(".lingua-gear"));
  console.log("  заголовок:", menu.querySelector("h4").textContent);
  console.log("  переключателей:", menu.querySelectorAll(".lingua-toggle").length);
  assert.ok(menu.querySelectorAll(".lingua-toggle").length >= 3);

  console.log();
  console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
  // Мод следит за сменой чата таймером — без явного выхода процесс не
  // завершится.
  process.exit(0);
})().catch((error) => {
  console.error("ПРОВАЛ:", error.message);
  process.exit(1);
});
