# Bommen & Granaten

Scorebord voor het dobbelspel **1000 Bommen & Granaten**: scan de stenen en de kaart met je camera, houd de stand bij en bekijk statistieken en competities. Het is een website die je als app op je beginscherm zet. Geen buildstap, geen dependencies.

## Hoe worden de gegevens opgeslagen?

| | Gedeelde groep | Groep op één toestel |
|---|---|---|
| Waar | Supabase (Postgres-database) | In de browser (`localStorage`) |
| Wie kan erbij | Iedereen met de groepscode of link | Alleen dit toestel |
| Scannen | Ja, voorbeelden gedeeld | Ja |

- **Geen accounts.** Een groep heeft een willekeurige code van 12 tekens. Wie de code heeft, kan alles zien en wijzigen. Lekt de code uit, maak dan een nieuwe bij Instellingen.
- **Samen invoeren.** Elke telefoon haalt elke 4 seconden wijzigingen op. Dezelfde beurt kan niet twee keer worden opgeslagen.
- **Ruwe beurten.** We bewaren kaart en stenen per beurt, niet alleen de punten. Alle statistieken worden daaruit berekend, dus nieuwe statistieken werken ook voor oude potjes. Van een handgeschreven potje bewaren we de regels van het blad.
- **Kort op het toestel.** Elke telefoon bewaart de hele groep, zodat de app ook zonder internet werkt. Die opslag is klein, dus `pack.js` schrijft beurten daar kort op. De database bewaart ze voluit.
- **Laatste 10 potjes.** Van een gedeelde groep zijn op het toestel alleen de laatste 10 potjes en potjes die nog bezig zijn te openen en aan te passen (`RECENT` in `store.js`). Van oudere potjes bewaart het toestel een kort verslag van kaarten en stenen, waaruit alle statistieken volgen. Verandert er toch iets in een oud potje, dan haalt de app het opnieuw op. Een groep op één toestel houdt alle beurten, want die staan nergens anders.
- **Regels per potje.** Een potje bewaart de regels waarmee het begon. Instellingen aanpassen verandert oude potjes niet.
- **Foto's** blijven op je telefoon. Alleen kleine voorbeeldplaatjes (32×32 of 32×48 punten) van stenen en kaarten worden met de groep gedeeld.

Tabellen: `bg_groups`, `bg_players`, `bg_competitions`, `bg_games`, `bg_turns`, `bg_samples`. Ze zijn dicht voor bezoekers; alles loopt via databasefuncties die de groepscode controleren.

## Hoe werkt het scannen?

Zonder AI en zonder internet: de app vergelijkt beelden op je eigen toestel.

1. De camera zoekt witte vlekken (stenen) en een afbeelding binnen een witte rand (de bovenste kaart, ook op een stapel). Zodra het beeld stil is maakt de app intern een foto en zoekt daarin. Staan er 8 stenen en een kaart op, dan leest hij die meteen; anders probeert hij het opnieuw.
2. Van elke steen leest de app het symbool op de bovenkant: de vorm van de lijnen en de kleur van de inkt, in elke draairichting. De zes symbolen zitten al in de app (`docs/js/samples.js`).
3. Een kaart die de app nog niet kent, wijs je één keer aan. Dat voorbeeld geldt voor de hele groep. Hetzelfde geldt voor stenen met andere symbolen.

Tips: houd de telefoon recht boven de tafel en gebruik geen witte ondergrond. Een steen die schuin tegen een rand ligt kan de app als twijfel aangeven. Bij een Piratenschip telt de app zelf de sabels bovenaan de kaart; alleen als die niet goed te zien zijn vraagt hij om het aantal.

Stenen mogen tegen elkaar aan liggen, maar niet over elkaar. Mist er één of twee, dan wijs je alleen die aan. Een gedekte stapel naast de open kaart wordt overgeslagen; gaat dat toch mis, kies dan één keer “Gedekte stapel”.

**Schateiland:** leg de stenen die je veilig stelt op de kaart en laat ze daar liggen bij het scannen. De app controleert of de tekening op Schateiland lijkt en weet dan welke stenen meetellen als je af bent. Je kunt de veilige stenen ook als groepje bij elkaar leggen, apart van een groepje met de doodskoppen en de stenen die niet meetellen. Houd dan minstens één steenbreedte ruimte tussen de twee groepjes, meer dan de stenen onderling hebben. Liggen ze niet duidelijk uit elkaar, dan vraagt de app welke stenen veilig waren.

**Opslaan:** is alles duidelijk herkend, dan slaat de app de beurt meteen op en gaat de volgende speler verder. In de melding staat hoeveel punten het waren, met een knop “Aanpassen”. De app vraagt alleen iets als hij twijfelt, een kaart voor het eerst ziet, het aantal sabels van een schip moet weten, of als het Doodskopeiland kan zijn.

