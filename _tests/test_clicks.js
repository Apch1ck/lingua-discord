// Нажатия по панели как в жизни: pointerdown → pointerup → click.
//
// Прежние тесты слали только click, поэтому и пропустили главное: панель
// захватывала указатель в pointerdown, click после этого приходил на саму
// панель, а не на кнопку, и нажатие на «отправлять как» выключало перевод
// вместо того, чтобы открыть список.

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

// jsdom не реализует захват указателя — подменяем и записываем вызовы, чтобы
// видеть, захватывает ли панель указатель раньше времени.
const captures = [];
window.Element.prototype.setPointerCapture = function (id) {
  captures.push(id);
};
window.Element.prototype.releasePointerCapture = function () {};

const LANGS = require("../translate.js").languages();
let stored = {
  enabled: true, myLanguage: "ru", sourceLanguage: "auto", target: "en",
  showOriginal: true, autoIncoming: false, pillPosition: null,
  interfaceLanguage: "ru",
};

window.LinguaBridge = {
  languages: () => LANGS,
  uiStrings: () => require("../ui-strings.js"),
  getSettings: () => ({ ...stored }),
  setSettings: (patch) => (stored = { ...stored, ...patch }),
  translate: async (text, target) => ({ ok: true, text, detected: "ru",
                                        skipped: false, changed: true }),
};

window.eval(fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8"));

const pill = window.document.querySelector(".lingua-pill");
const menu = window.document.querySelector(".lingua-menu");

/** Полная последовательность настоящего нажатия. */
function press(target, { dx = 0, dy = 0 } = {}) {
  const opts = { bubbles: true, cancelable: true, button: 0, pointerId: 1,
                 clientX: 100, clientY: 100 };
  target.dispatchEvent(new window.MouseEvent("pointerdown", opts));
  if (dx || dy) {
    pill.dispatchEvent(new window.MouseEvent("pointermove", {
      ...opts, clientX: 100 + dx, clientY: 100 + dy,
    }));
  }
  target.dispatchEvent(new window.MouseEvent("pointerup", opts));
  target.dispatchEvent(new window.MouseEvent("click", opts));
}

const slot = (name) => pill.querySelector('[data-slot="' + name + '"]');
const heading = () => menu.querySelector("h4").textContent;

(async () => {
  console.log("=== нажатие на «отправлять как» открывает список ===");
  captures.length = 0;
  press(slot("out").querySelector(".lingua-slot-val"));
  console.log("  меню открыто :", menu.classList.contains("show"));
  console.log("  заголовок    :", heading());
  console.log("  языков       :", menu.querySelectorAll(".lingua-row").length);
  console.log("  перевод не выключился:", stored.enabled);
  console.log("  указатель не захвачен:", captures.length === 0);
  assert.ok(menu.classList.contains("show"), "список должен открыться");
  assert.strictEqual(heading(), "Отправлять мои сообщения на");
  assert.strictEqual(stored.enabled, true, "нажатие на слот не должно выключать перевод");
  assert.strictEqual(captures.length, 0, "без движения захвата быть не должно");

  console.log();
  console.log("=== нажатие на «мне переводить на» открывает свой список ===");
  press(slot("in").querySelector(".lingua-slot-val"));
  console.log("  заголовок:", heading());
  console.log("  языков   :", menu.querySelectorAll(".lingua-row").length);
  assert.strictEqual(heading(), "Переводить входящие мне на");
  assert.strictEqual(menu.querySelectorAll(".lingua-row").length, LANGS.length);

  console.log();
  console.log("=== выбор языка в списке применяется ===");
  const german = Array.from(menu.querySelectorAll(".lingua-row"))
    .find((r) => r.textContent.includes("Deutsch"));
  press(german);
  console.log("  мой язык:", stored.myLanguage);
  assert.strictEqual(stored.myLanguage, "de");

  console.log();
  console.log("=== «я пишу на» тоже открывается ===");
  press(slot("src").querySelector(".lingua-slot-val"));
  console.log("  заголовок:", heading());
  assert.strictEqual(heading(), "Я печатаю на языке");

  console.log();
  console.log("=== «⋯» открывает настройки ===");
  press(pill.querySelector(".lingua-gear"));
  console.log("  заголовок:", heading());
  assert.strictEqual(heading(), "Настройки");

  console.log();
  console.log("=== точка включает и выключает перевод ===");
  const before = stored.enabled;
  press(pill.querySelector(".lingua-dot"));
  console.log("  было", before, "стало", stored.enabled);
  assert.notStrictEqual(stored.enabled, before);
  press(pill.querySelector(".lingua-dot"));

  console.log();
  console.log("=== перетаскивание работает и не считается кликом ===");
  captures.length = 0;
  press(pill.querySelector(".lingua-dot"), { dx: 40, dy: 25 });
  console.log("  указатель захвачен при движении:", captures.length > 0);
  console.log("  позиция сохранена:", JSON.stringify(stored.pillPosition));
  assert.ok(captures.length > 0, "при движении захват нужен");
  assert.ok(stored.pillPosition, "позиция должна сохраниться");

  console.log();
  console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
  process.exit(0);
})().catch((error) => {
  console.error("ПРОВАЛ:", error.message);
  process.exit(1);
});
