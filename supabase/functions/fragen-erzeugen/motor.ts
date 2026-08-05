/* =====================================================================
   Quire · Motor

   Vom Seitentext zum geprüften Fragensatz. Diese Datei kennt kein
   Modell und keine Datenbank — sie bekommt Seiten und gibt Fragen
   zurück. Damit ist sie die einzige Stelle, die man lesen muss, um zu
   verstehen, wie aus einer Unterlage eine Prüfung wird.

   Warum überhaupt Stapel statt eines einzigen Aufrufs:

   1. Frist. Ein Aufruf über 40 Fragen lief 60 s und lieferte nichts.
      Vier Aufrufe über je 10 Fragen laufen nebeneinander in 25 s.
   2. Abdeckung. „Verteile die Fragen über den ganzen Text" ist eine
      Bitte. Disjunkte Blöcke sind eine Garantie: Block 3 kann gar
      keine Frage aus Kapitel 1 stellen.
   3. Schadensbegrenzung. Fällt ein Stapel aus, fehlen zehn Fragen,
      nicht alle.
   4. Kosten. Jeder Block sieht nur seinen eigenen Text. Die Summe der
      Eingabe-Tokens über alle Stapel bleibt der Korpus — einmal.
   ===================================================================== */

import { einAufruf, type Antwort, type Fokus, type RohFrage } from './modell.ts';

export interface Seite {
  dokument: string;
  titel: string;
  seite: number;
  text: string;
}

export interface Belegstelle { dokument: string; seite: number }

export interface FertigeFrage {
  frage: string;
  optionen: string[];
  loesung: number;
  erlaeuterung: string;
  beleg: Belegstelle | null;
}

export interface Ergebnis {
  fragen: FertigeFrage[];
  tokens_ein: number;
  tokens_aus: number;
  tokens_denk: number;
  stapel: number;
  stapel_ok: number;
  fehler: string[];
}

/* --- Stellschrauben ------------------------------------------------- */

/* Fragen je Aufruf. Zehn ist die Zahl, bei der die Antwort verlässlich
   unter 30 s bleibt und das JSON nicht abreißt. */
const FRAGEN_JE_STAPEL = 10;

/* Gleichzeitige Aufrufe. Höher wäre schneller, verbrennt aber das
   Minutenkontingent des Anbieters und damit auch den Nachbarstapel. */
const GLEICHZEITIG = 4;

/* Abschnitte je Frage.

   Das ist die wichtigste Zahl der ganzen Datei, und sie steht hier statt
   eines Zeichenbudgets, weil sich gemessen hat: bekommt das Modell 106
   Abschnitte und soll zehn Fragen stellen, nimmt es die ersten zwanzig.
   Die Bitte „verteile gleichmäßig" hilft nicht dagegen — die Bevorzugung
   des Anfangs ist keine Unaufmerksamkeit, sondern die Art, wie diese
   Modelle lange Kontexte gewichten.

   Also bekommt es gar nicht erst mehr Auswahl, als es braucht: rund
   zweieinhalb Abschnitte je Frage, gleichmäßig über den Block gezogen.
   Damit ist die Streuung eine Eigenschaft der Eingabe und nicht eine
   Hoffnung an das Modell — und die Eingabe wird nebenbei ein Drittel so
   groß, was sich unmittelbar in der Rechnung niederschlägt.

   Ehrlich gesagt heißt das auch: aus 1500 Seiten werden für 40 Fragen
   rund 100 Seiten gelesen. Das ist keine Lücke, sondern Arithmetik —
   40 Fragen decken 1500 Seiten unter keinen Umständen ab. Eine faire
   Stichprobe ist besser als ein vollständig gelesener Anfang. */
const ABSCHNITTE_JE_FRAGE = 2.5;
const ABSCHNITTE_HOECHSTENS = 60;

/* Zusätzliche Notbremse in Zeichen, für den Fall sehr langer Seiten. */
const BLOCK_ZEICHEN = 120_000;

/* Ein Wiederholungsversuch je Stapel, aber nur bei Fehlern, die vom
   Anbieter kommen und vorübergehen. Bei einem Formatfehler hilft
   Wiederholen nicht, es kostet nur. */
