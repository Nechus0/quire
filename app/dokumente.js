/* =====================================================================
   Quire · Text aus Dateien gewinnen

   Kein Bildschirm, nur Werkzeug: Unterlagen werden innerhalb einer
   Prüfung verwaltet (siehe pruefungen.js).

   Der Text wird auf diesem Gerät gewonnen. Die Datei selbst verlässt den
   Rechner nie und wird nirgends gespeichert — das spart nicht nur Platz,
   es nimmt der App die gesamte Angriffsfläche „Dateiablage ohne Regeln".
   Auf dem Server gibt es keinen Datei-Parser, den jemand angreifen
   könnte, weil dort nie eine Datei ankommt.

   Was hier hereinkommt, ist eine Datei von unbekannter Herkunft. Also:

   · Erkannt wird am Dateikopf, nicht an der Endung. Die Endung bestimmt
     der Nutzer, den Dateikopf bestimmt das Programm, das die Datei
     geschrieben hat.
   · Was nicht erkannt wird, wird abgelehnt — mit einem Satz, der sagt,
     was zu tun ist. Vorher wurde alles, was nicht `.pdf` hieß, als Text
     gelesen: ein Word-Dokument ergab dabei ein Stück ZIP-Binärmüll, das
     die Prüfung „mehr als 400 Zeichen" bestand und hochgeladen wurde.
   · Es gibt Obergrenzen für Seitenzahl und Zeichen je Seite. Eine PDF
     mit 40 000 Seiten ist kein Skript, sondern ein Angriff auf das
     Telefon des Nutzers.
   ===================================================================== */

export const MB = 1024 * 1024;

const MAX_BYTES    = 25 * MB;
const MAX_SEITEN   = 1200;      // darüber ist es kein Lernmaterial mehr
const MAX_JE_SEITE = 40_000;    // eine Seite mit mehr Zeichen ist ein Fehler
const MIN_ABSCHNITT = 400;      // so viel Text braucht ein Abschnitt

/* ---------------------------------------------------------------------
   Was ist das für eine Datei?

   Am Anfang jeder Datei stehen ein paar Bytes, die das schreibende
   Programm hinterlassen hat. Sie sind nicht fälschungssicher — aber sie
   verhindern das Wahrscheinliche: dass jemand ein Word-Dokument in
   `skript.pdf` umbenennt oder umgekehrt.
   --------------------------------------------------------------------- */

async function artBestimmen(datei) {
  const kopf = new Uint8Array(await datei.slice(0, 8).arrayBuffer());
  const ist = (...bytes) => bytes.every((b, i) => kopf[i] === b);

  if (ist(0x25, 0x50, 0x44, 0x46)) return 'pdf';                    // %PDF
  if (ist(0x50, 0x4b, 0x03, 0x04)) return 'zip';                    // PK..
  if (ist(0xd0, 0xcf, 0x11, 0xe0)) return 'alt-office';             // .doc/.ppt/.xls
  if (ist(0x7b, 0x5c, 0x72, 0x74)) return 'rtf';                    // {\rt
  return 'text';
}

const AUSWEG = {
  'alt-office':
    'Das ist ein Dokument im alten Office-Format. Öffne es und speichere '
    + 'es als PDF oder als neueres Word-Dokument (.docx).',
  rtf:
    'Rich Text (.rtf) kann Quire nicht lesen. Speichere die Datei als PDF '
    + 'oder als Word-Dokument (.docx).',
};

/* ---------------------------------------------------------------------
   ZIP von Hand

   docx, pptx und odt sind ZIP-Archive mit XML darin. Der Browser bringt
   alles mit, was man dafür braucht: `DecompressionStream` beherrscht
   deflate seit Jahren. Eine Bibliothek dafür einzubinden hieße, für
   dreißig Zeilen Code hunderte Kilobyte fremden Code auszuliefern — und
   in einer App, deren ganze Sicherheitsidee an einer engen
   Content-Security-Policy und einer kurzen Abhängigkeitsliste hängt,
   ist das ein schlechter Tausch.
   --------------------------------------------------------------------- */

