# Quire · Warum die Bestätigungsmail im Spam landet

Und was dagegen hilft. Kurzfassung: es liegt nicht am Text der Mail,
sondern daran, dass sie von einer Adresse kommt, für die du nichts
beweisen kannst.

---

## Warum es passiert

Supabase verschickt Bestätigungs- und Wiederherstellungsmails im
Auslieferungszustand über einen **gemeinsamen Absender**, den sich alle
Projekte auf der Plattform teilen. Aus Sicht eines Spamfilters bedeutet
das:

* Der Absender gehört nicht zu deiner Domain. Es gibt keinen
  SPF-Eintrag, keine DKIM-Signatur und kein DMARC, mit dem sich prüfen
  ließe, dass du diese Mail schicken durftest.
* Der Ruf der sendenden IP-Adresse ist der Durchschnitt aus tausenden
  fremden Projekten — darunter zwangsläufig einige, die tatsächlich
  Unerwünschtes verschicken.
* Für dieses Konto gibt es beim Empfänger keine Historie.

Supabase sagt das auch selbst deutlich: Der eingebaute Versand ist
gedacht *„für erste Schritte, zum Einrichten und Testen von Vorlagen, für
Spielprojekte und Demos"*, mit **keiner Zusage zu Zustellung oder
Verfügbarkeit** und einer Grenze von zwei Nachrichten je Stunde. Er ist
kein Produktionsversand, und es hilft nichts, ihn dazu machen zu wollen.

---

## Was hilft

Eine eigene Domain und ein Versanddienst, der auf ihr signiert. Drei
Einträge im DNS, und die Mail kommt an.

### Schritt 1 · Domain

Falls noch keine da ist: Cloudflare hat unter **Domains →
Registrations** eine Registrierung zum Selbstkostenpreis, meist 10 bis
15 € im Jahr. Der Vorteil, wenn sie dort liegt: das DNS ist derselbe
Ort, an dem auch die Seite läuft, und die drei Einträge unten sind fünf
Minuten Arbeit.

Etwas wie `quire.app`, `quire.de`, `quireapp.de`. Der Name der Domain ist
für die Zustellung gleichgültig — dass sie dir gehört, ist der Punkt.

### Schritt 2 · Versanddienst

Für die Menge, um die es hier geht, sind alle kostenlos:

| Dienst | Frei | Danach |
|---|---|---|
| **Resend** | 3 000 Mails im Monat, 100 am Tag | 20 $ für 50 000 |
| Brevo | 300 am Tag | ab 9 € |
| Postmark | 100 im Monat | 15 $ für 10 000 |
| AWS SES | 3 000 im Monat (12 Monate) | 0,10 $ je 1 000 |

**Empfehlung: Resend.** Nicht wegen des Preises — der ist überall
ähnlich —, sondern weil die Einrichtung aus drei DNS-Einträgen besteht,
die die Oberfläche fertig zum Kopieren anzeigt, und weil dort ein
Protokoll je Mail einsehbar ist. Wenn eine Bestätigung nicht ankommt,
willst du nachsehen können, ob sie abgelehnt oder nur nicht geöffnet
wurde.

AWS SES ist die billigste Lösung bei großen Mengen und die
umständlichste bei kleinen: der Zugang startet in einer Sandbox, aus der
man sich herausbeantragen muss.

### Schritt 3 · Die drei DNS-Einträge

Der Dienst zeigt sie an; hier steht, was sie bedeuten, damit du sie nicht
blind einträgst.

**SPF** — ein TXT-Eintrag auf der Domain. Er sagt: *diese Server dürfen
in meinem Namen senden.*

```
TXT   @   v=spf1 include:_spf.resend.com ~all
```

Wichtig: es darf nur **einen** SPF-Eintrag je Domain geben. Existiert
schon einer, wird das `include:` in den vorhandenen hineingeschrieben,
nicht daneben.

**DKIM** — ein TXT-Eintrag mit einem öffentlichen Schlüssel. Der Dienst
signiert jede Mail; der Empfänger prüft die Signatur gegen diesen
Eintrag. Damit ist bewiesen, dass die Mail unterwegs nicht verändert
wurde und tatsächlich von dir stammt.

