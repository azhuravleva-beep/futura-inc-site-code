// Мини-модель браузера: проверяем, что скрипт кладёт источник в форму.
import fs from "node:fs";
import vm from "node:vm";

const CODE = fs.readFileSync(new URL("./lead-source.js", import.meta.url), "utf8");

function makeEl(tag) {
  return { tagName: tag.toUpperCase(), type: "", name: "", value: "", children: [],
           appendChild(c) { this.children.push(c); },
           querySelector(sel) {
             const m = /input\[name="(.+)"\]/.exec(sel);
             return m ? this.children.find(c => c.name === m[1]) || null : null;
           } };
}

function makeLink(href) {
  return { tagName: "A", attrs: { href },
           getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
           setAttribute(k, v) { this.attrs[k] = v; } };
}

// Часы для теста: Date ведёт себя как настоящий, но «сейчас» двигаем руками.
function makeClock(startMs) {
  const clock = { t: startMs };
  clock.Date = class extends Date {
    constructor(...a) { a.length ? super(...a) : super(clock.t); }
    static now() { return clock.t; }
  };
  return clock;
}

function run({ url, referrer, store, linkHref = "https://calendly.com/a-karpenko-futura/30min",
               title = "", cookie = "", clarity, clock = makeClock(Date.parse("2026-12-01T10:00:00Z")),
               brokenStorage = false, visibility = "visible", consent = true }) {
  const form = makeEl("form");
  const link = makeLink(linkHref);
  const listeners = {};
  const winListeners = {};
  const storage = { ...store };
  const consentState = { analytics: consent };
  const u = new URL(url);
  const document = {
    readyState: "complete",
    referrer,
    title,
    cookie,
    visibilityState: visibility,
    documentElement: {},
    querySelectorAll: (sel) => (String(sel).includes("calendly") ? [link] : [form]),
    addEventListener: (t, f) => { listeners[t] = f; },
    createElement: makeEl,
  };
  const sandbox = {
    URL, URLSearchParams, Date: clock.Date, JSON, console,
    document,
    window: {
      location: { href: url, search: u.search, pathname: u.pathname, hostname: u.hostname },
      localStorage: brokenStorage
        ? { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); },
            removeItem() { throw new Error("denied"); } }
        : { getItem: k => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = v; },
            removeItem: k => { delete storage[k]; } },
      FuturaConsent: { analyticsAllowed: () => consentState.analytics },
      MutationObserver: null,
      setTimeout,
      addEventListener: (t, f) => { winListeners[t] = f; },
      clarity,
    },
  };
  sandbox.window.document = document;
  vm.createContext(sandbox);
  vm.runInContext(CODE, sandbox);
  const fields = () => {
    const out = {};
    form.children.forEach(c => { out[c.name] = c.value; });
    return out;
  };
  const submit = () => listeners.submit({ target: form });
  const click = () => listeners.click({ target: link });
  const hide = () => { document.visibilityState = "hidden"; listeners.visibilitychange(); };
  const show = () => { document.visibilityState = "visible"; listeners.visibilitychange(); };
  return { fields: fields(), storage, calendly: link.getAttribute("href"),
           clock, document, fieldsNow: fields, submit, click, hide, show,
           setConsent: (v) => { consentState.analytics = v; },
           pagehide: () => winListeners.pagehide(), link };
}

