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
import { $, $$, seite, melden, dialog, aufTun, PFEIL, laedt, leer } from './ui.js';
import { pruefungen, saetze, fehlertext } from './api.js';
import { gehe } from './start.js';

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

            <div class="pkarte-los" id="los-${p.id}">
              <button class="knopf knopf--still knopf--breit" disabled>Wird geprüft …</button>
            </div>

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
  LISTE.forEach((p) => { kennzahlen(p.id); knopfSetzen(p.id); });
}

/* ---------------------------------------------------------------------
   Der Knopf richtet sich nach dem, was da ist

   „Jetzt üben" ohne einen einzigen fertigen Fragensatz wäre ein
   Versprechen, das der nächste Klick bricht. Also steht auf dem Knopf,
   was er tatsächlich tut.
   --------------------------------------------------------------------- */

async function knopfSetzen(id) {
  const ziel = $(`#los-${CSS.escape(id)}`);
  if (!ziel) return;

  const { data: bereit, error } = await saetze.bereit(id);
  if (error) {
    ziel.innerHTML = h`<p class="klein leiser">Nicht verfügbar.</p>`;
    return;
  }

  if (!bereit?.length) {
    ziel.innerHTML = h`
      <button class="knopf knopf--still knopf--breit" data-tun="u-zu-pruefung" data-id="${id}">
        Fragensatz erstellen
      </button>
      <p class="klein leiser pkarte-fussnote">
        Noch kein Fragensatz. In „Prüfungen" legst du fest, worauf es ankommt.
      </p>`;
    return;
  }

  BEREIT.set(id, bereit);
  ziel.innerHTML = h`
    <button class="knopf knopf--tragend knopf--breit" data-tun="u-los" data-id="${id}">
      Jetzt üben
    </button>
    <p class="klein leiser pkarte-fussnote">
      ${bereit.length === 1
        ? `Bereit: ${bereit[0].titel ?? fokusname(bereit[0].fokus)}`
        : `${zahl(bereit.length)} Fragensätze bereit`}
    </p>`;
}

const BEREIT = new Map();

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
      <span class="kz-wert zahl">${s.durchgaenge ? s.quote + ' %' : '–'}</span>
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

aufTun('u-zu-pruefung', async (knopf) => {
  const { zeigePruefung } = await import('./pruefungen.js');
  location.hash = 'pruefungen';
  zeigePruefung(knopf.dataset.id);
});

/* ---------------------------------------------------------------------
   Jetzt üben

   Hier wird nichts mehr erzeugt. Es wird ausgewählt: welcher der
   fertigen Sätze. Bei genau einem entfällt auch das — ein Dialog mit
   einer einzigen Möglichkeit ist eine Frage ohne Wahl.
   --------------------------------------------------------------------- */

aufTun('u-los', async (knopf) => {
  const id = knopf.dataset.id;
  const bereit = BEREIT.get(id) ?? [];

  if (!bereit.length) return melden('Kein fertiger Fragensatz.');

  if (bereit.length === 1) return starten(bereit[0].id);

  const d = dialog(h`
    <h3>Welcher Fragensatz?</h3>
    <div class="liste abstand-oben">
      ${bereit.map((s) => h`
        <button class="zeile" data-satz="${s.id}">
          <span class="inhalt">
            <span class="name">${s.titel ?? fokusname(s.fokus)}</span>
            <span class="unter klein leise">
              <span class="zahl">${zahl(s.geliefert)}</span> Fragen · ${seitFrist(s.erstellt_am)}
            </span>
          </span>
          ${PFEIL}
        </button>`)}
    </div>
    <div class="dialogfuss">
      <button class="knopf knopf--still" data-zu>Abbrechen</button>
    </div>`);

  d.querySelector('[data-zu]').addEventListener('click', () => d.close());
  $$('[data-satz]', d).forEach((b) => b.addEventListener('click', () => {
    d.close();
    starten(b.dataset.satz);
  }));
});

async function starten(satz) {
  const { starteDurchgang } = await import('./trainer.js');
  starteDurchgang(satz);
}

/* Wird ein Satz irgendwo fertig, kann dieser Bildschirm einen Knopf
   mehr anbieten. Also nachsehen — aber nur, wenn er auch zu sehen ist. */
document.addEventListener('quire:satz', (e) => {
  if (location.hash.slice(1) !== 'ueben') return;
  if (!$('#u-bahn')) return;
  const id = e.detail?.pruefung;
  if (id) knopfSetzen(id); else LISTE.forEach((p) => knopfSetzen(p.id));
});
