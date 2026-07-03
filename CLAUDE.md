# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project: Microcosm

A single-page browser game (vanilla JS + Canvas 2D, no build step). The player is a single-celled organism in a rectangular arena: eat food/small bacteria, avoid larger hostile organisms, survive virus infections.

## Run / Develop

No build. Serve the directory over HTTP (browsers block `file://` modules and `mousemove` quirks on some setups):

```bash
python3 -m http.server 8000
# then open http://127.0.0.1:8000/index.html
```

Syntax-check JS only:

```bash
node --check game.js
```

There are no tests, no linter, no formatter configured.

## File layout

- `index.html` — three overlay screens (start, gameplay HUD, game-over) + a single `<canvas id="arena">`. HUD elements and buttons are referenced by id.
- `styles.css` — dark bio theme, full-viewport canvas, HUD pills, infection panel with `.is-orange` / `.is-red` modifiers, screen overlays.
- `game.js` — the entire game in one IIFE. No modules, no globals leak.

## Architecture (game.js)

Single IIFE, top-to-bottom:

1. **`CFG`** — tunable constants. World size, entity targets, infection durations/targets/penalties, growth factors. Edit here to rebalance.
2. **Helpers** — `rand`, `clamp`, `dist2`, `radiusFromMass(m) = sqrt(m)*3.2`. Radius scales with `sqrt(mass)`, so mass-to-size is sub-linear.
3. **Canvas / input** — `resize()` sets DPR transform; mouse position is the player's aim target; `Space` = dash.
4. **Entities** — uniform shape `{ id, type, x, y, vx, vy, radius, mass, color, kind, wobble, alive }`. Types: `food`, `bacteria`, `hostile`, `virus`. `kind` is set only for viruses (`"orange"` | `"red"`).
5. **Player** — lives in the `player` module-level var. Infection state: `player.infected = { kind, timeLeft, timeMax, eaten, target, penalty } | null`. Cure threshold is biomass eaten during infection, not time.
6. **`update(dt)`** — input → integrate → collisions → infection cure check → starvation guard → camera → replenish targets every 0.5s.
7. **`render(t)`** — background (gradient + grid + world bounds outline) → entities → player → aim line. All world→screen via `worldToScreen(x, y)`.
8. **HUD update** — DOM text writes per frame for mass/score/time/dash; infection panel toggled by class.
9. **Screens** — `showStart` / `showGameplay` / `showGameOver` flip `.hidden` on the three overlay divs.
10. **`frame(now)`** — `requestAnimationFrame` loop. `dt` clamped to 0.05s to survive tab-switch hitches.

## Key gameplay invariants

- Player speed = `max(40, 110 - mass * 0.0024)`. Bigger = slower.
- Eat rule: entity is edible iff `player.radius * 0.85 > entity.radius`. Reverse = damage (`food`/`bacteria`) or instant death (`hostile`).
- Dash: `Space` while mass > `dashCost+5` and `dashCooldown` ≤ 0. Adds impulse +6% to mass loss, 0.9s cooldown.
- Infection: timer counts down; on zero → die. Eating during infection adds to `eaten`. On `eaten >= target` → cure, clear infection. Penalty debt is tracked but not yet applied on cure/fail.
- Hostiles drift toward the player and are capped at `CFG.hostile.speed`.

## Pitfalls to avoid when editing

- `spawnHostile()` clamps the spawn point to world bounds. If the player is near a wall, the clamp can drop the hostile on top of the player → instant death. The function mirrors the spawn to the opposite edge when the resulting distance is < 400. Keep this guard when touching spawn logic.
- `fillWorld()` runs both at init and at `newGame()`. It calls `spawnHostile()`, which reads `player` — make sure `player` is assigned before `fillWorld()`.
- HUD elements are looked up by id into the `ui` object at script load. If you add new HUD fields, add them to `index.html` *and* the `ui` map.
- All entity collision goes through one `for…of entities` loop in `update()`. Don't add per-frame allocations there.
- `radiusFromMass` is the single source of truth for sizing. Don't compute radius inline elsewhere.
