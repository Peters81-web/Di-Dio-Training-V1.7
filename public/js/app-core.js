/**
 * app-core.js — l'uscita da Oggi, e gli errori imprevisti
 *
 * Fino a dicembre 2026 lo caricavano tutte le pagine e teneva di tutto.
 * Rifatte le pagine, l'unica che lo usa e' Oggi; le finestre le gestisce
 * gia' dashboard.js, e resta questo.
 */
(function () {
  'use strict';

  async function esci() {
    try {
      var r = await window.supabaseClient.auth.signOut();
      if (r && r.error) throw r.error;
      window.location.href = '/';
    } catch (e) {
      console.error('Uscita:', e);
      window.showToast('Uscita non riuscita. Riprova.', 'error');
    }
  }

  window.addEventListener('error', function (e) {
    console.error('Errore globale:', e.error);
    if (!/NetworkError|Failed to fetch/.test(e.message || '') && window.showToast) {
      window.showToast('Si è verificato un errore imprevisto', 'error');
    }
  });

  document.addEventListener('DOMContentLoaded', function () {
    var b = document.getElementById('logoutBtn');
    if (b) b.addEventListener('click', esci);
  });
})();
