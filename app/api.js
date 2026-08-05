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

  if (/Invalid login credentials/i.test(roh)) return 'E-Mail oder Passwort stimmen nicht.';
  if (/Email not confirmed/i.test(roh))       return 'Bestätige zuerst den Link in deiner E-Mail.';
  if (/User already registered/i.test(roh))   return 'Für diese Adresse gibt es schon ein Konto. Melde dich an.';
  if (/Password should be at least/i.test(roh)) return 'Das Passwort braucht mindestens zehn Zeichen.';
  if (/(pwned|compromised|breach)/i.test(roh))  return 'Dieses Passwort taucht in bekannten Datenlecks auf. Wähle ein anderes.';
  if (/rate limit|too many/i.test(roh))       return 'Zu viele Versuche. Warte einen Moment.';

  // Die Trigger der Datenbank sprechen bereits Deutsch und in ganzen
  // Sätzen — die dürfen durch.
  if (/^Im Tarif |^Ein Dokument kann |^Eine Prüfung kann |^In diesen Unterlagen |^Unbekannte Prüfung/.test(roh)) return roh;

  console.error(e);
  return 'Das hat nicht geklappt. Versuch es noch einmal.';
}

/* ---------------------------------------------------------------------
   Konto
   --------------------------------------------------------------------- */

export const konto = {
  jetzt: () => sb.auth.getUser().then((r) => r.data.user ?? null),

  anmelden: (mail, wort) => sb.auth.signInWithPassword({ email: mail, password: wort }),

  registrieren: (mail, wort) =>
    sb.auth.signUp({ email: mail, password: wort, options: { emailRedirectTo: location.origin } }),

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

  /* Die Grenzen kommen aus der Datenbank, nicht aus einer Kopie im
     Browser. Eine zweite Liste hätte irgendwann andere Zahlen als die
     erste, und dann stimmt entweder die Anzeige nicht oder die Sperre. */
  grenzen: (tarif) => sb.rpc('tarifgrenzen', { t: tarif }).single(),

  /* Wie viele Fragensätze in diesem Monat schon entstanden sind. */
  monat: () => sb.rpc('mein_monat'),

  namenSetzen: async (name) => {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) throw new Error('Nicht angemeldet.');
    return sb.from('profil').update({ anzeigename: name }).eq('id', user.id);
  },
};

/* ---------------------------------------------------------------------
   Prüfungen — die Grundstruktur der App
   --------------------------------------------------------------------- */

export const pruefungen = {
  liste: () =>
    sb.from('pruefung')
      .select('id, name, erstellt_am')
      .order('erstellt_am', { ascending: true }),

  anlegen: (name) =>
    sb.from('pruefung').insert({ name }).select('id, name').single(),

  umbenennen: (id, name) =>
    sb.from('pruefung').update({ name }).eq('id', id),

  loeschen: (id) => sb.from('pruefung').delete().eq('id', id),

  /* Alle Kennzahlen einer Prüfung in einem Aufruf statt in fünf. */
  stand: (id) => sb.rpc('pruefung_stand', { p_pruefung: id }).single(),
};

/* ---------------------------------------------------------------------
   Unterlagen — hängen immer an genau einer Prüfung
   --------------------------------------------------------------------- */

export const unterlagen = {
  zuPruefung: (pruefung) =>
    sb.from('dokument')
      .select('id, titel, dateiname, seiten, zeichen, sprache, erstellt_am')
      .eq('pruefung', pruefung)
      .order('erstellt_am', { ascending: false }),

  /* seiten und zeichen fehlen hier mit Absicht: der Client hat auf diese
     Spalten kein Schreibrecht. Sie werden aus den tatsächlich
     eingefügten Textseiten errechnet. */
  anlegen: (pruefung, titel, dateiname, sprache) =>
    sb.from('dokument')
      .insert({ pruefung, titel, dateiname, sprache })
      .select('id').single(),

  seitenSchreiben: (dokument, seiten) =>
    sb.from('dokumentseite')
      .insert(seiten.map((s) => ({ dokument, seite: s.nr, text: s.text }))),

  umbenennen: (id, titel) => sb.from('dokument').update({ titel }).eq('id', id),

  loeschen: (id) => sb.from('dokument').delete().eq('id', id),
};

/* ---------------------------------------------------------------------
   Durchgänge und Fragen
   --------------------------------------------------------------------- */

