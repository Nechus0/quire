/* =====================================================================
   Quire · Text aus Dateien gewinnen

   Kein Bildschirm mehr, nur noch Werkzeug: Unterlagen werden innerhalb
   einer Prüfung verwaltet (siehe pruefungen.js).

   Aus dem PDF wird der Text auf diesem Gerät gewonnen. Die Datei selbst
   verlässt den Rechner nie und wird nirgends gespeichert — das spart
   nicht nur Platz, es nimmt der App die gesamte Angriffsfläche
   „Dateiablage ohne Regeln".
   ===================================================================== */

export const MB = 1024 * 1024;
const MAX_BYTES = 25 * MB;
const MIN_ZEICHEN = 400;   // darunter zählt eine Seite als leer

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

function saubereSeite(t) {
  return (t || '').normalize('NFC')
    .replace(/­/g, '')                       // weiches Trennzeichen
    .replace(/-\n(?=[a-zäöüß])/g, '')             // Trennstriche am Zeilenende
    .replace(/[ \t ]+/g, ' ')
    .split('\n').map((z) => z.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* Liefert die brauchbaren Seiten als [{ nr, text }] — bereits gefiltert,
   damit die Aufrufstelle sich darum nicht kümmern muss. */
export async function textGewinnen(datei, melde) {
  const name = datei.name.toLowerCase();

  if (datei.size > MAX_BYTES) {
    throw new Error(`Die Datei ist ${(datei.size / MB).toFixed(1)} MB groß. Mehr als 25 MB nimmt Quire nicht an.`);
  }

  let roheSeiten;

  if (!name.endsWith('.pdf')) {
    const roher = saubereSeite(await datei.text());
    roheSeiten = [];
    for (let i = 0; i < roher.length; i += 3000) roheSeiten.push(roher.slice(i, i + 3000));
    if (!roheSeiten.length) roheSeiten = [roher];
  } else {
    const m = await pdfWerkzeug();
    let buch;
    try {
      buch = await m.getDocument({
        data: await datei.arrayBuffer(),
        isEvalSupported: false,        // kein eval aus fremdem PDF heraus
        useSystemFonts: true,
        disableAutoFetch: true,
      }).promise;
    } catch (x) {
      if (/password/i.test(String(x?.message))) {
        throw new Error('Diese PDF ist mit einem Passwort geschützt. Entferne den Schutz und versuch es noch einmal.');
      }
      throw new Error('Diese PDF lässt sich nicht lesen.');
    }

    roheSeiten = [];
    for (let i = 1; i <= buch.numPages; i++) {
      const s = await buch.getPage(i);
      const t = await s.getTextContent();
      let zeile = '', aus = '';
      for (const p of t.items) {
        if (p.str) zeile += p.str;
        if (p.hasEOL) { aus += zeile.trim() + '\n'; zeile = ''; }
      }
      aus += zeile;
      roheSeiten.push(saubereSeite(aus));
      if (melde && i % 5 === 0) melde(i, buch.numPages);
    }
    if (melde) melde(buch.numPages, buch.numPages);
  }

  return roheSeiten
    .map((text, i) => ({ nr: i + 1, text }))
    .filter((s) => s.text.length >= MIN_ZEICHEN);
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
