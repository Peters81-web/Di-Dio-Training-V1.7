/**
 * danger-zone.js — Eliminazione di tutti i dati utente
 *
 * Stava nella dashboard, come UNICA azione della sezione "I Tuoi
 * Allenamenti": un pulsante rosso esattamente dove ci si aspetta "Nuovo
 * allenamento". Spostato qui nel profilo, in fondo, in una zona
 * chiaramente separata: resta raggiungibile ma non lo si incontra per
 * sbaglio mentre si usa l'app.
 *
 * Scrive da se' il testo e la conferma dentro id="dangerZone"; l'aspetto
 * sta in profile.css e vs2-finestre.css.
 */
(function () {
    'use strict';

    // L'ordine conta poco (sono cancellazioni indipendenti), ma l'elenco
    // serve a dire all'utente COSA sta per perdere, prima di farlo.
    var TARGETS = [
        { table: 'workout_plans',      label: 'schede di allenamento' },
        { table: 'completed_workouts', label: 'allenamenti completati' },
        { table: 'weekly_summaries',   label: 'riepiloghi settimanali' },
        { table: 'body_measurements',  label: 'misure corporee' },
        { table: 'user_preferences',   label: 'preferenze' },
        { table: 'coach_messages',     label: 'messaggi con Alex' }
    ];

    // Diceva "tutti i tuoi dati", ma queste cose non le ha mai toccate.
    var RESTANO = ['i dati del risveglio', 'gli obiettivi'];

    function elenco(v) { return v.slice(0, -1).join(', ') + ' e ' + v[v.length - 1]; }

    var CONFIRM_WORD = 'ELIMINA';

    document.addEventListener('DOMContentLoaded', function () {
        var host = document.getElementById('dangerZone');
        if (!host) return;
        render(host);
    });

    function render(host) {
        host.innerHTML =
            '<section class="pr-elimina"><h2 class="vs-sezione">Elimina i dati</h2>' +
                '<p class="vs-testo">Cancella per sempre ' + elenco(TARGETS.map(function (t) { return t.label; })) +
                '. Restano l\'account, il profilo, ' + elenco(RESTANO) + '.</p>' +
                '<button type="button" id="dzOpen">Elimina tutti gli allenamenti</button></section>';

        document.getElementById('dzOpen').addEventListener('click', openDialog);
    }

    // ── Conferma ─────────────────────────────────────────────────────────
    function openDialog() {
        var old = document.getElementById('dzModal');
        if (old) old.remove();

        var modal = document.createElement('div');
        modal.id = 'dzModal';
        modal.className = 'app-confirm-overlay is-open';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'dzModalTitle');
        modal.innerHTML =
            '<div class="app-confirm">' +
                '<h3 class="app-confirm-title" id="dzModalTitle">Eliminare tutto?</h3>' +
                '<p class="app-confirm-msg">Spariscono ' + elenco(TARGETS.map(function (t) { return t.label; })) + '. Non si possono recuperare.</p>' +
                '<label for="dzInput">Per confermare scrivi <strong>' + CONFIRM_WORD + '</strong></label>' +
                '<input type="text" id="dzInput" class="form-control" autocomplete="off" autocapitalize="characters">' +
                '<div class="app-confirm-actions">' +
                    '<button type="button" class="app-confirm-btn" id="dzCancel">Annulla</button>' +
                    '<button type="button" class="app-confirm-btn app-confirm-ok" id="dzConfirm" disabled>Elimina tutto</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modal);

        var input   = document.getElementById('dzInput');
        var confirm = document.getElementById('dzConfirm');

        // Il pulsante si sblocca solo scrivendo la parola esatta: rende
        // impossibile cancellare tutto con un doppio clic distratto.
        input.addEventListener('input', function () {
            confirm.disabled = input.value.trim() !== CONFIRM_WORD;
        });

        document.getElementById('dzCancel').addEventListener('click', close);
        modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
        document.addEventListener('keydown', onEsc);
        input.focus();

        confirm.addEventListener('click', function () {
            confirm.disabled = true;
            confirm.textContent = 'Elimino…';
            wipe().then(close);
        });

        function onEsc(e) { if (e.key === 'Escape') close(); }
        function close() {
            document.removeEventListener('keydown', onEsc);
            var m = document.getElementById('dzModal');
            if (m) m.remove();
        }
    }

    // ── Cancellazione ────────────────────────────────────────────────────
    function wipe() {
        var sc = window.supabaseClient;
        if (!sc) { toast('Client non disponibile. Ricarica la pagina.', 'error'); return Promise.resolve(); }

        return sc.auth.getSession().then(function (res) {
            var session = res.data && res.data.session;
            if (!session) { toast('Sessione scaduta. Effettua di nuovo il login.', 'error'); return; }
            var uid = session.user.id;

            // Supabase NON lancia eccezioni sugli errori di query (ritorna
            // {error}), quindi Promise.all maschererebbe i fallimenti
            // parziali: con allSettled + ispezione esplicita sappiamo
            // davvero cosa è stato cancellato e cosa no.
            return Promise.allSettled(
                TARGETS.map(function (t) { return sc.from(t.table).delete().eq('user_id', uid); })
            ).then(function (results) {
                var failures = [];
                results.forEach(function (r, i) {
                    var label = TARGETS[i].label;
                    if (r.status === 'rejected') {
                        failures.push(label + ' (rete: ' + ((r.reason && r.reason.message) || 'errore sconosciuto') + ')');
                    } else if (r.value && r.value.error && !(window.HrModel && window.HrModel.isMissingTableError(r.value.error))) {
                        // Una tabella mai creata non ha niente da cancellare.
                        failures.push(label + ' (' + r.value.error.message + ')');
                    }
                });

                if (failures.length === 0) {
                    toast('Tutti i dati sono stati eliminati.', 'success');
                    setTimeout(function () { window.location.href = '/dashboard'; }, 1200);
                } else if (failures.length < TARGETS.length) {
                    console.warn('Reset parziale:', failures);
                    toast('Eliminazione parziale — non riuscita per: ' + failures.join('; '), 'warning');
                } else {
                    console.error('Reset fallito:', failures);
                    toast('Impossibile eliminare i dati (' + failures[0] + ')', 'error');
                }
            });
        });
    }

    function toast(msg, type) {
        if (window.showToast) return window.showToast(msg, type);
        if (window.AppCore && window.AppCore.showToast) return window.AppCore.showToast(msg, type);
        alert(msg);
    }

})();
