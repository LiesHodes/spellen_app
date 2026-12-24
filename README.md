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
- **Ruwe beurten.** We bewaren kaart en stenen per beurt, niet alleen de punten. Alle statistieken worden daaruit berekend, dus nieuwe statistieken werken ook voor oude potjes.
- **Regels per potje.** Een potje bewaart de regels waarmee het begon. Instellingen aanpassen verandert oude potjes niet.
- **Foto's** blijven op je telefoon. Alleen kleine voorbeeldplaatjes (24×24 of 32×48 punten) van stenen en kaarten worden met de groep gedeeld.

Tabellen: `bg_groups`, `bg_players`, `bg_competitions`, `bg_games`, `bg_turns`, `bg_samples`. Ze zijn dicht voor bezoekers; alles loopt via databasefuncties die de groepscode controleren.

## Hoe werkt het scannen?

Zonder AI en zonder internet: de app vergelijkt beelden op je eigen toestel.

1. De camera zoekt vlakken die afsteken tegen de tafel: vierkanten zijn stenen, de grote rechthoek is de kaart. Liggen er 8 stenen en een kaart stil in beeld, dan maakt de app zelf de foto.
2. Elk vlak wordt rechtgezet, het licht wordt gelijkgetrokken en het wordt vergeleken met voorbeelden.
3. Kent de app iets nog niet, dan wijs je het één keer aan. Dat voorbeeld geldt voor de hele groep.

Tips: gebruik een effen tafel of kleed met een andere kleur dan de stenen, leg de stenen los van elkaar en houd de telefoon recht erboven. Bij een Piratenschip vraagt de app altijd om het aantal sabels, omdat die kaarten te veel op elkaar lijken. Stenen op Schateiland geef je met de hand aan.

## Installeren

De database staat in het Supabase-project `spellen` en `docs/config.js` verwijst daarnaar. Alleen stap 3 is nog nodig. De volledige stappen, voor een eigen installatie:

1. **Database.** Voer de bestanden in `supabase/migrations` op volgorde uit in een Supabase-project.
2. **App.** Vul de project-URL en *publishable key* in `docs/config.js` in.
3. **Online.** GitHub → Settings → Pages → *Deploy from a branch* → `main`, map `/docs`.

Zonder stap 1 en 2 werkt de app ook, maar dan alleen op één toestel.

## Spelversies

| | Oud | Nieuw |
|---|---|---|
| Winnen bij | 6000 | 8000 |
| Kaarten | 11 soorten | + Schipbreuk, Vrede, Zombie-aanval |

Alles is per groep aan te passen bij Instellingen. **Controleer de speciale kaarten met je eigen regelboekje**: het officiële regelboek was bij het bouwen niet te raadplegen, de waarden komen uit andere bronnen. Vooral de minpunten bij Vrede (1000 per sabel) en Schipbreuk met drie doodskoppen zijn onzeker.

## Competitie

Per potje krijg je het percentage tegenstanders dat je voorbleef (winst = 100, laatste = 0). De score is het gemiddelde daarvan, waarbij iedereen begint met 3 neutrale potjes van 50. Vaker spelen geeft dus geen voordeel, en één gelukkige winst zet je niet bovenaan.

## Ontwikkelen

```bash
npm start
```

```bash
npm test
```

`tests/db.mjs` test de databasefuncties tegen een lege lokale Postgres. Spelregels staan in `docs/js/rules.js`, beeldherkenning in `docs/js/vision.js`, statistieken in `docs/js/stats.js`.
