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

  function riga(a) {
    var pezzi = [];
    if (a.durataMin  !== null) pezzi.push(a.durataMin + ' min');
    if (a.distanzaKm !== null) pezzi.push(String(a.distanzaKm).replace('.', ',') + ' km');
    if (a.fcMedia    !== null) pezzi.push('FC ' + a.fcMedia);
    if (a.calorie    !== null) pezzi.push(a.calorie + ' kcal');
    var ora = String(a.inizioLocale || '').slice(11, 16);
    return '<button class="gc-att" data-id="' + esc(a.activityId) + '">' +
             '<span class="gc-ora">' + esc(ora) + '</span>' +
             '<span class="gc-nome">' + esc(a.nome || a.tipo || 'Attività') + '</span>' +
             '<span class="gc-dett">' + esc(pezzi.join(' · ')) + '</span>' +
           '</button>';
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
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add('is-open'); });
    ov.querySelector('#gcAnnulla').addEventListener('click', function () { chiudi(ov); });

    var lista = ov.querySelector('#gcLista');

    async function carica(g) {
      lista.textContent = 'Cerco le attività…';
      try {
        var r = await chiedi('/api/garmin/activities?date=' + encodeURIComponent(g));
        if (!r.attivita.length) {
          lista.innerHTML = '<p class="gc-vuoto">Nessuna attività registrata su Garmin ' +
            'il ' + esc(g) + '. Se l\'hai fatta, controlla che l\'orologio abbia ' +
            'sincronizzato con Garmin Connect.</p>';
          return;
        }
        lista.innerHTML = r.attivita.map(riga).join('');
        lista.querySelectorAll('.gc-att').forEach(function (b) {
          b.addEventListener('click', function () { completa(b.dataset.id, b); });
        });
      } catch (err) {
        lista.innerHTML = '<p class="gc-errore">' + esc(err.message) +
          (err.comeSiRisolve ? '<br><small>' + esc(err.comeSiRisolve) + '</small>' : '') +
          '</p>';
      }
    }

    async function completa(activityId, bottone) {
      lista.querySelectorAll('.gc-att').forEach(function (b) { b.disabled = true; });
      if (bottone) bottone.classList.add('is-loading');
      try {
        var note = ov.querySelector('#gcNote');
        var r = await chiedi('/api/garmin/complete', {
          method: 'POST',
          body: { planId: planId, activityId: Number(activityId),
                  note: note ? note.value.trim() : '' }
        });
        chiudi(ov);
        if (window.showToast) {
          // Cosa e' arrivato lo dice il server: una seduta di pesi non ha
          // traccia, e annunciare una mappa che non c'e' manderebbe a
          // cercarla.
          var pezzi = [];
          if (r.tracciaPunti) pezzi.push('mappa');
          if (r.serieFcPunti) pezzi.push('tracciato cardiaco');
          var riuscito = 'Scheda completata da Garmin' +
            (pezzi.length ? ', con ' + pezzi.join(' e ') + '.' : '.');
          window.showToast(r.nota || riuscito,
                           r.nota ? 'warning' : 'success', r.nota ? 9000 : 5000);
        }
        if (typeof window.dashboardRefresh === 'function') window.dashboardRefresh();
        else window.location.reload();
      } catch (err) {
        lista.querySelectorAll('.gc-att').forEach(function (b) { b.disabled = false; });
        if (bottone) bottone.classList.remove('is-loading');
        if (window.showToast) window.showToast(err.message, 'error', 9000);
      }
    }

    var campo = ov.querySelector('#gcGiorno');
    if (campo) campo.addEventListener('change', function () { carica(campo.value); });
    carica(giorno);
  };
})();
