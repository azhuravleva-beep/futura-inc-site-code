// Стенд гейта видео: Kinescope не грузится у европейца без согласия.
import fs from "node:fs";
import { JSDOM } from "jsdom";

const GEO = fs.readFileSync(new URL("./futura-geo-1.0.0.js", import.meta.url), "utf8");
const CODE = fs.readFileSync(new URL("./kinescope-consent-1.0.0.js", import.meta.url), "utf8");

// Разметка как на живой главной: iframe спрятан в <noscript>.
// В браузере с включённым JS содержимое <noscript> — это ТЕКСТ, а не элементы;
// jsdom разбирает его как разметку, поэтому в стенде экранируем вручную,
// иначе стенд проверял бы не то, что происходит у посетителя.
const raw = (html) => html.replace(/</g, "&lt;").replace(/>/g, "&gt;");
const VIDEO = (id, src = `https://kinescope.io/embed/${id}`, extra = "") => `<div class="h-industries__dropdown-video w-embed w-iframe">
  <div style="position:relative;padding-top:100%;">
    <noscript data-fd-kinescope="viewport-v2">${raw(`<iframe src="${src}" loading="lazy" ${extra}></iframe>`)}</noscript>
  </div></div>`;

const PAGE = `<!doctype html><html><head></head><body>${VIDEO("aaa111")}${VIDEO("bbb222")}</body></html>`;

function domReady(window) {
  if (window.document.readyState !== "loading") return Promise.resolve();
  return new Promise((r) => window.addEventListener("DOMContentLoaded", r, { once: true }));
}

async function boot({ inEurope = true, embedded = null, page = PAGE } = {}) {
  const dom = new JSDOM(page, { url: "https://www.futura.law/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  await domReady(window);
  if (embedded !== null) window.localStorage.setItem("futura_consent_embedded", embedded);
  window.eval(GEO);
  window.FuturaGeo._override(inEurope);
  window.eval(CODE);
  return { window, document: window.document };
}

const frames = (doc) => [...doc.querySelectorAll("iframe")].map((f) => f.getAttribute("src"));
const gates = (doc) => doc.querySelectorAll(".fd-video-gate").length;

let failures = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failures++; console.log(`✗ ${name}\n    получили: ${JSON.stringify(got)}\n    ожидали:  ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
}

/* ——— европеец без согласия ——— */
{
  const { window, document } = await boot({ inEurope: true });
  check("штатный загрузчик обезврежен", window.__fdKinescopeViewportV2, true);
  check("ни одного iframe не вставлено", frames(document), []);
  check("на каждом видео заглушка", gates(document), 2);
  check("заглушка объясняет, почему", document.querySelector(".fd-video-gate p").textContent.includes("Kinescope"), true);
}

{
  const { window, document } = await boot({ inEurope: true });
  document.querySelector(".fd-video-gate button").click();
  check("после «показать видео» поднялись оба плеера",
    frames(document), ["https://kinescope.io/embed/aaa111", "https://kinescope.io/embed/bbb222"]);
  check("заглушек не осталось", gates(document), 0);
  check("выбор записан", window.localStorage.getItem("futura_consent_embedded"), "1");
}

{
  const { window, document } = await boot({ inEurope: true });
  let opened = 0;
  document.addEventListener("futura:consent-open", () => { opened++; });
  document.querySelector(".fd-video-gate a").click();
  check("ссылка открывает настройки cookie", opened, 1);
  check("и сама по себе видео не включает", frames(document), []);
  void window;
}

/* ——— европеец, который уже разрешил ——— */
{
  const { window, document } = await boot({ inEurope: true, embedded: "1" });
  check("флаг загрузчика не трогаем", window.__fdKinescopeViewportV2, undefined);
  check("заглушек нет", gates(document), 0);
  check("видео отдаём штатному загрузчику", frames(document), []);
}

/* ——— все остальные страны ——— */
{
  const { window, document } = await boot({ inEurope: false });
  check("за пределами ЕЭЗ не вмешиваемся", window.__fdKinescopeViewportV2, undefined);
  check("и заглушек не рисуем", gates(document), 0);
}

/* ——— безопасность подмены ——— */
{
  const bad = `<!doctype html><html><body>${VIDEO("x", "https://evil.example/embed/x")}</body></html>`;
  const { document } = await boot({ inEurope: true, page: bad });
  document.querySelector(".fd-video-gate button").click();
  check("чужой адрес не вставляем", frames(document), []);
}

{
  const withHandler = `<!doctype html><html><body>${VIDEO("x", "https://kinescope.io/embed/x", 'onload="alert(1)"')}</body></html>`;
  const { document } = await boot({ inEurope: true, page: withHandler });
  document.querySelector(".fd-video-gate button").click();
  check("iframe с обработчиком on* не вставляем", frames(document), []);
}

/* ——— событие от баннера ——— */
{
  const { window, document } = await boot({ inEurope: true });
  document.dispatchEvent(new window.CustomEvent("futura:embedded", { detail: { allowed: true } }));
  check("разрешение из настроек поднимает видео", frames(document).length, 2);
}

console.log(failures ? `\n${failures} проверок не прошли` : "\nВсе проверки прошли");
process.exit(failures ? 1 : 0);
