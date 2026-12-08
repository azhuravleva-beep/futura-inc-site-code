/**
 * umami-events.js 1.0.0 — действия посетителей как события Umami.
 *
 * Зачем. 08.12.2026 Алиса подключила Umami, чтобы видеть, что люди делают на
 * сайте после перехода из поиска (дашборд Никиты показывает всё до перехода:
 * показы, места, нейросети). Без событий Umami считает только просмотры,
 * и цели, воронки и атрибуция в нём пустые.
 *
 * Разметка в Designer не нужна: файл сам находит кнопки по адресам и классам.
 *
 * Заявки
 *   form_submit       подтверждённая отправка «Discuss the Task Form»
 *   webinar_register  подтверждённая регистрация на вебинар («Event Sign Up Form»)
 *   webinar_record    запрос записи прошедшего вебинара («Event Watch record Form»)
 *   calendly_click    клик по ссылке Calendly
 *   telegram_click    клик по t.me
 *   whatsapp_click    клик по wa.me / api.whatsapp.com
 *   email_click       клик по mailto
 *   email_copy        скопировал адрес почты мышкой
 *   phone_click       клик по tel:
 * Интерес
 *   cta_click         кнопка, ведущая к контактам или к форме на странице
 *   cases_click       «Наши кейсы» / «Our cases»
 *   read_75           долистал страницу до 75% (раз за просмотр, только длинные)
 *   site_search       поиск в каталоге услуг (что искали, после паузы в наборе)
 *   lang_switch       переключил язык
 *
 * У каждого события свойства: block (где стояла кнопка: header, menu, hero,
 * mid, sticky, form, footer, body), lang (ru/en). У кнопок ещё label — текст.
 * Адрес страницы и источник Umami добавляет сам.
 *
 * Форма считается по ответу нативного обработчика Webflow (response.code === 200),
 * а не по нажатию «Отправить» и не по блоку «Спасибо»: при ошибке Webflow тоже
 * отвечает двухсоткой. Тот же приём, что в meta-pixel и webinar-meta-events.
 *
 * Если Umami не загрузился (блокировщик), события ждут 5 секунд и пропадают.
 * Сайт от этого не ломается.
 */
