// Стенд баннера 3.0.0: что видит европеец, что видит все остальные.
import fs from "node:fs";
import { JSDOM } from "jsdom";

const GEO = fs.readFileSync(new URL("./futura-geo-1.0.0.js", import.meta.url), "utf8");
const CODE = fs.readFileSync(new URL("./cookie-banner-3.0.0.js", import.meta.url), "utf8");

const PAGE = `<!doctype html><html><head></head><body>
  <footer><a href="/privacy-policy" class="pp-link w-inline-block w--current"><div class="text-size-xs">Privacy Policy</div></a></footer>
</body></html>`;

function makeConsent({ analytics = false, advertising = false, chosen = false, persists = true } = {}) {
  const calls = [];
  return {
    calls,
    state: { analytics, advertising, chosen },
    hasChoice() { return this.state.chosen; },
    analyticsAllowed() { return this.state.analytics; },
    advertisingAllowed() { return this.state.advertising; },
    advertisingEpoch() { return 0; },
    setPreferences(a, m) {
      calls.push({ analytics: a, advertising: m });
      if (!persists) return false;
      this.state = { analytics: a, advertising: m, chosen: true };
      return true;
    }
  };
}

function domReady(window) {
  if (window.document.readyState !== "loading") return Promise.resolve();
  return new Promise((r) => window.addEventListener("DOMContentLoaded", r, { once: true }));
}