let fails = 0;
function check(label, got, want) {
  const ok = got === want;
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(got)}${ok ? "" : ` (ждали ${JSON.stringify(want)})`}`);
}

console.log("— 1. Переход из Perplexity, первый визит");
let r = run({ url: "https://www.futura.inc/ru/jurisdictions/oman", referrer: "https://perplexity.ai/", store: {} });
check("Source-UTM", r.fields["Source-UTM"], "perplexity.ai");
check("Source-Referrer", r.fields["Source-Referrer"], "https://perplexity.ai/");
check("Source-Page", r.fields["Source-Page"], "https://www.futura.inc/ru/jurisdictions/oman");

console.log("\n— 2. Тот же человек вернулся напрямую: первое касание не потеряно");
const kept = r.storage;
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: kept });
check("Source-UTM остался Perplexity", r.fields["Source-UTM"], "perplexity.ai");
check("Source-Page — текущая", r.fields["Source-Page"], "https://www.futura.inc/contacts");
check("Source-First-Page — та, с которой пришёл", r.fields["Source-First-Page"], "https://www.futura.inc/ru/jurisdictions/oman");
check("Source-Landing — посадочная первого визита", r.fields["Source-Landing"], "/ru/jurisdictions/oman");

console.log("\n— 3. UTM-метка из рассылки");
r = run({ url: "https://www.futura.inc/?utm_source=telegram&utm_medium=post&utm_campaign=cyprus", referrer: "", store: {} });
check("Source-UTM", r.fields["Source-UTM"], "telegram / post / cyprus");
check("utm_source отдельным полем", r.fields["utm_source"], "telegram");

console.log("\n— 4. Переход из выдачи Яндекса (метка ysclid)");
r = run({ url: "https://www.futura.inc/ru/team?ysclid=abc123", referrer: "", store: {} });
check("Source-UTM", r.fields["Source-UTM"], "yandex-search");

console.log("\n— 5. Внутренний переход не считается источником");
r = run({ url: "https://www.futura.inc/contacts", referrer: "https://www.futura.law/services/x", store: {} });
check("Source-UTM", r.fields["Source-UTM"], "direct");
check("Source-Referrer — прямой заход", r.fields["Source-Referrer"], "прямой заход");

console.log("\n— 6. Приватное окно: localStorage недоступен, скрипт не падает");
try {
  const form = makeEl("form");
  r = run({ url: "https://www.futura.inc/", referrer: "https://google.com/", store: {} });
  check("Source-UTM", r.fields["Source-UTM"], "google.com");
} catch (e) { fails++; console.log("FAIL упал:", e.message); }

console.log("\n— 7. Кнопка Calendly: метки дописались, страница попала в utm_content");
r = run({ url: "https://www.futura.inc/ru/jurisdictions/oman", referrer: "https://perplexity.ai/", store: {} });
let q = new URL(r.calendly).searchParams;
check("хост не сменился", new URL(r.calendly).origin + new URL(r.calendly).pathname,
      "https://calendly.com/a-karpenko-futura/30min");
check("utm_source", q.get("utm_source"), "perplexity.ai");
check("utm_medium", q.get("utm_medium"), "site");
check("utm_content — страница, с которой нажали", q.get("utm_content"), "/ru/jurisdictions/oman");

console.log("\n— 8. Метка, проставленная руками, не перезаписывается");
r = run({ url: "https://www.futura.inc/", referrer: "https://google.com/", store: {},
          linkHref: "https://calendly.com/a-karpenko-futura/30min?utm_source=linkedin-outreach" });
q = new URL(r.calendly).searchParams;
check("utm_source остался чужой", q.get("utm_source"), "linkedin-outreach");
check("utm_content всё же добавился", q.get("utm_content"), "/");

console.log("\n— 9. Прямой заход: метка всё равно есть, а не пустота");
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: {} });
q = new URL(r.calendly).searchParams;
check("utm_source", q.get("utm_source"), "direct");

console.log("\n— 10. Первое касание доживает до брони на другой странице");
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: kept });
q = new URL(r.calendly).searchParams;
check("utm_source — первое касание", q.get("utm_source"), "perplexity.ai");

console.log("\n— 11. Чужую ссылку не трогаем");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {},
          linkHref: "https://calendly.com.evil.io/steal" });
check("подделка под calendly.com не размечена", r.calendly, "https://calendly.com.evil.io/steal");


// --- Journey и Clarity ------------------------------------------------------

const MIN = 60 * 1000;
const T0 = Date.parse("2026-12-01T10:00:00Z");
const journey = (r) => JSON.parse(r.fieldsNow()["Journey"]);

console.log("\n— 12. Journey: три страницы, потом пауза 31 минуту — второй визит");
let clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/ru/jurisdictions/oman?email=a@b.c", referrer: "", store: {}, title: "Оман", clock });
let jstore = r.storage;
clock.t += 2 * MIN;
r = run({ url: "https://futura.law/services/dubai", referrer: "", store: jstore, title: "Дубай", clock });
jstore = r.storage;
clock.t += 3 * MIN;
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: jstore, title: "Контакты", clock });
jstore = r.storage;
let j = journey(r);
check("hops", j.hops.length, 3);
check("visits после трёх страниц подряд", j.visits, 1);
check("u без query", j.hops[0].u, "/ru/jurisdictions/oman");
check("h без www", j.hops[0].h, "futura.inc");
check("h без www и у другого хоста", j.hops[1].h, "futura.law");
check("ti", j.hops[2].ti, "Контакты");
check("at — ISO", j.hops[0].at, "2026-12-01T10:00:00.000Z");
check("новейший переход последний", j.hops[2].u, "/contacts");
clock.t += 31 * MIN;
r = run({ url: "https://www.futura.inc/", referrer: "", store: jstore, title: "Главная", clock });
jstore = r.storage;
j = journey(r);
check("visits после паузы 31 минуту", j.visits, 2);
check("hops стало 4", j.hops.length, 4);
check("v", j.v, 1);

console.log("\n— 13. Перезагрузка той же страницы переход не добавляет");
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: {}, title: "Контакты", clock });
jstore = r.storage;
clock.t += 5 * MIN;
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: jstore, title: "Контакты", clock });
jstore = r.storage;
j = journey(r);
check("hops по-прежнему 1", j.hops.length, 1);
check("visits по-прежнему 1", j.visits, 1);
check("at — от первого открытия", j.hops[0].at, "2026-12-01T10:00:00.000Z");
clock.t += 31 * MIN;
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: jstore, title: "Контакты", clock });
check("через 31 минуту та же страница — уже новый переход", journey(r).hops.length, 2);

console.log("\n— 14. Секунды: считается только видимое время");
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/a", referrer: "", store: {}, clock });
clock.t += 20 * 1000;
r.hide();                       // ушёл на другую вкладку
clock.t += 10 * MIN;            // 10 минут страница скрыта — не в счёт
r.show();
clock.t += 5 * 1000;
r.pagehide();                   // закрыл вкладку
check("s = 20 + 5", JSON.parse(r.storage.futura_journey).hops[0].s, 25);
clock.t += 7 * 1000;
r.pagehide();
check("после pagehide счётчик не растёт", JSON.parse(r.storage.futura_journey).hops[0].s, 25);

console.log("\n— 15. Отправка формы докладывает секунды текущей страницы");
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/a", referrer: "", store: {}, clock });
clock.t += 42 * 1000;
r.submit();
check("s в поле Journey", journey(r).hops[0].s, 42);

console.log("\n— 16. Лимиты: 15 переходов");
clock = makeClock(T0);
jstore = {};
for (let i = 0; i < 20; i++) {
  r = run({ url: `https://www.futura.inc/p${i}`, referrer: "", store: jstore, clock });
  jstore = r.storage;
  clock.t += MIN;
}
j = journey(r);
check("hops ≤ 15", j.hops.length, 15);
check("самый старый отброшен", j.hops[0].u, "/p5");
check("новейший последний", j.hops[14].u, "/p19");

