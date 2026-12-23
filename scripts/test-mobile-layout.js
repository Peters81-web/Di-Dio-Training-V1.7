#!/usr/bin/env node
/**
 * test-mobile-layout.js
 *
 * Verifica che la dashboard non scorra di lato su uno schermo di telefono.
 *
 * PERCHE' ESISTE
 * Il 13 dicembre la striscia dei giorni della settimana rendeva la
 * pagina larga 530px a QUALUNQUE larghezza di viewport. Su un telefono
 * da 360 non scorreva la striscia: scorreva tutta la pagina, e titoli,
 * pulsanti e riquadri finivano fuori a sinistra. Non c'era niente di
 * rotto da vedere in un test di logica — il calcolo era giusto, il
 * numero era giusto, era la pagina a essere piu' larga dello schermo.
 *
 * LA CAUSA, perche' e' il genere di cosa che si rifa':
 *   grid-template-columns: repeat(7, 1fr)
 * "1fr" vale "minmax(auto, 1fr)", e quel minimo "auto" impedisce alla
 * colonna di stringersi sotto il suo contenuto. Col badge delle calorie
 * in white-space:nowrap il minimo era fisso, e le celle traboccavano
 * dalla griglia. Serve minmax(0, 1fr).
 *
 * COSA CONTROLLA
 * Apre la pagina vera, con tutti i suoi script e un database finto, a
 * quattro larghezze di telefono e col contenuto piu' largo che puo'
 * capitare, e pretende che non scorra di lato e che niente sporga. Prima
 * di tutto che si sia disegnata: un controllo che passa perche' non c'e'
 * niente in pagina non controlla niente.
 *
 * SI SALTA DA SOLO dove Playwright non e' installato: e' un test di
 * geometria, non di logica, e non deve impedire di eseguire gli altri.
 *
 * Uso:  node scripts/test-mobile-layout.js
 */
'use strict';

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) {
  console.log('\n  --   Playwright non installato: controllo del layout saltato.');
  console.log('       (npm i -D playwright, poi di nuovo)\n');
  process.exit(0);
}

const Finto = require('./finto-supabase.js');
const LARGHEZZE = [320, 360, 390, 414];

let pass = 0, fail = 0;
function checkTrue(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { fail++; console.error('  FAIL ' + name + (detail ? '\n       ' + detail : '')); }
}

