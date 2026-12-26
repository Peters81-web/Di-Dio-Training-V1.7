/**
 * archivio.js
 * Pagina Archivio: un mese alla volta. Ogni giorno del calendario porta la
 * sagoma di cio' che si e' fatto; sotto, le sedute in elenco. Toccando si
 * apre il giorno, da cui si modifica o si elimina.
 *
 * Le forme vengono da sagoma.js, titoli e numeri da oggi.js: gli stessi
 * della pagina Oggi, cosi' una seduta si riconosce in entrambe.
 *
 * Dati: completed_workouts (join workout_plans per nome + activity_type).
 */
'use strict';

document.addEventListener('DOMContentLoaded', function () {
  var sc = window.supabaseClient;
  var currentUser = null;
  var hrProfile   = null;   // { maxHr, restHr, zoneLowers }
  var profilo     = Promise.resolve();

  // Stato vista
  var viewYear, viewMonth;            // mese mostrato (0-11)
  var allCompleted = [];              // tutti i completamenti dell'utente
  var byDay = {};                     // 'YYYY-MM-DD' → [completion, ...]
  var statusPlans = [];               // schede riposo/saltato
  var statusByDay = {};               // 'YYYY-MM-DD' → [plan, ...]
  var selectedDay = null;             // giorno aperto nel dettaglio

  var MONTHS = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno',
                'Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];

  var WEATHER = { sereno: 'Sereno', nuvoloso: 'Nuvoloso', pioggia: 'Pioggia', vento: 'Vento',
                  neve: 'Neve', afoso: 'Afoso', indoor: 'Al chiuso' };

  var ACT = { running: 'Corsa', gym: 'Palestra', yoga: 'Yoga', cycling: 'Ciclismo',
              mobility: 'Mobilità', walking: 'Camminata' };

  // ── Init ──────────────────────────────────────────────────────
  sc.auth.getSession().then(function (res) {
    if (res.error || !res.data.session) { window.location.href = '/'; return; }
    currentUser = res.data.session.user;

    var now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();

    bindUI();

    // Il profilo cardiaco dice a che zona appartiene un battito: serve ai
    // colori del calendario e al "Tempo in zona". Si aspetta prima di
    // disegnare, altrimenti il mese comparirebbe tutto in Z1 per poi
    // cambiare colore. Se non arriva si va avanti lo stesso: il resto
    // dell'archivio non dipende da lui.
    if (window.HrModel) {
      profilo = window.HrModel.loadProfile(sc, currentUser.id)
        .then(function (p) { hrProfile = p; })
        .catch(function (e) { console.warn('Archivio: profilo cardiaco non disponibile', e); });
    }

    fetchData();
  });

  function bindUI() {
    document.getElementById('arcPrev').addEventListener('click', function () { changeMonth(-1); });
    document.getElementById('arcNext').addEventListener('click', function () { changeMonth(1); });
    document.getElementById('arcToday').addEventListener('click', function () {
      var now = new Date();
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
      render();
    });
    document.getElementById('arcDetailClose').addEventListener('click', closeDetail);
    document.getElementById('arcRecuperaBtn').addEventListener('click', recupera);
    document.getElementById('ecmForm').addEventListener('submit', function (e) {
      e.preventDefault();
      saveEditCompletion();
    });
    // Un tocco sul velo chiude, come nelle altre finestre.
    ['arcDetailCard', 'editCompletionModal'].forEach(function (id) {
      var m = document.getElementById(id);
      m.addEventListener('click', function (e) {
        if (e.target !== m) return;
        if (id === 'arcDetailCard') closeDetail(); else closeEditModal();
      });
    });
  }

  function changeMonth(delta) {
    viewMonth += delta;
    if (viewMonth < 0)  { viewMonth = 11; viewYear--; }
    if (viewMonth > 11) { viewMonth = 0;  viewYear++; }
    closeDetail();
    render();
  }

  // ── Fetch completamenti ───────────────────────────────────────
  // Le colonne della scheda collegata vengono da migrazioni diverse, e le
  // migrazioni si eseguono a mano: c'è sempre una finestra in cui il
  // codice nuovo gira su un database vecchio. Senza ripiego, Postgres fa
  // fallire l'INTERA query e l'archivio resta vuoto — non "senza mappa",
  // proprio vuoto.
  var BASE_COLS = 'id,workout_id,completed_at,actual_duration,calories_burned,' +
                  'distance,heart_rate_avg,perceived_difficulty,rating,notes';

  // Colonne della scheda collegata, ognuna da una migrazione diversa.
  // hr_series (008) porta il tracciato cardiaco: da qui esce il riquadro
  // "Tempo in zona". Prima non veniva chiesta, e finché le schede
  // completate restavano anche in dashboard non si notava — quel riquadro
  // si vedeva di là. Da quando la dashboard tiene solo il da fare, senza
  // questa colonna le zone reali e il carico TRIMP non sarebbero
  // consultabili da nessuna parte.
  var PLAN_COLS = ['name', 'activity_type', 'total_duration', 'warmup', 'main_phase', 'cooldown',
                   'gps_track', 'max_heart_rate',
                   'temperature', 'weather', 'humidity', 'hr_series', 'cadence_avg',
                   // 010: dalle schede completate via Personal API
                   'garmin_zone_seconds', 'garmin_training_load', 'garmin_activity_id'];

  function isMissingColumnError(err) {
    if (!err) return false;
    if (err.code === 'PGRST204' || err.code === '42703') return true;
    var m = String(err.message || '').toLowerCase();
    return m.indexOf('could not find') !== -1 && m.indexOf('column') !== -1;
  }

  function missingColumnName(err) {
    var msg = String((err && err.message) || '');
    var m = msg.match(/could not find the '([^']+)' column/i);
    if (m) return m[1];
    m = msg.match(/column\s+(?:[\w.]*\.)?"?([\w]+)"?\s+does not exist/i);
    return m ? m[1] : null;
  }

  /**
   * Chiede le colonne togliendo UNA ALLA VOLTA solo quelle che il
   * database dice di non conoscere.
   *
   * PRIMA ERA TUTTO-O-NIENTE: una lista "con mappa" e una "minima". Ma
   * gps_track viene dalla 001, temperature dalla 003, humidity dalla 005 e
   * hr_series dalla 008: bastava che ne mancasse UNA per ricadere sulla
   * lista minima e perdere anche tutte le altre, che invece c'erano.
   * È lo stesso difetto che in dashboard faceva sparire la mappa insieme a
   * una colonna non correlata, ed è il motivo per cui il ripiego graduato
   * esiste. Qui era ancora nella forma vecchia.
   */
  /** poi: cosa fare a pagina ridisegnata (o quando la lettura e' fallita). */
  function fetchData(poi) {
    var plan = PLAN_COLS.slice();
    var dropped = [];

    function attempt(n) {
      if (n > 8) {
        handle({ error: new Error('Troppi tentativi di ripiego'), data: null }, poi);
        return;
      }
      query(BASE_COLS + ',workout_plans(' + plan.join(',') + ')', function (res) {
        if (!res.error) {
          if (dropped.length) {
            console.warn('Archivio: colonne non ancora presenti nel database, ' +
                         'eseguire le migrazioni in migrations/. Ignorate: ' +
                         dropped.join(', '));
          }
          handle(res, poi);
          return;
        }
        if (!isMissingColumnError(res.error)) { handle(res, poi); return; }

        var bad = missingColumnName(res.error);
        // Senza sapere QUALE colonna manca non si può togliere alla
        // cieca: meglio mostrare l'errore vero.
        if (!bad || plan.indexOf(bad) === -1) { handle(res, poi); return; }

        plan = plan.filter(function (c) { return c !== bad; });
        dropped.push(bad);
        attempt(n + 1);
      });
    }

    attempt(0);
  }

  function query(cols, cb) {
    sc.from('completed_workouts')
      .select(cols)
      .eq('user_id', currentUser.id)
      .order('completed_at', { ascending: false })
      .then(cb);
  }

  function handle(res, poi) {
    if (res.error) {
      console.error('Archivio: errore caricamento', res.error);
      document.getElementById('arcGrid').innerHTML =
        '<p class="ar-attesa vs-testo">Non sono riuscito a leggere gli allenamenti. Ricarica la pagina.</p>';
      if (poi) poi();
      return;
    }
    allCompleted = res.data || [];
    // Carica anche le schede riposo/saltato per mostrarle sul calendario.
    sc.from('workout_plans')
      .select('id,name,activity_type,status,skip_reason,scheduled_date,created_at')
      .eq('user_id', currentUser.id)
      .in('status', ['riposo', 'saltato'])
      .then(function (r2) {
        statusPlans = (r2 && !r2.error) ? (r2.data || []) : [];
        return profilo;
      })
      .then(function () { indexByDay(); render(); if (poi) poi(); });
  }

  function indexByDay() {
    byDay = {};
    allCompleted.forEach(function (c) {
      if (!c.completed_at) return;
      var key = toLocalDayKey(c.completed_at);
      if (!byDay[key]) byDay[key] = [];
      byDay[key].push(c);
    });
    // Riposo/saltato: giorno = scheduled_date, altrimenti created_at
    statusByDay = {};
    statusPlans.forEach(function (p) {
      var key = p.scheduled_date
        ? String(p.scheduled_date).slice(0, 10)
        : (p.created_at ? toLocalDayKey(p.created_at) : null);
      if (!key) return;
      if (!statusByDay[key]) statusByDay[key] = [];
      statusByDay[key].push(p);
    });
  }

  // ── Render completo ───────────────────────────────────────────
  function render() {
    renderMonthLabel();
    renderMonthSummary();
    renderGrid();
    renderElenco();
    renderRecupero();
    // Il giorno aperto si aggiorna; se l'ultima seduta è stata eliminata
    // si chiude, invece di restare aperto su niente.
    if (selectedDay) {
      if (byDay[selectedDay] || statusByDay[selectedDay]) openDetail(selectedDay);
      else closeDetail();
    }
  }

  function renderMonthLabel() {
    var ora = new Date();
    document.getElementById('arcMonthLabel').textContent = MONTHS[viewMonth];
    document.getElementById('arcAnno').textContent = viewYear;
    document.getElementById('arcCerca').textContent = 'Cerca le sedute del ' + viewYear;
    document.getElementById('arcToday').hidden =
      viewYear === ora.getFullYear() && viewMonth === ora.getMonth();
  }

  function monthPrefix() {
    return viewYear + '-' + pad(viewMonth + 1);
  }

  // I giorni del mese mostrato che hanno una voce in un indice per giorno.
  function delMese(indice) {
    var prefisso = monthPrefix();
    return Object.keys(indice).filter(function (k) { return k.indexOf(prefisso) === 0; }).sort();
  }

  function somma(v, campo) {
    return v.reduce(function (s, c) { return s + (Number(c[campo]) || 0); }, 0);
  }

  function dati(voci) {
    return voci.length ? '<dl class="vs-dati">' + voci.map(function (d) {
      return '<div class="vs-dato"><dt>' + esc(d.etichetta) + '</dt><dd>' + esc(d.valore) + '</dd></div>';
    }).join('') + '</dl>' : '';
  }

  function quanti(n, uno, tanti) { return n + ' ' + (n === 1 ? uno : tanti); }

  function ore(min) {
    return min < 60 ? min + '′' : Math.floor(min / 60) + 'h ' + pad(min % 60) + '′';
  }

  function renderMonthSummary() {
    var attivi = delMese(byDay), sedute = [], riposi = 0, saltati = 0;
    attivi.forEach(function (k) { sedute = sedute.concat(byDay[k]); });
    delMese(statusByDay).forEach(function (k) {
      statusByDay[k].forEach(function (p) { if (p.status === 'riposo') riposi++; else saltati++; });
    });
    var km = somma(sedute, 'distance'), kcal = somma(sedute, 'calories_burned');
    var voci = [];
    if (sedute.length) {
      voci.push({ valore: String(sedute.length), etichetta: sedute.length === 1 ? 'seduta' : 'sedute' });
      voci.push({ valore: ore(somma(sedute, 'actual_duration')), etichetta: 'di lavoro' });
      if (km)   voci.push({ valore: km.toFixed(1).replace('.', ','), etichetta: 'chilometri' });
      if (kcal) voci.push({ valore: String(kcal), etichetta: 'kcal' });
    }
    var righe = [];
    if (attivi.length) righe.push(quanti(attivi.length, 'giorno attivo', 'giorni attivi'));
    if (riposi)  righe.push(quanti(riposi, 'riposo', 'riposi'));
    if (saltati) righe.push(quanti(saltati, 'saltato', 'saltati'));
    document.getElementById('arcMonthSummary').innerHTML = dati(voci) +
      '<p class="vs-nota">' + (righe.join(', ') || 'Niente in questo mese.') + '</p>';
  }

  function zonaDi(bpm) {
    return (window.HrModel && hrProfile &&
            window.HrModel.zoneOf(bpm, hrProfile.maxHr, hrProfile.restHr, hrProfile.zoneLowers)) || 1;
  }

  function perOra(a, b) { return new Date(a.completed_at) - new Date(b.completed_at); }

  function forma(sedute) {
    return sedute.slice().sort(perOra).reduce(function (v, c) {
      return v.concat(Sagoma.daCompletato(c, c.workout_plans || {}, zonaDi));
    }, []);
  }

  function renderGrid() {
    var oggi = Oggi.iso(new Date());
    var primo = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;   // lun=0 ... dom=6
    var giorni = new Date(viewYear, viewMonth + 1, 0).getDate();
    var html = '';
    for (var i = 0; i < primo; i++) html += '<span></span>';

    for (var d = 1; d <= giorni; d++) {
      var key = monthPrefix() + '-' + pad(d);
      var sedute = byDay[key] || [], stati = statusByDay[key] || [];
      var numero = '<span class="ar-giorno__n">' + d + '</span>';
      var classe = 'ar-giorno' + (key === oggi ? ' ar-giorno--oggi' : '');

      if (!sedute.length && !stati.length) {
        html += '<div class="' + classe + '">' + numero + '</div>';
        continue;
      }
      var min = somma(sedute, 'actual_duration'), kcal = somma(sedute, 'calories_burned');
      var largo = Math.min(100, Math.max(24, Math.round(min / 75 * 100)));
      var saltato = !sedute.length && stati.every(function (p) { return p.status === 'saltato'; });
      if (saltato) classe += ' ar-giorno--saltato';
      var voce = Oggi.dataLunga(key) + ': ' + (sedute.length
        ? quanti(sedute.length, 'seduta', 'sedute') + ', ' + min + ' minuti' + (kcal ? ', ' + kcal + ' kcal' : '')
        : saltato ? 'saltato' : 'riposo');
      html += '<button type="button" class="' + classe + '" aria-label="' + esc(voce) + '" title="' + esc(voce) +
        '" onclick="arcOpenDay(\'' + key + '\')">' + numero +
        '<span class="ar-giorno__forma" aria-hidden="true"' + (sedute.length ? ' style="--largo:' + largo + '%"' : '') + '>' +
          Sagoma.html(sedute.length ? forma(sedute) : [], { mini: Math.max(3, Math.round(largo / 10)) }) +
        '</span></button>';
    }
    document.getElementById('arcGrid').innerHTML = html;
  }

  /** Le sedute del mese dalla più recente. I riposi si vedono già sul calendario. */
  function renderElenco() {
    var oggi = Oggi.iso(new Date()), html = '';
    delMese(byDay).reverse().forEach(function (key) {
      byDay[key].slice().sort(perOra).reverse().forEach(function (c) {
        var plan = c.workout_plans || {};
        var sotto = [c.actual_duration ? c.actual_duration + ' min' : '',
                     c.distance > 0 ? virgola(c.distance) + ' km' : '',
                     c.heart_rate_avg > 0 ? c.heart_rate_avg + ' bpm' : ''].filter(Boolean).join(' · ');
        html += '<button type="button" class="vs-scheda" onclick="arcOpenDay(\'' + key + '\',\'' + esc(c.id) + '\')">' +
          '<span class="vs-scheda__forma" aria-hidden="true">' + Sagoma.html(forma([c]), { mini: 6 }) + '</span>' +
          '<span class="vs-scheda__testo">' +
            '<span class="vs-scheda__quando">' + esc(Oggi.aParole(key, oggi)) + '</span>' +
            '<span class="workout-title">' + esc(Oggi.titolo(plan).titolo) + '</span>' +
            '<span class="vs-scheda__sotto">' + esc(sotto) + '</span>' +
          '</span></button>';
      });
    });
    document.getElementById('arcElenco').innerHTML =
      html || '<p class="vs-testo">Nessuna seduta registrata in questo mese.</p>';
  }

  // ── Battito e mappe mancanti ──────────────────────────────────
  // Le sedute prese da Garmin che hanno la frequenza media ma non il
  // tracciato: il dato c'è, non è arrivato. Contano tutti i mesi.
  function daRecuperare() {
    return allCompleted.filter(function (c) {
      var p = c.workout_plans || {};
      return c.workout_id && p.garmin_activity_id && c.heart_rate_avg > 0 && !p.hr_series;
    }).map(function (c) { return c.workout_id; });
  }

  var recuperoInCorso = false;

  function renderRecupero() {
    var box = document.getElementById('arcRecupero'), n = daRecuperare().length;
    if (recuperoInCorso) return;
    box.hidden = !n;
    box.querySelector('p').textContent = n === 1
      ? 'A una seduta presa da Garmin mancano battito e mappa.'
      : 'A ' + n + ' sedute prese da Garmin mancano battito e mappa.';
  }

  async function recupera() {
    var box = document.getElementById('arcRecupero'), testo = box.querySelector('p');
    var btn = document.getElementById('arcRecuperaBtn');
    var coda = daRecuperare(), totale = coda.length, fatte = 0, fallite = [], pause = 0, lento = false;
    if (!totale || recuperoInCorso) return;
    recuperoInCorso = true;
    btn.disabled = true;
    try {
      while (coda.length) {
        testo.textContent = 'Recupero da Garmin: ' + (fatte + fallite.length) + ' di ' + totale + '…';
        var s = await sc.auth.getSession();
        var gruppo = coda.splice(0, 4);
        var r = await fetch('/api/garmin/recupera', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json',
                     'Authorization': 'Bearer ' + s.data.session.access_token },
          body: JSON.stringify({ planIds: gruppo })
        });
        var d = await r.json().catch(function () { return {}; });
        // Dopo un centinaio di file Garmin chiede di rallentare. Si aspetta un
        // minuto e si riprende da li': cinque pause di fila a vuoto, e basta.
        if (r.status === 429) d = { fatte: [], fallite: [], restano: gruppo, rallenta: true };
        else if (!r.ok) throw new Error([d.error || 'HTTP ' + r.status, d.comeSiRisolve].filter(Boolean).join(' '));
        fatte += d.fatte.length;
        fallite = fallite.concat(d.fallite);
        if (d.fatte.length) pause = 0;
        if (d.rallenta && pause++ < 5) {
          coda = d.restano.concat(coda);
          for (var sec = 60; sec > 0; sec--) {
            testo.textContent = 'Garmin chiede di rallentare: riprendo fra ' + sec + ' secondi. Recuperate ' + fatte + ' di ' + totale + '.';
            await new Promise(function (ok) { setTimeout(ok, 1000); });
          }
          continue;
        }
        // Un giro in cui non avanza niente si ripeterebbe all'infinito.
        lento = !!d.rallenta;
        if (lento || d.fermato || (d.restano.length && !d.fatte.length && !d.fallite.length)) break;
        coda = d.restano.concat(coda);
      }
      if (lento) {
        toast('Garmin continua a rallentare: recuperate ' + fatte + ' su ' + totale + '. Riprendi più tardi da qui.', 'warning', 12000);
      } else if (fallite.length) {
        toast((fatte ? 'Recuperate ' + fatte + ' su ' + totale + '. Le altre no: ' : 'Recupero non riuscito: ') +
              fallite[0].motivo + '.', fatte ? 'warning' : 'error', 12000);
      } else if (!fatte) {
        toast('Nessuna seduta recuperata: Garmin non ha risposto in tempo. Riprova.', 'error', 12000);
      } else {
        toast(fatte === 1 ? 'Recuperata una seduta.' : 'Recuperate ' + fatte + ' sedute.', 'success', 5000);
      }
    } catch (e) {
      toast(e.message, 'error', 12000);
    }
    recuperoInCorso = false;
    btn.disabled = false;
    if (fatte) fetchData(); else renderRecupero();
  }

  // Per garmin-anno.js, che aggiunge le sedute dell'anno mostrato.
  window.ArchivioPagina = {
    anno: function () { return viewYear; },
    ricarica: function () { return new Promise(function (ok) { fetchData(ok); }); },
    recupera: recupera
  };

  // ── Dettaglio giorno ──────────────────────────────────────────
  // idSeduta: arrivando dall'elenco si scende alla seduta toccata.
  function openDetail(dayKey, idSeduta) {
    var nuovo = selectedDay !== dayKey;
    selectedDay = dayKey;
    var sedute = (byDay[dayKey] || []).slice().sort(perOra);
    var card = document.getElementById('arcDetailCard');
    var body = document.getElementById('arcDetailBody');

    document.getElementById('arcDetailDate').textContent =
      Oggi.dataLunga(dayKey) + (dayKey.slice(0, 4) === String(new Date().getFullYear()) ? '' : ' ' + dayKey.slice(0, 4));
    body.innerHTML = (statusByDay[dayKey] || []).map(renderStatusEntry).join('') + sedute.map(renderEntry).join('');

    card.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    if (nuovo) card.querySelector('.modal-content').scrollTop = 0;

    // Le mappe si disegnano DOPO aver reso visibile la finestra: finché era
    // display:none i contenitori misuravano 0x0 e Leaflet non poteva
    // calcolare lo zoom, quindi la mappa restava vuota.
    if (sedute.length && window.routeMapRenderAll) window.routeMapRenderAll(body);

    if (idSeduta && sedute.length > 1 && sedute[0].id !== idSeduta) {
      var el = document.getElementById('seduta-' + idSeduta);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }
  window.arcOpenDay = openDetail;

  function closeDetail() {
    selectedDay = null;
    document.getElementById('arcDetailCard').style.display = 'none';
    document.body.style.overflow = '';
  }

  /** Una scheda di riposo, o saltata. */
  function renderStatusEntry(p) {
    var t = Oggi.titolo(p).titolo, riposo = p.status === 'riposo';
    return '<article class="ar-seduta"><h3>' + esc(t) + '</h3>' +
      '<p class="vs-testo">' + (riposo ? (/^riposo/i.test(t) ? 'Giorno di recupero.' : 'Segnato come riposo.')
        : 'Saltato' + (p.skip_reason ? ': ' + esc(p.skip_reason) : '') + '.') + '</p></article>';
  }

  function virgola(n) { return String(Math.round(Number(n) * 100) / 100).replace('.', ','); }

  function renderEntry(c) {
    var plan = c.workout_plans || {}, t = Oggi.titolo(plan);
    var tipo = ACT[(plan.activity_type || '').toLowerCase()] || 'Allenamento';
    var ora = c.completed_at ? new Date(c.completed_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';

    // I dati di contorno. Temperatura: dagli import Garmin viene dal
    // sensore al polso, che segna qualche grado in più dell'aria.
    var altri = [];
    var altro = function (v, l) { if (v !== null && v !== undefined && v !== '') altri.push({ valore: String(v), etichetta: l }); };
    altro(c.calories_burned || null, 'kcal');
    altro(plan.max_heart_rate || null, 'battiti, massimo');
    altro(plan.cadence_avg ? plan.cadence_avg + (plan.activity_type === 'cycling' ? ' rpm' : ' spm') : null, 'cadenza');
    altro(plan.temperature === null || plan.temperature === undefined ? null : plan.temperature + ' °C', 'temperatura');
    altro(plan.humidity === null || plan.humidity === undefined ? null : plan.humidity + '%', 'umidità');
    altro(WEATHER[plan.weather], 'condizioni');
    altro(c.rating ? c.rating + ' su 5' : null, 'voto');

    // jsonb di norma arriva già come array, ma non si dà per scontato.
    var leggi = function (v) {
      if (typeof v !== 'string') return v;
      try { return JSON.parse(v); } catch (e) { return null; }
    };
    var track = leggi(plan.gps_track), battito = Sagoma.daTracciato(leggi(plan.hr_series), zonaDi, 56);

    return '<article class="ar-seduta" id="seduta-' + esc(c.id) + '">' +
      '<div><h3>' + esc(t.titolo) + '</h3>' +
        '<p class="vs-nota">' + esc(tipo) + (ora ? ', ore ' + ora : '') + '</p></div>' +
      (battito.length ? Sagoma.html(battito, { battiti: true }) : '') +
      dati(Oggi.datiFatti(plan, c)) +
      (altri.length ? '<div class="detail-grid">' + altri.map(function (d) {
        return '<div class="detail-item"><div class="detail-header">' + esc(d.etichetta) + '</div>' +
               '<div class="detail-value">' + esc(d.valore) + '</div></div>';
      }).join('') + '</div>' : '') +
      // Il contenitore lo riempie route-map.js dopo l'inserimento nel DOM.
      (Array.isArray(track) && track.length > 1
        ? '<div class="arc-map" data-track="' + esc(JSON.stringify(track)) + '"></div>' : '') +
      // Tempo in zona e carico. Il tracciato ha la precedenza; dove non
      // c'è si usano i secondi per zona già contati da Garmin. Stringa
      // vuota se manca tutto: niente riquadri vuoti.
      (window.HrModel
        ? (window.HrModel.zoneBreakdownHtml(plan.hr_series, hrProfile, esc) ||
           window.HrModel.zoneBreakdownFromSeconds(plan.garmin_zone_seconds,
             hrProfile, esc, plan.garmin_training_load))
        : '') +
      (c.notes ? '<p class="ar-note">' + esc(c.notes) + '</p>' : '') +
      '<div class="vs-comandi">' +
        '<button type="button" onclick="arcEdit(\'' + esc(c.id) + '\')">Modifica</button>' +
        '<button type="button" class="vs-comandi__via" onclick="arcCancel(\'' + esc(c.id) + '\')">Elimina</button>' +
      '</div></article>';
  }

  // ── AZIONI: Annulla + Modifica (pattern condiviso con /stats) ──
  function findCompletion(id) {
    return allCompleted.find(function (c) { return c.id === id; });
  }

  async function cancelCompletion(completionId) {
    var c = findCompletion(completionId);
    if (!c) return;
    var plan = c.workout_plans || {};
    var ok = await window.showConfirm({
      title: 'Elimina dall\'archivio',
      message: 'Eliminare il completamento di "' + (plan.name || 'questo allenamento') + '"?\n' +
               'I dati di svolgimento verranno cancellati e la scheda tornerà "Da fare". Operazione irreversibile.',
      confirmText: 'Elimina',
      danger: true
    });
    if (!ok) return;

    Promise.all([
      sc.from('completed_workouts').delete().eq('id', completionId),
      c.workout_id
        // status insieme a completed: restava 'completato', e la pagina
        // Oggi avrebbe continuato a darla per fatta.
        ? sc.from('workout_plans').update({ completed: false, status: 'da_fare', completed_at: null, average_heart_rate: null })
            .eq('id', c.workout_id).eq('user_id', currentUser.id)
        : Promise.resolve({ error: null })
    ]).then(function (results) {
      var errs = results.filter(function (r) { return r.error; });
      if (errs.length) { toast('Errore: ' + (errs[0].error.message || 'riprova'), 'error'); return; }
      toast('Allenamento eliminato dall\'archivio.', 'success');
      fetchData(); // ricarica + ridisegna (mantiene il giorno aperto se ha ancora entry)
    });
  }
  window.arcCancel = cancelCompletion;

  function editCompletion(completionId) {
    var c = findCompletion(completionId);
    if (!c) return;
    openEditModal(c);
  }
  window.arcEdit = editCompletion;

  function openEditModal(c) {
    var modal = document.getElementById('editCompletionModal');
    var plan = c.workout_plans || {};
    document.getElementById('ecmTitle').textContent = 'Modifica: ' + Oggi.titolo(plan).titolo;

    var d = c.completed_at ? new Date(c.completed_at) : new Date();
    var local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    document.getElementById('ecmDate').value      = local.toISOString().slice(0, 16);
    document.getElementById('ecmDuration').value  = c.actual_duration || '';
    document.getElementById('ecmCalories').value  = c.calories_burned || '';
    document.getElementById('ecmDistance').value  = c.distance || '';
    document.getElementById('ecmHeartRate').value = c.heart_rate_avg || '';
    document.getElementById('ecmNotes').value     = c.notes || '';
    // Temperatura e meteo vivono su workout_plans (denormalizzate), non
    // su completed_workouts: qui arrivano dalla join.
    var tEl = document.getElementById('ecmTemperature');
    var wEl = document.getElementById('ecmWeather');
    if (tEl) tEl.value = (plan.temperature !== null && plan.temperature !== undefined) ? plan.temperature : '';
    if (wEl) wEl.value = plan.weather || '';

    modal.dataset.completionId = c.id;
    modal.dataset.workoutId = c.workout_id || '';
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  }

  function closeEditModal() {
    var modal = document.getElementById('editCompletionModal');
    modal.style.display = 'none';
    // Sotto può esserci ancora il giorno aperto: la pagina resta ferma.
    if (!selectedDay) document.body.style.overflow = '';
  }
  window.arcCloseEditModal = closeEditModal;

  function saveEditCompletion() {
    var modal = document.getElementById('editCompletionModal');
    var completionId = modal.dataset.completionId;
    var workoutId = modal.dataset.workoutId;
    if (!completionId) return;

    var dateInput = document.getElementById('ecmDate').value.trim();
    var duration  = parseInt(document.getElementById('ecmDuration').value, 10);
    var calories  = parseInt(document.getElementById('ecmCalories').value, 10);
    var distance  = parseFloat(document.getElementById('ecmDistance').value);
    var heartRate = parseInt(document.getElementById('ecmHeartRate').value, 10);
    var notes     = document.getElementById('ecmNotes').value.trim();
    // 0 gradi e' legittimo: campo vuoto -> null, non 0
    var tRaw      = (document.getElementById('ecmTemperature') || {}).value;
    var temperature = (tRaw === undefined || String(tRaw).trim() === '') ? null : parseFloat(tRaw);
    if (temperature !== null && isNaN(temperature)) temperature = null;
    var weather   = (document.getElementById('ecmWeather') || {}).value || null;

    if (!dateInput) { toast('Inserisci la data di svolgimento.', 'error'); return; }
    if (isNaN(duration) || duration <= 0) { toast('Inserisci una durata valida (> 0).', 'error'); return; }

    var completedAtIso = new Date(dateInput).toISOString();
    var payload = {
      completed_at:    completedAtIso,
      actual_duration: duration,
      calories_burned: !isNaN(calories) && calories > 0 ? calories : null,
      distance:        !isNaN(distance) && distance > 0 ? distance : null,
      heart_rate_avg:  !isNaN(heartRate) && heartRate > 0 ? heartRate : null,
      notes:           notes || null
    };

    var btn = document.getElementById('ecmSaveBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvo...'; }

    Promise.all([
      sc.from('completed_workouts').update(payload).eq('id', completionId),
      workoutId
        ? updatePlan(workoutId, completedAtIso, payload.heart_rate_avg, temperature, weather)
        : Promise.resolve({ error: null })
    ]).then(function (results) {
      if (btn) { btn.disabled = false; btn.textContent = 'Salva modifiche'; }
      var errs = results.filter(function (r) { return r.error; });
      if (errs.length) { toast('Errore salvataggio: ' + (errs[0].error.message || 'riprova'), 'error'); return; }
      closeEditModal();
      toast('Modifiche salvate.', 'success');
      fetchData();
    });
  }
  // temperature e weather richiedono migrations/003-weather.sql: se manca,
  // l'update fallirebbe in blocco perdendo anche data e FC. Al primo errore
  // riproviamo senza, come già facciamo altrove.
  function updatePlan(workoutId, completedAtIso, hr, temperature, weather) {
    var base = { completed_at: completedAtIso, average_heart_rate: hr };
    return sc.from('workout_plans')
      .update(Object.assign({}, base, { temperature: temperature, weather: weather }))
      .eq('id', workoutId).eq('user_id', currentUser.id)
      .then(function (res) {
        if (!res.error) return res;
        console.warn('Archivio: colonne meteo non disponibili, eseguire ' +
                     'migrations/003-weather.sql. Salvo senza.', res.error);
        return sc.from('workout_plans').update(base)
          .eq('id', workoutId).eq('user_id', currentUser.id);
      });
  }


  // ── Utilità ───────────────────────────────────────────────────
  // completed_at è timestamptz; ricavo la data nel fuso LOCALE dell'utente
  function toLocalDayKey(iso) {
    var d = new Date(iso);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function esc(s) {
    if (window.escapeHtml) return window.escapeHtml(s);
    return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function toast(msg, type, ms) {
    if (window.showToast) { window.showToast(msg, type, ms); return; }
    alert(msg);
  }

  // ESC chiude una finestra alla volta, quella sopra.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || document.querySelector('.app-confirm-overlay')) return;
    if (document.getElementById('editCompletionModal').style.display === 'flex') closeEditModal();
    else if (selectedDay) closeDetail();
  });
});
