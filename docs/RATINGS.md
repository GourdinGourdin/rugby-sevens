# Card ratings: method and fact-check (2026-10-26)

Card stats are `{ovr, pac, pow, tac, han, kic}` on a 0–99 scale. Rarity comes from `ovr` (≥86 gold, ≥77 silver, else bronze; icons are separate).

## Method
1. Each current player was checked against the most recent reliable signals of standing:
   - World Rugby Awards 2025: Player of the Year Malcolm Marx; nominees Pieter-Steph du Toit, Ox Nché and Louis Bielle-Biarrey; Men's 15s Dream Team of the Year.
   - RugbyPass Top 100 men's players (published Dec 2025). This is the only full, position-agnostic ranking of current players.
   - 2026 Six Nations: Bielle-Biarrey was Player of the Championship for the second year running. Dupont returned as France captain, while Penaud and Alldritt were dropped.
   - Nuit du Rugby 2026: Jack Willis was Top 14 Player of the Year (finalists Jalibert and Plummer), and Bielle-Biarrey was best French international. Toulouse won the 2025-26 Top 14 final 28-20 against Montpellier.
   - Caps, age and injury history where they clearly matter (Baille, Jelonch, Jamie George, Teddy Thomas).
2. Calibration bands:
   - World-class (Top-20 level, POY nominees, Dream Team): 90–96.
   - Solid internationals: 84–89.
   - Top 14 regulars: 75–84.
3. Sub-stats were made position-sensible: props and locks are slow and powerful, wings are fast, fly-halves kick. Several 99s on the wrong attribute were removed.
4. A player who appears in both a club squad and a national squad now has the same `ovr` in both entries. Where the two stat lines contradicted each other, both entries got the same line.
5. Icons: the ovr order follows career honours (World Cups, World Rugby Player of the Year, caps, Lions tours). Only the GOAT tier (McCaw, Carter, Edwards) sits above Dupont (96). Sub-stats were de-inflated: for example, O'Driscoll previously had 99 in pace, power, tackling and handling.

## Video game ratings
- **Big Ant Rugby 25 / 26:** no public ratings database exists. Community lists on board.bigant.com put the top players around 91–93 (Dupont, Etzebeth, Savea, Russell, du Toit). That agrees with our ordering, but it was not precise enough to copy.
- **EA Rugby 08 and Rugby Challenge:** no ratings are published online, so they could not be used for the legends.

## Result
- Gold share among non-icon cards went from 25.9% to 22.3% (61 gold, 154 silver, 59 bronze, 33 icons).
- The top current cards are Dupont 96, then Marx and P-S du Toit at 94, then Bielle-Biarrey at 93, then Etzebeth, Kolbe and Beirne at 92.
- No current player outranks the top icons.
- No position or nationality errors were found that needed a change. Ben Healy (SCO), Adam Coleman and Ben Tameifuna (TGA), Santiago Arata (URU) and Cristian Ojovan (MDA) were checked.
- `node tests/sim.js` gives the same result before and after: the sim teams do not depend on these ratings.

