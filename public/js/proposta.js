/**
 * proposta.js — le modifiche che Alex propone, prima che diventino vere
 *
 * Alex non scrive nelle schede: manda un elenco di cambi, e qui si decide
 * se si possono fare e che effetto hanno. Si rifa' il conto sulle schede
 * di ADESSO, non su quelle che aveva letto lui: fra la risposta e il tocco
 * su "Metti in programma" possono passare giorni.
 *
 * Ogni cambio e' uno di questi due:
 *   { azione: 'modifica', id: '<scheda>', campi: { scheduled_date: ... } }
 *   { azione: 'nuova', scheda: { scheduled_date: ..., name: ..., ... } }
 * Non esiste "cancella": una seduta che non si fa diventa riposo o saltata.
 *
 * Non tocca la pagina e non legge il database, percio' si prova in Node.
 */
(function (radice) {
  'use strict';
  var Oggi = radice.Oggi || (typeof require === 'function' ? require('./oggi.js') : null);

  var ATTIVITA = { running: 'Corsa', gym: 'Palestra', cycling: 'Bici', yoga: 'Yoga', mobility: 'Mobilità', walking: 'Camminata' };
  var STATI = { da_fare: 'da fare', riposo: 'riposo', saltato: 'saltata' };
  var FATICHE = { facile: 1, intermedio: 1, difficile: 1 };

  function testo(max, serve) {
    return function (v) { return v === null ? !serve : typeof v === 'string' && v.length <= max && (!serve || !!v.trim()); };
  }
  function fra(v, a, b) { return typeof v === 'number' && v >= a && v <= b; }
  function giorno(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T12:00:00')) && Oggi.iso(new Date(v + 'T12:00:00')) === v; }

  // Le colonne che una proposta puo' toccare, e con quali valori. Tutto il
  // resto (di chi e' la scheda, se e' fatta, i dati di Garmin) resta fuori.
  var CAMPI = {
    scheduled_date: ['Giorno', giorno],
    name:           ['Titolo', testo(200, true)],
    activity_type:  ['Attività', function (v) { return ATTIVITA.hasOwnProperty(v); }],
    status:         ['Stato', function (v) { return STATI.hasOwnProperty(v); }],
    total_duration: ['Durata', function (v) { return fra(v, 0, 600) && v % 1 === 0; }],
    difficulty:     ['Difficoltà', function (v) { return v === null || FATICHE.hasOwnProperty(v); }],
    intensity:      ['Intensità', testo(40)],
    target_pace:    ['Passo', function (v) { return v === null || fra(v, 2, 20); }],
    target_zones:   ['Zone', function (v) { return v === null || Array.isArray(v) && v.length <= 5 && v.every(function (z) { return /^Z[1-5]$/.test(z); }); }],
    objective:      ['Obiettivo', testo(6000)],
    warmup:         ['Riscaldamento', testo(6000)],
    main_phase:     ['Fase principale', testo(6000)],
    cooldown:       ['Defaticamento', testo(6000)],
    notes:          ['Note', testo(6000)],
    skip_reason:    ['Motivo', testo(300)]
  };
  var ORDINE = Object.keys(CAMPI);
  var LUNGHI = ['objective', 'warmup', 'main_phase', 'cooldown', 'notes', 'skip_reason'];

  function pari(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }

  function passo(v) { var s = Math.round(v * 60); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' al km'; }

  /** Un valore da mostrare. I testi lunghi si mostrano da un'altra parte. */
  function aParole(campo, v) {
    if (v === null || v === undefined || v === '' || Array.isArray(v) && !v.length) return 'niente';
    if (campo === 'scheduled_date') return Oggi.dataLunga(v).toLowerCase();
    if (campo === 'activity_type') return ATTIVITA[v].toLowerCase();
    if (campo === 'status') return STATI[v] || String(v);
    if (campo === 'total_duration') return v + '′';
    if (campo === 'target_pace') return passo(Number(v));
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }

  function chiave(o) { return o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : null; }

  /** I valori che non vanno, detti in una frase. null se vanno tutti. */
  function difetto(campi) {
    var v = chiave(campi);
    if (!v || !v.length) return 'Non dice cosa cambiare.';
    for (var i = 0; i < v.length; i++) {
      if (!CAMPI.hasOwnProperty(v[i])) return 'Chiede di cambiare un dato che non può toccare (' + v[i] + ').';
      if (!CAMPI[v[i]][1](campi[v[i]])) return 'Il valore per «' + CAMPI[v[i]][0].toLowerCase() + '» non è valido.';
    }
    return null;
  }

  function fatta(p) { return Oggi.stato(p) === 'fatto'; }

  /**
   * L'elenco letto sulle schede di adesso.
   * cambi: la colonna "proposta". schede: quelle dell'utente nei giorni
   * interessati e quelle nominate per id. oggi: 'AAAA-MM-GG'.
   *
   * Ogni voce: { azione, id, prima, dopo, campi, problema, avviso }
   *   problema  non si puo' fare, e perche'
   *   avviso    si puo' fare, ma nel giorno c'e' altro
   */
  function leggi(cambi, schede, oggi) {
    var visti = {};
    var voci = (Array.isArray(cambi) ? cambi : []).map(function (c) {
      var v = { azione: c && c.azione, id: null, prima: null, dopo: null, campi: {}, problema: null, avviso: null };
      if (v.azione === 'nuova') {
        v.problema = difetto(c.scheda);
        if (v.problema) return v;
        v.campi = c.scheda;
        if (!v.campi.scheduled_date || !v.campi.name || !v.campi.activity_type || typeof v.campi.main_phase !== 'string') {
          v.problema = 'La scheda nuova è incompleta.';
          return v;
        }
        v.dopo = Object.assign({ status: 'da_fare', objective: '', total_duration: 0 }, v.campi);
        if (v.dopo.objective === null) v.dopo.objective = '';     // il database lo pretende
      } else if (v.azione === 'modifica') {
        v.id = String(c.id || '');
        v.prima = schede.filter(function (p) { return p.id === v.id; })[0] || null;
        if (!v.prima) { v.problema = 'La scheda non c’è più.'; return v; }
        v.problema = difetto(c.campi) || (visti[v.id] ? 'La stessa scheda compare due volte.' : null) ||
          (fatta(v.prima) ? 'Questa seduta è già fatta.' : null) || (v.prima.source === 'garmin' ? 'Questa seduta viene da Garmin.' : null);
        visti[v.id] = true;
        if (v.problema) return v;
        var campi = Object.assign({}, c.campi), da = Oggi.giornoDi(v.prima), a = campi.scheduled_date;
        // I titoli cominciano con la data: spostando la scheda si sposta anche quella.
        if (a && a !== da) campi.name = Oggi.nomeSpostato(campi.name || v.prima.name, da, a);
        ['objective', 'main_phase'].forEach(function (k) { if (campi[k] === null) campi[k] = ''; });
        Object.keys(campi).forEach(function (k) {
          if (!pari(k === 'scheduled_date' ? da : v.prima[k], campi[k])) v.campi[k] = campi[k];
        });
        v.dopo = Object.assign({}, v.prima, v.campi);
        if (!Object.keys(v.campi).length) v.problema = 'È già così.';
      } else { v.problema = 'Non si capisce cosa voglia fare.'; return v; }

      // Nel passato no. Segnare saltata una seduta di ieri invece si puo'.
      var g = Oggi.giornoDi(v.dopo);
      if (!v.problema && g < oggi && (v.azione === 'nuova' || v.campi.scheduled_date || v.dopo.status !== 'saltato')) v.problema = 'Quel giorno è già passato.';
      return v;
    });

    // Chi c'e' gia' nel giorno d'arrivo, contando che altre voci di questa
    // stessa proposta potrebbero averlo liberato (uno scambio e' due spostamenti).
    var dopo = {};
    voci.forEach(function (v) { if (v.id && v.dopo && !v.problema) dopo[v.id] = v.dopo; });
    voci.forEach(function (v) {
      if (v.problema || !v.dopo || !(v.azione === 'nuova' || v.campi.scheduled_date) || v.dopo.status === 'saltato') return;
      var g = Oggi.giornoDi(v.dopo);
      var li = schede.filter(function (p) { return p.id !== v.id; }).map(function (p) { return dopo[p.id] || p; })
        .concat(voci.filter(function (x) { return x !== v && x.azione === 'nuova' && x.dopo && !x.problema; }).map(function (x) { return x.dopo; }))
        .filter(function (p) { return Oggi.giornoDi(p) === g && Oggi.stato(p) !== 'saltato'; });
      if (li.length) v.avviso = 'Quel giorno c’è già: ' + li.map(function (p) { return Oggi.stato(p) === 'riposo' ? 'riposo' : Oggi.titolo(p).titolo; }).join(', ') + '.';
    });
    return voci;
  }

  /** I cambi corti, da leggere in riga: [{ campo, nome, prima, dopo }]. */
  function righe(v) {
    if (v.problema || v.azione !== 'modifica') return [];
    return ORDINE.filter(function (k) {
      // Il titolo cambiato solo nella data lo dice gia' il giorno.
      if (k === 'name') return v.campi.name && Oggi.titolo(v.prima).titolo !== Oggi.titolo(v.dopo).titolo;
      return v.campi.hasOwnProperty(k) && LUNGHI.indexOf(k) === -1;
    }).map(function (k) {
      var d = function (p) { return k === 'name' ? Oggi.titolo(p).titolo : aParole(k, k === 'scheduled_date' ? Oggi.giornoDi(p) : p[k]); };
      var r = { campo: k, nome: CAMPI[k][0], prima: d(v.prima), dopo: d(v.dopo) };
      // "domenica 27" e "sabato 26": il mese si dice solo se cambia.
      if (k === 'scheduled_date' && r.prima.split(' ')[2] === r.dopo.split(' ')[2]) {
        ['prima', 'dopo'].forEach(function (x) { r[x] = r[x].split(' ').slice(0, 2).join(' '); });
      }
      return r;
    });
  }

  /** I testi che verranno scritti: [{ nome, testo }]. Vuoto = si toglie. */
  function testi(v) {
    if (v.problema) return [];
    return LUNGHI.filter(function (k) { return v.campi.hasOwnProperty(k) && (v.azione === 'modifica' || v.campi[k]); })
      .map(function (k) { return { nome: CAMPI[k][0], testo: v.campi[k] || '' }; });
  }

  /** I giorni da leggere dal database per poter giudicare. */
  function giorni(cambi) {
    return (Array.isArray(cambi) ? cambi : []).map(function (c) { var x = c && (c.campi || c.scheda); return x && x.scheduled_date; })
      .filter(function (g, i, v) { return giorno(g) && v.indexOf(g) === i; });
  }
  function schede(cambi) {
    return (Array.isArray(cambi) ? cambi : []).map(function (c) { return c && c.azione === 'modifica' && String(c.id || ''); })
      .filter(function (x) { return x && /^[0-9a-f-]{36}$/i.test(x); });
  }

  var Proposta = { leggi: leggi, righe: righe, testi: testi, giorni: giorni, schede: schede, CAMPI: ORDINE };
  if (typeof module !== 'undefined' && module.exports) module.exports = Proposta;
  radice.Proposta = Proposta;
})(typeof window !== 'undefined' ? window : globalThis);
