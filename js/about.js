/* « À propos » : version de l'app et logo NPIXELS animé.
   Le carré rebondit de lettre en lettre, puis se pose en point final. */
const About = (() => {
  'use strict';
  const VERSION = '0.54'; // « 0. » + le numéro de VERSION dans sw.js : changer les deux ensemble

  // Lettres N P I X E L S : [décalage, tracé].
  const LETTERS = [
    [0, 'M693 265V750H919V0H627L290 500V0H65V750H366Z'],
    [1008, 'M494 750Q592 750 662.5 717.0Q733 684 770.0 624.5Q807 565 807 484Q807 404 770.0 344.0Q733 284 662.5 251.0Q592 218 494 218H298V0H65V750ZM298 402H479Q523 402 547.5 424.0Q572 446 572 484Q572 524 547.5 545.0Q523 566 479 566H298Z'],
    [1858, 'M65 750H298V0H65Z'],
    [2245, 'M593 390 909 0H622L447 230L270 0H-12L306 390L8 750H299L451 551L601 750H888Z'],
    [3166, 'M720 457V293H309L291 186H755V0H44L100 375L44 750H750V564H291L309 457Z'],
    [3994, 'M298 750V207H752V0H65V750Z'],
    [4791, 'M36 246H272Q276 220 297.5 200.5Q319 181 356.0 170.5Q393 160 443 160Q512 160 550.5 176.0Q589 192 589 225Q589 248 567.0 262.5Q545 277 480 282L348 293Q186 305 113.5 363.5Q41 422 41 521Q41 602 88.0 656.5Q135 711 219.0 739.0Q303 767 417 767Q527 767 612.5 736.0Q698 705 748.5 648.5Q799 592 804 517H568Q564 539 545.5 555.5Q527 572 493.0 581.0Q459 590 412 590Q350 590 313.5 575.0Q277 560 277 530Q277 508 298.5 494.0Q320 480 378 475L523 463Q631 455 697.5 429.5Q764 404 794.0 360.5Q824 317 824 251Q824 171 776.0 110.5Q728 50 641.5 16.5Q555 -17 439 -17Q320 -17 230.0 16.0Q140 49 89.0 108.5Q38 168 36 246Z'],
  ];
  const LX = [492, 1444, 2039.5, 2693.5, 3565.5, 4402.5, 5221]; // milieu du haut de chaque lettre
  const N = LX.length, CAP = 750, SQ = 230, DOT_X = 5830, DOT_Y = -SQ / 2, TOP = -CAP - SQ / 2;
  const T_ENTER = .25, T_FIRST = .85, HOP = .3;
  const LAND = LX.map((_, i) => T_FIRST + i * HOP);
  const T_DOT = LAND[N - 1] + .42, END = T_DOT + 1.2;

  const logo = `<svg class="npx-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 -790 5987 830" role="img" aria-label="NPIXELS">${
    LETTERS.map(([x, d]) => `<g class="npx-l" transform="translate(${x} 0)"><path transform="scale(1 -1)" d="${d}" vector-effect="non-scaling-stroke"/></g>`).join('')
  }<g class="npx-sq" transform="translate(${DOT_X} ${DOT_Y})"><rect x="-115" y="-115" width="${SQ}" height="${SQ}"/></g></svg>`;

  const dip = dt => dt < 0 || dt > 1.5 ? 0 : CAP * .256 * Math.exp(-dt * 7.5) * Math.sin(dt * 2 * Math.PI * 2.4);
  const smooth = u => u * u * (3 - 2 * u);

  // [x, y, angle, échelle x, échelle y, opacité] du carré à l'instant t.
  function square(t) {
    if (t < T_ENTER) return null;
    if (t < T_FIRST) {
      const u = (t - T_ENTER) / (T_FIRST - T_ENTER), ax = -600, ay = -1300;
      return [ax + (LX[0] - ax) * u, ay + (TOP - ay) * u - 640 * u * (1 - u), -180 * (1 - u), 1, 1, Math.min(1, u * 4)];
    }
    for (let i = 0; i < N; i++) {
      const last = i + 1 === N, ta = LAND[i], tb = last ? T_DOT : LAND[i + 1];
      if (t >= ta && t < tb) {
        const u = (t - ta) / (tb - ta), bx = last ? DOT_X : LX[i + 1], by = last ? DOT_Y : TOP, apex = last ? 760 : 600;
        const s = Math.max(0, 1 - u / .15);
        return [LX[i] + (bx - LX[i]) * u, TOP + (by - TOP) * u - apex * 4 * u * (1 - u), last ? 180 * smooth(u) : 90 * u, 1 - .2 * s, 1 + .2 * s, 1];
      }
    }
    const dt = t - T_DOT, k = Math.exp(-dt * 9) * Math.cos(dt * 2 * Math.PI * 3), sy = 1 - .35 * k;
    return [DOT_X, DOT_Y + (SQ / 2) * (1 - sy), 0, 1 + .35 * k, sy, 1];
  }

  // Joue l'animation une fois. Sans effet si la personne préfère moins d'animations, ou si elle est déjà en cours.
  function play(svg) {
    if (!svg || svg.dataset.playing || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    svg.dataset.playing = '1';
    const letters = [...svg.querySelectorAll('.npx-l')], sq = svg.querySelector('.npx-sq');
    const render = t => {
      letters.forEach((g, i) => {
        const dt = t - LAND[i], f = dt < 0 ? 0 : Math.min(1, dt / .07);
        g.setAttribute('transform', `translate(${LETTERS[i][0]} ${dip(dt).toFixed(1)})`);
        g.firstChild.style.fillOpacity = f;
        g.firstChild.style.strokeOpacity = (1 - f) * .9;
      });
      const s = square(t);
      sq.style.opacity = s ? s[5] : 0;
      if (s) sq.setAttribute('transform', `translate(${s[0].toFixed(1)} ${s[1].toFixed(1)}) rotate(${s[2].toFixed(1)}) scale(${s[3].toFixed(3)} ${s[4].toFixed(3)})`);
    };
    let start = null;
    const tick = now => {
      if (!svg.isConnected) return; // fenêtre fermée
      start ??= now;
      const t = (now - start) / 1000;
      render(Math.min(t, END));
      if (t < END) requestAnimationFrame(tick); else delete svg.dataset.playing;
    };
    render(0);
    requestAnimationFrame(tick);
  }

  return { VERSION, logo, play };
})();
