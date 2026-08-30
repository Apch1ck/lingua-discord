// Установщик: встраивает мод в Discord и умеет его снимать.
//
//   node install.js            — поставить
//   node install.js uninstall  — снять и вернуть как было
//   node install.js status     — показать, куда встроено
//
// Что именно правится
// -------------------
// Единственный файл: index.js в модуле discord_desktop_core. В оригинале там
// одна строка — `module.exports = require('./core.asar')`. Мы дописываем перед
// ней подключение нашего main.js. Оригинал сохраняется рядом, снятие возвращает
// его дословно.
//
// Discord при обновлении переустанавливает этот модуль и затирает правку — это
// нормально и означает лишь, что установщик надо запустить снова.

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const MARK = "/* lingua */";
const BACKUP = "index.js.lingua-backup";

const BRANDS = ["Discord", "DiscordCanary", "DiscordPTB", "DiscordDevelopment"];

function localAppData() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
}

/** Найти все установки Discord и их точки входа. */
function findTargets() {
  const targets = [];
  for (const brand of BRANDS) {
    const root = path.join(localAppData(), brand);
    if (!fs.existsSync(root)) continue;

    // Версий может лежать несколько; актуальна последняя по номеру.
    const versions = fs
      .readdirSync(root)
      .filter((name) => name.startsWith("app-"))
      .sort((a, b) => compareVersions(a, b));
    if (!versions.length) continue;

    const modules = path.join(root, versions[versions.length - 1], "modules");
    if (!fs.existsSync(modules)) continue;

    for (const entry of fs.readdirSync(modules)) {
      if (!entry.startsWith("discord_desktop_core")) continue;
      const index = path.join(modules, entry, "discord_desktop_core", "index.js");
      if (fs.existsSync(index)) targets.push({ brand, index });
    }
  }
  return targets;
}

function compareVersions(a, b) {
  const parse = (name) => name.replace("app-", "").split(".").map(Number);
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function state(indexPath) {
  const content = fs.readFileSync(indexPath, "utf8");
  if (content.includes(MARK)) return "ours";
  // Чужой мод трогать нельзя: перезапись его точки входа сломает и его, и,
  // возможно, сам клиент.
  if (!/^\s*module\.exports\s*=\s*require\(['"]\.\/core\.asar['"]\);?\s*$/.test(content.trim())) {
    return "foreign";
  }
  return "clean";
}

function install() {
  const targets = findTargets();
  if (!targets.length) {
    console.log("Discord не найден. Он устанавливается в %s", localAppData());
    return 1;
  }

  let done = 0;
  for (const target of targets) {
    const status = state(target.index);
    if (status === "ours") {
      console.log("уже установлено: %s", target.brand);
      done += 1;
      continue;
    }
    if (status === "foreign") {
      console.log("ПРОПУЩЕНО %s: точка входа занята другим модом.", target.brand);
      console.log("  Снимите его (например, Vencord) и запустите установку снова.");
      continue;
    }

    const backup = path.join(path.dirname(target.index), BACKUP);
    if (!fs.existsSync(backup)) {
      fs.copyFileSync(target.index, backup);
    }

    const loader =
      MARK +
      "\n" +
      "require(" +
      JSON.stringify(path.join(__dirname, "main.js")) +
      ");\n" +
      "module.exports = require('./core.asar');\n";
    fs.writeFileSync(target.index, loader, "utf8");
    console.log("установлено: %s", target.brand);
    done += 1;
  }

  if (done) {
    console.log("");
    console.log("Готово. Полностью закройте Discord (значок в трее — «Выход») и запустите заново.");
  }
  return done ? 0 : 1;
}

function uninstall() {
  const targets = findTargets();
  let done = 0;
  for (const target of targets) {
    if (state(target.index) !== "ours") continue;
    const backup = path.join(path.dirname(target.index), BACKUP);
    if (fs.existsSync(backup)) {
      fs.copyFileSync(backup, target.index);
      fs.unlinkSync(backup);
    } else {
      // Резервной копии нет — восстанавливаем каноническое содержимое.
      fs.writeFileSync(target.index, "module.exports = require('./core.asar');\n", "utf8");
    }
    console.log("снято: %s", target.brand);
    done += 1;
  }
  console.log(done ? "\nПерезапустите Discord." : "Мод нигде не установлен.");
  return 0;
}

function status() {
  const targets = findTargets();
  if (!targets.length) {
    console.log("Discord не найден.");
    return 1;
  }
  for (const target of targets) {
    const names = { ours: "установлен", clean: "чисто", foreign: "занято другим модом" };
    // console.log в Node не умеет printf-выравнивание %-20s — печатает буквально.
    console.log(target.brand.padEnd(18) + names[state(target.index)]);
    console.log("  %s", target.index);
  }
  return 0;
}

const command = (process.argv[2] || "install").toLowerCase();
const actions = { install, uninstall, status };
if (!actions[command]) {
  console.log("Команды: install, uninstall, status");
  process.exit(1);
}
process.exit(actions[command]());
