/* =====================================================================
   Quire · Üben

   Ein Bildschirm je Prüfung, seitlich durchwischbar. Was zählt, steht
   ohne Scrollen da: der Name, ein Knopf, vier Kennzahlen.

   Das Wischen ist kein Karussell aus JavaScript, sondern
   scroll-snap — der Browser übernimmt Trägheit, Gummiband und
   Zeigegerät. Selbstgebaute Wischgesten fühlen sich auf iOS immer eine
   Spur falsch an.
   ===================================================================== */

import { h, roh, zahl, fokusname, seitFrist } from './text.js';
import { $, $$, seite, melden, dialog, aufTun, laedt, leer } from './ui.js';
import { pruefungen, saetze, fehlertext } from './api.js';
import { gehe } from './start.js';

const FOKUSSE = [
  ['detailwissen',     'Detailwissen',    'Zahlen, Namen, Definitionen'],
  ['textverstaendnis', 'Textverständnis', 'Was da steht, was daraus folgt'],
  ['zusammenhaenge',   'Zusammenhänge',   'Verbindungen über Abschnitte'],
  ['gemischt',         'Gemischt',        'Von allem etwas'],
];

let LISTE = [];
let AKTIV = 0;

export async function zeigeUeben() {
  document.body.classList.remove('body--tor');
  seite('ueben', 'Üben', '', h`<div id="u-buehne">${laedt()}</div>`);

  const { data, error } = await pruefungen.liste();
  if (error) {
    $('#u-buehne').innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(error)}</div>`;
    return;
  }
  LISTE = data ?? [];

  if (!LISTE.length) {
    $('.titelfeld .beisatz')?.remove();
    $('#u-buehne').innerHTML = leer(
      'Noch keine Prüfung',
      'Lege eine Prüfung an — zum Beispiel „Matheprüfung" — und hinterlege die Unterlagen dazu.',
      'Erste Prüfung anlegen', 'u-zu-pruefungen');
    return;
  }

  if (AKTIV >= LISTE.length) AKTIV = 0;

  $('#u-buehne').innerHTML = h`
    <div class="wischbahn" id="u-bahn">
      ${LISTE.map((p) => h`
        <section class="wischblatt" data-pruefung="${p.id}" aria-label="${p.name}">
          <div class="pkarte">
            <p class="rubrik">Prüfung</p>
            <h2 class="pkarte-name">${p.name}</h2>
            ${p.notiz ? h`<p class="neben pkarte-notiz">${p.notiz}</p>` : roh('')}

            <button class="knopf knopf--tragend knopf--breit pkarte-los"
                    data-tun="u-los" data-id="${p.id}" data-name="${p.name}">Jetzt üben</button>

            <div class="kennzahlen" id="kz-${p.id}">${laedt('Wird geladen …')}</div>
          </div>
        </section>`)}
    </div>
    <div class="punkte" id="u-punkte" role="tablist" aria-label="Prüfung wählen">
      ${LISTE.map((p, i) => h`
        <button class="punkt${i === AKTIV ? ' an' : ''}" data-tun="u-springe" data-i="${i}"
                role="tab" aria-selected="${i === AKTIV ? 'true' : 'false'}"
                aria-label="${p.name}"></button>`)}
    </div>`;

  const bahn = $('#u-bahn');
  bahn.scrollLeft = AKTIV * bahn.clientWidth;
  bahn.addEventListener('scroll', () => {
    const i = Math.round(bahn.scrollLeft / bahn.clientWidth);
    if (i === AKTIV || i < 0 || i >= LISTE.length) return;
    AKTIV = i;
    $$('#u-punkte .punkt').forEach((b, k) => {
      b.classList.toggle('an', k === i);
      b.setAttribute('aria-selected', k === i ? 'true' : 'false');
    });
    kopfSetzen();
  }, { passive: true });

  kopfSetzen();
  LISTE.forEach((p) => kennzahlen(p.id));
}

function kopfSetzen() {
  const p = LISTE[AKTIV];
  if (!p) return;
  const marke = $('.kopfleiste .mitschrift');
  if (marke) marke.textContent = p.name;
  document.title = `${p.name} · Quire`;
}

/* Die Kennzahlen kommen aus einem einzigen Datenbankaufruf je Prüfung. */
async function kennzahlen(id) {
  const ziel = $(`#kz-${CSS.escape(id)}`);
  if (!ziel) return;
  const { data: s, error } = await pruefungen.stand(id);
  if (error) { ziel.innerHTML = h`<p class="klein leiser">Kennzahlen nicht verfügbar.</p>`; return; }

  ziel.innerHTML = h`
    <div class="kz">
      <span class="kz-wert zahl">${zahl(s.durchgaenge)}</span>
      <span class="kz-marke">${s.durchgaenge === 1 ? 'Durchgang' : 'Durchgänge'}</span>
    </div>
    <div class="kz">
      <span class="kz-wert zahl">${s.durchgaenge ? s.quote + ' %' : '–'}</span>
      <span class="kz-marke">Trefferquote</span>
    </div>
    <div class="kz">
      <span class="kz-wert zahl">${zahl(s.seiten)}</span>
      <span class="kz-marke">${s.dokumente === 1 ? '1 Unterlage' : zahl(s.dokumente) + ' Unterlagen'}</span>
    </div>
    <div class="kz">
      <span class="kz-wert kz-wert--text">${s.letzter ? seitFrist(s.letzter) : '–'}</span>
      <span class="kz-marke">Zuletzt geübt</span>
    </div>`;
}

