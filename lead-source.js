/**
 * lead-source.js — источник лида едет вместе с заявкой.
 *
 * Зачем. Заявка приходит в лид-машину без источника: в реестре колонки
 * utm_source / page_url / referrer пустые, и в чате «Источник: —».
 * Аналитика тут не помогает — её режут блокировщики, а возвратный визит
 * маскирует первый источник под «прямой заход». Поэтому источник кладём
 * в саму форму скрытыми полями: он доедет, даже если счётчиков нет вовсе.
 *
 * Имена полей заданы не нами — их читает Normalize в lead-intake:
 *   Source-Page      → колонка page_url
 *   Source-UTM       → колонка utm_source
 *   Source-Referrer  → колонка referrer
 *   Source-Landing   → в заметки карточки Asana (triage_decision)
 * Остальные поля оседают в raw_json и видны при разборе лида.
 *
 * Запись на звонок — тоже заявка, но формы у неё нет: человек уходит на
 * calendly.com, и единственное, что доедет оттуда до лид-машины, — метки
 * в адресе самой ссылки. Calendly кладёт их в `tracking` брони, дверь
 * `calendly` перекладывает `utm_source` в ту же колонку реестра, что и формы.
 * Поэтому метки дописываются прямо в href кнопок «Calendly» (см. tagLink).
 *
 * Заодно с формой едут два поля для карточки лида в чате:
 *   Clarity-URL → точная ссылка на запись сессии в Microsoft Clarity
 *                 (пусто, если Clarity не запускался: нет согласия, блокировщик);
 *   Journey     → JSON с путём по страницам до заявки (см. recordHop):
 *                 {"v":1,"visits":N,"hops":[{"u","h","ti","at","s"}]}.
 * Ту же сессию Clarity кладём в utm_term ссылок на Calendly: `clarity.<user>.<session>`.
 * Id Clarity и путь по страницам — только при согласии на аналитику
 * (window.FuturaConsent.analyticsAllowed()); без согласия поля пустые,
 * а уже сохранённый путь стирается.
 *
 * Подключение — одной строкой в Webflow, Site settings → Custom code →
 * Footer code, на каждом сайте:
 *   <script src="https://cdn.jsdelivr.net/gh/azhuravleva-beep/futura-inc-site-code@main/lead-source.js"></script>
 *
 * После правки сбросить кэш:
 *   https://purge.jsdelivr.net/gh/azhuravleva-beep/futura-inc-site-code@main/lead-source.js
 */
