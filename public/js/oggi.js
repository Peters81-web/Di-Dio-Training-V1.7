/**
 * oggi.js — cosa mostrare nella pagina Oggi
 *
 * Solo decisioni, nessun disegno: che titolo dare alla seduta, quali
 * numeri tirarne fuori, com'e' messa la settimana, cosa viene dopo. Il
 * markup sta in dashboard.js, cosi' queste scelte si provano in Node.
 *
 * LE DATE SONO STRINGHE LOCALI 'AAAA-MM-GG'. toISOString() da' il giorno
 * di Greenwich: in Italia, fino all'una di notte (alle due d'estate), e'
 * ancora ieri, e la pagina mostrava la scheda del giorno prima.
 */
(function (radice) {
  'use strict';

  var NOMI  = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
  var CORTI = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
  var MESI  = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
               'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  function due(n) { return String(n).padStart(2, '0'); }

  function iso(d) {
    return d.getFullYear() + '-' + due(d.getMonth() + 1) + '-' + due(d.getDate());
  }

  // Mezzogiorno: lontano da mezzanotte, il cambio dell'ora non sposta il giorno.
  function data(s) { return new Date(String(s).slice(0, 10) + 'T12:00:00'); }

  function piu(s, n) { var d = data(s); d.setDate(d.getDate() + n); return iso(d); }

  function distanza(da, a) { return Math.round((data(a) - data(da)) / 86400000); }

  /** Il giorno a cui la scheda si riferisce, o null. */
  function giornoDi(p) {
    if (/^\d{4}-\d{2}-\d{2}/.test(String(p.scheduled_date || ''))) return p.scheduled_date.slice(0, 10);
    if (!p.completed_at) return null;
    var d = new Date(p.completed_at);
    return isNaN(d.getTime()) ? null : iso(d);
  }

  function aParole(s, oggi) {
    var n = distanza(oggi, s), d = data(s);
    if (n === 0) return 'Oggi';
    if (n === 1) return 'Domani';
    if (n === -1) return 'Ieri';
    var testo = NOMI[d.getDay()] + ' ' + d.getDate();
    return Math.abs(n) < 7 ? testo : testo + ' ' + MESI[d.getMonth()];
  }

  function dataLunga(s) {
    var d = data(s);
    return NOMI[d.getDay()] + ' ' + d.getDate() + ' ' + MESI[d.getMonth()];
  }

  function stato(p) {
    // completed comanda: decine di righe vecchie sono completed=true con
    // status rimasto 'da_fare'.
    if (p.completed || p.status === 'completato') return 'fatto';
    if (p.status === 'riposo') return 'riposo';
    if (p.status === 'saltato') return 'saltato';
    return 'da_fare';
  }

  // ── Titolo ────────────────────────────────────────────────────

  function maiuscola(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function tipografia(s) {
    // Spazi che non vanno a capo: "3 ×" su una riga e "6′" sotto non si legge.
    return s.replace(/(\d)\s*x\s*(?=\d)/g, '$1\u00A0×\u00A0')
            .replace(/(\d)\s*['\u2019]/g, '$1′').replace(/(\d)\s*["\u201D]/g, '$1″');
  }

  /**
   * "23 Dicembre – Corsa qualità: soglia 3 x 6' (5:30-5:35/km, su strada)"
   * diventa "Soglia 3 × 6′". Quello che si toglie resta nel dettaglio: qui
   * serve riconoscere la seduta a colpo d'occhio, non rileggerla.
   */
  function titolo(p) {
    var intero = String((p && p.name) || '').trim();
    var pulitore = radice.PlanDays && radice.PlanDays.cleanTitle;
    var s = (pulitore && pulitore(intero)) || intero, sotto = '', m;

    m = /^(.+?)\s+[—–-]\s+\d{1,2}\s+\S+\s+\d{4}\s+·\s+(\d{1,2}:\d{2})/.exec(s);
    if (m) return { titolo: m[1], sotto: 'alle ' + m[2] };

    s = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    m = /^(?:allenamento in casa|palestra)\s*[–—-]\s*(.+)$/i.exec(s);
    if (m) s = m[1];
    m = /^(corsa qualità|gara)\s*:\s*(.+)$/i.exec(s);
    if (m) { s = m[2]; if (/^gara$/i.test(m[1])) sotto = 'Gara'; }

    m = /^(.+?)(?:\s*:\s+|\s+\+\s+|\s+[–—]\s+)(.+)$/.exec(s);
    if (m) { s = m[1]; sotto = sotto || m[2]; }

    return { titolo: tipografia(maiuscola(s.trim())) || 'Allenamento',
             sotto: tipografia(maiuscola(sotto.trim())) };
  }

  /**
   * I titoli del coach cominciano con la data: "24 Dicembre – Corsa facile".
   * Spostando la scheda si sposta anche quella, o direbbe un altro giorno.
   */
  function nomeSpostato(nome, da, a) {
    if (!da || !a || da === a || !radice.PlanDays || radice.PlanDays.parsePlanDate(nome, da) !== da) return nome;
    var d = data(a);
    return String(nome).replace(/^\d{1,2}\s+[a-zà-ù]+/i, d.getDate() + ' ' + maiuscola(MESI[d.getMonth()]));
  }

  // ── Numeri della seduta ───────────────────────────────────────

  function intervallo(m) { return m[1] + (m[2] ? '–' + m[2] : ''); }

  /**
   * Al massimo tre dati, solo quelli scritti davvero nella scheda: tre
   * stanno in una riga di telefono. Lo sforzo percepito viene per ultimo,
   * perche' passo e tetto cardiaco dicono la stessa cosa in modo misurabile.
   */
  function dati(p) {
    var out = [], centro = String(p.main_phase || ''), m;
    var testo = String(p.name || '') + ' ' + centro;

    if (p.activity_type === 'running') {
      m = /(\d:\d\d)(?:\s*[-–]\s*(\d:\d\d))?\s*(?:min)?\s*\/\s*km/.exec(testo);
      if (m) out.push({ valore: intervallo(m), etichetta: 'passo al km' });
    }
    if (p.total_duration > 0) out.push({ valore: p.total_duration + '′', etichetta: 'in tutto' });

    if (p.activity_type === 'gym') {
      var n = (centro.match(/(?:^|\n)\s*\d{1,2}[).]\s+\S/g) || []).length;
      if (n > 1) out.push({ valore: String(n), etichetta: 'esercizi' });
    } else {
      m = /tetto(?:\s+fc)?\s*:?\s*(\d{3})/i.exec(centro) || /fc\s+(?:sotto|<)\s*(\d{3})/i.exec(centro) ||
          /\(\s*fc\s*<\s*(\d{3})/i.exec(centro);
      if (m) out.push({ valore: m[1], etichetta: 'tetto, bpm' });
    }
    m = /rpe\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?/i.exec(centro);
    if (m) out.push({ valore: intervallo(m), etichetta: 'sforzo su 10' });
    return out.slice(0, 3);
  }

  /** I numeri di una seduta fatta. c e' la riga di completed_workouts. */
  function datiFatti(p, c) {
    c = c || {};
    var out = [], min = c.actual_duration || p.total_duration, km = Number(c.distance) || 0;
    if (km > 0) out.push({ valore: (Math.round(km * 100) / 100).toString().replace('.', ','), etichetta: 'chilometri' });
    if (min > 0) out.push({ valore: min + '′', etichetta: 'in tutto' });
    if (km > 0 && min > 0 && p.activity_type === 'running') {
      var s = Math.round(min * 60 / km);
      out.push({ valore: Math.floor(s / 60) + ':' + due(s % 60), etichetta: 'passo al km' });
    }
    if (c.heart_rate_avg > 0) out.push({ valore: String(c.heart_rate_avg), etichetta: 'battiti in media' });
    return out;
  }

  // ── Ordine ────────────────────────────────────────────────────

  var PESO = { da_fare: 0, fatto: 1, riposo: 2, saltato: 3 };

  /** Le schede di oggi, quella da fare per prima. */
  function diOggi(schede, oggi) {
    return (schede || []).filter(function (p) { return giornoDi(p) === oggi; })
      .map(function (p, i) { return { p: p, i: i }; })
      .sort(function (a, b) { return PESO[stato(a.p)] - PESO[stato(b.p)] || a.i - b.i; })
      .map(function (x) { return x.p; });
  }

  /**
   * Il da fare, diviso in tre. Le prossime in ordine di data: la piu'
   * imminente in cima. Quelle rimaste indietro a parte, dalla piu'
   * recente: mischiate alle altre finivano in testa a tutto.
   */
  function daFare(schede, oggi) {
    var r = { prossime: [], indietro: [], senzaData: [] };
    (schede || []).forEach(function (p) {
      var g = giornoDi(p);
      if (!g) r.senzaData.push(p);
      else if (g > oggi) r.prossime.push(p);
      else if (g < oggi) r.indietro.push(p);
    });
    var per = function (verso) {
      return function (a, b) { return verso * giornoDi(a).localeCompare(giornoDi(b)); };
    };
    r.prossime.sort(per(1));
    r.indietro.sort(per(-1));
    return r;
  }

  /**
   * I sette giorni da lunedi'. Per giorno UNA scheda: quella fatta se
   * c'e', poi quella da fare. Se ce n'e' piu' d'una vince la piu' lunga,
   * e "altre" dice quante restano fuori.
   */
  function settimana(schede, oggi) {
    var lunedi = piu(oggi, -((data(oggi).getDay() + 6) % 7)), out = [];
    for (var i = 0; i < 7; i++) {
      var g = piu(lunedi, i);
      var qui = (schede || []).filter(function (p) { return giornoDi(p) === g; });
      var scelto = null;
      ['fatto', 'da_fare', 'riposo', 'saltato'].some(function (s) {
        var v = qui.filter(function (p) { return stato(p) === s; })
          .sort(function (a, b) { return (b.total_duration || 0) - (a.total_duration || 0); });
        scelto = v[0] || null;
        return !!scelto;
      });
      var come = scelto ? stato(scelto) : 'vuoto';
      if (come === 'da_fare' && g < oggi) come = 'indietro';
      out.push({ iso: g, nome: CORTI[data(g).getDay()], oggi: g === oggi, piano: scelto,
                 stato: come, altre: Math.max(0, qui.length - 1) });
    }
    return out;
  }

  // ── Gara ──────────────────────────────────────────────────────

  /**
   * La prossima gara fra gli obiettivi. Un obiettivo e' una gara se lo
   * dicono le sue prime parole: cercare in tutto il testo prenderebbe
   * "vita sotto 97 cm", che nomina la mezza solo per la scadenza.
   */
  function gara(obiettivi, oggi) {
    var v = (obiettivi || []).map(function (o) {
      return { nome: String(o.description || '').split(/\s*[(,:;.]|\s+[-–—]\s+/)[0].trim(),
               giorno: String(o.target_date || '').slice(0, 10), fatto: o.completed };
    }).filter(function (o) {
      return !o.fatto && /^\d{4}-\d{2}-\d{2}$/.test(o.giorno) && o.giorno >= oggi &&
             o.nome.length <= 60 && /\b(gara|maratona|mezza|run|trail|10\s?k|5\s?k|staffetta)\b/i.test(o.nome);
    }).sort(function (a, b) { return a.giorno.localeCompare(b.giorno); });
    if (!v.length) return null;
    return { nome: v[0].nome, giorno: v[0].giorno, mancano: distanza(oggi, v[0].giorno) };
  }

  function garaAParole(g) {
    if (!g) return '';
    return g.nome + (g.mancano === 0 ? ', oggi' : g.mancano === 1 ? ', domani' : ' fra ' + g.mancano + ' giorni');
  }

  var Oggi = { iso: iso, piu: piu, distanza: distanza, giornoDi: giornoDi, aParole: aParole, dataLunga: dataLunga,
               stato: stato, titolo: titolo, nomeSpostato: nomeSpostato, dati: dati, datiFatti: datiFatti, diOggi: diOggi,
               daFare: daFare, settimana: settimana, gara: gara, garaAParole: garaAParole };
  if (typeof module !== 'undefined' && module.exports) module.exports = Oggi;
  radice.Oggi = Oggi;
})(typeof window !== 'undefined' ? window : globalThis);