aufTun('u-springe', (knopf) => {
  const bahn = $('#u-bahn');
  bahn?.scrollTo({ left: Number(knopf.dataset.i) * bahn.clientWidth, behavior: 'smooth' });
});

aufTun('u-zu-pruefungen', () => gehe('pruefungen'));

/* ---------------------------------------------------------------------
   Jetzt üben: Schwerpunkt und Umfang in einem Blatt
   --------------------------------------------------------------------- */

aufTun('u-los', async (knopf) => {
  const id = knopf.dataset.id;
  const name = knopf.dataset.name;
  let fokus = 'detailwissen';

  const d = dialog(h`
    <h3>${name}</h3>
    <p class="neben abstand-oben">Worauf soll es ankommen?</p>

    <div class="schwerpunkte schwerpunkte--dialog" id="d-fokus"></div>

    <div class="regler regler--dialog">
      <div class="ablesung">
        <span class="wert zahl" id="d-wert">–</span>
        <span class="klein leiser">höchstens <span class="zahl" id="d-max">–</span></span>
      </div>
      <input type="range" id="d-regler" min="5" max="5" value="5" step="1"
             aria-label="Anzahl der Fragen" disabled>
      <p class="begruendung klein leise" id="d-grund">Wird berechnet …</p>
    </div>

    <div id="d-fehler" aria-live="polite"></div>

    <div class="dialogfuss">
      <button class="knopf knopf--still" data-zu>Abbrechen</button>
      <button class="knopf knopf--tragend" id="d-los" disabled>Durchgang starten</button>
    </div>`);

  const zeichneFokus = () => {
    $('#d-fokus').innerHTML = FOKUSSE.map(([k, titel, unter]) => h`
      <button class="schwerpunkt" data-f="${k}" aria-pressed="${k === fokus ? 'true' : 'false'}">
        <span class="haken" aria-hidden="true">
          <svg width="12" height="9" viewBox="0 0 12 9" fill="none">
            <path d="M1 4.6 4.3 7.9 11 1.2" stroke="currentColor" stroke-width="1.9"
                  stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="inhalt"><span class="titel">${titel}</span>
        <span class="unter klein leise">${unter}</span></span>
      </button>`).join('');
    $$('#d-fokus .schwerpunkt').forEach((b) =>
      b.addEventListener('click', () => { fokus = b.dataset.f; zeichneFokus(); grenzeHolen(); }));
  };

  async function grenzeHolen() {
    const regler = d.querySelector('#d-regler');
    const { data: max, error } = await saetze.hoechstzahl(id, fokus);
    if (error) { d.querySelector('#d-grund').textContent = fehlertext(error); return; }

    regler.disabled = false;
    regler.max = String(max);
    if (Number(regler.value) > max) regler.value = String(max);
    if (Number(regler.value) < 5) regler.value = '5';
    d.querySelector('#d-max').textContent = String(max);
    d.querySelector('#d-wert').innerHTML = h`${regler.value}<span> Fragen</span>`;
    d.querySelector('#d-grund').innerHTML =
      h`Mehr wäre aus dem vorhandenen Text nicht seriös zu bilden.`;
    d.querySelector('#d-los').disabled = false;
  }

  zeichneFokus();
  grenzeHolen();

  d.querySelector('#d-regler').addEventListener('input', (e) => {
    d.querySelector('#d-wert').innerHTML = h`${e.target.value}<span> Fragen</span>`;
  });

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());

  d.querySelector('#d-los').addEventListener('click', async () => {
    const los = d.querySelector('#d-los');
    los.disabled = true;
    los.textContent = 'Fragen entstehen …';
    d.querySelector('[data-zu]').disabled = true;
    d.querySelector('#d-fehler').innerHTML = '';

    try {
      const ergebnis = await saetze.bestellen(id, fokus, Number(d.querySelector('#d-regler').value));
      d.close();
      const { starteDurchgang } = await import('./trainer.js');
      starteDurchgang(ergebnis.satz);
    } catch (x) {
      d.querySelector('#d-fehler').innerHTML = h`<div class="hinweis hinweis--fehler">${x.message}</div>`;
      los.disabled = false;
      los.textContent = 'Durchgang starten';
      d.querySelector('[data-zu]').disabled = false;
    }
  });
});
