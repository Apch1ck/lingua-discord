// Идиомы: ловим сленг и НЕ трогаем обычные слова.
//
// Вторая половина здесь важнее первой. Непереведённая идиома — просто
// неуклюжий перевод, а ложное срабатывание меняет смысл: «a good call center»
// превращался в «a good decision center», «im good at chess» — в «no thanks at
// chess». Такой переводчик хуже, чем никакого.

"use strict";

const assert = require("assert");
const { expandPhrases } = require("../phrases.js");
const { expand } = require("../translate.js");

let failures = 0;

function check(input, expected, note) {
  const got = expandPhrases(input, null);
  const ok = got === expected;
  if (!ok) failures += 1;
  console.log((ok ? "  ok   " : "  ПЛОХО ") + input.padEnd(26) + " → " + got +
              (ok ? "" : "   (ждали: " + expected + ")"));
}

console.log("=== идиомы переписываются ===");
check("my bad", "my fault");
check("hit me up later", "message me later");
check("im down", "I agree");
check("u good?", "are you okay?");
check("good call, lmk", "good decision, tell me");
check("no cap", "seriously");
check("say less", "understood");
check("давай завтра", "предлагаю завтра");
check("го в катку", "предлагаю в катку");
check("я за", "я согласен");
check("не в теме", "не в курсе");
check("до связи", "до встречи");

console.log();
console.log("=== обычные слова остаются нетронутыми ===");
for (const plain of [
  "i bet you cant",
  "word count is high",
  "im good at chess",
  "you good at this game",
  "a good call center",
  "hold up the line",
  "take care of it",
  "im in the car",
  "say less words",
  "город москва",
  "я загорелся на солнце",
  "договорились на завтра",
  "the bethesda game",
  "гоняю по трассе",
  "убегать быстро",
]) {
  check(plain, plain);
}

console.log();
console.log("=== длинный оборот выигрывает у короткого ===");
check("не в теме", "не в курсе");

console.log();
console.log("=== регистр сохраняется ===");
check("My bad", "My fault");
check("MY BAD", "MY FAULT");
check("Давай завтра", "Предлагаю завтра");

console.log();
console.log("=== защищённые куски не трогаются ===");
const protectedCases = [
  "смотри https://site.com/my-bad тут",
  "пинг <@123456> давай",
  "код `my bad` не трогай",
];
for (const text of protectedCases) {
  const got = expand(text, null);
  const linkIntact = !text.includes("https") || got.includes("https://site.com/my-bad");
  const mentionIntact = !text.includes("<@") || got.includes("<@123456>");
  const codeIntact = !text.includes("`") || got.includes("`my bad`");
  const ok = linkIntact && mentionIntact && codeIntact;
  if (!ok) failures += 1;
  console.log((ok ? "  ok   " : "  ПЛОХО ") + text + "  →  " + got);
}

console.log();
if (failures) {
  console.error("ПРОВАЛОВ: " + failures);
  process.exit(1);
}
console.log("ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ");
