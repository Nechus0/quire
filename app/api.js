/* =====================================================================
   Quire · Datenzugriff

   Jeder Zugriff auf Datenbank und Edge Function läuft durch diese Datei.
   Der Grund ist nicht Ordnungsliebe: wenn es genau eine Stelle gibt, an
   der Daten das Haus verlassen, gibt es auch genau eine Stelle, die man
   auf Sicherheit prüfen muss.

   Was hier steht, ist öffentlich, und das ist in Ordnung: der
   publishable key darf im Browser stehen. Er allein kann nichts —
   jede Zeile hängt am Zeilenschutz in Postgres.
   ===================================================================== */

const SB_URL = 'https://naqqlhxizefmegwvdlop.supabase.co';
const SB_KEY = 'sb_publishable_iWBcgZcDPXbpi0QBp9yBKg_lkWTwHLh';

export const sb = window.supabase.createClient(SB_URL, SB_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
});

/* ---------------------------------------------------------------------
   Fehlertexte

   Rohe Datenbankfehler gehören nicht auf den Bildschirm: sie verraten
   Tabellennamen und Spalten. Bekannte Fälle bekommen einen Satz, der
   sagt, was zu tun ist; alles andere bleibt allgemein und steht im Log.
   --------------------------------------------------------------------- */

export function fehlertext(e) {
  const roh = String(e?.message ?? e ?? '');

  if (/Invalid login credentials/i.test(roh))
    return 'E-Mail oder Passwort stimmen nicht.';
  if (/Email not confirmed/i.test(roh))
    return 'Bestätige zuerst den Link in deiner E-Mail.';
  if (/User already registered/i.test(roh))
    return 'Für diese Adresse gibt es schon ein Konto. Melde dich an.';
  if (/Password should be at least/i.test(roh))
    return 'Das Passwort braucht mindestens zehn Zeichen.';
  if (/(pwned|compromised|breach)/i.test(roh))
    return 'Dieses Passwort taucht in bekannten Datenlecks auf. Wähle ein anderes.';
  if (/rate limit|too many/i.test(roh))
    return 'Zu viele Versuche. Warte einen Moment.';

  // Die Trigger der Datenbank sprechen bereits Deutsch und in ganzen
  // Sätzen — die dürfen durch.
  if (/^Im Tarif |^Ein Dokument kann |^In diesen Unterlagen /.test(roh)) return roh;

  console.error(e);
  return 'Das hat nicht geklappt. Versuch es noch einmal.';
}

/* ---------------------------------------------------------------------
   Konto
   --------------------------------------------------------------------- */

export const konto = {
  jetzt: () => sb.auth.getUser().then((r) => r.data.user ?? null),

  anmelden: (mail, wort) =>
    sb.auth.signInWithPassword({ email: mail, password: wort }),

  registrieren: (mail, wort) =>
    sb.auth.signUp({
      email: mail,
      password: wort,
      options: { emailRedirectTo: location.origin },
    }),

  passwortVergessen: (mail) =>
    sb.auth.resetPasswordForEmail(mail, { redirectTo: location.origin }),

  passwortSetzen: (wort) => sb.auth.updateUser({ password: wort }),

  abmelden: () => sb.auth.signOut(),

  /* Tarif und Tagesverbrauch stehen als Nur-Lese-Spalten in profil. Sie
     dienen der Anzeige; entschieden wird serverseitig. */
  profil: () =>
    sb.from('profil')
      .select('anzeigename, tarif, saetze_heute, fragen_heute, stand_tag')
      .single(),

  /* Ohne .eq() würde der Zeilenschutz das UPDATE ohnehin auf die eigene
     Zeile begrenzen. Die Bedingung steht trotzdem da, damit die Absicht
     im Code steht und nicht nur in der Datenbank. */
  namenSetzen: async (name) => {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) throw new Error('Nicht angemeldet.');
    return sb.from('profil').update({ anzeigename: name }).eq('id', user.id);
  },
};

/* ---------------------------------------------------------------------
   Unterlagen
   --------------------------------------------------------------------- */

export const unterlagen = {
  liste: () =>
    sb.from('dokument')
      .select('id, titel, dateiname, seiten, zeichen, sprache, erstellt_am')
      .order('erstellt_am', { ascending: false }),

  /* seiten und zeichen fehlen hier mit Absicht: der Client hat auf diese
     Spalten kein Schreibrecht. Sie werden aus den tatsächlich
     eingefügten Textseiten errechnet. */
  anlegen: (titel, dateiname, sprache) =>
    sb.from('dokument')
      .insert({ titel, dateiname, sprache })
      .select('id').single(),

  seitenSchreiben: (dokument, seiten) =>
    sb.from('dokumentseite')
      .insert(seiten.map((s) => ({ dokument, seite: s.nr, text: s.text }))),

  umbenennen: (id, titel) => sb.from('dokument').update({ titel }).eq('id', id),

  loeschen: (id) => sb.from('dokument').delete().eq('id', id),
};

/* ---------------------------------------------------------------------
   Fragensätze
   --------------------------------------------------------------------- */

export const saetze = {
  liste: () =>
    sb.from('satz')
      .select('id, titel, fokus, anzahl, stand, fehlertext, erstellt_am, fertig_am')
      .order('erstellt_am', { ascending: false }),

  fragen: (satz) =>
    sb.from('frage')
      .select('id, nr, frage, optionen, loesung, erlaeuterung, beleg_seite, beleg_dokument')
      .eq('satz', satz).order('nr'),

  loeschen: (id) => sb.from('satz').delete().eq('id', id),

  /* Der Vorschlag für den Regler. Die Funktion läuft mit den Rechten des
     Aufrufers — wer fremde Kennungen einsetzt, zählt null Seiten. */
  hoechstzahl: (quellen, fokus) =>
    sb.rpc('hoechstzahl_fragen', { p_quellen: quellen, p_fokus: fokus }),

  /* Bestellen. Der Wunschwert ist ein Vorschlag; die Edge Function
     rechnet die Grenze neu und deckelt. */
  bestellen: async (quellen, fokus, anzahl) => {
    const { data: sitzung } = await sb.auth.getSession();
    const jwt = sitzung?.session?.access_token;
    if (!jwt) throw new Error('Nicht angemeldet.');

    const antwort = await fetch(`${SB_URL}/functions/v1/fragen-erzeugen`, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${jwt}`,
        'apikey': SB_KEY,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ quellen, fokus, anzahl }),
    });

    const ergebnis = await antwort.json().catch(() => ({}));
    if (!antwort.ok) throw new Error(ergebnis?.fehler ?? 'Der Satz konnte nicht erzeugt werden.');
    return ergebnis;
  },
};

/* ---------------------------------------------------------------------
   Durchgänge
   --------------------------------------------------------------------- */

export const durchgaenge = {
  beginnen: (satz) =>
    sb.from('durchgang').insert({ satz }).select('id').single(),

  antworten: (durchgang, zeilen) =>
    sb.from('antwort').insert(
      zeilen.map((z) => ({
        durchgang, frage: z.frage, gewaehlt: z.gewaehlt,
        richtig: z.richtig, dauer_ms: z.dauer,
      })),
    ),

  beenden: (id, punkte, gesamt) =>
    sb.from('durchgang')
      .update({ beendet: new Date().toISOString(), punkte, gesamt })
      .eq('id', id),

  verlauf: () =>
    sb.from('durchgang')
      .select('id, satz, begonnen, beendet, punkte, gesamt')
      .not('beendet', 'is', null)
      .order('begonnen', { ascending: false })
      .limit(50),
};