console.log("\n— 17. Лимиты: 3000 знаков");
clock = makeClock(T0);
jstore = {};
const longTitle = "Я".repeat(200);
for (let i = 0; i < 15; i++) {
  r = run({ url: `https://www.futura.inc/${"x".repeat(150)}${i}`, referrer: "", store: jstore, title: longTitle, clock });
  jstore = r.storage;
  clock.t += MIN;
}
const raw = r.fieldsNow()["Journey"];
check("JSON ≤ 3000 знаков", raw.length <= 3000, true);
j = JSON.parse(raw);
check("часть переходов отброшена", j.hops.length < 15, true);
check("новейший остался", j.hops[j.hops.length - 1].u.endsWith("14"), true);
check("ti обрезан до 80", j.hops[0].ti.length, 80);

console.log("\n— 18. Приватное окно: localStorage бросает, Journey всё равно есть");
try {
  r = run({ url: "https://www.futura.inc/a", referrer: "", store: {}, title: "А", brokenStorage: true });
  check("hops 1", journey(r).hops.length, 1);
  check("Source-UTM жив", r.fields["Source-UTM"], "direct");
} catch (e) { fails++; console.log("FAIL упал:", e.message); }

console.log("\n— 19. Clarity-URL из кук, когда window.clarity нет");
const fresh = Date.parse("2026-12-01T09:50:00Z"); // активность 10 минут назад — сессия жива
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `a=1; _clck=usr1abc%7C2%7Cfx9%7C0%7C0; _clsk=ses2def%7C${fresh}%7C3%7C1%7Ck.clarity.ms%2Fcollect` });
check("Clarity-URL", r.fields["Clarity-URL"], "https://clarity.microsoft.com/player/xyo9afhexi/usr1abc/ses2def");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `_clck=usr1abc^2^fx9^0^0; _clsk=ses2def^${fresh}^3^1^k` });
check("Clarity-URL с разделителем ^", r.fields["Clarity-URL"], "https://clarity.microsoft.com/player/xyo9afhexi/usr1abc/ses2def");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: "_clck=usr1abc|2|fx9" });
check("нет _clsk — пусто", r.fields["Clarity-URL"], "");

