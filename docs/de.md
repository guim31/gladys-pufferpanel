# PufferPanel

Deine Spieleserver eines [PufferPanel](https://www.pufferpanel.com/) in Gladys: ihr Zustand, CPU,
Arbeitsspeicher und Spieler, ein Schalter zum Starten und Stoppen, Szenen-Ereignisse, wenn ein
Server startet oder unerwartet stoppt, Szenen-Aktionen und ein Dashboard-Widget. Zu Hause oder auf
einem gemieteten Server: Die API ist dieselbe.

Getestet mit einem echten PufferPanel 3.0.9 (Start, Stopp, Neustart, erzwungener Stopp, Konsole,
ein echter Absturz, die Spieler eines von einem falschen Spiel simulierten Minecraft-Servers, kein echter). Rückmeldungen gern auf
[GitHub](https://github.com/guim31/gladys-pufferpanel/issues).

## Voraussetzungen

- Gladys Assistant 5.1 oder neuer.
- **PufferPanel 3**, das Gladys erreichen kann (PufferPanel 2 nutzt andere Routen und wird nicht
  unterstützt).
- Ein **OAuth2-Client** deines Kontos: im Panel unter **Konto → OAuth2-Clients → Erstellen**. Notiere
  die **Client-ID** und das **Secret**: Das Secret wird nur einmal angezeigt. Der Client handelt wie
  dein Konto: Er sieht deine Server und die mit dir geteilten, mit deinen Rechten auf jedem
  (Ansicht, Zustand, Statistiken, Start, Stopp, erzwungener Stopp, Konsole).

## Konfiguration

### Panel und Client

- **Adresse des Panels**: die Adresse, die du im Browser öffnest, mit Port, z. B.
  `http://192.168.1.20:8080` oder `https://panel.example.com`.
- **Client-ID** und **Client-Secret**: der oben erstellte OAuth2-Client.
- **Selbstsigniertes Zertifikat akzeptieren**: nur für ein Panel mit HTTPS ohne öffentliches
  Zertifikat.

Speichern: Jeder Server deines Kontos erscheint im Tab **Entdecken**, bereit zum Hinzufügen. **Verbindung
testen** listet deine Server und ihren Zustand.

### Steuerung

Starten, Stoppen und Neustarten sind immer erlaubt, wie im Panel. Zwei riskante Befehle sind
standardmäßig aus:

- **Erzwungenen Stopp erlauben**: beendet den Prozess sofort, das Spiel verliert, was es nicht
  gespeichert hat.
- **Konsolenbefehle erlauben**: Eine Szene kann dann jeden Befehl in die Konsole eines Servers
  eingeben, wie ein Admin.

### Abfragen

- **Abfrageintervall**: standardmäßig 30 Sekunden. Jede Abfrage holt vom Panel die Liste der Server
  und für jeden seinen Zustand; für einen laufenden Server auch CPU und Speicher, die neuen Zeilen
  seiner Konsole und seine Spieler. PufferPanel setzt kein Anfragelimit; das Token des Clients wird
  jede Stunde erneuert.
- **Sprache der Namen**: der Gerätefunktionen und der Texte, die die Integration schreibt.

## Geräte

Ein Gerät pro Server, mit:

- **Betrieb**: ein Schalter. Ein, solange der Server läuft oder startet; Einschalten startet den
  Server, Ausschalten stoppt ihn sauber (der Stoppbefehl seiner Vorlage, nie ein erzwungener Stopp).
  Nach einem Befehl zeigen Schalter und Zustand ihn sofort, bis das Panel ihn bestätigt.
- **Zustand**: Läuft, Startet, Stoppt, Gestoppt, Installation, Unerreichbar (das Panel oder der Node
  des Servers antwortet nicht).
- **CPU**: wie das Panel sie zählt, 100 % ist ein Kern, angezeigt bis 400 %.
- **Arbeitsspeicher**: der Speicher des Serverprozesses, in Megabyte.
- **Spieler**: nur für einen Server, dessen Spieler das Panel abfragen kann (ein Minecraft-Server mit
  Adresse und Port); 0, wenn er gestoppt ist.

CPU und Speicher gehen höchstens einmal pro Minute an Gladys, und sofort bei einem Start oder Stopp.
Die ID des Servers, sein Node und seine Vorlage stehen in den Parametern des Geräts. Das Abzeichen
des Geräts unterscheidet ein Panel zu Hause von einem Panel im Internet und zeigt einen roten Punkt,
wenn das Panel oder der Node nicht antwortet.

## Dashboard-Widget

**Spieleserver**: ohne gewählten Server eine Kachel mit den laufenden Servern und eine Liste deiner
Server mit Zustand, CPU, Speicher und Spielern (neun, dann eine Zahl). Mit einem in den
Widget-Einstellungen gewählten Server: sein Zustand, CPU, Speicher und Spieler, die Namen der
Spieler und die passenden Tasten: **Starten**, oder **Neu starten** und **Stoppen** (mit
Bestätigung). **Abwürgen** erscheint, wenn es in der Konfiguration erlaubt ist und ein Stopp lange
dauert. Zwei Einstellungen blenden die Tasten (ein reines Anzeige-Tablet) und die Namen der Spieler
aus.

## Szenen-Auslöser

Jeder lässt sich auf einen Server beschränken und liefert den Namen des Servers, seinen Node und
sein Gerät.

- **Ein Spieleserver ist gestartet**: Er läuft, nach einem Start, Neustart oder Absturz.
- **Ein Spieleserver hat unerwartet gestoppt**: Sein Prozess endete ohne Stoppbefehl (ein
  Absturz), auch wenn das Panel ihn sofort neu gestartet hat (automatischer Neustart nach Absturz).
  Der Neustart löst dann auch **Ein Spieleserver ist gestartet** aus.

Wie das erkannt wird: Das Panel schreibt in die Konsole des Servers jeden Start, jedes Ende und
jeden Befehl (Stopp, erzwungener Stopp, Neustart), egal von wem: Gladys, das Panel, ein geplanter
Task. Ein Lauf, der ohne Befehl seit seinem Start endet, ist unerwartet. Ein in die Konsole
getippter Stoppbefehl (`stop`, `quit`, `exit`…) zählt als Befehl; ein von innen beendetes Spiel (ein
Admin im Spiel, ein Plugin) zählt als unerwartet. Ohne das Recht, die Konsole zu lesen, zählt ein
Stopp als unerwartet, außer er kommt von Gladys: **Verbindung testen** sagt dir, welcher Fall
vorliegt.

## Szenen-Aktionen

- **Spieleserver starten**, **Spieleserver stoppen** (sauberer Stopp), **Spieleserver neu
  starten**.
- **Spieleserver abwürgen**: nur wenn in der Konfiguration erlaubt.
- **Konsolenbefehl senden**: nur wenn in der Konfiguration erlaubt, an einen laufenden Server, z. B.
  `say Essen ist fertig!`.
- **Spieleserver abfragen**: liest ihn sofort und gibt den nächsten Schritten, ob er läuft, seinen
  Zustand, CPU, Speicher und Spieler, z. B. für eine Nachricht oder ein „Nur fortfahren, wenn“ auf
  Läuft.

Ein abgelehnter Befehl (Server unbekannt, läuft nicht, Option aus, Panel nicht erreichbar) zeigt
seinen Grund in Rot.

## Szenen-Beispiele

- **Der Server der Kinder zur Schlafenszeit**: an Schultagen um 21 Uhr **Konsolenbefehl senden**
  `say Der Server stoppt in 5 Minuten!`, 5 Minuten warten, **Spieleserver stoppen**.
- **Absturz-Alarm**: Auslöser **Ein Spieleserver hat unerwartet gestoppt** → schick mir eine
  Nachricht mit dem Namen des Servers.
- **Bereit zum Spielen**: Eine Taste im Dashboard startet den Server; Auslöser **Ein Spieleserver
  ist gestartet** → das Licht am Schreibtisch grün schalten und eine Nachricht mit dem Namen des
  Servers senden.

## Fehlerbehebung

- **„Client-ID oder Secret abgelehnt“**: Der Client wurde gelöscht oder das Secret falsch kopiert:
  Erstelle einen neuen Client unter **Konto → OAuth2-Clients**.
- **„Panel nicht erreichbar“**: Prüfe Adresse und Port (standardmäßig 8080) vom Gladys-Rechner aus;
  ein Panel hinter einer Anmeldeseite kann nicht gelesen werden.
- **„HTTPS fehlgeschlagen“**: Ein Panel mit einfachem HTTP (Standard) braucht eine Adresse mit
  `http://`; ein Panel mit HTTPS ohne öffentliches Zertifikat braucht **Selbstsigniertes Zertifikat
  akzeptieren**.
- **„im Panel nicht gefunden (PufferPanel 3 nötig)“**: ein PufferPanel 2 oder ein gelöschter Server.
- **Zustand „Unerreichbar“**: Das Panel antwortet, erreicht aber den Node des Servers nicht.
- **Kein Server im Tab Entdecken**: Dein Konto sieht keinen Server.
- PufferPanel ignoriert manchmal einen Start oder den Start eines Neustarts, der gesendet wird,
  während es den vorigen Lauf noch beendet: Die Integration sendet ihn einmal erneut, ein paar
  Sekunden später. Startet der Server immer noch nicht, zeigt der Zustand nach 90 Sekunden wieder
  **Gestoppt**.
- Die Protokolle der Integration (Integrationen → PufferPanel → Protokolle) sagen, was fehlschlug;
  `LOG_LEVEL=debug` zeigt jede Abfrage.

## Grenzen

- Abfragen bestenfalls alle 30 Sekunden: Die Ereignisse kommen bei der nächsten Abfrage.
- Spieler nur, wo das Panel sie abfragen kann (Minecraft); die Namen sind die Stichprobe, die das
  Spiel liefert (höchstens 12).
- Bis zu 500 Server pro Client.
- Keine Dateien, Backups, geplanten Tasks oder Benutzer: Das macht das Panel.
- Nicht mit PufferPanel verbunden.

## Danksagung

PufferPanel ist das Werk des PufferPanel-Teams (Apache 2.0). Die API wurde aus seinem Quellcode
gelesen und mit einem echten Panel geprüft. Code unter der Lizenz Apache 2.0, im
[Repository der Integration](https://github.com/guim31/gladys-pufferpanel).
