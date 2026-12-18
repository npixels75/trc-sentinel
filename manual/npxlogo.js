/* NPIXELS – logo animé (SVG + JS, sans dépendance)
   Anime chaque <svg class="npx-logo"> de la page.
   Options sur le <svg> :
     data-replay="hover"  (défaut) rejoue au survol · "none" pour désactiver
     data-delay="200"     délai avant lancement, en ms
     data-loop="60"       rejoue toutes les N secondes (défaut 60) · "0" pour désactiver
                          (en pause si l'onglet est caché ou le logo hors écran)
   Respecte prefers-reduced-motion (logo fixe). Sans JS : logo fixe. */
(function () {
  'use strict';
  var M = {"lx": [492.0, 1444.0, 2039.5, 2693.5, 3565.5, 4402.5, 5221.0], "cap": 750, "sq": 230, "dotx": 5830.0};
  var N = M.lx.length, CAP = M.cap, SQ = M.sq;
  var T_ENTER = 0.25, T_FIRST = 0.85, HOP = 0.30;
  var LAND = [];
  for (var i = 0; i < N; i++) LAND.push(T_FIRST + i * HOP);
  var T_DOT = LAND[N - 1] + 0.42, END = T_DOT + 1.2;
  var TOP = -CAP - SQ / 2;                 // centre du carré posé sur une lettre
  var DOT_Y = -SQ / 2;                     // centre du carré posé comme un point

  function dip(dt) {                       // enfoncement de la lettre (+ = vers le bas)
    if (dt < 0 || dt > 1.5) return 0;
    return CAP * 0.256 * Math.exp(-dt * 7.5) * Math.sin(dt * 2 * Math.PI * 2.4);
  }
  function smooth(u) { return u * u * (3 - 2 * u); }

  function square(t) {                     // [cx, cy, angle, sx, sy, opacity]
    if (t < T_ENTER) return null;
    var u, ax, ay, bx, by, apex;
    if (t < T_FIRST) {
      u = (t - T_ENTER) / (T_FIRST - T_ENTER);
      ax = -600; ay = -1300; bx = M.lx[0]; by = TOP; apex = 160;
      return [ax + (bx - ax) * u, ay + (by - ay) * u - apex * 4 * u * (1 - u), -180 * (1 - u), 1, 1, Math.min(1, u * 4)];
    }
    for (var i = 0; i < N; i++) {
      var ta = LAND[i], tb = i + 1 < N ? LAND[i + 1] : T_DOT;
      if (t >= ta && t < tb) {
        u = (t - ta) / (tb - ta);
        var last = i + 1 === N;
        ax = M.lx[i]; ay = TOP;
        bx = last ? M.dotx : M.lx[i + 1]; by = last ? DOT_Y : TOP;
        apex = last ? 760 : 600;
        var s = Math.max(0, 1 - u / 0.15);
        return [ax + (bx - ax) * u, ay + (by - ay) * u - apex * 4 * u * (1 - u),
                last ? 180 * smooth(u) : 90 * u, 1 - 0.2 * s, 1 + 0.2 * s, 1];
      }
    }
    var dt = t - T_DOT, k = Math.exp(-dt * 9) * Math.cos(dt * 2 * Math.PI * 3);
    var sx = 1 + 0.35 * k, sy = 1 - 0.35 * k;
    return [M.dotx, DOT_Y + SQ / 2 * (1 - sy), 0, sx, sy, 1];
  }

  function setup(svg) {
    var letters = [].slice.call(svg.querySelectorAll('.npx-l'));
    var paths = letters.map(function (g) { return g.querySelector('path'); });
    var baseX = letters.map(function (g) { return g.transform.baseVal.getItem(0).matrix.e; });
    var sq = svg.querySelector('.npx-sq');
    var raf = 0, start = 0, playing = false;

    function render(t) {
      for (var i = 0; i < N; i++) {
        var dt = t - LAND[i];
        var f = dt < 0 ? 0 : Math.min(1, dt / 0.07);
        letters[i].setAttribute('transform', 'translate(' + baseX[i] + ' ' + dip(dt).toFixed(1) + ')');
        paths[i].style.fillOpacity = f;
        paths[i].style.strokeOpacity = (1 - f) * 0.9;
      }
      var s = square(t);
      if (!s) { sq.style.opacity = 0; return; }
      sq.style.opacity = s[5];
      sq.setAttribute('transform', 'translate(' + s[0].toFixed(1) + ' ' + s[1].toFixed(1) + ') rotate(' + s[2].toFixed(1) + ') scale(' + s[3].toFixed(3) + ' ' + s[4].toFixed(3) + ')');
    }
    function tick(now) {
      var t = (now - start) / 1000;
      if (t >= END) { render(END); playing = false; return; }
      render(t);
      raf = requestAnimationFrame(tick);
    }
    function play(delay) {
      if (playing) return;
      playing = true;
      render(0);
      setTimeout(function () {
        start = performance.now();
        raf = requestAnimationFrame(tick);
      }, delay || 0);
    }

    play(parseInt(svg.getAttribute('data-delay') || '200', 10));

    var loop = parseFloat(svg.getAttribute('data-loop') || '60');
    if (loop > 0) {
      var visible = true;
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(svg);
      }
      setInterval(function () {
        if (visible && !document.hidden) play(0);
      }, loop * 1000);
    }
    if ((svg.getAttribute('data-replay') || 'hover') === 'hover') {
      var target = svg.closest('a') || svg;
      target.addEventListener('mouseenter', function () { play(0); });
    }
  }

  function init() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    [].forEach.call(document.querySelectorAll('svg.npx-logo'), setup);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
