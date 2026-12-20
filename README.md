# Weinkeller

Weinkeller ist eine kleine App, die zeigt, welche Weine im Keller liegen und wann sie getrunken werden sollten. Sie läuft auf dem iPhone und auf dem Mac, braucht kein Konto und keinen Server und funktioniert nach dem ersten Öffnen auch ohne Internet.

Die Adresse der App lautet:

**https://kaeptnmonmon-wein.github.io/weinkeller/**

Dieses Repository ist öffentlich, enthält aber nur den Programmcode. Weine, Fotos und Notizen liegen ausschließlich auf den Geräten, auf denen die App benutzt wird, und kommen nie hierher.

## Was die App kann

- **Keller:** Alle Weine mit Flaschenzahl, gruppiert nach Standort oder Qualität, dazu ein grob geschätzter Gesamtwert.
- **Trinken:** Was überschritten ist, was bald getrunken werden sollte und was gerade am Höhepunkt ist.
- **Getrunken:** Was wann getrunken wurde, mit Sternen und Notiz.
- **Suchen:** Nach Erzeuger, Name, Jahrgang, Herkunft, Rebsorte, Standort oder Notiz. „Müller“, „mueller“ und „muller“ sind dasselbe.
- **Filtern:** Im Reiter „Keller“ und in der Suche nach Rot, Weiß, Rosé oder Schaumwein. „Alkoholfrei“ lässt sich dazu kombinieren. „Alle“ hebt den Filter auf.
- **Foto vergrößern:** Ein Tipp auf das Foto zeigt die Flasche groß, damit sie im Keller leicht zu finden ist. Ein Tipp auf den Namen öffnet den Wein.

Einen Speichern-Knopf für die ganze App gibt es nicht. Jede Änderung wird sofort auf dem Gerät gesichert.

## Installieren

Die App muss einmal mit Internet geöffnet werden. Danach läuft sie auch im Flugmodus.

**iPhone:** Die Adresse in Safari öffnen, dann „Teilen“ und „Zum Home-Bildschirm“.

**Mac:** Die Adresse in Safari öffnen, dann „Ablage“ und „Zum Dock hinzufügen“.

Auf dem iPhone immer das Symbol auf dem Home-Bildschirm benutzen. Safari und die installierte App können getrennte Daten haben.

## Weine per Foto erfassen

Die App selbst erkennt keine Etiketten. Das übernimmt ein Chat mit Claude, die App bereitet den Auftrag vor und liest die Antwort ein.

1. Die Flaschen mit der Kamera-App fotografieren, am besten Vorder- und Rückseite.
2. In der App „+ Wein“ antippen und die Fotos auswählen, höchstens 20 auf einmal.
3. „Auftrag kopieren“ antippen, im Claude-Chat einfügen und dieselben Fotos in derselben Reihenfolge anhängen. Die Websuche muss im Chat eingeschaltet sein.
4. Die Antwort mit dem Kopierknopf am Codeblock kopieren.
5. In der App „Ergebnis einfügen“ antippen und jeden Wein prüfen. Erst „Übernehmen“ speichert ihn.

Als Bild schlägt die App die Vorderseite vor. Passt es nicht, genügt ein Tipp auf ein anderes Foto darunter.

**Ist der Wein schon erfasst,** fragt die App nach: Flaschen hinzufügen, nur Foto und Recherche erneuern oder trotzdem neu anlegen. Erkannt wird das an Erzeuger, Name und Jahrgang. Schreibt Claude einen davon anders als beim ersten Mal, legt die App einen zweiten Eintrag an; „Überspringen“ verhindert das.

**Nur das Foto tauschen:** Den Wein öffnen und „Anderes Foto“ antippen.

**Was an den Chat geht:** die angehängten Fotos und der Auftrag. Die App selbst verschickt nichts.

## Alkoholfreie Weine

Die App erkennt sie am Text, etwa an „alkoholfrei“ oder „entalkoholisiert“ im Namen, in der Notiz oder in der Recherche. Stimmt das einmal nicht, lässt sich das Häkchen „Alkoholfrei“ im Wein von Hand setzen oder entfernen; es hat dann Vorrang.

## Trinkfenster und Preise

Beides sind Schätzungen aus der Recherche. Sie kennen die Lagerung nicht. „Überschritten“ heißt deshalb prüfen, nicht wegschütten.

Eigene Angaben haben immer Vorrang. Ein selbst eingetragenes Trinkfenster oder ein selbst eingetragener Preis bleibt auch nach einer neuen Recherche bestehen.

## Sichern und zurückholen

**Die Weine liegen nur auf dem Gerät. Wer die App vom Home-Bildschirm löscht, löscht auch die Weine.** Deshalb regelmäßig sichern; das Menü erinnert nach 30 Tagen.

- **Sichern:** Menü (⋮), „Sicherung als JSON“. Am iPhone „In Dateien sichern“ wählen, am Mac landet die Datei im Ordner „Downloads“.
- **Zurückholen:** Menü, „Sicherung einlesen“ und die Datei auswählen.
- **Sicherung als HTML** enthält dasselbe und lässt sich zusätzlich in jedem Browser lesen und durchsuchen.
- **Liste als CSV** ist für Numbers oder Excel gedacht und ersetzt keine Sicherung.

### iPhone und Mac abgleichen

Auf dem einen Gerät sichern, auf dem anderen einlesen. Die App führt beide Bestände zusammen: Je Wein gilt die jüngere Fassung, auch beim Löschen.

Am besten nur auf einem Gerät ändern. Wird derselbe Wein zwischen zwei Abgleichen auf beiden Geräten geändert, geht die ältere Änderung verloren, auch bei der Flaschenzahl.

## Neue Fassung veröffentlichen

1. Im Projektordner `./bereitstellen.sh` ausführen. Das Skript stellt den Ordner `Upload-Weinkeller` zusammen und prüft, ob alles zusammenpasst.
2. Auf GitHub im Repository `weinkeller` „Add file“, „Upload files“ wählen und den ganzen Inhalt von `Upload-Weinkeller` hineinziehen.
3. „Commit changes“ anklicken und ein paar Minuten warten.
4. Die App mit Internet öffnen. Sobald die neue Fassung geladen ist, erscheint „Neu starten“. Welche Fassung läuft, steht ganz unten im Menü.

Nach jeder Änderung an der App müssen vorher die Nummer in `sw.js` und `APP_VERSION` in `js/update.js` gemeinsam um eins erhöht werden. Sonst zeigt das Gerät weiter die alte Fassung.

Die Adresse darf sich nicht ändern: Die Daten auf den Geräten hängen an ihr.

## Technik

Reines HTML, CSS und JavaScript ohne Framework, Build-Schritt oder fremde Bibliotheken. Die Daten liegen in IndexedDB, ein Service Worker sorgt für den Betrieb ohne Netz.

Zum Ausprobieren auf dem Mac genügt ein einfacher Webserver im Projektordner:

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Die App ist dann unter `http://localhost:8080/` erreichbar, mit eigenem, leerem Bestand. Der Offline-Betrieb ist dort absichtlich ausgeschaltet.
