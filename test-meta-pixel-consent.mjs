// Стенд 1.4.0: пиксель поднимается только там, где реклама разрешена.
// Логику спасения подвисшего пикселя не трогаем — она та же, что в 1.3.0,
// и проверяется в test-meta-pixel-rescue.mjs.
import fs from "node:fs";
import { JSDOM } from "jsdom";

const CODE = fs.readFileSync(new URL("./meta-pixel-1.4.0.js", import.meta.url), "utf8");

function makeConsent({ advertising = false, chosen = false } = {}) {
  return {
    state: { advertising, chosen },
    hasChoice() { return this.state.chosen; },
    analyticsAllowed() { return true; },
    advertisingAllowed() { return this.state.advertising; },
    advertisingEpoch() { return 0; }
  };
}

function boot({ consent = null } = {}) {
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
    url: "https://www.futura.law/",
    runScripts: "outside-only",
    pretendToBeVisual: true
  });
  const { window } = dom;
  if (consent) window.FuturaConsent = consent;
  window.Webflow = [];
  window.eval(CODE);
  return { window, document: window.document, consent };
}

const pixelLoaded = (doc) => !!doc.getElementById("futura-meta-pixel-fallback");
const tracked = (win) => {
  const f = win.fbq;
  if (!f || !Array.isArray(f.queue)) return [];
  return f.queue.filter((a) => a[0] === "track").map((a) => a[1]);
};

let failures = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failures++; console.log(`✗ ${name}\n    получили: ${JSON.stringify(got)}\n    ожидали:  ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
}

/* ——— главная перемена против 1.3.0 ——— */
{
  const { window, document } = boot({ consent: makeConsent({ advertising: false, chosen: false }) });
  check("молчание больше не разрешение: выбора нет — пикселя нет", pixelLoaded(document), false);
  check("и fbq не создан", typeof window.fbq, "undefined");
  check("статус честно говорит, что не разрешено",
    window.FuturaMetaFallback.status().allowed, false);
}

{
  const { document } = boot({ consent: null });
  check("без движка согласия пиксель не поднимается", pixelLoaded(document), false);
}

{
  const { document } = boot({ consent: makeConsent({ advertising: false, chosen: true }) });
  check("явный отказ — тоже нет", pixelLoaded(document), false);
}

/* ——— разрешение ——— */
{
  const { window, document } = boot({ consent: makeConsent({ advertising: true, chosen: true }) });
  check("реклама разрешена — пиксель поднят", pixelLoaded(document), true);
  check("и PageView ушёл", tracked(window), ["PageView"]);
  check("версия 1.4.0", window.FuturaMetaFallback.version, "1.4.0");
}

{
  // Баннер в подвале разрешает рекламу позже, чем отработал скрипт в шапке.
  const consent = makeConsent({ advertising: false, chosen: false });
  const { window, document } = boot({ consent });
  check("сначала тишина", pixelLoaded(document), false);
  consent.state = { advertising: true, chosen: true };
  document.dispatchEvent(new window.CustomEvent("futura:consent", { detail: { advertising: true } }));
  check("после разрешения пиксель поднялся", pixelLoaded(document), true);
  check("PageView ушёл один раз", tracked(window), ["PageView"]);
}

{
  const consent = makeConsent({ advertising: true, chosen: true });
  const { window, document } = boot({ consent });
  check("стартовали", pixelLoaded(document), true);
  consent.state = { advertising: false, chosen: true };
  document.dispatchEvent(new window.CustomEvent("futura:consent", { detail: { advertising: false } }));
  check("после отзыва очередь событий вычищена", tracked(window), []);
  check("и статус это показывает", window.FuturaMetaFallback.status().active, false);
}

console.log(failures ? `\n${failures} проверок не прошли` : "\nВсе проверки прошли");
process.exit(failures ? 1 : 0);
