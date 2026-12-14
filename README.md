# SALTWARDEN — Tidegate Tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Bozet404/best-turn-based-tactics-game-20261213-1600/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Bozet404/best-turn-based-tactics-game-20261213-1600/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

Entered in the [make.fun turn-based tactics bounty](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600).

A complete, original turn-based tactics game in the browser: five Saltwardens
hold the salt flats against brine raiders across two hand-built maps.

![Saltwarden cover](screenshots/1-tidegate-forecast.jpg)

## Play

Open `game/index.html` in a desktop browser, or serve it:

```sh
node serve.ts          # http://localhost:8077/
```

No build step, no network requests, no dependencies. Node 22.18+ only for
`main.ts` / `serve.ts`; the game itself is plain HTML, CSS and ES modules.

## The game

- **Initiative turn order** — fastest unit acts first; the queue is always
  visible with HP, team and who has already acted this round.
- **Five warden classes**, each with a weapon range and a cooldown ability:
  Warden (Shield Wall), Lancer (Piercing Gaff), Slinger (Scatter Stones),
  Tidecaller (Mend), Sapper (Salt Bomb, friendly fire included).
- **Four raider classes** with a scoring AI: they focus the wounded, hunt the
  healer, take marsh cover and dune crests, and respect counterattacks.
  Hexers poison; the Hull Brute is armoured and hits like an anchor chain.
- **Terrain that changes the plan** — marsh reeds (+20 cover, cost 2), dune
  crests (+10 hit, +1 ranged reach), tide pools (heal 3), reef rock (blocks
  movement and sight lines), and an open causeway with no cover at all.
- **Damage forecast before you commit** — hit %, damage, crit, lethal marker,
  counterattack, and the reasons (cover, high ground) spelled out. Misses
  show the roll, so a whiff never feels arbitrary.
- **Two-map campaign** — clear the Tidegate Causeway (7 raiders), survivors
  heal half their missing HP, then break the Kiln Flats ambush (8 raiders).
  Lose all five wardens and the raid wins; retry the map from the overlay.
- **Controls** — mouse hover/click, plus keyboard: arrows/WASD cursor,
  Enter/Space confirm, `1` weapon, `2` ability, `Esc` cancel, `U` undo move,
  `E` end turn, `H` help, `M` mute, `R` restart map. Every button works.
- **Synthesised sound** — WebAudio oscillators and noise, no audio files.

## Layout

| File | Job |
| --- | --- |
| `game/index.html` + `game/style.css` | Page shell, panels, bright salt-flat UI |
| `game/src/data.js` | Terrain, unit classes, the two maps |
| `game/src/rules.js` | Movement flood-fill, line of sight, forecast maths |
| `game/src/ai.js` | Raider planning: target scoring, cover, standoff |
| `game/src/render.js` | Canvas board, terrain marks, unit silhouettes |
| `game/src/audio.js` | WebAudio sound effects |
| `game/src/main.js` | State, turn flow, input, DOM panels |
| `main.ts` | Hands in `game/` + `screenshots/` and writes `dossier.json` |
| `vendor/makefun-game.ts` | Kit library, copied unchanged |

## Screenshots

1. `screenshots/1-tidegate-forecast.jpg` — Slinger targeting the Hull Brute,
   move/range overlays and damage forecast on screen.
2. `screenshots/2-salt-bomb-targeting.jpg` — Sapper area targeting with the
   blast cross and friendly-fire forecast.
3. `screenshots/3-kiln-flats-enemy-turn.jpg` — Map 2, enemy turn banner,
   turn order and battle log mid-fight.
4. `screenshots/4-victory.jpg` — Campaign victory overlay with battle stats.

All screenshots are real renders of the game's own code in headless Chrome
(`#shot1` … `#shot4` in the URL reproduce those exact game states, and
`#test` runs the in-page self-test suite).

## License

MIT — see `LICENSE`.