(function (w, d) {
  "use strict";
  if (w.__futuraUmamiEvents) return;
  w.__futuraUmamiEvents = true;

  var SITE_ID = "69b915fc76acca0d89cbd22b";
  var FORMS = {
    "Discuss the Task Form": "form_submit",
    "Event Sign Up Form": "webinar_register",
    "Event Watch record Form": "webinar_record"
  };
  var RETRIES = 20, RETRY_MS = 250;
  var pending = [], attempts = 0, timer = null;
  var sentLog = {};

  function lang() {
    var l = (d.documentElement.getAttribute("lang") || "").toLowerCase();
    if (l.indexOf("ru") === 0) return "ru";
    if (/^\/ru(\/|$)/.test(w.location.pathname)) return "ru";
    return "en";
  }

  function ready() { return w.umami && typeof w.umami.track === "function"; }

  function flush() {
    if (!ready()) return retry();
    pending.splice(0).forEach(function (e) {
      try { w.umami.track(e[0], e[1]); } catch (err) { /* не роняем сайт */ }
    });
  }
  function retry() {
    if (timer) return;
    if (++attempts > RETRIES) { pending.length = 0; return; }
    timer = w.setTimeout(function () { timer = null; flush(); }, RETRY_MS);
  }

  /* Двойной клик и дребезг — одно действие: то же событие из того же блока
     в пределах двух секунд не повторяем. */
  function send(name, data) {
    data = data || {};
    data.lang = lang();
    var key = name + "|" + (data.block || "") + "|" + (data.label || "");
    var now = Date.now();
    if (sentLog[key] && now - sentLog[key] < 2000) return;
    sentLog[key] = now;
    pending.push([name, data]);
    flush();
  }

  function block(el) {
    var map = [
      [".navbar__mobile-cta, .w-nav-overlay, .navbar__dropdown-content", "menu"],
      [".navbar, nav, header", "header"],
      [".s-mobile-cta", "sticky"],
      [".s-midcta, .is-s-midcta", "mid"],
      [".s-hero", "hero"],
      ["form, .w-form, .dark-frame-form, .services__form-grid", "form"],
      ["footer, .footer", "footer"]
    ];
    for (var i = 0; i < map.length; i++) {
      if (el.closest(map[i][0])) return map[i][1];
    }
    return "body";
  }

  function label(el) {
    return String(el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
  }

  /* ---------- клики ---------- */
  function classify(a) {
    var href = a.getAttribute("href") || "";
    if (/^mailto:/i.test(href)) return "email_click";
    if (/^tel:/i.test(href)) return "phone_click";
    if (/calendly\.com/i.test(href)) return "calendly_click";
    if (/(^|\/\/)(www\.)?t\.me\//i.test(href)) return "telegram_click";
    if (/wa\.me\/|api\.whatsapp\.com/i.test(href)) return "whatsapp_click";
    if (a.closest(".w-locales-item, .w-locales-list")) return "lang_switch";
    if (/кейс|cases/i.test(label(a)) && /^#/.test(href)) return "cases_click";
    if (/^(\/ru)?\/contacts\/?(\?|#|$)/.test(href) || /^#wf-form-/.test(href)) return "cta_click";
    if (a.closest(".s-midcta, .s-mobile-cta")) return "cta_click";
    return null;
  }

  d.addEventListener("click", function (event) {
    try {
      var t = event.target;
      if (!t || typeof t.closest !== "function") return;
      var a = t.closest("a[href]");
      if (!a) return;
      var name = classify(a);
      if (!name) return;
      var data = { block: block(a) };
      if (name === "lang_switch") {
        data.to = /\/ru(\/|$)/.test(a.getAttribute("href") || "") ? "ru" : "en";
        if (data.to === lang()) return; /* нажал на текущий язык */
      } else {
        data.label = label(a);
      }
      send(name, data);
    } catch (err) { /* не роняем сайт */ }
  }, true);

  /* ---------- копирование почты ---------- */
  d.addEventListener("copy", function () {
    try {
      var sel = String(w.getSelection ? w.getSelection() : "");
      if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(sel)) send("email_copy", { block: "body" });
    } catch (err) { /* ничего */ }
  }, true);

  /* ---------- дочитывание ---------- */
  var readSent = false;
  function onScroll() {
    if (readSent) return;
    var docH = Math.max(d.documentElement.scrollHeight, d.body ? d.body.scrollHeight : 0);
    var vh = w.innerHeight || d.documentElement.clientHeight;
    if (!docH || !vh || docH < vh * 1.5) return; /* короткая страница — нечего дочитывать */
    var seen = (w.pageYOffset || d.documentElement.scrollTop || 0) + vh;
    if (seen / docH >= 0.75) {
      readSent = true;
      send("read_75", { block: "body" });
      w.removeEventListener("scroll", onScroll);
    }
  }
  w.addEventListener("scroll", onScroll, { passive: true });

  /* ---------- поиск по каталогу ---------- */
  var searchTimer = null, lastQuery = "";
  d.addEventListener("input", function (event) {
    var t = event.target;
    if (!t || typeof t.matches !== "function") return;
    if (!t.matches('input[data-filter-element="search"], input.is-search')) return;
    if (searchTimer) w.clearTimeout(searchTimer);
    searchTimer = w.setTimeout(function () {
      var q = String(t.value || "").trim().toLowerCase().slice(0, 50);
      if (q.length < 3 || q === lastQuery) return;
      lastQuery = q;
      send("site_search", { block: "body", query: q });
    }, 1500);
  }, true);

  /* ---------- формы: по ответу Webflow ---------- */
  var formsInstalled = false;
  function installForms() {
    var $ = w.jQuery;
    if (formsInstalled || !$ || typeof $.ajaxPrefilter !== "function") return;
    if ($.__futuraUmamiForms) return;
    $.__futuraUmamiForms = true;
    formsInstalled = true;
    var observed = new WeakSet();

    $.ajaxPrefilter("json", function (options, originalOptions, request) {
      try {
        var endpoint = new URL(options.url, w.location.href);
        var payload = originalOptions.data;
        if (
          (endpoint.host !== "webflow.com" && endpoint.host !== "formdata.webflow.com") ||
          endpoint.pathname !== "/api/v1/form/" + SITE_ID ||
          String(options.type || "").toUpperCase() !== "POST" ||
          !payload || typeof payload !== "object" || payload.test ||
          !FORMS[payload.name] ||
          observed.has(request)
        ) return;
        observed.add(request);
        var name = FORMS[payload.name];
        var done = false;
        /* Страницу, с которой отправили, Umami знает сам по адресу. */
        request.done(function (response) {
          if (done || !response || response.code !== 200) return;
          done = true;
          send(name, { block: "form" });
        });
      } catch (err) { /* поменяется контракт Webflow — просто не считаем */ }
    });
  }

  installForms();
  if (d.readyState === "loading") {
    d.addEventListener("DOMContentLoaded", installForms, { once: true });
  }
  w.Webflow = w.Webflow || [];
  w.Webflow.push(installForms);

  w.FuturaUmamiEvents = {
    version: "1.0.0",
    status: function () {
      return { umami: ready(), forms: formsInstalled, queued: pending.length, read75: readSent };
    }
  };
})(window, document);
