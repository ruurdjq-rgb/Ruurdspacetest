# Sales Follow-up Cockpit (MVP)

Een persoonlijke sales-executie cockpit — **geen CRM**. Het doel: voorkomen dat
je geld laat liggen doordat je opvolging vergeet. Elke ochtend zie je binnen 30
seconden wat je moet doen.

> Bewust géén klantdata: geen e-mailadressen, telefoonnummers, contactpersonen
> of automatische CRM-koppeling. Alleen wat je nodig hebt om op te volgen.

## Gebruiken

Geen build-stap, geen server nodig. Open `index.html` in je browser:

```bash
# optie 1: dubbelklik index.html
# optie 2: lokaal serveren (aanbevolen)
python3 -m http.server 8000
# open daarna http://localhost:8000
```

Alle data staat lokaal in je browser (`localStorage`). Er gaat niets naar buiten.
Bij eerste gebruik staat er wat demo-data; die kun je bewerken of verwijderen.

## Wat het doet

Alles draait om het **volgend contactmoment**: wanneer je een bedrijf de
volgende keer moet benaderen. Sorteren gebeurt uitsluitend daarop — niet op
"laatst gesproken" of "lang niet gesproken".

Bovenaan zie je in één oogopslag: **taken vandaag**, **taken te laat** en
**opgevolgd vandaag**.

Daaronder vijf lijsten:

1. **Te laat** — gemiste contactmomenten, oudste gemiste opvolging bovenaan
2. **Vandaag** — wie je vandaag moet benaderen
3. **Morgen**
4. **Komende 7 dagen**
5. **Opgevolgd vandaag**

Elke taakkaart toont bedrijfsnaam, actie, volgend contactmoment, status,
prioriteit, notitie, optioneel de grove dealwaarde en — opvallend — een
afgesproken tijd/afspraak als die is ingevuld. Per open kaart:
**Opgevolgd**, **Geen contact**, **Nieuwe datum** en **Bewerken**.

## Follow-up taak

Minimale velden:

- **Bedrijfsnaam** (verplicht)
- **Type actie**: bellen, offerte opvolgen per mail, anders
- **Volgend contactmoment** (datum)
- **Afgesproken tijd / afspraak** (optioneel, bijv. "10:30", "Na 14:00 bellen")
- **Status**: open, wachten, opgevolgd, gewonnen, verloren
- **Prioriteit**: laag, normaal, hoog
- **Korte notitie**
- **Grove dealwaarde** (optioneel)

## Opvolgen: nooit meer een contactmoment kwijt

De kern van de cockpit: na elke opvolging plan je meteen het volgende moment.

- **Opgevolgd** → kies een uitkomst: *contact gehad, geen contact, offerte
  opgevolgd, wacht op klant, gewonnen* of *verloren*. Is de uitkomst niet
  gewonnen/verloren, dan **moet** je direct een nieuw contactmoment plannen
  (nieuwe actie + datum, optioneel afspraak en notitie). De huidige taak wordt
  afgesloten en er komt automatisch een nieuwe opvolgtaak.
- **Geen contact** → snelle actie: de taak wordt afgesloten als "geen contact"
  en er komt meteen een nieuwe beltaak. Standaardvoorstel: over 2 dagen,
  aanpasbaar.
- **Nieuwe datum** → verplaatst alleen het contactmoment van dezelfde taak,
  zonder hem af te sluiten.

### Automatische opvolgregel

Vink bij een nieuwe taak **"Offerte gestuurd"** aan en het systeem stelt
automatisch twee losse opvolgtaken voor:

- **Offerte opvolgen per mail** na 3 dagen
- **Bellen** na 7 dagen

Beide datums (en of ze überhaupt worden aangemaakt) pas je altijd handmatig aan
— bijvoorbeeld als de klant zegt dat hij pas volgende week tijd heeft.

## Techniek

Bewust simpel gehouden, geen framework:

- `index.html` — structuur en formulieren
- `styles.css` — opmaak, snel scanbaar dashboard
- `app.js` — logica + opslag in `localStorage`

De dataopslag zit geïsoleerd in één `store`-object in `app.js`, zodat we later
eenvoudig kunnen overstappen op bijvoorbeeld Supabase zonder de rest te raken.
