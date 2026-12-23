/**
 * esporta.js — portarsi via i propri dati, dal Profilo
 *
 * Due file, per due usi:
 *   le sedute in CSV, una riga ciascuna, da aprire con Excel;
 *   la copia completa in JSON, con tutto quello che c'e' nel database.
 *
 * Una copia a meta' e' peggio di nessuna copia, perche' ci si fida: se una
 * lettura fallisce non si scarica niente e si dice quale.
 */
(function (radice) {
  'use strict';
  var Oggi = radice.Oggi || (typeof require === 'function' ? require('./oggi.js') : null);
  var PAGINA = 1000;     // quante righe da' il database al massimo per volta

  // Le tabelle della copia, e come chiamarle se qualcosa va storto.
  var TABELLE = [['profiles', 'il profilo', 'id'], ['workout_plans', 'le schede'], ['completed_workouts', 'le sedute'], ['body_measurements', 'le misure'],
                 ['daily_metrics', 'i dati del risveglio'], ['exercise_sets', 'le serie di palestra'], ['specific_goals', 'gli obiettivi'],
                 ['training_programs', 'i programmi'], ['weekly_summaries', 'i riepiloghi'], ['coach_messages', 'i messaggi con Alex']];
  var ATTIVITA = { running: 'Corsa', gym: 'Palestra', cycling: 'Bici', yoga: 'Yoga', mobility: 'Mobilità', walking: 'Camminata' };

  function due(n) { return String(n).padStart(2, '0'); }

  /**
   * Una casella. Excel in italiano vuole il punto e virgola fra le caselle e
   * la virgola nei decimali. Un testo che comincia con = + - @ verrebbe
   * preso per una formula: l'apostrofo davanti lo tiene testo.
   */
  function casella(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    v = String(v).replace(/\r\n?/g, '\n');
    if (/^\s*[=+\-@]/.test(v)) v = "'" + v;
    return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  var COLONNE = ['Data', 'Ora', 'Attività', 'Nome', 'Minuti', 'Km', 'Passo al km', 'Battito medio', 'Battito massimo', 'Kcal', 'Fatica', 'Temperatura', 'Note'];

  function numero(v) { return v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v); }

  /** Dalla piu' vecchia. v: righe di completed_workouts con la scheda dentro. */
  function csv(v) {
    var righe = v.slice().sort(function (a, b) { return new Date(a.completed_at) - new Date(b.completed_at); }).map(function (c) {
      var p = c.workout_plans || {}, d = new Date(c.completed_at), km = numero(c.distance), min = numero(c.actual_duration), passo = null;
      if (p.activity_type === 'running' && km > 0 && min > 0) {
        var s = Math.round(min * 60 / km);
        passo = Math.floor(s / 60) + ':' + due(s % 60);
      }
      return [due(d.getDate()) + '/' + due(d.getMonth() + 1) + '/' + d.getFullYear(), due(d.getHours()) + ':' + due(d.getMinutes()),
              ATTIVITA[p.activity_type] || p.activity_type, p.name, min, km, passo, numero(c.heart_rate_avg), numero(p.max_heart_rate),
              numero(c.calories_burned), c.perceived_difficulty, numero(p.temperature), c.notes];
    });
    // Il segno iniziale dice a Excel che e' UTF-8: senza, "Mobilità" diventa "MobilitÃ ".
    return '\uFEFF' + [COLONNE].concat(righe).map(function (r) { return r.map(casella).join(';'); }).join('\r\n') + '\r\n';
  }

  /** Tutte le righe, una pagina alla volta: oltre mille il database si ferma senza dirlo. */
  async function tutte(sc, tabella, colonne, chiave, uid) {
    var out = [];
    for (var da = 0; ; da += PAGINA) {
      var r = await sc.from(tabella).select(colonne).eq(chiave, uid).order('id', { ascending: true }).range(da, da + PAGINA - 1);
      if (r.error) throw r.error;
      out = out.concat(r.data || []);
      if ((r.data || []).length < PAGINA) return out;
    }
  }

  async function copia(sc, uid) {
    var H = radice.HrModel, dati = {}, assenti = [];
    var letti = await Promise.all(TABELLE.map(function (t) {
      return tutte(sc, t[0], '*', t[2] || 'user_id', uid).catch(function (e) {
        // Una tabella che non e' mai stata creata non ha dati da perdere.
        if (H && H.isMissingTableError(e)) { assenti.push(t[0]); return []; }
        throw new Error('non sono riuscito a leggere ' + t[1] + '. Riprova.');
      });
    }));
    TABELLE.forEach(function (t, i) { dati[t[0]] = letti[i]; });
    return { app: 'Vortex Stride', creata: new Date().toISOString(), tabelleAssenti: assenti, dati: dati };
  }

  var Esporta = { csv: csv, casella: casella, tutte: tutte, copia: copia, COLONNE: COLONNE };
  if (typeof module !== 'undefined' && module.exports) module.exports = Esporta;
  radice.Esporta = Esporta;
  if (typeof document === 'undefined') return;

  // ── La pagina ─────────────────────────────────────────────────

  function scarica(nome, tipo, testo) {
    var url = URL.createObjectURL(new Blob([testo], { type: tipo })), a = document.createElement('a');
    a.href = url; a.download = 'vortex-stride-' + nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);   // subito, qualche browser perde il file
  }

  function pulsante(id, fai) {
    var b = document.getElementById(id);
    if (!b) return;
    b.addEventListener('click', async function () {
      var esito = document.getElementById('esportaEsito');
      b.disabled = true; esito.textContent = 'Preparo il file…';
      try {
        var sc = radice.supabaseClient, s = (await sc.auth.getSession()).data.session;
        if (!s) throw new Error('sessione scaduta, accedi di nuovo.');
        esito.textContent = await fai(sc, s.user.id, Oggi.iso(new Date()));
      } catch (e) {
        console.error('Esporta:', e);
        esito.textContent = 'Non scaricato: ' + (e.message || 'riprova.');
      } finally { b.disabled = false; }
    });
  }

  pulsante('esportaCsv', async function (sc, uid, oggi) {
    var v = await tutte(sc, 'completed_workouts', '*, workout_plans(*)', 'user_id', uid);
    if (!v.length) return 'Non ci sono ancora sedute da scaricare.';
    scarica('sedute-' + oggi + '.csv', 'text/csv;charset=utf-8', csv(v));
    return v.length === 1 ? 'Scaricata una seduta.' : 'Scaricate ' + v.length + ' sedute.';
  });
  pulsante('esportaJson', async function (sc, uid, oggi) {
    var c = await copia(sc, uid), n = c.dati;
    scarica('copia-' + oggi + '.json', 'application/json', JSON.stringify(c, null, 1));
    return 'Copia scaricata: ' + n.workout_plans.length + ' schede, ' + n.completed_workouts.length + ' sedute, ' + n.daily_metrics.length + ' giorni di risveglio, ' + n.body_measurements.length + ' misure.';
  });
})(typeof window !== 'undefined' ? window : globalThis);