(async function () {
  const server = await Finto.servi();
  const porta  = server.address().port;
  const browser = await chromium.launch();

  // Il caso piu' largo che puo' capitare: titolo lungo, numeri a quattro
  // cifre, tutto aperto.
  const largo = d => {
    d.workout_plans[2].name = '23 Dicembre – Potenziamento propriocettivo e pliometria';
    d.completed_workouts[0].calories_burned = 11054;
    d.completed_workouts[0].actual_duration = 754;
    d.workout_plans.push(Object.assign({}, d.workout_plans[3], { id: 'm1', source: 'manual' }));
  };
  const misura = () => {
    const d = document.documentElement, limite = d.clientWidth, fuori = [];
    document.querySelectorAll('body *').forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).position === 'fixed') return;
      if (Math.round(r.right - limite) > 1) fuori.push(el.tagName.toLowerCase() + '.' +
        String(el.className).trim().split(/\s+/)[0] + ' (+' + Math.round(r.right - limite) + 'px)');
    });
    return { pagina: d.scrollWidth, viewport: limite, fuori: fuori.slice(0, 4),
             giorni: document.querySelectorAll('.og-giorno').length,
             schede: document.querySelectorAll('.vs-scheda').length };
  };

  await Promise.all(LARGHEZZE.map(async w => {
    const page = await Finto.apri(browser, porta, 'dashboard.html',
      { cambia: largo, pagina: { viewport: { width: w, height: 900 } } });
    await page.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; }));
    const m = await page.evaluate(misura), q = 'Oggi a ' + w + 'px: ';
    checkTrue(q + 'la pagina si e disegnata', m.giorni === 7 && m.schede >= 4 && !page.errori.length,
              m.giorni + ' giorni, ' + m.schede + ' schede ' + page.errori.join('; '));
    checkTrue(q + 'non scorre di lato', m.pagina <= m.viewport, 'pagina ' + m.pagina);
    checkTrue(q + 'niente sporge a destra', m.fuori.length === 0, m.fuori.join(', '));
    await page.close();
  }));

  await Promise.all(LARGHEZZE.map(async w => {
    const page = await Finto.apri(browser, porta, 'archivio.html',
      { cambia: Finto.archivioPieno, pagina: { viewport: { width: w, height: 900 } } });
    const q = 'Archivio a ' + w + 'px: ', m = await page.evaluate(misura);
    checkTrue(q + 'si e disegnato', !page.errori.length &&
      await page.evaluate(() => document.querySelectorAll('.ar-giorno').length) === 31, page.errori.join('; '));
    checkTrue(q + 'non scorre di lato', m.pagina <= m.viewport, 'pagina ' + m.pagina);
    checkTrue(q + 'niente sporge a destra', m.fuori.length === 0, m.fuori.join(', '));
    // Il mese dal nome piu' lungo, e la finestra del giorno.
    for (let i = 0; i < 3; i++) await page.click('#arcPrev');
    const t = await page.evaluate(() => { const r = document.createRange();
      r.selectNodeContents(document.getElementById('arcMonthLabel')); return r.getBoundingClientRect().right; });
    checkTrue(q + '"Settembre" sta sulla riga', t <= w, Math.round(t) + 'px');
    await page.click('#arcToday');
    await page.evaluate(() => window.arcOpenDay('2026-12-09'));
    const d = await page.evaluate(() => { const c = document.querySelector('#arcDetailCard .modal-content'); return c.scrollWidth - c.clientWidth; });
    checkTrue(q + 'il giorno non scorre di lato', d <= 0, d + 'px di troppo');
    await page.close();
  }));

  // ── Statistiche, con cinque mesi di storia ──────────────────────
  // I grafici sono la parte che esce per prima: si provano tutti i periodi,
  // con ogni misura.
  console.log('\n— statistiche piene, per larghezza di schermo —');
  await Promise.all([320, 360, 390, 414].map(async w => {
    const page = await Finto.apri(browser, porta, 'stats.html', { cambia: Finto.storiaPiena, pagina: { viewport: { width: w, height: 900 } } });
    const guai = [];
    for (const g of ['7', '30', '90', '0']) {
      await page.click('#periodo [data-v="' + g + '"]');
      for (const m of ['km', 'min', 'kcal']) {
        await page.click('#misura [data-v="' + m + '"]');
        guai.push(...await page.evaluate(dove => {
          const v = [], larga = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          if (larga > 0) v.push(dove + ' pagina +' + larga);
          document.querySelectorAll('.vs-scelta button').forEach(b => {
            // Il gruppo nasconde cio' che sporge: si guarda il bordo del gruppo, non del pulsante.
            const g = b.parentNode.getBoundingClientRect();
            if (b.offsetParent && (b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > g.right + 1)) v.push(dove + ' tagliato ' + b.textContent);
          });
          const e = [...document.querySelectorAll('.st-asse')].filter(x => x.textContent).map(x => {
            const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect(); });
          for (let i = 1; i < e.length; i++) if (e[i].left < e[i - 1].right) v.push(dove + ' date sovrapposte');
          return v;
        }, g + '/' + m));
      }
    }
    checkTrue(w + 'px: niente esce, si taglia o si sovrappone', guai.length === 0, guai.slice(0, 4).join('; '));
    await page.close();
  }));

  // ── Le altre pagine, a 360px ────────────────────────────────────
  // Qui si guarda solo l'impalcatura: senza dati veri il contenuto
  // dinamico non c'e', quindi un riquadro che esce SOLO da pieno non
  // verrebbe visto. Non e' una rete completa, e va detto; ma il
  // riquadro dei pesi del profilo usciva gia' da vuoto, di 11px, e
  // quello si vede.
  const ALTRE = ['profile.html', 'archivio.html', 'stats.html',
                 'workout.html', 'planner.html', 'stile.html'];
  console.log('\n— le altre pagine, a 360px (sola impalcatura) —');
  for (const nome of ALTRE) {
    const page = await browser.newPage({ viewport: { width: 360, height: 900 } });
    await page.route('**/*', r =>
      r.request().url().indexOf('127.0.0.1') !== -1 ? r.continue() : r.abort());
    await page.goto('http://127.0.0.1:' + porta + '/html/' + nome,
                    { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(250);
    const m = await page.evaluate(() => {
      const d = document.documentElement, limite = d.clientWidth, fuori = [];
      document.querySelectorAll('body *').forEach(el => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        if (getComputedStyle(el).position === 'fixed') return;
        if (Math.round(r.right - limite) > 1) {
          fuori.push(el.tagName.toLowerCase() + '.' +
                     String(el.className).trim().split(/\s+/)[0] +
                     ' (+' + Math.round(r.right - limite) + 'px)');
        }
      });
      return { pagina: d.scrollWidth, viewport: limite, fuori: fuori.slice(0, 3),
               corpo: document.body.children.length };
    });
    checkTrue(nome + ' si carica', m.corpo > 0, m.corpo + ' elementi');
    checkTrue(nome + ' non scorre di lato', m.pagina <= m.viewport,
              'pagina ' + m.pagina + ' / schermo ' + m.viewport +
              (m.fuori.length ? ' — ' + m.fuori.join(', ') : ''));
    await page.close();
  }

  await browser.close();
  server.close();

  console.log('\n' + (fail === 0
    ? '  Tutti i ' + pass + ' controlli del layout su telefono superati.'
    : '  ' + fail + ' FALLITI su ' + (pass + fail) + '.'));
  process.exit(fail === 0 ? 0 : 1);
})();
