/**
 * archivio.js
 * Pagina Archivio: calendario mensile navigabile + dettaglio per giorno
 * degli allenamenti completati. Riusa il pattern modifica/annulla di /stats.
 *
 * Dati: completed_workouts (join workout_plans per nome + activity_type).
 */
'use strict';

document.addEventListener('DOMContentLoaded', function () {
  var sc = window.supabaseClient;
  var currentUser = null;
  var hrProfile   = null;   // { maxHr, restHr } per il riquadro delle zone

  // Stato vista
  var viewYear, viewMonth;            // mese mostrato (0-11)
  var allCompleted = [];              // tutti i completamenti dell'utente
  var byDay = {};                     // 'YYYY-MM-DD' → [completion, ...]
  var statusPlans = [];               // schede riposo/saltato
  var statusByDay = {};               // 'YYYY-MM-DD' → [plan, ...]
  var selectedDay = null;             // giorno aperto nel dettaglio

  var STATUS_META = {
    riposo:  { label: 'Riposo',  icon: 'fa-bed',     color: '#3b82f6' },
    saltato: { label: 'Saltato', icon: 'fa-forward', color: '#ef4444' }
  };

  var MONTHS = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno',
                'Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];

  var WEATHER = {
    sereno:   { icon: 'fa-sun',              label: 'Sereno'    },
    nuvoloso: { icon: 'fa-cloud',            label: 'Nuvoloso'  },
    pioggia:  { icon: 'fa-cloud-rain',       label: 'Pioggia'   },
    vento:    { icon: 'fa-wind',             label: 'Vento'     },
    neve:     { icon: 'fa-snowflake',        label: 'Neve'      },
    afoso:    { icon: 'fa-temperature-high', label: 'Afoso'     },
    indoor:   { icon: 'fa-house',            label: 'Al chiuso' }
  };

  var ACT = {
    running:  { label: 'Corsa',     icon: 'fa-person-running' },
    gym:      { label: 'Palestra',  icon: 'fa-dumbbell' },
    yoga:     { label: 'Yoga',      icon: 'fa-spa' },
    cycling:  { label: 'Ciclismo',  icon: 'fa-person-biking' },
    mobility: { label: 'Mobilità',  icon: 'fa-child-reaching' },
    walking:  { label: 'Camminata', icon: 'fa-person-walking' }
  };

  // ── Init ──────────────────────────────────────────────────────
  sc.auth.getSession().then(function (res) {
    if (res.error || !res.data.session) { window.location.href = '/'; return; }
    currentUser = res.data.session.user;

    var now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth();

    bindUI();

    // Il profilo cardiaco serve al riquadro "Tempo in zona": senza FC
    // massima non ci sono zone da calcolare. Si carica una volta sola, in
    // parallelo ai completamenti, e se non arriva il riquadro
    // semplicemente non compare — il resto dell'archivio non dipende da
    // lui, quindi un errore qui non deve fermare la pagina.
    if (window.HrModel) {
      window.HrModel.loadProfile(sc, currentUser.id)
        .then(function (p) { hrProfile = p; render(); })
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
    var logout = document.getElementById('logoutBtn');
    if (logout) logout.addEventListener('click', function () {
      sc.auth.signOut().then(function () { window.location.href = '/'; });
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
  var PLAN_COLS = ['name', 'activity_type', 'gps_track', 'max_heart_rate',
                   'temperature', 'weather', 'humidity', 'hr_series', 'cadence_avg',
                   // 010: dalle schede completate via Personal API
                   'garmin_zone_seconds', 'garmin_training_load'];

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
  function fetchData() {
    var plan = PLAN_COLS.slice();
    var dropped = [];

    function attempt(n) {
      if (n > 8) {
        handle({ error: new Error('Troppi tentativi di ripiego'), data: null });
        return;
      }
      query(BASE_COLS + ',workout_plans(' + plan.join(',') + ')', function (res) {
        if (!res.error) {
          if (dropped.length) {
            console.warn('Archivio: colonne non ancora presenti nel database, ' +
                         'eseguire le migrazioni in migrations/. Ignorate: ' +
                         dropped.join(', '));
          }
          handle(res);
          return;
        }
        if (!isMissingColumnError(res.error)) { handle(res); return; }

        var bad = missingColumnName(res.error);
        // Senza sapere QUALE colonna manca non si può togliere alla
        // cieca: meglio mostrare l'errore vero.
        if (!bad || plan.indexOf(bad) === -1) { handle(res); return; }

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

  function handle(res) {
    if (res.error) {
      console.error('Archivio: errore caricamento', res.error);
      document.getElementById('arcGrid').innerHTML =
        '<div class="arc-loading" style="color:#dc2626;">Errore nel caricamento. Riprova.</div>';
      return;
    }
    allCompleted = res.data || [];
    // Carica anche le schede riposo/saltato per mostrarle sul calendario.
    ensureArcStatusStyles();
    sc.from('workout_plans')
      .select('id,name,activity_type,status,skip_reason,scheduled_date,created_at')
      .eq('user_id', currentUser.id)
      .in('status', ['riposo', 'saltato'])
      .then(function (r2) {
        statusPlans = (r2 && !r2.error) ? (r2.data || []) : [];
        indexByDay();
        render();
      });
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

  // Voce di dettaglio per una scheda riposo/saltato
  function renderStatusEntry(p) {
    var m = STATUS_META[p.status] || { label: p.status, icon: 'fa-circle', color: '#94a3b8' };
    var reason = (p.status === 'saltato' && p.skip_reason)
      ? '<div class="arc-entry-note">Motivo: ' + esc(p.skip_reason) + '</div>' : '';
    return '<div class="arc-entry arc-entry--status" style="border-left:4px solid ' + m.color + '">' +
      '<div class="arc-entry-top"><div>' +
        '<div class="arc-entry-name"><i class="fas ' + m.icon + '" style="color:' + m.color + '"></i>' + esc(p.name || 'Scheda') + '</div>' +
        '<div class="arc-entry-time"><span style="color:' + m.color + ';font-weight:700">' + m.label + '</span></div>' +
      '</div></div>' + reason +
      '</div>';
  }

  // CSS puntini/voci stato (iniettato una volta)
  function ensureArcStatusStyles() {
    if (document.getElementById('arc-status-styles')) return;
    var s = document.createElement('style');
    s.id = 'arc-status-styles';
    s.textContent =
      '.arc-day-dots{position:absolute;bottom:3px;left:50%;transform:translateX(-50%);display:flex;gap:3px}' +
      '.arc-dot{width:6px;height:6px;border-radius:50%;display:inline-block}' +
      '.arc-day{position:relative}' +
      '.arc-entry--status{background:#fafbfc}';
    document.head.appendChild(s);
  }

  // ── Render completo ───────────────────────────────────────────
  function render() {
    renderMonthLabel();
    renderMonthSummary();
    renderGrid();
    // se un giorno selezionato è in questo mese, riaprilo aggiornato
    if (selectedDay && selectedDay.indexOf(monthPrefix()) === 0) {
      openDetail(selectedDay);
    }
  }

  function renderMonthLabel() {
    document.getElementById('arcMonthLabel').textContent = MONTHS[viewMonth] + ' ' + viewYear;
  }

  function monthPrefix() {
    return viewYear + '-' + pad(viewMonth + 1);
  }

  function renderMonthSummary() {
    var prefix = monthPrefix();
    var monthEntries = allCompleted.filter(function (c) {
      return c.completed_at && toLocalDayKey(c.completed_at).indexOf(prefix) === 0;
    });
    var days = {};
    var kcal = 0, mins = 0;
    monthEntries.forEach(function (c) {
      days[toLocalDayKey(c.completed_at)] = true;
      kcal += (c.calories_burned || 0);
      mins += (c.actual_duration || 0);
    });
    // Riposi/saltati del mese
    var rest = 0, skip = 0;
    statusPlans.forEach(function (p) {
      var key = p.scheduled_date ? String(p.scheduled_date).slice(0, 10) : (p.created_at ? toLocalDayKey(p.created_at) : '');
      if (key.indexOf(prefix) !== 0) return;
      if (p.status === 'riposo') rest++;
      else if (p.status === 'saltato') skip++;
    });

    var el = document.getElementById('arcMonthSummary');
    el.innerHTML =
      kpi('blue',   'fa-calendar-check', Object.keys(days).length, 'Giorni attivi') +
      kpi('green',  'fa-dumbbell',       monthEntries.length,      'Allenamenti') +
      kpi('orange', 'fa-fire',           kcal,                     'Calorie') +
      kpi('blue',   'fa-clock',          mins + ' min',            'Tempo totale') +
      kpi('blue',   'fa-bed',            rest,                     'Riposi') +
      kpi('orange', 'fa-forward',        skip,                     'Saltati');
  }

  function kpi(color, icon, val, lbl) {
    return '<div class="arc-kpi">' +
      '<div class="arc-kpi-icon ' + color + '"><i class="fas ' + icon + '"></i></div>' +
      '<div><div class="arc-kpi-val">' + val + '</div><div class="arc-kpi-lbl">' + lbl + '</div></div>' +
      '</div>';
  }

  function renderGrid() {
    var grid = document.getElementById('arcGrid');
    var todayKey = toLocalDayKey(new Date().toISOString());

    // primo giorno del mese e offset (lun=0)
    var first = new Date(viewYear, viewMonth, 1);
    var startOffset = (first.getDay() + 6) % 7; // lun=0 ... dom=6
    var daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    var html = '';
    // celle vuote iniziali
    for (var i = 0; i < startOffset; i++) {
      html += '<div class="arc-day arc-day--empty"></div>';
    }
    // giorni del mese
    for (var d = 1; d <= daysInMonth; d++) {
      var key = viewYear + '-' + pad(viewMonth + 1) + '-' + pad(d);
      var entries = byDay[key] || [];
      var stEntries = statusByDay[key] || [];
      var hasWork = entries.length > 0;
      var hasStatus = stEntries.length > 0;
      var kcal = entries.reduce(function (s, c) { return s + (c.calories_burned || 0); }, 0);

      var cls = 'arc-day';
      if (hasWork) cls += ' arc-day--done';
      if (key === todayKey) cls += ' arc-day--today';
      if (key === selectedDay) cls += ' arc-day--selected';

      // Puntini stato (riposo blu / saltato rosso)
      var dots = '';
      if (hasStatus) {
        var seen = {};
        stEntries.forEach(function (p) {
          if (seen[p.status]) return; seen[p.status] = true;
          var m = STATUS_META[p.status];
          if (m) dots += '<span class="arc-dot" title="' + m.label + '" style="background:' + m.color + '"></span>';
        });
      }

      var clickable = hasWork || hasStatus;
      var attr = clickable ? ' onclick="arcOpenDay(\'' + key + '\')" role="button" tabindex="0"' : '';
      html += '<div class="' + cls + '"' + attr + '>' +
        (hasWork ? '<span class="arc-day-count">' + entries.length + '</span>' : '') +
        '<span class="arc-day-num">' + d + '</span>' +
        (hasWork && kcal > 0 ? '<span class="arc-day-kcal">' + kcal + ' kcal</span>' : '') +
        (dots ? '<span class="arc-day-dots">' + dots + '</span>' : '') +
        '</div>';
    }
    grid.innerHTML = html;
  }

  // ── Dettaglio giorno ──────────────────────────────────────────
  function openDetail(dayKey) {
    selectedDay = dayKey;
    var entries = (byDay[dayKey] || []).slice().sort(function (a, b) {
      return new Date(a.completed_at) - new Date(b.completed_at);
    });
    var stEntries = statusByDay[dayKey] || [];

    var card = document.getElementById('arcDetailCard');
    var dateEl = document.getElementById('arcDetailDate');
    var body = document.getElementById('arcDetailBody');

    dateEl.textContent = formatLongDate(dayKey);

    if (!entries.length && !stEntries.length) {
      body.innerHTML = '<div class="arc-empty"><i class="fas fa-inbox"></i><p>Nessun allenamento questo giorno</p></div>';
    } else {
      body.innerHTML = stEntries.map(renderStatusEntry).join('') + entries.map(renderEntry).join('');
    }

    card.style.display = 'block';

    // Le mappe si disegnano DOPO aver reso visibile la card: finché era
    // display:none i contenitori misuravano 0x0 e Leaflet non poteva
    // calcolare lo zoom, quindi la mappa restava vuota.
    if (entries.length && window.routeMapRenderAll) {
      window.routeMapRenderAll(body);
    }

    // evidenzia la cella
    renderGrid();
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  window.arcOpenDay = openDetail;

  function closeDetail() {
    selectedDay = null;
    var card = document.getElementById('arcDetailCard');
    if (card) card.style.display = 'none';
    renderGrid();
  }

  function renderEntry(c) {
    var plan = c.workout_plans || {};
    var act = ACT[(plan.activity_type || '').toLowerCase()] || { label: plan.activity_type || 'Allenamento', icon: 'fa-dumbbell' };
    var time = c.completed_at ? new Date(c.completed_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';

    var metrics = [];
    if (c.actual_duration) metrics.push(metric('fa-clock', c.actual_duration + ' min', 'durata'));
    if (c.calories_burned) metrics.push(metric('fa-fire', c.calories_burned + ' kcal', 'calorie'));
    if (c.distance)        metrics.push(metric('fa-route', c.distance + ' km', 'distanza'));
    if (c.heart_rate_avg)  metrics.push(metric('fa-heart-pulse', c.heart_rate_avg + ' bpm', 'FC media'));
    if (plan.max_heart_rate) metrics.push(metric('fa-arrow-up', plan.max_heart_rate + ' bpm', 'FC max'));
    if (plan.cadence_avg)  metrics.push(metric('fa-shoe-prints', plan.cadence_avg + (plan.activity_type === 'cycling' ? ' rpm' : ' spm'), 'cadenza'));
    if (c.rating)          metrics.push(metric('fa-star', c.rating + '/5', 'voto'));
    // Temperatura: dagli import Garmin viene dal sensore al polso, che
    // legge anche il calore corporeo e segna qualche grado in più.
    if (plan.temperature !== null && plan.temperature !== undefined) {
      metrics.push(metric('fa-temperature-half', plan.temperature + ' °C', 'temperatura'));
    }
    if (plan.humidity !== null && plan.humidity !== undefined) {
      metrics.push(metric('fa-droplet', plan.humidity + '%', 'umidità'));
    }
    var wx = WEATHER[plan.weather];
    if (wx) metrics.push(metric(wx.icon, wx.label, 'condizioni'));

    // Mappa del percorso: solo se l'attività ha una traccia GPS registrata
    // (le attività indoor non ne hanno). Il contenitore viene riempito da
    // route-map.js dopo l'inserimento nel DOM: Leaflet ha bisogno che
    // l'elemento sia già misurabile per calcolare lo zoom.
    // jsonb normalmente arriva già come array da supabase-js, ma non do per
    // scontato il tipo: se fosse una stringa la interpretiamo lo stesso.
    var track = plan.gps_track;
    if (typeof track === 'string') {
      try { track = JSON.parse(track); } catch (e) { track = null; }
    }
    var mapHtml = '';
    if (Array.isArray(track) && track.length > 1) {
      var mapId = 'arcMap_' + String(c.id).replace(/[^a-zA-Z0-9]/g, '');
      mapHtml = '<div class="arc-map" id="' + mapId + '" data-track="' +
                esc(JSON.stringify(track)) + '"></div>';
    }

    return '<div class="arc-entry">' +
      '<div class="arc-entry-top">' +
        '<div>' +
          '<div class="arc-entry-name"><i class="fas ' + act.icon + '"></i>' + esc(plan.name || 'Allenamento') + '</div>' +
          '<div class="arc-entry-time">' + esc(act.label) + (time ? ' · ore ' + time : '') + '</div>' +
        '</div>' +
        '<div class="arc-entry-actions">' +
          '<button class="arc-act arc-act--edit" onclick="arcEdit(\'' + esc(c.id) + '\')" title="Modifica"><i class="fas fa-pen"></i></button>' +
          '<button class="arc-act arc-act--cancel" onclick="arcCancel(\'' + esc(c.id) + '\')" title="Elimina"><i class="fas fa-trash"></i></button>' +
        '</div>' +
      '</div>' +
      (metrics.length ? '<div class="arc-entry-metrics">' + metrics.join('') + '</div>' : '') +
      mapHtml +
      // Tempo in zona e carico TRIMP, dal tracciato cardiaco della
      // sessione. Il markup lo genera hr-model.js, così dashboard e
      // archivio non hanno due copie della formula di Karvonen.
      // Restituisce stringa vuota se manca il profilo o il tracciato:
      // le attività senza cardio non mostrano un riquadro vuoto.
      (window.HrModel
        // Il tracciato ha la precedenza; dove non c'è (scheda completata
        // da Garmin, non da file) si usano i secondi per zona che Garmin
        // ha già contato.
        ? (window.HrModel.zoneBreakdownHtml(plan.hr_series, hrProfile, esc) ||
           window.HrModel.zoneBreakdownFromSeconds(plan.garmin_zone_seconds,
             hrProfile, esc, plan.garmin_training_load))
        : '') +
      (c.notes ? '<div class="arc-entry-note">' + esc(c.notes) + '</div>' : '') +
      '</div>';
  }

  function metric(icon, val, lbl) {
    return '<span class="arc-metric"><i class="fas ' + icon + '"></i><strong>' + esc(String(val)) + '</strong> ' + esc(lbl) + '</span>';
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
        ? sc.from('workout_plans').update({ completed: false, completed_at: null, average_heart_rate: null })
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
    document.getElementById('ecmTitle').textContent = plan.name || 'Allenamento';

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
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }

  function closeEditModal() {
    var modal = document.getElementById('editCompletionModal');
    if (modal) { modal.classList.remove('is-open'); document.body.style.overflow = ''; }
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
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-save"></i> Salva modifiche'; }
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

  window.arcSaveEditCompletion = saveEditCompletion;

  // ── Utilità ───────────────────────────────────────────────────
  // completed_at è timestamptz; ricavo la data nel fuso LOCALE dell'utente
  function toLocalDayKey(iso) {
    var d = new Date(iso);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function formatLongDate(dayKey) {
    var parts = dayKey.split('-');
    var d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12);
    return d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  function esc(s) {
    if (window.escapeHtml) return window.escapeHtml(s);
    return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function toast(msg, type) {
    if (window.showToast) { window.showToast(msg, type); return; }
    alert(msg);
  }

  // ESC chiude il modal
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var m = document.getElementById('editCompletionModal');
      if (m && m.classList.contains('is-open')) closeEditModal();
    }
  });
});
