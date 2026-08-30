// Перевод: разворачивание сокращений плюс запрос к движку.
//
// Живёт на стороне Node (preload), а не в рендерере Discord: у страницы Discord
// строгий CSP, и запрос к стороннему переводчику из неё блокируется.
//
// Движок выбран не наугад. С этой машины проверялись варианты:
//   translate.googleapis.com?client=gtx       — 429, стабильно
//   libretranslate.de, lt.vern.cc             — 502 либо HTML вместо API
//   translate.yandex.net                      — 403
//   clients5.google.com?client=dict-chrome-ex — работает
// Дело в параметре client: с gtx запросы отклоняются, с dict-chrome-ex проходят.
// Проверено на 20 языках, включая японский, арабский и тайский.

"use strict";

const https = require("https");
const { EN_SLANG, RU_SLANG, LAUGHTER } = require("./slang-data.js");
const { expandPhrases } = require("./phrases.js");

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0 Safari/537.36";

// Языки, проверенные на этом движке. Названия на родном языке — так их проще
// узнать в списке, чем по кодам.
const LANGUAGES = [
  { code: "en", name: "English", native: "English" },
  { code: "ru", name: "Russian", native: "Русский" },
  { code: "uk", name: "Ukrainian", native: "Українська" },
  { code: "de", name: "German", native: "Deutsch" },
  { code: "fr", name: "French", native: "Français" },
  { code: "es", name: "Spanish", native: "Español" },
  { code: "pt", name: "Portuguese", native: "Português" },
  { code: "it", name: "Italian", native: "Italiano" },
  { code: "pl", name: "Polish", native: "Polski" },
  { code: "nl", name: "Dutch", native: "Nederlands" },
  { code: "sv", name: "Swedish", native: "Svenska" },
  { code: "cs", name: "Czech", native: "Čeština" },
  { code: "ro", name: "Romanian", native: "Română" },
  { code: "tr", name: "Turkish", native: "Türkçe" },
  { code: "ar", name: "Arabic", native: "العربية" },
  { code: "he", name: "Hebrew", native: "עברית" },
  { code: "hi", name: "Hindi", native: "हिन्दी" },
  { code: "ja", name: "Japanese", native: "日本語" },
  { code: "ko", name: "Korean", native: "한국어" },
  { code: "zh-CN", name: "Chinese", native: "中文" },
  { code: "id", name: "Indonesian", native: "Indonesia" },
  { code: "vi", name: "Vietnamese", native: "Tiếng Việt" },
  { code: "th", name: "Thai", native: "ไทย" },
  { code: "fi", name: "Finnish", native: "Suomi" },
  { code: "no", name: "Norwegian", native: "Norsk" },
  { code: "da", name: "Danish", native: "Dansk" },
  { code: "el", name: "Greek", native: "Ελληνικά" },
  { code: "hu", name: "Hungarian", native: "Magyar" },
  { code: "bg", name: "Bulgarian", native: "Български" },
  { code: "sr", name: "Serbian", native: "Српски" },
];

const LANGUAGE_BY_CODE = new Map(LANGUAGES.map((item) => [item.code, item]));

// Не трогаем: ссылки, упоминания и эмодзи Discord, блоки кода, почту.
const PROTECTED =
  /(https?:\/\/\S+|<[@#!&:][^>]+>|```[\s\S]*?```|`[^`]*`|:[a-z_0-9]+:|\S+@\S+\.\S+)/gi;

const WORD = /[A-Za-zА-Яа-яЁё0-9'’]+/gu;
const CYRILLIC = /[А-Яа-яЁё]/;

// Сокращения разделены по длине, и это не косметика.
//
// Ключи в две буквы и короче совпадают с обычными словами других языков: «y» в
// испанском — «и», «u» — «или», «n» и «k» тоже встречаются. Раскрывать их в
// испанском тексте значит его испортить. Ключи от трёх букв («wdym», «ngl»)
// однозначны: таких слов нет ни в одном живом языке.
//
// Поэтому длинные применяются всегда, короткие — только когда текст уже
// опознан как английский: либо по сработавшему длинному ключу, либо по ответу
// переводчика.
const EN_SAFE = {};
const EN_RISKY = {};
for (const [key, value] of Object.entries(EN_SLANG)) {
  (key.length > 2 ? EN_SAFE : EN_RISKY)[key] = value;
}

function languages() {
  return LANGUAGES;
}

function languageName(code) {
  const found = LANGUAGE_BY_CODE.get(code);
  return found ? found.native : (code || "").toUpperCase();
}

function matchCase(original, replacement) {
  if (original.length > 1 && original === original.toUpperCase()) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

// Замена по целым словам: иначе «u» внутри «hurt» и «че» внутри «человек» тоже
// попали бы под раздачу.
function replaceWords(text, table, counter) {
  return text.replace(WORD, (word) => {
    const key = word.toLowerCase();
    if (LAUGHTER.has(key)) return word;
    const value = table[key];
    if (value === undefined) return word;
    if (counter) counter.hits += 1;
    return matchCase(word, value);
  });
}

/**
 * Развернуть сокращения.
 *
 * `language` — подсказка, не приговор: если она неизвестна, применяются
 * безопасные правила обоих словарей.
 */
function expand(text, language) {
  if (!text) return text;
  const parts = text.split(PROTECTED);
  const counter = { hits: 0 };

  for (let index = 0; index < parts.length; index += 2) {
    if (!parts[index]) continue;
    // Идиомы первыми: они состоят из обычных слов, и пословесная замена,
    // отработав раньше, разобрала бы оборот на части и он бы уже не совпал.
    let chunk = expandPhrases(parts[index], language);

    if (language === "ru" || CYRILLIC.test(chunk)) {
      chunk = replaceWords(chunk, RU_SLANG, counter);
    }
    if (language !== "ru") {
      // Сначала однозначные — они же служат признаком английского текста.
      const before = counter.hits;
      chunk = replaceWords(chunk, EN_SAFE, counter);
      const looksEnglish = language === "en" || counter.hits > before;
      if (looksEnglish) {
        chunk = replaceWords(chunk, EN_RISKY, counter);
      }
    }
    parts[index] = chunk;
  }
  return parts.join("");
}

// --- сеть -------------------------------------------------------------------

function request(url, timeout = 9000) {
  return new Promise((resolve, reject) => {
    const call = https.get(url, { headers: { "User-Agent": BROWSER_UA } }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error("HTTP " + response.statusCode));
        return;
      }
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve(body));
    });
    call.on("error", reject);
    call.setTimeout(timeout, () => call.destroy(new Error("превышено время ожидания")));
  });
}

