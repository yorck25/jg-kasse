# JG Kasse

Die App benötigt Node.js 24 mit integriertem SQLite und pnpm.

```sh
nvm use
pnpm install --frozen-lockfile
pnpm dev
```

Öffne http://localhost:3000 und richte das erste Kassenwart-Konto ein, bevor du den Server im Netz zugänglich machst. Die erste Person mit Zugriff kann dieses Konto anlegen. Nutze für den gemeinsamen Betrieb HTTPS, einen einzelnen Server und ein dauerhaftes, beschreibbares Datenverzeichnis.

## Ablauf

1. Der Kassenwart legt unter Nutzer die weiteren Konten an. Beim Bearbeiten lässt sich das Passwort zurücksetzen.
2. Jahr auswählen und Events anlegen. Unter Buchungen das Event wählen. Kategorien lassen sich eintippen oder aus Vorschlägen übernehmen.
3. Schäffer reichen Fotos oder PDFs bis 10 MB ein und erfassen die Angaben manuell. Die Kameraoption hängt vom Gerät ab. Schäffer können Buchungen, Belege und Bilanzen lesen.
4. Der Kassenwart bearbeitet eingereichte Belege. Bei einer privaten Auslage den Namen eintragen und nach Rückzahlung auf Erstattet setzen. Der Zahlungsweg bezeichnet die Zahlung der Vereinskasse. Gespeichert wird der aktuelle Stand ohne Änderungshistorie. Für die Jahressummen zählt das eingetragene Buchungsdatum. Privat bezahlte Rechnungen zählen sofort als Ausgaben. Bis zur Erstattung werden sie für den Sollbestand von Bargeld und Konto zum Ergebnis addiert. Die Erstattung selbst verändert das Ergebnis nicht. Rechnungen im Status „Erhalten“ bleiben bis zur Zahlung unberücksichtigt.
5. Unter Kassenprüfung Anfangsbestand und tatsächliche Endbestände eingeben. Erst speichern und die Differenz prüfen. Zum Abschließen erneut öffnen und das Freigabefeld aktivieren. Eine Differenz verhindert die Freigabe nicht. Offene Rechnungen verhindern sie. Mitglieder sehen ausschließlich freigegebene Jahresberichte einschließlich der Bestandsübersicht. Wiederöffnen zieht die Freigabe zurück.
6. Im Druckdialog lässt sich der Jahresbericht als PDF sichern.

## Betrieb und Tests

Die Datenbank in `.kasse/data.sqlite` enthält auch Belege und Nutzerkonten. Über `KASSE_DIR` kann ein anderer privater Ordner gewählt werden. Für eine Dateisicherung den Server anhalten und das gesamte Verzeichnis geschützt kopieren. Keine Speicherung auf einem flüchtigen Server-Dateisystem.

```sh
pnpm lint
pnpm build
node tests/kasse.mjs
pnpm start
```

Der Integrationstest verwendet Port 36487 auf localhost und ein temporäres Datenverzeichnis.

## Vercel mit PostgreSQL

Die API verwendet PostgreSQL, sobald `DATABASE_URL` gesetzt ist. Ohne diese Variable verwendet sie lokal SQLite. Auf Vercel meldet sie bei fehlender Konfiguration HTTP 503. Die öffentliche PostgreSQL-App setzt ein importiertes Kassenwart-Konto voraus.

1. Lege eine eigene PostgreSQL-Datenbank für die Kasse an, z. B. über [Neon im Vercel Marketplace](https://vercel.com/marketplace/neon). Verwende für Produktion und Vorschau getrennte Datenbanken. Setze im Vercel-Projekt für Production die serverseitige Variable `DATABASE_URL` mit der gepoolten Verbindungsadresse inklusive TLS-Optionen.
2. Sichere die lokale SQLite-Datei und pausiere lokale Änderungen für den Umzug. Lege im Projektordner auf dem Rechner mit der Kasse die von Git ignorierte Datei `.env.migration` an. Trage dort nur `KASSE_MIGRATION_URL="postgresql://…"` mit der direkten Verbindungsadresse derselben Datenbank ein. Der Import benötigt das Recht, ein Schema anzulegen. Verwende dieselbe Datenbankrolle wie für die App oder erteile der App-Rolle die passenden Zugriffsrechte.
3. Führe lokal mit Node 24 den Import aus.

```sh
nvm use
pnpm install --frozen-lockfile
pnpm migrate:postgres
```

Der Import liest `.kasse/data.sqlite` (alternativ `KASSE_DIR`) nur lesend. Er erstellt das Schema `jg_kasse` in einer Transaktion und vergleicht zurückgegebene Daten einschließlich der Belege mit der Quelle. Bei vorhandenem Schema bricht er ab. Sitzungen bleiben lokal. Entferne anschließend die lokale Datei mit den Zugangsdaten.

4. Deploye den aktualisierten Code mit Node 24. Prüfe `/api?year=2026` ohne Anmeldung auf HTTP 200 und `{"setup":false}`. Melde dich anschließend mit deinem bisherigen Konto an und prüfe Jahresberichte und Belege. Lokale SQLite-Änderungen werden danach nicht synchronisiert.

Bei HTTP 503 zeigen die Function Logs den Fehlercode. NO_DATABASE bedeutet fehlende Verbindungsadresse, 42P01 deutet auf ein fehlendes Schema oder eine falsche Zieldatenbank hin. Bei Uploads gilt zusätzlich zum App-Limit das [Vercel-Limit für Anfragen](https://vercel.com/docs/functions/limitations) von standardmäßig 4,5 MB einschließlich Formulardaten.