async function zipEintrag(bytes, pfad) {
  const sicht = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Das Ende des Zentralverzeichnisses steht am Dateiende, hinter einem
  // Kommentar unbekannter Länge. Also rückwärts nach der Signatur suchen.
  let ende = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i--) {
    if (sicht.getUint32(i, true) === 0x06054b50) { ende = i; break; }
  }
  if (ende < 0) throw new Error('kaputt');

  const anzahl = sicht.getUint16(ende + 10, true);
  let zeiger   = sicht.getUint32(ende + 16, true);
  const namen  = [];

  for (let i = 0; i < anzahl; i++) {
    if (sicht.getUint32(zeiger, true) !== 0x02014b50) break;
    const verfahren = sicht.getUint16(zeiger + 10, true);
    const gepackt   = sicht.getUint32(zeiger + 20, true);
    const nameLaenge  = sicht.getUint16(zeiger + 28, true);
    const extraLaenge = sicht.getUint16(zeiger + 30, true);
    const kommLaenge  = sicht.getUint16(zeiger + 32, true);
    const ortLokal    = sicht.getUint32(zeiger + 42, true);
    const name = new TextDecoder().decode(
      bytes.subarray(zeiger + 46, zeiger + 46 + nameLaenge));

    namen.push({ name, verfahren, gepackt, ortLokal });
    zeiger += 46 + nameLaenge + extraLaenge + kommLaenge;
  }

  const treffer = typeof pfad === 'function'
    ? namen.filter((e) => pfad(e.name))
    : namen.filter((e) => e.name === pfad);

  const aus = [];
  for (const e of treffer) {
    // Der lokale Kopf wiederholt Name und Extra — und zwar mit anderen
    // Längen als das Zentralverzeichnis. Also von dort lesen.
    const nl = sicht.getUint16(e.ortLokal + 26, true);
    const el = sicht.getUint16(e.ortLokal + 28, true);
    const beginn = e.ortLokal + 30 + nl + el;
    const roh = bytes.subarray(beginn, beginn + e.gepackt);

    let entpackt;
    if (e.verfahren === 0) {
      entpackt = roh;
    } else if (e.verfahren === 8) {
      const strom = new Blob([roh]).stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      entpackt = new Uint8Array(await new Response(strom).arrayBuffer());
    } else {
      continue;                       // unbekanntes Verfahren: überspringen
    }
    aus.push({ name: e.name, text: new TextDecoder().decode(entpackt) });
  }
  return aus;
}

/* XML zu Text. Kein DOMParser: der würde Entitäten auflösen und
   Namensräume verarbeiten, die wir nicht brauchen, und er ist bei
   fremden Dateien die größere Angriffsfläche. Hier reicht, Absätze zu
   Zeilenumbrüchen zu machen und die Marken zu entfernen. */
