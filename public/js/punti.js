/**
 * punti.js — un grafico a punti nel tempo, da toccare
 *
 * Lo stesso per il battito e il passo delle corse (Statistiche) e per il
 * peso (Profilo). Le forme stanno in statistiche.css, sotto .st-piano.
 *
 * o = { voci: [{ t: millisecondi, v: valore }] in ordine di tempo, almeno due
 *       passi: distanze possibili fra le righe di fondo, dalla piu' fitta
 *       tacca(v): cosa scrivere accanto a una riga
 *       leggi(i): chiamata con il punto scelto, all'inizio l'ultimo
 *       inverso: true se valori bassi vanno in alto (il passo al km)
 *       linea: [{ t, v }], traguardo: { v, testo }, estremi: [testo, testo]
 *       etichetta: per chi usa un lettore di schermo }
 */
(function () {
  'use strict';
  var esc = window.escapeHtml;

  function disegna(box, o) {
    var voci = o.voci, valori = voci.map(function (x) { return x.v; });
    if (o.traguardo) valori = valori.concat(o.traguardo.v);
    var min = Math.min.apply(null, valori), max = Math.max.apply(null, valori), passo, lo, hi;
    o.passi.some(function (p) {
      passo = p; lo = Math.floor((min - p / 10) / p) * p; hi = Math.ceil((max + p / 10) / p) * p;
      return (hi - lo) / p <= 5;
    });
    var y = function (v) { var q = (v - lo) / (hi - lo) * 100; return o.inverso ? 100 - q : q; };
    var t0 = voci[0].t, t1 = voci[voci.length - 1].t;
    var x = function (t) { return t1 > t0 ? (t - t0) / (t1 - t0) * 100 : 50; };

    var righe = '';
    for (var t = lo; t <= hi + 1e-9; t += passo) righe += '<span class="st-riga" style="bottom:' + y(t) + '%"><span>' + esc(o.tacca(t)) + '</span></span>';
    if (o.traguardo) righe += '<span class="st-traguardo" style="bottom:' + y(o.traguardo.v) + '%"><span>' + esc(o.traguardo.testo) + '</span></span>';

    box.innerHTML = righe + '<div class="st-piano" tabindex="0" role="group" aria-label="' + esc(o.etichetta) + ': frecce per scorrere">' +
      (o.linea && o.linea.length > 1 ? '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' +
        o.linea.map(function (p) { return x(p.t).toFixed(2) + ',' + (100 - y(p.v)).toFixed(2); }).join(' ') + '"/></svg>' : '') +
      voci.map(function (p) { return '<i class="st-punto" style="left:' + x(p.t).toFixed(2) + '%;bottom:' + y(p.v).toFixed(2) + '%"></i>'; }).join('') +
      '</div><div class="st-estremi"><span>' + esc(o.estremi[0]) + '</span><span>' + esc(o.estremi[1]) + '</span></div>';

    var scelto, punti = box.querySelectorAll('.st-punto'), piano = box.querySelector('.st-piano');
    var scegli = function (i) {
      scelto = Math.max(0, Math.min(voci.length - 1, i));
      punti.forEach(function (p, j) { p.classList.toggle('st-scelta', j === scelto); });
      o.leggi(scelto);
    };
    // Si prende il punto piu' vicino al dito: undici pixel non si centrano.
    var vicino = function (e) {
      var r = piano.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 100, py = 100 - (e.clientY - r.top) / r.height * 100;
      var k = r.height / r.width, best = 0, d = Infinity;
      voci.forEach(function (p, i) {
        var q = Math.pow(x(p.t) - px, 2) + Math.pow((y(p.v) - py) * k, 2);
        if (q < d) { d = q; best = i; }
      });
      scegli(best);
    };
    piano.addEventListener('pointerdown', vicino);
    piano.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons) vicino(e); });
    piano.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      scegli(scelto + (e.key === 'ArrowLeft' ? -1 : 1));
    });
    scegli(voci.length - 1);
  }

  window.Punti = { disegna: disegna };
})();
