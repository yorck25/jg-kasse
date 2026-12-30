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
4. Der Kassenwart bearbeitet eingereichte Belege. Bei einer privaten Auslage den Namen eintragen und nach Rückzahlung auf Erstattet setzen. Der Zahlungsweg bezeichnet die Zahlung der Vereinskasse. Gespeichert wird der aktuelle Stand ohne Änderungshistorie. Für die Jahressummen zählt das eingetragene Buchungsdatum. Nur Erstattet und Direkt bezahlt zählen als Ausgaben.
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
