/* =====================================================================
   Quire · Bausteine der Oberfläche

   Kein Ereignis hängt in einem Attribut. Die Content-Security-Policy
   verbietet `onclick="…"`, und das ist der Punkt: bekäme doch einmal
   unmaskierter Text den Weg ins DOM, könnte er dort nichts auslösen.
   ===================================================================== */

import { h, roh } from './text.js';

export const $  = (w, r = document) => r.querySelector(w);
export const $$ = (w, r = document) => [...r.querySelectorAll(w)];

/* ---------------------------------------------------------------------
   Kurzmeldung
   --------------------------------------------------------------------- */

let meldungsUhr = null;

export function melden(text) {
  let m = $('#meldung');
  if (!m) {
    m = document.createElement('div');
    m.id = 'meldung';
    m.className = 'meldung';
    m.setAttribute('role', 'status');
    m.setAttribute('aria-live', 'polite');
    document.body.append(m);
  }
  m.textContent = text;              // textContent, nie innerHTML
  m.classList.add('sichtbar');
  clearTimeout(meldungsUhr);
  meldungsUhr = setTimeout(() => m.classList.remove('sichtbar'), 3200);
}

/* ---------------------------------------------------------------------
   Dialog. <dialog> bringt Fokusfalle und Escape von sich aus mit —
   nachgebaute Overlays vergessen beides regelmäßig.
   --------------------------------------------------------------------- */

export function dialog(inhaltHtml) {
  $('#dlg')?.remove();
  const d = document.createElement('dialog');
  d.id = 'dlg';
  d.className = 'blattdialog';
  d.innerHTML = inhaltHtml;
  document.body.append(d);
  d.showModal();
  d.addEventListener('close', () => d.remove());
  return d;
}

export function fragen(titel, text, knopf = 'Weiter', warnend = false) {
  return new Promise((fertig) => {
    const d = dialog(h`
      <h3>${titel}</h3>
      <p class="neben abstand-oben">${text}</p>
      <div class="dialogfuss">
        <button class="knopf knopf--still" data-nein>Abbrechen</button>
        <button class="knopf ${warnend ? 'knopf--still knopf--warnend' : 'knopf--tragend'}" data-ja>${knopf}</button>
      </div>`);
    d.querySelector('[data-nein]').addEventListener('click', () => { d.close(); fertig(false); });
    d.querySelector('[data-ja]').addEventListener('click',   () => { d.close(); fertig(true);  });
  });
}

/* ---------------------------------------------------------------------
   Seitengerüst

   Der große Titel weicht beim Scrollen der klebenden Kopfzeile — das
   Large-Title-Verhalten aus iOS. Ein IntersectionObserver reicht dafür;
   ein Scroll-Handler würde bei jedem Pixel feuern.
   --------------------------------------------------------------------- */

export function seite(bereich, titel, beisatz, inhaltHtml, kopfrechts) {
  const ziel = $('#bühne');
  ziel.innerHTML = h`
    <div class="seite">
      <header class="kopfleiste blatt">
        <span class="mitschrift">${titel}</span>
        ${kopfrechts ? roh(kopfrechts) : roh('')}
      </header>
      <div class="blatt">
        <div class="titelfeld" id="titelfeld">
          <h1>${titel}</h1>
          ${beisatz ? h`<p class="beisatz neben">${beisatz}</p>` : roh('')}
        </div>
        ${roh(inhaltHtml)}
      </div>
    </div>`;

  const kopf = $('.kopfleiste', ziel);
  const feld = $('#titelfeld', ziel);
  new IntersectionObserver(
    ([e]) => kopf.classList.toggle('abgesetzt', !e.isIntersecting),
    { rootMargin: '-52px 0px 0px 0px', threshold: 0 },
  ).observe(feld);

  tableiste(bereich);
  document.title = `${titel} · Quire`;
  window.scrollTo(0, 0);
  return ziel;
}

/* Eine Seite ohne Tab-Leiste und ohne großen Titel (Durchgang, Tor). */
export function bloss(inhaltHtml) {
  $('.tableiste')?.remove();
  const ziel = $('#bühne');
  ziel.innerHTML = inhaltHtml;
  window.scrollTo(0, 0);
  return ziel;
}

/* ---------------------------------------------------------------------
   Tab-Leiste
   --------------------------------------------------------------------- */

const BEREICHE = [
  ['unterlagen', 'Unterlagen',
   'M5 4.5h6.2a2 2 0 0 1 2 2V20a1.8 1.8 0 0 0-1.8-1.6H5zM19 4.5h-6.2a2 2 0 0 0-2 2V20a1.8 1.8 0 0 1 1.8-1.6H19z'],
  ['saetze', 'Sätze',
   'M4 5.7A2.2 2.2 0 0 1 6.2 3.5h11.6A2.2 2.2 0 0 1 20 5.7v12.6a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 18.3zM8 9h8M8 13h8M8 17h4'],
  ['konto', 'Konto',
   'M12 4.8a3.7 3.7 0 1 1 0 7.4 3.7 3.7 0 0 1 0-7.4M4.8 20c.9-3.4 3.7-5.2 7.2-5.2s6.3 1.8 7.2 5.2'],
];

function tableiste(aktiv) {
  $('.tableiste')?.remove();
  const nav = document.createElement('nav');
  nav.className = 'tableiste';
  nav.setAttribute('aria-label', 'Hauptbereiche');
  nav.innerHTML = BEREICHE.map(([schluessel, name, pfad]) => h`
    <button data-gehe="${schluessel}" ${roh(schluessel === aktiv ? 'aria-current="page"' : '')}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="${pfad}" stroke="currentColor" stroke-width="1.5"
              stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      ${name}
    </button>`).join('');
  document.body.append(nav);
}

/* ---------------------------------------------------------------------
   Wiederkehrende Bausteine
   --------------------------------------------------------------------- */

export const PFEIL = roh(`<svg class="pfeil" width="8" height="13" viewBox="0 0 8 13"
  fill="none" aria-hidden="true"><path d="M1.5 1.5 6.5 6.5 1.5 11.5" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

export const HAKEN = roh(`<svg width="12" height="9" viewBox="0 0 12 9" fill="none"
  aria-hidden="true"><path d="M1 4.6 4.3 7.9 11 1.2" stroke="currentColor" stroke-width="1.9"
  stroke-linecap="round" stroke-linejoin="round"/></svg>`);

export const leer = (titel, text, knopf, marke) => h`
  <div class="leer">
    <h3>${titel}</h3>
    <p class="neben">${text}</p>
    ${knopf ? h`<button class="knopf knopf--tragend" data-tun="${marke}">${knopf}</button>` : roh('')}
  </div>`;

export const laedt = (text = 'Einen Moment …') => h`
  <div class="leer"><p class="neben">${text}</p></div>`;

export const fehlerkasten = (text) => h`<div class="hinweis hinweis--fehler">${text}</div>`;

/* ---------------------------------------------------------------------
   Ereignisse

   Ein einziger Zuhörer am Dokument statt einem je Knopf: die Listen
   werden ständig neu gezeichnet, und einzeln gebundene Zuhörer wären
   dabei jedes Mal weg.
   --------------------------------------------------------------------- */

const handlungen = new Map();

export function aufTun(marke, was) { handlungen.set(marke, was); }

document.addEventListener('click', (e) => {
  const knopf = e.target.closest('[data-tun]');
  if (!knopf) return;
  const was = handlungen.get(knopf.dataset.tun);
  if (was) { e.preventDefault(); was(knopf); }
});
