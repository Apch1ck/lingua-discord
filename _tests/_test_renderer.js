// Проверка renderer.js в поддельном DOM: настоящий Discord для этого не нужен.
//
// Смотрим главное — что перехват Enter действительно работает, текст
// подменяется, отправка уходит уже переведённой, и что мод не зацикливается на
// собственном нажатии.

"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { JSDOM } = require("jsdom");

const dom = new JSDOM(
  `<!doctype html><html><body>
     <div id="box" role="textbox" data-slate-editor="true">крч го катку</div>
     <div id="msg" class="messageContent">wdym bro</div>
   </body></html>`,
  { pretendToBeVisual: true }
);

const { window } = dom;
global.window = window;
global.document = window.document;
global.MutationObserver = window.MutationObserver;
global.KeyboardEvent = window.KeyboardEvent;

const fetchCalls = [];
window.fetch = async (input, init) => {
  fetchCalls.push({ input, init });
  return { ok: true };
};

class TestXHR {
  open() {}
  send(body) { this.sent = body; }
}
window.XMLHttpRequest = TestXHR;

const inserted = [];
const inputEvents = [];
window.document.getElementById("box").addEventListener("beforeinput", (event) => {
  inputEvents.push(event.type);
  inserted.push(event.data);
  window.document.getElementById("box").textContent = event.data;
});

const calls = [];
window.LinguaBridge = {
  languages: () => [
    { code: "en", native: "English" },
    { code: "ru", native: "Русский" },
    { code: "ja", native: "日本語" },
  ],
  getSettings: () => ({
    enabled: true, target: "en", readTarget: "ru",
    showOriginal: true, autoIncoming: true,
  }),
  setSettings: (patch) => ({
    enabled: true, target: "en", readTarget: "ru",
    showOriginal: true, autoIncoming: true, ...patch,
  }),
  translate: async (text, target) => {
    calls.push({ text, target });
    if (text === "hello there") {
      return { ok: true, text, detected: "en", skipped: true, changed: false };
    }
    return {
      ok: true, text: "in short, let's play", detected: "ru",
      skipped: false, changed: true,
    };
  },
};

// Запускаем ровно тот же файл, что уйдёт в Discord.
const source = fs.readFileSync(path.join(__dirname, "..", "renderer.js"), "utf8");
window.eval(source);

const box = window.document.getElementById("box");
const sent = [];
box.addEventListener("keydown", (event) => {
  if (event.__lingua) sent.push(box.textContent);
});

function enter(target) {
  const event = new window.KeyboardEvent("keydown", {
    key: "Enter", bubbles: true, cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

(async () => {
  console.log("пилюля создана:      ", Boolean(window.document.querySelector(".lingua-pill")));
  console.log("подпись на пилюле:   ", window.document.querySelector(".lingua-label").textContent);

  console.log();
  console.log("--- нажатие Enter в поле ---");
  const event = enter(box);
  console.log("отправка перехвачена:", event.defaultPrevented);
  assert.ok(event.defaultPrevented, "Enter должен быть перехвачен");

  await new Promise((r) => setTimeout(r, 250));
  console.log("переводчик вызван:   ", JSON.stringify(calls[0]));
  console.log("текст подменён на:   ", JSON.stringify(inserted[0]));
  console.log("отправлено уже это:  ", JSON.stringify(sent[0]));
  assert.strictEqual(calls[0].text, "крч го катку");
  assert.strictEqual(calls[0].target, "en");
  assert.strictEqual(inserted[0], "in short, let's play");
  assert.deepStrictEqual(inputEvents, ["beforeinput"]);
  assert.strictEqual(sent[0], "in short, let's play");

  console.log();
  console.log("--- сетевой перехват отправки ---");
  await window.fetch("https://discord.com/api/v9/channels/42/messages", {
    method: "POST", body: JSON.stringify({ content: "крч го катку" }),
  });
  const sentPayload = JSON.parse(fetchCalls[0].init.body);
  console.log("в запросе:            ", JSON.stringify(sentPayload.content));
  assert.strictEqual(sentPayload.content, "in short, let's play");

  const xhr = new window.XMLHttpRequest();
  xhr.open("POST", "/api/v9/channels/42/messages");
  xhr.send(JSON.stringify({ content: "крч го катку" }));
  assert.strictEqual(JSON.parse(xhr.sent).content, "in short, let's play");

  console.log();
  console.log("--- перевод уже открытого сообщения ---");
  console.log("подпись добавлена:   ", messageHasTranslation());
  assert.ok(messageHasTranslation(), "сообщение, открытое до запуска, должно переводиться");

  console.log();
  console.log("--- текст уже на нужном языке ---");
  box.textContent = "hello there";
  inserted.length = 0;
  enter(box);
  await new Promise((r) => setTimeout(r, 250));
  console.log("подмены не было:     ", inserted.length === 0);
  console.log("но отправка ушла:    ", sent.length === 2);
  assert.strictEqual(inserted.length, 0, "текст на нужном языке трогать нельзя");
  assert.strictEqual(sent.length, 2);

  console.log();
  console.log("--- команды Discord не переводятся ---");
  box.textContent = "/giphy cat";
  const before = calls.length;
  const slash = enter(box);
  await new Promise((r) => setTimeout(r, 120));
  console.log("не перехвачено:      ", !slash.defaultPrevented);
  console.log("переводчик не вызван:", calls.length === before);
  assert.ok(!slash.defaultPrevented);

  console.log();
  console.log("--- Shift+Enter (перенос строки) не трогаем ---");
  box.textContent = "крч";
  const shift = new window.KeyboardEvent("keydown", {
    key: "Enter", shiftKey: true, bubbles: true, cancelable: true,
  });
  box.dispatchEvent(shift);
  console.log("не перехвачено:      ", !shift.defaultPrevented);
  assert.ok(!shift.defaultPrevented);

  console.log();
  console.log("--- двойной клик по чужому сообщению ---");
  const before2 = calls.length;
  const message = window.document.getElementById("msg");
  message.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 250));
  console.log("перевод запрошен:    ", calls.length > before2, JSON.stringify(calls[calls.length - 1]));
  assert.ok(calls.length > before2);
  assert.strictEqual(calls[calls.length - 1].target, "ru");
  assert.strictEqual(calls[calls.length - 1].text, "wdym bro");

  console.log();
  console.log("--- меню языков ---");
  window.document.querySelector(".lingua-gear").dispatchEvent(
    new window.MouseEvent("click", { bubbles: true })
  );
  const rows = window.document.querySelectorAll(".lingua-row");
  console.log("строк в меню:        ", rows.length, "(2 языка интерфейса + 3 языка × 2 списка)");
  assert.strictEqual(rows.length, 8);
  rows[3].dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  assert.strictEqual(window.document.querySelector(".lingua-label").textContent, "→ Русский");

  console.log();
  console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
})().catch((error) => {
  console.error("ПРОВАЛ:", error.message);
  process.exit(1);
});

function messageHasTranslation() {
  const message = window.document.getElementById("msg");
  return Boolean(message.querySelector(".lingua-translation"));
}
