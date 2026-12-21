# Makita Akku Monitor

Prüfplatz, Übersicht und Prüfhistorie für Makita-18-V-LXT-Akkus. Ausgelesen wird mit einem Arduino Nano und angepasster Unlocker-Firmware.

- **Prüfplatz** (`index.html`): Akku über Web Serial auslesen (Chrome/Edge am Rechner), Fehler zurücksetzen, PDF-Auswertung. Jede Prüfung wird automatisch gespeichert.
- **Übersicht** (`uebersicht.html`): Tabelle aller Akkus und Prüfungen, Statistik, CSV-Export.
- **Akku-Seite** (`akku.html?id=<ROM-ID>`): Verlauf eines Akkus und QR-Etikett. Der QR-Code am Akku führt hierher, das funktioniert auch am Handy.

## Speicher
Alle Messungen stehen in [`data/messungen.json`](data/messungen.json), ein Eintrag pro Prüfung. Die ROM-ID des Akku-Chips ist der eindeutige Schlüssel.
Zum Speichern braucht der Prüfplatz-Browser einmalig einen Fine-grained Token mit *Contents: Read and write* nur für dieses Repo. Der Token bleibt im Browser (localStorage).

## Hardware
Arduino Nano (ATmega328P). Verdrahtung: A5 = 1-Wire (Pin 2 am Akku), A4 = Enable (Pin 6), je 4,7 kΩ nach 5 V, GND an Akku-Minus.
Firmware: [synrais/Makita-LXT-Battery-Monitor-Unlocker](https://github.com/synrais/Makita-LXT-Battery-Monitor-Unlocker) mit lokalen Anpassungen (Pins A5/A4, Modus-Pins D2/D3, Befehle `r` = nur lesen, `s` = entsperren, `c` = alles zurücksetzen).

**Sicherheit:** Akkus mit Zellen unter 2,5 V nie zurücksetzen oder laden. Die erste Ladung nach dem Zurücksetzen nur unter Aufsicht.
