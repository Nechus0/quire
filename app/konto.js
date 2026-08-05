/* =====================================================================
   Quire · Anmelden, Konto anlegen, Passwort, Kontoseite
   ===================================================================== */

import { h, roh, zahl } from './text.js';
import { $, bloss, seite, melden, fragen, aufTun, PFEIL } from './ui.js';
import { konto, fehlertext } from './api.js';

const MARKE = roh(`
  <div class="tor-marke">
    <svg width="52" height="52" viewBox="0 0 52 52" fill="none" aria-hidden="true">
      <path d="M26 12v34" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M26 12c-4.4-3.2-9.4-4.6-15-4.2v30c5.6-.4 10.6 1 15 4.2"
            stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M26 12c4.4-3.2 9.4-4.6 15-4.2v30c-5.6-.4-10.6 1-15 4.2"
            stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M26 17c-3.3-2.3-7-3.4-11.2-3.2M26 17c3.3-2.3 7-3.4 11.2-3.2"
            stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".5"/>
    </svg>
  </div>`);

/* ---------------------------------------------------------------------
   Das Tor
   --------------------------------------------------------------------- */

export function zeigeTor(art = 'anmelden', hinweis = '') {
  document.body.classList.add('body--tor');

  const anlegen  = art === 'anlegen';
  const vergessen = art === 'vergessen';

  bloss(h`
    <div class="tor blatt">
      ${MARKE}
      <h1 class="tor-titel">Quire</h1>
      <p class="tor-beisatz neben">${
        vergessen ? 'Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.'
                  : 'Lade deine Unterlagen hoch und lass dich daraus abfragen.'}</p>

      <form class="tor-form" id="tor-form" novalidate>
        <label class="feld">
          <span class="marke">E-Mail</span>
          <input type="email" id="f-mail" autocomplete="email" inputmode="email"
                 autocapitalize="off" spellcheck="false" placeholder="du@beispiel.de" required>
        </label>

        ${vergessen ? roh('') : h`
          <label class="feld">
            <span class="marke">Passwort</span>
            <input type="password" id="f-wort" required minlength="10"
                   autocomplete="${anlegen ? 'new-password' : 'current-password'}"
                   placeholder="${anlegen ? 'Mindestens 10 Zeichen' : ''}">
            ${anlegen ? h`<span class="hinweis-feld klein leiser">Mindestens zehn Zeichen. Passwörter aus bekannten Datenlecks weisen wir ab.</span>` : roh('')}
          </label>`}

        <div id="tor-fehler" aria-live="polite"></div>

        <button type="submit" class="knopf knopf--tragend knopf--breit" id="f-los">${
          anlegen ? 'Konto anlegen' : vergessen ? 'Link schicken' : 'Anmelden'}</button>

        <div class="tor-wechsel">
          ${anlegen || vergessen
            ? h`<button type="button" class="knopf knopf--text" data-tun="tor-anmelden">Zurück zum Anmelden</button>`
            : h`<button type="button" class="knopf knopf--text" data-tun="tor-anlegen">Konto anlegen</button>
                <button type="button" class="knopf knopf--text" data-tun="tor-vergessen">Passwort vergessen</button>`}
        </div>
      </form>

      <p class="klein leiser tor-fuss">
        Deine Unterlagen sieht niemand außer dir. Aus PDFs wird der Text auf
        deinem Gerät gelesen; gespeichert wird nur der Text, nie die Datei.
      </p>
    </div>`);

  if (hinweis) zeigeHinweis(hinweis, false);

  $('#tor-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const los  = $('#f-los');
    const mail = $('#f-mail').value.trim();
    const wort = $('#f-wort')?.value ?? '';

    if (!mail.includes('@')) return zeigeHinweis('Bitte eine gültige E-Mail-Adresse.');
    if (!vergessen && wort.length < 10) return zeigeHinweis('Das Passwort braucht mindestens zehn Zeichen.');

    los.disabled = true;
    los.textContent = 'Einen Moment …';

    try {
      if (vergessen) {
        const { error } = await konto.passwortVergessen(mail);
        if (error) throw error;
        zeigeHinweis('Wenn es ein Konto zu dieser Adresse gibt, ist der Link unterwegs.', false);

      } else if (anlegen) {
        const { data, error } = await konto.registrieren(mail, wort);
        if (error) throw error;
        // Supabase liefert bei bereits vergebener Adresse aus gutem Grund
        // keinen Fehler — sonst ließe sich damit prüfen, wer ein Konto hat.
        if (data?.user && !data.session) {
          zeigeHinweis(`Wir haben eine E-Mail an ${mail} geschickt. Öffne den Link darin, dann kann es losgehen.`, false);
        }

      } else {
        const { error } = await konto.anmelden(mail, wort);
        if (error) throw error;
        return;   // der Zustandswächter in start.js übernimmt
      }
    } catch (x) {
      zeigeHinweis(fehlertext(x));
    } finally {
      los.disabled = false;
      los.textContent = anlegen ? 'Konto anlegen' : vergessen ? 'Link schicken' : 'Anmelden';
    }
  });
}

