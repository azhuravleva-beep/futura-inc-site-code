/* Futura Kinescope consent 1.0.0 — видео не грузится без согласия.
 *
 * Подключать в ШАПКЕ, раньше загрузчика видео из кода подвала сайта.
 *
 * Как устроено видео на сайте: iframe Kinescope лежит внутри <noscript>,
 * а инлайновый скрипт в подвале (data-fd-kinescope-loader="viewport-v2")
 * подменяет <noscript> настоящим iframe, когда блок попадает в экран.
 * Этот загрузчик защищён флагом window.__fdKinescopeViewportV2.
 *
 * Поэтому гейт ставится так: посетителю из ЕЭЗ или Великобритании без согласия
 * на встроенное видео мы заранее поднимаем этот флаг — загрузчик из подвала
 * тихо выходит и к kinescope.io не обращается. Вместо плеера показываем
 * заглушку с кнопкой. Нажали — поднимаем iframe сами, той же подменой.
 *
 * Для стран вне ЕЭЗ флаг не трогаем: видео работает как раньше.
 */
(function (w, d) {
  'use strict';

  if (w.FuturaKinescopeConsent) return;

  var SELECTOR = '.h-industries__dropdown-video noscript[data-fd-kinescope], .form__vdo noscript[data-fd-kinescope]';
  var ru = /^\/ru(\/|$)/.test(d.location.pathname);
  var T = ru ? {
    title: 'Видео не загружено',
    text: 'Проигрыватель Kinescope ставит свои cookie. Нажмите, чтобы разрешить и посмотреть.',
    button: 'Показать видео',
    settings: 'Настройки cookie'
  } : {
    title: 'Video not loaded',
    text: 'The Kinescope player sets its own cookies. Allow it to watch the video.',
    button: 'Show video',
    settings: 'Cookie settings'
  };

  var CSS = [
    '.fd-video-gate{position:absolute;inset:0;display:flex;flex-direction:column;',
    'align-items:center;justify-content:center;gap:10px;text-align:center;padding:16px;',
    'background:#F9F9F9;border:1px solid #C2C2C2;border-radius:6px;color:#151515;',
    'font-family:"FD Body Local",sans-serif;font-size:14px;line-height:1.4;letter-spacing:-.02em}',
    '.fd-video-gate strong{font-family:"FD Headings Local",sans-serif;font-weight:500;font-size:16px}',
    '.fd-video-gate p{margin:0;max-width:34em}',
    '.fd-video-gate button{min-height:40px;border:1px solid #151515;border-radius:6px;',
    'background:#F9F9F9;color:#151515;font-family:"FD Labels Local",monospace;font-size:13px;',
    'text-transform:uppercase;padding:10px 14px;cursor:pointer}',
    '.fd-video-gate button:hover{background:#FFFF00}',
    '.fd-video-gate a{color:#151515;font-size:13px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}'
  ].join('');

  function allowed() {
    try {
      return w.localStorage.getItem('futura_consent_embedded') === '1';
    } catch (e) {
      return false;
    }
  }

  function asks() {
    // Нет модуля географии — ведём себя осторожно и спрашиваем.
    return !w.FuturaGeo || w.FuturaGeo.needsConsent();
  }

  var gated = asks() && !allowed();
  // Главное действие файла: сделать это до того, как отработает загрузчик.
  if (gated) w.__fdKinescopeViewportV2 = true;

  function style() {
    if (d.getElementById('fd-video-gate-style')) return;
    var s = d.createElement('style');
    s.id = 'fd-video-gate-style';
    s.textContent = CSS;
    (d.head || d.documentElement).appendChild(s);
  }

  /**
   * Достать iframe из <noscript>. Проверки те же, что у штатного загрузчика:
   * чужой адрес или обработчик on* — не вставляем ничего.
   */
  function iframeFrom(source) {
    var holder = d.createElement('div');
    holder.innerHTML = source.textContent || '';
    var frame = holder.querySelector('iframe');
    if (!frame) return null;
    var src = frame.getAttribute('src') || '';
    if (src.indexOf('https://kinescope.io/') !== 0) return null;
    var bad = Array.prototype.some.call(frame.attributes, function (attr) {
      return /^on/i.test(attr.name);
    });
    return bad ? null : frame;
  }

  function promote(source) {
    var frame = iframeFrom(source);
    if (!frame || !source.parentNode) return;
    var box = source.parentNode;
    var gate = box.querySelector('.fd-video-gate');
    if (gate) box.removeChild(gate);
    box.replaceChild(frame, source);
  }

  function placeholder(source) {
    if (!source.parentNode || source.parentNode.querySelector('.fd-video-gate')) return;
    style();
    var gate = d.createElement('div');
    gate.className = 'fd-video-gate';

    var title = d.createElement('strong');
    title.textContent = T.title;
    gate.appendChild(title);

    var text = d.createElement('p');
    text.textContent = T.text;
    gate.appendChild(text);

    var btn = d.createElement('button');
    btn.type = 'button';
    btn.textContent = T.button;
    btn.addEventListener('click', function () {
      if (w.FuturaCookieBanner && typeof w.FuturaCookieBanner.allowEmbedded === 'function') {
        w.FuturaCookieBanner.allowEmbedded();
      } else {
        // Баннер не загрузился — записываем выбор сами и объявляем его.
        try { w.localStorage.setItem('futura_consent_embedded', '1'); } catch (e) {}
        d.dispatchEvent(new w.CustomEvent('futura:embedded', { detail: { allowed: true } }));
      }
    });
    gate.appendChild(btn);

    var link = d.createElement('a');
    link.href = '#';
    link.textContent = T.settings;
    link.addEventListener('click', function (e) {
      e.preventDefault();
      d.dispatchEvent(new w.CustomEvent('futura:consent-open'));
    });
    gate.appendChild(link);

    source.parentNode.appendChild(gate);
  }

  function each(fn) {
    Array.prototype.forEach.call(d.querySelectorAll(SELECTOR), fn);
  }

  function release() {
    if (!gated) return;
    gated = false;
    each(promote);
  }

  function paint() {
    if (!gated) return;
    each(placeholder);
  }

  d.addEventListener('futura:embedded', function (e) {
    if (e && e.detail && e.detail.allowed) release();
  });

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', paint, { once: true });
  else paint();

  w.FuturaKinescopeConsent = {
    version: '1.0.0',
    gated: function () { return gated; },
    release: release
  };
})(window, document);