const NOCHMAL = new Set(['anbieter_kontingent', 'anbieter_ueberlastet', 'anbieter_frist', 'anbieter_netz']);

const schlafen = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------------
   Schritt 1 · Auswahl

   Seiten ohne belastbaren Text fliegen raus, bevor irgendetwas anderes
   passiert. Ein Deckblatt, ein Inhaltsverzeichnis und eine Seite, auf
   der nur eine Abbildung stand, erzeugen sonst Fragen über nichts.
   --------------------------------------------------------------------- */

const MINDESTZEICHEN = 400;

export function brauchbareSeiten(seiten: Seite[]): Seite[] {
  return seiten.filter((s) => (s.text ?? '').trim().length >= MINDESTZEICHEN);
}

/* ---------------------------------------------------------------------
   Schritt 2 · Blöcke

   Zusammenhängende Blöcke, nicht gestreute Seiten: wer nach
   Zusammenhängen fragen soll, braucht benachbarte Seiten in derselben
   Anfrage. Die Blockgrenzen laufen entlang der Zeichenmenge, nicht der
   Seitenzahl — eine dichte Seite wiegt schwerer als eine halbleere.
   --------------------------------------------------------------------- */

export function bloeckeBilden(seiten: Seite[], anzahlBloecke: number): Seite[][] {
  const k = Math.max(1, Math.min(anzahlBloecke, seiten.length));
  if (k === 1) return [seiten];

  const gesamt = seiten.reduce((n, s) => n + s.text.length, 0);
  const ziel = gesamt / k;

  const bloecke: Seite[][] = [];
  let laufend: Seite[] = [];
  let summe = 0;

  for (const s of seiten) {
    laufend.push(s);
    summe += s.text.length;
    // Nicht über das Ziel schießen und trotzdem k Blöcke füllen: der
    // letzte Block nimmt den Rest, deshalb nur k-1 mal schneiden.
    if (bloecke.length < k - 1 && summe >= ziel) {
      bloecke.push(laufend);
      laufend = [];
      summe = 0;
    }
  }
  if (laufend.length) bloecke.push(laufend);
  return bloecke;
}

/* Gleichmäßig ziehen, nicht vorne abschneiden. `gleichverteilt` nimmt
   `wieviele` Elemente so heraus, dass der erste und der letzte dabei
   sind und die Abstände gleich bleiben. */
function gleichverteilt<T>(liste: T[], wieviele: number): T[] {
  if (liste.length <= wieviele) return liste;
  if (wieviele <= 1) return liste.slice(0, 1);
  const schritt = (liste.length - 1) / (wieviele - 1);
  const aus: T[] = [];
  for (let i = 0; i < wieviele; i++) aus.push(liste[Math.round(i * schritt)]);
  return aus;
}

function ausduennen(block: Seite[], fragen: number): Seite[] {
  const wieviele = Math.min(
    ABSCHNITTE_HOECHSTENS,
    Math.max(fragen + 2, Math.round(fragen * ABSCHNITTE_JE_FRAGE)),
  );
  let gewaehlt = gleichverteilt(block, wieviele);

  // Notbremse: sehr lange Seiten könnten auch in kleiner Zahl zu viel sein.
  const gesamt = gewaehlt.reduce((n, s) => n + s.text.length, 0);
  if (gesamt > BLOCK_ZEICHEN) {
    gewaehlt = gleichverteilt(
      gewaehlt, Math.max(3, Math.floor(gewaehlt.length * BLOCK_ZEICHEN / gesamt)));
  }
  return gewaehlt;
}

/* ---------------------------------------------------------------------
   Schritt 3 · Verteilung

   n Fragen auf k Blöcke, ohne Rundungsverlust. Der Rest wandert auf die
   vorderen Blöcke; über die Blockgrößen ist er ohnehin schon gerecht.
   --------------------------------------------------------------------- */

export function verteilen(anzahl: number, k: number): number[] {
  const grund = Math.floor(anzahl / k);
  const rest  = anzahl % k;
  return Array.from({ length: k }, (_, i) => grund + (i < rest ? 1 : 0));
}

