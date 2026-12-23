/**
 * sagoma.js — la forma di un allenamento
 *
 * Una seduta diventa una fila di blocchi: larghezza = minuti, altezza =
 * intensita'. Tre fonti:
 *   daScheda(piano)          il testo della scheda, prima di allenarsi
 *   daTracciato(serie, zona) il battito vero, dopo
 *   compatta(blocchi, n)     la versione piccola per la settimana
 *
 * IL TESTO SI LEGGE, NON SI INDOVINA. Le schede sono scritte in modo
 * regolare ("3 x 6' ... recupero 2'", "15' facili in Z2 + 3 allunghi da
 * 20\""). Si riconoscono queste forme; dove non se ne trova nessuna si
 * disegna un blocco unico lungo quanto la seduta e si dichiara
 * certa:false, cosi' la pagina puo' non spacciarlo per la struttura vera.
 *
 * Non tocca la pagina e non legge il database: riceve dati e restituisce
 * dati o markup, percio' si prova in Node.
 */
(function (radice) {
  'use strict';

  var DUR = "(\\d+)(?:-(\\d+))?(?:'(?:\\s?(\\d+)\")?|(\"))";

  function pulisci(t) {
    return String(t == null ? '' : t)
      .replace(/[\u2032\u2019\u2018]/g, "'").replace(/[\u2033\u201C\u201D]/g, '"')
      .replace(/\u00D7/g, 'x')
      // Il coach dell'app scrive "- **5 x 3 min** forti": stesso allenamento,
      // altra grafia. Il recupero in secondi va letto come secondi.
      .replace(/\*\*/g, '').replace(/^\s*[-*\u2022]\s+/gm, '')
      .replace(/(\d)\s*(?:minuti|minuto|min)\b(?!\s*\/)/gi, "$1'").replace(/(\d)\s*(?:secondi|sec|s)\b/gi, '$1"');
  }

  /** Minuti da un risultato di DUR che comincia al gruppo k. */
  function minuti(m, k) {
    var v = Number(m[k]);
    if (m[k + 1]) v = (v + Number(m[k + 1])) / 2;   // "6-8'" vale 7
    if (m[k + 3]) return v / 60;                      // solo secondi
    return v + (m[k + 2] ? Number(m[k + 2]) / 60 : 0);
  }

  function durataIn(testo, re) {
    var m = new RegExp(re + DUR, 'i').exec(testo);
    return m ? minuti(m, 1) : null;
  }

  function zonaDi(testo, predefinita) {
    var z = testo.match(/Z[1-5]/gi);
    if (z) return Math.max.apply(null, z.map(function (x) { return Number(x[1]); }));
    if (/cammin|corsett|trott|lent|sciolt/i.test(testo)) return 1;
    if (/facil/i.test(testo)) return 2;
    return predefinita;
  }

  var b = function (min, zona, fase, rip) {
    var o = { min: Math.round(min * 100) / 100, zona: zona, fase: fase };
    if (rip) o.rip = rip;
    return o;
  };

  /** Le ripetute: serie, tempo o metri. null se non ce ne sono. */
  function ripetute(testo, contesto) {
    var forte = /vo2|billat|30\/30/i.test(contesto) ? 5 : 4;
    var out = [], i, k;

    var serie = new RegExp('(\\d+)\\s*serie\\s*da\\s*(\\d+)\\s*x\\s*\\(\\s*' + DUR +
                           '[^+)]*\\+\\s*' + DUR, 'i').exec(testo);
    if (serie) {
      var pausa = new RegExp(DUR + '[^.]{0,30}tra le serie', 'i').exec(testo);
      for (k = 0; k < Number(serie[1]); k++) {
        if (k) out.push(b(pausa ? minuti(pausa, 1) : 3, 1, 'recupero'));
        for (i = 0; i < Number(serie[2]); i++) {
          out.push(b(minuti(serie, 3), forte, 'ripetuta', k * Number(serie[2]) + i + 1));
          out.push(b(minuti(serie, 7), 1, 'recupero'));
        }
      }
      return out;
    }

    var n = 0, dura = 0;
    var aTempo = /(\d+)\s*x\s*(\d+)\s*'/i.exec(testo);
    var aMetri = /(\d+)\s*x\s*(\d{3,4})\s*m\b/i.exec(testo);
    if (aTempo) { n = Number(aTempo[1]); dura = Number(aTempo[2]); }
    else if (aMetri) {
      var passo = /(\d):(\d\d)(?:-\d:\d\d)?\s*(?:min)?\s*\/\s*km/.exec(testo) ||
                  /(\d):(\d\d)(?:-\d:\d\d)?\s*(?:min)?\s*\/\s*km/.exec(contesto);
      var alKm = passo ? Number(passo[1]) + Number(passo[2]) / 60 : 5.5;
      n = Number(aMetri[1]); dura = Number(aMetri[2]) / 1000 * alKm;
    }
    // Un limite di buon senso: "2 x 45'" di un circuito o un numero
    // letto male non deve riempire lo schermo di blocchi.
    if (!n || n > 30 || n * dura > 180) return null;
    var rec = durataIn(testo, 'recupero\\s+(?:di\\s+)?');
    if (rec === null) rec = 2;
    for (i = 1; i <= n; i++) {
      out.push(b(dura, forte, 'ripetuta', i));
      if (i < n) out.push(b(rec, 1, 'recupero'));
    }
    return out;
  }

  /** Una fase scritta per esteso: "10' in Z1 + 3 allunghi da 20\"". */
  function continui(testo, fase, predefinita) {
    var out = [];
    testo.replace(/^\s*\d+'\s*:/, '')           // "12': 5' camminata + ..." e' il totale
      .replace(/\([^)]*\)/g, ' ')
      .split(/\.\s|\.$|\n|;|\s\+\s/)
      .forEach(function (frase) {
        var al = /(\d+)\s+allungh[io]\s+(?:da\s+)?(\d+)(?:-\d+)?"/i.exec(frase);
        if (al && Number(al[1]) <= 20) {
          var rec = durataIn(frase, '(?:recupero|con)\\s+(?:di\\s+)?');
          for (var i = 0; i < Number(al[1]); i++) {
            out.push(b(Number(al[2]) / 60, 4, 'allungo', i + 1));
            out.push(b(rec === null ? 1 : rec, 1, 'recupero'));
          }
          return;
        }
        if (/stretching|mobilit/i.test(frase)) return;
        // La durata deve APRIRE la frase: "Fino al 30' resta sotto 138"
        // parla di un momento, non di un blocco.
        var m = new RegExp('^\\s*(?:(?:primi|poi|camminata|corsetta|corsa)\\s+)?' + DUR, 'i').exec(frase);
        if (!m) return;
        var min = minuti(m, 1);
        if (min >= 1 && min <= 240) out.push(b(min, zonaDi(frase, predefinita), fase));
      });
    return out;
  }

  function somma(bl) { return bl.reduce(function (s, x) { return s + x.min; }, 0); }

  function daScheda(piano) {
    var p = piano || {}, durata = Number(p.total_duration) || 0, tipo = p.activity_type;
    if (p.status === 'riposo' || (!durata && !p.main_phase)) return { blocchi: [], certa: true };

    if (tipo === 'gym') {
      return { blocchi: [1, 2, 3, 4].map(function () { return b((durata || 40) / 4, 'forza', 'centrale'); }),
               certa: false };
    }
    if (tipo !== 'running') {
      return { blocchi: [b(durata || 30, tipo === 'cycling' ? 2 : 1, 'centrale')], certa: false };
    }

    // Il circuito a terra dopo la corsa non fa parte della corsa.
    var centro = pulisci(p.main_phase)
      .split(/(?:^|[.\n])\s*(?:poi|dopo la corsa,?)\s+(?:un\s+)?(?:circuito|blocco)/i)[0];
    var titolo = pulisci(p.name);
    var prima = continui(pulisci(p.warmup), 'riscaldamento', 1);
    var dopo  = continui(pulisci(p.cooldown), 'defaticamento', 1);
    var mezzo = ripetute(centro, titolo + ' ' + centro) || continui(centro, 'centrale', 2);
    var certa = mezzo.length > 0;
    if (!certa) {
      var resta = Math.max(5, (durata || 30) - somma(prima) - somma(dopo));
      mezzo = [b(resta, /\bgara\b/i.test(titolo) ? 4 : zonaDi(centro, 2), 'centrale')];
    }
    return { blocchi: prima.concat(mezzo, dopo), certa: certa };
  }

  /**
   * Il battito in n colonne. zona(bpm) arriva da HrModel, che conosce il
   * profilo: qui non si ricalcolano confini.
   */
  function daTracciato(serie, zona, n) {
    if (!Array.isArray(serie) || serie.length < 2) return [];
    n = n || 64;
    var t0 = Number(serie[0][0]), t1 = Number(serie[serie.length - 1][0]);
    if (!(t1 > t0)) return [];
    var acc = [], i;
    for (i = 0; i < n; i++) acc.push({ s: 0, k: 0 });
    serie.forEach(function (x) {
      var bpm = Number(x[1]);
      if (!(bpm > 0)) return;
      var c = acc[Math.min(n - 1, Math.floor((Number(x[0]) - t0) / (t1 - t0) * n))];
      if (c) { c.s += bpm; c.k++; }
    });
    // Un buco nel tracciato resta un buco: inventare un battito
    // disegnerebbe uno sforzo che nessuno ha misurato.
    var v = acc.map(function (c) { return c.k ? Math.round(c.s / c.k) : null; });
    var noti = v.filter(function (x) { return x !== null; });
    var lo = Math.min.apply(null, noti) - 8, hi = Math.max.apply(null, noti);
    return v.map(function (x) {
      return x === null ? { bpm: null, h: 0, zona: 0 }
        : { bpm: x, h: Math.round((x - lo) / (hi - lo) * 1000) / 10, zona: zona(x) || 1 };
    });
  }

  /**
   * Una seduta fatta. Vale il battito, se c'e'; altrimenti la struttura
   * scritta nella scheda, portata ai minuti veri; altrimenti un blocco
   * solo alla zona della media. c: completed_workouts, p: la scheda.
   */
  function daCompletato(c, p, zona) {
    var min = Number(c.actual_duration) || Number(p.total_duration) || 0, forza = p.activity_type === 'gym';
    if (forza) return min ? [b(min, 'forza', 'centrale')] : [];
    var serie = p.hr_series;
    if (typeof serie === 'string') { try { serie = JSON.parse(serie); } catch (e) { serie = null; } }
    var tr = daTracciato(serie, zona, 24).filter(function (x) { return x.zona; });
    if (tr.length) return tr.map(function (x) { return b((min || 30) / tr.length, x.zona, 'centrale'); });
    var s = daScheda(p), tot = somma(s.blocchi);
    if (s.certa && tot) {
      return min ? s.blocchi.map(function (x) { return b(x.min * min / tot, x.zona, x.fase, x.rip); }) : s.blocchi;
    }
    return min ? [b(min, (c.heart_rate_avg > 0 && zona(c.heart_rate_avg)) || 1, 'centrale')] : [];
  }

  /**
   * n colonne uguali. In ciascuna vince la zona piu' alta in cui, DA LI' IN
   * SU, si sia passato almeno un quarto del tempo (un minuto in Z4 e uno
   * in Z5 fanno due minuti forti, non due episodi trascurabili): con la media, tre ripetute dure in mezzo a
   * mezz'ora facile sparirebbero, e sono la ragione della seduta.
   */
  function compatta(blocchi, n) {
    var tot = somma(blocchi), out = [], i;
    if (!tot) return [{ min: 1, zona: 0 }, { min: 1, zona: 0 }, { min: 1, zona: 0 }];
    for (i = 0; i < n; i++) {
      var da = tot * i / n, a = tot * (i + 1) / n, t = 0, peso = {};
      blocchi.forEach(function (x) {
        var dentro = Math.min(a, t + x.min) - Math.max(da, t);
        if (dentro > 0) peso[x.zona] = (peso[x.zona] || 0) + dentro;
        t += x.min;
      });
      if (peso.forza >= (a - da) / 2) { out.push({ min: 1, zona: 'forza' }); continue; }
      for (var z = 5, sopra = 0; z > 0; z--) {
        sopra += peso[z] || 0;
        if (sopra >= (a - da) / 4 - 1e-9) break;
      }
      out.push({ min: 1, zona: z });
    }
    return out;
  }

  function parola(n, una, tante) { return n + ' ' + (n === 1 ? una : tante); }

  /**
   * La sagoma detta a parole, per chi non la vede. durata: quella scritta
   * nella scheda, che i blocchi possono superare di qualche minuto; due
   * totali diversi nella stessa pagina sembrerebbero un errore.
   */
  function descrivi(blocchi, durata) {
    if (!blocchi.length) return 'Riposo';
    var tot = Number(durata) || Math.round(somma(blocchi));
    var rip = blocchi.filter(function (x) { return x.fase === 'ripetuta'; });
    var all = blocchi.filter(function (x) { return x.fase === 'allungo'; });
    var pezzi = [parola(tot, 'minuto', 'minuti')];
    if (rip.length) {
      var m = Math.floor(rip[0].min), s = Math.round((rip[0].min - m) * 60);
      if (s === 60) { m++; s = 0; }
      pezzi.push(parola(rip.length, 'ripetuta', 'ripetute') + ' da ' +
        [m ? parola(m, 'minuto', 'minuti') : '', s ? parola(s, 'secondo', 'secondi') : '']
          .filter(Boolean).join(' e '));
    }
    if (all.length) pezzi.push(parola(all.length, 'allungo', 'allunghi'));
    if (blocchi[0].zona === 'forza') pezzi.push('forza');
    else if (!rip.length) {
      pezzi.push('zona ' + blocchi.reduce(function (a, x) { return x.min > a.min ? x : a; }).zona);
    }
    return pezzi.join(', ');
  }

  function primi(min) {
    var m = Math.floor(min + 1e-9), s = Math.round((min - m) * 60);
    if (s === 60) { m++; s = 0; }
    return (m ? m + '\u2032' : '') + (s ? (m ? ' ' : '') + s + '\u2033' : '');
  }

  /** Le tre scritte sotto la sagoma: prima, ripetute, dopo. null se non ce ne sono. */
  function didascalia(blocchi) {
    var rip = blocchi.filter(function (x) { return x.fase === 'ripetuta'; });
    if (!rip.length) return null;
    var i = blocchi.indexOf(rip[0]), f = blocchi.lastIndexOf(rip[rip.length - 1]);
    var rec = blocchi.slice(i, f).filter(function (x) { return x.fase === 'recupero'; })[0];
    var fuori = function (v) {
      var m = Math.round(somma(v));
      return m ? m + '\u2032 facili' : '';
    };
    return { prima: fuori(blocchi.slice(0, i)),
             centro: rip.length + ' \u00D7 ' + primi(rip[0].min) + (rec ? ', recupero ' + primi(rec.min) : ''),
             dopo: fuori(blocchi.slice(f + 1)) };
  }

  function attr(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /** opz: { mini: colonne, battiti: true, etichetta: testo } */
  function html(blocchi, opz) {
    var o = opz || {}, voci = o.mini ? compatta(blocchi, o.mini) : blocchi;
    var classe = 'vs-sagoma' + (o.mini ? ' vs-sagoma--mini' : '') + (o.battiti ? ' vs-sagoma--battiti' : '');
    return '<div class="' + classe + '" role="img" aria-label="' +
      attr(o.etichetta || (o.battiti ? 'Frequenza cardiaca' : descrivi(blocchi))) + '">' +
      voci.map(function (x) {
        return '<span class="vs-sagoma__b" data-z="' + attr(x.zona) + '" style="' +
          (o.battiti ? '--h:' + Number(x.h) + '%' : '--m:' + Number(x.min)) + '"></span>';
      }).join('') + '</div>';
  }

  var Sagoma = { daScheda: daScheda, daTracciato: daTracciato, daCompletato: daCompletato, compatta: compatta,
                 descrivi: descrivi, didascalia: didascalia, html: html };
  if (typeof module !== 'undefined' && module.exports) module.exports = Sagoma;
  else radice.Sagoma = Sagoma;
})(typeof window !== 'undefined' ? window : this);
