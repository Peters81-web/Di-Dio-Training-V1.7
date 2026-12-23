/**
 * ===== DASHBOARD.JS - VERSIONE COMPLETA E OTTIMIZZATA =====
 * File: public/js/dashboard.js
 * 
 * Gestisce la dashboard principale dell'applicazione Di Dio Training
 * Include: caricamento allenamenti, statistiche, modal, gestione completa
 */

document.addEventListener('DOMContentLoaded', async function() {
    console.log('Inizializzazione dashboard...');
    
    // ===== VARIABILI GLOBALI =====
    let currentUser = null;
    // { maxHr, restHr, maxIsMeasured } dal profilo, o null.
    let hrProfile = null;
    let workouts = [];
    let supabaseClient = null;
    
    // ===== ELEMENTI DOM =====
    const elements = {
        workoutList: document.getElementById('workout-list'),
        weeklyStats: document.getElementById('weekly-stats'),
        completeWorkoutForm: document.getElementById('completeWorkoutForm')
    };
    
    // ===== INIZIALIZZAZIONE PRINCIPALE =====
    
    /**
     * Funzione principale di inizializzazione
     */
    async function init() {
        try {
            // Inizializzazione Supabase
             supabaseClient = window.supabaseClient;
            if (!supabaseClient) {
                showToast('Errore di configurazione: ricarica la pagina.', 'error');
                throw new Error('window.supabaseClient non disponibile');
            }
            
            // Verifica autenticazione
            const session = await checkAuthentication();
            if (!session) return;
            
            currentUser = session.user;

            // Parametri FC del profilo: servono a tradurre il tracciato
            // cardiaco in zone. Caricati una volta sola qui, non a ogni
            // apertura del dettaglio. Se le colonne della migrazione 002
            // mancano, HrModel ripiega da solo sull'età.
            if (window.HrModel) {
                hrProfile = await window.HrModel.loadProfile(supabaseClient, currentUser.id)
                    .catch(() => null);
            }

            // Setup della dashboard
            setupEventListeners();
            await loadDashboardData();

            // Ritorno da un import avviato dalla pagina /workout: l'avviso
            // va dato QUI, dopo il caricamento, perché è qui che l'utente
            // atterra e perché è questa la schermata che resta identica —
            // l'attività importata è già completata e sta in Archivio.
            // Darlo prima del caricamento lo farebbe scomparire sotto il
            // ridisegno della pagina.
            if (new URLSearchParams(location.search).get('imported') === '1') {
                history.replaceState({}, '', '/dashboard'); // pulisci l'indirizzo
                showToast('Attività importata: la trovi in Archivio.', 'success', 8000,
                          { label: 'Vai all\'Archivio', href: '/archivio' });
            }

            // Da Pianifica: "Apri la scheda" porta qui, dove si completa.
            const chiesta = new URLSearchParams(location.search).get('scheda');
            if (chiesta) {
                history.replaceState({}, '', '/dashboard');
                window.viewWorkout(chiesta);
            }

            // File condiviso da Android: il service worker l'ha messo da parte e
            // ha portato qui. Fino a dicembre 2026 succedeva su /stats.
            if (new URLSearchParams(location.search).get('shared') === '1') {
                history.replaceState({}, '', '/dashboard');
                if (window.openTcxImportFromShare) {
                    window.openTcxImportFromShare(function () {
                        loadDashboardData();
                        showToast('Attività importata: la trovi in Archivio.', 'success', 8000,
                                  { label: 'Vai all\'Archivio', href: '/archivio' });
                    });
                }
            }

            console.log('Dashboard inizializzata con successo');
            
        } catch (error) {
            console.error('Errore durante l\'inizializzazione:', error);
            showToast('Errore durante l\'inizializzazione della dashboard', 'error');
        }
    }
    
    /**
     * Verifica dell'autenticazione utente
     */
    async function checkAuthentication() {
        try {
            const { data: { session }, error } = await supabaseClient.auth.getSession();
            
            if (error) {
                console.error('Errore autenticazione:', error);
                window.location.href = '/';
                return null;
            }
            
            if (!session || !session.user) {
                console.log('Nessuna sessione valida, reindirizzamento al login');
                window.location.href = '/';
                return null;
            }
            
            return session;
        } catch (error) {
            console.error('Errore controllo autenticazione:', error);
            window.location.href = '/';
            return null;
        }
    }
    
    // ===== CARICAMENTO DATI =====
    
    /**
     * Carica tutti i dati della dashboard
     */
    async function loadDashboardData() {
        try {
            showLoading();

            // Carica dati in parallelo per migliori performance
            await Promise.all([
                loadWorkouts(),
                loadCompletions(),
                loadWeeklyStats(),
                loadCaloricBalance(),
                loadGara()
            ]);
            // Di nuovo: i numeri di una seduta già fatta arrivano da
            // loadCompletions, che può finire dopo loadWorkouts.
            safe(function () { renderToday(workouts); });

        } catch (error) {
            console.error('Errore nel caricamento dati dashboard:', error);
            showToast('Errore nel caricamento dei dati', 'error');
        } finally {
            hideLoading();
        }
    }

    /**
     * Carica e mostra il "Bilancio Calorico Stimato" del giorno corrente.
     *
     * Logica:
     *   1) profile.gender + profile.birthdate → età
     *   2) body_measurements: ultimo peso e ultima altezza non-null
     *   3) completed_workouts di OGGI → somma calories_burned
     *   4) CaloricMath.computeAll() → BMR/TDEE/deficit potenziale
     *
     * Se mancano dati essenziali, mostra una card "completa il profilo"
     * con link al /profile. Sempre con disclaimer onesto.
     */
    async function loadCaloricBalance() {
        const section = document.getElementById('caloricBalanceSection');
        const card    = document.getElementById('caloricBalanceCard');
        if (!section || !card || !window.CaloricMath) return;

        // Mostra la sezione (sempre — anche se profilo incompleto, l'utente
        // deve sapere che la feature esiste e come abilitarla)
        section.style.display = '';

        try {
            const todayIso = Oggi.iso(new Date());

            // 3 query parallele
            const [profileRes, measureRes, todayWorkoutsRes] = await Promise.all([
                // NB: activity_level non esiste come colonna oggi; useremo
                // 'sedentary' di default. Quando aggiungeremo la colonna basta
                // includerla nel select.
                supabaseClient
                    .from('profiles')
                    .select('gender, birthdate')
                    .eq('id', currentUser.id)
                    .maybeSingle(),
                supabaseClient
                    .from('body_measurements')
                    .select('weight, height, date')
                    .eq('user_id', currentUser.id)
                    .order('date', { ascending: false })
                    .limit(30),
                supabaseClient
                    .from('completed_workouts')
                    .select('calories_burned, completed_at')
                    .eq('user_id', currentUser.id)
                    .gte('completed_at', new Date(todayIso + 'T00:00:00').toISOString())
            ]);

            // Profilo: prendi gender + birthdate (activity_level può non esistere)
            const profile = profileRes.data || {};
            // Misurazioni: trova ultimo weight e ultimo height non-null
            const measures = measureRes.data || [];
            const latestWeight = measures.find(m => m.weight != null);
            const latestHeight = measures.find(m => m.height != null);
            // Calorie oggi
            const todayWorkouts = todayWorkoutsRes.data || [];
            const todayKcal = todayWorkouts.reduce((s, w) => s + (w.calories_burned || 0), 0);

            // Chiama l'utility pura
            const result = window.CaloricMath.computeAll({
                gender:    profile.gender,
                birthdate: profile.birthdate,
                weight:    latestWeight ? latestWeight.weight : null,
                height:    latestHeight ? latestHeight.height : null,
                activity:  profile.activity_level || 'sedentary' // fallback per quando aggiungeremo la colonna
            }, todayKcal);

            const breve = document.getElementById('calorieInBreve');
            if (breve) breve.textContent = result.ok ? result.totalExpenditure + ' kcal' : 'da completare';
            if (!result.ok) {
                renderCaloricCardIncomplete(card, result.missing, todayKcal);
            } else {
                renderCaloricCardComplete(card, result);
            }
        } catch (err) {
            console.warn('Caloric balance load error:', err);
            card.innerHTML = `
                <div class="cb-error">
                    <i class="fas fa-exclamation-triangle"></i>
                    <span>Impossibile calcolare il bilancio adesso. Riprova più tardi.</span>
                </div>
            `;
        }
    }

    function renderCaloricCardIncomplete(card, missing, todayKcal) {
        const missingList = missing.map(m => `<li>${escapeHtml(m)}</li>`).join('');
        card.innerHTML = `
            <div class="cb-incomplete">
                <div class="cb-incomplete-icon">
                    <i class="fas fa-user-cog"></i>
                </div>
                <div class="cb-incomplete-content">
                    <h3>Completa il tuo profilo</h3>
                    <p>Per stimare il tuo fabbisogno calorico giornaliero servono questi dati:</p>
                    <ul>${missingList}</ul>
                    <a href="/profile" class="btn btn-primary">
                        <i class="fas fa-arrow-right"></i> Vai al profilo
                    </a>
                </div>
                ${todayKcal > 0 ? `
                <div class="cb-incomplete-aside">
                    <div class="cb-aside-label">Hai bruciato oggi</div>
                    <div class="cb-aside-value">${todayKcal} <span>kcal</span></div>
                </div>` : ''}
            </div>
        `;
    }

    function renderCaloricCardComplete(card, r) {
        const deficitAbs = Math.abs(r.potentialDeficit);
        const inDeficit  = r.potentialDeficit < 0;
        const reliabilityMsg = r.reliability.message
            ? `<div class="cb-warn"><i class="fas fa-info-circle"></i> ${escapeHtml(r.reliability.message)}</div>`
            : '';

        // Vista compatta: il numero che conta (spesa stimata oggi) e lo stato
        // del bilancio. Il dettaglio BMR/TDEE occupava mezzo schermo sopra la
        // piega per un'informazione che si consulta, non che guida la
        // giornata: ora si apre al tocco.
        //
        // <details>/<summary> nativi: accessibili da tastiera e da screen
        // reader senza una riga di JavaScript.
        // Composizione della spesa: metabolismo basale, movimento quotidiano
        // e allenamenti. Una barra a segmenti dice a colpo d'occhio da dove
        // arriva il numero, cosa che il solo totale non comunica.
        const dailyMove = Math.max(0, r.tdeeBase - r.bmr);
        const total     = Math.max(1, r.totalExpenditure);
        const seg = v => (v / total * 100).toFixed(1);

        card.innerHTML = `
            <div class="cb-compact">
                <div class="cb-compact-main">
                    <div class="cb-compact-value">${r.totalExpenditure} <span>kcal</span></div>
                    <div class="cb-compact-label">Spesa stimata oggi</div>
                </div>
                <div class="cb-compact-chip ${inDeficit ? 'is-deficit' : 'is-surplus'}">
                    <i class="fas ${inDeficit ? 'fa-arrow-trend-down' : 'fa-arrow-trend-up'}" aria-hidden="true"></i>
                    <span>${inDeficit ? '−' + deficitAbs + ' kcal' : 'Pareggio'}</span>
                </div>
            </div>

            <div class="cb-bar" role="img"
                 aria-label="Composizione: ${r.bmr} kcal di metabolismo basale, ${dailyMove} di movimento quotidiano, ${r.workoutKcal} di allenamenti">
                <span class="cb-bar-seg cb-bar-seg--bmr"     style="width:${seg(r.bmr)}%"></span>
                <span class="cb-bar-seg cb-bar-seg--daily"   style="width:${seg(dailyMove)}%"></span>
                <span class="cb-bar-seg cb-bar-seg--workout" style="width:${seg(r.workoutKcal)}%"></span>
            </div>
            <div class="cb-legend">
                <span class="cb-legend-item"><i class="cb-dot cb-dot--bmr"></i>Basale <strong>${r.bmr}</strong></span>
                <span class="cb-legend-item"><i class="cb-dot cb-dot--daily"></i>Movimento <strong>${dailyMove}</strong></span>
                <span class="cb-legend-item"><i class="cb-dot cb-dot--workout"></i>Allenamenti <strong>${r.workoutKcal}</strong></span>
            </div>

            <details class="cb-details">
                <summary class="cb-details-toggle">
                    <i class="fas fa-chevron-right" aria-hidden="true"></i> Come è calcolato
                </summary>
                <div class="cb-breakdown">
                    <div class="cb-row">
                        <div class="cb-row-label"><i class="fas fa-bed"></i> Fabbisogno base (BMR)</div>
                        <div class="cb-row-value">${r.bmr} <span>kcal</span></div>
                    </div>
                    <div class="cb-row">
                        <div class="cb-row-label"><i class="fas fa-walking"></i> Stile ${escapeHtml(r.activityLabel)} × ${r.activityFactor}</div>
                        <div class="cb-row-value">${r.tdeeBase} <span>kcal</span></div>
                    </div>
                    <div class="cb-row cb-row-plus">
                        <div class="cb-row-label"><i class="fas fa-dumbbell"></i> Allenamenti oggi</div>
                        <div class="cb-row-value">+ ${r.workoutKcal} <span>kcal</span></div>
                    </div>
                    <div class="cb-row cb-row-total">
                        <div class="cb-row-label"><i class="fas fa-fire"></i> Spesa totale stimata</div>
                        <div class="cb-row-value">${r.totalExpenditure} <span>kcal</span></div>
                    </div>
                </div>
                <p class="cb-balance-note">
                    ${inDeficit
                        ? 'Se mantieni la dieta abituale, sei in deficit di queste calorie grazie agli allenamenti di oggi.'
                        : 'Oggi non hai ancora generato deficit con gli allenamenti. Aggiungi una sessione per crearne uno.'
                    }
                </p>
                ${reliabilityMsg}
                <div class="cb-disclaimer">
                    <i class="fas fa-info-circle"></i>
                    <span>
                        <strong>Stima indicativa</strong> basata su formula Mifflin-St Jeor (BMR) e moltiplicatore attività ${r.activityFactor}.
                        Variazione individuale ±10-15%. Per un piano nutrizionale personalizzato consulta un dietista certificato.
                        Non include cosa mangi (intake calorico) — il "deficit potenziale" assume che tu mangi al tuo TDEE base abituale.
                    </span>
                </div>
            </details>
        `;
    }
    
    /**
     * Carica gli allenamenti dell'utente
     */
    // gps_track e max_heart_rate arrivano da migrations/001-gps-track.sql.
    // Se mancassero, Postgres farebbe fallire l'INTERA query e la dashboard
    // resterebbe senza allenamenti: qui è la pagina principale, quindi vale
    // la pena tenere un ripiego invece di rischiare di svuotarla.
    // Elenco unico: non serve più distinguere "base" da "completa", perché
    // selectWorkouts() toglie solo le colonne che il database dichiara di
    // non conoscere, una alla volta. Aggiungere qui una colonna nuova è
    // quindi sicuro anche prima di eseguire la migrazione corrispondente.
    //
    // Da migrazioni:  001 → gps_track, max_heart_rate
    //                 003 → temperature, weather
    //                 004 → source
    const WORKOUT_COLS = [
        'id', 'name', 'activity_id', 'activity_type', 'total_duration',
        'difficulty', 'objective', 'warmup', 'main_phase', 'cooldown', 'notes',
        'created_at', 'scheduled_date', 'completed', 'completed_at',
        'gps_track', 'max_heart_rate', 'temperature', 'weather', 'humidity', 'source',
        'hr_series', 'status', 'skip_reason', 'cadence_avg',
        // 010: tempo in zona e carico come li calcola Garmin, per le
        // schede completate dalla Personal API invece che da file.
        'garmin_zone_seconds', 'garmin_training_load'
    ];

    function isMissingColumnError(err) {
        if (!err) return false;
        if (err.code === 'PGRST204' || err.code === '42703') return true;
        const m = String(err.message || '').toLowerCase();
        return m.includes('could not find') && m.includes('column');
    }

    /**
     * Estrae il nome della colonna mancante dal messaggio d'errore.
     * PostgREST:  Could not find the 'source' column of 'workout_plans' ...
     * Postgres :  column workout_plans.source does not exist
     */
    function missingColumnName(err) {
        const msg = String((err && err.message) || '');
        let m = msg.match(/could not find the '([^']+)' column/i);
        if (m) return m[1];
        m = msg.match(/column\s+(?:[\w.]*\.)?"?([\w]+)"?\s+does not exist/i);
        return m ? m[1] : null;
    }

    /**
     * Esegue una select togliendo UNA ALLA VOLTA solo le colonne che il
     * database dice di non conoscere.
     *
     * Prima il ripiego era tutto-o-niente: bastava che mancasse una colonna
     * (per esempio 'source' della migrazione 004) perché si ricadesse su una
     * lista minima, perdendo ANCHE gps_track e temperature, che invece
     * esistevano. Risultato: nel dettaglio spariva la mappa pur essendo la
     * traccia regolarmente salvata — e nell'Archivio, che non chiede
     * 'source', la stessa mappa si vedeva benissimo.
     */
    async function selectWorkouts(cols) {
        let current = cols.slice();
        const dropped = [];

        for (let attempt = 0; attempt < 8; attempt++) {
            const { data, error } = await supabaseClient
                .from('workout_plans')
                .select(current.join(', '))
                .eq('user_id', currentUser.id)
                .order('created_at', { ascending: false })
                // Secondo criterio, non un dettaglio estetico: le schede di
                // un piano dell'AI entrano con un solo INSERT, quindi hanno
                // created_at IDENTICO al microsecondo. A parità di chiave
                // Postgres non garantisce nessun ordine, e le stesse cinque
                // schede potevano uscire in ordine diverso da un
                // caricamento all'altro. Con la data pianificata crescente
                // il Giorno 1 viene prima del Giorno 2, sempre.
                .order('scheduled_date', { ascending: true });

            if (!error) {
                if (dropped.length) {
                    console.warn('Dashboard: colonne non ancora presenti nel database, ' +
                                 'eseguire le migrazioni in migrations/. Ignorate: ' +
                                 dropped.join(', '));
                }
                return { data, error: null, dropped };
            }
            if (!isMissingColumnError(error)) return { data: null, error, dropped };

            const bad = missingColumnName(error);
            // Se non riusciamo a capire QUALE colonna manca, non possiamo
            // togliere alla cieca: meglio restituire l'errore vero.
            if (!bad || !current.includes(bad)) return { data: null, error, dropped };

            current = current.filter(c => c !== bad);
            dropped.push(bad);
        }
        return { data: null, error: new Error('Troppi tentativi di ripiego'), dropped };
    }

    // workout_id -> { distance, calories_burned, heart_rate_avg }
    // Serve al dettaglio: distanza, calorie e FC vivono in
    // completed_workouts, mentre la dashboard legge solo workout_plans.
    // Per le attività importate quei numeri finivano dentro una stringa di
    // testo in main_phase, quindi non erano riutilizzabili.
    let completionsByWorkout = {};

    // workout id -> numero del giorno dentro il suo piano ("Giorno 3").
    // Calcolata da PlanDays sull'elenco COMPLETO, mai su quello filtrato:
    // se la si ricalcolasse dopo un filtro, cambiare provenienza
    // cambierebbe anche i numeri, e la stessa scheda sarebbe "Giorno 3"
    // o "Giorno 1" a seconda di cosa sta guardando l'utente.
    let dayNumberById = {};

    /**
     * Solo i piani dell'AI vengono numerati. Su un'attività importata da
     * Garmin o su una scheda scritta a mano "Giorno 1" non significa
     * niente: non fanno parte di una sequenza.
     */
    function computeDayNumbers(list) {
        if (!window.PlanDays) { dayNumberById = {}; return; }
        dayNumberById = window.PlanDays.planDayNumbersById(
            (list || []).filter(w => sourceOf(w) === 'ai')
        );
    }

    async function loadCompletions() {
        try {
            const { data, error } = await supabaseClient
                .from('completed_workouts')
                .select('workout_id, distance, calories_burned, heart_rate_avg, actual_duration')
                .eq('user_id', currentUser.id);
            if (error) throw error;
            completionsByWorkout = {};
            (data || []).forEach(c => {
                if (c.workout_id) completionsByWorkout[c.workout_id] = c;
            });
        } catch (err) {
            // Non critico: senza, il dettaglio mostra solo i dati del piano
            console.warn('Dettagli completamenti non disponibili:', err);
            completionsByWorkout = {};
        }
    }

    async function loadWorkouts() {
        try {
            const { data, error } = await selectWorkouts(WORKOUT_COLS);
            if (error) throw error;

            workouts = data || [];
            safe(function () { computeDayNumbers(workouts); });
            // renderToday PRIMA di displayWorkouts: se quest'ultima
            // sollevasse un errore, il riquadro "Oggi" resterebbe bloccato
            // sullo spinner per sempre. Ogni render è isolato dagli altri.
            // LA DASHBOARD MOSTRA SOLO CIÒ CHE C'È DA FARE.
            //
            // Prima l'elenco teneva tutto: 28 completate e 9 da fare nella
            // stessa griglia, e delle 28 ben 27 erano attività importate da
            // Garmin — cioè cose già fatte, in mezzo alle schede da fare.
            // Le completate non spariscono: vivono nell'Archivio, che le
            // legge da completed_workouts e le mostra sul calendario.
            //
            // renderToday riceve invece l'elenco COMPLETO: nel riquadro
            // "Oggi" una sessione già fatta va mostrata con la spunta,
            // altrimenti la giornata sembrerebbe vuota proprio quando
            // l'hai portata a termine.
            safe(function () { renderToday(workouts); });
            safe(function () { renderSourceFilters(pending()); });
            safe(function () { displayWorkouts(filterBySource(pending())); });
            safe(function () { renderSettimana(workouts); });

        } catch (error) {
            console.error('Errore caricamento allenamenti:', error);
            showToast('Errore nel caricamento degli allenamenti', 'error');
            workouts = [];
            dayNumberById = {};
            // Anche in errore il riquadro "Oggi" va chiuso: uno spinner
            // eterno non dice niente all'utente.
            safe(function () { renderToday([]); });
            safe(function () { displayWorkouts([]); });
            safe(function () { renderSettimana([]); });
        }
    }

    // Esegue fn isolando gli errori: un render rotto non deve impedire
    // agli altri di completare.
    function safe(fn) {
        try { fn(); } catch (e) { console.error('Dashboard render:', e); }
    }

    // ===== SEZIONE "OGGI" =====

    /**
     * Quanto manca alla prossima gara, dagli obiettivi del profilo. Senza
     * gare in calendario la riga non compare.
     */
    async function loadGara() {
        const el = document.getElementById('garaVicina');
        if (!el) return;
        try {
            const { data, error } = await supabaseClient
                .from('specific_goals')
                .select('description, completed, target_date')
                .eq('user_id', currentUser.id);
            if (error) throw error;
            const testo = Oggi.garaAParole(Oggi.gara(data, Oggi.iso(new Date())));
            el.textContent = testo;
            el.hidden = !testo;
        } catch (err) {
            console.warn('Obiettivi non disponibili:', err);
            el.hidden = true;
        }
    }

    function datiHtml(voci) {
        if (!voci.length) return '';
        return '<dl class="vs-dati">' + voci.map(d =>
            `<div class="vs-dato"><dt>${escapeHtml(d.etichetta)}</dt><dd>${escapeHtml(d.valore)}</dd></div>`
        ).join('') + '</dl>';
    }

    /**
     * La sagoma grande. Di una seduta fatta si disegna il battito vero; di
     * una da fare la struttura scritta nella scheda, e SOLO se si è
     * riusciti a leggerla: quattro blocchi uguali per una seduta di forza
     * sembrerebbero un programma che nessuno ha scritto.
     */
    function sagomaGrande(w, fatta) {
        if (fatta) {
            const blocchi = Sagoma.daTracciato(w.hr_series, zonaDelBattito, 56);
            return blocchi.length
                ? `<div class="og-sagoma">${Sagoma.html(blocchi, { battiti: true })}</div>` : '';
        }
        const s = Sagoma.daScheda(w);
        if (!s.certa || !s.blocchi.length) return '';
        const sotto = Sagoma.didascalia(s.blocchi);
        return `<div class="og-sagoma">
                ${Sagoma.html(s.blocchi, { etichetta: Sagoma.descrivi(s.blocchi, w.total_duration) })}
                ${sotto ? `<div class="og-didascalia"><span>${sotto.prima}</span><strong>${sotto.centro}</strong><span>${sotto.dopo}</span></div>` : ''}
            </div>`;
    }

    function zonaDelBattito(bpm) {
        return (window.HrModel && hrProfile &&
                window.HrModel.zoneOf(bpm, hrProfile.maxHr, hrProfile.restHr, hrProfile.zoneLowers)) || 1;
    }

    function titoloGrande(nome) {
        return `<h1 class="vs-titolo${nome.length > 16 ? ' vs-titolo--medio' : ''}">${escapeHtml(nome)}</h1>`;
    }

    /**
     * Risponde a "cosa devo fare oggi?" sopra la piega: UNA seduta in
     * grande, le altre della giornata in una riga ciascuna.
     */
    function renderToday(list) {
        const dateEl  = document.getElementById('todayDate');
        const bodyEl  = document.getElementById('todayBody');
        if (!bodyEl) return;

        const oggi = Oggi.iso(new Date());
        if (dateEl) dateEl.textContent = Oggi.dataLunga(oggi);

        const diOggi = Oggi.diOggi(list, oggi);
        const w = diOggi[0];
        const altre = diOggi.slice(1).map(x => `
            <button type="button" class="og-anche" onclick="viewWorkout('${escapeHtml(x.id)}')">
                <span>${escapeHtml(Oggi.titolo(x).titolo)}</span>
                <span>${{ fatto: 'Fatto', da_fare: 'Da fare', riposo: 'Riposo', saltato: 'Saltato' }[Oggi.stato(x)]}</span>
            </button>`).join('');

        if (!w) {
            const poi = Oggi.daFare(pending(), oggi).prossime[0];
            bodyEl.innerHTML = titoloGrande('Giornata libera') +
                `<p class="vs-testo">${poi
                    ? `Il prossimo allenamento è ${escapeHtml(Oggi.aParole(Oggi.giornoDi(poi), oggi).toLowerCase())}: ${escapeHtml(Oggi.titolo(poi).titolo)}.`
                    : 'Non c’è niente in programma.'}</p>
                <div class="vs-fila">
                    ${poi ? `<button type="button" class="vs-btn" onclick="viewWorkout('${escapeHtml(poi.id)}')">Guarda la prossima</button>`
                          : '<a class="vs-btn" href="/ai-trainer">Chiedi al coach</a>'}
                    <a class="vs-btn vs-btn--linea" href="/workout">Crea allenamento</a>
                </div>`;
            return;
        }

        const stato = Oggi.stato(w), t = Oggi.titolo(w);
        const apri = (testo, classe) =>
            `<button type="button" class="vs-btn ${classe || ''}" onclick="viewWorkout('${escapeHtml(w.id)}')">${testo}</button>`;
        let corpo;
        if (stato === 'riposo') {
            corpo = titoloGrande('Riposo') +
                `<p class="vs-testo">${escapeHtml(indicazioni(w))}</p>` +
                `<div class="vs-fila">${apri('Apri la scheda', 'vs-btn--linea')}</div>`;
        } else if (stato === 'saltato') {
            corpo = titoloGrande(t.titolo) +
                `<p class="vs-testo">Saltato${w.skip_reason ? ': ' + escapeHtml(w.skip_reason) : ''}.</p>` +
                `<div class="vs-fila">${apri('Apri la scheda', 'vs-btn--linea')}</div>`;
        } else if (stato === 'fatto') {
            corpo = `<div class="og-fatto">${SPUNTA} Fatto</div>` + titoloGrande(t.titolo) +
                sagomaGrande(w, true) + datiHtml(Oggi.datiFatti(w, completionsByWorkout[w.id])) +
                `<div class="vs-fila">${apri('Guarda com’è andata')}</div>`;
        } else {
            corpo = titoloGrande(t.titolo) +
                (t.sotto ? `<p class="vs-testo">${escapeHtml(t.sotto)}</p>` : '') +
                sagomaGrande(w, false) + datiHtml(Oggi.dati(w)) +
                `<div class="vs-fila">${apri('Apri la scheda')}
                    <button type="button" class="vs-btn vs-btn--linea" onclick="completeFromGarmin('${escapeHtml(w.id)}')">Prendi da Garmin</button>
                </div>`;
        }
        bodyEl.innerHTML = corpo +
            (altre ? `<div class="og-altre"><p class="vs-nota">Anche oggi</p>${altre}</div>` : '');
    }

    /** Il testo del giorno di riposo, senza il "Riposo." che il titolo dice già. */
    function indicazioni(w) {
        const testo = String(w.main_phase || '').replace(/<[^>]*>/g, ' ').replace(/[*_#]+/g, '')
            .replace(/\s+/g, ' ').trim().replace(/^riposo(?: completo)?[.:]?\s*/i, '');
        if (!testo) return 'Oggi si recupera.';
        return testo.length > 180 ? testo.slice(0, 180).replace(/\s+\S*$/, '') + '…' : testo;
    }

    const SPUNTA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7"/></svg>';

    // ===== SETTIMANA =====

    const STATO_GIORNO = { fatto: 'fatto', da_fare: 'da fare', indietro: 'non svolto',
                           riposo: 'riposo', saltato: 'saltato', vuoto: 'niente in programma' };

    function renderSettimana(list) {
        const box = document.getElementById('settimana');
        if (!box) return;
        box.innerHTML = Oggi.settimana(list, Oggi.iso(new Date())).map(g => {
            const w = g.piano;
            const blocchi = w && g.stato !== 'riposo' && g.stato !== 'saltato' ? blocchiPiccoli(w) : [];
            const nome = w ? Oggi.titolo(w).titolo : '';
            const voce = `${Oggi.dataLunga(g.iso)}: ${nome ? nome + ', ' : ''}${STATO_GIORNO[g.stato]}` +
                (g.altre ? `, e altre ${g.altre}` : '');
            const dentro = Sagoma.html(blocchi, { mini: 6 }) +
                `<span class="og-giorno__nome">${g.nome}</span>` +
                `<span class="og-giorno__segno">${g.stato === 'fatto' ? SPUNTA : ''}</span>`;
            const classe = `og-giorno og-giorno--${g.stato}${g.oggi ? ' og-giorno--oggi' : ''}`;
            return w
                ? `<button type="button" class="${classe}" aria-label="${escapeHtml(voce)}" onclick="viewWorkout('${escapeHtml(w.id)}')">${dentro}</button>`
                : `<div class="${classe}" title="${escapeHtml(voce)}">${dentro}</div>`;
        }).join('');
    }

    // Per un'attività importata il testo non descrive la seduta, ma il
    // battito sì.
    function blocchiPiccoli(w) {
        const s = Sagoma.daScheda(w);
        if (s.certa || !Array.isArray(w.hr_series)) return s.blocchi;
        const v = Sagoma.daTracciato(w.hr_series, zonaDelBattito, 24)
            .filter(x => x.zona).map(x => ({ min: 1, zona: x.zona }));
        return v.length ? v : s.blocchi;
    }

    /**
     * Carica le statistiche settimanali
     */
    async function loadWeeklyStats() {
        try {
            if (!elements.weeklyStats) return;
            
            // Calcola intervallo settimana corrente
            const today = new Date();
            const firstDayOfWeek = new Date(today);
            const day = today.getDay() || 7; // Domenica = 7
            firstDayOfWeek.setDate(today.getDate() - day + 1); // Lunedì
            firstDayOfWeek.setHours(0, 0, 0, 0);
            
            const lastDayOfWeek = new Date(firstDayOfWeek);
            lastDayOfWeek.setDate(firstDayOfWeek.getDate() + 6); // Domenica
            lastDayOfWeek.setHours(23, 59, 59, 999);
            
            // Carica allenamenti completati questa settimana.
            // completed_at incluso per separare "totale settimana" da "oggi".
            const { data: completedWorkouts, error } = await supabaseClient
                .from('completed_workouts')
                .select('actual_duration, calories_burned, distance, completed_at')
                .eq('user_id', currentUser.id)
                .gte('completed_at', firstDayOfWeek.toISOString())
                .lte('completed_at', lastDayOfWeek.toISOString());
                
            if (error) throw error;
            
            displayWeeklyStats(completedWorkouts || []);
            
        } catch (error) {
            console.error('Errore caricamento statistiche settimanali:', error);
            elements.weeklyStats.innerHTML = `
                <div class="error-message">
                    <i class="fas fa-exclamation-triangle"></i>
                    <span>Errore nel caricamento delle statistiche</span>
                </div>
            `;
        }
    }
    
    // ===== VISUALIZZAZIONE DATI =====
    
    /**
     * Visualizza gli allenamenti nella dashboard
     */
    function displayWorkouts(workoutsData) {
        if (!elements.workoutList) return;

        if (workoutsData.length === 0) {
            // Distinguere i due casi: un filtro senza risultati non è la
            // stessa cosa di un utente che non ha ancora nulla. Proporre
            // "crea il tuo primo allenamento" a chi ne ha venti, solo perché
            // ha filtrato per Garmin, sarebbe assurdo.
            const filtering = activeSource !== 'all' && workouts.length > 0;
            elements.workoutList.innerHTML = filtering
                ? `<p class="vs-testo">Nessuna scheda con provenienza "${escapeHtml(SOURCE[activeSource].short)}".</p>
                   <button type="button" class="vs-link og-testuale" id="clearSourceFilter">Mostra tutte</button>`
                : `<p class="vs-testo">Niente da fare, per ora. Qui restano solo gli allenamenti ancora da svolgere.
                   Quelli completati sono nell'<a href="/archivio">Archivio</a>.</p>`;
            const clear = document.getElementById('clearSourceFilter');
            if (clear) clear.addEventListener('click', () => {
                activeSource = 'all';
                renderSourceFilters(pending());
                displayWorkouts(pending());
            });
            return;
        }

        const oggi = Oggi.iso(new Date());
        const gruppi = Oggi.daFare(workoutsData, oggi);
        // Quelle di oggi no: sono già in cima alla pagina.
        const prossime = gruppi.prossime.concat(gruppi.senzaData);

        // Un piano di quattro settimane sono 28 righe: le prime bastano a
        // organizzarsi, le altre si aprono.
        elements.workoutList.innerHTML =
            (prossime.length
                ? `<div class="vs-schede">${prossime.slice(0, PRIME).map(w => buildWorkoutCard(w, oggi)).join('')}</div>`
                : '<p class="vs-testo">Nessuna scheda nei prossimi giorni.</p>') +
            gruppoChiuso('Più avanti', prossime.slice(PRIME), oggi) +
            gruppoChiuso('Rimaste indietro', gruppi.indietro, oggi);
    }

    const PRIME = 7;

    function gruppoChiuso(nome, schede, oggi) {
        if (!schede.length) return '';
        return `<details class="og-piega og-piega--elenco">
                <summary><span>${nome}</span><span class="og-piega__breve">${schede.length}</span></summary>
                <div class="vs-schede">${schede.map(w => buildWorkoutCard(w, oggi)).join('')}</div>
            </details>`;
    }

    /**
     * Una riga per scheda: forma, giorno, titolo. I comandi stanno nel
     * dettaglio, che si apre toccandola: prima ogni scheda ne portava
     * otto, cinquantasei pulsanti per una settimana.
     */
    function buildWorkoutCard(workout, oggi) {
        const t = Oggi.titolo(workout), g = Oggi.giornoDi(workout);
        const quando = g ? Oggi.aParole(g, oggi) : 'Senza data';
        const sotto = [dayBadge(workout),
                       workout.total_duration ? workout.total_duration + ' min' : '',
                       escapeHtml(workout.difficulty || ''),
                       sourceBadge(workout)].filter(Boolean).join(' · ');
        return `
            <button type="button" class="vs-scheda" data-id="${escapeHtml(workout.id)}" onclick="viewWorkout('${escapeHtml(workout.id)}')">
                <span class="vs-scheda__forma" aria-hidden="true">${Sagoma.html(blocchiPiccoli(workout), { mini: 6 })}</span>
                <span class="vs-scheda__testo">
                    <span class="vs-scheda__quando">${escapeHtml(quando)}${overdueBadge(workout)}</span>
                    <span class="workout-title">${escapeHtml(t.titolo)}</span>
                    <span class="vs-scheda__sotto">${sotto}</span>
                </span>
            </button>`;
    }

    // ===== PROVENIENZA =====

    const SOURCE = {
        garmin: { label: 'Da Garmin',    short: 'Garmin'  },
        ai:     { label: "Dall'AI",      short: 'AI'      },
        manual: { label: 'Scritta da te', short: 'Manuali' }
    };

    /**
     * Un'attività importata da Garmin è un fatto compiuto: non ha senso
     * offrire "Completa" (è già stata fatta) né "Modifica" (modificheresti
     * la registrazione di ciò che è realmente accaduto). Restano
     * "Visualizza" ed "Elimina".
     *
     * Il fallback sull'obiettivo copre le righe salvate prima della
     * migrazione 004, se il riempimento non fosse ancora stato eseguito.
     */
    function isImported(workout) {
        if (workout.source) return workout.source === 'garmin';
        return workout.objective === 'Attività importata da Garmin';
    }

    /**
     * Segnala una scheda la cui data è passata e che non risulta svolta.
     *
     * PERCHÉ SERVE: finché l'elenco conteneva anche le completate, una
     * scheda vecchia mai svolta si perdeva nel mucchio. Adesso che restano
     * solo le cose da fare, quattro schede ferme a giugno sono le prime
     * che si notano — ed è giusto che si notino, ma è altrettanto giusto
     * che si distinguano da quelle di questa settimana.
     *
     * Non fa niente di automatico: non le nasconde, non le cancella, non
     * le sposta. Dice solo che sono in ritardo, e la decisione resta
     * all'utente.
     */
    function overdueBadge(workout) {
        if (workout.completed) return '';
        const d = workout.scheduled_date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return '';

        // Il confronto è fra stringhe 'YYYY-MM-DD', che si ordinano
        // correttamente da sole: costruire due Date per confrontarle
        // rischia lo scivolone di fuso che abbiamo già visto altrove.
        if (d >= Oggi.iso(new Date())) return '';

        return '<span class="overdue-badge">Non svolta</span>';
    }

    /**
     * "Giorno 3", per le sole schede di un piano dell'AI. Sta nella riga
     * dei dettagli: a dire quando tocca, sopra il titolo, c'è la data.
     */
    function dayBadge(workout) {
        const n = dayNumberById[workout.id];
        if (!n) return '';
        return `Giorno ${n}`;
    }

    // Etichetta di provenienza sulla card: rende evidente perché
    // un'attività Garmin non ha i pulsanti "Completa" e "Modifica".
    function sourceBadge(workout) {
        const key = sourceOf(workout);
        const s = SOURCE[key];
        if (!s) return '';
        // "Dall'AI" su ogni riga non distingue niente: si nomina solo
        // ciò che non viene dal coach.
        return key === 'ai' ? '' : s.label;
    }

    function sourceOf(workout) {
        if (workout.source && SOURCE[workout.source]) return workout.source;
        if (workout.objective === 'Attività importata da Garmin') return 'garmin';
        if (workout.objective === "Piano generato dall'AI Trainer") return 'ai';
        return 'manual';
    }

    // ===== FILTRI PER PROVENIENZA =====

    let activeSource = 'all';

    /**
     * Costruisce i filtri con il conteggio reale per ciascuna provenienza.
     * Le voci senza allenamenti non vengono mostrate: un filtro che dà
     * sempre zero risultati è solo rumore.
     */
    function renderSourceFilters(list) {
        const box = document.getElementById('sourceFilters');
        if (!box) return;

        const counts = { garmin: 0, ai: 0, manual: 0 };
        (list || []).forEach(w => { counts[sourceOf(w)]++; });
        const total = (list || []).length;

        // Con una sola provenienza i filtri non servono a nulla
        const present = Object.keys(counts).filter(k => counts[k] > 0);
        if (present.length < 2) { box.innerHTML = ''; return; }

        // Se il filtro attivo è rimasto senza allenamenti (ultimo eliminato)
        // torniamo a "Tutte", altrimenti la lista resterebbe vuota senza motivo
        if (activeSource !== 'all' && !counts[activeSource]) activeSource = 'all';

        const chip = (key, label, count) => `
            <button type="button" class="source-chip${activeSource === key ? ' is-active' : ''}"
                    data-source="${key}" aria-pressed="${activeSource === key}">
                <span>${label}</span>
                <span class="source-chip-count">${count}</span>
            </button>`;

        box.innerHTML =
            chip('all', 'Tutte', total) +
            present.map(k => chip(k, SOURCE[k].short, counts[k])).join('');

        box.querySelectorAll('.source-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                activeSource = btn.dataset.source;
                renderSourceFilters(pending());
                displayWorkouts(filterBySource(pending()));
            });
        });
    }

    /**
     * Le schede ancora da fare: l'unico elenco che la dashboard mostra.
     *
     * Una funzione e non una variabile di proposito: l'elenco cambia
     * quando completi o elimini qualcosa, e cinque copie prese in cinque
     * momenti diversi sarebbero cinque occasioni di mostrare uno stato
     * vecchio.
     */
    function pending() {
        // Da fare = non completata E non segnata come riposo/saltato.
        // Riposo e saltato escono dall'elenco (come le completate) e
        // restano visibili nel calendario dell'Archivio.
        return (workouts || []).filter(w =>
            !w.completed && w.status !== 'riposo' && w.status !== 'saltato');
    }

    function filterBySource(list) {
        if (activeSource === 'all') return list || [];
        return (list || []).filter(w => sourceOf(w) === activeSource);
    }

    /**
     * Visualizza le statistiche settimanali
     */
    function displayWeeklyStats(completedWorkouts) {
        if (!elements.weeklyStats) return;

        const totalWorkouts = completedWorkouts.length;
        const totalTime     = completedWorkouts.reduce((sum, w) => sum + (w.actual_duration || 0), 0);
        const weekCalories  = completedWorkouts.reduce((sum, w) => sum + (w.calories_burned || 0), 0);
        const totalDistance = completedWorkouts.reduce((sum, w) => sum + (w.distance || 0), 0);

        // Le calorie di oggi stanno nel bilancio calorico, più sotto.
        elements.weeklyStats.innerHTML = totalWorkouts === 0
            ? '<p class="vs-nota">Nessun allenamento registrato, per ora.</p>'
            : datiHtml([
                { valore: String(totalWorkouts), etichetta: totalWorkouts === 1 ? 'allenamento' : 'allenamenti' },
                { valore: formatDuration(totalTime), etichetta: 'di lavoro' },
                { valore: totalDistance.toFixed(1).replace('.', ','), etichetta: 'chilometri' },
                { valore: String(weekCalories), etichetta: 'kcal' }
            ].filter(d => d.valore !== '0' && d.valore !== '0,0'));
    }
    
    // ===== GESTIONE ALLENAMENTI =====
    
    /**
     * Visualizza i dettagli di un allenamento in modal
     */
    window.viewWorkout = async function(workoutId) {
        const workout = workouts.find(w => w.id === workoutId);
        
        if (!workout) {
            showToast('Allenamento non trovato', 'error');
            return;
        }
        
        // Rimuovi modal esistenti per evitare conflitti
        removeExistingModal('workoutDetailsModal');
        
        // Crea il modal
        const modal = createWorkoutDetailsModal(workout);
        
        // Aggiungi al DOM
        document.body.appendChild(modal);
        document.body.style.overflow = 'hidden';
        
        // Setup event listeners per la chiusura
        setupModalCloseListeners(modal);

        // La mappa si disegna ORA che il modal è nel DOM ed è visibile:
        // su un contenitore di altezza zero Leaflet non calcola lo zoom.
        if (window.routeMapRenderAll) window.routeMapRenderAll(modal);

        // Il log della palestra si riempie dopo, per lo stesso motivo per
        // cui il modal non aspetta il database per aprirsi: se la lettura
        // è lenta o fallisce, il dettaglio resta comunque utilizzabile.
        // Se migrations/006 non è stata eseguita la sezione si rimuove
        // da sola, senza errori a schermo.
        if (window.ExerciseLog) {
            window.ExerciseLog.hydrate(modal, workout, currentUser && currentUser.id);
        }

        console.log('Modal dettagli allenamento aperto');
    };
    
    /**
     * Crea il modal per i dettagli dell'allenamento
     */
    function createWorkoutDetailsModal(workout) {
        const modal = document.createElement('div');
        modal.id = 'workoutDetailsModal';
        modal.className = 'modal';
        modal.style.display = 'flex';
        
        modal.innerHTML = `
            <div class="modal-content" role="dialog" aria-modal="true" aria-label="Dettaglio allenamento">
                <div class="modal-header">
                    <h2>${escapeHtml(workout.name)}</h2>
                    <button class="modal-close" id="closeDetailsModalBtn" aria-label="Chiudi">
                        <i class="fas fa-times" aria-hidden="true"></i>
                    </button>
                </div>
                
                <div class="workout-details-content">
                    ${createWorkoutDetailsContent(workout)}
                    ${zoneBreakdown(workout)}
                    ${window.ExerciseLog ? window.ExerciseLog.placeholder(workout) : ''}
                </div>
                
                <div class="modal-actions">
                    ${isImported(workout) || workout.completed ? '' : `
                    <button class="btn btn-primary" onclick="closeModal('workoutDetailsModal');completeFromGarmin('${workout.id}')">Prendi da Garmin</button>
                    <button class="btn btn-secondary" onclick="completeFromFile('${workout.id}')">Completa da file</button>
                    <button class="btn btn-secondary" onclick="completeWorkout('${workout.id}')">Completa a mano</button>`}
                    <div class="vs-comandi">
                        ${isImported(workout) ? '' : `<button onclick="editWorkout('${workout.id}')">Modifica</button>`}
                        ${isImported(workout) || workout.completed ? '' : `
                        <button onclick="markWorkoutRest('${workout.id}')">Riposo</button>
                        <button onclick="markWorkoutSkipped('${workout.id}')">Salta</button>`}
                        <button class="vs-comandi__via" onclick="confirmDeleteWorkout('${workout.id}')">Elimina</button>
                        <button id="closeDetailsModalBtnFooter">Chiudi</button>
                    </div>
                </div>
            </div>
        `;
        
        return modal;
    }
    
    /**
     * Crea il contenuto dei dettagli dell'allenamento
     */
    function detailItem(icon, label, value, classe) {
        return `
            <div class="detail-item${classe ? ' ' + classe : ''}">
                <div class="detail-header">
                    <i class="fas ${icon}"></i>
                    <span>${label}</span>
                </div>
                <div class="detail-value">${value}</div>
            </div>
        `;
    }

    function createWorkoutDetailsContent(workout) {
        const imported = isImported(workout);
        const c = completionsByWorkout[workout.id] || {};
        const items = [];

        // Di una seduta fatta contano i numeri veri, anche se è nata come
        // scheda: la durata prevista e la difficoltà prevista no.
        const fatta = imported || workout.completed;
        items.push(detailItem('fa-clock', 'Durata',
            formatDuration((fatta && c.actual_duration) || workout.total_duration)));

        if (fatta) {
            // Per un'attività importata i numeri veri (distanza, calorie, FC)
            // finivano dentro una stringa in main_phase:
            //   "Importato da Garmin: 5.3 km · 74 min · 392 kcal · FC 87 bpm"
            // Illeggibile come dato e inutilizzabile per qualsiasi altra cosa.
            // Qui vengono mostrati come metriche vere, prese da
            // completed_workouts e workout_plans.
            if (c.distance)        items.push(detailItem('fa-route', 'Distanza', escapeHtml(String(c.distance)) + ' km'));
            if (c.calories_burned) items.push(detailItem('fa-fire', 'Calorie', escapeHtml(String(c.calories_burned)) + ' kcal'));
            if (c.heart_rate_avg)  items.push(detailItem('fa-heart-pulse', 'FC media', escapeHtml(String(c.heart_rate_avg)) + ' bpm'));
            if (workout.max_heart_rate) items.push(detailItem('fa-arrow-up', 'FC massima', escapeHtml(String(workout.max_heart_rate)) + ' bpm'));
            if (workout.cadence_avg) {
                // spm (passi/min) per corsa/camminata, rpm (giri/min) per la bici
                const cadUnit = workout.activity_type === 'cycling' ? 'rpm' : 'spm';
                items.push(detailItem('fa-shoe-prints', 'Cadenza', escapeHtml(String(workout.cadence_avg)) + ' ' + cadUnit));
            }
        }
        if (!imported) {
            // Per le schede da svolgere contano difficoltà e obiettivo.
            // Su un'attività importata l'obiettivo è sempre "Attività
            // importata da Garmin", che ripete l'etichetta di provenienza.
            if (!fatta) items.push(detailItem('fa-signal', 'Difficoltà', escapeHtml(workout.difficulty || 'Non specificata')));
            if (workout.objective) items.push(detailItem('fa-bullseye', 'Obiettivo', escapeHtml(workout.objective), 'detail-item--testo'));
        }

        const detailsGrid = `<div class="detail-grid">${items.join('')}${weatherDetailItems(workout)}</div>`;
        const phases = createWorkoutPhasesContent(workout, imported);

        return detailsGrid + createRouteMapContent(workout) + phases;
    }

    // Icona ed etichetta per ciascuna condizione meteo
    const WEATHER = {
        sereno:   { icon: 'fa-sun',           label: 'Sereno'    },
        nuvoloso: { icon: 'fa-cloud',         label: 'Nuvoloso'  },
        pioggia:  { icon: 'fa-cloud-rain',    label: 'Pioggia'   },
        vento:    { icon: 'fa-wind',          label: 'Vento'     },
        neve:     { icon: 'fa-snowflake',     label: 'Neve'      },
        afoso:    { icon: 'fa-temperature-high', label: 'Afoso'  },
        indoor:   { icon: 'fa-house',         label: 'Al chiuso' }
    };

    /**
     * Riquadri temperatura e condizioni, mostrati solo se valorizzati.
     *
     * Sulla temperatura importata da Garmin il titolo dice "registrata
     * dall'orologio": il sensore sta al polso e legge anche il calore
     * corporeo, quindi segna tipicamente qualche grado più dell'aria.
     * Chiamarla "temperatura ambiente" renderebbe fuorvianti i confronti
     * fra un'uscita e l'altra.
     */
    function weatherDetailItems(workout) {
        let html = '';

        if (workout.temperature !== null && workout.temperature !== undefined) {
            html += `
                <div class="detail-item">
                    <div class="detail-header">
                        <i class="fas fa-temperature-half"></i>
                        <span>Temperatura</span>
                    </div>
                    <div class="detail-value" title="Registrata dal sensore dell'orologio: tende a segnare qualche grado più dell'aria">
                        ${escapeHtml(String(workout.temperature))} °C
                    </div>
                </div>
            `;
        }

        if (workout.humidity !== null && workout.humidity !== undefined) {
            html += `
                <div class="detail-item">
                    <div class="detail-header">
                        <i class="fas fa-droplet"></i>
                        <span>Umidità</span>
                    </div>
                    <div class="detail-value">${escapeHtml(String(workout.humidity))}%</div>
                </div>
            `;
        }

        const w = WEATHER[workout.weather];
        if (w) {
            html += `
                <div class="detail-item">
                    <div class="detail-header">
                        <i class="fas ${w.icon}"></i>
                        <span>Condizioni</span>
                    </div>
                    <div class="detail-value">${w.label}</div>
                </div>
            `;
        }

        return html;
    }

    /**
     * Contenitore per la mappa del percorso, se l'attività ha una traccia GPS.
     * Viene riempito da route-map.js dopo che il modal è visibile.
     */
    function createRouteMapContent(workout) {
        let track = workout.gps_track;
        if (typeof track === 'string') {
            try { track = JSON.parse(track); } catch (e) { track = null; }
        }
        const hasTrack = Array.isArray(track) && track.length > 1;

        if (!hasTrack) {
            // Senza traccia prima non compariva NULLA, e restava il dubbio se
            // la mappa fosse rotta o l'attività non ne avesse. Per gli import
            // spieghiamo il motivo: le attività caricate prima che salvassimo
            // le tracce hanno perso le coordinate, e si recuperano solo
            // reimportando il file originale.
            if (!isImported(workout)) return '';
            return `
                <div class="detail-section">
                    <h4 class="detail-section-title">
                        <i class="fas fa-map-location-dot"></i> Percorso
                    </h4>
                    <p class="detail-nomap">
                        <i class="fas fa-circle-info" aria-hidden="true"></i>
                        Nessuna traccia GPS salvata per questa attività: è stata
                        importata prima che l'app iniziasse a conservarla, oppure
                        il file non conteneva coordinate (attività al chiuso).
                        Reimportando il file originale la mappa comparirà.
                    </p>
                </div>
            `;
        }

        return `
            <div class="detail-section">
                <h4 class="detail-section-title">
                    <i class="fas fa-map-location-dot"></i> Percorso
                </h4>
                <div class="map-wrap">
                    <div class="arc-map" data-track="${escapeHtml(JSON.stringify(track))}"></div>
                    ${weatherBadge(workout)}
                </div>
            </div>
        `;
    }

    /**
     * Distribuzione reale del tempo nelle zone cardio, dal tracciato
     * salvato all'import (migrazione 008).
     *
     * PERCHÉ SOSTITUISCE LA ZONA DEDOTTA DALLA MEDIA
     * Su una corsa reale la media era 140 bpm — zona 2 — mentre il
     * tracciato diceva 45% in zona 3, 38% in zona 2, 12% in zona 1 e 5%
     * in zona 4. La media non era imprecisa: dava la zona sbagliata, e
     * quel giudizio finiva anche nel prompt dell'AI.
     *
     * Si calcola qui e non si salva perché dipende da FC massima e a
     * riposo: cambiando il profilo, tutto lo storico si riallinea da solo.
     */
    // Il riquadro vive in hr-model.js: da quando le schede completate
    // lasciano la dashboard e si consultano dall'Archivio, serve in due
    // pagine, e due copie avrebbero significato due formule di Karvonen
    // che col tempo divergono.
    function zoneBreakdown(workout) {
        if (!window.HrModel) return '';
        // DUE PROVENIENZE, LO STESSO RIQUADRO.
        // Completando dal file .tcx arriva il tracciato secondo per
        // secondo e il tempo in zona lo calcoliamo noi. Completando da
        // Garmin il tracciato non c'è — sta nel FIT dentro uno ZIP — ma
        // arrivano i secondi per zona già contati da Garmin.
        // Il tracciato ha la precedenza: dove c'è, è il dato più ricco.
        var daTracciato = window.HrModel.zoneBreakdownHtml(
            workout.hr_series, hrProfile, escapeHtml);
        if (daTracciato) return daTracciato;
        return window.HrModel.zoneBreakdownFromSeconds(
            workout.garmin_zone_seconds, hrProfile, escapeHtml,
            workout.garmin_training_load);
    }

    /**
     * Pastiglia meteo sovrapposta alla mappa, nello stile di Garmin:
     * temperatura e icona delle condizioni in un angolo del percorso.
     * Compare solo se almeno uno dei due dati esiste.
     */
    function weatherBadge(workout) {
        const hasTemp = workout.temperature !== null && workout.temperature !== undefined;
        const hasHum  = workout.humidity !== null && workout.humidity !== undefined;
        const w = WEATHER[workout.weather];
        if (!hasTemp && !hasHum && !w) return '';

        const title = [
            w ? w.label : null,
            hasHum ? 'umidità ' + workout.humidity + '%' : null
        ].filter(Boolean).join(' · ');

        return `
            <div class="map-weather" title="${escapeHtml(title || 'Condizioni')}">
                ${hasTemp ? `<span class="map-weather-temp">${escapeHtml(String(workout.temperature))}°</span>` : ''}
                ${w ? `<i class="fas ${w.icon}" aria-hidden="true"></i>` : ''}
                ${hasHum ? `<span class="map-weather-hum"><i class="fas fa-droplet" aria-hidden="true"></i>${escapeHtml(String(workout.humidity))}%</span>` : ''}
                <span class="sr-only">${escapeHtml(title)}</span>
            </div>
        `;
    }
    
    /**
     * Crea il contenuto delle fasi dell'allenamento
     */
    function createWorkoutPhasesContent(workout, imported) {
        const phases = [];

        // Per le attività importate main_phase contiene solo il riepilogo
        // testuale ("Importato da Garmin: 5.3 km · 74 min · ...") che ora è
        // mostrato come metriche vere sopra: ripeterlo sarebbe rumore.
        const skipMain = imported &&
            /^Importato da Garmin/i.test(String(workout.main_phase || '').trim());

        if (workout.warmup) {
            phases.push({
                title: 'Riscaldamento',
                icon: 'fa-play-circle',
                content: workout.warmup
            });
        }
        
        if (workout.main_phase && !skipMain) {
            phases.push({
                title: 'Fase Principale',
                icon: 'fa-dumbbell',
                content: workout.main_phase
            });
        }
        
        if (workout.cooldown) {
            phases.push({
                title: 'Defaticamento',
                icon: 'fa-snowflake',
                content: workout.cooldown
            });
        }
        
        if (workout.notes) {
            phases.push({
                title: 'Note',
                icon: 'fa-sticky-note',
                content: workout.notes
            });
        }
        
        if (phases.length === 0) {
            return `
                <div class="no-details">
                    <i class="fas fa-info-circle"></i>
                    <p>Nessun dettaglio aggiuntivo disponibile per questo allenamento.</p>
                </div>
            `;
        }
        
        /**
         * Markdown -> HTML -> ripulitura, in quest'ordine.
         *
         * Prima il contenuto andava dritto in DOMPurify, che toglie
         * l'HTML pericoloso ma NON traduce il markdown: le tabelle di
         * esercizi si vedevano come "| Esercizio | Serie | |-----|---..."
         * tutte su una riga sola, perché in HTML gli a-capo valgono come
         * spazi.
         *
         * LA PROVENIENZA DECIDE, non un indovinello sul contenuto.
         * Il testo dell'AI è markdown e viene sempre scappato prima di
         * essere tradotto: niente di ciò che scrive può diventare markup.
         * Le schede scritte a mano invece contengono HTML vero, perché
         * l'editor salva innerHTML: quelle passano intatte a DOMPurify,
         * come prima di questo modulo.
         *
         * DOMPurify resta a valle in entrambi i casi.
         */
        const isAi = sourceOf(workout) === 'ai';
        const toHtml = (text) => {
            if (typeof MdLite === 'undefined') return String(text == null ? '' : text);
            return isAi ? MdLite.render(text) : MdLite.renderUnlessHtml(text);
        };

        const sanitize = (html) => typeof DOMPurify !== 'undefined' ? DOMPurify.sanitize(html) : escapeHtml(html);

        return `
            <div class="workout-phases">
                ${phases.map(phase => `
                    <div class="phase-section">
                        <h4 class="phase-title">
                            <i class="fas ${phase.icon}"></i>
                            ${phase.title}
                        </h4>
                        <div class="phase-content">
                            ${sanitize(toHtml(phase.content))}
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    }
    
    /**
     * Setup listeners per chiudere il modal
     */
    function setupModalCloseListeners(modal) {
        // Funzione di chiusura centralizzata
        function closeModal() {
            modal.remove();
            document.body.style.overflow = '';
            console.log('Modal chiuso');
        }
        
        // Pulsante X header
        const closeBtn = modal.querySelector('#closeDetailsModalBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeModal);
        }
        
        // Pulsante Chiudi footer
        const closeBtnFooter = modal.querySelector('#closeDetailsModalBtnFooter');
        if (closeBtnFooter) {
            closeBtnFooter.addEventListener('click', closeModal);
        }
        
        // Click fuori dal modal
        modal.addEventListener('click', function(e) {
            if (e.target === modal) {
                closeModal();
            }
        });
        
        // Tasto ESC
        function handleEscKey(e) {
            if (e.key === 'Escape') {
                closeModal();
                document.removeEventListener('keydown', handleEscKey);
            }
        }
        
        document.addEventListener('keydown', handleEscKey);
    }
    
    /**
     * Modifica un allenamento
     */
    window.editWorkout = function(workoutId) {
        window.location.href = `/workout?id=${workoutId}`;
    };
    
    /**
     * Conferma eliminazione allenamento
     */
    window.confirmDeleteWorkout = async function(workoutId) {
        const ok = await window.showConfirm({
            title: 'Elimina allenamento',
            message: 'Sei sicuro di voler eliminare questo allenamento?',
            confirmText: 'Elimina',
            danger: true
        });
        if (ok) await deleteWorkout(workoutId);
    };
    
    /**
     * Elimina un allenamento
     */
    async function deleteWorkout(workoutId) {
        try {
            showLoading();
            
            const { error } = await supabaseClient
                .from('workout_plans')
                .delete()
                .eq('id', workoutId)
                .eq('user_id', currentUser.id);
                
            if (error) throw error;
            
            // Rimuovi dall'array locale e aggiorna UI
            workouts = workouts.filter(w => w.id !== workoutId);
            closeModal('workoutDetailsModal');
            safe(function () { renderSourceFilters(pending()); });
            safe(function () { displayWorkouts(filterBySource(pending())); });
            safe(function () { renderToday(workouts); });
            safe(function () { renderSettimana(workouts); });
            
            showToast('Allenamento eliminato con successo', 'success');
            
        } catch (error) {
            console.error('Errore eliminazione allenamento:', error);
            showToast('Errore nell\'eliminazione dell\'allenamento', 'error');
        } finally {
            hideLoading();
        }
    }
    
    // ── Stato scheda: riposo / saltato ───────────────────────────
    // Aggiorna lo stato in DB, aggiorna la copia in memoria e ri-renderizza.
    // Una scheda riposo/saltato esce da pending() → sparisce dall'elenco e
    // compare nel calendario dell'Archivio.
    async function setWorkoutStatus(workoutId, patch, successMsg) {
        try {
            showLoading();
            const { error } = await supabaseClient
                .from('workout_plans')
                .update(patch)
                .eq('id', workoutId)
                .eq('user_id', currentUser.id);
            if (error) throw error;
            const w = (workouts || []).find(x => x.id === workoutId);
            if (w) Object.assign(w, patch);
            closeModal('workoutDetailsModal');
            safe(function () { displayWorkouts(filterBySource(pending())); });
            safe(function () { renderSourceFilters(pending()); });
            safe(function () { renderToday(workouts); });
            safe(function () { renderSettimana(workouts); });
            if (successMsg) showToast(successMsg, 'success');
        } catch (err) {
            console.error('Errore cambio stato scheda:', err);
            showToast('Errore nel cambio di stato', 'error');
        } finally {
            hideLoading();
        }
    }

    window.markWorkoutRest = async function(workoutId) {
        const ok = await window.showConfirm({
            title: 'Giorno di riposo',
            message: 'Segnare questa scheda come giorno di riposo? Non servono dati e conterà come recupero pianificato.',
            confirmText: 'Sì, è riposo', cancelText: 'Annulla'
        });
        if (!ok) return;
        setWorkoutStatus(workoutId, { status: 'riposo', completed: false, completed_at: null, skip_reason: null }, 'Segnato come riposo 😴');
    };

    window.markWorkoutSkipped = async function(workoutId) {
        const reason = await promptSkipReason();
        if (reason === null) return; // annullato
        setWorkoutStatus(workoutId, { status: 'saltato', completed: false, completed_at: null, skip_reason: reason || null }, 'Allenamento segnato come saltato');
    };

    // Popup elegante per il motivo (facoltativo) del salto. Riusa gli stili
    // di .app-confirm (utils.js). Ritorna la stringa se confermato, null se annullato.
    function promptSkipReason() {
        return new Promise(function (resolve) {
            if (window.showConfirm) { /* garantisce l'iniezione degli stili .app-confirm */ }
            const ov = document.createElement('div');
            ov.className = 'app-confirm-overlay';
            ov.innerHTML =
                '<div class="app-confirm" role="dialog" aria-modal="true" style="max-width:400px">' +
                    '<div class="app-confirm-icon"><i class="fas fa-forward"></i></div>' +
                    '<h3 class="app-confirm-title">Allenamento saltato</h3>' +
                    '<p class="app-confirm-msg">Vuoi indicare un motivo? (facoltativo)</p>' +
                    '<div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:-6px 0 14px">' +
                        ['Malato','Impegni','Stanco','Infortunio','Maltempo'].map(function (r) {
                            return '<button type="button" class="sr-chip" data-r="' + r + '" style="padding:6px 12px;border-radius:999px;border:1.5px solid #e5e7eb;background:#fff;color:#475569;font-size:.82rem;font-weight:600;cursor:pointer">' + r + '</button>';
                        }).join('') +
                    '</div>' +
                    '<input type="text" class="sr-input" maxlength="80" placeholder="Oppure scrivi un motivo..." style="width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #e5e7eb;border-radius:10px;font-size:.9rem;font-family:inherit;margin-bottom:16px">' +
                    '<div class="app-confirm-actions">' +
                        '<button class="app-confirm-btn app-confirm-cancel">Annulla</button>' +
                        '<button class="app-confirm-btn app-confirm-ok">Conferma</button>' +
                    '</div>' +
                '</div>';
            document.body.appendChild(ov);
            requestAnimationFrame(function () { ov.classList.add('is-open'); });
            const input = ov.querySelector('.sr-input');
            ov.querySelectorAll('.sr-chip').forEach(function (c) {
                c.addEventListener('click', function () { input.value = c.dataset.r; input.focus(); });
            });
            function done(val) {
                ov.classList.remove('is-open');
                setTimeout(function () { if (ov.parentNode) ov.remove(); }, 200);
                resolve(val);
            }
            ov.querySelector('.app-confirm-cancel').addEventListener('click', function () { done(null); });
            ov.querySelector('.app-confirm-ok').addEventListener('click', function () { done(input.value.trim()); });
            ov.addEventListener('click', function (e) { if (e.target === ov) done(null); });
            setTimeout(function () { input.focus(); }, 60);
        });
    }

    /**
     * Inizia il completamento di un allenamento
     */
    window.completeWorkout = function(workoutId) {
        const workout = workouts.find(w => w.id === workoutId);
        if (!workout) {
            showToast('Allenamento non trovato', 'error');
            return;
        }
        
        // Prepopola il form
        document.getElementById('completeWorkoutId').value = workoutId;
        
        const now = new Date();
        const localDatetime = new Date(now - now.getTimezoneOffset() * 60000)
            .toISOString().slice(0, 16);
        document.getElementById('completedDate').value = localDatetime;
        document.getElementById('actualDuration').value = workout.total_duration || '';
        
        // Il dettaglio, se aperto, coprirebbe la finestra: è aggiunto alla
        // pagina dopo, quindi a parità di livello sta sopra.
        closeModal('workoutDetailsModal');
        openModal('completeWorkoutModal');
    };
    
    /**
     * Completa una scheda leggendo il file di un'attività registrata col
     * Garmin, invece di digitare i dati a mano.
     *
     * PERCHÉ NON BASTA L'IMPORT CHE C'ERA GIÀ
     * Quello, dalla pagina Statistiche, crea una scheda NUOVA. Importando
     * il file della corsa che avevi pianificato ti ritrovavi con due voci:
     * la scheda mai completata e l'attività Garmin. Qui invece le due cose
     * diventano una sola.
     *
     * E porta con sé quello che a mano non si può inserire: la traccia
     * GPS, quindi la mappa, e il tracciato cardiaco, quindi il tempo reale
     * in zona e il carico TRIMP.
     */
    window.completeFromFile = function (workoutId) {
        const workout = workouts.find(w => w.id === workoutId);
        if (!workout) { showToast('Allenamento non trovato', 'error'); return; }

        if (typeof window.openTcxImport !== 'function') {
            showToast('Import non disponibile: ricarica la pagina.', 'error');
            return;
        }

        // Il dettaglio, se aperto, coprirebbe la finestra dell'import.
        closeModal('workoutDetailsModal');

        window.openTcxImport(
            function () { loadDashboardData(); },
            null,
            { planId: workout.id,
              planName: workout.name,
              scheduledDate: workout.scheduled_date });
    };

    /**
     * Importa un'attività COME SCHEDA NUOVA, dal pulsante "Da file" della
     * dashboard.
     *
     * PERCHÉ SERVE, ACCANTO A completeFromFile
     * completeFromFile completa una scheda che esiste già. Ma la seconda
     * attività della stessa giornata una scheda da completare non ce l'ha:
     * la prima si è già presa quella in programma ed è finita in Archivio.
     * L'unica porta d'ingresso per la seconda stava sulla pagina
     * Statistiche — che non è dove ti trovi quando hai appena finito di
     * allenarti.
     *
     * Qui non si passa nessun bersaglio: senza, l'import crea una scheda
     * nuova. È la stessa funzione già usata da Statistiche, non una
     * seconda strada di salvataggio da tenere allineata.
     */
    function importAsNewWorkout() {
        if (typeof window.openTcxImport !== 'function') {
            showToast('Import non disponibile: ricarica la pagina.', 'error');
            return;
        }

        window.openTcxImport(function () {
            loadDashboardData();

            // L'ATTIVITÀ IMPORTATA NON COMPARE QUI.
            //
            // Nasce già completata — l'hai svolta, e il file lo dimostra —
            // e da quando le schede fatte vivono in Archivio, è lì che va.
            // Quindi la dashboard si ricarica IDENTICA, e senza questo
            // avviso l'unica cosa visibile sarebbe che non è successo
            // niente.
            //
            // Il collegamento non è un ornamento: è l'unico modo di vedere
            // ciò che si è appena importato senza andarlo a cercare.
            showToast('Attività importata: la trovi in Archivio.', 'success', 8000,
                      { label: 'Vai all\'Archivio', href: '/archivio' });
        });
    }

    /**
     * Gestisce il submit del form di completamento
     */
    async function handleCompleteWorkoutSubmit(e) {
        e.preventDefault();
        
        try {
            showLoading();
            
            const formData = getCompleteWorkoutFormData();
            
            if (!validateCompleteWorkoutForm(formData)) {
                throw new Error('Compila tutti i campi obbligatori');
            }
            
            const completedWorkoutData = {
                user_id: currentUser.id,
                workout_id: formData.workoutId,
                completed_at: new Date(formData.completedDate).toISOString(),
                actual_duration: formData.actualDuration,
                perceived_difficulty: formData.perceivedDifficulty,
                // ✅ CORRETTO — nome colonna reale nel DB
                heart_rate_avg: formData.heartRateAvg > 0 ? formData.heartRateAvg : null,
                distance: formData.distance > 0 ? formData.distance : null,
               calories_burned: formData.caloriesBurned > 0 ? formData.caloriesBurned : null,
               notes: formData.notes || null,
               rating: formData.rating
             };
            
            // 1. Inserimento record principale
            const { error } = await supabaseClient
                .from('completed_workouts')
                .insert([completedWorkoutData]);

            if (error) throw error;

            // 2. Aggiornamento denormalizzato (non critico — completed_workouts è la fonte di verità)
            const planUpdate = {
                completed: true,
                status: 'completato',
                skip_reason: null,
                completed_at: completedWorkoutData.completed_at,
                average_heart_rate: formData.heartRateAvg > 0 ? formData.heartRateAvg : null
            };

            // temperature e weather richiedono migrations/003-weather.sql:
            // li aggiungiamo solo se valorizzati, così un profilo senza
            // migrazione non fa fallire il completamento dell'allenamento.
            let { error: updateError } = await supabaseClient
                .from('workout_plans')
                .update(Object.assign({}, planUpdate, {
                    temperature: formData.temperature,
                    weather: formData.weather
                }))
                .eq('id', formData.workoutId)
                .eq('user_id', currentUser.id);

            if (updateError && isMissingColumnError(updateError)) {
                console.warn('Completamento: colonne meteo non disponibili, eseguire ' +
                             'migrations/003-weather.sql. Salvo senza.', updateError);
                ({ error: updateError } = await supabaseClient
                    .from('workout_plans')
                    .update(planUpdate)
                    .eq('id', formData.workoutId)
                    .eq('user_id', currentUser.id));
            }

            if (updateError) {
                console.warn('Errore aggiornamento piano (non bloccante):', updateError.message);
            }

            // 3. UI aggiornata solo dopo che entrambe le operazioni DB sono complete
            closeModal('completeWorkoutModal');
            showToast('Allenamento completato con successo!', 'success');
            const fatta = workouts.find(w => w.id === formData.workoutId);
            if (fatta) {
                fatta.completed = true;
                fatta.status = 'completato';
                fatta.completed_at = completedWorkoutData.completed_at;
            }
            // La pagina mostra i numeri della seduta fatta: senza questa riga
            // comparirebbero solo al prossimo caricamento.
            completionsByWorkout[formData.workoutId] = completedWorkoutData;
            displayWorkouts(filterBySource(pending()));
            renderToday(workouts);
            safe(function () { renderSettimana(workouts); });
            await loadWeeklyStats();

            // LO SPINNER VA TOLTO PRIMA DELLA DOMANDA, non nel finally.
            //
            // Il lavoro è finito qui: da questo punto in poi si aspetta
            // l'utente, non il database. Lasciando lo spinner acceso
            // durante la conferma si creava un blocco senza uscita:
            // .loading-overlay copre tutto lo schermo con un blur, e la
            // domanda ci finiva sotto — illeggibile e con i pulsanti non
            // cliccabili. Nessuno poteva rispondere, quindi la promessa
            // della conferma non si risolveva mai, quindi il finally con
            // hideLoading() non veniva mai raggiunto: l'unica via
            // d'uscita era ricaricare la pagina. L'allenamento però era
            // già stato salvato, perché l'INSERT avviene prima.
            //
            // Il livello della conferma è stato alzato in utils.js, ma
            // quello è il secondo strato: la causa è l'ordine qui.
            //
            // hideLoading() resta anche nel finally: rimuove il nodo se
            // c'è, quindi chiamarlo due volte non fa danno, e continua a
            // coprire il caso in cui qualcosa fallisca prima di qui.
            hideLoading();

            const goStats = await window.showConfirm({
                title: 'Allenamento completato! 💪',
                message: 'Vuoi vedere le statistiche dei tuoi allenamenti?',
                confirmText: 'Vedi statistiche',
                cancelText: 'Resta qui'
            });
            if (goStats) window.location.href = '/stats';
            
        } catch (error) {
            console.error('Errore completamento allenamento:', error);
            showToast('Errore: ' + error.message, 'error');
        } finally {
            hideLoading();
        }
    }
    
    /**
     * Ottiene i dati dal form di completamento
     */
    function getCompleteWorkoutFormData() {
        return {
            workoutId: document.getElementById('completeWorkoutId').value,
            completedDate: document.getElementById('completedDate').value,
            actualDuration: parseInt(document.getElementById('actualDuration').value),
            perceivedDifficulty: document.getElementById('perceivedDifficulty').value,
            distance: parseFloat(document.getElementById('distance').value || 0),
            caloriesBurned: parseInt(document.getElementById('caloriesBurned').value || 0),
            heartRateAvg: parseInt(document.getElementById('heartRateAvg').value || 0),
            // 0 °C è un valore legittimo: non si può usare "|| 0" come
            // fallback, servirebbe a nascondere il dato invece che a
            // segnalarne l'assenza. Campo vuoto -> null.
            temperature: numOrNull('workoutTemperature'),
            weather: document.getElementById('workoutWeather')?.value || null,
            notes: document.getElementById('workoutNotes').value.trim(),
            rating: parseInt(document.querySelector('input[name="rating"]:checked')?.value || 3)
        };
    }

    function numOrNull(id) {
        const el = document.getElementById(id);
        if (!el || el.value.trim() === '') return null;
        const v = parseFloat(el.value);
        return Number.isNaN(v) ? null : v;
    }
    
    /**
     * Valida i dati del form di completamento
     */
    function validateCompleteWorkoutForm(data) {
        return data.workoutId && 
               data.completedDate && 
               data.actualDuration && 
               data.actualDuration > 0;
    }
    
    // ===== GESTIONE RESET DATI =====
    
    // L'eliminazione totale dei dati vive ora in /js/danger-zone.js, sulla
    // pagina Profilo: non deve stare fra le azioni quotidiane.

    // ===== EVENT LISTENERS =====
    
    /**
     * Setup di tutti gli event listeners
     */
    function setupEventListeners() {
        // I listener dell'eliminazione totale (apertura modal, conferma,
        // annulla) vivono ora in /js/danger-zone.js, sulla pagina Profilo.

        // Form completamento allenamento
        if (elements.completeWorkoutForm) {
            elements.completeWorkoutForm.addEventListener('submit', handleCompleteWorkoutSubmit);
        }
        
        // L'uscita la collega app-core.js, che cerca #logoutBtn: farlo anche
        // qui la eseguiva due volte.

        setupAggiungi();
        setupMenuUtente();

        // "Da file": importa un'attività già svolta come scheda nuova.
        const importBtn = document.getElementById('importFromFileBtn');
        if (importBtn) {
            importBtn.addEventListener('click', importAsNewWorkout);
        }
    }
    
    /** Il "+" apre il foglio con le tre strade; senza <dialog> resta un link. */
    function setupAggiungi() {
        const btn = document.getElementById('aggiungiBtn');
        const foglio = document.getElementById('aggiungi');
        if (!btn || !foglio || typeof foglio.showModal !== 'function') return;
        btn.addEventListener('click', e => { e.preventDefault(); foglio.showModal(); });
        // Il "+" delle altre pagine porta qui: l'import da file ha bisogno
        // di script che solo questa pagina carica.
        if (new URLSearchParams(location.search).get('aggiungi') === '1') {
            history.replaceState({}, '', '/dashboard');
            foglio.showModal();
        }
        foglio.addEventListener('click', e => {
            // Fuori dal foglio, "Chiudi" o una voce scelta: si chiude comunque.
            if (e.target === foglio || e.target.closest('button')) foglio.close();
        });
    }

    function setupMenuUtente() {
        const menu = document.getElementById('menuUtente');
        if (!menu) return;
        document.addEventListener('click', e => {
            if (!menu.contains(e.target) || e.target.closest('.og-menu__voci')) menu.open = false;
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') menu.open = false; });
    }

    // ===== FUNZIONI UTILITY =====
    
    // showToast viene da utils.js. Qui ce n'era una copia che ignorava il
    // quarto argomento: il collegamento "Vai all'Archivio" dopo un import
    // non è mai comparso.
    // escapeHtml è definita globalmente in utils.js (window.escapeHtml)

    /**
     * Rimuove modal esistenti per evitare conflitti
     */
    function removeExistingModal(modalId) {
        const existingModal = document.getElementById(modalId);
        if (existingModal) {
            existingModal.remove();
        }
    }
    
    /**
     * Mostra loading spinner
     */
    function showLoading() {
        // Implementazione semplice - potresti sostituire con una libreria
        const loading = document.createElement('div');
        loading.id = 'loadingSpinner';
        loading.className = 'loading-overlay';
        loading.innerHTML = `
            <div class="loading-spinner">
                <i class="fas fa-spinner fa-spin"></i>
                <span>Caricamento...</span>
            </div>
        `;
        document.body.appendChild(loading);
        return loading;
    }
    
    /**
     * Nasconde loading spinner
     */
    function hideLoading() {
        const loading = document.getElementById('loadingSpinner');
        if (loading) {
            loading.remove();
        }
    }
    
    /**
     * Apre un modal
     */
    function openModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'flex';
            document.body.style.overflow = 'hidden';
        } else {
            console.error(`Modal con ID '${modalId}' non trovato`);
        }
    }
    
    /**
     * Chiude un modal
     */
    function closeModal(modalId) {
        let modal;
        
        if (typeof modalId === 'string') {
            modal = document.getElementById(modalId);
        } else if (modalId && modalId.nodeType === Node.ELEMENT_NODE) {
            modal = modalId;
        }
        
        if (modal) {
            // Se è un modal dinamico, rimuovilo completamente
            if (modal.id === 'workoutDetailsModal') {
                modal.remove();
            } else {
                // Altrimenti nascondilo solamente
                modal.style.display = 'none';
            }
            
            // Ripristina scroll del body
            document.body.style.overflow = '';
        }
    }
    
    /**
     * Crea il client Supabase (fallback)
     */

    
    // ===== GESTIONE GLOBALE EVENTI =====
    
    // Listener globale per chiudere modal con ESC
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            // Chiudi tutti i modal visibili
            const visibleModals = document.querySelectorAll('.modal[style*="flex"]');
            visibleModals.forEach(modal => {
                closeModal(modal);
            });
        }
    });
    
    // Listener globale per chiudere modal cliccando fuori
    document.addEventListener('click', function(e) {
        if (e.target.classList.contains('modal')) {
            closeModal(e.target);
        }
    });
    
    // ===== ESPONI FUNZIONI GLOBALI =====
    
    // Esponi le funzioni che devono essere accessibili dall'HTML
    window.openModal = openModal;
    window.closeModal = closeModal;

    // Due appigli per garmin-complete.js, che vive in un file suo per non
    // gonfiare ancora questo. Espone il minimo: la scheda da mostrare nel
    // titolo della finestra e il modo di ricaricare dopo il
    // completamento. Lasciare che quel file frughi dentro `workouts`
    // significherebbe legarlo a una variabile interna che puo' cambiare.
    window.findWorkout = function (id) {
        return (workouts || []).find(function (w) { return w.id === id; }) || null;
    };
    window.dashboardRefresh = function () { loadDashboardData(); };
    
    // ===== AVVIA INIZIALIZZAZIONE =====
    
    // Avvia l'inizializzazione della dashboard
    init();
    
}); 
