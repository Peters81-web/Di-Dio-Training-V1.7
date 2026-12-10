/**
 * hr-model.js — Modello unico delle zone di frequenza cardiaca
 *
 * Fonte SINGOLA della formula, usata sia dalle zone cardio su /stats sia
 * dalla stima di recupero sulla dashboard. Averne due copie significava
 * poterle far divergere: la stessa sessione sarebbe finita in Z3 in una
 * pagina e in Z4 nell'altra, senza che nulla lo segnalasse.
 *
 * Espone window.HrModel.
 */
(function () {
    'use strict';

    var ZONES = [
        { n: 1, lo: 0.50, hi: 0.60, name: 'Recupero',  desc: 'Rigenerante, respirazione facile', color: '#94a3b8' },
        { n: 2, lo: 0.60, hi: 0.70, name: 'Fondo',     desc: 'Aerobico, si può conversare',      color: '#3b82f6' },
        { n: 3, lo: 0.70, hi: 0.80, name: 'Medio',     desc: 'Impegnativo ma sostenibile',       color: '#22c55e' },
        { n: 4, lo: 0.80, hi: 0.90, name: 'Soglia',    desc: 'Duro, parlare diventa difficile',  color: '#f59e0b' },
        { n: 5, lo: 0.90, hi: 1.01, name: 'Massimale', desc: 'Massimo sforzo, breve durata',     color: '#ef4444' }
    ];

    // Il ripiego deve scattare SOLO su "colonna inesistente": con un
    // catch su qualsiasi errore, un guasto di rete o di permessi
    // degraderebbe silenziosamente alla stima dall'età, e nessuno se ne
    // accorgerebbe perché le zone continuerebbero a comparire.
    function isMissingColumnError(err) {
        if (!err) return false;
        if (err.code === 'PGRST204' || err.code === '42703') return true;
        var m = String(err.message || '').toLowerCase();
        return m.indexOf('could not find') !== -1 && m.indexOf('column') !== -1;
    }

    // E la tabella intera, per daily_metrics (migrazione 007): se non è
    // stata eseguita, l'assenza non è un guasto ed è giusto tacere. Un
    // errore VERO — rete, permessi — deve invece restare visibile, o si
    // smetterebbe di usare Karvonen senza che nessuno sappia perché.
    // Stessa funzione di public/js/daily-metrics.js, stessi codici.
    function isMissingTableError(err) {
        if (!err) return false;
        if (err.code === 'PGRST205' || err.code === '42P01') return true;
        var m = String(err.message || '').toLowerCase();
        if (m.indexOf('could not find the table') !== -1) return true;
        return m.indexOf('relation') !== -1 && m.indexOf('does not exist') !== -1;
    }

    function ageFromBirthdate(birthdate) {
        if (!birthdate) return null;
        var bd = new Date(String(birthdate).slice(0, 10));
        if (isNaN(bd.getTime())) return null;
        var today = new Date();
        var a = today.getFullYear() - bd.getFullYear();
        var m = today.getMonth() - bd.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < bd.getDate())) a--;
        return (a > 0 && a < 120) ? a : null;
    }

    // Tanaka (2001): più accurata della classica 220-età, che sovrastima nei
    // giovani e sottostima negli over 40.
    function estimateMaxHr(age) {
        return Math.round(208 - 0.7 * age);
    }

    /**
     * Confine di zona in bpm.
     * Con la FC a riposo si usa Karvonen (percentuale della RISERVA
     * cardiaca), lo stesso metodo di Garmin. Senza, si ripiega sulla
     * percentuale della massima, che colloca le zone più in basso.
     */
    function hrAt(pct, maxHr, restHr) {
        if (restHr && maxHr > restHr) return Math.round(restHr + pct * (maxHr - restHr));
        return Math.round(pct * maxHr);
    }

    function usingKarvonen(maxHr, restHr) {
        return !!(restHr && maxHr > restHr);
    }

    /**
     * Confini personalizzati: 5 valori di INIZIO zona in bpm, copiati da
     * Garmin (es. [118,133,146,159,172]). Validi solo se sono 5 numeri
     * strettamente crescenti; altrimenti si ignora e si torna alla formula.
     */
    function validLowers(lowers) {
        if (!Array.isArray(lowers) || lowers.length !== 5) return null;
        var out = [];
        for (var i = 0; i < 5; i++) {
            var v = Math.round(Number(lowers[i]));
            if (!(v > 0)) return null;
            if (i > 0 && v <= out[i - 1]) return null; // strettamente crescenti
            out.push(v);
        }
        return out;
    }

    function boundsFromLowers(lo) {
        return ZONES.map(function (z, i) {
            return { n: z.n, name: z.name, color: z.color, desc: z.desc,
                     lo: lo[i], hi: (i < 4 ? lo[i + 1] : Infinity) };
        });
    }

    function bounds(maxHr, restHr, lowers) {
        var lo = validLowers(lowers);
        if (lo) return boundsFromLowers(lo);
        return ZONES.map(function (z) {
            return { n: z.n, name: z.name, color: z.color, desc: z.desc,
                     lo: hrAt(z.lo, maxHr, restHr), hi: hrAt(z.hi, maxHr, restHr) };
        });
    }

    /**
     * Zona (1-5) in cui cade una frequenza cardiaca.
     * Con i confini personalizzati: la zona più alta il cui INIZIO è ≤ bpm,
     * come fa Garmin (il battito di confine sta nella zona bassa).
     * Sotto la Z1 viene assorbito in Z1: è comunque lavoro rigenerante.
     * Ritorna null se mancano i parametri.
     */
    function zoneOf(bpm, maxHr, restHr, lowers) {
        if (!(bpm > 0)) return null;
        var lo = validLowers(lowers);
        if (lo) {
            for (var k = 4; k >= 0; k--) { if (bpm >= lo[k]) return k + 1; }
            return 1; // sotto l'inizio della Z1
        }
        if (!(maxHr > 0)) return null;
        var b = bounds(maxHr, restHr);
        for (var i = 0; i < b.length; i++) {
            if (bpm < b[i].hi) return b[i].n;
        }
        return b.length; // sopra l'ultimo confine
    }

    /**
     * Tempo trascorso in ciascuna zona, da una serie di campioni.
     *
     * serie = [[secondiDallInizio, bpm], ...], come salvata in
     * workout_plans.hr_series dall'import.
     *
     * PERCHÉ NON BASTA LA MEDIA
     * Su una corsa reale di 52 minuti la media era 140 bpm, che cade in
     * Z2, ma il tracciato diceva 45% in Z3 e solo 37% in Z2. Riassumere
     * con la media non è impreciso: dà la zona SBAGLIATA, e l'AI e il
     * recupero ci costruiscono sopra.
     *
     * Ogni campione vale l'intervallo che lo separa dal successivo. Gli
     * intervalli assurdi (negativi, o oltre il minuto: pause, perdita di
     * segnale) valgono 1 secondo invece di essere sommati per intero,
     * altrimenti una pausa di venti minuti finirebbe attribuita alla
     * zona in cui ci si trovava quando è iniziata.
     *
     * Ritorna { secs: [null,z1..z5], total, pct: [null,z1..z5] } oppure
     * null se la serie non è utilizzabile.
     */
    function timeInZones(series, maxHr, restHr, lowers) {
        var lo = validLowers(lowers);
        if (!Array.isArray(series) || series.length < 2) return null;
        if (!lo && !(maxHr > 0)) return null; // senza confini espliciti serve la FC max

        var secs = [null, 0, 0, 0, 0, 0];
        var total = 0;

        for (var i = 0; i < series.length - 1; i++) {
            var a = series[i], b = series[i + 1];
            if (!a || !b) continue;
            var bpm = Number(a[1]);
            if (!(bpm > 0)) continue;

            var d = Number(b[0]) - Number(a[0]);
            if (!(d > 0) || d > 60) d = 1;

            var z = zoneOf(bpm, maxHr, restHr, lo);
            if (!z) continue;
            secs[z] += d;
            total += d;
        }
        if (!total) return null;

        var pct = [null];
        for (var n = 1; n <= 5; n++) pct.push(Math.round((secs[n] / total) * 100));
        return { secs: secs, total: total, pct: pct };
    }

    /**
     * Carico di allenamento secondo il TRIMP di Banister, pesato
     * sull'esponenziale della riserva cardiaca usata.
     *
     * È una formula PUBBLICATA, non l'indice di Garmin: Training Load,
     * Body Battery e Training Status sono metriche proprietarie che
     * Garmin non espone da nessuna parte (né file, né Health Connect).
     * Questo numero va quindi presentato come stima nostra, come già si
     * fa per calorie e recupero, e non confrontato con quello
     * dell'orologio: misurano la stessa cosa con metodi diversi.
     *
     * Il coefficiente 1.92 è quello maschile della formulazione
     * originale; 0.64 è il fattore di scala che la accompagna.
     */
    function trimp(series, maxHr, restHr) {
        if (!Array.isArray(series) || series.length < 2 || !(maxHr > 0)) return null;
        var rest = (restHr > 0 && maxHr > restHr) ? restHr : 0;
        var span = maxHr - rest;
        if (!(span > 0)) return null;

        var v = 0;
        for (var i = 0; i < series.length - 1; i++) {
            var a = series[i], b = series[i + 1];
            if (!a || !b) continue;
            var bpm = Number(a[1]);
            if (!(bpm > 0)) continue;

            var d = Number(b[0]) - Number(a[0]);
            if (!(d > 0) || d > 60) d = 1;

            var r = (bpm - rest) / span;
            if (r < 0) r = 0;
            if (r > 1) r = 1;
            v += (d / 60) * r * 0.64 * Math.exp(1.92 * r);
        }
        return Math.round(v);
    }

    /**
     * Legge dal profilo i parametri della FC.
     * max_heart_rate e resting_heart_rate arrivano da migrations/002: se
     * mancano si ripiega sulla sola data di nascita, così le zone
     * continuano a funzionare (con il metodo meno preciso).
     */
    function loadProfile(sc, userId) {
        function apply(row) {
            row = row || {};
            var age = row.birthdate ? ageFromBirthdate(row.birthdate) : null;
            var maxHr = null, measured = false;

            if (row.max_heart_rate > 0)      { maxHr = row.max_heart_rate; measured = true; }
            else if (age)                    { maxHr = estimateMaxHr(age); }

            return {
                age: age,
                maxHr: maxHr,
                restHr: row.resting_heart_rate > 0 ? row.resting_heart_rate : null,
                restIsMeasured: row.resting_heart_rate > 0,
                maxIsMeasured: measured,
                // Confini personalizzati copiati da Garmin (o null)
                zoneLowers: validLowers(row.hr_zone_lowers)
            };
        }

        /**
         * La FC a riposo che l'orologio misura ogni notte, quando nel
         * profilo non c'è.
         *
         * PERCHÉ SERVE: senza, le zone si calcolano come percentuale
         * della FC massima; con, si usa Karvonen sulla riserva cardiaca,
         * che è più aderente. Il dato c'è già — la sincronizzazione lo
         * scrive in daily_metrics ogni giorno — ma non arrivava fin qui:
         * il pannello del recupero mostrava "FC RIPOSO 50 bpm" in alto e
         * sotto calcolava come se non la conoscesse.
         *
         * PERCHÉ LA MEDIANA E NON L'ULTIMA: la FC a riposo oscilla di
         * qualche battito da una notte all'altra, e una notte storta
         * sposterebbe TUTTI i confini di zona. La mediana di un mese è
         * una linea di base, che è quello che serve qui; e resta un
         * ripiego, perché un valore scritto a mano nel profilo ha
         * sempre la precedenza.
         */
        function baseDaDiario(prof) {
            if (prof.restHr) return Promise.resolve(prof);
            var da = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
            return sc.from('daily_metrics')
                .select('resting_hr').eq('user_id', userId)
                .gte('metric_date', da).not('resting_hr', 'is', null)
                .then(function (r) {
                    // Senza la migrazione 007 si resta com'era: le zone
                    // sulla percentuale del massimo funzionano, solo con
                    // meno precisione. Ma un errore VERO va detto, o si
                    // smetterebbe di usare Karvonen in silenzio.
                    if (r.error) {
                        if (isMissingTableError(r.error)) {
                            console.warn('HR: tabella "daily_metrics" non presente, ' +
                                'eseguire migrations/007-daily-metrics.sql. Zone ' +
                                'sulla percentuale della FC massima.');
                        } else {
                            console.warn('HR: lettura della FC a riposo non riuscita.',
                                         r.error);
                        }
                        return prof;
                    }
                    if (!Array.isArray(r.data) || !r.data.length) return prof;
                    var v = r.data.map(function (x) { return x.resting_hr; })
                                  .filter(function (x) { return x > 25 && x < 120; })
                                  .sort(function (a, b) { return a - b; });
                    if (!v.length) return prof;
                    var mid = Math.floor(v.length / 2);
                    prof.restHr = v.length % 2
                        ? v[mid]
                        : Math.round((v[mid - 1] + v[mid]) / 2);
                    prof.restIsMeasured = false;
                    prof.restGiorni = v.length;
                    return prof;
                })
                .catch(function () { return prof; });
        }

        // hr_zone_lowers arriva dalla migrazione add_hr_zone_lowers: se manca,
        // il ripiego toglie solo quella colonna, non le altre.
        return sc.from('profiles')
            .select('birthdate, max_heart_rate, resting_heart_rate, hr_zone_lowers')
            .eq('id', userId).single()
            .then(function (r) {
                if (!r.error) return apply(r.data);
                if (!isMissingColumnError(r.error)) {
                    console.warn('HR: lettura del profilo non riuscita.', r.error);
                    return apply(null);
                }
                console.warn('HR: colonne FC non disponibili, eseguire ' +
                             'migrations/002-hr-settings.sql. Ripiego sull\'età.', r.error);
                return sc.from('profiles').select('birthdate').eq('id', userId).single()
                    .then(function (r2) { return apply(r2.error ? null : r2.data); });
            })
            .then(baseDaDiario)
            .catch(function () { return apply(null); });
    }

    /**
     * Il riquadro "Tempo in zona" con le barre e il carico TRIMP.
     *
     * PERCHÉ STA QUI E NON IN dashboard.js
     * Ci è nato, ma da quando le schede completate lasciano la dashboard e
     * vivono nell'Archivio, quel riquadro serve in due pagine. Copiarlo
     * avrebbe significato due formule di Karvonen e due modi di calcolare
     * il TRIMP che col tempo divergono — lo stesso motivo per cui questo
     * file esiste.
     *
     * Restituisce stringa vuota, non un riquadro vuoto, quando manca il
     * necessario: senza profilo cardiaco o senza tracciato non c'è niente
     * di onesto da mostrare.
     *
     * @param {Array} series   [[secondi, bpm], ...] da workout_plans.hr_series
     * @param {Object} profile { maxHr, restHr } da loadProfile
     * @param {Function} esc   la funzione di escape della pagina chiamante
     */
    function zoneBreakdownHtml(series, profile, esc) {
        var lowers = profile ? validLowers(profile.zoneLowers) : null;
        if (!profile || (!profile.maxHr && !lowers)) return '';
        // jsonb di solito arriva già come array, ma non si dà per scontato
        // il tipo: se fosse una stringa la si interpreta lo stesso.
        var data = series;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { return ''; }
        }
        if (!Array.isArray(data) || data.length < 2) return '';

        var tz = timeInZones(data, profile.maxHr, profile.restHr, lowers);
        if (!tz) return '';
        var load = trimp(data, profile.maxHr, profile.restHr);

        return disegnaZone(tz, profile, esc, {
            load: load,
            loadEtichetta: 'carico ' + load,
            loadTitolo: 'Carico di allenamento (TRIMP), stimato da noi dal tracciato cardiaco',
            nota: 'Dal tracciato cardiaco della sessione, ' + data.length +
                  ' campioni. Il carico e una nostra stima con il metodo TRIMP: ' +
                  'Garmin ne calcola uno suo, su un altra scala, quindi i due ' +
                  'numeri non sono confrontabili.'
        });
    }

    /**
     * Lo stesso riquadro, ma dai secondi GIA' CONTATI da Garmin.
     *
     * PERCHE' ESISTE
     * Completando una scheda dal file .tcx arriva il tracciato secondo
     * per secondo, e il tempo in zona lo calcoliamo noi. La Personal API
     * non da' il tracciato — quello sta nel FIT dentro uno ZIP — ma da'
     * direttamente hrTimeInZone_1..5 e il carico, gia' pronti.
     *
     * Senza questa funzione, una scheda completata da Garmin perderebbe
     * il riquadro che oggi si vede completandola da file: il pulsante
     * nuovo sarebbe piu' comodo e piu' povero.
     *
     * @param {Array} secs  [null, Z1..Z5] in secondi, da garmin_zone_seconds
     * @param {Object} profile  serve solo per i NOMI e i confini delle zone
     * @param {number|null} load  activityTrainingLoad, il carico di Garmin
     */
    function zoneBreakdownFromSeconds(secs, profile, esc, load) {
        var data = secs;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { return ''; }
        }
        if (!Array.isArray(data) || data.length < 6) return '';

        var tot = 0, pulito = [null];
        for (var z = 1; z <= 5; z++) {
            var v = Number(data[z]);
            v = (isFinite(v) && v > 0) ? v : 0;
            pulito.push(v);
            tot += v;
        }
        // Tutte le zone a zero: non c'e' niente da disegnare, e un
        // riquadro vuoto direbbe solo che qualcosa non ha funzionato.
        if (tot <= 0) return '';

        var pct = [null];
        for (var k = 1; k <= 5; k++) pct.push(Math.round((pulito[k] / tot) * 100));

        var caricoOk = (typeof load === 'number' && isFinite(load) && load > 0);
        return disegnaZone({ secs: pulito, pct: pct, total: tot }, profile, esc, {
            load: caricoOk ? Math.round(load) : null,
            loadEtichetta: caricoOk ? 'carico Garmin ' + Math.round(load) : '',
            loadTitolo: 'Carico di allenamento calcolato da Garmin (activityTrainingLoad)',
            // La frase diceva anche che la mappa non c'era. Dal 10
            // dicembre la traccia arriva in JSON, quindi la mappa c'e'
            // anche quando si finisce qui: questo riquadro compare
            // perche' mancano i CAMPIONI cardiaci, che e' un'altra cosa.
            nota: 'Tempo in zona e carico come li ha calcolati Garmin: per questa ' +
                  'attivita i campioni cardiaci non sono arrivati, quindi non sono ' +
                  'ricavati dal tracciato.'
        });
    }

    /**
     * Il disegno vero e proprio, condiviso dalle due provenienze.
     * Tenerlo in un posto solo evita che le barre finiscano per essere
     * diverse a seconda di come la scheda e' stata completata.
     */
    function disegnaZone(tz, profile, esc, opt) {
        var lowers = profile ? validLowers(profile.zoneLowers) : null;
        var e = typeof esc === 'function' ? esc : function (s) { return String(s); };
        var load = opt.load;

        function fmt(s) {
            var m = Math.floor(s / 60), r = Math.round(s % 60);
            return m ? m + 'm' + (r ? ' ' + r + 's' : '') : r + 's';
        }

        function rangeTxt(z) {
            var hi = (z.hi === Infinity) ? '+' : '–' + (z.hi - 1);
            return z.lo + hi;
        }

        var rows = bounds(profile.maxHr, profile.restHr, lowers).map(function (z) {
            var sec = tz.secs[z.n];
            if (!sec) return '';
            return '<div class="hrz-row">' +
                '<span class="hrz-tag" style="background:' + z.color + '">Z' + z.n + '</span>' +
                '<span class="hrz-name">' + e(z.name) +
                    ' <span style="color:#94a3b8;font-weight:500;font-size:.85em">' + rangeTxt(z) + '</span></span>' +
                '<span class="hrz-bar"><span class="hrz-fill" style="width:' + tz.pct[z.n] +
                    '%;background:' + z.color + '"></span></span>' +
                '<span class="hrz-time">' + e(fmt(sec)) + '</span>' +
                '<span class="hrz-pct">' + tz.pct[z.n] + '%</span>' +
            '</div>';
        }).join('');

        if (!rows) return '';

        return '<div class="hrz-block">' +
            '<div class="hrz-head">' +
                '<h4><i class="fas fa-heart-pulse" aria-hidden="true"></i> Tempo in zona</h4>' +
                (load !== null && load !== undefined
                    ? '<span class="hrz-load" title="' + e(opt.loadTitolo) + '">' +
                      e(opt.loadEtichetta) + '</span>'
                    : '') +
            '</div>' + rows +
            '<p class="hrz-note">' +
            (lowers
              ? 'Zone con i confini che hai copiato da Garmin. '
              : 'Zone calcolate dal tuo profilo (FC max/riposo). Per farle combaciare ' +
                'con Garmin, copia i confini esatti nel profilo. ') +
            e(opt.nota) + '</p>' +
        '</div>';
    }

    window.HrModel = {
        ZONES: ZONES,
        zoneBreakdownHtml: zoneBreakdownHtml,
        zoneBreakdownFromSeconds: zoneBreakdownFromSeconds,
        ageFromBirthdate: ageFromBirthdate,
        estimateMaxHr: estimateMaxHr,
        hrAt: hrAt,
        usingKarvonen: usingKarvonen,
        validLowers: validLowers,
        bounds: bounds,
        zoneOf: zoneOf,
        isMissingColumnError: isMissingColumnError,
        timeInZones: timeInZones,
        trimp: trimp,
        loadProfile: loadProfile
    };

})();