export const saetze = {
  zuPruefung: (pruefung) =>
    sb.from('satz')
      .select('id, titel, fokus, anzahl, geliefert, stand, fortschritt, fehlertext, erstellt_am, fertig_am')
      .eq('pruefung', pruefung)
      .order('erstellt_am', { ascending: false }),

  /* Fertige Sätze einer Prüfung — das, woraus „Jetzt üben" wählt. */
  bereit: (pruefung) =>
    sb.from('satz')
      .select('id, titel, fokus, geliefert, erstellt_am')
      .eq('pruefung', pruefung)
      .eq('stand', 'fertig')
      .order('erstellt_am', { ascending: false }),

  /* Alles, was gerade entsteht — über alle Prüfungen hinweg. Der
     Beobachter fragt danach; deshalb ist es eine eigene, schmale
     Abfrage und nicht ein Filter auf einer großen Liste. */
  offene: () =>
    sb.from('satz')
      .select('id, titel, pruefung, stand, fortschritt, geliefert, fehlertext')
      .in('stand', ['wartet', 'laeuft'])
      .order('erstellt_am', { ascending: false }),

  einer: (id) =>
    sb.from('satz')
      .select('id, titel, pruefung, stand, fortschritt, geliefert, fehlertext')
      .eq('id', id).single(),

  loeschen: (id) => sb.from('satz').delete().eq('id', id),

  fragen: (satz) =>
    sb.from('frage')
      .select('id, nr, frage, optionen, loesung, erlaeuterung, beleg_seite, beleg_dokument')
      .eq('satz', satz).order('nr'),

  /* Der Vorschlag für den Regler. Läuft mit den Rechten des Aufrufers —
     eine fremde Prüfung zählt null Seiten. */
  hoechstzahl: (pruefung, fokus) =>
    sb.rpc('hoechstzahl_fragen', { p_pruefung: pruefung, p_fokus: fokus }),

  /* Bestellen. Der Wunschwert ist ein Vorschlag; die Edge Function
     rechnet die Grenze neu und deckelt. Welche Dokumente verwendet
     werden, entscheidet ausschließlich der Server: alle der Prüfung.

     Die Antwort kommt nach Bruchteilen einer Sekunde und heißt nur
     „angenommen". Ob und wann Fragen entstehen, sagt danach der Stand
     des Satzes — nicht diese Zusage. */
  bestellen: async (pruefung, fokus, anzahl) => {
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
      body: JSON.stringify({ pruefung, fokus, anzahl }),
    });

    const ergebnis = await antwort.json().catch(() => ({}));
    if (!antwort.ok) throw new Error(ergebnis?.fehler ?? 'Der Fragensatz konnte nicht bestellt werden.');
    return ergebnis;
  },
};

/* ---------------------------------------------------------------------
   Geräte für Benachrichtigungen

   Endpunkt und Schlüssel beschreiben genau einen Browser auf genau
   einem Gerät. Sie liegen unter dem Zeilenschutz wie alles andere; kein
   fremdes Konto kann sie lesen und damit auch niemand fremde Meldungen
   auslösen.
   --------------------------------------------------------------------- */

export const geraete = {
  liste: () =>
    sb.from('pushgeraet').select('id, bezeichnung, erstellt_am, zuletzt_ok')
      .order('erstellt_am', { ascending: false }),

  /* Erst löschen, dann anlegen — nicht upsert. Ein Upsert bräuchte ein
     UPDATE-Recht auf der Tabelle, und ein Gerät soll man neu anmelden
     können, aber nicht überschreiben: sonst ließe sich ein fremder
     Endpunkt an einen bestehenden Eintrag heften. */
  anmelden: async (abo, bezeichnung) => {
    await sb.from('pushgeraet').delete().eq('endpunkt', abo.endpoint);
    return sb.from('pushgeraet').insert({
      endpunkt: abo.endpoint,
      p256dh:   abo.keys.p256dh,
      geheim:   abo.keys.auth,
      bezeichnung,
    }).select('id').single();
  },

  abmelden: (endpunkt) => sb.from('pushgeraet').delete().eq('endpunkt', endpunkt),
};

export const durchgaenge = {
  beginnen: (satz) => sb.from('durchgang').insert({ satz }).select('id').single(),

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

  /* Die letzten Durchgänge einer Prüfung — für die Statistik. */
  zuPruefung: (pruefung) =>
    sb.from('durchgang')
      .select('id, satz, begonnen, beendet, punkte, gesamt, satz!inner(pruefung, fokus)')
      .eq('satz.pruefung', pruefung)
      .not('beendet', 'is', null)
      .order('begonnen', { ascending: false })
      .limit(20),
};
