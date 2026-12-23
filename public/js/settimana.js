/**
 * settimana.js — i conti della pagina Pianifica
 *
 * Solo decisioni su righe di workout_plans, niente disegno: cosa c'e' in
 * ogni giorno, quanto pesa la settimana, cosa succede spostando una scheda.
 */
(function (radice) {
  'use strict';
  var nodo = typeof require === 'function';
  var Oggi = radice.Oggi || (nodo ? require('./oggi.js') : null), Sagoma = radice.Sagoma || (nodo ? require('./sagoma.js') : null);

  function lunedi(g) { return Oggi.piu(g, -((new Date(g + 'T12:00:00').getDay() + 6) % 7)); }

  /** Come sta una scheda, visto che giorno e'. */
  function stato(p, oggi) {
    var s = Oggi.stato(p);
    return s === 'da_fare' && Oggi.giornoDi(p) < oggi ? 'indietro' : s;
  }

  /**
   * I minuti che contano: quelli veri se e' fatta, quelli previsti se e' da
   * fare. Una scheda passata e mai svolta non e' carico: vale zero.
   * fatte: { id della scheda: riga di completed_workouts }
   */
  function minuti(p, fatte, oggi) {
    var s = stato(p, oggi);
    if (s === 'fatto') return Number((fatte[p.id] || {}).actual_duration) || Number(p.total_duration) || 0;
    return s === 'da_fare' ? Number(p.total_duration) || 0 : 0;
  }

  /** Una seduta forte: almeno cinque minuti da Z4 in su. Gli allunghi non fanno una seduta forte. */
  function forte(p) {
    if (p.activity_type !== 'running') return false;
    return Sagoma.daScheda(p).blocchi.reduce(function (t, b) { return t + (b.zona >= 4 && b.fase !== 'allungo' ? b.min : 0); }, 0) >= 5;
  }

  function giorni(lun, schede, fatte, oggi) {
    return [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var g = Oggi.piu(lun, i);
      var qui = schede.filter(function (p) { return Oggi.giornoDi(p) === g; }).map(function (p) {
        var s = stato(p, oggi);
        return { p: p, stato: s, min: minuti(p, fatte, oggi), forte: (s === 'fatto' || s === 'da_fare') && forte(p) };
      });
      return { iso: g, oggi: g === oggi, passato: g < oggi, schede: qui,
               min: qui.reduce(function (t, x) { return t + x.min; }, 0), forte: qui.some(function (x) { return x.forte; }) };
    });
  }

  function conti(gg) {
    var c = { min: 0, sedute: 0, forti: 0, riposi: 0 };
    gg.forEach(function (g) {
      c.min += g.min;
      if (g.forte) c.forti++;
      var fa = g.schede.filter(function (x) { return x.stato === 'fatto' || x.stato === 'da_fare'; }).length;
      c.sedute += fa;
      if (!fa && g.schede.some(function (x) { return x.stato === 'riposo'; })) c.riposi++;
    });
    return c;
  }

  /** Le coppie di giorni di fila tutti e due forti: [[g1, g2], ...]. */
  function fortiDiFila(gg) {
    var out = [];
    gg.forEach(function (g, i) { if (i && g.forte && gg[i - 1].forte) out.push([gg[i - 1].iso, g.iso]); });
    return out;
  }

  /**
   * Cosa succede portando p nel giorno g, dove ci sono gia' le schede "li".
   *   libero    non c'e' niente
   *   scambia   c'e' una scheda sola e ancora aperta: prende il posto di p
   *   aggiungi  c'e' altro (una seduta gia' fatta, piu' schede): si somma
   * Una scheda rimasta indietro non si scambia: l'altra finirebbe nel passato.
   */
  function mossa(p, li, oggi) {
    li = li.filter(function (x) { return x.id !== p.id; });
    if (!li.length) return { tipo: 'libero' };
    var s = Oggi.stato(li[0]);
    if (li.length === 1 && (s === 'da_fare' || s === 'riposo') && Oggi.giornoDi(p) >= oggi) return { tipo: 'scambia', con: li[0] };
    return { tipo: 'aggiungi', con: li[0] };
  }

  /** "21–27 dicembre", "28 dicembre – 3 gennaio" */
  function intervallo(lun) {
    var a = Oggi.dataLunga(lun).split(' '), b = Oggi.dataLunga(Oggi.piu(lun, 6)).split(' ');
    return a[2] === b[2] ? a[1] + '–' + b[1] + ' ' + b[2] : a[1] + ' ' + a[2] + ' – ' + b[1] + ' ' + b[2];
  }

  var Settimana = { lunedi: lunedi, stato: stato, minuti: minuti, forte: forte, giorni: giorni, conti: conti,
                    fortiDiFila: fortiDiFila, mossa: mossa, intervallo: intervallo };
  if (typeof module !== 'undefined' && module.exports) module.exports = Settimana;
  radice.Settimana = Settimana;
})(typeof window !== 'undefined' ? window : globalThis);