(function () {
  "use strict";

  var STORE = "futura_first_touch";
  var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

  /** localStorage падает в приватном окне и при запрете куки — везде через try. */
  function readStore() {
    try {
      var raw = window.localStorage.getItem(STORE);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeStore(value) {
    try {
      window.localStorage.setItem(STORE, JSON.stringify(value));
    } catch (e) {
      /* приватное окно — переживём, останется last-touch */
    }
  }

  function params() {
    try {
      return new URLSearchParams(window.location.search);
    } catch (e) {
      return new URLSearchParams("");
    }
  }

  /** Реферер считается внешним, только если хост не из семьи Futura. */
  function externalReferrer() {
    var ref = document.referrer || "";
    if (!ref) return "";
    try {
      var host = new URL(ref).hostname.replace(/^www\./, "");
      if (/(^|\.)futura\.(inc|law|ae)$/.test(host)) return "";
      if (/(^|\.)futuracrypto\.io$/.test(host)) return "";
      if (/(^|\.)futuradigital\.ae$/.test(host)) return "";
      return ref;
    } catch (e) {
      return "";
    }
  }

  /**
   * Первое касание записывается один раз и больше не трогается.
   * Именно оно отвечает на вопрос «откуда человек узнал», а последний визит
   * почти всегда «прямой заход» и врёт.
   */
  function firstTouch() {
    var stored = readStore();
    if (stored && stored.at) return stored;

    var p = params();
    var utm = {};
    UTM_KEYS.forEach(function (k) {
      var v = p.get(k);
      if (v) utm[k] = v;
    });

    // ysclid — метка перехода из выдачи Яндекса, gclid — из Google Ads.
    var hint = "";
    if (p.get("ysclid")) hint = "yandex-search";
    else if (p.get("gclid")) hint = "google-ads";
    else if (p.get("fbclid")) hint = "facebook";

    var touch = {
      at: new Date().toISOString(),
      page: window.location.href,
      // Посадочная страница в том же виде, что писал прежний скрипт:
      // машина переносит Source-Landing в заметки карточки Asana.
      landing: window.location.pathname + window.location.search,
      referrer: externalReferrer(),
      hint: hint,
      utm: utm
    };
    writeStore(touch);
    return touch;
  }

  /** Короткая подпись источника — то, что человек увидит в чате лидов. */
  function sourceLabel(touch) {
    if (touch.utm && touch.utm.utm_source) {
      var parts = [touch.utm.utm_source];
      if (touch.utm.utm_medium) parts.push(touch.utm.utm_medium);
      if (touch.utm.utm_campaign) parts.push(touch.utm.utm_campaign);
      return parts.join(" / ");
    }
    if (touch.hint) return touch.hint;
    if (touch.referrer) {
      try {
        return new URL(touch.referrer).hostname.replace(/^www\./, "");
      } catch (e) {
        return touch.referrer;
      }
    }
    return "direct";
  }

  // --- Clarity: какая сессия записи принадлежит этому человеку -------------

  var CLARITY_PROJECT = "xyo9afhexi";
  var ID_RE = /^[A-Za-z0-9]+$/; // id Clarity — base36
  var CLARITY_SESSION_MS = 30 * 60 * 1000; // Setting.SessionTimeout в clarity-js
  var clarityMeta = null;

  /** Id Clarity и путь по страницам — персональные данные: только при согласии на аналитику. */
  function analyticsAllowed() {
    try {
      return !!(window.FuturaConsent && window.FuturaConsent.analyticsAllowed());
    } catch (e) {
      return false;
    }
  }

  /**
   * Спрашиваем у Clarity id пользователя и сессии. Сигнатура проверена по
   * исходникам clarity-js: metadata(cb, wait = true, recall = false):
   * cb получает {projectId, userId, sessionId, pageNum}. wait=false — отвечать
   * сразу, не дожидаясь «апгрейда» сессии. Пока Clarity не загрузился, заглушка
   * window.clarity складывает вызов в очередь, а когда загрузится — отвечает.
   */
  function askClarity() {
    try {
      if (!analyticsAllowed()) {
        clarityMeta = null;
        return;
      }
      if (typeof window.clarity !== "function") return;
      window.clarity(
        "metadata",
        function (d) {
          if (d && ID_RE.test(d.userId || "") && ID_RE.test(d.sessionId || "")) clarityMeta = d;
        },
        false
      );
    } catch (e) {
      /* Clarity сломан или заблокирован — останется путь через куки */
    }
  }

  function readCookie(name) {
    try {
      var parts = String(document.cookie || "").split(";");
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i].replace(/^\s+/, "");
        if (p.indexOf(name + "=") === 0) return p.slice(name.length + 1);
      }
    } catch (e) {
      /* куки недоступны */
    }
    return "";
  }

  /** Части куки Clarity. Разделитель — `^` (новые версии) или `|` (старые), возможно в %-кодировке. */
  function cookieParts(name) {
    return readCookie(name).split(/\||\^|%7C|%5E/i);
  }

  /**
   * Сессия из куки `_clsk` = [sessionId, ts(мс, последняя активность), pageNum, ...].
   * Clarity сам считает сессию закончившейся через 30 минут без активности,
   * поэтому старая кука — это чужая запись, ссылку на неё не даём.
   */
  function freshSessionCookie() {
    var parts = cookieParts("_clsk");
    var age = Date.now() - Number(parts[1]);
    return age >= 0 && age <= CLARITY_SESSION_MS ? parts[0] : "";
  }

  /** {p, u, s} или null, если нет согласия или Clarity не запускался. */
  function clarityIds() {
    if (!analyticsAllowed()) return null;
    var u = clarityMeta && clarityMeta.userId;
    var s = clarityMeta && clarityMeta.sessionId;
    var p = clarityMeta && clarityMeta.projectId;
    if (!u || !s) {
      u = cookieParts("_clck")[0];
      s = freshSessionCookie();
      p = "";
    }
    if (!ID_RE.test(u || "") || !ID_RE.test(s || "")) return null;
    return { p: ID_RE.test(p || "") ? p : CLARITY_PROJECT, u: u, s: s };
  }

  function clarityUrl() {
    var ids = clarityIds();
    return ids ? "https://clarity.microsoft.com/player/" + ids.p + "/" + ids.u + "/" + ids.s : "";
  }

  // --- Journey: какие страницы человек прочитал до заявки -------------------

  var JOURNEY = "futura_journey";
  var VISIT_GAP = 30 * 60 * 1000; // новый визит — после 30 минут, когда ни одна страница не была видна
  var JOURNEY_TTL = 90 * 24 * 60 * 60 * 1000; // переходы старше 90 дней не читаем
  var MAX_HOPS = 15;
  var MAX_JSON = 3000;
  var journeyMem = null; // запасной экземпляр на случай, когда localStorage недоступен
  var curAt = ""; // `at` страницы, к которой относится счётчик видимого времени
  var visStart = null; // когда страница стала видимой (мс), null — сейчас скрыта

  function readJourney() {
    var j = null;
    try {
      var raw = window.localStorage.getItem(JOURNEY);
      j = raw ? JSON.parse(raw) : null;
    } catch (e) {
      j = null;
    }
    if (!j || j.v !== 1 || !Array.isArray(j.hops)) j = journeyMem;
    if (!j || j.v !== 1 || !Array.isArray(j.hops)) return { v: 1, visits: 0, hops: [] };
    // Просроченные переходы отбрасываем при чтении; нет живых — счёт визитов с нуля.
    var cutoff = Date.now() - JOURNEY_TTL;
    j.hops = j.hops.filter(function (h) {
      return h && Date.parse(h.at) >= cutoff; // NaN даёт false — битая запись тоже уходит
    });
    if (!j.hops.length) j.visits = 0;
    return j;
  }

  /** Без согласия путь не ведём и не храним: стираем и сохранённое, и копию в памяти. */
  function journeyAllowed() {
    if (analyticsAllowed()) return true;
    journeyMem = null;
    curAt = "";
    visStart = null;
    try {
      window.localStorage.removeItem(JOURNEY);
    } catch (e) {
      /* хранилище недоступно — хранить там и нечего */
    }
    return false;
  }

  /** Не больше 15 переходов и 3000 знаков: лишнее отрезаем с головы, свежее остаётся. */
  function serializeJourney(j) {
    while (j.hops.length > MAX_HOPS) j.hops.shift();
    var s = JSON.stringify(j);
    while (s.length > MAX_JSON && j.hops.length) {
      j.hops.shift();
      s = JSON.stringify(j);
    }
    return s;
  }

  function writeJourney(j) {
    var s = serializeJourney(j);
    journeyMem = j;
    try {
      window.localStorage.setItem(JOURNEY, s);
    } catch (e) {
      /* приватное окно — переживём, останется копия в памяти до смены страницы */
    }
    return s;
  }

  /** Записывает открытую страницу. Путь без query: в адресе бывают email и телефон. */
  function recordHop() {
    if (!journeyAllowed()) return;
    var now = Date.now();
    var j = readJourney();
    var last = j.hops[j.hops.length - 1];
    var u = window.location.pathname;
    var h = String(window.location.hostname || "").replace(/^www\./, "");
    // Паузу меряем от конца последнего чтения (открыли + видимые секунды), а не от
    // открытия: сорок минут на одной странице и клик дальше — всё ещё один визит.
    var lastEnd = last ? Date.parse(last.at) + (last.s || 0) * 1000 : NaN;

    if (!j.visits) j.visits = 1;
    else if (last && now - lastEnd > VISIT_GAP) j.visits++;

    if (last && last.u === u && last.h === h && now - lastEnd <= VISIT_GAP) {
      curAt = last.at; // перезагрузка той же страницы — новый переход не нужен
    } else {
      curAt = new Date(now).toISOString();
      j.hops.push({ u: u.slice(0, 200), h: h, ti: String(document.title || "").slice(0, 80), at: curAt, s: 0 });
    }
    writeJourney(j);
    visStart = document.visibilityState === "hidden" ? null : now;
  }

  /** Докладывает в запись текущей страницы секунды, пока она была видна. */
  function tickVisible() {
    if (!journeyAllowed() || visStart === null || !curAt) return;
    var now = Date.now();
    var sec = Math.floor((now - visStart) / 1000);
    if (sec <= 0) return;
    visStart = now;
    var j = readJourney();
    for (var i = j.hops.length - 1; i >= 0; i--) {
      if (j.hops[i].at === curAt) {
        j.hops[i].s = (j.hops[i].s || 0) + sec;
        writeJourney(j);
        return;
      }
    }
  }

  function trackVisibility() {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        tickVisible();
        visStart = null;
      } else if (visStart === null) {
        visStart = Date.now();
      }
    });
    if (window.addEventListener) {
      window.addEventListener("pagehide", function () {
        tickVisible();
        visStart = null;
      });
    }
  }

  // --- ссылки на Calendly ---------------------------------------------------

  /** Хост ссылки — сам calendly.com или его поддомен. */
  var CALENDLY_HOST_RE = /(^|\.)calendly\.com$/i;

  /**
   * Дописывает в ссылку на Calendly метки источника.
   *
   * Метку, проставленную руками (ссылка из рассылки, аутрича или подписи),
   * не трогаем: она точнее нашей догадки.
   */
  function tagLink(link, touch) {
    if (!link || !link.getAttribute) return;
    var href = link.getAttribute("href") || "";
    if (href.indexOf("calendly.com") < 0) return;

    var url;
    try {
      url = new URL(href, window.location.href);
    } catch (e) {
      return;
    }
    if (!CALENDLY_HOST_RE.test(url.hostname)) return;

    function set(key, value) {
      if (!value) return;
      if (url.searchParams.get(key)) return;
      url.searchParams.set(key, value);
    }

    // Та же подпись, что уходит в формы, — чтобы колонка источника в реестре
    // читалась одинаково для заявки с сайта и для брони.
    set("utm_source", sourceLabel(touch));
    set("utm_medium", (touch.utm && touch.utm.utm_medium) || "site");
    set("utm_campaign", touch.utm && touch.utm.utm_campaign);
    // У брони нет поля Source-Page, а знать, с какой страницы пошли на звонок,
    // нужно ровно так же — кладём путь страницы в utm_content.
    set("utm_content", window.location.pathname);
    // Сессия Clarity — только если нет ни ручной метки, ни метки первого касания.
    // Свою же прежнюю метку (сессия могла смениться) пересчитываем при каждом вызове.
    var ids = clarityIds();
    var term = (touch.utm && touch.utm.utm_term) || (ids ? "clarity." + ids.u + "." + ids.s : "");
    // Своя прежняя метка устарела или согласие отозвано — снимаем её и ставим заново, если есть чем.
    if (/^clarity\.[A-Za-z0-9]+\.[A-Za-z0-9]+$/.test(url.searchParams.get("utm_term") || "")) {
      url.searchParams.delete("utm_term");
    }
    set("utm_term", term);

    link.setAttribute("href", url.toString());
  }

  function tagLinks(touch) {
    var links = document.querySelectorAll('a[href*="calendly.com"]');
    for (var i = 0; i < links.length; i++) tagLink(links[i], touch);
  }

  function setField(form, name, value) {
    var field = form.querySelector('input[name="' + name + '"]');
    if (!field) {
      field = document.createElement("input");
      field.type = "hidden";
      field.name = name;
      form.appendChild(field);
    }
    field.value = value == null ? "" : String(value);
  }

  function fill(form, touch) {
    if (!form || form.tagName !== "FORM") return;

    setField(form, "Source-Page", window.location.href);
    setField(form, "Source-UTM", sourceLabel(touch));
    // Только внешний реферер: переход с futura.law на futura.inc — не источник,
    // и колонка referrer в реестре не должна выдавать его за источник.
    // Когда внешнего реферера нет, пишем это словами, а не пустотой: пустая
    // ячейка читается как «не сработало», «прямой заход» — как факт.
    setField(form, "Source-Referrer", touch.referrer || externalReferrer() || "прямой заход");

    // Посадочная первого визита — её читает сборка карточки в Asana.
    setField(form, "Source-Landing", touch.landing || (window.location.pathname + window.location.search));

    // Для карточки лида в чате: запись сессии и путь по страницам.
    setField(form, "Clarity-URL", clarityUrl());
    setField(form, "Journey", journeyAllowed() ? serializeJourney(readJourney()) : "");

    // Ниже — в raw_json, для разбора руками.
    setField(form, "Source-First-At", touch.at || "");
    setField(form, "Source-First-Page", touch.page || "");
    setField(form, "Source-Last-Referrer", externalReferrer());
    UTM_KEYS.forEach(function (k) {
      if (touch.utm && touch.utm[k]) setField(form, k, touch.utm[k]);
    });
  }

  function fillAll() {
    var touch = firstTouch();
    var forms = document.querySelectorAll("form");
    for (var i = 0; i < forms.length; i++) fill(forms[i], touch);
    tagLinks(touch);
  }

  function start() {
    askClarity();
    recordHop();
    trackVisibility();
    fillAll();

    // Формы внутри попапов и CMS-списков появляются позже — добираем их.
    if (window.MutationObserver) {
      var pending = null;
      var observer = new MutationObserver(function () {
        if (pending) return;
        pending = window.setTimeout(function () {
          pending = null;
          fillAll();
        }, 300);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    // Последний штрих перед отправкой: адрес страницы мог смениться на SPA-переходе.
    document.addEventListener(
      "submit",
      function (e) {
        if (e.target && e.target.tagName === "FORM") {
          askClarity();
          // Согласие могли дать уже на этой странице: тогда её переход ещё не записан.
          if (!curAt) recordHop();
          tickVisible(); // секунды текущей страницы должны попасть в заявку
          fill(e.target, firstTouch());
        }
      },
      true
    );

    // То же для брони: адрес страницы мог смениться на SPA-переходе, а ссылку
    // мог подставить чужой скрипт уже после наблюдателя.
    document.addEventListener(
      "click",
      function (e) {
        var node = e.target;
        while (node && node.tagName !== "A") node = node.parentNode;
        if (node && node.tagName === "A") {
          askClarity();
          tagLink(node, firstTouch());
        }
      },
      true
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