function xmlZuText(xml, absatzMarken) {
  let t = xml;
  for (const m of absatzMarken) t = t.split(m).join('\n');
  return t
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

async function ausZip(datei, name) {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  let teile;
  try { teile = await zipEintrag(bytes, () => true); }
  catch { throw new Error('Diese Datei lässt sich nicht lesen.'); }

  const hole = (p) => teile.find((t) => t.name === p)?.text;

  // Word
  const doc = hole('word/document.xml');
  if (doc) return absaetzeZuSeiten(xmlZuText(doc, ['</w:p>', '</w:tr>']));

  // PowerPoint: eine Folie ist eine Seite. Das ist die natürliche
  // Einheit — und die Nummerierung stimmt dann mit dem überein, was der
  // Nutzer sieht.
  const folien = teile
    .filter((t) => /^ppt\/slides\/slide\d+\.xml$/.test(t.name))
    .sort((a, b) => Number(a.name.match(/\d+/)[0]) - Number(b.name.match(/\d+/)[0]));
  if (folien.length) {
    return folien.map((f, i) => ({
      nr: i + 1, text: saubereSeite(xmlZuText(f.text, ['</a:p>'])),
    }));
  }

  // OpenDocument
  const odt = hole('content.xml');
  if (odt) return absaetzeZuSeiten(xmlZuText(odt, ['</text:p>', '</text:h>']));

  if (/\.(xlsx|numbers)$/.test(name)) {
    throw new Error('Aus einer Tabelle kann Quire keine Fragen bilden. '
      + 'Speichere den Inhalt als PDF oder als Text.');
  }
  throw new Error('Dieses Dateiformat kann Quire nicht lesen. '
    + 'PDF, Word (.docx), PowerPoint (.pptx), Text und Markdown gehen.');
}

/* ---------------------------------------------------------------------
   Fließtext in Seiten schneiden

   Für Formate ohne Seitenbegriff. 3000 Zeichen sind ungefähr eine dicht
   gesetzte Seite; geschnitten wird an Absatzgrenzen, damit kein Satz
   mitten entzweigeht.
   --------------------------------------------------------------------- */

function absaetzeZuSeiten(roh) {
  const text = saubereSeite(roh);
  const absaetze = text.split(/\n{2,}|\n/);
  const seiten = [];
  let laufend = '';

  for (const a of absaetze) {
    if (laufend.length + a.length > 3000 && laufend) {
      seiten.push(laufend.trim());
      laufend = '';
    }
    laufend += a + '\n';
  }
  if (laufend.trim()) seiten.push(laufend.trim());
  return seiten.map((t, i) => ({ nr: i + 1, text: t }));
}

function saubereSeite(t) {
  return (t || '').normalize('NFC')
    .replace(/­/g, '')                      // weiches Trennzeichen
    .replace(/-\n(?=[a-zäöüß])/g, '')            // Trennstriche am Zeilenende
    .replace(/[ \t ]+/g, ' ')
    .split('\n').map((z) => z.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_JE_SEITE);
}

/* ---------------------------------------------------------------------
   PDF
   --------------------------------------------------------------------- */

let PDFJS = null;

async function pdfWerkzeug() {
  if (PDFJS) return PDFJS;
  const m = await import('../vendor/pdf.mjs');
  // Gegen die URL dieses Moduls auflösen, nicht gegen die Seite: sonst
  // stimmt der Pfad nur, solange die App im Wurzelverzeichnis liegt.
  m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.mjs', import.meta.url).href;
  PDFJS = m;
  return m;
}

async function ausPdf(datei, melde) {
  const m = await pdfWerkzeug();
  let buch;
  try {
    buch = await m.getDocument({
      data: await datei.arrayBuffer(),
      isEvalSupported: false,     // kein eval aus fremdem PDF heraus
      enableScripting: false,     // PDFs dürfen JavaScript enthalten. Nicht hier.
      enableXfa: false,           // XFA-Formulare sind eine eigene Sprache
      disableAutoFetch: true,     // nichts nachladen
      useSystemFonts: true,
    }).promise;
  } catch (x) {
    if (/password/i.test(String(x?.message))) {
      throw new Error('Diese PDF ist mit einem Passwort geschützt. '
        + 'Entferne den Schutz und versuch es noch einmal.');
    }
    throw new Error('Diese PDF lässt sich nicht lesen.');
  }

  if (buch.numPages > MAX_SEITEN) {
    throw new Error(`Diese PDF hat ${buch.numPages} Seiten. `
      + `Quire nimmt bis zu ${MAX_SEITEN} — teile sie auf.`);
  }

  const seiten = [];
  for (let i = 1; i <= buch.numPages; i++) {
    const s = await buch.getPage(i);
    const t = await s.getTextContent();
    let zeile = '', aus = '';
    for (const p of t.items) {
      if (p.str) zeile += p.str;
      if (p.hasEOL) { aus += zeile.trim() + '\n'; zeile = ''; }
    }
    aus += zeile;
    seiten.push({ nr: i, text: saubereSeite(aus) });
    if (melde && i % 5 === 0) melde(i, buch.numPages);
    // Dem Hauptstrang zwischendurch Luft geben, sonst friert die
    // Oberfläche bei langen Dokumenten ein.
    if (i % 25 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  if (melde) melde(buch.numPages, buch.numPages);
  return seiten;
}

/* ---------------------------------------------------------------------
   Kurze Seiten zusammenfassen statt wegwerfen

   Das war ein Denkfehler mit Folgen. Bisher flog jede Seite unter 400
   Zeichen heraus. Das trifft genau die Unterlagen, für die diese App
   gemacht ist:

   · Eine Foliensammlung hat 100 bis 200 Zeichen je Folie — davon wäre
     nichts übrig geblieben, und die Fehlermeldung hätte behauptet, in
     der Datei stehe kein Text.
   · Eine Vokabelliste hat kurze Zeilen und oft kurze Seiten. Dasselbe.
   · Ein Buch mit einer Abbildung je Seite ebenso.

   Richtig ist: eine zu kurze Seite ist kein Müll, sie ist nur zu klein
   als eigener Abschnitt. Aufeinanderfolgende kurze Seiten werden deshalb
   zu einem Abschnitt zusammengelegt. Die Belegstelle zeigt dann auf die
   erste Seite der Gruppe — die, ab der man nachschlagen muss.

   Wirklich leere Seiten (unter 25 Zeichen: Kapiteltrenner, Leerseiten)
   fliegen weiterhin raus, weil sie einen Abschnitt nur verwässern.
   --------------------------------------------------------------------- */

const FAST_LEER = 25;

export function abschnitteBilden(seiten) {
  const aus = [];
  let gruppe = null;

  for (const s of seiten) {
    const text = (s.text || '').trim();
    if (text.length < FAST_LEER) continue;

    if (text.length >= MIN_ABSCHNITT) {
      if (gruppe) { aus.push(gruppe); gruppe = null; }
      aus.push({ nr: s.nr, text });
      continue;
    }

    if (!gruppe) gruppe = { nr: s.nr, text };
    else gruppe.text += '\n\n' + text;

    if (gruppe.text.length >= MIN_ABSCHNITT) { aus.push(gruppe); gruppe = null; }
  }

  // Der letzte Rest kommt mit, wenn er für sich steht oder wenn es sonst
  // gar nichts gäbe — eine einzelne Folie ist besser als eine leere App.
  if (gruppe && (aus.length === 0 || gruppe.text.length >= FAST_LEER * 4)) {
    aus.push(gruppe);
  }
  return aus;
}

/* ---------------------------------------------------------------------
   Der eine Einstieg
   --------------------------------------------------------------------- */

export async function textGewinnen(datei, melde) {
  if (datei.size > MAX_BYTES) {
    throw new Error(`Die Datei ist ${(datei.size / MB).toFixed(1)} MB groß. `
      + 'Mehr als 25 MB nimmt Quire nicht an.');
  }
  if (!datei.size) throw new Error('Diese Datei ist leer.');

  const name = datei.name.toLowerCase();
  const art  = await artBestimmen(datei);

  if (AUSWEG[art]) throw new Error(AUSWEG[art]);

  let seiten;
  if (art === 'pdf')       seiten = await ausPdf(datei, melde);
  else if (art === 'zip')  seiten = await ausZip(datei, name);
  else                     seiten = absaetzeZuSeiten(await datei.text());

  const abschnitte = abschnitteBilden(seiten);

  if (!abschnitte.length) {
    throw new Error(art === 'pdf'
      ? 'In dieser PDF steht kein auslesbarer Text. Bei eingescannten oder '
        + 'handschriftlichen Seiten ist das Bild alles, was da ist — dagegen '
        + 'hilft nur eine Texterkennung (OCR) vor dem Hochladen.'
      : 'In dieser Datei steht kein auslesbarer Text.');
  }
  return abschnitte;
}

/* Grobe Spracherkennung. Sie muss nicht stimmen — sie hilft dem Modell
   nur, in der richtigen Sprache zu formulieren. */
export function spracheRaten(seiten) {
  const p = seiten.slice(0, 5).map((s) => s.text).join(' ').slice(0, 20000).toLowerCase();
  const zaehle = (woerter) => woerter.reduce(
    (n, w) => n + (p.match(new RegExp(`\\b${w}\\b`, 'g'))?.length ?? 0), 0);
  const punkte = {
    de: zaehle(['der', 'die', 'das', 'und', 'nicht', 'werden', 'einer']),
    en: zaehle(['the', 'and', 'that', 'with', 'which', 'shall']),
    fr: zaehle(['les', 'des', 'que', 'pour', 'dans', 'être']),
  };
  return Object.entries(punkte).sort((a, b) => b[1] - a[1])[0][0];
}
