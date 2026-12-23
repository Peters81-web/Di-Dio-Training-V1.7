/**
 * profile.js — la pagina Profilo: chi sei, il peso, le zone, l'account
 *
 * I conti stanno in corpo.js. Tre cose che la pagina di prima sbagliava e
 * che qui non si rifanno:
 *  - salvando il profilo si riscriveva anche l'ultimo peso con la data di
 *    oggi, pure se non lo si era toccato: nascevano misure mai prese. E se
 *    quel giorno una misura c'era gia', la nuova falliva in silenzio.
 *    Adesso il peso si registra solo da "Aggiungi una misura";
 *  - se la lettura del profilo falliva, la finestra si apriva VUOTA e
 *    salvando si cancellava tutto;
 *  - la foto scelta si vedeva ma non veniva salvata da nessuna parte.
 */
(function () {
  'use strict';
  var sc = window.supabaseClient, H = window.HrModel, esc = window.escapeHtml;
  var $ = function (id) { return document.getElementById(id); };
  var utente = null, profilo = null, misure = [], obiettivi = [], giorniPeso = 0;
  var conVita = true;      // falso finche' non si esegue la migrazione 011

  var OBIETTIVI = { perdita_peso: 'Perdere peso', aumento_massa: 'Aumentare la massa', forza: 'Più forza',
                    resistenza: 'Più resistenza', flessibilita: 'Flessibilità', salute: 'Salute generale' };
  var ATTREZZI = { nessuna: 'Corpo libero', casa_base: 'Attrezzi base a casa', palestra: 'Palestra completa' };

  function virgola(n) { return (Math.round(n * 10) / 10).toFixed(1).replace('.', ',').replace(/,0$/, ''); }
  function oggi() { return Oggi.iso(new Date()); }
  function data(g) {   // con l'anno solo se non e' questo
    return Oggi.dataLunga(g).replace(/^\S+ /, '') + (g.slice(0, 4) === oggi().slice(0, 4) ? '' : ' ' + g.slice(0, 4));
  }
  function maiuscola(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  // ── Lettura e scrittura del profilo ───────────────────────────

  // Vengono da migrazioni: se una manca si toglie solo quella. Con un
  // ripiego tutto-o-niente si perdevano anche le altre.
  var COLONNE_FC = ['max_heart_rate', 'resting_heart_rate', 'hr_zone_lowers'];

  /** prova(colonne) finche' il database non le conosce tutte. Dice quali ha tolto. */
  async function conRipiego(colonne, prova) {
    var ci = colonne.slice(), via = [];
    for (;;) {
      var r = await prova(ci);
      var manca = r.error && H.isMissingColumnError(r.error) &&
        ci.filter(function (c) { return String(r.error.message).indexOf(c) !== -1; })[0];
      if (!manca) return { data: r.data, error: r.error, via: via };
      console.warn('Profilo: colonna ' + manca + ' assente, eseguire le migrazioni.');
      via.push(manca);
      ci = ci.filter(function (c) { return c !== manca; });
    }
  }

  async function leggi() {
    var r = await Promise.all([
      conRipiego(COLONNE_FC, function (c) {
        return sc.from('profiles').select(['full_name', 'birthdate', 'gender', 'fitness_goals'].concat(c).join(', ')).eq('id', utente.id).maybeSingle();
      }),
      conRipiego(['waist'], function (c) {
        return sc.from('body_measurements').select(['id', 'date', 'weight', 'height', 'body_fat', 'muscle_mass', 'notes'].concat(c).join(', '))
          .eq('user_id', utente.id).order('date', { ascending: false });
      }),
      sc.from('specific_goals').select('description, target_date, completed').eq('user_id', utente.id)
    ]);
    if (r[0].error) throw r[0].error;
    if (r[1].error) throw r[1].error;
    profilo = r[0].data || {};      // nessuna riga: profilo ancora da scrivere, non e' un errore
    misure = r[1].data || [];
    conVita = !r[1].via.length;
    obiettivi = r[2].data || [];    // senza, manca solo il traguardo del girovita
  }

  async function avvia() {
    var s = await sc.auth.getSession();
    if (s.error || !s.data.session) { window.location.href = '/'; return; }
    utente = s.data.session.user;
    collega();
    await aggiorna();
  }

  async function aggiorna() {
    try { await leggi(); } catch (e) {
      console.error('Profilo:', e);
      // Il resto della pagina non si mostra: sembrerebbe un profilo vuoto,
      // e verrebbe voglia di riscriverlo sopra quello vero.
      $('chi').innerHTML = '<p class="vs-testo">Non sono riuscito a leggere il profilo. Ricarica la pagina.</p>';
      $('corpo').hidden = true;
      return;
    }
    $('corpo').hidden = false;
    disegnaChi(); disegnaPeso(); disegnaVita(); disegnaMisure(); disegnaAbitudini(); disegnaAccount();
    await disegnaZone();
  }

  // ── Disegno ───────────────────────────────────────────────────

  function disegnaChi() {
    var kg = Corpo.ultimo(misure, 'weight'), cm = Corpo.ultimo(misure, 'height');
    var anni = Corpo.eta(profilo.birthdate, oggi()), bmi = kg && cm && Corpo.bmi(kg.valore, cm.valore);
    var dati = [];
    if (anni !== null) dati.push([anni, 'anni']);
    if (cm) dati.push([virgola(cm.valore), 'cm']);
    if (kg) dati.push([virgola(kg.valore), 'kg']);
    if (bmi) dati.push([virgola(bmi), 'BMI']);
    $('chi').innerHTML = '<h1 class="vs-titolo vs-titolo--medio">' + esc(profilo.full_name || 'Il tuo profilo') + '</h1>' +
      (dati.length ? '<dl class="vs-dati">' + dati.map(function (d) { return '<div class="vs-dato"><dt>' + d[1] + '</dt><dd>' + d[0] + '</dd></div>'; }).join('') + '</dl>'
        : '<p class="vs-testo">Con età, altezza e peso l’app calcola zone e calorie sui tuoi numeri.</p>') +
      '<button type="button" class="vs-btn vs-btn--linea" data-modifica="editName">Modifica il profilo</button>';
  }

  /** "86,4 kg il 21 dicembre, 1,5 kg in meno del 30 novembre" */
  function adesso(campo, unita) {
    var ora = Corpo.ultimo(misure, campo), d = Corpo.variazione(misure, campo);
    var frasi = [ora.giorno === oggi() ? 'oggi' : 'il ' + data(ora.giorno)];
    if (d) frasi.push(d.di === 0 ? 'come il ' + data(d.da) : virgola(Math.abs(d.di)) + ' ' + unita + ' in ' + (d.di < 0 ? 'meno' : 'più') + ' del ' + data(d.da));
    return '<p class="st-frase"><strong>' + virgola(ora.valore) + ' ' + unita + '</strong> ' + frasi.join(', ') + '</p>';
  }

  function manca(n, unita) { return (n === 1 ? 'Manca 1 ' : 'Mancano ' + virgola(n) + ' ') + unita; }

  /** Una misura nel tempo. qui: le righe da disegnare; nome: per gli id "graficoPeso" e "lettoPeso". */
  function grafico(nome, campo, unita, qui, meta) {
    var v = Corpo.con(misure, campo), si = qui.length > 1, letto = $('letto' + nome);
    $('grafico' + nome).hidden = !si;
    letto.hidden = v.length < 2;
    if (!si) {
      letto.textContent = (qui.length ? 'Una misura sola' : 'Nessuna misura') + ' in questo periodo.';
      return;
    }
    var punti = qui.map(function (r) { return { t: new Date(Corpo.giorno(r) + 'T12:00:00').getTime(), v: Number(r[campo]) }; });
    Punti.disegna($('grafico' + nome), {
      voci: punti, linea: punti, passi: [1, 2, 5, 10, 20, 50], tacca: virgola, etichetta: nome + ' nel tempo',
      traguardo: meta ? { v: meta, testo: 'obiettivo ' + virgola(meta) } : null,
      estremi: [etichettaGiorno(qui[0]), etichettaGiorno(qui[qui.length - 1])],
      leggi: function (i) {
        // L'ultima e' gia' scritta in grande qui sopra.
        if (qui[i] === v[v.length - 1]) { letto.textContent = 'Tocca un punto per leggere le altre misure.'; return; }
        letto.innerHTML = '<strong>' + virgola(qui[i][campo]) + ' ' + unita + '</strong> ' + data(Corpo.giorno(qui[i])) + (qui[i].notes ? ', ' + esc(qui[i].notes) : '');
      }
    });
  }

  function disegnaPeso() {
    var v = Corpo.con(misure, 'weight'), ora = Corpo.ultimo(misure, 'weight');
    var meta = Number((profilo.fitness_goals || {}).target_weight) || null, resta = ora && meta && Math.round((ora.valore - meta) * 10) / 10;
    $('pesoOra').innerHTML = !ora ? '<p class="vs-testo">Nessun peso registrato.</p>' : adesso('weight', 'kg') +
      (meta ? '<p class="vs-testo">' + (resta === 0 ? 'È il tuo obiettivo.' : manca(Math.abs(resta), 'kg') + ' all’obiettivo di ' + virgola(meta) + '.') + '</p>' : '');
    var da = giorniPeso ? Oggi.piu(oggi(), -(giorniPeso - 1)) : '';
    $('periodoPeso').hidden = v.length < 3;       // con due misure non c'e' niente da scegliere
    grafico('Peso', 'weight', 'kg', v.filter(function (r) { return Corpo.giorno(r) >= da; }), meta);
  }

  /** L'obiettivo si giudica sulla media di due settimane, quando c'e'. */
  function disegnaVita() {
    var v = Corpo.con(misure, 'waist'), meta = Corpo.obiettivoVita(obiettivi);
    $('nuovaVita').hidden = $('campoVita').hidden = !conVita;
    if (!v.length) {
      $('graficoGirovita').hidden = $('lettoGirovita').hidden = true;
      $('vitaOra').innerHTML = '<p class="vs-testo">' + (!conVita ? 'Per registrarlo va prima eseguita la migrazione 011 su Supabase.'
        : 'Nessuna misura.' + (meta ? ' L’obiettivo è scendere sotto ' + virgola(meta.cm) + ' cm' + (meta.entro ? ' entro il ' + data(meta.entro) : '') + '.' : '')) + '</p>';
      return;
    }
    var media = Corpo.media2Settimane(misure, 'waist'), vale = media === null ? Number(v[v.length - 1].waist) : media, frase = '';
    if (media !== null) frase = 'Media di 2 settimane: ' + virgola(media) + ' cm. ';
    if (meta) {
      frase += vale < meta.cm ? 'Sei sotto i ' + virgola(meta.cm) + ' cm, il tuo obiettivo.'
        // "Sotto 97": a 97 tondi non ci si e' ancora.
        : vale === meta.cm ? 'Sei a un soffio: l’obiettivo è scendere sotto ' + virgola(meta.cm) + '.'
          : manca(Math.round((vale - meta.cm) * 10) / 10, 'cm') + ' all’obiettivo di ' + virgola(meta.cm) + (meta.entro ? ', entro il ' + data(meta.entro) : '') + '.';
    }
    $('vitaOra').innerHTML = adesso('waist', 'cm') + (frase ? '<p class="vs-testo">' + frase + '</p>' : '');
    grafico('Girovita', 'waist', 'cm', v, meta && meta.cm);
  }

  /** Tutte le righe, qualunque cosa contengano. */
  function disegnaMisure() {
    var righe = Corpo.ordina(misure).reverse();
    $('storico').hidden = !righe.length;
    $('storico').querySelector('summary').textContent = righe.length === 1 ? 'La misura registrata' : 'Tutte le ' + righe.length + ' misure';
    $('wtHistoryList').innerHTML = righe.map(function (r) {
      var altro = [];
      if (r.height > 0) altro.push(virgola(r.height) + ' cm');
      if (r.body_fat > 0) altro.push('grasso ' + virgola(r.body_fat) + '%');
      if (r.muscle_mass > 0) altro.push('muscoli ' + virgola(r.muscle_mass) + ' kg');
      if (r.waist > 0) altro.unshift('girovita ' + virgola(r.waist) + ' cm');
      if (r.weight > 0) altro.unshift(virgola(r.weight) + ' kg');
      var g = data(Corpo.giorno(r));
      return '<li><span><strong>' + esc(maiuscola(altro.shift()) || 'Nota') + '</strong><small>' + esc([g].concat(altro, r.notes || []).join(', ')) + '</small></span>' +
        '<button type="button" class="pr-cambia" data-elimina="' + esc(r.id) + '" aria-label="Elimina la misura del ' + esc(g) + '">Elimina</button></li>';
    }).join('');
  }

  function etichettaGiorno(r) { return data(Corpo.giorno(r)); }

  function voci(id, v) {
    $(id).innerHTML = '<dl class="pr-voci">' + v.map(function (x) {
      return '<div><dt>' + x[0] + '</dt><dd' + (x[1] ? '>' + esc(x[1]) : ' class="pr-vuoto">non indicato') + '</dd></div>';
    }).join('') + '</dl>';
  }

  function disegnaAbitudini() {
    var g = profilo.fitness_goals || {};
    voci('abitudini', [['Obiettivo', OBIETTIVI[g.primary_goal]], ['Livello', maiuscola(g.level)],
      ['Sedute a settimana', g.frequency === '5+' ? '5 o più' : g.frequency], ['Durata', g.duration ? g.duration + ' minuti' : ''],
      ['Attrezzatura', ATTREZZI[g.equipment]]]);
  }

  function disegnaAccount() {
    voci('account', [['Email', utente.email], ['Iscrizione', utente.created_at ? data(Oggi.iso(new Date(utente.created_at))) : '']]);
  }

  /** Le stesse zone che usano Statistiche, Archivio e Oggi: le calcola HrModel. */
  async function disegnaZone() {
    var p = null;
    try { p = await H.loadProfile(sc, utente.id); } catch (e) { console.warn('Zone:', e); }
    if (!p || !(p.maxHr || p.zoneLowers)) {
      $('zone').innerHTML = '<p class="vs-testo">Aggiungi la data di nascita o la FC massima per calcolarle.</p>';
      return;
    }
    var b = H.bounds(p.maxHr, p.restHr, p.zoneLowers);
    var come = p.zoneLowers ? 'I confini li hai copiati da Garmin.'
      : (p.maxIsMeasured ? 'FC massima ' + p.maxHr : 'FC massima ' + p.maxHr + ', stimata dall’età') +
        (p.restHr ? '; a riposo ' + p.restHr + (p.restIsMeasured ? '' : ', dai tuoi risvegli') : '') + '.';
    $('zone').innerHTML = '<div class="pr-zone">' + b.map(function () { return '<i></i>'; }).join('') + b.map(function (z) {
      return '<div><strong>' + (z.n === 5 ? 'da ' + z.lo : z.lo + '–' + (z.hi - 1)) + '</strong>Z' + z.n + '<br>' + esc(z.name) + '</div>';
    }).join('') + '</div><p class="vs-nota">Battiti al minuto. ' + come + '</p>';
  }

  // ── Finestre ──────────────────────────────────────────────────

  var tornaA = null;
  function apri(id, campo) {
    tornaA = document.activeElement;
    errore(id, '');
    $(id).style.display = 'flex';
    document.body.style.overflow = 'hidden';
    var c = $(campo);
    if (c) { c.focus(); c.scrollIntoView({ block: 'center' }); }
  }
  function chiudi() {
    document.querySelectorAll('.modal').forEach(function (m) { m.style.display = 'none'; });
    document.body.style.overflow = '';
    if (tornaA && tornaA.isConnected) tornaA.focus();
  }
  function errore(id, testo) { $(id).querySelector('[data-errore]').textContent = testo; }
  function metti(id, v) { $(id).value = v === null || v === undefined ? '' : v; }
  function numero(id) { var v = parseFloat($(id).value); return isNaN(v) ? null : v; }

  /** Un modulo: un salvataggio alla volta, e l'errore resta nella finestra. */
  function modulo(id, finestra, salva) {
    $(id).addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = this.querySelector('[type="submit"]');
      if (b.disabled) return;
      b.disabled = true;
      errore(finestra, '');
      try {
        var fatto = await salva();
        chiudi();
        window.showToast(fatto.testo, fatto.tipo || 'success');
      } catch (err) {
        console.warn('Profilo:', err);
        errore(finestra, err.message || 'Salvataggio non riuscito.');
      } finally { b.disabled = false; }
    });
  }

  function apriProfilo(campo) {
    var g = profilo.fitness_goals || {}, cm = Corpo.ultimo(misure, 'height');
    metti('editName', profilo.full_name); metti('editBirthDate', profilo.birthdate); metti('editGender', profilo.gender);
    metti('editHeight', cm && cm.valore); metti('editTargetWeight', g.target_weight);
    metti('editMaxHr', profilo.max_heart_rate); metti('editRestHr', profilo.resting_heart_rate);
    metti('editZoneLowers', Array.isArray(profilo.hr_zone_lowers) ? profilo.hr_zone_lowers.join(', ') : '');
    metti('editGoal', g.primary_goal); metti('editLevel', g.level); metti('editFrequency', g.frequency);
    metti('editDuration', g.duration); metti('editEquipment', g.equipment);
    apri('editProfileModal', campo);
  }

  async function salvaProfilo() {
    var z = Corpo.confini($('editZoneLowers').value);
    if (!z.ok) throw new Error('L’inizio delle zone va scritto con 5 numeri crescenti, per esempio 118, 133, 146, 159, 172.');
    var fc = { max_heart_rate: numero('editMaxHr'), resting_heart_rate: numero('editRestHr'), hr_zone_lowers: z.valori };
    // Lo stesso vincolo del database, detto in italiano.
    if (fc.max_heart_rate && fc.resting_heart_rate && fc.max_heart_rate <= fc.resting_heart_rate + 40) {
      throw new Error('La FC massima deve superare quella a riposo di oltre 40 battiti.');
    }
    var riga = {
      id: utente.id, user_id: utente.id,
      full_name: $('editName').value.trim() || null, birthdate: $('editBirthDate').value || null, gender: $('editGender').value || null,
      fitness_goals: Object.assign({}, profilo.fitness_goals, {
        primary_goal: $('editGoal').value, level: $('editLevel').value, frequency: $('editFrequency').value,
        duration: $('editDuration').value, equipment: $('editEquipment').value, target_weight: numero('editTargetWeight') }),
      updated_at: new Date().toISOString()
    };
    var r = await conRipiego(COLONNE_FC, function (ci) {
      var v = Object.assign({}, riga);
      ci.forEach(function (c) { v[c] = fc[c]; });
      return sc.from('profiles').upsert(v);
    });
    if (r.error) throw r.error;

    // L'altezza sta fra le misure: si scrive solo se e' cambiata.
    var cm = numero('editHeight'), prima = Corpo.ultimo(misure, 'height');
    if (cm && (!prima || prima.valore !== cm)) await scriviMisura({ date: oggi(), height: cm });

    await aggiorna();
    var persi = r.via.filter(function (c) { return fc[c] !== null; });
    return persi.length ? { testo: 'Profilo salvato, ma il database non accetta ancora i dati del cuore: vanno eseguite le migrazioni.', tipo: 'warning' }
      : { testo: 'Profilo salvato.' };
  }

  /**
   * Una riga per giorno: se c'e' gia' si aggiornano solo i campi mandati,
   * gli altri restano (ON CONFLICT DO UPDATE tocca le colonne dell'INSERT).
   */
  async function scriviMisura(m) {
    var r = await sc.from('body_measurements').upsert(Object.assign({ user_id: utente.id }, m), { onConflict: 'user_id,date' });
    if (r.error) throw r.error;
  }

  async function salvaMisura() {
    var m = { date: $('wtDate').value }, nota = $('wtNote').value.trim();
    if (m.date > oggi()) throw new Error('Il giorno non può essere nel futuro.');
    [['weight', 'wtWeight'], ['waist', 'wtWaist'], ['body_fat', 'wtBodyFat'], ['muscle_mass', 'wtMuscleMass']].forEach(function (x) {
      var v = numero(x[1]);
      if (v !== null) m[x[0]] = v;
    });
    if (Object.keys(m).length === 1) throw new Error('Scrivi almeno una misura.');
    if (nota) m.notes = nota;
    await scriviMisura(m);
    await aggiorna();
    return { testo: 'Misura salvata.' };
  }

  async function eliminaMisura(id) {
    var ok = await window.showConfirm({ title: 'Eliminare la misura?', message: 'Non si può recuperare.', confirmText: 'Elimina', danger: true });
    if (!ok) return;
    var r = await sc.from('body_measurements').delete().eq('id', id).eq('user_id', utente.id);
    if (r.error) { window.showToast('Errore: ' + r.error.message, 'error'); return; }
    window.showToast('Misura eliminata.', 'success');
    await aggiorna();
  }

  async function salvaPassword() {
    if ($('newPassword').value !== $('confirmPassword').value) throw new Error('Le due password non coincidono.');
    var r = await sc.auth.updateUser({ password: $('newPassword').value });
    if (r.error) throw r.error;
    return { testo: 'Password cambiata.' };
  }

  function collega() {
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-modifica], [data-chiudi], [data-elimina]');
      if (!b) { if (e.target.classList.contains('modal')) chiudi(); return; }
      if (b.dataset.modifica) apriProfilo(b.dataset.modifica);
      else if (b.dataset.elimina) eliminaMisura(b.dataset.elimina);
      else chiudi();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !document.querySelector('.app-confirm-overlay')) chiudi(); });
    [['nuovaMisura', 'wtWeight'], ['nuovaVita', 'wtWaist']].forEach(function (x) {
      $(x[0]).addEventListener('click', function () {
        $('misuraForm').reset();
        metti('wtDate', oggi());
        apri('misuraModal', x[1]);
      });
    });
    $('changePasswordBtn').addEventListener('click', function () { $('changePasswordForm').reset(); apri('changePasswordModal', 'newPassword'); });
    $('periodoPeso').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      giorniPeso = Number(b.dataset.v);
      disegnaPeso();
    });
    $('logoutBtn').addEventListener('click', async function () {
      var r = await sc.auth.signOut();
      if (r && r.error) { window.showToast('Uscita non riuscita: ' + r.error.message, 'error'); return; }
      window.location.href = '/';
    });
    modulo('editProfileForm', 'editProfileModal', salvaProfilo);
    modulo('misuraForm', 'misuraModal', salvaMisura);
    modulo('changePasswordForm', 'changePasswordModal', salvaPassword);
  }

  avvia();
})();