console.log("\n— 20. Clarity-URL из window.clarity('metadata', cb)");
const calls = [];
const fakeClarity = (cmd, cb, wait) => {
  calls.push([cmd, wait]);
  if (cmd === "metadata") cb({ projectId: "xyo9afhexi", userId: "uMeta1", sessionId: "sMeta2", pageNum: 1 });
};
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clarity: fakeClarity, cookie: "_clck=cookieU|2; _clsk=cookieS|1" });
check("metadata побеждает куки", r.fields["Clarity-URL"], "https://clarity.microsoft.com/player/xyo9afhexi/uMeta1/sMeta2");
check("вызов metadata с wait=false", JSON.stringify(calls[0]), JSON.stringify(["metadata", false]));
r = run({ url: "https://www.futura.inc/", referrer: "", store: {},
          clarity: (cmd, cb) => cb({ projectId: "otherproj", userId: "u9", sessionId: "s9", pageNum: 1 }) });
check("projectId берётся из metadata", r.fields["Clarity-URL"], "https://clarity.microsoft.com/player/otherproj/u9/s9");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clarity: () => { throw new Error("boom"); } });
check("сломанный Clarity не роняет скрипт", r.fields["Clarity-URL"], "");

console.log("\n— 21. Ни Clarity, ни кук — Clarity-URL пустой, но поле есть");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {} });
check("поле Clarity-URL существует", "Clarity-URL" in r.fields, true);
check("пустая строка", r.fields["Clarity-URL"], "");

console.log("\n— 22. Clarity появился уже после загрузки — отправка формы подхватывает");
let late = null;
r = run({ url: "https://www.futura.inc/", referrer: "", store: {},
          clarity: (cmd, cb) => { if (late) cb(late); } });
check("до согласия пусто", r.fields["Clarity-URL"], "");
late = { projectId: "xyo9afhexi", userId: "uLate", sessionId: "sLate", pageNum: 1 };
r.submit();
check("после submit — ссылка", r.fieldsNow()["Clarity-URL"], "https://clarity.microsoft.com/player/xyo9afhexi/uLate/sLate");

console.log("\n— 23. Calendly: utm_term из Clarity, ручная метка не перезаписывается");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clarity: fakeClarity });
check("utm_term", new URL(r.calendly).searchParams.get("utm_term"), "clarity.uMeta1.sMeta2");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clarity: fakeClarity,
          linkHref: "https://calendly.com/a-karpenko-futura/30min?utm_term=manual-tag" });
