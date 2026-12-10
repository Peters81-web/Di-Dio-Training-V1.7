/**
 * garmin-complete.js — "Da Garmin" nelle schede
 *
 * PERCHE' ESISTE, ACCANTO A "DA FILE"
 * Completare una scheda dal file .tcx funziona, ma richiede il rituale:
 * apri Garmin Connect, esporti, scarichi, carichi. Qui lo stesso gesto
 * senza il file: apri la scheda, premi, scegli l'attivita' di quel
 * giorno, fatto.
 *
 * PERCHE' SI SCEGLIE L'ATTIVITA' A MANO
 * Abbinarle da sole alle schede vorrebbe dire indovinare, e un
 * abbinamento sbagliato e' peggio di nessun abbinamento: finisce nello
 * storico e falsa tutto quello che l'app calcola sopra. Sei tu a dire
 * quale: il doppione diventa quasi impossibile, e l'indice unico della
 * migrazione 009 copre il resto.
 *
 * PERCHE' SE NE PUO' SCEGLIERE PIU' DI UNA
 * In un giorno si fa piu' di una cosa: corsa la mattina, pesi la sera,
 * una camminata in mezzo. La scheda in programma e' una, le attivita'
 * tre, e nella prima versione le altre due restavano fuori — cioe'
 * perse, perche' nessun altro percorso le avrebbe recuperate.
 *
 * Ora si spuntano tutte. Una completa la scheda aperta (la scegli col
 * radio) e le altre si creano la propria scheda, com'e' gia' per i file.
 *
 * NON SI SOMMANO, di proposito. Tre attivita' in una scheda sola
 * farebbero una media cardiaca fra corsa e pesi, che non descrive
 * nessuna delle due, e un totale che non corrisponde a niente di
 * allenato. Tre sessioni sono tre sessioni.
 *
 * LA MAPPA ADESSO ARRIVA
 * Fino al 10 dicembre questa finestra avvertiva che la traccia GPS non
 * c'era: stava nel FIT dentro uno ZIP, e questa strada non lo apriva. La
 * diagnosi ha poi trovato la traccia in JSON, insieme ai campioni
 * cardiaci, e l'avviso e' stato tolto perche' non era piu' vero.
 *
 * Non si promette comunque niente in anticipo: cosa e' arrivato lo dice
 * il server, attivita' per attivita', e il messaggio finale lo riporta.
 * Una seduta di pesi non ha traccia, e va bene cosi'.
 */