async function boot({ path = "/", consent = makeConsent(), inEurope = true, storage = {} } = {}) {
  const dom = new JSDOM(PAGE, { url: "https://www.futura.law" + path, runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  await domReady(window);
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);

  const embedded = [];
  window.document.addEventListener("futura:embedded", (e) => embedded.push(e.detail.allowed));

  window.eval(GEO);
  window.FuturaGeo._override(inEurope);
  if (consent) window.FuturaConsent = consent;
  window.eval(CODE);
  return { window, document: window.document, consent, embedded };
}

const q = (doc, sel) => doc.querySelector(sel);
const visible = (n) => !!n && n.hidden === false;
const labels = (doc, sel) => [...doc.querySelectorAll(sel)].map((b) => b.textContent.trim());

let failures = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failures++; console.log(`✗ ${name}\n    получили: ${JSON.stringify(got)}\n    ожидали:  ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
}

/* ——— определение географии ——— */
{
  const dom = new JSDOM("<body></body>", { url: "https://www.futura.law/", runScripts: "outside-only" });
  dom.window.eval(GEO);
  check("модуль географии поднялся", typeof dom.window.FuturaGeo.needsConsent, "function");
  check("пояс прочитан", typeof dom.window.FuturaGeo.timeZone, "string");
}

/* ——— европеец ——— */
{
  const { document, consent } = await boot({ inEurope: true });
  check("европейцу показываем баннер", visible(q(document, "#fd-cookie")), true);
  check("уведомления при этом нет", q(document, "#fd-notice").hidden, true);
  check("ничего не разрешаем сами", consent.calls, []);
  check("на первом экране две кнопки", labels(document, "#fd-cookie .fd-btn"), ["Accept", "Necessary only"]);
}

{
  const { document, consent, embedded } = await boot({ inEurope: true });
  q(document, "#fd-cookie .fd-btn").click();
  check("«Принять» разрешает аналитику и рекламу", consent.calls, [{ analytics: true, advertising: true }]);
  check("и видео тоже", embedded, [true]);
}

{
  const { document, consent, embedded } = await boot({ inEurope: true });
  document.querySelectorAll("#fd-cookie .fd-btn")[1].click();
  check("«Только необходимые» снимает всё", consent.calls, [{ analytics: false, advertising: false }]);
  check("видео запрещено", embedded, [false]);
}

/* ——— все остальные ——— */
{
  const { document, consent, embedded } = await boot({ inEurope: false });
  check("баннера нет", q(document, "#fd-cookie").hidden, true);
  check("вместо него уведомление", visible(q(document, "#fd-notice")), true);
  check("счётчики включены сразу", consent.calls, [{ analytics: true, advertising: true }]);
  check("видео разрешено", embedded, [true]);
  check("в уведомлении кнопка и ссылка на настройки",
    [labels(document, "#fd-notice .fd-btn"), labels(document, "#fd-notice .fd-more")],
    [["Got it"], ["Cookie settings"]]);
}

{
  // Отказ не должен перебиваться автоматическим разрешением на следующей странице.
  const consent = makeConsent({ analytics: false, advertising: false, chosen: true });
  const { document } = await boot({ inEurope: false, consent });
  check("прежний отказ уважаем", consent.calls, []);
  check("и уведомление не показываем", q(document, "#fd-notice").hidden, true);
}

{
  const { document } = await boot({ inEurope: false, storage: { futura_notice_seen: "1" } });
  check("уведомление показываем один раз", q(document, "#fd-notice").hidden, true);
}

{
  const { document, window } = await boot({ inEurope: false });
  const n = q(document, "#fd-notice");
  q(document, "#fd-notice .fd-btn").click();
  check("«Понятно» прячет уведомление", n.hidden, true);
  check("и запоминает это", window.localStorage.getItem("futura_notice_seen"), "1");
}

/* ——— настройки ——— */
{
  const { document, consent, embedded } = await boot({ inEurope: true });
  q(document, "#fd-cookie .fd-more").click();
  const panel = q(document, "#fd-cookie-panel");
  check("настройки открылись", visible(panel), true);
  check("четыре группы", document.querySelectorAll("#fd-cookie-panel .fd-row").length, 4);
  check("галочек три — необходимые без галочки", document.querySelectorAll("#fd-cookie-panel input").length, 3);

  const [a, ads, emb] = document.querySelectorAll("#fd-cookie-panel input");
  a.checked = true; ads.checked = false; emb.checked = true;
  document.querySelectorAll("#fd-cookie-panel .fd-btn")[0].click();
  check("сохраняем ровно отмеченное", consent.calls, [{ analytics: true, advertising: false }]);
  check("и выбор по видео отдельно", embedded, [true]);
}

{
  const { document } = await boot({ inEurope: true });
  q(document, "#fd-cookie .fd-more").click();
  const list = q(document, "#fd-cookie-panel .fd-list");
  check("список cookie сначала свёрнут", list.hidden, true);
  const toggle = [...document.querySelectorAll("#fd-cookie-panel .fd-more")][0];
  toggle.click();
  check("по кнопке разворачивается", list.hidden, false);
  check("в нём четыре группы", document.querySelectorAll("#fd-cookie-panel .fd-list h3").length, 4);
  check("и есть строки с именами cookie",
    document.querySelectorAll("#fd-cookie-panel .fd-list td").length > 10, true);
  check("сроки совпадают с политикой: реклама до 90 дней",
    q(document, "#fd-cookie-panel .fd-list").textContent.includes("up to 90 days"), true);
}

/* ——— старая панель и подвал ——— */
{
  const { document } = await boot({ inEurope: false });
  check("старую панель прячем",
    q(document, "#fd-cookie-style").textContent.includes("#futura-consent,#futura-cookie-settings{display:none!important}"), true);
  check("ссылка в подвале есть", q(document, "#fd-cookie-link").textContent.trim(), "Cookie settings");
}

{
  const { document } = await boot({ inEurope: true, consent: null });
  check("без движка согласия ничего не показываем", q(document, "#fd-cookie"), null);
}

/* ——— русская локаль ——— */
{
  const { document } = await boot({ path: "/ru/privacy-policy", inEurope: false });
  check("уведомление по-русски", q(document, "#fd-notice .fd-text").textContent.trim().startsWith("Мы используем cookie"), true);
}

console.log(failures ? `\n${failures} проверок не прошли` : "\nВсе проверки прошли");
process.exit(failures ? 1 : 0);