check("ручной utm_term остался", new URL(r.calendly).searchParams.get("utm_term"), "manual-tag");
r = run({ url: "https://www.futura.inc/?utm_source=tg&utm_term=kw-from-ads", referrer: "", store: {}, clarity: fakeClarity });
check("utm_term первого касания побеждает Clarity", new URL(r.calendly).searchParams.get("utm_term"), "kw-from-ads");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {} });
check("без Clarity utm_term не появляется", new URL(r.calendly).searchParams.get("utm_term"), null);

console.log("\n— 24. Calendly: при клике метка Clarity пересчитывается (сессия сменилась)");
let meta = { projectId: "xyo9afhexi", userId: "uA", sessionId: "sOld", pageNum: 1 };
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clarity: (cmd, cb) => cb(meta) });
check("при загрузке — старая сессия", new URL(r.calendly).searchParams.get("utm_term"), "clarity.uA.sOld");
meta = { projectId: "xyo9afhexi", userId: "uA", sessionId: "sNew", pageNum: 2 };
r.click();
check("после клика — новая сессия", new URL(r.link.getAttribute("href")).searchParams.get("utm_term"), "clarity.uA.sNew");

console.log("\n— 25. Нет согласия на аналитику: ни Clarity, ни Journey, ни utm_term, сохранённый путь стёрт");
clock = makeClock(T0);
const stale = JSON.stringify({ v: 1, visits: 1, hops: [{ u: "/old", h: "futura.inc", ti: "", at: new Date(T0 - MIN).toISOString(), s: 5 }] });
const ckies = `_clck=usr1abc|2|fx9; _clsk=ses2def|${T0 - MIN}|3|1|k`;
r = run({ url: "https://www.futura.inc/", referrer: "", store: { futura_journey: stale }, clock, clarity: fakeClarity, cookie: ckies, consent: false });
check("Clarity-URL пуст", r.fields["Clarity-URL"], "");
check("Journey пуст", r.fields["Journey"], "");
check("utm_term у Calendly нет", new URL(r.calendly).searchParams.get("utm_term"), null);
check("сохранённый путь стёрт", "futura_journey" in r.storage, false);
check("источник по-прежнему едет", r.fields["Source-UTM"], "direct");
r.submit();
check("после submit Journey всё ещё пуст", r.fieldsNow()["Journey"], "");
check("и в хранилище ничего не появилось", "futura_journey" in r.storage, false);
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: ckies, consent: false, brokenStorage: true });
check("без хранилища и без согласия скрипт не падает", r.fields["Journey"], "");

console.log("\n— 26. Согласие отозвано посреди страницы");
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/a", referrer: "", store: {}, clock, clarity: fakeClarity });
check("до отзыва: Clarity-URL есть", r.fields["Clarity-URL"] !== "", true);
check("до отзыва: utm_term есть", new URL(r.calendly).searchParams.get("utm_term"), "clarity.uMeta1.sMeta2");
clock.t += 20 * 1000;
r.setConsent(false);
r.submit();
check("Clarity-URL опустел", r.fieldsNow()["Clarity-URL"], "");
check("Journey опустел", r.fieldsNow()["Journey"], "");
check("путь стёрт из хранилища", "futura_journey" in r.storage, false);
r.click();
check("наша метка снята с ссылки", new URL(r.link.getAttribute("href")).searchParams.get("utm_term"), null);
clock.t += 5 * 1000;
r.pagehide();
check("pagehide ничего не пишет обратно", "futura_journey" in r.storage, false);

console.log("\n— 27. Согласие дали уже на странице: заявка несёт её переход");
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/a", referrer: "", store: {}, clock, title: "А", clarity: fakeClarity, consent: false });
check("до согласия пусто", r.fields["Journey"], "");
r.setConsent(true);
clock.t += 10 * 1000;
r.submit();
check("после согласия: переход записан", journey(r).hops.length, 1);
check("после согласия: Clarity-URL есть", r.fieldsNow()["Clarity-URL"] !== "", true);

