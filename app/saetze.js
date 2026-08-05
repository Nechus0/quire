/* =====================================================================
   Quire · Fragensätze: Liste und Bestellung

   Der Regler ist die Stelle, an der die App eine Meinung hat. Sein
   Höchstwert kommt aus dem tatsächlichen Textumfang der gewählten
   Unterlagen und ändert sich mit jeder Auswahl. Aus einer Seite lassen
   sich keine hundert Fragen bilden, und die App tut auch nicht so.

   Der Wert von hier ist trotzdem nur ein Vorschlag: die Edge Function
   rechnet dieselbe Grenze noch einmal und deckelt. Wer diesen Code
   umgeht, gewinnt nichts.
   ===================================================================== */

import { h, roh, zahl, fokusname, standtext, seitFrist } from './text.js';
import { $, $$, seite, melden, fragen, aufTun, PFEIL, HAKEN, leer, laedt } from './ui.js';
import { saetze, unterlagen, konto, fehlertext } from './api.js';
import { gehe } from './start.js';

const FOKUSSE = [
  ['detailwissen',     'Detailwissen',     'Zahlen, Namen, Definitionen, Vokabeln',   1.2],
  ['textverstaendnis', 'Textverständnis',  'Was da steht und was daraus folgt',       0.5],
  ['zusammenhaenge',   'Zusammenhänge',    'Verbindungen über Abschnitte hinweg',     0.35],
  ['gemischt',         'Gemischt',         'Von allem etwas, wie in einer Klausur',   0.7],
];

/* ---------------------------------------------------------------------
   Liste
   --------------------------------------------------------------------- */

export async function zeigeSaetze() {
  document.body.classList.remove('body--tor');
  seite('saetze', 'Sätze', '', h`<div id="s-liste">${roh(laedt())}</div>`);

  const [{ data: liste, error }, { data: dok }] = await Promise.all([
    saetze.liste(), unterlagen.liste(),
  ]);
  if (error) { $('#s-liste').innerHTML = h`<div class="hinweis hinweis--fehler">${fehlertext(error)}</div>`; return; }

  if (!dok?.length) {
    $('#s-liste').innerHTML = leer('Erst die Unterlagen',
      'Ein Fragensatz braucht etwas, worüber er fragen kann. Lade zuerst ein Dokument hoch.',
      'Zu den Unterlagen', 's-zu-unterlagen');
    return;
  }

  $('#s-liste').innerHTML = h`
    ${!liste?.length ? leer('Noch kein Satz',
        'Wähle aus, woraus abgefragt wird, worauf es ankommt und wie viel.',
        'Neuen Satz erzeugen', 's-neu')
      : h`
      <div class="gruppe">
        <div class="liste">
          ${liste.map((s) => h`
            <button class="zeile" data-tun="s-oeffnen" data-id="${s.id}"
                    data-stand="${s.stand}" data-fehler="${s.fehlertext ?? ''}">
              <span class="inhalt">
                <span class="name">${fokusname(s.fokus)}</span>
                <span class="unter klein leise">
                  <span class="zahl">${zahl(s.anzahl)}</span> Fragen · ${seitFrist(s.erstellt_am)}${
                    standtext(s.stand) ? ' · ' + standtext(s.stand) : ''}
                </span>
              </span>
              ${PFEIL}
            </button>`)}
        </div>
      </div>
      <button class="knopf knopf--tragend knopf--breit" data-tun="s-neu">Neuen Satz erzeugen</button>`}`;
}

aufTun('s-zu-unterlagen', () => gehe('unterlagen'));

aufTun('s-oeffnen', async (knopf) => {
  if (knopf.dataset.stand === 'gescheitert') {
    return melden(knopf.dataset.fehler || 'Dieser Satz ist nicht zustande gekommen.');
  }
  if (knopf.dataset.stand !== 'fertig') {
    return melden('Dieser Satz wird gerade erzeugt.');
  }
  const { starteDurchgang } = await import('./trainer.js');
  starteDurchgang(knopf.dataset.id);
});

/* ---------------------------------------------------------------------
   Neuen Satz bestellen
   --------------------------------------------------------------------- */

let gewaehlteQuellen = new Set();
let gewaehlterFokus  = 'detailwissen';
let hoechstzahl      = 5;
let dokumente        = [];

aufTun('s-neu', () => zeigeNeuenSatz());

export async function zeigeNeuenSatz() {
  document.body.classList.remove('body--tor');

  const { data: dok } = await unterlagen.liste();
  dokumente = dok ?? [];
  if (!dokumente.length) return gehe('unterlagen');

  gewaehlteQuellen = new Set(dokumente.length === 1 ? [dokumente[0].id] : []);
  gewaehlterFokus  = 'detailwissen';

  seite('saetze', 'Neuer Satz', 'Woraus abgefragt wird, worauf es ankommt, wie viel.', h`
    <div class="gruppe">
      <p class="rubrik">Woraus</p>
      <div class="liste" id="s-quellen"></div>
    </div>

    <div class="gruppe">
      <p class="rubrik">Worauf</p>
      <div class="liste">
        <div class="schwerpunkte" id="s-fokus"></div>
      </div>
    </div>

    <div class="gruppe">
      <p class="rubrik">Wie viele</p>
      <div class="liste">
        <div class="regler">
          <div class="ablesung">
            <span class="wert zahl" id="s-wert">5<span> Fragen</span></span>
            <span class="klein leiser">Höchstens <span class="zahl" id="s-max">5</span></span>
          </div>
          <input type="range" id="s-regler" min="5" max="5" value="5" step="1"
                 aria-label="Anzahl der Fragen">
          <p class="begruendung klein leise" id="s-grund"></p>
        </div>
      </div>
    </div>

    <div id="s-fehler" aria-live="polite"></div>
    <button class="knopf knopf--tragend knopf--breit" id="s-los">Satz erzeugen</button>
    <p class="klein leiser fussnote">Dauert etwa eine Minute. Du kannst währenddessen weiterarbeiten.</p>`);

  quellenZeichnen();
  fokusZeichnen();
  await hoechstzahlHolen();

  $('#s-regler').addEventListener('input', (e) => {
    $('#s-wert').innerHTML = h`${e.target.value}<span> Fragen</span>`;
  });

  $('#s-los').addEventListener('click', bestellen);
}

