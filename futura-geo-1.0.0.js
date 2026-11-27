/* Futura geo 1.0.0 — нужно ли спрашивать согласие у этого посетителя.
 *
 * Решение Алисы и Антона 27.11.2026: согласие на аналитику, рекламу и встроенное
 * видео спрашиваем у посетителей из ЕЭЗ и Великобритании. Для остальных стран
 * счётчики работают сразу, отказаться можно в настройках в подвале.
 *
 * Страну определяем по часовому поясу браузера: это локальная проверка, без
 * сетевых запросов, без задержки и без хранения — ответ есть до того, как
 * что-либо запустится. Предел метода: VPN собьёт определение.
 *
 * Не смогли определить пояс — считаем, что ЕЭЗ. Ошибаемся в сторону вопроса,
 * а не в сторону молчаливого сбора.
 */
(function (w) {
  'use strict';

  if (w.FuturaGeo) return;

  /* Пояса ЕЭЗ (ЕС + Исландия, Лихтенштейн, Норвегия) и Великобритании,
   * включая заморские регионы ЕС, на которые GDPR распространяется.
   * Швейцария сюда не входит — решение Алисы 27.11. */
  var ZONES = [
    // Великобритания
    'Europe/London', 'Europe/Belfast', 'Europe/Guernsey', 'Europe/Isle_of_Man', 'Europe/Jersey',
    // ЕС и ЕЭЗ, континентальная Европа
    'Europe/Amsterdam', 'Europe/Andorra', 'Europe/Athens', 'Europe/Berlin', 'Europe/Bratislava',
    'Europe/Brussels', 'Europe/Bucharest', 'Europe/Budapest', 'Europe/Busingen', 'Europe/Copenhagen',
    'Europe/Dublin', 'Europe/Gibraltar', 'Europe/Helsinki', 'Europe/Ljubljana', 'Europe/Luxembourg',
    'Europe/Madrid', 'Europe/Malta', 'Europe/Mariehamn', 'Europe/Monaco', 'Europe/Nicosia',
    'Asia/Nicosia', 'Asia/Famagusta', 'Europe/Oslo', 'Europe/Paris', 'Europe/Podgorica',
    'Europe/Prague', 'Europe/Riga', 'Europe/Rome', 'Europe/San_Marino', 'Europe/Sarajevo',
    'Europe/Skopje', 'Europe/Sofia', 'Europe/Stockholm', 'Europe/Tallinn', 'Europe/Vaduz',
    'Europe/Vatican', 'Europe/Vienna', 'Europe/Vilnius', 'Europe/Warsaw', 'Europe/Zagreb',
    'Arctic/Longyearbyen',
    // Исландия
    'Atlantic/Reykjavik',
    // Острова Испании и Португалии
    'Atlantic/Canary', 'Atlantic/Azores', 'Atlantic/Madeira',
    // Заморские регионы Франции, Испании, Португалии, Нидерландов
    'America/Cayenne', 'America/Guadeloupe', 'America/Martinique', 'America/Marigot',
    'America/St_Barthelemy', 'Indian/Reunion', 'Indian/Mayotte', 'America/Miquelon',
    'Africa/Ceuta', 'America/Curacao', 'America/Aruba', 'America/Kralendijk',
    'America/Lower_Princes', 'America/St_Thomas'
  ];

  var SET = {};
  for (var i = 0; i < ZONES.length; i++) SET[ZONES[i].toLowerCase()] = true;

  function timeZone() {
    try {
      if (typeof w.Intl !== 'object' || !w.Intl || typeof w.Intl.DateTimeFormat !== 'function') return '';
      var opts = new w.Intl.DateTimeFormat().resolvedOptions();
      return (opts && opts.timeZone) ? String(opts.timeZone) : '';
    } catch (e) {
      return '';
    }
  }

  var zone = timeZone();
  // Пояс не определился — спрашиваем согласие.
  var asks = zone ? !!SET[zone.toLowerCase()] : true;

  w.FuturaGeo = {
    version: '1.0.0',
    timeZone: zone,
    /* true — посетитель в ЕЭЗ или Великобритании: ничего не запускаем до согласия. */
    needsConsent: function () { return asks; },
    /* Для стенда: подменить решение, как будто пояс другой. */
    _override: function (value) { asks = !!value; }
  };
})(window);
