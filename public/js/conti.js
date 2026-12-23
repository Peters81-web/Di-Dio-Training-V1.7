/**
 * conti.js — i numeri della pagina Statistiche
 *
 * Solo calcoli, su righe di completed_workouts (con la scheda collegata in
 * workout_plans) e di workout_plans. Il disegno sta in statistiche.js.
 *
 * TRE ERRORI CHE LA PAGINA PRECEDENTE FACEVA, e che qui non si rifanno:
 *  - l'aderenza guardava solo "status": decine di sedute fatte hanno
 *    completed=true e status rimasto 'da_fare', e sparivano dal conto. E
 *    una scheda passata, ne' fatta ne' segnata, non pesava niente.
 *  - il tempo in zona attribuiva tutta la seduta alla zona della MEDIA:
 *    un intervallato fra Z2 e Z5 risultava tutto Z3.
 *  - i chilometri della bici si sommavano a quelli di corsa.
 */
(function (radice) {
  'use strict';
  var Oggi = radice.Oggi || (typeof require === 'function' ? require('./oggi.js') : null);

  function piano(c) { return c.workout_plans || {}; }
  function giorno(c) { return Oggi.iso(new Date(c.completed_at)); }
  function lunedi(g) { return Oggi.piu(g, -((new Date(g + 'T12:00:00').getDay() + 6) % 7)); }
  function num(v) { return Number(v) || 0; }
  function somma(v, f) { return v.reduce(function (s, x) { return s + num(f(x)); }, 0); }
  function eCorsa(c) { return piano(c).activity_type === 'running'; }

  function fra(v, da, a) {
    return v.filter(function (c) { var g = giorno(c); return g >= da && g <= a; });
  }

  function totali(v) {
    var attivi = {};
    v.forEach(function (c) { attivi[giorno(c)] = true; });
    return { n: v.length, attivi: Object.keys(attivi).length,
             min: somma(v, function (c) { return c.actual_duration; }),
             kcal: somma(v, function (c) { return c.calories_burned; }),
             km: Math.round(somma(v.filter(eCorsa), function (c) { return c.distance; }) * 10) / 10 };
  }

  /**
   * Il periodo scelto e quello lungo uguale subito prima. giorni = 0: tutto.
   * Il confronto e' null se i dati non coprono anche il periodo prima:
   * "+100%" rispetto a mesi in cui l'app non c'era non dice niente.
   */
  function periodo(v, giorni, oggi) {
    if (!giorni) return { ora: totali(v), prima: null, sedute: v, da: null };
    var da = Oggi.piu(oggi, -(giorni - 1)), primaDa = Oggi.piu(da, -giorni);
    var sedute = fra(v, da, oggi);
    var coperto = v.some(function (c) { return giorno(c) <= primaDa; });
    return { ora: totali(sedute), prima: coperto ? totali(fra(v, primaDa, Oggi.piu(da, -1))) : null,
             sedute: sedute, da: da };
  }

  function variazione(ora, prima) {
    return prima > 0 ? Math.round((ora - prima) / prima * 100) : null;
  }

  // ── Zone ──────────────────────────────────────────────────────

  /**
   * Minuti in Z1..Z5 di una seduta: [null, z1..z5], piu' la provenienza.
   * Il battito vero; poi i secondi gia' contati da Garmin; per ultima la
   * media, che mette tutto in una zona sola. null per la palestra (le zone
   * parlano di resistenza) e quando il battito manca del tutto.
   */
  function zone(c, profilo, H) {
    var p = piano(c), min = num(c.actual_duration);
    if (p.activity_type === 'gym' || !min || !profilo || !H) return null;
    var leggi = function (x) { if (typeof x !== 'string') return x; try { return JSON.parse(x); } catch (e) { return null; } };
    var secondi = null, via = null;
    var tz = H.timeInZones(leggi(p.hr_series), profilo.maxHr, profilo.restHr, profilo.zoneLowers);
    if (tz && tz.total > 0) { secondi = tz.secs; via = 'battito'; }
    else {
      var g = leggi(p.garmin_zone_seconds);
      if (Array.isArray(g) && g.length >= 6) { secondi = g; via = 'garmin'; }
    }
    var tot = secondi ? somma(secondi, function (x) { return x; }) : 0;
    if (!tot) {
      var z = c.heart_rate_avg > 0 ? H.zoneOf(c.heart_rate_avg, profilo.maxHr, profilo.restHr, profilo.zoneLowers) : null;
      if (!z) return null;
      secondi = [null, 0, 0, 0, 0, 0]; secondi[z] = 1; tot = 1; via = 'media';
    }
    return { via: via, min: [null, 1, 2, 3, 4, 5].map(function (z) { return z && num(secondi[z]) / tot * min; }) };
  }

  /** Il totale del periodo, con la quota facile (Z1 e Z2) e da dove viene. */
  function zoneTotali(v, profilo, H) {
    var out = { min: [null, 0, 0, 0, 0, 0], tot: 0, facile: 0, sedute: 0, vere: 0 };
    v.forEach(function (c) {
      var z = zone(c, profilo, H);
      if (!z) return;
      out.sedute++;
      if (z.via !== 'media') out.vere++;
      for (var i = 1; i <= 5; i++) { out.min[i] += z.min[i]; out.tot += z.min[i]; }
    });
    if (out.tot) out.facile = Math.round((out.min[1] + out.min[2]) / out.tot * 100);
    return out;
  }

  // ── Colonne nel tempo ─────────────────────────────────────────

  var MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  function breve(g) { return Number(g.slice(8)) + ' ' + MESI[Number(g.slice(5, 7)) - 1]; }

  /**
   * Una colonna per giorno (7 giorni), per settimana, o per mese quando le
   * settimane sarebbero piu' di ventisei e non si toccherebbero col dito.
   * Le settimane sono INTERE anche se il periodo comincia di mercoledi':
   * una colonna tagliata sembrerebbe una settimana scarica. Quelle vuote ci
   * sono: un buco e' un'informazione.
   */
  function colonne(v, giorni, oggi, profilo, H) {
    var primo = v.reduce(function (m, c) { var g = giorno(c); return g < m ? g : m; }, oggi);
    var da = giorni ? Oggi.piu(oggi, -(giorni - 1)) : primo, out = [], g;
    if (giorni === 7) {
      for (g = da; g <= oggi; g = Oggi.piu(g, 1)) {
        out.push({ da: g, a: g, corta: Oggi.dataLunga(g).slice(0, 3), lunga: Oggi.dataLunga(g) });
      }
    } else if ((new Date(oggi) - new Date(da)) / 604800000 <= 26) {
      for (g = lunedi(da); g <= oggi; g = Oggi.piu(g, 7)) {
        var fine = Oggi.piu(g, 6);
        out.push({ da: g, a: fine, corta: breve(g), lunga: breve(g) + ' – ' + breve(fine) });
      }
    } else {
      for (g = da.slice(0, 8) + '01'; g <= oggi; g = Oggi.piu(g, 32).slice(0, 8) + '01') {
        out.push({ da: g, a: Oggi.piu(Oggi.piu(g, 32).slice(0, 8) + '01', -1),
                   corta: MESI[Number(g.slice(5, 7)) - 1], lunga: MESI[Number(g.slice(5, 7)) - 1] + ' ' + g.slice(0, 4) });
      }
    }
    out.forEach(function (k) {
      var qui = fra(v, k.da, k.a), t = totali(qui);
      k.n = t.n; k.min = t.min; k.km = t.km; k.kcal = t.kcal;
      k.inCorso = k.da !== k.a && k.a > oggi;
      // Il tempo, diviso per intensita'. "senza" e' cio' che non ha battito.
      k.parti = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, forza: 0, senza: 0 };
      qui.forEach(function (c) {
        var m = num(c.actual_duration), z = zone(c, profilo, H);
        if (piano(c).activity_type === 'gym') k.parti.forza += m;
        else if (!z) k.parti.senza += m;
        else for (var i = 1; i <= 5; i++) k.parti[i] += z.min[i];
      });
    });
    return out;
  }

  /** Tacche tonde: [0, passo, 2 passi...] fino a coprire il massimo, al piu' quattro intervalli. */
  function tacche(max, minuti) {
    var passi = minuti ? [10, 15, 30, 60, 120, 180, 300, 600, 1200, 3000]
      : [1, 2, 5, 10, 20, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];
    var p = passi.filter(function (x) { return max / x <= 4; })[0] || max / 4, out = [0];
    while (out[out.length - 1] < max) out.push(out[out.length - 1] + p);
    return out.length > 1 ? out : [0, p];
  }

  // ── Aderenza ──────────────────────────────────────────────────

  /**
   * Le schede del coach fra due date, una per una e in ordine. Non quelle
   * scritte a mano o importate: nascono gia' fatte e gonfierebbero il
   * risultato. Quella di oggi conta solo se e' gia' decisa: c'e' ancora tempo.
   */
  function aderenza(piani, da, oggi) {
    var voci = piani.filter(function (p) {
      var g = String(p.scheduled_date || '').slice(0, 10);
      return p.source === 'ai' && g && g <= oggi && (!da || g >= da) &&
             !(g === oggi && Oggi.stato(p) === 'da_fare');
    }).map(function (p) {
      var s = Oggi.stato(p);
      return { giorno: p.scheduled_date.slice(0, 10), nome: p.name, stato: s === 'da_fare' ? 'indietro' : s };
    }).sort(function (a, b) { return a.giorno.localeCompare(b.giorno); });
    var conta = { fatto: 0, riposo: 0, saltato: 0, indietro: 0 };
    voci.forEach(function (x) { conta[x.stato]++; });
    return { voci: voci, conta: conta,
             pct: voci.length ? Math.round((conta.fatto + conta.riposo) / voci.length * 100) : null };
  }

  // ── Corse, attivita', record ──────────────────────────────────

  /** Le corse da un chilometro in su, col passo in secondi al km. */
  function corse(v) {
    return v.filter(function (c) { return eCorsa(c) && num(c.distance) >= 1 && num(c.actual_duration) > 0; })
      .map(function (c) {
        return { id: c.id, giorno: giorno(c), quando: c.completed_at, nome: piano(c).name, km: num(c.distance), min: num(c.actual_duration),
                 fc: c.heart_rate_avg || null, passo: Math.round(num(c.actual_duration) * 60 / num(c.distance)) };
      })
      .sort(function (a, b) { return new Date(a.quando) - new Date(b.quando); });
  }

  /** Media delle ultime n, dalla n-esima in poi: prima non e' ancora una media di n. */
  function mediaMobile(valori, n) {
    return valori.map(function (_, i) {
      return i < n - 1 ? null : somma(valori.slice(i - n + 1, i + 1), function (x) { return x; }) / n;
    });
  }

  function attivita(v) {
    var m = {};
    v.forEach(function (c) {
      var t = piano(c).activity_type || 'altro';
      m[t] = m[t] || { tipo: t, n: 0, min: 0 };
      m[t].n++; m[t].min += num(c.actual_duration);
    });
    return Object.keys(m).map(function (t) { return m[t]; }).sort(function (a, b) { return b.min - a.min; });
  }

  /** I migliori di sempre. null dove non c'e' niente da vantare. */
  function record(v) {
    var meglio = function (lista, f) { return lista.reduce(function (m, x) { return !m || f(x) > f(m) ? x : m; }, null); };
    var c = corse(v);
    return { lunga: meglio(c, function (x) { return x.km; }),
             veloce: meglio(c.filter(function (x) { return x.km >= 5; }), function (x) { return -x.passo; }),
             settimana: settimanaMigliore(v) };
  }

  function settimanaMigliore(v) {
    var m = {};
    v.filter(eCorsa).forEach(function (c) { var l = lunedi(giorno(c)); m[l] = (m[l] || 0) + num(c.distance); });
    return Object.keys(m).reduce(function (b, l) {
      return m[l] > 0 && (!b || m[l] > b.km) ? { da: l, a: Oggi.piu(l, 6), km: Math.round(m[l] * 10) / 10 } : b;
    }, null);
  }

  var Conti = { periodo: periodo, variazione: variazione, totali: totali, zone: zone, zoneTotali: zoneTotali, colonne: colonne,
                tacche: tacche, aderenza: aderenza, corse: corse, mediaMobile: mediaMobile, attivita: attivita,
                record: record, breve: breve };
  if (typeof module !== 'undefined' && module.exports) module.exports = Conti;
  radice.Conti = Conti;
})(typeof window !== 'undefined' ? window : globalThis);
