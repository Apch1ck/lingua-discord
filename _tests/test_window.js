// Окно Discord не должно страдать от мода.
//
// История: мод подменял BrowserWindow своим подклассом, чтобы занять место
// preload. Из-за этого перестало работать сворачивание — Discord на каждое
// нажатие кнопки ищет окно через BrowserWindow.fromId, а экземпляры подкласса
// оттуда не возвращаются. Замер на настоящем Electron 42:
//
//     без мода     fromId нашёл окно: да    свернулось: ДА
//     подкласс     fromId нашёл окно: НЕТ   свернулось: НЕТ
//     через сессию fromId нашёл окно: да    свернулось: ДА
//
// Поэтому здесь два сторожа: главный процесс не трогает класс окна, а preload
// не лезет в чужие фреймы.

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const preload = fs.readFileSync(path.join(ROOT, "preload.js"), "utf8");

// Проверяем код, а не пояснения к нему: в main.js все запрещённые приёмы
// перечислены в комментарии — рассказом о том, почему так больше не делают.
function codeOnly(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");
}
const main = codeOnly(fs.readFileSync(path.join(ROOT, "main.js"), "utf8"));

let failures = 0;
function check(ok, label) {
  if (!ok) failures += 1;
  console.log((ok ? "  ok    " : "  ПЛОХО ") + label);
}

console.log("=== главный процесс не трогает окно ===");
check(!/extends\s+\w+\.BrowserWindow/.test(main), "нет подкласса BrowserWindow");
check(!/new Proxy\(\s*electron/.test(main), "нет подмены модуля electron");
check(!/require\.cache\[/.test(main), "не переписывается кеш require");
check(!/additionalArguments/.test(main), "не дописываются аргументы окна");
check(!/\.preload\s*=/.test(main), "не отбирается preload у Discord");
check(!/sandbox/.test(main), "не трогается режим песочницы");
check(/registerPreloadScript/.test(main), "preload ставится штатным способом");
check(/setPreloads/.test(main), "есть запасной путь для старого Electron");

console.log();
console.log("=== preload включается только в окне чата ===");

// Берём саму отгрузочную функцию из preload.js и гоняем её на выдуманных окнах.
const source = preload.match(/function isChatWindow\(\)\s*\{[\s\S]*?\n\}/);
if (!source) {
  console.error("не нашли isChatWindow в preload.js");
  process.exit(1);
}
const build = new Function("window", "location", source[0] + "\nreturn isChatWindow;");

function gate(hostname, protocol, isTop) {
  const fakeWindow = {};
  fakeWindow.top = isTop ? fakeWindow : {};
  return build(fakeWindow, { hostname, protocol })();
}

const cases = [
  ["discord.com",        "https:", true,  true,  "основное окно"],
  ["canary.discord.com", "https:", true,  true,  "canary"],
  ["ptb.discord.com",    "https:", true,  true,  "ptb"],
  ["discordapp.com",     "https:", true,  true,  "старый домен"],
  ["discord.com",        "https:", false, false, "вложенный фрейм"],
  ["",                   "file:",  true,  false, "сплэш на локальном файле"],
  ["www.youtube.com",    "https:", true,  false, "встроенный ролик"],
  ["notdiscord.com",     "https:", true,  false, "похожий домен"],
  ["discord.com.evil.net","https:",true,  false, "подделка домена"],
];
for (const [host, proto, top, expected, label] of cases) {
  const got = gate(host, proto, top);
  check(got === expected,
        label.padEnd(26) + (host || "(нет)").padEnd(22) + " → " + got);
}

console.log();
if (failures) {
  console.error("ПРОВАЛОВ: " + failures);
  process.exit(1);
}
console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
process.exit(0);
