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
 * Apre la pagina vera a quattro larghezze di telefono, ci disegna
 * dentro la striscia con la funzione VERA, e pretende due cose:
 *   1. la pagina non e' piu' larga del viewport;
 *   2. nessun elemento sporge dal bordo destro.
 * E prima di tutto che la striscia ci sia davvero: un controllo che
 * passa perche' non ha disegnato niente non controlla niente.
 *
 * SI SALTA DA SOLO dove Playwright non e' installato: e' un test di
 * geometria, non di logica, e non deve impedire di eseguire gli altri.
 *
 * Uso:  node scripts/test-mobile-layout.js
 */
'use strict';
const fs   = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) {
  console.log('\n  --   Playwright non installato: controllo del layout saltato.');
  console.log('       (npm i -D playwright, poi di nuovo)\n');
  process.exit(0);
}

const RADICE = path.join(__dirname, '..', 'public');
const LARGHEZZE = [320, 360, 390, 414];

let pass = 0, fail = 0;
function checkTrue(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { fail++; console.error('  FAIL ' + name + (detail ? '\n       ' + detail : '')); }
}

function bodyOf(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i === -1) return '';
  let j = src.indexOf('{', i), d = 0;
  for (; j < src.length; j++) {
    if (src[j] === '{') d++;
    else if (src[j] === '}' && --d === 0) return src.slice(i, j + 1);
  }
  return '';
}

const TIPI = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function servi() {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      const p = path.join(RADICE, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(RADICE)) { res.writeHead(403).end(); return; }
      fs.readFile(p, (e, b) => {
        if (e) { res.writeHead(404).end(); return; }
        res.writeHead(200, { 'Content-Type': TIPI[path.extname(p)] || 'application/octet-stream' });
        res.end(b);
      });
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

(async function () {
  const sorgente = fs.readFileSync(path.join(RADICE, 'js', 'fase1-features.js'), 'utf8');
  const disegna  = bodyOf(sorgente, 'renderWeeklyCalendar');
  checkTrue('la funzione che disegna la striscia si trova', !!disegna,
            'se cambia nome, questo test smette di provare quello che crede');
  if (!disegna) process.exit(1);

  const server = await servi();
  const porta  = server.address().port;
  const browser = await chromium.launch();

  for (const w of LARGHEZZE) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } });
    // Niente rete esterna: i CDN non devono decidere se il test passa,
    // e senza di loro la geometria della griglia non cambia.
    await page.route('**/*', r => {
      const u = r.request().url();
      return u.indexOf('127.0.0.1') !== -1 ? r.continue() : r.abort();
    });
    await page.goto('http://127.0.0.1:' + porta + '/html/dashboard.html',
                    { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(250);

    await page.addScriptTag({ content: disegna + '\nwindow.__striscia = renderWeeklyCalendar;' });
    // Sei giorni a quattro cifre: il caso piu' largo che puo' capitare.
    await page.evaluate(() => {
      const oggi = new Date(), g = [];
      for (let i = 0; i < 6; i++) {
        const d = new Date(oggi); d.setDate(oggi.getDate() - i);
        g.push({ completed_at: d.toISOString(), calories_burned: 1054 });
      }
      window.__striscia(g);
    });

    const m = await page.evaluate(() => {
      const d = document.documentElement, limite = d.clientWidth;
      const fuori = [];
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
      // E il contenuto deve stare nella PROPRIA cella, non solo dentro
      // lo schermo. Un badge in nowrap che sborda su quello accanto non
      // allarga la pagina — la griglia tiene la sua larghezza — quindi
      // il controllo sul bordo destro non lo vede, ma a schermo i numeri
      // si sovrappongono. E' il difetto che si vedeva nello screenshot.
      const sbordano = [];
      document.querySelectorAll('.wc-day-kcal, .wc-day-num, .wc-day-name')
        .forEach(el => {
          const cella = el.closest('.wc-day');
          if (!cella) return;
          const c = cella.getBoundingClientRect(), r = el.getBoundingClientRect();
          const oltre = Math.max(Math.round(c.left - r.left), Math.round(r.right - c.right));
          if (oltre > 1) sbordano.push('"' + el.textContent.trim() + '" +' + oltre + 'px');
        });

      return {
        pagina: d.scrollWidth, viewport: limite,
        giorni: document.querySelectorAll('.wc-day').length,
        badge:  document.querySelectorAll('.wc-day-kcal').length,
        fuori:  fuori.slice(0, 4),
        sbordano: sbordano.slice(0, 4)
      };
    });

    console.log('\n— schermo da ' + w + 'px —');
    checkTrue('la striscia e stata disegnata davvero', m.giorni === 7,
              m.giorni + ' giorni, ' + m.badge + ' badge');
    checkTrue('la pagina non e piu larga dello schermo',
              m.pagina <= m.viewport,
              'pagina ' + m.pagina + ', schermo ' + m.viewport);
    checkTrue('e nessun elemento sporge a destra', m.fuori.length === 0,
              m.fuori.join(', '));
    checkTrue('ogni numero sta nella sua casella', m.sbordano.length === 0,
              m.sbordano.join(', ') || 'nessuna sovrapposizione fra i giorni');
    await page.close();
  }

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