## Known squad gaps (not changed here: squads are out of scope)
Some 2025 Dream Team / RugbyPass Top-20 players are missing from the international squads:
- Sacha Feinberg-Mngomezulu (RugbyPass #1), Thomas du Toit and RG Snyman (RSA).
- Ardie Savea and Fabian Holland (NZL).
- Maro Itoje (ENG).
- Caelan Doris (IRL).
- Huw Jones (SCO).
- Thomas Ramos (FRA).

## Notable changes: current players
| Player | ovr old → new | Why |
|---|---|---|
| Cyril Baille | 90 → 86 | 33, injury-hit, outside RugbyPass Top 100 (Dec 2025) |
| Peato Mauvaka | 88 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Emmanuel Meafou | 90 → 87 | RugbyPass #70; lock pace was too high |
| Thibaud Flament | 87 → 85 | squad player for France in 2025-26 |
| Anthony Jelonch | 89 → 85 | injury-hit, no longer a France regular |
| Jack Willis | 87 → 89 | Top 14 Player of the Year 2025 and 2026 (Nuit du Rugby) |
| Antoine Dupont | 96 → 96 | RugbyPass #2; France entry (pow 92, kic 93) unified with the club line |
| Romain Ntamack | 91 → 90 | RugbyPass #86; Jalibert started at 10 in the 2026 Six Nations; kept world-class |
| Tommaso Menoncello | 85 → 87 | 2026 Six Nations Player of the Championship shortlist; RugbyPass #59 |
| Ange Capuozzo | 86 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Teddy Thomas | 84 → 82 | 32, no longer capped |
| Cameron Woki | 86 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Maxime Lucu | 85 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Matthieu Jalibert | 91 → 89 | Top 14 POY finalist 2026 and France starter; kicking 98 was above Ntamack/Russell |
| Yoram Moefana | 85 → 86 | calibrated against RugbyPass Top 100 / recent form |
| Damian Penaud | 91 → 90 | RugbyPass #15 but dropped by France for the 2026 Six Nations |
| Pierre Bourgarit | 86 → 82 | not a France regular |
| Will Skelton | 88 → 89 | RugbyPass #23 |
| Salmaan Moerat | 86 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Grégory Alldritt | 91 → 88 | RugbyPass #52; dropped by France for the 2026 Six Nations |
| Jonathan Danty | 86 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Davit Niniashvili | 84 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Kyle Sinckler | 85 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Charles Ollivon | 87 → 86 | RugbyPass #94 |
| Gaël Fickou | 85 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Gabin Villière | 85 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Taniela Tupou | 87 → 85 | club (87) and Wallabies (85) entries unified |
| Hugo Auradou | 80 → 83 | club (80) and France (85) entries disagreed; unified |
| Émilien Gailleton | 82 → 84 | club and France entries unified |
| Baptiste Jauneau | 86 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Harry Plummer | 80 → 84 | Top 14 POY finalist 2026 |
| Jonny Gray | 84 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Paolo Garbisi | 85 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Ox Nché | 89 → 91 | World Rugby POY nominee and Dream Team 2025; RugbyPass #11 |
| Pieter-Steph du Toit | 93 → 94 | two-time World Rugby POY (2019, 2024), 2025 nominee and Dream Team; RugbyPass #3 |
| Siya Kolisi | 89 → 88 | calibrated against RugbyPass Top 100 / recent form |
| Jasper Wiese | 88 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Cobus Reinach | 88 → 86 | RugbyPass #66, not first-choice |
| Handré Pollard | 89 → 88 | Feinberg-Mngomezulu (RugbyPass #1) is now first-choice 10 |
| Damian de Allende | 90 → 88 | RugbyPass #32 |
| Jesse Kriel | 88 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Kurt-Lee Arendse | 90 → 88 | RugbyPass #71 |
| Ethan de Groot | 88 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Codie Taylor | 90 → 87 | RugbyPass #51 |
| Scott Barrett | 90 → 88 | RugbyPass #64 |
| Cam Roigard | 88 → 90 | Dream Team 2025; RugbyPass #21 |
| Beauden Barrett | 91 → 88 | RugbyPass #77 |
| Jordie Barrett | 91 → 90 | calibrated against RugbyPass Top 100 / recent form |
| Rieko Ioane | 89 → 85 | outside RugbyPass Top 100 |
| Will Jordan | 92 → 91 | calibrated against RugbyPass Top 100 / recent form |
| Andrew Porter | 88 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Tadhg Beirne | 91 → 92 | Dream Team 2024 and 2025; RugbyPass #14 |
| James Ryan | 86 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Josh van der Flier | 90 → 87 | RugbyPass #72; tackling 99 too high |
| Jamison Gibson-Park | 88 → 90 | RugbyPass #16 |
| Bundee Aki | 87 → 86 | calibrated against RugbyPass Top 100 / recent form |
| Garry Ringrose | 88 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Mack Hansen | 87 → 85 | RugbyPass #96 |
| Hugo Keenan | 88 → 86 | RugbyPass #74 |
| Louis Bielle-Biarrey | 92 → 93 | Six Nations POC 2025 and 2026, World Rugby POY nominee and Dream Team 2025; club and France entries unified |
| Jamie George | 86 → 84 | 35, now a bench hooker |
| Tom Curry | 88 → 89 | Dream Team 2025; RugbyPass #27 |
| Alex Mitchell | 84 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Henry Slade | 85 → 84 | calibrated against RugbyPass Top 100 / recent form |
| Tommy Freeman | 90 → 89 | calibrated against RugbyPass Top 100 / recent form |
| Immanuel Feyi-Waboso | 86 → 88 | RugbyPass #25 |
| Finn Russell | 90 → 91 | RugbyPass #10 |
| Sione Tuipulotu | 87 → 89 | RugbyPass #24 |
| Darcy Graham | 87 → 86 | calibrated against RugbyPass Top 100 / recent form |
| Duhan van der Merwe | 86 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Fraser McReight | 86 → 87 | calibrated against RugbyPass Top 100 / recent form |
| Harry Wilson | 84 → 87 | Dream Team 2025 |
| Hunter Paisami | 84 → 83 | calibrated against RugbyPass Top 100 / recent form |
| Len Ikitau | 83 → 87 | Dream Team 2025; RugbyPass #29 (biggest climber) |
| Max Jorgensen | 84 → 85 | calibrated against RugbyPass Top 100 / recent form |
| Tom Wright | 84 → 86 | RugbyPass #38 |
| Santiago Carreras | 83 → 85 | RugbyPass #50 |

## Icons (ovr and sub-stats)
| Icon | Changes |
|---|---|
| Jonah Lomu | ovr 97→96, pac 99→97, tac 97→78, han 86→82, kic 66→60 |
| Serge Blanco | pac 99→95, pow 86→80, tac 87→82, han 92→93, kic 95→92 |
| Richie McCaw | pac 98→88, pow 98→90, han 94→88, kic 63→58 |
| Dan Carter | pac 99→90, pow 84→80, tac 89→86, han 99→97 |
| Jonny Wilkinson | ovr 97→96, pac 95→82, pow 80→82, tac 99→98, han 99→93 |
| Brian O'Driscoll | ovr 97→96, pac 99→92, pow 99→85, tac 99→92, han 99→96, kic 75→72 |
| Thierry Dusautoir | pac 89→86, han 82→80, kic 55→52 |
| Bryan Habana | pow 89→82, tac 86→84, han 81→84, kic 68→66 |
| Shane Williams | pac 99→98, pow 72→66, tac 83→78, han 82→88, kic 65→70 |
| Martin Johnson | ovr 96→95, pac 78→64, pow 99→97, tac 99→94, han 78→76, kic 54→45 |
| David Campese | pac 99→95, pow 78→74, tac 73→72, han 92→94, kic 73→80 |
| George Gregan | pac 96→88, pow 74→72, han 99→97, kic 87→85 |
| Philippe Sella | pac 97→90, pow 99→90, tac 99→93, han 97→91, kic 68→66 |
| Frédéric Michalak | ovr 91→89, pac 93→85, pow 70→68, tac 78→74, han 99→93, kic 97→93 |
| Imanol Harinordoquy | pac 91→86, pow 97→92, tac 93→90, han 93→90, kic 60→58 |
| Sébastien Chabal | ovr 90→87, pac 78→74, pow 98→97, tac 89→86, han 76→72, kic 58→50 |
| Vincent Clerc | ovr 91→89, pac 99→96, pow 86→76, tac 83→78, han 78→82, kic 58→60 |
| Juan Martín Hernández | pac 99→86, tac 83→82, han 99→94, kic 99→97 |
| Os du Randt | ovr 93→92, pac 66→60, pow 99→98, tac 94→88, han 71→70, kic 46→40 |
| Paul O'Connell | pac 76→66, pow 98→96, tac 99→95, han 82→80, kic 52→48 |
| Sergio Parisse | pac 83→82, pow 99→94, tac 98→90, han 91→93, kic 60→62 |
| Gareth Edwards | ovr 98→97, pac 99→94, pow 89→82, tac 92→88, han 99→98, kic 96→92 |
| Jean-Pierre Rives | ovr 93→92, pac 92→90, pow 91→84, tac 99→98, han 85→84, kic 58→52 |
| Fabien Pelous | pac 74→64, pow 96→95, tac 99→92, kic 50→46 |
| Johnny Sexton | pac 88→78, pow 82→80, tac 91→90, kic 99→97 |
| Kieran Read | pac 90→86, pow 99→93, tac 99→92, han 95→94, kic 60→58 |
| Victor Matfield | pac 78→68, pow 96→92, tac 99→90, han 84→86, kic 52→48 |
| Fourie du Preez | pac 91→86, pow 83→78, tac 84→82, han 99→96, kic 89→92 |
| Ma'a Nonu | pac 96→88, pow 99→94, tac 99→88, han 90→88, kic 67→68 |
| Sam Warburton | pac 83→82, pow 91→88, tac 99→95, han 78→80, kic 58→52 |
| Alun Wyn Jones | ovr 94→93, pac 75→65, pow 97→94, tac 99→93, han 75→76, kic 49→45 |
| Tana Umaga | pac 90→88, pow 99→92, tac 95→90, han 88→86, kic 63→62 |
| Schalk Burger | pac 84→82, pow 98→94, tac 99→96, han 79→78, kic 59→55 |

## Sources
- https://www.world.rugby/news/1018819/world-rugby-awards-2025-malcolm-marx-fabian-holland-and-santiago-pedrero-headline-mens-category-winners
- https://www.world.rugby/news/1018839/seven-nations-represented-in-the-world-rugby-mens-15s-dream-team-of-the-year-2025
- https://www.rugbypass.com/top-100-mens-rugby-players (and https://www.world.rugby/news/1019785/the-best-rugby-players-in-the-world-revealed-by-rugbypass)
- https://rte.ie/sport/rugby/2026/0402/1566539-bielle-biarrey-named-six-nations-player-of-the-tournament/
- https://www.rugbypass.com/news/nuit-du-rugby-2026-tous-les-laureats-en-un-coup-doeil/
- https://djcoilrugby.com/2026/07/02/toulouse-secures-historic-fourth-consecutive-top-14-title/
- https://ewn.co.za/2026/02/03/fit-again-dupont-returns-to-france-team-to-face-ireland
- https://board.bigant.com/t/fun-with-player-ratings/1242

## Added stars (2026-10-26)
Missing from the squad snapshots but essential for the card game: Feinberg-Mngomezulu FH 93, Savea N8 93, Itoje LK 92, Ramos FB 91, Snyman LK 90, Doris N8 90, Thomas du Toit PR 89, Huw Jones CE 88 (RugbyPass Top 100 Dec 2025 order).