## Handgeschreven potjes

Bij Spelen staat *Handgeschreven potje invoeren*. Maak een foto van het scoreblad; de app leest het op de telefoon zelf, zonder AI-dienst, en laat elke regel zien naast de uitsnede van de foto. Je kunt alles verbeteren of zonder foto invullen.

- **Notatie:** een getal is je nieuwe stand, een streepje is af, een golfje betekent dat je de anderen minpunten gaf. Die anderen schrijven hun lagere stand op.
- **Rondes:** het aantal regels is niet het aantal rondes. `sheet.js` speelt het potje beurt voor beurt na: een daling die bij andermans golfje hoort, is geen eigen beurt. Zo vindt de app ook leesfouten en ontbrekende regels.
- **Namen:** de app vergelijkt de letters met de spelers in de groep en met eerder ingevoerde blaadjes. Lukt dat niet, dan kies je zelf wie het is.
- **Statistieken:** deze potjes tellen mee voor eindscores en winst, minpunten, reeksen, het spelverloop en de competitie. Niet voor kaarten, dobbelstenen en losse beurten.
- **Lezen:** `ink.js` zoekt het papier, zet het recht en vergelijkt cijfers en letters met voorbeelden uit `digits.js` (gemiddelden uit MNIST) en `letters.js` (gemiddelden uit open handschriftlettertypen). De foto wordt niet bewaard; alleen een plaatje van 24×8 punten per naam gaat mee met het potje.

## Installeren

De database staat in het Supabase-project `spellen` en `docs/config.js` verwijst daarnaar. Alleen stap 3 is nog nodig. De volledige stappen, voor een eigen installatie:

1. **Database.** Voer de bestanden in `supabase/migrations` op volgorde uit in een Supabase-project.
2. **App.** Vul de project-URL en *publishable key* in `docs/config.js` in.
3. **Online.** GitHub → Settings → Pages → *Deploy from a branch* → `main`, map `/docs`.

Zonder stap 1 en 2 werkt de app ook, maar dan alleen op één toestel.

Een gratis Supabase-project gaat na een week zonder activiteit op pauze. Daarom roept GitHub Actions (`.github/workflows/keepalive.yml`) elke dag `keep_alive()` aan. Mislukt dat, dan mailt GitHub je.

## Spelversies

| | Oud | Nieuw |
|---|---|---|
| Winnen bij | 6000 | 8000 |
| Kaarten | 11 soorten | + Schipbreuk, Vrede, Zombie-aanval |

Alles is per groep aan te passen bij Instellingen. **Controleer de speciale kaarten met je eigen regelboekje**: het officiële regelboek was bij het bouwen niet te raadplegen, de waarden komen uit andere bronnen. Vooral de minpunten bij Vrede (1000 per sabel) en Schipbreuk met drie doodskoppen zijn onzeker.

Haalt iemand het doel, dan krijgt ieder ander nog één beurt. Gaat iemand daarbij over de eerste heen, dan mag die nog één keer gooien. Dat geldt voor potjes die na deze wijziging zijn gestart.

Met vier of meer doodskoppen bij de eerste worp vaar je naar Doodskopeiland, ook met een zeeslagkaart. De zeeslag telt dan niet: jij krijgt 0 punten en elke tegenstander verliest 100 per doodskop.

## Laatste ronde en uitslag

Bij de laatste ronde klinkt een spannend geluid, en de winnaar komt groot in beeld met muziek. Daarna is er een piemelplant (een amaryllis) voor de verliezer. Geluid zet je per toestel uit bij Instellingen.

## Competitie

Per potje krijg je het percentage tegenstanders dat je voorbleef (winst = 100, laatste = 0). De score is het gemiddelde daarvan, waarbij iedereen begint met 3 neutrale potjes van 50. Vaker spelen geeft dus geen voordeel, en één gelukkige winst zet je niet bovenaan.

## Ontwikkelen

```bash
npm start
```

```bash
npm test
```

Draai na elke wijziging in `docs` ook dit, anders werken telefoons zichzelf niet bij (`npm test` controleert het):

```bash
npm run version
```

**Automatisch bijwerken:** bij het openen vergelijkt de app zijn versie (`version.js`) met die online. Is er een nieuwe, dan herlaadt hij en kom je terug waar je was. Ben je iets aan het invullen, dan wacht hij tot de volgende keer openen.

`tests/db.mjs` test de databasefuncties tegen een lege lokale Postgres. Spelregels staan in `docs/js/rules.js`, beeldherkenning in `docs/js/vision.js`, de getekende symbolen in `docs/js/icons.js`, statistieken in `docs/js/stats.js`.
