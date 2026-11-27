/* Futura cookie banner 3.0.0 — согласие по географии, четыре группы, список cookie.
 *
 * Что изменилось против 2.0.0 (решение Алисы и Антона 27.11.2026):
 *
 * 1. География. Посетителю из ЕЭЗ или Великобритании ничего не запускается до
 *    согласия — как раньше. Остальным счётчики включаются сразу, а вместо
 *    баннера показывается короткое уведомление со ссылкой на настройки.
 *    Решает futura-geo-1.0.0.js по часовому поясу.
 * 2. Четвёртая группа — встроенное видео (Kinescope). Движок согласия в коде
 *    головы сайта знает только аналитику и рекламу, поэтому выбор по видео
 *    этот файл хранит сам и объявляет событием futura:embedded.
 * 3. В настройках появился список cookie по группам. Сроки хранения в нём
 *    взяты из таблицы 5.2 политики, чтобы баннер и политика не разошлись.
 *
 * Движок window.FuturaConsent не трогали: он по-прежнему живёт в коде головы
 * сайта и управляет GA4, Метрикой, Clarity и пикселем.
 */
(function (w, d) {
  'use strict';

  if (w.FuturaCookieBanner) return;

  var EMBED_KEY = 'futura_consent_embedded';
  var NOTICE_KEY = 'futura_notice_seen';

  var api = null;
  var geo = null;
  var mounted = false;
  var bar = null, panel = null, notice = null;
  var analyticsBox = null, adsBox = null, embedBox = null;
  var statusLine = null, footerLink = null, lastFocus = null;

  var ru = /^\/ru(\/|$)/.test(d.location.pathname);

  var T = ru ? {
    bar: 'Мы используем cookie — для работы сайта, аналитики, рекламы и видео.',
    noticeText: 'Мы используем cookie для аналитики и рекламы.',
    accept: 'Принять', necessary: 'Только необходимые', customise: 'Настроить',
    gotIt: 'Понятно', manage: 'Настройки cookie',
    panelTitle: 'Настройки cookie',
    necessaryTitle: 'Необходимые', always: 'всегда включены',
    necessaryText: 'Нужны, чтобы сайт работал: формы, выбор языка, безопасность, память о вашем выборе по cookie.',
    analyticsTitle: 'Аналитика',
    analyticsText: 'Google Analytics, Яндекс Метрика и Microsoft Clarity — сколько людей приходит и что читают. Метрика и Clarity записывают движения мыши, прокрутку и нажатия. Рекламные функции Google отключены.',
    adsTitle: 'Реклама',
    adsText: 'Meta Pixel — измеряет и показывает нашу рекламу в сервисах Meta.',
    embedTitle: 'Встроенное видео',
    embedText: 'Kinescope — проигрыватель видео на страницах сайта. Без согласия вместо плеера показываем заглушку.',
    save: 'Сохранить', allowAll: 'Разрешить всё',
    policy: 'Политика конфиденциальности', policyHref: '/ru/privacy-policy',
    listToggle: 'Какие именно cookie', listHide: 'Свернуть список',
    retention: 'Срок хранения', purposeCol: 'Назначение', nameCol: 'Имя', providerCol: 'Кто ставит',
    failed: 'Не удалось сохранить выбор. Дополнительное отслеживание на этой странице отключено.'
  } : {
    bar: 'We use cookies to run the site, measure traffic, advertise and show video.',
    noticeText: 'We use cookies for analytics and advertising.',
    accept: 'Accept', necessary: 'Necessary only', customise: 'Settings',
    gotIt: 'Got it', manage: 'Cookie settings',
    panelTitle: 'Cookie settings',
    necessaryTitle: 'Necessary', always: 'always on',
    necessaryText: 'Needed for the site to work: forms, language choice, security, remembering your cookie choice.',
    analyticsTitle: 'Analytics',
    analyticsText: 'Google Analytics, Yandex Metrica and Microsoft Clarity — how many people come and what they read. Metrica and Clarity record mouse movement, scrolling and clicks. Google advertising features are off.',
    adsTitle: 'Advertising',
    adsText: 'Meta Pixel — measures and delivers our advertising on Meta services.',
    embedTitle: 'Embedded video',
    embedText: 'Kinescope — the video player on our pages. Without consent we show a placeholder instead of the player.',
    save: 'Save', allowAll: 'Allow all',
    policy: 'Privacy policy', policyHref: '/privacy-policy',
    listToggle: 'Which cookies exactly', listHide: 'Hide the list',
    retention: 'Retention', purposeCol: 'Purpose', nameCol: 'Name', providerCol: 'Set by',
    failed: 'Your choice could not be saved. Optional tracking is off on this page.'
  };

  /* Сроки хранения — те же, что в таблице 5.2 политики. */
  var GROUPS = ru ? [
    ['Необходимые', 'от одного сеанса до 12 месяцев', [
      ['futura_consent', 'Futura Digital', 'ваш выбор по cookie'],
      ['futura_consent_embedded', 'Futura Digital', 'ваш выбор по встроенному видео'],
      ['wf-*, __cf*', 'Webflow', 'работа сайта и защита форм']]],
    ['Аналитика', 'от одного сеанса до 24 месяцев', [
      ['_ga, _ga_*', 'Google', 'отличить посетителей друг от друга'],
      ['_gcl_au', 'Google', 'измерение эффективности'],
      ['_ym_uid, _ym_d, _ym_isad', 'Яндекс', 'посещаемость и запись действий на странице'],
      ['_clck, _clsk, CLID, MUID, ANONCHK, SM', 'Microsoft', 'посещаемость и запись действий на странице']]],
    ['Реклама', 'до 90 дней', [
      ['_fbp, _fbc', 'Meta', 'измерение рекламы и рекламные аудитории']]],
    ['Встроенное видео', 'как указано у поставщика', [
      ['cookie проигрывателя', 'Kinescope', 'воспроизведение видео']]]
  ] : [
    ['Necessary', 'from a single session to 12 months', [
      ['futura_consent', 'Futura Digital', 'your cookie choice'],
      ['futura_consent_embedded', 'Futura Digital', 'your choice on embedded video'],
      ['wf-*, __cf*', 'Webflow', 'site operation and form protection']]],
    ['Analytics', 'from a single session to 24 months', [
      ['_ga, _ga_*', 'Google', 'telling visitors apart'],
      ['_gcl_au', 'Google', 'measuring performance'],
      ['_ym_uid, _ym_d, _ym_isad', 'Yandex', 'traffic and on-page activity recording'],
      ['_clck, _clsk, CLID, MUID, ANONCHK, SM', 'Microsoft', 'traffic and on-page activity recording']]],
    ['Advertising', 'up to 90 days', [
      ['_fbp, _fbc', 'Meta', 'advertising measurement and audiences']]],
    ['Embedded video', 'as listed by the provider', [
      ['player cookies', 'Kinescope', 'video playback']]]
  ];

  var PARTNERS = [
    ['Google', 'https://policies.google.com/privacy'],
    [ru ? 'Яндекс' : 'Yandex', 'https://yandex.com/legal/confidential/'],
    ['Microsoft', 'https://www.microsoft.com/en-us/privacy/privacystatement'],
    ['Meta', 'https://www.facebook.com/privacy/policy/'],
    ['Kinescope', 'https://kinescope.com/legal']
  ];

  var CSS = [
    '#fd-cookie,#fd-cookie-panel,#fd-notice{position:fixed;z-index:2147483000;box-sizing:border-box;',
    'background:#F9F9F9;color:#151515;border:1px solid #C2C2C2;border-radius:6px;',
    'font-family:"FD Body Local",sans-serif;letter-spacing:-.02em}',
    '#fd-cookie *,#fd-cookie-panel *,#fd-notice *{box-sizing:border-box}',
    '#fd-cookie[hidden],#fd-cookie-panel[hidden],#fd-notice[hidden]{display:none!important}',
    '#fd-cookie,#fd-notice{left:20px;right:20px;bottom:20px;max-width:620px;padding:14px 16px;',
    'display:flex;align-items:center;flex-wrap:wrap;gap:12px;font-size:14px;line-height:1.4}',
    '#fd-cookie .fd-text,#fd-notice .fd-text{flex:1 1 240px;min-width:0;margin:0}',
    '#fd-cookie .fd-actions,#fd-notice .fd-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
    '#fd-cookie-panel{left:20px;right:20px;bottom:20px;max-width:640px;padding:20px;',
    'max-height:calc(100dvh - 40px);overflow:auto;font-size:14px;line-height:1.45}',
    '#fd-cookie-panel:focus{outline:none}',
    '#fd-cookie-panel h2{font-family:"FD Headings Local",sans-serif;font-size:20px;font-weight:500;',
    'line-height:1.15;letter-spacing:-.04em;margin:0 0 14px}',
    '#fd-cookie-panel .fd-row{display:flex;align-items:flex-start;gap:10px;padding:9px 0;',
    'border-top:1px solid #E4E4E4;margin:0}',
    '#fd-cookie-panel .fd-row:first-of-type{border-top:0}',
    '#fd-cookie-panel .fd-row input{appearance:auto;-webkit-appearance:checkbox;flex:0 0 auto;',
    'width:18px;height:18px;margin:2px 0 0;accent-color:#151515}',
    '#fd-cookie-panel .fd-row .fd-fixed{flex:0 0 18px;height:18px;margin:2px 0 0}',
    '#fd-cookie-panel .fd-row span{min-width:0}',
    '#fd-cookie-panel .fd-row strong{display:block;font-size:15px;font-weight:500}',
    '#fd-cookie-panel .fd-note{font-weight:400;color:#6B6B6B}',
    '#fd-cookie-panel .fd-links{margin:14px 0 0;font-size:13px}',
    '#fd-cookie-panel .fd-buttons{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}',
    '#fd-cookie-panel .fd-status{margin:10px 0 0;font-size:13px}',
    '#fd-cookie-panel .fd-list{margin:12px 0 0;font-size:13px;line-height:1.4}',
    '#fd-cookie-panel .fd-list[hidden]{display:none}',
    '#fd-cookie-panel .fd-list h3{font-size:13px;font-weight:500;margin:12px 0 4px}',
    '#fd-cookie-panel .fd-list .fd-ret{color:#6B6B6B;font-weight:400}',
    '#fd-cookie-panel table{width:100%;border-collapse:collapse}',
    '#fd-cookie-panel td{border-top:1px solid #E4E4E4;padding:5px 8px 5px 0;vertical-align:top;',
    'word-break:break-word}',
    '#fd-cookie-panel td:first-child{font-family:"FD Labels Local",monospace;font-size:12px}',
    '#fd-cookie .fd-btn,#fd-cookie-panel .fd-btn,#fd-notice .fd-btn{min-height:40px;border:1px solid #151515;',
    'border-radius:6px;background:#F9F9F9;color:#151515;font-family:"FD Labels Local",monospace;',
    'font-size:13px;font-weight:400;line-height:1.2;text-transform:uppercase;letter-spacing:0;',
    'padding:10px 14px;cursor:pointer;white-space:nowrap}',
    '#fd-cookie .fd-btn:hover,#fd-cookie-panel .fd-btn:hover,#fd-notice .fd-btn:hover{background:#FFFF00}',
    '#fd-cookie .fd-btn:focus-visible,#fd-cookie-panel .fd-btn:focus-visible,#fd-notice .fd-btn:focus-visible,',
    '#fd-cookie .fd-more:focus-visible,#fd-cookie-panel a:focus-visible,#fd-notice .fd-more:focus-visible',
    '{outline:2px solid #151515;outline-offset:3px}',
    '#fd-cookie .fd-more,#fd-notice .fd-more,#fd-cookie-panel .fd-more{background:none;border:0;padding:6px 2px;',
    'cursor:pointer;color:#151515;font-family:inherit;font-size:14px;text-decoration:underline;text-underline-offset:3px}',
    '#fd-cookie a,#fd-cookie-panel a,#fd-notice a{color:#151515;text-decoration:underline;text-underline-offset:3px}',
    '@media(max-width:559px){',
    '#fd-cookie,#fd-cookie-panel,#fd-notice{left:12px;right:12px;bottom:12px}',
    '#fd-cookie,#fd-notice{padding:14px}',
    '#fd-cookie .fd-text,#fd-notice .fd-text{flex:1 1 100%}',
    '#fd-cookie .fd-actions,#fd-notice .fd-actions{width:100%;align-items:stretch}',
    '#fd-cookie .fd-btn,#fd-notice .fd-btn{flex:1 1 0;white-space:normal}',
    '#fd-cookie-panel{padding:16px;max-height:calc(100dvh - 24px)}',
    '#fd-cookie-panel .fd-btn{width:100%}}',
    '#futura-consent,#futura-cookie-settings{display:none!important}'
  ].join('');

  /* ——— хранилище выбора по встроенному видео ——— */

  function embeddedAllowed() {
    try { return w.localStorage.getItem(EMBED_KEY) === '1'; } catch (e) { return false; }
  }
  function setEmbedded(allow) {
    try { w.localStorage.setItem(EMBED_KEY, allow ? '1' : '0'); } catch (e) {}
    d.dispatchEvent(new w.CustomEvent('futura:embedded', { detail: { allowed: !!allow } }));
  }

  /* ——— сборка ——— */

  function el(tag, cls, text) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function button(label, cls, handler) {
    var b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', handler);
    return b;
  }

  function row(parent, title, note, text, checked) {
    var label = el('label', 'fd-row');
    var input = null;
    if (checked === null) label.appendChild(el('span', 'fd-fixed'));
    else {
      input = d.createElement('input');
      input.type = 'checkbox';
      input.checked = checked;
      label.appendChild(input);
    }
    var words = el('span');
    var strong = el('strong', null, title);
    if (note) strong.appendChild(el('span', 'fd-note', ' — ' + note));
    words.appendChild(strong);
    words.appendChild(d.createTextNode(text));
    label.appendChild(words);
    parent.appendChild(label);
    return input;
  }

  function cookieList() {
    var box = el('div', 'fd-list');
    box.hidden = true;
    GROUPS.forEach(function (g) {
      var h = el('h3', null, g[0]);
      h.appendChild(el('span', 'fd-ret', ' · ' + T.retention + ': ' + g[1]));
      box.appendChild(h);
      var table = d.createElement('table');
      g[2].forEach(function (c) {
        var tr = d.createElement('tr');
        [c[0], c[1], c[2]].forEach(function (cell) {
          var td = d.createElement('td');
          td.textContent = cell;
          tr.appendChild(td);
        });
        table.appendChild(tr);
      });
      box.appendChild(table);
    });
    return box;
  }

  function linkList(parent) {
    var p = el('p', 'fd-links');
    var policy = el('a', null, T.policy);
    policy.href = T.policyHref;
    p.appendChild(policy);
    PARTNERS.forEach(function (pair) {
      p.appendChild(d.createTextNode(' · '));
      var a = el('a', null, pair[0]);
      a.href = pair[1];
      a.rel = 'noopener';
      a.target = '_blank';
      p.appendChild(a);
    });
    parent.appendChild(p);
  }

  /* ——— сохранение выбора ——— */

  function choose(analytics, advertising, embedded) {
    var saved = false;
    try { saved = api.setPreferences(analytics, advertising); } catch (e) { saved = false; }
    if (saved) {
      setEmbedded(embedded);
      closePanel(true);
      if (bar) bar.hidden = true;
      if (notice) notice.hidden = true;
      return true;
    }
    if (analyticsBox) analyticsBox.checked = false;
    if (adsBox) adsBox.checked = false;
    if (embedBox) embedBox.checked = false;
    setEmbedded(false);
    if (statusLine) statusLine.textContent = T.failed;
    if (panel && panel.hidden && bar) bar.hidden = true;
    return false;
  }

  function openPanel() {
    if (!panel) return;
    lastFocus = d.activeElement;
    analyticsBox.checked = api.analyticsAllowed();
    adsBox.checked = api.advertisingAllowed();
    embedBox.checked = embeddedAllowed();
    statusLine.textContent = '';
    if (bar) bar.hidden = true;
    if (notice) notice.hidden = true;
    panel.hidden = false;
    panel.focus();
  }

  function closePanel(chosen) {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    if (!chosen && !api.hasChoice() && bar) bar.hidden = false;
    var back = lastFocus && lastFocus.isConnected ? lastFocus : footerLink;
    if (back && back.focus) back.focus();
  }

  function buildBar() {
    var box = el('section', null);
    box.id = 'fd-cookie';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', T.panelTitle);
    box.appendChild(el('p', 'fd-text', T.bar));
    var actions = el('div', 'fd-actions');
    actions.appendChild(button(T.accept, 'fd-btn', function () { choose(true, true, true); }));
    actions.appendChild(button(T.necessary, 'fd-btn', function () { choose(false, false, false); }));
    actions.appendChild(button(T.customise, 'fd-more', openPanel));
    box.appendChild(actions);
    return box;
  }

  /* Короткое уведомление для стран, где согласие не спрашиваем. */
  function buildNotice() {
    var box = el('section', null);
    box.id = 'fd-notice';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', T.panelTitle);
    var p = el('p', 'fd-text', T.noticeText + ' ');
    var a = el('a', null, T.policy);
    a.href = T.policyHref;
    p.appendChild(a);
    box.appendChild(p);
    var actions = el('div', 'fd-actions');
    actions.appendChild(button(T.gotIt, 'fd-btn', function () {
      box.hidden = true;
      try { w.localStorage.setItem(NOTICE_KEY, '1'); } catch (e) {}
    }));
    actions.appendChild(button(T.manage, 'fd-more', openPanel));
    box.appendChild(actions);
    return box;
  }

  function buildPanel() {
    var box = el('section', null);
    box.id = 'fd-cookie-panel';
    box.hidden = true;
    box.tabIndex = -1;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'false');
    box.setAttribute('aria-label', T.panelTitle);
    box.appendChild(el('h2', null, T.panelTitle));

    row(box, T.necessaryTitle, T.always, T.necessaryText, null);
    analyticsBox = row(box, T.analyticsTitle, '', T.analyticsText, false);
    adsBox = row(box, T.adsTitle, '', T.adsText, false);
    embedBox = row(box, T.embedTitle, '', T.embedText, false);

    var list = cookieList();
    var toggle = button(T.listToggle, 'fd-more', function () {
      list.hidden = !list.hidden;
      toggle.textContent = list.hidden ? T.listToggle : T.listHide;
    });
    box.appendChild(toggle);
    box.appendChild(list);

    linkList(box);

    var buttons = el('div', 'fd-buttons');
    buttons.appendChild(button(T.save, 'fd-btn', function () {
      choose(analyticsBox.checked, adsBox.checked, embedBox.checked);
    }));
    buttons.appendChild(button(T.necessary, 'fd-btn', function () { choose(false, false, false); }));
    buttons.appendChild(button(T.allowAll, 'fd-btn', function () { choose(true, true, true); }));
    box.appendChild(buttons);

    statusLine = el('p', 'fd-status');
    statusLine.setAttribute('role', 'status');
    box.appendChild(statusLine);

    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closePanel(false);
    });
    return box;
  }

  function addFooterLink() {
    var anchor = d.querySelector('footer a.pp-link') || d.querySelector('a.pp-link');
    var host = anchor && anchor.parentNode ? anchor.parentNode : d.querySelector('footer');
    if (!host) return null;
    var link = el('a', null, T.manage);
    link.href = '#';
    link.id = 'fd-cookie-link';
    link.addEventListener('click', function (e) { e.preventDefault(); openPanel(); });
    if (anchor && anchor.parentNode === host) {
      var inner = anchor.querySelector('div');
      link.className = anchor.className.replace(/\bw--current\b/g, '').trim();
      link.textContent = '';
      link.appendChild(el('div', inner ? inner.className : 'text-size-xs', T.manage));
      host.insertBefore(link, anchor.nextSibling);
    } else host.appendChild(link);
    return link;
  }

  function noticeSeen() {
    try { return w.localStorage.getItem(NOTICE_KEY) === '1'; } catch (e) { return false; }
  }

  function mount() {
    if (mounted) return true;
    api = w.FuturaConsent;
    geo = w.FuturaGeo;
    if (!api || typeof api.setPreferences !== 'function' || !geo || !d.body) return false;

    var asks = geo.needsConsent();
    var decided = api.hasChoice();

    bar = buildBar();
    panel = buildPanel();
    notice = buildNotice();

    var style = el('style');
    style.id = 'fd-cookie-style';
    style.textContent = CSS;
    d.head.appendChild(style);

    d.body.appendChild(bar);
    d.body.appendChild(panel);
    d.body.appendChild(notice);
    footerLink = addFooterLink();

    if (asks) {
      // ЕЭЗ и Великобритания: ничего не запускаем, пока не ответят.
      bar.hidden = decided;
      notice.hidden = true;
    } else {
      bar.hidden = true;
      // Выбор уже сделан — уважаем его, даже если это был отказ.
      if (!decided) {
        api.setPreferences(true, true);
        setEmbedded(true);
      }
      // Кто уже высказался — тому уведомление не нужно: оно говорило бы неправду.
      notice.hidden = decided || noticeSeen();
    }

    d.addEventListener('futura:consent-open', openPanel);
    mounted = true;
    return true;
  }

  function ready() {
    if (mount()) return;
    var tries = 0;
    var timer = w.setInterval(function () {
      if (mount() || ++tries > 60) w.clearInterval(timer);
    }, 100);
  }

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();

  w.FuturaCookieBanner = {
    version: '3.0.0',
    open: openPanel,
    close: function () { closePanel(false); },
    mounted: function () { return mounted; },
    embeddedAllowed: embeddedAllowed,
    /* Нажатие «показать видео» на заглушке: разрешает только видео,
     * выбор по аналитике и рекламе остаётся за посетителем. */
    allowEmbedded: function () {
      setEmbedded(true);
      if (embedBox) embedBox.checked = true;
    }
  };
})(window, document);