(function () {
  'use strict';

  function esc(s) {
    return (typeof window.escapeHtml === 'function')
      ? window.escapeHtml(String(s == null ? '' : s))
      : String(s == null ? '' : s);
  }

  async function token() {
    var sc = window.supabaseClient;
    var s = await sc.auth.getSession();
    var t = s && s.data && s.data.session ? s.data.session.access_token : null;
    if (!t) throw new Error('Sessione scaduta: effettua di nuovo il login.');
    return t;
  }

  async function chiedi(url, opzioni) {
    var t = await token();
    var o = opzioni || {};
    var r = await fetch(url, {
      method: o.method || 'GET',
      headers: Object.assign({ 'Authorization': 'Bearer ' + t },
                             o.body ? { 'Content-Type': 'application/json' } : {}),
      body: o.body ? JSON.stringify(o.body) : undefined
    });
    var dati = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      var e = new Error(dati.error || ('HTTP ' + r.status));
      e.comeSiRisolve = dati.comeSiRisolve;
      throw e;
    }
    return dati;
  }

  /** Cosa e' arrivato di questa attivita', in due parole. */
  function cosaEArrivato(r) {
    var pezzi = [];
    if (r.tracciaPunti) pezzi.push('mappa');
    if (r.serieFcPunti) pezzi.push('tracciato cardiaco');
    return pezzi.join(' e ');
  }

  function riga(a) {
    var pezzi = [];
    if (a.durataMin  !== null) pezzi.push(a.durataMin + ' min');
    if (a.distanzaKm !== null) pezzi.push(String(a.distanzaKm).replace('.', ',') + ' km');
    if (a.fcMedia    !== null) pezzi.push('FC ' + a.fcMedia);
    if (a.calorie    !== null) pezzi.push(a.calorie + ' kcal');
    var ora = String(a.inizioLocale || '').slice(11, 16);
    var id  = esc(a.activityId);
    return '<div class="gc-att" data-id="' + id + '">' +
             '<input type="checkbox" class="gc-sel" id="gcS-' + id + '">' +
             '<label class="gc-info" for="gcS-' + id + '">' +
               '<span class="gc-ora">' + esc(ora) + '</span>' +
               '<span class="gc-testo">' +
                 '<span class="gc-nome">' + esc(a.nome || a.tipo || 'Attività') + '</span>' +
                 '<span class="gc-dett">' + esc(pezzi.join(' · ')) + '</span>' +
               '</span>' +
             '</label>' +
             '<label class="gc-prim" title="Quale attività completa la scheda aperta">' +
               '<input type="radio" name="gcPrim" value="' + id + '" disabled>' +
               '<span>questa scheda</span>' +
             '</label>' +
             '<span class="gc-esito" aria-live="polite"></span>' +
           '</div>';
  }

  function chiudi(ov) {
    ov.classList.remove('is-open');
    setTimeout(function () { if (ov.parentNode) ov.remove(); }, 200);
  }

  window.completeFromGarmin = async function (planId) {
    var scheda = (typeof window.findWorkout === 'function')
      ? window.findWorkout(planId) : null;
    var giorno = scheda && scheda.scheduled_date
      ? String(scheda.scheduled_date).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    var ov = document.createElement('div');
    ov.className = 'gc-ov';
    ov.innerHTML =
      '<div class="gc-dlg" role="dialog" aria-modal="true">' +
        '<div class="gc-head">' +
          '<i class="fas fa-rotate" aria-hidden="true"></i>' +
          '<div><small>Completa da Garmin</small><h3>' +
            esc(scheda ? scheda.name : 'Allenamento') + '</h3></div>' +
        '</div>' +
        '<div class="gc-body">' +
          '<label class="gc-giorno">Giorno' +
            '<input type="date" id="gcGiorno" value="' + esc(giorno) + '">' +
          '</label>' +
          '<div id="gcLista" class="gc-lista">Cerco le attività…</div>' +
          '<label class="gc-note">Note della sessione' +
            '<textarea id="gcNote" rows="3" placeholder="Ritmi per tratto, fondo, ' +
            'sensazioni: è quello che l\'AI non ricava dalle medie."></textarea>' +
          '</label>' +
        '</div>' +
        '<div class="gc-foot">' +
          '<button class="gc-btn gc-btn--sec" id="gcAnnulla">Annulla</button>' +
          '<button class="gc-btn gc-btn--pri" id="gcConferma" disabled>' +
            'Scegli un\'attività</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add('is-open'); });
    ov.querySelector('#gcAnnulla').addEventListener('click', function () { chiudi(ov); });

    var lista    = ov.querySelector('#gcLista');
    var conferma = ov.querySelector('#gcConferma');
    var attivita = [];   // le attivita' del giorno, in ordine
    var inCorso  = false;

    function selezionate() {
      return Array.prototype.slice
        .call(lista.querySelectorAll('.gc-sel'))
        .filter(function (c) { return c.checked; })
        .map(function (c) { return c.closest('.gc-att').dataset.id; });
    }

    /**
     * Tiene insieme spunte, radio e pulsante.
     *
     * Il radio di una riga non spuntata e' disabilitato: non si puo'
     * completare la scheda con un'attivita' che non si sta importando.
     * E se la principale viene despuntata, il ruolo passa alla prima che
     * resta, invece di lasciare una selezione senza una principale e un
     * pulsante che non si sa cosa farebbe.
     */
    function aggiorna() {
      var scelte = selezionate();
      lista.querySelectorAll('.gc-att').forEach(function (r) {
        var dentro = scelte.indexOf(r.dataset.id) !== -1;
        var radio  = r.querySelector('input[type="radio"]');
        radio.disabled = !dentro;
        if (!dentro) radio.checked = false;
        r.classList.toggle('is-scelta', dentro);
      });
      var prim = lista.querySelector('input[name="gcPrim"]:checked');
      if (!prim && scelte.length) {
        var primo = lista.querySelector('.gc-att[data-id="' + scelte[0] + '"] input[type="radio"]');
        if (primo) primo.checked = true;
      }

      conferma.disabled = inCorso || scelte.length === 0;
      if (inCorso)              conferma.textContent = 'Importo…';
      else if (!scelte.length)  conferma.textContent = 'Scegli un\'attività';
      else if (scelte.length === 1) conferma.textContent = 'Completa la scheda';
      else conferma.textContent = 'Completa la scheda e crea ' +
        (scelte.length - 1) + (scelte.length - 1 === 1 ? ' scheda nuova' : ' schede nuove');
    }

    async function carica(g) {
      lista.textContent = 'Cerco le attività…';
      attivita = [];
      aggiorna();
      try {
        var r = await chiedi('/api/garmin/activities?date=' + encodeURIComponent(g));
        if (!r.attivita.length) {
          lista.innerHTML = '<p class="gc-vuoto">Nessuna attività registrata su Garmin ' +
            'il ' + esc(g) + '. Se l\'hai fatta, controlla che l\'orologio abbia ' +
            'sincronizzato con Garmin Connect.</p>';
          aggiorna();
          return;
        }
        attivita = r.attivita;
        lista.innerHTML = attivita.map(riga).join('') +
          (attivita.length > 1
            ? '<p class="gc-aiuto">Puoi spuntarne più di una: quella segnata ' +
              '«questa scheda» completa l\'allenamento in programma, le altre ' +
              'diventano schede nuove già completate.</p>'
            : '');
        lista.querySelectorAll('.gc-sel').forEach(function (c) {
          c.addEventListener('change', aggiorna);
        });
        lista.querySelectorAll('input[name="gcPrim"]').forEach(function (rd) {
          rd.addEventListener('change', aggiorna);
        });
      } catch (err) {
        lista.innerHTML = '<p class="gc-errore">' + esc(err.message) +
          (err.comeSiRisolve ? '<br><small>' + esc(err.comeSiRisolve) + '</small>' : '') +
          '</p>';
      }
      aggiorna();
    }

    function segna(id, testo, classe) {
      var e = lista.querySelector('.gc-att[data-id="' + id + '"] .gc-esito');
      if (e) { e.textContent = testo; e.className = 'gc-esito ' + (classe || ''); }
    }

    /**
     * Importa le attivita' scelte, UNA PER UNA.
     *
     * Ogni chiamata e' atomica sul server, quindi se la terza fallisce le
     * prime due restano fatte: e' lo stesso principio della
     * sincronizzazione del recupero, dove ogni troncone riuscito si
     * tiene. L'alternativa — annullare tutto per un fallimento — farebbe
     * ricominciare da capo un lavoro in gran parte riuscito.
     *
     * E se fallisce la principale si va avanti comunque con le altre: non
     * sono riuscite a entrare in UNA scheda, ma restano attivita' valide
     * da importare, e perderle sarebbe un danno in piu', non in meno.
     */
    async function esegui() {
      var scelte = selezionate();
      if (!scelte.length || inCorso) return;
      var primRadio = lista.querySelector('input[name="gcPrim"]:checked');
      var principale = primRadio ? primRadio.value : scelte[0];

      inCorso = true;
      aggiorna();
      lista.querySelectorAll('.gc-sel, input[name="gcPrim"]')
           .forEach(function (i) { i.disabled = true; });

      var note = ov.querySelector('#gcNote');
      var testoNota = note ? note.value.trim() : '';

      // L'ordine: prima la principale, poi le altre come le elenca Garmin.
      var ordine = [principale].concat(scelte.filter(function (x) { return x !== principale; }));
      var fatte = 0, nuove = 0, errori = [];

      for (var i = 0; i < ordine.length; i++) {
        var id = ordine[i];
        var eraPrincipale = (id === principale);
        segna(id, '…', '');
        try {
          var corpo = eraPrincipale
            ? { planId: planId, activityId: Number(id), note: testoNota }
            // La nota descrive LA sessione in cui e' stata scritta: darla
            // anche alle altre due attribuirebbe a ognuna parole scritte
            // per un'altra.
            : { nuova: true, activityId: Number(id), note: '' };
          var r = await chiedi('/api/garmin/complete', { method: 'POST', body: corpo });
          fatte++;
          if (r.schedaCreata) nuove++;
          var extra = cosaEArrivato(r);
          segna(id, (eraPrincipale ? 'scheda completata' : 'scheda creata') +
                    (extra ? ' · ' + extra : ''), 'gc-esito--ok');
          if (r.nota) errori.push(r.nota);
        } catch (err) {
          segna(id, err.message, 'gc-esito--ko');
          errori.push(err.message);
        }
      }

      inCorso = false;

      if (!fatte) {
        // Niente e' entrato: la finestra resta aperta con i motivi riga
        // per riga, cosi' si vede cosa correggere invece di ricominciare
        // alla cieca.
        lista.querySelectorAll('.gc-sel, input[name="gcPrim"]')
             .forEach(function (i) { i.disabled = false; });
        aggiorna();
        if (window.showToast) {
          window.showToast('Nessuna attività importata. ' + errori.join(' '),
                           'error', 9000);
        }
        return;
      }

      chiudi(ov);
      if (window.showToast) {
        var riuscite = fatte === 1
          ? 'Scheda completata da Garmin.'
          : fatte + ' attività importate' +
            (nuove ? ' (' + nuove + (nuove === 1 ? ' scheda nuova' : ' schede nuove') + ')' : '') +
            '.';
        window.showToast(errori.length ? riuscite + ' ' + errori.join(' ') : riuscite,
                         errori.length ? 'warning' : 'success',
                         errori.length ? 9000 : 5000);
      }
      if (typeof window.dashboardRefresh === 'function') window.dashboardRefresh();
      else window.location.reload();
    }

    conferma.addEventListener('click', esegui);
    var campo = ov.querySelector('#gcGiorno');
    if (campo) campo.addEventListener('change', function () { carica(campo.value); });
    carica(giorno);
  };
})();
