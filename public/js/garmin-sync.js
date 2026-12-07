/**
 * garmin-sync.js — il pulsante "Sincronizza" del Profilo
 *
 * PERCHE' IL CLIENT SPEZZA IL PERIODO
 * Sonno e variabilita' si leggono per intervallo, ma la frequenza a
 * riposo ha solo un endpoint per singolo giorno. Recuperare lo storico
 * dal 5 luglio significa circa centocinquanta chiamate: in una richiesta
 * sola scadrebbero su Vercel, e si perderebbe tutto il lavoro fatto fino
 * a quel punto.
 *
 * Quindi il periodo si divide in tronconi da un mese e si chiama piu'
 * volte. Ogni troncone che riesce e' guadagnato: se il quarto fallisce,
 * i primi tre restano scritti e si riprende da li'.
 *
 * COSA SI VEDE A SCHERMO
 * L'avanzamento, mentre va, e alla fine due cose distinte: quanti giorni
 * sono stati scritti e QUALI VALORI SONO CAMBIATI rispetto a quelli
 * inseriti a mano. La seconda e' la ragione per cui questo pannello
 * esiste invece di un semplice avviso: sostituire un dato con un altro
 * di provenienza diversa senza dirlo e' indistinguibile da una perdita.
 */
(function () {
  'use strict';

  // Deve combaciare con GARMIN_SYNC_MAX_GIORNI del server: tronconi piu'
  // lunghi verrebbero rifiutati con un 400.
  var GIORNI_PER_TRONCONE = 31;

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return (typeof window.escapeHtml === 'function')
      ? window.escapeHtml(String(s == null ? '' : s))
      : String(s == null ? '' : s);
  }
  function iso(d) {
    return d.getFullYear() + '-' +
           String(d.getMonth() + 1).padStart(2, '0') + '-' +
           String(d.getDate()).padStart(2, '0');
  }

  /** Spezza [da, a] in tronconi di al massimo un mese. */
  function tronconi(da, a) {
    var out = [];
    var inizio = new Date(da + 'T12:00:00');
    var fine   = new Date(a  + 'T12:00:00');
    while (inizio <= fine) {
      var ultimo = new Date(inizio.getTime() + (GIORNI_PER_TRONCONE - 1) * 86400000);
      if (ultimo > fine) ultimo = fine;
      out.push({ from: iso(inizio), to: iso(ultimo) });
      inizio = new Date(ultimo.getTime() + 86400000);
    }
    return out;
  }

  async function chiama(periodo) {
    var sc = window.supabaseClient;
    var sessione = await sc.auth.getSession();
    var token = sessione && sessione.data && sessione.data.session
      ? sessione.data.session.access_token : null;
    if (!token) throw new Error('Sessione scaduta: effettua di nuovo il login.');

    var r = await fetch('/api/garmin/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json',
                 'Authorization': 'Bearer ' + token },
      body: JSON.stringify(periodo)
    });
    var dati = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      // Il server distingue "chiave scaduta" da "migrazione mancante" da
      // "errore generico", e spiega come si risolve. Quel testo e' la
      // cosa piu' utile che ci sia: si mostra, non si riassume.
      var e = new Error(dati.error || ('HTTP ' + r.status));
      e.comeSiRisolve = dati.comeSiRisolve;
      throw e;
    }
    return dati;
  }

  function mostraEsito(totale, zone) {
    var box = el('garminResult');
    if (!box) return;

    var righe = '';
    righe += '<div class="gr-riga"><strong>' + totale.giorniScritti +
             '</strong> giorni scritti</div>';
    righe += '<div class="gr-dettaglio">' +
             totale.conSonno + ' col sonno · ' +
             totale.conHrv   + ' con la variabilità · ' +
             totale.conFc    + ' con la FC a riposo</div>';

    if (zone && zone.confini) {
      righe += '<div class="gr-riga gr-zone">Zone cardio da Garmin — max ' +
               esc(zone.fcMax) + ', confini ' +
               zone.confini.map(function (c) { return esc(c); }).join(' · ') +
               '</div>';
    }

    // I VALORI CAMBIATI, uno per uno.
    if (totale.cambiati.length) {
      righe += '<div class="gr-cambiati"><p><i class="fas fa-triangle-exclamation" ' +
               'aria-hidden="true"></i> <strong>' + totale.cambiati.length +
               '</strong> valori che avevi inserito a mano sono stati sostituiti ' +
               'da quelli di Garmin:</p><ul>';
      totale.cambiati.slice(0, 40).forEach(function (c) {
        righe += '<li>' + esc(c.giorno) + ' — ' + esc(c.campo) + ': ' +
                 esc(c.prima) + ' → <strong>' + esc(c.dopo) + '</strong></li>';
      });
      if (totale.cambiati.length > 40) {
        righe += '<li>… e altri ' + (totale.cambiati.length - 40) + '</li>';
      }
      righe += '</ul></div>';
    } else {
      righe += '<div class="gr-dettaglio">Nessun valore inserito a mano è stato ' +
               'sostituito.</div>';
    }

    box.innerHTML = righe;
    box.hidden = false;
  }

  function mostraErrore(err, fatti) {
    var box = el('garminResult');
    if (!box) return;
    box.innerHTML =
      '<div class="gr-errore"><strong>' + esc(err.message) + '</strong>' +
      (err.comeSiRisolve ? '<p>' + esc(err.comeSiRisolve) + '</p>' : '') +
      (fatti ? '<p>I primi ' + fatti + ' periodi erano già stati scritti: ' +
               'non si sono persi.</p>' : '') +
      '</div>';
    box.hidden = false;
  }

  async function sincronizza(da, a) {
    var btn  = el('garminSyncBtn');
    var prog = el('garminProgress');
    var res  = el('garminResult');
    if (res) { res.hidden = true; res.innerHTML = ''; }

    var pezzi = tronconi(da, a);
    var totale = { giorniScritti: 0, conSonno: 0, conHrv: 0, conFc: 0, cambiati: [] };
    var zone = null;

    if (btn) { btn.disabled = true; }
    if (prog) { prog.hidden = false; }

    try {
      for (var i = 0; i < pezzi.length; i++) {
        if (prog) {
          prog.textContent = 'Periodo ' + (i + 1) + ' di ' + pezzi.length +
                             ' — ' + pezzi[i].from + ' → ' + pezzi[i].to;
        }
        var r = await chiama(pezzi[i]);
        totale.giorniScritti += r.giorniScritti || 0;
        totale.conSonno      += r.conSonno || 0;
        totale.conHrv        += r.conHrv   || 0;
        totale.conFc         += r.conFc    || 0;
        if (Array.isArray(r.cambiati)) {
          totale.cambiati = totale.cambiati.concat(r.cambiati);
        }
        if (r.zone) zone = r.zone;
      }
      mostraEsito(totale, zone);
      if (window.showToast) {
        window.showToast('Sincronizzazione completata: ' + totale.giorniScritti +
                         ' giorni.', 'success', 6000);
      }
    } catch (err) {
      console.warn('Garmin sync:', err);
      mostraErrore(err, totale.giorniScritti ? totale.giorniScritti : 0);
      if (window.showToast) window.showToast(err.message, 'error', 8000);
    } finally {
      if (btn) btn.disabled = false;
      if (prog) prog.hidden = true;
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = el('garminSyncBtn');
    if (!btn) return;

    var campoDa = el('garminFrom');
    var campoA  = el('garminTo');
    var oggi = new Date();
    // Predefinito: l'ultima settimana. Il recupero dello storico si fa
    // una volta sola e merita una scelta consapevole, non un valore che
    // parte da mesi fa senza che nessuno l'abbia chiesto.
    if (campoA  && !campoA.value)  campoA.value  = iso(oggi);
    if (campoDa && !campoDa.value) {
      campoDa.value = iso(new Date(oggi.getTime() - 7 * 86400000));
    }

    btn.addEventListener('click', function () {
      var da = campoDa ? campoDa.value : '';
      var a  = campoA  ? campoA.value  : '';
      if (!da || !a || da > a) {
        if (window.showToast) window.showToast('Intervallo non valido.', 'warning');
        return;
      }
      sincronizza(da, a);
    });

    var recenti = el('garminRecentBtn');
    if (recenti) {
      recenti.addEventListener('click', function () {
        var fine = new Date();
        var inizio = new Date(fine.getTime() - 7 * 86400000);
        if (campoDa) campoDa.value = iso(inizio);
        if (campoA)  campoA.value  = iso(fine);
        sincronizza(iso(inizio), iso(fine));
      });
    }
  });

  // Esportate per i controlli in Node.
  window.GarminSync = { _tronconi: tronconi, _iso: iso,
                        _GIORNI_PER_TRONCONE: GIORNI_PER_TRONCONE };
})();
