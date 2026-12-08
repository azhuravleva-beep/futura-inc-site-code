// Стенд umami-events: настоящая разметка страницы услуги futura.law (снята 08.12.2026,
// скрипты вырезаны) в jsdom, поддельный window.umami и поддельный jQuery.ajaxPrefilter.
import fs from "node:fs";
import { JSDOM } from "jsdom";

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
const CODE = read("./umami-events-1.0.0.js");
const PAGE = read("./_fixture-service-page.html").replace(/<script[\s\S]*?<\/script>/gi, "");
const SITE_ID = "69b915fc76acca0d89cbd22b";

let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✅ " : "  ❌ ") + m); if (!c) fails++; };

function build({ umami = true, url = "https://www.futura.law/services/crypto-license-hong-kong", html = PAGE } = {}) {
  const dom = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  const tracked = [];
  const prefilters = [];
  if (umami) w.umami = { track: (n, d) => tracked.push([n, d]) };
  w.jQuery = { ajaxPrefilter: (type, fn) => prefilters.push(fn) };
  w.eval(CODE);
  const click = (el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
  // ссылки не должны уводить jsdom со страницы
  w.document.addEventListener("click", (e) => e.preventDefault());
  return { w, d: w.document, tracked, prefilters, click };
}
const names = (t) => t.map((x) => x[0]);

console.log("Клики по контактам:");
{
  const s = build();
  const q = (sel) => s.d.querySelector(sel);
  s.click(q('.dark-frame-form a[href*="calendly.com"]'));
  s.click(q('.dark-frame-form a[href^="https://t.me"]'));
  s.click(q('footer a[href^="mailto:"]'));
  ok(names(s.tracked).join() === "calendly_click,telegram_click,email_click", "Calendly, Telegram, почта: " + names(s.tracked).join());
  ok(s.tracked[0][1].block === "form", "Calendly у формы помечен block=form");
  ok(s.tracked[2][1].block === "footer", "почта в подвале помечена block=footer");
  ok(s.tracked.every((x) => x[1].lang === "en"), "язык en на английской странице");
}

console.log("\nCTA и блоки:");
{
  const s = build();
  const heroCta = s.d.querySelector('.s-hero a[href="#wf-form-Discuss-the-Task-Form"]');
  const footCta = s.d.querySelector('footer a[href="/contacts"].button, .footer__cta a[href="/contacts"]');
  s.click(heroCta); s.click(footCta);
  ok(s.tracked[0] && s.tracked[0][0] === "cta_click" && s.tracked[0][1].block === "hero", "кнопка в первом экране → cta_click/hero");
  ok(s.tracked[1] && s.tracked[1][0] === "cta_click" && s.tracked[1][1].block === "footer", "кнопка в подвале → cta_click/footer");
  s.click(heroCta);
  ok(s.tracked.length === 2, "повторный клик в течение 2 секунд не считается");
  const cases = [...s.d.querySelectorAll("a")].find((a) => /our cases/i.test(a.textContent));
  s.click(cases);
  ok(s.tracked[2] && s.tracked[2][0] === "cases_click", "«our cases» → cases_click");
  const plain = s.d.querySelector('a[href="/company"], a[href="/team"], .navbar a[href="/"]');
  const before = s.tracked.length;
  if (plain) s.click(plain);
  ok(s.tracked.length === before, "обычная навигационная ссылка не шлёт ничего");
}

console.log("\nПереключатель языка:");
{
  const s = build();
  const ru = s.d.querySelector('.w-locales-item a[href^="/ru/"]');
  const en = s.d.querySelector('.w-locales-item a[href^="/services/"]');
  s.click(en);
  ok(s.tracked.length === 0, "нажатие на текущий язык не считается");
  s.click(ru);
  ok(s.tracked[0] && s.tracked[0][0] === "lang_switch" && s.tracked[0][1].to === "ru", "en → ru считается как lang_switch to=ru");
}

console.log("\nФормы по ответу Webflow:");
function submit(s, name, code, extra = {}) {
  let doneCb;
  const request = { done: (cb) => { doneCb = cb; } };
  const options = { url: `https://webflow.com/api/v1/form/${SITE_ID}`, type: "POST" };
  s.prefilters.forEach((f) => f(options, { data: { name, elementId: "x", pageId: "y", ...extra } }, request));
  if (doneCb) doneCb({ code });
}
{
  const s = build();
  submit(s, "Discuss the Task Form", 200);
  ok(names(s.tracked).join() === "form_submit", "успешная отправка → form_submit");
  submit(s, "Discuss the Task Form", 500);
  ok(s.tracked.length === 1, "ошибка Webflow (code 500 внутри двухсотки) не считается");
  submit(s, "Discuss the Task Form", 200, { test: true });
  ok(s.tracked.length === 1, "тестовая отправка не считается");
  submit(s, "Event Sign Up Form", 200);
  submit(s, "Event Watch record Form", 200);
  ok(names(s.tracked).slice(1).join() === "webinar_register,webinar_record", "вебинар: регистрация и запрос записи");
  submit(s, "Some Other Form", 200);
  ok(s.tracked.length === 3, "чужая форма не считается");
}

console.log("\nКопирование почты:");
{
  const s = build();
  s.w.getSelection = () => "hello@futura.ae";
  s.d.dispatchEvent(new s.w.Event("copy", { bubbles: true }));
  ok(names(s.tracked).join() === "email_copy", "скопировал адрес → email_copy");
  s.w.getSelection = () => "просто текст";
  s.d.dispatchEvent(new s.w.Event("copy", { bubbles: true }));
  ok(s.tracked.length === 1, "копирование обычного текста не считается");
}

console.log("\nРусская страница:");
{
  const html = PAGE.replace(/<html([^>]*)lang="en-US"/, '<html$1lang="ru-RU"');
  const s = build({ url: "https://www.futura.law/ru/services/crypto-license-hong-kong", html });
  s.click(s.d.querySelector('a[href*="calendly.com"]'));
  ok(s.tracked[0] && s.tracked[0][1].lang === "ru", "lang=ru");
}

console.log("\nПоиск и дочитывание:");
{
  const html = PAGE.replace("<body", '<body><input data-filter-element="search" class="form_input is-search"')
  const s = build({ html });
  const input = s.d.querySelector('input[data-filter-element="search"]');
  input.value = "Hong Kong licence";
  input.dispatchEvent(new s.w.Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 1700));
  ok(s.tracked[0] && s.tracked[0][0] === "site_search" && s.tracked[0][1].query === "hong kong licence", "поиск уходит после паузы, в нижнем регистре");
  input.value = "ab";
  input.dispatchEvent(new s.w.Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 1700));
  ok(s.tracked.length === 1, "запрос короче 3 букв не считается");

  Object.defineProperty(s.d.documentElement, "scrollHeight", { value: 4000, configurable: true });
  s.w.innerHeight = 800;
  s.w.pageYOffset = 1000;
  s.w.dispatchEvent(new s.w.Event("scroll"));
  ok(s.tracked.length === 1, "на 45% страницы read_75 ещё нет");
  s.w.pageYOffset = 2300;
  s.w.dispatchEvent(new s.w.Event("scroll"));
  s.w.pageYOffset = 3200;
  s.w.dispatchEvent(new s.w.Event("scroll"));
  ok(names(s.tracked).filter((n) => n === "read_75").length === 1, "read_75 ровно один раз");
}

console.log("\nUmami не загрузился:");
{
  const s = build({ umami: false });
  let threw = false;
  try { s.click(s.d.querySelector('a[href*="calendly.com"]')); } catch (e) { threw = true; }
  ok(!threw, "клик без Umami не роняет страницу");
  ok(s.w.FuturaUmamiEvents.status().queued === 1, "событие ждёт в очереди");
  const tracked = [];
  s.w.umami = { track: (n) => tracked.push(n) };
  await new Promise((r) => setTimeout(r, 400));
  ok(tracked.join() === "calendly_click", "Umami догрузился — событие ушло");
}

console.log(fails ? `\n❌ провалов: ${fails}` : "\n✅ все проверки прошли");
process.exit(fails ? 1 : 0);