async function google(text, target, source = "auto") {
  // По умолчанию исходный язык определяет движок: сами по алфавиту мы бы не
  // отличили русский от украинского, а испанский от английского тем более.
  //
  // Но определение можно перебить. Короткие реплики распознаются неуверенно
  // («danke» легко принять за нидерландское), и человек, который точно знает,
  // на каком языке пишет, должен иметь возможность сказать это прямо.
  const url =
    "https://clients5.google.com/translate_a/t?client=dict-chrome-ex" +
    "&sl=" + encodeURIComponent(source || "auto") +
    "&tl=" + encodeURIComponent(target) +
    "&q=" + encodeURIComponent(text);
  const data = JSON.parse(await request(url));

  if (Array.isArray(data) && data.length) {
    const first = data[0];
    if (typeof first === "string") return { text: first, detected: "" };
    if (Array.isArray(first) && first.length) {
      return { text: first[0], detected: first[1] || "" };
    }
  }
  throw new Error("неожиданный ответ переводчика");
}

async function googleWithRetry(text, target, source, attempts = 2) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await google(text, target, source);
    } catch (error) {
      lastError = error;
      // Одна повторная попытка: обрыв соединения и разовый таймаут случаются
      // заметно чаще, чем настоящая недоступность сервиса.
      if (attempt < attempts - 1) await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw lastError;
}

// --- кэш --------------------------------------------------------------------

// В чате одни и те же фразы повторяются постоянно («ок», «гг», «сек»). Держим
// последние переводы, чтобы не ходить в сеть за тем же самым: это и быстрее, и
// бережнее к лимитам сервиса.
const CACHE_LIMIT = 400;
const cache = new Map();

function cacheKey(text, target, source) {
  // Источник входит в ключ: один и тот же текст с разным заданным исходным
  // языком переводится по-разному, и общий кэш выдавал бы чужой результат.
  return (source || "auto") + ">" + target + " " + text;
}

function cacheGet(key) {
  if (!cache.has(key)) return null;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value); // освежаем — вытесняем всегда самое давнее
  return value;
}

function cacheSet(key, value) {
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) {
    cache.delete(cache.keys().next().value);
  }
}

// --- основное ---------------------------------------------------------------

/**
 * Перевести текст на `target`.
 *
 * Возвращает { text, detected, engine, changed, skipped }.
 * `skipped` означает «текст уже на нужном языке, менять нечего».
 */
async function translate(text, target = "en", source = "auto") {
  if (!text || !text.trim()) {
    return { text, detected: "", engine: "none", changed: false, skipped: true };
  }

  // Заданный исходный язык совпал с целевым — переводить нечего, и сеть
  // тревожить незачем.
  if (source && source !== "auto" && source === target) {
    return { text, detected: source, engine: "none", changed: false, skipped: true };
  }

  const key = cacheKey(text, target, source);
  const cached = cacheGet(key);
  if (cached) return { ...cached, engine: cached.engine + " (кэш)" };

  // Заданный язык подсказывает словарь сокращений: в немецком тексте
  // английские короткие ключи применять не надо.
  const expanded = expand(text, source && source !== "auto" ? source : null);
  const parts = expanded.split(PROTECTED);
  let detected = "";

  for (let index = 0; index < parts.length; index += 2) {
    const chunk = parts[index];
    if (!chunk || !chunk.trim()) continue;
    const result = await googleWithRetry(chunk, target, source);
    parts[index] = result.text;
    if (!detected && result.detected) detected = result.detected;
  }

  // Текст уже на нужном языке — возвращаем исходный нетронутым. Перевод в этом
  // случае был бы пересказом: движок переформулирует фразу, и человек получит
  // не то, что написал.
  // При заданном источнике движок язык не возвращает — берём заданный.
  if (!detected && source && source !== "auto") detected = source;
  if (detected && detected === target) {
    const answer = { text, detected, engine: "none", changed: false, skipped: true };
    cacheSet(key, answer);
    return answer;
  }

  const output = parts.join("");
  const answer = {
    text: output,
    detected,
    engine: "google",
    changed: output !== text,
    skipped: false,
  };
  cacheSet(key, answer);
  return answer;
}

module.exports = { translate, expand, languages, languageName, LANGUAGES };
