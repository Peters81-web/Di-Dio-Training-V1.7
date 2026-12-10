/**
 * fase3-features.js
 * Recupero muscolare + Offline mode (Service Worker + PWA)
 */

(function () {
'use strict';

// ─── COSTANTI RECUPERO ────────────────────────────────────────────────────────

const MUSCLES = [
  { id: 'petto',    label: 'Petto',    recoveryHours: 48 },
  { id: 'schiena',  label: 'Schiena',  recoveryHours: 48 },
  { id: 'gambe',    label: 'Gambe',    recoveryHours: 72 },
  { id: 'spalle',   label: 'Spalle',   recoveryHours: 48 },
  { id: 'braccia',  label: 'Braccia',  recoveryHours: 36 },
  { id: 'core',     label: 'Core',     recoveryHours: 24 },
];

// Mappa attività → muscoli coinvolti
const ACTIVITY_MUSCLES = {
  running:  ['gambe', 'core'],
  gym:      ['petto', 'schiena', 'spalle', 'braccia', 'gambe', 'core'],
  yoga:     ['core', 'schiena'],
  cycling:  ['gambe', 'core'],
  mobility: ['core', 'schiena'],
  walking:  ['gambe'],
};

// Keyword nei nomi allenamento → muscoli
const KEYWORD_MUSCLES = {
  petto:   ['petto', 'chest', 'panca', 'bench', 'push'],
  schiena: ['schiena', 'back', 'pull', 'remator', 'stacch', 'dorsali', 'deadlift'],
  gambe:   ['gambe', 'leg', 'squat', 'lunge', 'affond', 'quad', 'glutei', 'polpacci'],
  spalle:  ['spalle', 'shoulder', 'military', 'deltoid', 'lateral'],
  braccia: ['braccia', 'bicep', 'tricep', 'curl', 'arm'],
  core:    ['core', 'addomin', 'plank', 'abs', 'lombare', 'crunch'],
};

function musclesFromWorkout(workout) {
  const actType = workout.activity_type || workout.workout_plans?.activity_type || 'gym';
  const text = [
    workout.workout_plans?.name,
    workout.workout_plans?.objective,
  ].filter(Boolean).join(' ').toLowerCase();

  // If not gym, use activity map directly
  if (actType !== 'gym') {
    return ACTIVITY_MUSCLES[actType] || ['core'];
  }

  // For gym, try to infer from workout name
  const found = new Set();
  for (const [muscle, keywords] of Object.entries(KEYWORD_MUSCLES)) {
    if (keywords.some(kw => text.includes(kw))) found.add(muscle);
  }

  // If no keywords matched, assume full body gym session
  if (found.size === 0) return ACTIVITY_MUSCLES.gym;
  return [...found];
}

// ─── RECOVERY TRACKER ────────────────────────────────────────────────────────

// Riconosce l'errore "colonna inesistente" di PostgREST, per distinguerlo da
// errori veri (rete, permessi, vincoli) che NON vanno mascherati: mascherarli
// farebbe sembrare una migrazione mancante quello che è un guasto.
function isMissingColumnError(err) {
  if (!err) return false;
  if (err.code === 'PGRST204' || err.code === '42703') return true;
  const m = String(err.message || '').toLowerCase();
  return m.includes('could not find') && m.includes('column');
}

async function initRecovery() {
  const supabase = window.supabaseClient;
  const container = document.getElementById('recoverySection');
  if (!supabase || !container) return;

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    // hr_series arriva dalla migrazione 008. Se manca, la query
    // fallirebbe in blocco e la sezione recupero sparirebbe: al primo
    // errore di colonna inesistente si riprova senza, tornando al
    // calcolo sulla FC media. Solo quell'errore: permessi e rete devono
    // restare visibili.
    const RECOVERY_COLS = (extra) =>
      'completed_at, actual_duration, heart_rate_avg, ' +
      'workout_plans(name, objective, activity_type' + (extra ? ', hr_series' : '') + ')';

    const runRecoveryQuery = (extra) => supabase
      .from('completed_workouts')
      .select(RECOVERY_COLS(extra))
      .eq('user_id', session.user.id)
      .gte('completed_at', sevenDaysAgo.toISOString())
      .order('completed_at', { ascending: false })
      .limit(20);

    let { data: completed, error: recErr } = await runRecoveryQuery(true);
    if (recErr && isMissingColumnError(recErr)) {
      console.warn('Recupero: colonna hr_series non disponibile, eseguire ' +
                   'migrations/008. Calcolo sulla FC media.', recErr);
      ({ data: completed } = await runRecoveryQuery(false));
    }

    // Parametri FC del profilo: servono a pesare il recupero sull'intensità
    // reale. Se mancano, il calcolo resta quello a tempo fisso.
    let hr = null;
    if (window.HrModel) {
      hr = await window.HrModel.loadProfile(supabase, session.user.id);
    }

    const status = calcRecoveryStatus(completed || [], hr);
    renderRecovery(container, status, hr);

    // Striscia dei dati di recupero (variabilità cardiaca, sonno, FC a
    // riposo): si aggiunge DOPO renderRecovery, che riscrive tutto
    // l'innerHTML del contenitore e cancellerebbe qualsiasi cosa
    // inserita prima. Se migrations/007 non è stata eseguita si toglie
    // da sola e la sezione resta esattamente com'era.
    if (window.DailyMetrics) {
      window.DailyMetrics.render(container, session.user.id);
    }
  } catch (err) {
    console.warn('Recovery init error:', err);
    container.style.display = 'none';
  }
}

// Quanto una sessione pesa sul recupero, in base alla zona della sua FC
// MEDIA. Un fondo lento e un intervallato non possono bloccare le gambe per
// lo stesso numero di ore: era il limite principale del calcolo a tempo fisso.
//
// I coefficienti sono una scelta ragionevole, non una misura: moltiplicano le
// ore di recupero previste per ciascun muscolo.
const ZONE_LOAD = {
  1: 0.5,   // Recupero  — quasi nessun costo
  2: 0.7,   // Fondo     — aerobico leggero
  3: 1.0,   // Medio     — riferimento
  4: 1.4,   // Soglia    — impegnativo
  5: 1.8    // Massimale — molto costoso
};

// Sessione di riferimento: 45 minuti. La crescita è sotto-lineare (radice
// quadrata) perché il recupero non raddoppia raddoppiando la durata, e resta
// comunque limitata fra 0,6x e 1,6x per non produrre valori assurdi.
const REFERENCE_MINUTES = 45;

function durationFactor(minutes) {
  if (!(minutes > 0)) return 1;
  const f = Math.sqrt(minutes / REFERENCE_MINUTES);
  return Math.min(1.6, Math.max(0.6, f));
}

function sessionLoad(workout, hr) {
  const bpm = workout.heart_rate_avg;
  const plan = workout.workout_plans || {};
  const canZone = !!(hr && hr.maxHr && window.HrModel);

  // Con il tracciato cardiaco (hr_series, migrazione 008) il coefficiente
  // si calcola sul tempo DAVVERO passato in ciascuna zona, non su quella
  // della media. La differenza è sostanziale: su una corsa reale la media
  // dava zona 2 (coefficiente 0,7) mentre il 45% del tempo era in zona 3 e
  // il 5% in zona 4, che pesano molto di più. Con la media, quella sessione
  // risultava quasi gratis per il recupero.
  let zoneFactor = null;
  let zone = null;
  let fromSeries = false;

  if (canZone && Array.isArray(plan.hr_series) && plan.hr_series.length > 1) {
    const tz = window.HrModel.timeInZones(plan.hr_series, hr.maxHr, hr.restHr);
    if (tz && tz.total > 0) {
      // Media dei coefficienti pesata sul tempo trascorso in ogni zona.
      let acc = 0;
      for (let z = 1; z <= 5; z++) acc += ZONE_LOAD[z] * (tz.secs[z] / tz.total);
      zoneFactor = acc;
      fromSeries = true;
      // La zona mostrata resta quella dominante, che è l'informazione
      // sintetica più onesta quando se ne può dare una sola.
      let best = 1;
      for (let z = 2; z <= 5; z++) if (tz.secs[z] > tz.secs[best]) best = z;
      zone = best;
    }
  }

  if (zoneFactor === null) {
    zone = canZone ? window.HrModel.zoneOf(bpm, hr.maxHr, hr.restHr) : null;
    // Senza FC non possiamo pesare l'intensità: coefficiente neutro, e lo
    // dichiariamo nell'interfaccia invece di far finta di saperlo.
    zoneFactor = zone ? ZONE_LOAD[zone] : 1;
  }

  const factor = zoneFactor * durationFactor(workout.actual_duration);

  return {
    factor: Math.min(2, Math.max(0.4, factor)),
    // Il coefficiente di intensità SENZA la durata serve a unire più
    // sessioni in una sola uscita: la durata va sommata prima, non dopo,
    // o la crescita sotto-lineare verrebbe applicata a ogni pezzo.
    zoneFactor: zoneFactor,
    zone: zone,
    hasHr: !!(bpm > 0),
    fromSeries: fromSeries
  };
}

// ─── LA FATICA SI SOMMA ──────────────────────────────────────────────────────
//
// Fino al 10 dicembre, per ogni muscolo contava SOLO la sessione più
// recente. Su dati veri questo sbaglia nel verso peggiore.
//
// Il 9 dicembre: 3×800 VO2max alle 14:52, con il 68% del tempo in Z4-Z5,
// e poi dieci minuti di corsa alle 15:19. La VO2max spariva dal calcolo
// perché l'ultima sessione era l'altra — e siccome la corsetta pesa meno,
// le ore di recupero previste SCENDEVANO da 68,7 a 53,7. A ventiquattr'ore
// il pannello mostrava 45% invece di 36%: l'allenamento in più ALZAVA il
// recupero, proprio dopo la seduta più dura della settimana.
//
// Ora ogni uscita lascia un residuo di fatica che si esaurisce col tempo,
// e il recupero è cento meno la somma dei residui. Con una sola uscita il
// numero è identico a prima: è una generalizzazione, non un altro modello.
//
// PRIMA PERÒ SI RAGGRUPPA. Tre corse in quarantaquattro minuti sono una
// uscita sola spezzata dall'orologio, non tre stimoli distinti: sommarne i
// residui conterebbe tre volte un allenamento solo, che è l'errore opposto
// e altrettanto falso. Si uniscono le sessioni che si toccano, e l'uscita
// unita ha la durata totale e l'intensità media pesata sulla durata.
const BOUT_GAP_MIN = 60;

/**
 * Le sessioni che toccano un muscolo, unite in uscite.
 *
 * La fine di una sessione si stima come inizio + durata: completed_at è
 * l'istante di PARTENZA per tutto ciò che viene importato. Un errore qui
 * sposta solo il confine fra "stessa uscita" e "uscite diverse", che a
 * un'ora di tolleranza è innocuo.
 */
function raggruppaUscite(sessioni) {
  const ord = sessioni.slice().sort((a, b) => a.ts - b.ts);
  const uscite = [];
  ord.forEach(s => {
    const min = s.minuti > 0 ? s.minuti : 0;
    const u = uscite[uscite.length - 1];
    if (u && (s.ts - u.fine) <= BOUT_GAP_MIN * 60000) {
      u.fine = Math.max(u.fine, s.ts + min * 60000);
      u.ultimoInizio = Math.max(u.ultimoInizio, s.ts);
      u.minuti += min;
      u.pezzi.push(s);
    } else {
      uscite.push({
        inizio: s.ts, fine: s.ts + min * 60000, ultimoInizio: s.ts,
        minuti: min, pezzi: [s]
      });
    }
  });
  return uscite;
}

/**
 * Intensità e durata di un'uscita intera.
 *
 * L'intensità è la media dei coefficienti pesata sulla durata dei pezzi:
 * venti minuti di VO2max dentro quarantacinque di corsa contano per i
 * venti che sono, né più né meno. La durata si somma PRIMA di applicare
 * la crescita sotto-lineare, altrimenti tre spezzoni da quindici minuti
 * peserebbero meno di una sessione unica da quarantacinque.
 */
function caricoUscita(u) {
  let somma = 0, peso = 0;
  u.pezzi.forEach(p => {
    const w = p.minuti > 0 ? p.minuti : 1;
    somma += p.zoneFactor * w;
    peso  += w;
  });
  const zf = peso > 0 ? somma / peso : 1;
  const f  = zf * durationFactor(u.minuti);
  return { zoneFactor: zf, factor: Math.min(2, Math.max(0.4, f)) };
}

/** La zona del pezzo più lungo: la sintesi più onesta quando se ne dà una sola. */
function zonaDominante(u) {
  let best = null, dur = -1;
  u.pezzi.forEach(p => {
    const w = p.minuti > 0 ? p.minuti : 1;
    if (p.zone && w > dur) { best = p.zone; dur = w; }
  });
  return best;
}

function calcRecoveryStatus(completedWorkouts, hr) {
  const now = Date.now();

  // muscolo → tutte le sessioni che lo hanno coinvolto nel periodo. Non
  // più soltanto l'ultima: vedi "LA FATICA SI SOMMA" qui sopra.
  const perMuscolo = {};
  let withHr = 0, total = 0, withSeries = 0;

  completedWorkouts.forEach(w => {
    const ts = new Date(w.completed_at).getTime();
    if (!isFinite(ts)) return;
    const load = sessionLoad(w, hr);
    total++;
    if (load.hasHr && load.zone) withHr++;
    if (load.fromSeries) withSeries++;

    const s = { ts: ts, minuti: w.actual_duration,
                zoneFactor: load.zoneFactor, zone: load.zone };
    musclesFromWorkout(w).forEach(m => {
      (perMuscolo[m] = perMuscolo[m] || []).push(s);
    });
  });

  const rows = MUSCLES.map(muscle => {
    const sessioni = perMuscolo[muscle.id];
    if (!sessioni || !sessioni.length) {
      return Object.assign({}, muscle, { pct: 100, state: 'rested', hoursAgo: null, zone: null });
    }

    const uscite = raggruppaUscite(sessioni);
    let residuo = 0, recente = null;

    uscite.forEach(u => {
      const needed = muscle.recoveryHours * caricoUscita(u).factor;
      // Il tempo si conta dall'inizio dell'ultimo pezzo dell'uscita,
      // com'era prima: completed_at ha significati diversi a seconda di
      // come l'allenamento è entrato (inizio per gli import, momento del
      // clic per i completamenti a mano), e inventare una fine
      // sposterebbe il conto proprio dove il dato è meno affidabile.
      const ore = (now - u.ultimoInizio) / 3600000;
      // Fra 0 e 1 anche con l'orologio sfasato: un completed_at nel
      // futuro darebbe un residuo maggiore di uno, cioè una fatica che
      // non esiste.
      residuo += Math.max(0, Math.min(1, 1 - ore / needed));
      if (!recente || u.ultimoInizio > recente.ts) {
        recente = { ts: u.ultimoInizio, ore: ore, needed: needed,
                    zone: zonaDominante(u), pezzi: u.pezzi.length };
      }
    });

    const pct = Math.max(0, Math.min(100, Math.round((1 - residuo) * 100)));

    let state;
    if (pct >= 85)      state = 'recovered';
    else if (pct >= 40) state = 'partial';
    else                state = 'fatigued';

    return Object.assign({}, muscle, {
      pct: pct,
      state: state,
      hoursAgo: Math.round(recente.ore),
      hoursNeeded: Math.round(recente.needed),
      uscite: uscite.length,
      sessioni: sessioni.length,
      zone: recente.zone
    });
  });

  // Serve all'interfaccia per dire su quanti allenamenti l'intensità è
  // stata considerata davvero.
  rows.coverage = { withHr: withHr, total: total, withSeries: withSeries };
  return rows;
}


function renderRecovery(container, status, hr) {
  const stateText = { recovered: 'Pronto', partial: 'In recupero', fatigued: 'Stanco', rested: 'Riposato' };

  const rows = status.map(m => {
    // Il titolo spiega COSA ha determinato quel valore: senza, la
    // percentuale sembra uscire dal nulla.
    const detail = m.state === 'rested'
      ? 'Nessun allenamento negli ultimi 7 giorni'
      : `Ultimo lavoro ${m.hoursAgo}h fa · recupero stimato ${m.hoursNeeded}h` +
        (m.zone ? ` · sessione in Z${m.zone}` : ' · intensità non disponibile') +
        // Se contribuisce più di un'uscita bisogna dirlo: altrimenti la
        // percentuale non torna con le ore scritte qui accanto, e sembra
        // sbagliata proprio quando è più completa.
        (m.uscite > 1
          ? ` · pesano anche le ${m.uscite - 1} uscite precedenti`
          : (m.sessioni > 1 ? ` · ${m.sessioni} sessioni in un'unica uscita` : ''));

    return `
    <div class="muscle-row ${m.state}" title="${detail}">
      <div class="muscle-row-dot"></div>
      <span class="muscle-row-name">${m.label}</span>
      <div class="muscle-row-bar-wrap">
        <div class="muscle-row-bar" style="width:${m.pct}%"></div>
      </div>
      <span class="muscle-row-pct">${m.state === 'rested' ? '—' : m.pct + '%'}</span>
      <span class="muscle-row-state">${stateText[m.state] || ''}</span>
    </div>`;
  }).join('');

  const cov = status.coverage || { withHr: 0, total: 0, withSeries: 0 };
  const seriesNote = cov.withSeries > 0
    ? ` Su ${cov.withSeries} ${cov.withSeries === 1 ? 'allenamento' : 'allenamenti'} l'intensità è pesata sul tracciato cardiaco completo, non sulla media.`
    : '';

  const intensityNote = cov.total === 0
    ? ''
    : (cov.withHr === cov.total
        ? 'Intensità considerata su tutti gli allenamenti del periodo.' + seriesNote
        : cov.withHr === 0
          ? 'Nessun allenamento del periodo ha la frequenza cardiaca: il calcolo usa solo tipo di attività e durata.'
          : `Intensità considerata su ${cov.withHr} allenamenti su ${cov.total}: per gli altri manca la frequenza cardiaca.` + seriesNote);

  const method = (hr && hr.maxHr)
    ? (hr.restHr
        ? `Zone calcolate sulla riserva cardiaca (FC max ${hr.maxHr}, riposo ${hr.restHr}).`
        : `Zone calcolate sulla percentuale della FC massima (${hr.maxHr}${hr.maxIsMeasured ? '' : ', stimata dall\'età'}). Aggiungi la FC a riposo nel <a href="/profile">profilo</a> per un calcolo più aderente.`)
    : 'FC massima non disponibile: aggiungi data di nascita o FC massima nel <a href="/profile">profilo</a> per pesare l\'intensità.';

  container.innerHTML = `
    <div class="recovery-estimate-banner">
      <i class="fas fa-circle-info" aria-hidden="true"></i>
      <div>
        <strong>È una stima, non una misura.</strong>
        Calcolata da tipo di attività, durata e intensità. Dove l'allenamento
        porta con sé il tracciato cardiaco (da file o da Garmin), l'intensità
        è pesata sul tempo davvero passato in ogni zona; altrimenti sulla FC
        media della sessione. Restano fuori la variabilità cardiaca e il
        sonno, che puoi aggiungere qui sotto. Usala come indicazione di
        massima, non al posto di come ti senti.
      </div>
    </div>

    <div class="recovery-list">${rows}</div>

    <div class="recovery-legend">
      <div class="recovery-legend-item"><div class="recovery-dot recovered"></div><span>Pronto (85%+)</span></div>
      <div class="recovery-legend-item"><div class="recovery-dot partial"></div><span>In recupero (40–84%)</span></div>
      <div class="recovery-legend-item"><div class="recovery-dot fatigued"></div><span>Stanco (&lt;40%)</span></div>
      <div class="recovery-legend-item"><div class="recovery-dot rested"></div><span>Non allenato (7gg)</span></div>
    </div>

    <details class="recovery-details">
      <summary><i class="fas fa-chevron-right" aria-hidden="true"></i> Come viene calcolato</summary>
      <div class="recovery-details-body">
        <p>Per ogni gruppo muscolare si parte da un tempo di recupero di
        riferimento (gambe 72h, petto/schiena/spalle 48h, braccia 36h, core 24h),
        poi lo si moltiplica per l'intensità e la durata dell'uscita che lo ha
        coinvolto.</p>
        <p><strong>Le uscite si sommano.</strong> Ognuna lascia una quota di
        fatica che si esaurisce col passare delle ore, e il recupero è quanto
        resta una volta sottratte tutte. Prima però gli allenamenti ravvicinati
        (meno di un'ora di stacco) vengono uniti in un'uscita sola: tre corse di
        seguito sono una uscita spezzata dall'orologio, non tre stimoli.</p>
        <table class="recovery-table">
          <tr><th>Zona della FC media</th><th>Effetto sul recupero</th></tr>
          <tr><td>Z1 — Recupero</td><td>×0,5</td></tr>
          <tr><td>Z2 — Fondo</td><td>×0,7</td></tr>
          <tr><td>Z3 — Medio</td><td>×1,0</td></tr>
          <tr><td>Z4 — Soglia</td><td>×1,4</td></tr>
          <tr><td>Z5 — Massimale</td><td>×1,8</td></tr>
        </table>
        <p>La durata pesa rispetto a una sessione di 45 minuti, con crescita
        sotto-lineare: due ore non richiedono il doppio del recupero di un'ora.</p>
        <p class="recovery-caveat"><strong>Cosa NON entra nel calcolo:</strong>
        la variabilità cardiaca, la frequenza a riposo del mattino, il sonno e
        lo stress. Il tracciato cardiaco continuo invece ora c'è, per gli
        allenamenti che lo portano con sé (da file o da Garmin): per quelli un
        intervallato Z2/Z5 non risulta più un Z3 costante.</p>
        <p class="recovery-caveat">${intensityNote} ${method}</p>
      </div>
    </details>`;
}

// ─── OFFLINE BANNER ───────────────────────────────────────────────────────────

function initOfflineBanner() {
  const banner = document.createElement('div');
  banner.className = 'offline-banner';
  banner.id = 'offlineBanner';
  banner.innerHTML = '<i class="fas fa-wifi-slash"></i> <span id="offlineMsg">Sei offline — alcune funzioni non disponibili</span>';
  document.body.prepend(banner);

  function update() {
    if (navigator.onLine) {
      banner.classList.remove('visible');
    } else {
      banner.classList.add('visible');
    }
  }

  window.addEventListener('online',  () => {
    banner.classList.add('online');
    document.getElementById('offlineMsg').textContent = 'Connessione ripristinata!';
    banner.classList.add('visible');
    setTimeout(() => { banner.classList.remove('visible'); banner.classList.remove('online'); }, 2500);
  });
  window.addEventListener('offline', update);
  update();
}

// ─── SERVICE WORKER ───────────────────────────────────────────────────────────

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .then(reg => {
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateToast();
          }
        });
      });
    })
    .catch(err => console.warn('SW registration failed:', err));
}

