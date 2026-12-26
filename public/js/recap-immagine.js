/**
 * recap-immagine.js — il recap in una immagine da mandare a qualcuno
 *
 * Si disegna qui, sul telefono: non passa da nessun server. Dentro ci sono
 * solo i totali e la trama dei giorni: niente battito, peso o sonno.
 */
(function () {
  'use strict';
  var L = 1080, A = 1350, M = 84;

  /** I colori sono quelli della pagina: si leggono da li'. */
  function colori(el) {
    var s = getComputedStyle(el), c = function (n) { return s.getPropertyValue('--' + n).trim(); };
    return { fondo: c('navy'), testo: c('testo'), tenue: c('testo-2'), rosso: c('rosso-testo'),
             z: { 1: c('z1'), 2: c('z2'), 3: c('z3'), 4: c('z4'), 5: c('z5'), forza: c('forza') } };
  }

  async function disegna(r, dati, notte) {
    var C = colori(notte), tela = document.createElement('canvas'), x = tela.getContext('2d');
    var grande = "italic 850 190px Archivo", numero = '750 60px Archivo', piccolo = '400 30px Archivo';
    await Promise.all([grande, numero, piccolo].map(function (f) { return document.fonts.load(f); }));
    tela.width = L; tela.height = A;
    x.fillStyle = C.fondo; x.fillRect(0, 0, L, A);
    x.textBaseline = 'alphabetic';

    x.fillStyle = C.rosso;
    for (var i = 0; i < 4; i++) { x.beginPath(); x.moveTo(M + 6 - i * 2, 92 + i * 14); x.lineTo(M + 92 - i * 5, 89 + i * 14); x.lineTo(M + 89 - i * 5, 97 + i * 14); x.fill(); }
    x.fillStyle = C.testo; x.font = '650 34px Archivo'; x.fillText('Il mio ' + r.anno, M + 116, 126);

    x.font = grande; x.letterSpacing = '-6px';
    var w = x.measureText(dati.grande).width, sta = Math.min(1, (L - 2 * M - 130) / w);
    x.font = grande.replace('190', String(Math.floor(190 * sta)));
    x.fillText(dati.grande, M - 6, 330);
    w = x.measureText(dati.grande).width; x.letterSpacing = '0px';
    x.font = 'italic 850 74px Archivo'; x.fillText(dati.unita, M + w + 14, 330);
    x.fillStyle = C.tenue; x.font = '400 36px Archivo'; x.fillText(dati.sotto, M, 392);

    // La trama: una riga per mese, un tratto per giorno.
    var su = 450, alta = 50, passo = (L - 2 * M - 66) / 31;
    for (var m = 0; m < 12; m++) {
      var base = su + (m + 1) * alta;
      x.fillStyle = C.tenue; x.font = '400 24px Archivo'; x.fillText(dati.mesi[m], M, base);
      for (var g = 1; g <= new Date(r.anno, m + 1, 0).getDate(); g++) {
        var d = r.giorni[r.anno + '-' + String(m + 1).padStart(2, '0') + '-' + String(g).padStart(2, '0')];
        var h = d ? 10 + 32 * Math.min(1, d.min / 90) : 3, a = M + 66 + (g - 1) * passo, k = h * .158;
        x.globalAlpha = d ? 1 : .35; x.fillStyle = d ? C.z[d.z] : C.tenue;
        x.beginPath(); x.moveTo(a, base); x.lineTo(a + k, base - h); x.lineTo(a + k + passo * .62, base - h); x.lineTo(a + passo * .62, base); x.fill();
      }
      x.globalAlpha = 1;
    }

    var largo = (L - 2 * M) / dati.voci.length;
    dati.voci.forEach(function (v, k) {
      x.fillStyle = C.testo; x.font = numero; x.fillText(v[0], M + k * largo, 1160);
      x.fillStyle = C.tenue; x.font = piccolo; x.fillText(v[1], M + k * largo, 1204);
    });
    x.fillStyle = C.tenue; x.font = '400 26px Archivo'; x.fillText('Vortex Stride · Realizzato da Di Dio Pietro', M, 1290);
    return new Promise(function (ok) { tela.toBlob(ok, 'image/png'); });
  }

  /** Il foglio di condivisione del telefono; dove non c'e', si scarica. 'annullata' se ci si ripensa. */
  async function manda(blob, nome) {
    var f = new File([blob], nome, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return 'condivisa'; } catch (e) { if (e.name === 'AbortError') return 'annullata'; }
    }
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    return 'scaricata';
  }

  window.RecapImmagine = { disegna: disegna, manda: manda };
})();
