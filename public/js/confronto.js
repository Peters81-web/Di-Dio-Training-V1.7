/**
 * confronto.js — quali attivita' di Garmin mancano nell'archivio
 *
 * Le sedute gia' qui sono arrivate per tre strade (dal file, da Garmin,
 * scritte a mano) e solo le ultime portano l'id di Garmin. Per le altre si
 * guarda l'ora d'inizio, che il file riporta al minuto. Nel dubbio NON si
 * aggiunge: una seduta doppia falsa ogni totale, una mancante si vede.
 *
 * Non tocca la pagina e non legge il database, percio' si prova in Node.
 */
(function (radice) {
  'use strict';
  var Oggi = radice.Oggi || (typeof require === 'function' ? require('./oggi.js') : null);

  function minuti(a, b) { return Math.abs(new Date(a) - new Date(b)) / 60000; }
  function n(v) { v = Number(v); return v > 0 ? v : null; }

  /** Stessa durata e stessa distanza, con l'arrotondamento di chi le scrive a mano. */
  function stessaMisura(a, s) {
    var d1 = n(a.durataMin), d2 = n(s.actual_duration), k1 = n(a.distanzaKm), k2 = n(s.distance);
    if (!d1 || !d2 || Math.abs(d1 - d2) > Math.max(1, d1 * .05)) return false;
    return k1 && k2 ? Math.abs(k1 - k2) <= Math.max(.15, k1 * .04) : !k1 && !k2;
  }

  /**
   * L'attivita' e' gia' DENTRO la seduta? Fino a dicembre, completando una
   * scheda con piu' file (riscaldamento, ripetute, defaticamento) se ne
   * faceva una seduta sola, con l'ora della prima parte e i totali di tutte.
   * Le altre parti non hanno una seduta loro, e sembrano mancare.
   *
   * Lo dice il tracciato del battito, che tiene i tempi veri: se ha misure
   * per almeno meta' di quei minuti, quei minuti ci sono gia'. Vale anche
   * quando fra una parte e l'altra passano ore. Senza tracciato restano
   * l'ora d'inizio e la durata.
   */
  function dentroA(a, s) {
    var da = (new Date(a.quando) - new Date(s.completed_at)) / 1000, dura = (a.durataMin || 0) * 60, t = s.tracciato;
    if (da < 0 || !dura) return false;
    if (typeof t === 'string') { try { t = JSON.parse(t); } catch (e) { t = null; } }
    if (Array.isArray(t) && t.length > 1) {
      var qui = t.filter(function (x) { return x[0] >= da && x[0] <= da + dura; });
      return qui.length > 1 && qui[qui.length - 1][0] - qui[0][0] >= dura / 2;
    }
    return da + dura <= ((Number(s.actual_duration) || 0) + 3) * 60;
  }

  /**
   * attivita: da /api/garmin/elenco. sedute: completed_workouts con la scheda.
   * tracciato: il battito di quelle senza id, se c'e'.
   * { gia, nuove, dubbie: [{ a, perche }], doppie: [seduta] }
   * Ogni seduta vale per un'attivita' sola: prima gli id, poi le ore uguali,
   * poi le misure uguali nello stesso giorno. Fatte in un altro ordine, una
   * corrispondenza debole potrebbe prendersi la seduta di una sicura.
   */
  function confronta(attivita, sedute) {
    var libere = sedute.slice(), resto = attivita.slice(), gia = 0;
    var scheda = function (s) { return s.workout_plans || {}; };
    function passata(uguale) {
      resto = resto.filter(function (a) {
        var i = libere.findIndex(function (s) { return uguale(a, s); });
        if (i === -1) return true;
        libere.splice(i, 1); gia++;
        return false;
      });
    }
    var senzaId = function (s) { return !scheda(s).garmin_activity_id; };
    passata(function (a, s) { return Number(scheda(s).garmin_activity_id) === Number(a.activityId); });
    passata(function (a, s) { return senzaId(s) && minuti(a.quando, s.completed_at) <= 3; });
    // Una seduta puo' contenerne tante, e contarne gia' una: non si consuma.
    resto = resto.filter(function (a) {
      var si = sedute.some(function (s) { return senzaId(s) && dentroA(a, s); });
      if (si) gia++;
      return !si;
    });
    passata(function (a, s) { return senzaId(s) && Oggi.iso(new Date(s.completed_at)) === a.giorno && stessaMisura(a, s); });

    var nuove = [], dubbie = [];
    resto.forEach(function (a) {
      var vicina = libere.filter(function (s) { return senzaId(s) && Oggi.iso(new Date(s.completed_at)) === a.giorno && scheda(s).activity_type === a.tipoApp; })[0];
      if (vicina) dubbie.push({ a: a, perche: 'quel giorno c’è già «' + Oggi.titolo(scheda(vicina)).titolo + '»' });
      else if (!(a.durataMin >= 2)) dubbie.push({ a: a, perche: 'dura meno di due minuti' });
      else nuove.push(a);
    });

    var visti = {}, doppie = sedute.filter(function (s) {
      var k = String(s.completed_at).slice(0, 16) + '|' + s.actual_duration + '|' + s.distance;
      return visti[k] ? true : (visti[k] = true, false);
    });
    return { gia: gia, nuove: nuove, dubbie: dubbie, doppie: doppie };
  }

  function dentro(v, a, b) { return typeof v === 'number' && v >= a && v <= b ? v : null; }

  /**
   * Le due righe da scrivere. I valori fuori dai limiti del database si
   * lasciano vuoti: uno solo farebbe rifiutare tutto il gruppo.
   */
  function righe(a, id, utente) {
    var scheda = {
      id: id, user_id: utente, source: 'garmin', name: String(a.nome || 'Attività').slice(0, 110),
      objective: 'Attività importata da Garmin', main_phase: a.riassunto || 'Importata da Garmin.',
      activity_type: a.tipoApp, difficulty: 'intermedio', status: 'completato', completed: true, completed_at: a.quando,
      scheduled_date: a.giorno, total_duration: a.durataMin, garmin_activity_id: a.activityId,
      average_heart_rate: dentro(a.fcMedia, 40, 240), max_heart_rate: dentro(a.fcMax, 30, 250), temperature: dentro(a.temperatura, -60, 60),
      garmin_zone_seconds: a.zoneSecondi || null, garmin_training_load: dentro(a.carico, 0, 2000)
    };
    return { scheda: scheda, seduta: { user_id: utente, workout_id: id, completed_at: a.quando, actual_duration: a.durataMin,
      distance: a.distanzaKm, calories_burned: a.calorie, heart_rate_avg: scheda.average_heart_rate } };
  }

  var Confronto = { confronta: confronta, righe: righe };
  if (typeof module !== 'undefined' && module.exports) module.exports = Confronto;
  radice.Confronto = Confronto;
})(typeof window !== 'undefined' ? window : globalThis);