console.log("\n— 28. Кука _clsk старше 30 минут — чужая сессия, ссылки нет; свежая — ссылка");
clock = makeClock(T0);
const clck = "_clck=usr1abc|2|fx9";
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `${clck}; _clsk=ses2def|${T0 - 31 * MIN}|3|1|k` });
check("31 минута назад — пусто", r.fields["Clarity-URL"], "");
check("и utm_term нет", new URL(r.calendly).searchParams.get("utm_term"), null);
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `${clck}; _clsk=ses2def|${T0 - 29 * MIN}|3|1|k` });
check("29 минут назад — ссылка", r.fields["Clarity-URL"], "https://clarity.microsoft.com/player/xyo9afhexi/usr1abc/ses2def");
check("utm_term из свежей куки", new URL(r.calendly).searchParams.get("utm_term"), "clarity.usr1abc.ses2def");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `${clck}; _clsk=ses2def` });
check("в куке нет времени — пусто", r.fields["Clarity-URL"], "");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `${clck}; _clsk=sesOld|${T0 - 99 * MIN}|3|1|k`, clarity: fakeClarity });
check("metadata отвечает — старая кука не мешает", r.fields["Clarity-URL"], "https://clarity.microsoft.com/player/xyo9afhexi/uMeta1/sMeta2");
r = run({ url: "https://www.futura.inc/", referrer: "", store: {}, clock, cookie: `${clck}; _clsk=ses_2def|${T0 - MIN}|3|1|k` });
check("id с подчёркиванием — не base36, пусто", r.fields["Clarity-URL"], "");

console.log("\n— 29. Сорок минут на одной странице и клик дальше — один визит");
clock = makeClock(T0);
r = run({ url: "https://www.futura.inc/ru/jurisdictions/oman", referrer: "", store: {}, clock });
clock.t += 40 * MIN;
r.pagehide(); // ушёл по ссылке: страница была видна все 40 минут
jstore = r.storage;
clock.t += 2 * 1000;
r = run({ url: "https://www.futura.inc/contacts", referrer: "", store: jstore, clock });
j = journey(r);
check("visits остался 1", j.visits, 1);
check("hops 2", j.hops.length, 2);
check("s первой страницы — 2400", j.hops[0].s, 2400);
clock.t += 31 * MIN;
r = run({ url: "https://www.futura.inc/", referrer: "", store: r.storage, clock });
check("а после 31 минуты без видимых страниц — второй визит", journey(r).visits, 2);

console.log("\n— 30. Переходы старше 90 дней отбрасываются");
clock = makeClock(T0);
const DAY = 24 * 60 * MIN;
const oldTrail = (daysAgo) => JSON.stringify({ v: 1, visits: 4, hops: [
  { u: "/a", h: "futura.inc", ti: "A", at: new Date(T0 - daysAgo * DAY).toISOString(), s: 30 },
  { u: "/b", h: "futura.inc", ti: "B", at: new Date(T0 - daysAgo * DAY + MIN).toISOString(), s: 30 } ] });
r = run({ url: "https://www.futura.inc/now", referrer: "", store: { futura_journey: oldTrail(91) }, clock });
j = journey(r);
check("остался только новый переход", j.hops.length, 1);
check("и это сегодняшняя страница", j.hops[0].u, "/now");
check("visits начался заново", j.visits, 1);
r = run({ url: "https://www.futura.inc/now", referrer: "", store: { futura_journey: oldTrail(89) }, clock });
j = journey(r);
check("89 дней — переходы живы", j.hops.length, 3);
check("visits продолжился", j.visits, 5);
r = run({ url: "https://www.futura.inc/now", referrer: "", store: { futura_journey: JSON.stringify({ v: 1, visits: 2, hops: [
  { u: "/old", h: "futura.inc", ti: "", at: new Date(T0 - 91 * DAY).toISOString(), s: 0 },
  { u: "/new", h: "futura.inc", ti: "", at: new Date(T0 - 2 * DAY).toISOString(), s: 0 } ] }) }, clock });
check("смесь: старый ушёл, свежий остался", journey(r).hops.map(h => h.u).join(), "/new,/now");

console.log(fails === 0 ? "\nВсе проверки прошли." : `\nПровалов: ${fails}`);
process.exit(fails ? 1 : 0);