function quellenZeichnen() {
  $('#s-quellen').innerHTML = dokumente.map((d) => h`
    <button class="zeile" data-tun="s-quelle" data-id="${d.id}"
            aria-pressed="${gewaehlteQuellen.has(d.id) ? 'true' : 'false'}">
      <span class="haken-quadrat" aria-hidden="true">${HAKEN}</span>
      <span class="${d.seiten ? 'lagenmarke lagenmarke--' + Math.min(10, Math.max(1, Math.ceil(d.seiten / 20))) : 'lagenmarke lagenmarke--1'}" aria-hidden="true"></span>
      <span class="inhalt">
        <span class="name">${d.titel}</span>
        <span class="unter klein leise"><span class="zahl">${zahl(d.seiten)}</span> Seiten</span>
      </span>
    </button>`).join('');
}

function fokusZeichnen() {
  $('#s-fokus').innerHTML = FOKUSSE.map(([schluessel, titel, unter]) => h`
    <button class="schwerpunkt" data-tun="s-fokus" data-fokus="${schluessel}"
            aria-pressed="${schluessel === gewaehlterFokus ? 'true' : 'false'}">
      <span class="haken" aria-hidden="true">${HAKEN}</span>
      <span class="inhalt">
        <span class="titel">${titel}</span>
        <span class="unter klein leise">${unter}</span>
      </span>
    </button>`).join('');
}

aufTun('s-quelle', (knopf) => {
  const id = knopf.dataset.id;
  if (gewaehlteQuellen.has(id)) gewaehlteQuellen.delete(id);
  else gewaehlteQuellen.add(id);
  quellenZeichnen();
  hoechstzahlHolen();
});

aufTun('s-fokus', (knopf) => {
  gewaehlterFokus = knopf.dataset.fokus;
  fokusZeichnen();
  hoechstzahlHolen();
});

/* Die Höchstzahl kommt aus der Datenbank, nicht aus einer Rechnung hier:
   so gibt es genau eine Wahrheit, und sie ist dieselbe, die auch die
   Edge Function anwendet. */
async function hoechstzahlHolen() {
  const quellen = [...gewaehlteQuellen];
  const regler  = $('#s-regler'), los = $('#s-los');
  if (!regler) return;

  if (!quellen.length) {
    hoechstzahl = 0;
    regler.disabled = true;
    los.disabled = true;
    $('#s-grund').textContent = 'Wähle mindestens eine Unterlage.';
    $('#s-max').textContent = '–';
    return;
  }

  const { data, error } = await saetze.hoechstzahl(quellen, gewaehlterFokus);
  if (error) { $('#s-grund').textContent = fehlertext(error); return; }

  hoechstzahl = data ?? 5;
  regler.disabled = false;
  los.disabled = false;
  regler.max = String(hoechstzahl);
  if (Number(regler.value) > hoechstzahl) regler.value = String(hoechstzahl);
  if (Number(regler.value) < 5) regler.value = '5';

  $('#s-max').textContent = String(hoechstzahl);
  $('#s-wert').innerHTML = h`${regler.value}<span> Fragen</span>`;

  const seiten = dokumente
    .filter((d) => gewaehlteQuellen.has(d.id))
    .reduce((n, d) => n + (d.seiten ?? 0), 0);
  const name = FOKUSSE.find((f) => f[0] === gewaehlterFokus)[1];

  $('#s-grund').innerHTML = h`Aus <span class="zahl">${zahl(seiten)}</span> Seiten lassen sich
    sinnvoll bis zu <span class="zahl">${zahl(hoechstzahl)}</span> Fragen zu ${name} bilden.`;
}

async function bestellen() {
  const los = $('#s-los');
  const anzahl = Number($('#s-regler').value);
  const quellen = [...gewaehlteQuellen];

  los.disabled = true;
  los.textContent = 'Wird erzeugt …';
  $('#s-fehler').innerHTML = '';

  try {
    const ergebnis = await saetze.bestellen(quellen, gewaehlterFokus, anzahl);
    melden(`${ergebnis.fragen} Fragen erzeugt.`);
    const { starteDurchgang } = await import('./trainer.js');
    starteDurchgang(ergebnis.satz);
  } catch (x) {
    $('#s-fehler').innerHTML = h`<div class="hinweis hinweis--fehler">${x.message}</div>`;
    los.disabled = false;
    los.textContent = 'Satz erzeugen';
  }
}
