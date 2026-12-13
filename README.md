# Lantern Cove — One Day of Fishing

[![make.fun bounty](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/Hasanrdp/best-fishing-game-20261213-1200/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/Hasanrdp/best-fishing-game-20261213-1200/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

A complete fishing game that runs offline in a desktop browser from static
files. You get one day on the dock at Lantern Cove, dawn to dark, and every
fish you land sells at the stall by the kilo.

## How to play

- **Cast** — hold SPACE or the mouse to charge, release to throw. Arrow keys
  or the mouse aim. Farther casts land in deeper water: the shallows, the
  mid-water, and the deep shelf each hold different fish.
- **Hook** — nibbles are lies. Strike the instant **BITE!** flashes; a fast
  strike is a perfect hook and pays 1.5x.
- **Reel** — hold to reel the fish in, but watch the tension meter. When the
  fish telegraphs and surges, let go or the line snaps. Slack off too long
  and it shakes the hook.
- **Sell and upgrade** — every catch is counted in the tally and sold at the
  stall. Press **B** to spend coins on a longer rod, braided line, a glow
  lure, and a dock lantern that makes dusk catches pay more.
- **Log book** — press **L** to see all twelve species, which you have found,
  and your best weights. **P** pauses, **M** mutes.

Twelve species feed at different depths and hours — Paper Koi at dawn, Reed
Pike at midday, Mudwhiskers and the crowned Lantern King at dusk. Golden-hour
catches pay a bonus, combos add coins, and at dark the day is graded S to D.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` through any static file server. No build step, no
network requests, no libraries — canvas, WebAudio-synthesized sound, and
three small ES modules.

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and
writes `dossier.json` with the vendored make.fun library in `vendor/`.

Built for the make.fun bounty
[Make the best fishing game](https://make.fun/bounty/best-fishing-game-20261213-1200).
MIT licensed; see `LICENSE`.
