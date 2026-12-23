/**
 * scheda.js — la pagina "Nuovo allenamento", e la sua modifica
 *
 * /workout             una scheda nuova, per oggi
 * /workout?id=…        quella scheda, con dentro quello che c'e' scritto
 *
 * TRE GUASTI DELLA PAGINA PRECEDENTE, che qui non si rifanno:
 *  - "Modifica" apriva il modulo VUOTO: nessuno leggeva la scheda, e
 *    salvando la si riscriveva tutta con quel poco che si era battuto;
 *  - la data non si poteva scegliere e non veniva scritta: la scheda non
 *    finiva in nessun giorno;
 *  - "Nuoto" era fra le attivita', ma il database non lo accetta.
 *
 * Il testo e' semplice, con gli elenchi scritti a trattini come fa il
 * coach: lo mostra MdLite. Prima si salvava HTML.
 */
(function () {
  'use strict';
  var sc = window.supabaseClient, H = window.HrModel, esc = window.escapeHtml;
  var $ = function (id) { return document.getElementById(id); };
  var id = new URLSearchParams(location.search).get('id');
  var utente = null, vecchia = null, toccata = false, salvata = false;

  var NOMI = { running: 'Corsa', gym: 'Forza', cycling: 'Bici', mobility: 'Mobilità', yoga: 'Yoga', walking: 'Camminata' };
  // I campi di testo: nella pagina e nel database.
  var TESTI = [['workoutName', 'name'], ['objective', 'objective'], ['warmup', 'warmup'], ['mainPhase', 'main_phase'],
               ['cooldown', 'cooldown'], ['notes', 'notes']];

  // ── Le scelte ─────────────────────────────────────────────────

  function scegli(gruppo, valore) {
    var trovata = false;
    $(gruppo).querySelectorAll('button').forEach(function (b) {
      var si = b.dataset.v === valore;
      trovata = trovata || si;
      b.setAttribute('aria-pressed', String(si));
    });
    return trovata;
  }
  function scelto(gruppo) { var b = $(gruppo).querySelector('[aria-pressed="true"]'); return b ? b.dataset.v : null; }

  /** Il giorno: oggi e domani con un tocco, gli altri dal calendario. */
  function metti(giorno) {
    var oggi = Oggi.iso(new Date());
    $('scheduledDate').value = giorno || '';
    scegli('quando', giorno === oggi ? 'oggi' : giorno === Oggi.piu(oggi, 1) ? 'domani' : 'altro');
    $('altroGiorno').hidden = scelto('quando') !== 'altro';
  }

  // ── La sagoma, mentre si scrive ───────────────────────────────

  function scheda() {
    var p = { activity_type: scelto('attivita') };
    TESTI.forEach(function (t) { p[t[1]] = $(t[0]).value.trim(); });
    return p;
  }

  /** I minuti scritti nel testo, se il testo ha una struttura che si riconosce. */
  function minutiDalTesto(p) {
    var s = Sagoma.daScheda(Object.assign({}, p, { total_duration: 0 }));
    return s.certa ? Math.round(s.blocchi.reduce(function (t, b) { return t + b.min; }, 0)) : 0;
  }

  /** Quelli battuti a mano; se il campo e' vuoto, quelli del testo. */
  function durata(p) { return Math.round(Number($('duration').value)) || minutiDalTesto(p); }

  function disegna() {
    var p = scheda(), testo = minutiDalTesto(p), min = durata(p);
    $('titolo').textContent = p.name ? Oggi.titolo(p).titolo : id ? 'Modifica' : 'Nuova scheda';
    $('titolo').classList.toggle('vs-titolo--medio', $('titolo').textContent.length > 16);
    $('duration').placeholder = testo ? testo + ', dal testo' : '45';

    p.total_duration = min;
    var s = min ? Sagoma.daScheda(p) : { blocchi: [] };
    if (!s.blocchi.length) {
      $('forma').innerHTML = '<p class="vs-testo">La sagoma si disegna mentre scrivi. Prova con: 3\u00A0x\u00A06\' forte, recupero\u00A02\'.</p>';
      return;
    }
    var d = Sagoma.didascalia(s.blocchi);
    $('forma').innerHTML = Sagoma.html(s.blocchi, { etichetta: Sagoma.descrivi(s.blocchi, min) }) +
      '<p class="sc-didascalia">' + (d ? '<span>' + esc(d.prima) + '</span><strong>' + esc(d.centro) + '</strong><span>' + esc(d.dopo) + '</span>'
        : '<strong>' + min + '′</strong>') + '</p>';
  }

  // ── Lettura ───────────────────────────────────────────────────

  /** Le schede scritte con la pagina di prima erano HTML: si torna al testo, con gli a capo. */
  function inTesto(v) {
    v = String(v == null ? '' : v);
    if (!/<\/?[a-z][^<>]*>/i.test(v)) return v;
    var d = new DOMParser().parseFromString(v.replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/div|\/ul|\/ol|\/h\d)[^>]*>/gi, '\n'), 'text/html');
    return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
  }

  async function leggi() {
    var r = await sc.from('workout_plans')
      .select('id, name, activity_type, scheduled_date, total_duration, difficulty, objective, warmup, main_phase, cooldown, notes')
      .eq('id', id).eq('user_id', utente.id).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }

  function riempi(p) {
    TESTI.forEach(function (t) { $(t[0]).value = inTesto(p[t[1]]); });
    $('duration').value = p.total_duration || '';
    scegli('attivita', p.activity_type);
    scegli('difficolta', p.difficulty);
    metti(p.scheduled_date ? p.scheduled_date.slice(0, 10) : '');
    // Quello che c'e' scritto deve vedersi, non stare chiuso.
    $('altro').open = !!(p.objective || p.notes);
  }

  function ferma(testo) {
    $('forma').innerHTML = '<p class="vs-testo">' + esc(testo) + '</p>';
    $('titolo').textContent = 'Modifica';
    $('workoutForm').hidden = true;      // un modulo vuoto da salvare sopra la scheda vera e' il guasto di prima
  }

  // ── Salvataggio ───────────────────────────────────────────────

  function errore(testo, campo) {
    $('errore').textContent = testo;
    if (campo) $(campo).focus();
  }

  /**
   * I titoli del coach cominciano con la data: "24 Dicembre – Corsa facile".
   * Spostando la scheda si sposta anche quella, o direbbe un altro giorno.
   */
  function nomeSpostato(nome, da, a) {
    if (!da || !a || da === a || PlanDays.parsePlanDate(nome, da) !== da) return nome;
    var mese = Oggi.dataLunga(a).split(' ')[2];
    return nome.replace(/^\d{1,2}\s+[a-zà-ù]+/i, Number(a.slice(8)) + ' ' + mese.charAt(0).toUpperCase() + mese.slice(1));
  }

  async function salva(e) {
    e.preventDefault();
    var b = $('saveWorkoutBtn');
    errore('');
    var p = scheda(), giorno = $('scheduledDate').value;
    if (!p.activity_type) return errore('Scegli l’attività.');
    if (!giorno && !(vecchia && !vecchia.scheduled_date)) return errore('Scegli il giorno.', 'scheduledDate');
    if (!p.main_phase) return errore('Scrivi cosa c’è da fare.', 'mainPhase');
    p.total_duration = durata(p);
    if (!(p.total_duration > 0 && p.total_duration <= 1440)) return errore('Scrivi quanti minuti dura.', 'duration');
    p.name = p.name || NOMI[p.activity_type];
    p.scheduled_date = giorno || null;
    var d = scelto('difficolta');
    if (d) p.difficulty = d;             // senza scelta resta quella che c'era
    if (vecchia) p.name = nomeSpostato(p.name, String(vecchia.scheduled_date || '').slice(0, 10), giorno);

    b.disabled = true;                   // spento non invia: niente seconda scheda
    try {
      var r = vecchia ? await sc.from('workout_plans').update(p).eq('id', id).eq('user_id', utente.id).select('id') : await inserisci(p);
      if (r.error) throw r.error;
      // Zero righe non e' un errore per il database, ma non e' un salvataggio.
      if (vecchia && !(r.data || []).length) throw new Error('la scheda non esiste più.');
      salvata = true;
      window.showToast(vecchia ? 'Modifiche salvate.' : 'Scheda salvata per ' + Oggi.aParole(giorno, Oggi.iso(new Date())).toLowerCase() + '.', 'success');
      setTimeout(function () { window.location.href = '/dashboard'; }, 900);
    } catch (err) {
      console.error('Scheda:', err);
      errore('Non salvata: ' + (err.message || 'riprova.'));
      b.disabled = false;
    }
  }

  /** source viene dalla migrazione 004: senza, vale "manual" comunque. */
  async function inserisci(p) {
    var riga = Object.assign({ user_id: utente.id, source: 'manual' }, p);
    var r = await sc.from('workout_plans').insert([riga]).select('id');
    if (r.error && H.isMissingColumnError(r.error)) {
      delete riga.source;
      r = await sc.from('workout_plans').insert([riga]).select('id');
    }
    return r;
  }

  // ── Avvio ─────────────────────────────────────────────────────

  function collega() {
    $('workoutForm').addEventListener('submit', salva);
    $('workoutForm').addEventListener('input', function () { toccata = true; disegna(); });
    ['attivita', 'difficolta', 'quando'].forEach(function (g) {
      $(g).addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        toccata = true;
        if (g !== 'quando') scegli(g, b.dataset.v);
        else if (b.dataset.v === 'altro') {
          scegli('quando', 'altro');
          $('altroGiorno').hidden = false;
          $('scheduledDate').focus();
        } else metti(b.dataset.v === 'oggi' ? Oggi.iso(new Date()) : Oggi.piu(Oggi.iso(new Date()), 1));
        disegna();
      });
    });
    // La barra in basso e' a un dito dalla tastiera.
    window.addEventListener('beforeunload', function (e) { if (toccata && !salvata) e.preventDefault(); });

    // L'import si offre solo se c'e' davvero, e solo per una scheda nuova.
    if (id || typeof window.openTcxImport !== 'function') return;
    $('workoutImportHint').hidden = false;
    $('workoutImportBtn').addEventListener('click', function () {
      window.openTcxImport(function () { salvata = true; window.location.href = '/dashboard?imported=1'; });
    });
  }

  async function avvia() {
    var s = await sc.auth.getSession();
    if (s.error || !s.data.session) { window.location.href = '/'; return; }
    utente = s.data.session.user;
    if (id) {
      document.title = 'Modifica - Vortex Stride';
      $('dove').textContent = 'Modifica scheda';
      $('saveWorkoutBtn').textContent = 'Salva le modifiche';
      try { vecchia = await leggi(); } catch (e) { console.error('Scheda:', e); ferma('Non sono riuscito a leggere la scheda. Ricarica la pagina.'); return; }
      if (!vecchia) { ferma('Questa scheda non esiste più.'); return; }
      riempi(vecchia);
    } else metti(Oggi.iso(new Date()));
    collega();
    disegna();
    $('workoutForm').hidden = false;
  }

  avvia();
})();
