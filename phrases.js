// Идиомы: переписываем оборот простыми словами ТОГО ЖЕ языка до перевода.
//
// Почему так, а не подстановкой готового перевода: переписанная фраза одинаково
// хорошо переводится на все тридцать языков, а таблица переводов пришлось бы
// вести для каждого отдельно. Проверено — «hit me up» ломался одинаково везде:
// по-русски «ударь меня», по-немецки «Schlag mich an», по-китайски «打我».
// После замены на «message me» все три стали правильными.
//
// В таблице только то, что реально улучшает результат.
//
// Проверялось по замерам, и часть кандидатов отсеялась, потому что делала хуже:
//   no way     «ни за что»  →  «это невозможно»   — было точнее
//   what's up  «Как дела»   →  «Как вы»           — стало хуже
//   never mind «неважно»    →  «забудь это»       — было естественнее
//   забей      «forget it»  →  «don't pay attention» — было точнее
//   по-любому  «anyway»     →  «Necessarily»      — стало хуже
// Их здесь нет: движок с ними и так справляется.

"use strict";

// Английские обороты, которые движок понимает буквально.
const EN_PHRASES = [
  ["my bad", "my fault"],                    // было «мой плохой»
  ["im down", "I agree"],                    // было «я внизу»
  ["i'm down", "I agree"],                   // было «я упал»
  ["hit me up", "message me"],               // было «ударь меня»
  ["hmu", "message me"],
  // Пометка "strict" значит: оборот засчитывается, только если за ним конец
  // строки или знак препинания. Без неё «a good call center» превращался в
  // «a good decision center», а «you good at this game» — в «are you okay at
  // this game»: слова обычные, и в середине фразы они значат совсем другое.
  ["good call", "good decision", "strict"],  // было «хороший звонок»
  ["take care", "goodbye", "strict"],        // было «заботиться»
  ["hold up", "wait a moment", "strict"],    // было «задерживать»
  ["hang on", "wait a moment", "strict"],
  ["i'm in", "I will join", "strict"],       // было «я в»
  ["im in", "I will join", "strict"],
  ["you good", "are you okay", "strict"],
  ["u good", "are you okay", "strict"],
  ["my b", "my fault", "strict"],
  ["say less", "understood", "strict"],
  ["no cap", "seriously"],
  ["deadass", "seriously"],
  // Сюда просились ещё «bet», «word» и «im good», но их пришлось выкинуть:
  // первые два — обычные английские слова («I bet you», «word count»), а
  // «im good» зависит от продолжения — «im good at chess» превратилось бы в
  // «no thanks at chess». Ложное срабатывание портит перевод сильнее, чем
  // непереведённый сленг.
  // «one sec» и «gimme a sec» отсюда убраны: вместе с «hold up» в одном
  // сообщении они давали «подожди минутку, подожди минутку». Движок и сам
  // переводит их нормально — «одну секунду».
  ["lmk", "tell me"],                        // «дайте мне знать» → «скажи мне»
];

// Русские обороты. «Давай» и «го» — самый частый случай: движок читает их как
// «come on», хотя в чате это предложение о встрече или действии.
const RU_PHRASES = [
  ["давай", "предлагаю"],                    // было «come on»
  ["го", "предлагаю"],                       // было «th»
  ["гоу", "предлагаю"],
  ["я за", "я согласен"],                    // было «I'm for»
  ["в теме", "в курсе"],                     // было «on topic»
  ["не в теме", "не в курсе"],               // было «off topic»
  ["на связи", "буду доступен"],             // было «in touch»
  ["до связи", "до встречи"],                // было «see you in touch»
  ["как раз", "именно"],                     // было «just»
  ["подтянусь", "подойду"],                  // было «I'll catch up»
  ["подтянемся", "подойдём"],
  ["скинь ссылку", "отправь ссылку"],
  ["в лс", "в личные сообщения"],
  ["в личку", "в личные сообщения"],
  ["по ходу", "кажется"],
  ["в курсе", "знаю"],
  ["не вопрос", "конечно"],
  ["без проблем", "конечно"],
  ["давно не виделись", "давно не встречались"],
];

/**
 * Собрать одно выражение на всю таблицу.
 *
 * Длинные обороты идут первыми: иначе «не в теме» никогда не сработало бы —
 * «в теме» совпало бы раньше и съело часть фразы.
 */
function build(pairs) {
  const sorted = [...pairs].sort((a, b) => b[0].length - a[0].length);
  const table = new Map(sorted.map(([from, to, mode]) => [from, { to, mode }]));
  const escaped = sorted.map(([from]) =>
    from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  // Границы слов через \b не годятся: кириллицу они в JS не понимают.
  // Опираемся на «не буква» по обе стороны.
  const pattern = new RegExp(
    "(^|[^\\p{L}\\p{N}])(" + escaped.join("|") + ")(?=$|[^\\p{L}\\p{N}])",
    "giu"
  );
  return { table, pattern };
}

const EN = build(EN_PHRASES);
const RU = build(RU_PHRASES);

function matchCase(original, replacement) {
  if (original.length > 1 && original === original.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function applyOne(text, { table, pattern }) {
  return text.replace(pattern, (whole, before, phrase, offset) => {
    const entry = table.get(phrase.toLowerCase());
    if (!entry) return whole;

    if (entry.mode === "strict") {
      // Смотрим, что идёт дальше: слово — значит оборот тут не идиома, а часть
      // обычной фразы, и трогать его нельзя.
      const after = text.slice(offset + whole.length).replace(/^\s+/, "");
      if (after && /[\p{L}\p{N}]/u.test(after[0])) return whole;
    }
    return before + matchCase(phrase, entry.to);
  });
}

/** Переписать идиомы. Язык — подсказка; если неизвестен, пробуем оба набора. */
function expandPhrases(text, language) {
  if (!text) return text;
  let result = text;
  if (language !== "en") result = applyOne(result, RU);
  if (language !== "ru") result = applyOne(result, EN);
  return result;
}

module.exports = { expandPhrases, EN_PHRASES, RU_PHRASES };
