# Quire · Was noch zu tun ist

Alles Gebaute steht. Es fehlen drei Handgriffe, die nur du machen kannst,
weil sie deine Konten betreffen.

---

## 1. Auf GitHub hochladen

Das leere private Repo `Nechus0/quire` gibt es schon. Im entpackten Ordner:

```sh
cd "Testtrainer AI/quire"

# Vorher prüfen, dass nichts Geheimes mitgeht
npx gitleaks-cli detect --no-git    # oder: brew install gitleaks && gitleaks detect --no-git
git ls-files 2>/dev/null | grep -i '\.env'      # muss leer bleiben

git init
git add .
git commit -m "Quire: Grundgerüst, Gestaltung, Datenmodell, Fragenerzeugung"
git branch -M main
git remote add origin https://github.com/Nechus0/quire.git
git push -u origin main
```

---

## 2. Cloudflare Pages verbinden

1. `dash.cloudflare.com` → **Workers & Pages** → *Create* → **Pages** →
   *Connect to Git* → Repo `quire` wählen.
2. Build-Einstellungen: **Framework preset: None**, *Build command* **leer
   lassen**, *Build output directory* **`/`**.
   Es gibt keinen Build-Schritt — das ist Absicht, kein Versehen.
3. *Save and Deploy*. Nach etwa einer Minute steht die Adresse, etwa
   `https://quire-abc.pages.dev`.

Cloudflare liest `_headers` von selbst. Prüfen kannst du das so:

```sh
curl -sI https://DEINE-ADRESSE.pages.dev | grep -i "content-security\|strict-transport"
```

Kommen dort zwei Zeilen, greift die Content-Security-Policy.

---

## 3. Die Adresse in Supabase eintragen — sonst läuft nichts

**Das ist der Schritt, der dich sonst eine halbe Stunde Fehlersuche kostet.**
Die Edge Function lässt Anfragen nur von einer Adresse zu, die sie kennt.
Solange sie deine Cloudflare-Adresse nicht kennt, blockt der Browser jede
Fragenerzeugung mit einem CORS-Fehler — und die Meldung dazu ist wenig
hilfreich.

Unter
`https://supabase.com/dashboard/project/naqqlhxizefmegwvdlop/functions/secrets`

| Name | Wert |
|---|---|
| `ERLAUBTE_HERKUNFT` | `https://DEINE-ADRESSE.pages.dev` |

Mehrere Adressen mit Komma trennen, ohne Leerzeichen. **Niemals `*`** — mit
einem Stern könnte jede fremde Webseite die Function im Namen deiner
angemeldeten Nutzer aufrufen.

Dann noch, im selben Projekt unter *Authentication → URL Configuration*:

- **Site URL**: `https://DEINE-ADRESSE.pages.dev`
- **Redirect URLs**: dieselbe Adresse hinzufügen

Sonst führen die Links aus den Bestätigungs- und Passwort-E-Mails ins Leere.

---

## 4. Empfohlen, bevor jemand anderes die App benutzt

**Passwortschutz einschalten.** *Authentication → Providers → Email* →
„Prevent use of leaked passwords" aktivieren. Supabase gleicht dann gegen
bekannte Datenlecks ab. Die App erwartet das bereits und übersetzt die
Fehlermeldung.

**Gemini auf den Paid Tier stellen.** Googles Bedingungen zum Free Tier
sagen wörtlich *„Do not submit sensitive, confidential, or personal
information to the Unpaid Services."* Menschliche Prüfer bei Google dürfen
Ein- und Ausgaben lesen; die Inhalte fließen in Googles Produktentwicklung.
Solange nur du mit Testunterlagen arbeitest, ist das vertretbar. Sobald
fremde Nutzer ihre eigenen Skripte hochladen, ist es das nicht mehr — und
DSGVO-rechtlich angreifbar. Der Wechsel ist ein Handgriff: Billing im
Google-Cloud-Projekt aktivieren, derselbe Schlüssel, keine Codeänderung.
Gemini Flash kostet Cent-Beträge.

**Eigenen SMTP-Dienst hinterlegen.** Supabase verschickt Bestätigungsmails
über einen geteilten Absender mit sehr niedrigem Limit (wenige pro Stunde).
Für den eigenen Gebrauch reicht das; für echte Nutzer nicht.

---

## Was du dir merken solltest

| | |
|---|---|
| Supabase-Projekt | `naqqlhxizefmegwvdlop`, Frankfurt |
| Datenbank-Schemata | `public` (mit Zeilenschutz), `abrechnung` (nicht ausgeliefert) |
| Edge Function | `fragen-erzeugen`, Version 4 |
| Secrets | `GEMINI_API_KEY` ✓ · `ERLAUBTE_HERKUNFT` ✗ noch offen |
| Impf-App | pausiert. **Wiederherstellbar bis etwa 3. November 2026**, danach nicht mehr |

Zum Zurückholen der Impf-App musst du Quire pausieren oder auf Supabase Pro
gehen — auf dem Free Tier laufen nur zwei Projekte gleichzeitig.
