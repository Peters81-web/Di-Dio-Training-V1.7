/**
 * recap-conti.js — un anno di allenamenti, in numeri
 *
 * I conti di base (zone, corse, record) sono quelli di conti.js: il recap
 * non deve mai dire un totale diverso dalle Statistiche.
 *
 * Non tocca la pagina e non legge il database, percio' si prova in Node.
 */
(function (radice) {
  'use strict';
  var nodo = typeof require === 'function';
  var Oggi = radice.Oggi || (nodo ? require('./oggi.js') : null), Conti = radice.Conti || (nodo ? require('./conti.js') : null);

  function piano(c) { return c.workout_plans || {}; }
  function giorno(c) { return Oggi.iso(new Date(c.completed_at)); }
  function due(n) { return String(n).padStart(2, '0'); }
  function media(v) { return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null; }

  /** A gennaio si guarda ancora l'anno appena finito. */
  function annoDaMostrare(oggi) { var a = Number(oggi.slice(0, 4)); return oggi.slice(5, 7) === '01' ? a - 1 : a; }

  function dellAnno(v, anno) { return v.filter(function (c) { return c.completed_at && giorno(c).slice(0, 4) === String(anno); }); }

  function mesi(v, anno, oggi) {
    return Array.from({ length: 12 }, function (_, i) {
      var m = anno + '-' + due(i + 1), t = Conti.totali(v.filter(function (c) { return giorno(c).slice(0, 7) === m; }));
      return { mese: i, n: t.n, min: t.min, km: t.km, attivi: t.attivi, futuro: m > oggi.slice(0, 7) };
    });
  }

  /**
   * Ogni giorno attivo: i minuti e il colore. Il colore e' la zona piu' alta
   * in cui, da li' in su, si e' passato almeno un quinto del tempo: con la
   * piu' frequente le ripetute sparirebbero. Solo palestra: 'forza'.
   */
  function giorni(v, profilo, H) {
    var out = {};
    v.forEach(function (c) {
      var g = giorno(c), d = out[g] = out[g] || { min: 0, zone: [0, 0, 0, 0, 0, 0], tot: 0, forza: 0 };
      var m = Number(c.actual_duration) || 0, z = Conti.zone(c, profilo, H);
      d.min += m;
      if (piano(c).activity_type === 'gym') d.forza += m;
      if (z) for (var i = 1; i <= 5; i++) { d.zone[i] += z.min[i]; d.tot += z.min[i]; }
    });
    Object.keys(out).forEach(function (g) {
      var d = out[g], z = 5, sopra = 0;
      if (d.tot) for (; z > 1; z--) { sopra += d.zone[z]; if (sopra >= d.tot / 5) break; }
      out[g] = { min: d.min, z: d.tot ? z : d.forza ? 'forza' : 1 };
    });
    return out;
  }

  /** I giorni attivi di fila, la volta che sono stati di piu'. null sotto i tre. */
  function serie(v) {
    var gg = Object.keys(v.reduce(function (o, c) { o[giorno(c)] = 1; return o; }, {})).sort(), best = null, da = null;
    gg.forEach(function (g, i) {
      if (!i || Oggi.piu(gg[i - 1], 1) !== g) da = g;
      var n = Oggi.distanza(da, g) + 1;
      if (n >= 3 && (!best || n > best.n)) best = { n: n, da: da, a: g };
    });
    return best;
  }

  /**
   * Le gare corse. "a ritmo gara" e "post-gara" non sono gare: conta come
   * comincia il titolo. Una maratona, mezza compresa, lo e' anche col nome
   * che le da' Garmin, se non e' la preparazione.
   */
  function eGara(nome) { return /^gara\b/i.test(nome) || /\bmaratona\b/i.test(nome) && !/\b(pre|prep|prova|verso|ritmo|preparazione)\b/i.test(nome); }
  function gare(v) {
    return Conti.corse(v).filter(function (c) {
      var pulito = radice.PlanDays && radice.PlanDays.cleanTitle;
      return eGara(String((pulito && pulito(c.nome)) || c.nome || '').trim());
    }).map(function (c) {
      var t = Oggi.titolo({ name: c.nome }).titolo.replace(/^gara\s+/i, '').replace(/^\S+\s+-\s+(?=.*maratona)/i, '');
      return Object.assign({}, c, { titolo: t.charAt(0).toUpperCase() + t.slice(1) });
    });
  }

  /**
   * Il passo A PARITA' DI BATTITO, all'inizio e adesso: e' il modo onesto di
   * dire se si va piu' forte, perche' un passo migliore con piu' battito e'
   * solo piu' fatica. Si confrontano le prime e le ultime n corse di almeno
   * venti minuti con la media in Z2, a non meno di sessanta giorni di distanza.
   */
  function motore(v, profilo, H) {
    if (!profilo || !H) return null;
    var f = Conti.corse(v).filter(function (c) { return c.min >= 20 && c.fc && H.zoneOf(c.fc, profilo.maxHr, profilo.restHr, profilo.zoneLowers) === 2; });
    var n = Math.min(10, Math.floor(f.length / 2));
    if (n < 5) return null;
    var g = function (li) {
      return { n: n, da: li[0].giorno, a: li[n - 1].giorno, fc: Math.round(media(li.map(function (c) { return c.fc; }))),
               passo: Math.round(li.reduce(function (s, c) { return s + c.min * 60; }, 0) / li.reduce(function (s, c) { return s + c.km; }, 0)) };
    };
    var prima = g(f.slice(0, n)), dopo = g(f.slice(-n));
    return Oggi.distanza(prima.a, dopo.da) >= 30 && Oggi.distanza(prima.da, dopo.a) >= 60 ? { prima: prima, dopo: dopo } : null;
  }

  /** Le notti dell'anno: la media, e il primo e l'ultimo mese con almeno dieci giorni. */
  function notti(metriche, anno) {
    var v = (metriche || []).filter(function (r) { return String(r.metric_date).slice(0, 4) === String(anno); });
    return [['sleep_minutes', 'sonno'], ['resting_hr', 'riposo'], ['hrv_rmssd', 'variabilita']].reduce(function (out, x) {
      var con = v.filter(function (r) { return Number(r[x[0]]) > 0; }), per = {};
      con.forEach(function (r) { var m = r.metric_date.slice(0, 7); (per[m] = per[m] || []).push(Number(r[x[0]])); });
      var pieni = Object.keys(per).filter(function (m) { return per[m].length >= 10; }).sort();
      out[x[1]] = con.length < 30 ? null : { n: con.length, media: media(con.map(function (r) { return Number(r[x[0]]); })),
        prima: pieni.length > 1 ? { mese: Number(pieni[0].slice(5)) - 1, v: media(per[pieni[0]]) } : null,
        dopo: pieni.length > 1 ? { mese: Number(pieni[pieni.length - 1].slice(5)) - 1, v: media(per[pieni[pieni.length - 1]]) } : null };
      return out;
    }, {});
  }

  function fai(sedute, metriche, anno, oggi, profilo, H) {
    var v = dellAnno(sedute, anno), mm = mesi(v, anno, oggi), rec = Conti.record(v);
    var primo = v.reduce(function (m, c) { var g = giorno(c); return !m || g < m ? g : m; }, null);
    return { anno: anno, sedute: v, totali: Conti.totali(v), mesi: mm, giorni: giorni(v, profilo, H), serie: serie(v), record: rec, gare: gare(v),
             motore: motore(v, profilo, H), notti: notti(metriche, anno), zone: Conti.zoneTotali(v, profilo, H), attivita: Conti.attivita(v),
             // Un anno che nell'app comincia ad anno iniziato non e' l'anno intero, e va detto.
             comincia: primo && primo.slice(5) > '01-31' ? primo : null, inCorso: String(anno) === oggi.slice(0, 4) };
  }

  var Recap = { fai: fai, annoDaMostrare: annoDaMostrare, mesi: mesi, giorni: giorni, serie: serie, gare: gare, motore: motore, notti: notti };
  if (typeof module !== 'undefined' && module.exports) module.exports = Recap;
  radice.Recap = Recap;
})(typeof window !== 'undefined' ? window : globalThis);