function zeigeHinweis(text, schlimm = true) {
  const feld = $('#tor-fehler');
  if (feld) feld.innerHTML = h`<div class="hinweis ${schlimm ? 'hinweis--fehler' : 'hinweis--merk'}">${text}</div>`;
}

aufTun('tor-anmelden',  () => zeigeTor('anmelden'));
aufTun('tor-anlegen',   () => zeigeTor('anlegen'));
aufTun('tor-vergessen', () => zeigeTor('vergessen'));

/* ---------------------------------------------------------------------
   Neues Passwort nach einem Wiederherstellungslink
   --------------------------------------------------------------------- */

export function zeigeNeuesPasswort() {
  document.body.classList.add('body--tor');
  bloss(h`
    <div class="tor blatt">
      ${MARKE}
      <h1 class="tor-titel">Neues Passwort</h1>
      <p class="tor-beisatz neben">Wähle ein Passwort mit mindestens zehn Zeichen.</p>
      <form class="tor-form" id="pw-form" novalidate>
        <label class="feld">
          <span class="marke">Neues Passwort</span>
          <input type="password" id="pw-neu" autocomplete="new-password" minlength="10" required>
        </label>
        <div id="tor-fehler" aria-live="polite"></div>
        <button type="submit" class="knopf knopf--tragend knopf--breit">Passwort speichern</button>
      </form>
    </div>`);

  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const wort = $('#pw-neu').value;
    if (wort.length < 10) return zeigeHinweis('Mindestens zehn Zeichen.');
    try {
      const { error } = await konto.passwortSetzen(wort);
      if (error) throw error;
      history.replaceState(null, '', location.pathname);
      melden('Passwort gespeichert.');
    } catch (x) { zeigeHinweis(fehlertext(x)); }
  });
}

/* ---------------------------------------------------------------------
   Die Kontoseite
   --------------------------------------------------------------------- */

const TARIFNAME = { basic: 'Basic', premium: 'Premium' };
const GRENZEN = {
  basic:   { dokumente: 1,  seiten: 50,  fragen: 30,  saetze: 3  },
  premium: { dokumente: 20, seiten: 200, fragen: 200, saetze: 20 },
};

export async function zeigeKonto() {
  document.body.classList.remove('body--tor');
  seite('konto', 'Konto', '', '<div id="konto-inhalt"></div>');

  const nutzer = await konto.jetzt();
  const { data: p } = await konto.profil();
  const tarif = p?.tarif ?? 'basic';
  const g = GRENZEN[tarif];
  const heute = p?.stand_tag === new Date().toISOString().slice(0, 10);
  const saetzeHeute = heute ? (p?.saetze_heute ?? 0) : 0;
  const fragenHeute = heute ? (p?.fragen_heute ?? 0) : 0;

  $('#konto-inhalt').innerHTML = h`
    <div class="gruppe">
      <p class="rubrik">Angemeldet als</p>
      <div class="liste">
        <div class="zeile">
          <span class="inhalt"><span class="name">${nutzer?.email ?? '–'}</span>
          <span class="unter klein leise">Konto seit ${new Date(nutzer?.created_at ?? Date.now()).toLocaleDateString('de-DE')}</span></span>
        </div>
      </div>
    </div>

    <div class="gruppe">
      <p class="rubrik">Tarif</p>
      <div class="liste">
        <div class="zeile">
          <span class="inhalt"><span class="name">${TARIFNAME[tarif]}</span>
          <span class="unter klein leise">${zahl(g.dokumente)} ${g.dokumente === 1 ? 'Dokument' : 'Dokumente'} · bis ${zahl(g.seiten)} Seiten je Dokument · bis ${zahl(g.fragen)} Fragen je Satz</span></span>
        </div>
        <div class="zeile">
          <span class="inhalt"><span class="name">Heute erzeugt</span>
          <span class="unter klein leise">${zahl(fragenHeute)} Fragen</span></span>
          <span class="rechts zahl klein">${saetzeHeute}/${g.saetze} Sätze</span>
        </div>
      </div>
      <p class="fussnote klein leiser">
        Zusätzlich sind höchstens fünf Sätze in der Stunde möglich. Die Grenzen
        stehen in der Datenbank, nicht in dieser App — sie lassen sich von hier
        aus nicht verschieben.
      </p>
    </div>

    <div class="gruppe">
      <p class="rubrik">Deine Daten</p>
      <div class="liste">
        <button class="zeile" data-tun="daten-ausfuhr">
          <span class="inhalt"><span class="name">Alles herunterladen</span>
          <span class="unter klein leise">Unterlagen, Sätze, Fragen und Ergebnisse als JSON</span></span>
          ${PFEIL}
        </button>
        <button class="zeile" data-tun="konto-abmelden">
          <span class="inhalt"><span class="name">Abmelden</span></span>
          ${PFEIL}
        </button>
      </div>
    </div>`;
}

aufTun('konto-abmelden', async () => {
  if (!await fragen('Abmelden?', 'Deine Unterlagen und Sätze bleiben erhalten.', 'Abmelden')) return;
  await konto.abmelden();
});