```
TXT   resend._domainkey   p=MIGfMA0GCSqGSIb3...
```

**DMARC** — ein TXT-Eintrag, der sagt, was mit Mails geschehen soll, die
SPF und DKIM nicht bestehen.

```
TXT   _dmarc   v=DMARC1; p=none; rua=mailto:dmarc@deine-domain.de
```

Fang mit `p=none` an. Das heißt „nichts ablehnen, aber berichten" — du
bekommst Berichte und siehst, ob alles sauber signiert wird. Nach zwei
bis vier Wochen ohne Auffälligkeiten auf `p=quarantine` und später auf
`p=reject`. Wer sofort mit `p=reject` startet und irgendwo einen Tippfehler
hat, verliert Mails, ohne es zu merken.

Wenn die Domain bei Cloudflare liegt: **Der Wolkenschalter muss bei
diesen Einträgen grau sein** (DNS only). TXT-Einträge werden ohnehin
nicht über den Proxy geführt, aber bei einem MX-Eintrag ist es ein
klassischer Fehler.

### Schritt 4 · In Supabase eintragen

**Authentication → Emails → SMTP Settings → Enable Custom SMTP**

| Feld | Wert bei Resend |
|---|---|
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | der API-Schlüssel |
| Sender email | `bestaetigung@deine-domain.de` |
| Sender name | `Quire` |

Danach unter **Rate Limits** die Grenze hochsetzen; nach dem Umstellen
steht sie zunächst bei 30 Mails je Stunde.

### Schritt 5 · Nachsehen, ob es wirkt

Schick dir eine Bestätigungsmail und prüfe im Quelltext der empfangenen
Nachricht die Kopfzeile `Authentication-Results`. Da muss dreimal `pass`
stehen:

```
spf=pass   dkim=pass   dmarc=pass
```

Fehlt eines davon, ist der zugehörige DNS-Eintrag falsch oder noch nicht
verteilt — bis zu 24 Stunden Geduld sind normal, meist geht es in
Minuten.

Unabhängige Prüfung: eine Mail an die Adresse schicken, die
`mail-tester.com` anzeigt. Das Werkzeug vergibt eine Note von 10 und
sagt, was fehlt.

---

## Was am Text der Mail hilft — und was nicht

Die drei DNS-Einträge sind neunzig Prozent der Miete. Der Rest:

**Hilft:**

* Ein Absender, der nach einer Person aussieht: `bestaetigung@` oder
  `hallo@`, nicht `noreply@`. Filter bewerten `noreply` messbar schlechter,
  und es ist ohnehin unhöflich, eine Adresse zu nennen, an die man nicht
  schreiben kann.
* Eine Betreffzeile ohne Ausrufezeichen und ohne Großbuchstaben.
* Ein Textteil neben dem HTML-Teil. Eine reine HTML-Mail ohne
  Alternativtext ist ein Spam-Signal.
* Der Grund der Mail im ersten Satz. „Du hast bei Quire ein Konto
  angelegt. Bestätige deine Adresse mit diesem Link."

**Hilft nicht:**

* Das Wort „kostenlos" zu vermeiden. Diese Ära der Filter ist zwanzig
  Jahre vorbei.
* Bilder wegzulassen.
* Den Link zu verkürzen — im Gegenteil, Kurz-URLs sind ein Spam-Signal.

---

## Der Aufwand, ehrlich

| | |
|---|---|
| Domain registrieren | 5 Minuten, ~12 € im Jahr |
| Resend anlegen und Domain hinterlegen | 10 Minuten, 0 € |
| Drei DNS-Einträge | 5 Minuten |
| Warten, bis das DNS verteilt ist | Minuten bis Stunden |
| In Supabase eintragen | 5 Minuten |

Eine halbe Stunde. Danach kommen die Mails im Posteingang an, und Quire
kann Konten für Leute anlegen, die nicht in deinem Supabase-Team sind —
was mit dem eingebauten Versand ohnehin nicht ginge.