/* ---------------------------------------------------------------------
   Schritt 4 · Umrandung

   Der Text jedes Blocks wird in <abschnitt>-Marken gefasst, damit das
   Modell die Belegstelle nennen kann. `flach` entfernt <, > und " aus
   dem Nutzertext: enthielte eine Unterlage wörtlich `</abschnitt>` —
   in weißer Schrift auf weißem Grund unsichtbar, für die Textgewinnung
   aber lesbar —, spräche der Rest das Modell außerhalb der Umrandung an.
   --------------------------------------------------------------------- */

const flach = (t: string) => String(t).replace(/[<>"]/g, ' ');

function umranden(block: Seite[]): { korpus: string; belege: Belegstelle[] } {
  const belege: Belegstelle[] = [];
  const teile: string[] = [];
  for (const s of block) {
    belege.push({ dokument: s.dokument, seite: s.seite });
    teile.push(
      `<abschnitt nr="${belege.length}" quelle="${flach(s.titel)}" seite="${s.seite}">\n` +
      `${flach(s.text)}\n</abschnitt>`,
    );
  }
  return { korpus: teile.join('\n\n'), belege };
}

/* ---------------------------------------------------------------------
   Schritt 6 · Prüfung

   Die Modellausgabe ist unvertraute Eingabe. Sie kommt zwar durch ein
   Schema, aber ein Schema prüft Typen, nicht Sinn — und schon gar nicht,
   ob jemand über das Lernmaterial etwas eingeschleust hat.
   --------------------------------------------------------------------- */

const sauber = (s: unknown, max: number): string =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')   // Steuerzeichen
    // Zeichen neutralisieren statt Tags entfernen: /<[^>]*>/ verlangt ein
    // schließendes >, ein angefangenes `<img src=x onerror=` überlebt den
    // Ausdruck also unverändert.
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export function fragenPruefen(roh: RohFrage[], belege: Belegstelle[]): FertigeFrage[] {
  const fertig: FertigeFrage[] = [];

  for (const f of roh ?? []) {
    const frage = sauber(f?.frage, 2000);
    if (frage.length < 8) continue;

    if (!Array.isArray(f?.optionen) || f.optionen.length !== 4) continue;
    const optionen = f.optionen.map((o) => sauber(o, 500));
    if (optionen.some((o) => o.length === 0)) continue;
    if (new Set(optionen).size !== 4) continue;      // vier gleiche Antworten sind keine Frage

    const loesung = Number(f?.loesung);
    if (!Number.isInteger(loesung) || loesung < 0 || loesung > 3) continue;

    const nr = Number(f?.beleg);
    const beleg = Number.isInteger(nr) && nr >= 1 && nr <= belege.length
      ? belege[nr - 1] : null;

    fertig.push({ frage, optionen, loesung, erlaeuterung: sauber(f?.erlaeuterung, 3000), beleg });
  }
  return fertig;
}

/* ---------------------------------------------------------------------
   Schritt 7 · Doppelte

   Disjunkte Blöcke machen Dubletten unwahrscheinlich, nicht unmöglich:
   dieselbe Definition steht oft in Kapitel 1 und in der Zusammenfassung.
   Verglichen wird ein normalisierter Kern, nicht der Wortlaut.
   --------------------------------------------------------------------- */

const kern = (s: string) =>
  s.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, '')
    .split(' ').filter((w) => w.length > 3).sort().join(' ');

export function entdoppeln(fragen: FertigeFrage[]): FertigeFrage[] {
  const gesehen = new Set<string>();
  return fragen.filter((f) => {
    const k = kern(f.frage);
    if (gesehen.has(k)) return false;
    gesehen.add(k);
    return true;
  });
}

/* ---------------------------------------------------------------------
   Schritt 8 · Mischen der Lösungsposition

   Modelle setzen die richtige Antwort auffällig gern an die erste oder
   zweite Stelle. Wer das merkt, rät besser als er weiß — die Frage misst
   dann die Beobachtungsgabe. Also wird jede Option neu gewürfelt und die
   Lösungsnummer mitgeführt.
   --------------------------------------------------------------------- */

export function positionenMischen(f: FertigeFrage): FertigeFrage {
  const paare = f.optionen.map((text, i) => ({ text, richtig: i === f.loesung }));
  for (let i = paare.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [paare[i], paare[j]] = [paare[j], paare[i]];
  }
  return {
    ...f,
    optionen: paare.map((p) => p.text),
    loesung: paare.findIndex((p) => p.richtig),
  };
}

/* ---------------------------------------------------------------------
   Der Durchlauf
   --------------------------------------------------------------------- */

async function einStapel(
  block: Seite[], anzahl: number, fokus: Fokus,
): Promise<{ fragen: FertigeFrage[]; nutzung: Antwort }> {
  const { korpus, belege } = umranden(ausduennen(block, anzahl));

  let letzter = '';
  for (let versuch = 0; versuch < 2; versuch++) {
    try {
      const antwort = await einAufruf(korpus, anzahl, fokus);
      return { fragen: fragenPruefen(antwort.fragen, belege), nutzung: antwort };
    } catch (e) {
      letzter = (e as Error)?.message ?? 'unbekannt';
      if (!NOCHMAL.has(letzter) || versuch === 1) break;
      await schlafen(2000 + versuch * 3000);
    }
  }
  throw new Error(letzter);
}

/* Ein einfacher Schleusenlauf statt einer Bibliothek: `GLEICHZEITIG`
   Arbeiter ziehen sich Aufgaben von einem gemeinsamen Zeiger. */
async function nebenlaeufig<T>(
  aufgaben: (() => Promise<T>)[], breite: number,
): Promise<PromiseSettledResult<T>[]> {
  const aus: PromiseSettledResult<T>[] = new Array(aufgaben.length);
  let zeiger = 0;

  const arbeiter = async () => {
    for (;;) {
      const i = zeiger++;
      if (i >= aufgaben.length) return;
      try {
        aus[i] = { status: 'fulfilled', value: await aufgaben[i]() };
      } catch (e) {
        aus[i] = { status: 'rejected', reason: e };
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(breite, aufgaben.length) }, arbeiter),
  );
  return aus;
}

export async function satzErzeugen(
  alleSeiten: Seite[], anzahl: number, fokus: Fokus,
  melde: (fertig: number, gesamt: number) => void = () => {},
): Promise<Ergebnis> {
  const seiten = brauchbareSeiten(alleSeiten);
  if (!seiten.length) throw new Error('kein_text');

  const k = Math.max(1, Math.ceil(anzahl / FRAGEN_JE_STAPEL));
  const bloecke = bloeckeBilden(seiten, k);
  const je = verteilen(anzahl, bloecke.length);

  let erledigt = 0;
  melde(0, bloecke.length);

  const ergebnisse = await nebenlaeufig(
    bloecke.map((b, i) => async () => {
      try {
        return await einStapel(b, je[i], fokus);
      } finally {
        melde(++erledigt, bloecke.length);
      }
    }),
    GLEICHZEITIG,
  );

  const fragen: FertigeFrage[] = [];
  const fehler: string[] = [];
  let ein = 0, aus = 0, denk = 0, ok = 0;

  for (const r of ergebnisse) {
    if (r.status === 'fulfilled') {
      ok++;
      fragen.push(...r.value.fragen);
      ein  += r.value.nutzung.tokens_ein;
      aus  += r.value.nutzung.tokens_aus;
      denk += r.value.nutzung.tokens_denk;
    } else {
      fehler.push((r.reason as Error)?.message ?? 'unbekannt');
    }
  }

  /* Fällt jeder Stapel aus, ist der erste Grund der aussagekräftige.
     Er wird weitergereicht, damit der Nutzer bei einem erschöpften
     Kontingent etwas anderes liest als bei einem leeren Dokument. */
  if (!ok) throw new Error(fehler[0] ?? 'anbieter_leer');

  return {
    fragen: entdoppeln(fragen).slice(0, anzahl).map(positionenMischen),
    tokens_ein: ein, tokens_aus: aus, tokens_denk: denk,
    stapel: bloecke.length, stapel_ok: ok, fehler,
  };
}
