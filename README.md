# Bommen & Granaten

Scorebord voor het dobbelspel **1000 Bommen & Granaten**: scan de stenen en de kaart met je camera, houd de stand bij en bekijk statistieken en competities. Het is een website die je als app op je beginscherm zet. Geen buildstap, geen dependencies.

## Hoe worden de gegevens opgeslagen?

| | Gedeelde groep | Groep op één toestel |
|---|---|---|
| Waar | Supabase (Postgres-database) | In de browser (`localStorage`) |
| Wie kan erbij | Iedereen met de groepscode of link | Alleen dit toestel |
| Scannen | Ja | Nee, stenen intikken |

- **Geen accounts.** Een groep heeft een willekeurige code van 12 tekens. Wie de code heeft, kan alles zien en wijzigen. Lekt de code uit, maak dan een nieuwe bij Instellingen.
- **Samen invoeren.** Elke telefoon haalt elke 4 seconden wijzigingen op. Dezelfde beurt kan niet twee keer worden opgeslagen.
- **Ruwe beurten.** We bewaren kaart en stenen per beurt, niet alleen de punten. Alle statistieken worden daaruit berekend, dus nieuwe statistieken werken ook voor oude potjes.
- **Regels per potje.** Een potje bewaart de regels waarmee het begon. Instellingen aanpassen verandert oude potjes niet.
- **Foto's** gaan naar Claude (Anthropic) om te lezen en worden door de app niet bewaard.

Tabellen: `bg_groups`, `bg_players`, `bg_competitions`, `bg_games`, `bg_turns`, `bg_scan_usage`. Ze zijn dicht voor bezoekers; alles loopt via databasefuncties die de groepscode controleren.

## Installeren

De database en scanfunctie staan in het Supabase-project `spellen` en `docs/config.js` verwijst daarnaar. Nog nodig: het secret uit stap 2 en stap 4. De volledige stappen, voor een eigen installatie:

1. **Database.** Voer `supabase/migrations/20261224000000_bommen_granaten.sql` uit in een Supabase-project.
2. **Scanfunctie.** Deploy `supabase/functions/bg-scan` met *Verify JWT* uit (de functie controleert zelf de groepscode). Zet het secret `ANTHROPIC_API_KEY` in Supabase (Edge Functions → Secrets).
3. **App.** Vul de project-URL en *publishable key* in `docs/config.js` in.
4. **Online.** GitHub → Settings → Pages → *Deploy from a branch* → `main`, map `/docs`.

Zonder stap 1 tot 3 werkt de app ook, maar dan alleen op één toestel en zonder scannen.

### Kosten van scannen

Een scan kost naar schatting $0,02 met het standaardmodel. Optionele secrets:

| Secret | Standaard | |
|---|---|---|
| `SCAN_MODEL` | `claude-opus-5-6` | Goedkoper: `claude-sonnet-5-6` of `claude-haiku-5-5` |
| `SCAN_GROUP_LIMIT` | 200 | Scans per groep per dag |
| `SCAN_TOTAL_LIMIT` | 300 | Scans per dag, alle groepen samen |

Iedereen die de app vindt kan een groep maken en dus scannen. Stel daarom ook een maandlimiet in bij Anthropic.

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

`tests/db.mjs` test de databasefuncties tegen een lege lokale Postgres. Spelregels staan in `docs/js/rules.js`, statistieken in `docs/js/stats.js`.
