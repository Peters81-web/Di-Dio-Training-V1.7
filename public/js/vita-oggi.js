/**
 * vita-oggi.js — il girovita una volta a settimana, su Oggi
 *
 * L'obiettivo si giudica sulla media di due settimane: senza una misura a
 * settimana la media non esiste. Compare il lunedi' e resta finche' non si
 * segna o si salta; quando tocca lo decide Corpo.toccaVita. Si scrive qui,
 * senza passare dal Profilo: un promemoria che manda altrove si rimanda.
 *
 * Senza un obiettivo sul girovita, o senza la migrazione 011, non c'e'.
 */
(function () {
  'use strict';
  var casa = document.getElementById('vitaOggi'), sc = window.supabaseClient, SALTATA = 'vitaSaltata';
  if (!casa || !sc) return;
  var oggi = function () { return Oggi.iso(new Date()); };
  var cm = function (n) { return String(Math.round(n * 10) / 10).replace('.', ',') + '\u00A0cm'; };

  // La memoria del telefono puo' mancare (finestra privata): allora si richiede.
  function saltata() { try { return localStorage.getItem(SALTATA); } catch (e) { return null; } }
  function salta(lun) { try { localStorage.setItem(SALTATA, lun); } catch (e) { /* si richiedera' */ } }

  function chiedi(utente, ultima, meta, lun) {
    casa.innerHTML = '<h2 class="vs-sezione" id="vitaTitolo">Il girovita di questa settimana</h2>' +
      '<p class="vs-testo">' + (ultima ? 'L’ultimo è ' + cm(ultima.valore) + ', ' + Oggi.dataLunga(ultima.giorno).toLowerCase() + '. ' : '') +
      'L’obiettivo è scendere sotto ' + cm(meta.cm) + '.</p>' +
      '<form class="og-vita" novalidate><input type="text" inputmode="decimal" autocomplete="off" class="form-control" id="vitaCm" aria-labelledby="vitaTitolo" aria-describedby="vitaCome" placeholder="cm">' +
      '<button type="submit" class="vs-btn vs-btn--navy">Segna</button></form>' +
      '<p class="vs-nota" id="vitaCome" aria-live="polite">All’ombelico, al mattino a digiuno, col metro non stretto.</p>' +
      '<button type="button" class="og-testuale" id="vitaSalta">Questa settimana no</button>';
    casa.hidden = false;
    casa.querySelector('#vitaSalta').addEventListener('click', function () { salta(lun); casa.hidden = true; });
    casa.querySelector('form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = this.querySelector('button'), dice = casa.querySelector('#vitaCome'), campo = casa.querySelector('#vitaCm');
      var v = Number(campo.value.trim().replace(',', '.'));
      if (!(v >= 40 && v <= 200)) { dice.textContent = 'Scrivi i centimetri, per esempio 98,5.'; campo.focus(); return; }
      b.disabled = true;
      // Se oggi c'e' gia' una riga (il peso) si aggiunge solo il girovita.
      var giorno = oggi(), r = await sc.from('body_measurements').upsert({ user_id: utente, date: giorno, waist: Math.round(v * 10) / 10 }, { onConflict: 'user_id,date' });
      if (r.error) {
        console.error('Girovita:', r.error);
        b.disabled = false; dice.textContent = 'Non salvato. Riprova.';
        return;
      }
      var d = ultima ? Math.round((v - ultima.valore) * 10) / 10 : null;
      casa.innerHTML = '<h2 class="vs-sezione" tabindex="-1">Girovita: ' + cm(v) + '</h2><p class="vs-testo">' +
        (d === null ? 'La prima misura è segnata.' : d === 0 ? 'Come l’ultima volta.' : cm(Math.abs(d)) + ' in ' + (d < 0 ? 'meno' : 'più') + ' dell’ultima volta.') +
        (v < meta.cm ? ' Sei sotto l’obiettivo.' : ' All’obiettivo mancano ' + cm(Math.max(0.1, v - meta.cm)) + '.') +
        ' <a class="vs-link" href="/profile">Vedi l’andamento</a></p>';
      casa.querySelector('h2').focus();
    });
  }

  (async function () {
    var s = await sc.auth.getSession(), u = s.data && s.data.session && s.data.session.user.id;
    if (!u) return;
    var r = await Promise.all([
      sc.from('body_measurements').select('date, waist').eq('user_id', u).not('waist', 'is', null).order('date', { ascending: false }).limit(1),
      sc.from('specific_goals').select('description, target_date, completed').eq('user_id', u)
    ]);
    if (r[0].error && window.HrModel.isMissingColumnError(r[0].error)) return;
    if (r[0].error || r[1].error) throw r[0].error || r[1].error;
    var meta = Corpo.obiettivoVita(r[1].data), lun = Corpo.toccaVita(r[0].data, meta, oggi());
    if (lun && saltata() !== lun) chiedi(u, Corpo.ultimo(r[0].data, 'waist'), meta, lun);
  })().catch(function (e) { console.warn('Girovita:', e); });   // e' un promemoria: se non si legge, Oggi resta com'e'
})();
