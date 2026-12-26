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
      e.dettaglio     = dati.dettaglio;
      e.giorniFalliti = dati.giorniFalliti;
      e.stato         = r.status;
      e.chiave        = dati.chiave;
      throw e;
    }
    return dati;
  }

  // Quanto aspettare prima di ritentare un mese. Garmin accetta un centinaio
  // di letture, tre mesi circa, poi per un po' rifiuta: su un anno intero le
  // pause sono la normalita', non un guasto.
  var PAUSE = [60, 60, 120];

  async function conPazienza(periodo, dice) {
    var cambiati = [];
    var pausa = async function (quanti) {
      for (var s = quanti; s > 0; s--) {
        dice('Garmin chiede una pausa, riprendo fra ' + s + ' secondi');
        await new Promise(function (ok) { setTimeout(ok, 1000); });
      }
    };
    for (var i = 0; ; i++) {
      try {
        var r = await chiama(periodo);
        // Cio' che e' arrivato e' gia' scritto: ripetendo non risulterebbe piu'
        // cambiato, quindi i valori sostituiti si tengono da parte.
        cambiati = cambiati.concat(r.cambiati || []);
        if (!r.incompleto || i >= PAUSE.length) { r.cambiati = cambiati; return r; }
        await pausa(PAUSE[i]);
      } catch (e) {
        // Una chiave scaduta, un guasto nostro (500) o una scrittura rifiutata non guariscono aspettando.
        var passa = !e.stato || e.stato === 429 || e.stato > 500;
        if (!passa || e.chiave || e.giorniFalliti || i >= PAUSE.length) throw e;
        await pausa(PAUSE[i]);
      }
    }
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
      righe += '<div class="gr-cambiati"><p><strong>' + totale.cambiati.length +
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

    // I VALORI SCARTATI, e perché. Garmin a volte manda una variabilità
    // a 0 per una notte in cui non è riuscito a misurarla, e il database
    // non accetta zero. Toglierlo in silenzio lascerebbe un buco nel
    // grafico che sembra colpa tua.
    if (totale.scartati && totale.scartati.length) {
      righe += '<div class="gr-scartati"><p><strong>' + totale.scartati.length +
               '</strong> valori non erano utilizzabili e sono stati ignorati ' +
               '(il resto della giornata è stato scritto):</p><ul>';
      totale.scartati.slice(0, 20).forEach(function (s) {
        righe += '<li>' + esc(s.giorno) + ' — ' + esc(s.campo) + ': ' +
                 esc(s.valore) + '</li>';
      });
      righe += '</ul></div>';
    }

    if (totale.senzaRisposta.length) {
      righe += '<div class="gr-scartati"><p>In <strong>' + totale.senzaRisposta.length + '</strong> ' +
               (totale.senzaRisposta.length === 1 ? 'giorno' : 'giorni') + ' Garmin non ha risposto (' +
               esc(totale.senzaRisposta[0]) + (totale.senzaRisposta.length > 1 ? ' → ' + esc(totale.senzaRisposta[totale.senzaRisposta.length - 1]) : '') +
               '). Riscarica quel periodo per completarli.</p></div>';
    }

    // E le giornate che il database ha comunque rifiutato.
    if (totale.giorniFalliti && totale.giorniFalliti.length) {
      righe += '<div class="gr-errore"><p><strong>' + totale.giorniFalliti.length +
               '</strong> giornate non sono state scritte:</p><ul>';
      totale.giorniFalliti.slice(0, 10).forEach(function (g) {
        righe += '<li><strong>' + esc(g.giorno) + '</strong> — ' + esc(g.motivo) + '</li>';
      });
      righe += '</ul></div>';
    }

    box.innerHTML = righe;
    box.hidden = false;
  }

  function mostraErrore(err, fatti) {
    var box = el('garminResult');
    if (!box) return;
    // IL MOTIVO VA MOSTRATO. Il server lo manda da sempre in "dettaglio"
    // — è il messaggio di PostgREST, che nomina il vincolo violato — ma
    // qui non veniva stampato, e a schermo restava solo «il dettaglio è
    // nei log del server». Log che da telefono non si aprono: il 20
    // dicembre è costato una diagnosi che quel testo avrebbe chiuso in
    // cinque secondi.
    box.innerHTML =
      '<div class="gr-errore"><strong>' + esc(err.message) + '</strong>' +
      (err.comeSiRisolve ? '<p>' + esc(err.comeSiRisolve) + '</p>' : '') +
      (Array.isArray(err.giorniFalliti) && err.giorniFalliti.length
        ? '<ul class="gr-falliti">' + err.giorniFalliti.slice(0, 10).map(function (g) {
            return '<li><strong>' + esc(g.giorno) + '</strong> — ' + esc(g.motivo) + '</li>';
          }).join('') + '</ul>'
        : (err.dettaglio ? '<p class="gr-tecnico">' + esc(err.dettaglio) + '</p>' : '')) +
      (fatti ? '<p>' + (fatti === 1 ? 'Un giorno era già stato scritto' : fatti + ' giorni erano già stati scritti') +
               ' prima dell\'errore: non si sono persi.</p>' : '') +
      '</div>';
    box.hidden = false;
  }

  async function sincronizza(da, a) {
    var btn  = el('garminSyncBtn');
    var prog = el('garminProgress');
    var res  = el('garminResult');
    if (res) { res.hidden = true; res.innerHTML = ''; }

    var pezzi = tronconi(da, a);
    var totale = { giorniScritti: 0, conSonno: 0, conHrv: 0, conFc: 0,
                   cambiati: [], scartati: [], giorniFalliti: [], senzaRisposta: [] };
    var zone = null;

    // Tutt'e due: con "Ultimi 7 giorni" ancora acceso partivano due letture insieme.
    var bottoni = [btn, el('garminRecentBtn')].filter(Boolean);
    bottoni.forEach(function (b) { b.disabled = true; });
    if (prog) { prog.hidden = false; }

    try {
      for (var i = 0; i < pezzi.length; i++) {
        var dove = 'Periodo ' + (i + 1) + ' di ' + pezzi.length +
                   ' — ' + pezzi[i].from + ' → ' + pezzi[i].to;
        var dice = function (t) { if (prog) prog.textContent = dove + (t ? '. ' + t : ''); };
        dice('');
        var r = await conPazienza(pezzi[i], dice);
        totale.giorniScritti += r.giorniScritti || 0;
        totale.conSonno      += r.conSonno || 0;
        totale.conHrv        += r.conHrv   || 0;
        totale.conFc         += r.conFc    || 0;
        if (Array.isArray(r.cambiati)) {
          totale.cambiati = totale.cambiati.concat(r.cambiati);
        }
        if (Array.isArray(r.scartati)) {
          totale.scartati = totale.scartati.concat(r.scartati);
        }
        if (Array.isArray(r.giorniFalliti)) {
          totale.giorniFalliti = totale.giorniFalliti.concat(r.giorniFalliti);
        }
        totale.senzaRisposta = totale.senzaRisposta.concat(r.senzaRisposta || []);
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
      bottoni.forEach(function (b) { b.disabled = false; });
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