function showUpdateToast() {
  if (typeof window.showToast === 'function') {
    window.showToast('Aggiornamento disponibile — ricarica la pagina per applicarlo', 'info', 6000);
  }
}

// ─── PWA INSTALL PROMPT ───────────────────────────────────────────────────────

let deferredInstallPrompt = null;

function initPwaInstall() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;

    // Only show if not already installed
    if (window.matchMedia('(display-mode: standalone)').matches) return;
    if (sessionStorage.getItem('pwa-install-dismissed')) return;

    setTimeout(showInstallBar, 3000);
  });
}

function showInstallBar() {
  if (!deferredInstallPrompt) return;

  const bar = document.createElement('div');
  bar.className = 'pwa-install-bar';
  bar.id = 'pwaInstallBar';
  bar.innerHTML = `
    <div class="pwa-install-icon">📲</div>
    <div class="pwa-install-text">
      <strong>Installa Di Dio Training</strong>
      <small>Accesso rapido, funziona offline</small>
    </div>
    <div class="pwa-install-actions">
      <button class="btn btn-primary btn-sm" id="pwaInstallBtn" style="font-size:.8rem;padding:.4rem .9rem;">Installa</button>
      <button class="btn btn-secondary btn-sm" id="pwaDismissBtn" style="font-size:.8rem;padding:.4rem .6rem;">✕</button>
    </div>`;

  document.body.appendChild(bar);

  document.getElementById('pwaInstallBtn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    bar.remove();
    if (outcome === 'accepted' && typeof window.showToast === 'function') {
      window.showToast('App installata con successo!', 'success');
    }
  });

  document.getElementById('pwaDismissBtn').addEventListener('click', () => {
    sessionStorage.setItem('pwa-install-dismissed', '1');
    bar.remove();
  });
}

// ─── BOOT ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  registerServiceWorker();
  initOfflineBanner();
  initPwaInstall();

  // Recovery needs supabase — retry if not yet available
  if (window.supabaseClient) {
    initRecovery();
  } else {
    const t = setInterval(() => {
      if (window.supabaseClient) { clearInterval(t); initRecovery(); }
    }, 200);
    setTimeout(() => clearInterval(t), 5000);
  }
});

// Esportate per i test in Node (scripts/test-recovery-load.js). Il peso
// dell'intensità decide quante ore di recupero vengono mostrate: un
// errore qui non genera eccezioni, produce numeri credibili e sbagliati.
window.RecoveryModel = {
  _internals: {
    sessionLoad: sessionLoad,
    durationFactor: durationFactor,
    calcRecoveryStatus: calcRecoveryStatus,
    raggruppaUscite: raggruppaUscite,
    caricoUscita: caricoUscita,
    musclesFromWorkout: musclesFromWorkout,
    MUSCLES: MUSCLES,
    BOUT_GAP_MIN: BOUT_GAP_MIN,
    ZONE_LOAD: ZONE_LOAD
  }
};

})();
