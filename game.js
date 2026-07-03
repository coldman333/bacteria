// Microcosm — MVP core loop
// Vanilla JS + Canvas 2D. No build, no deps.

(() => {
  "use strict";

  // ---------- Config ----------
  const CFG = {
    world: { w: 4000, h: 2800 },
    player: {
      startMass: 30,
      minSpeed: 75,
      speedByMass: 0.0008, // mass * this subtracted from base speed
      eatRadiusRatio: 0.85, // ratio of own radius to be eaten
      dashCost: 6,
      dashImpulse: 380,
      dashCooldown: 0.9,
    },
    food: {
      target: 240,
      radius: 4,
      mass: 2,
      color: "#86efac",
    },
    bacteria: {
      target: 28,
      radiusMin: 10,
      radiusMax: 18,
      speed: 60,
      massFromArea: true,
      color: "#4ade80",
    },
    hostile: {
      target: 8,
      radiusMin: 30,
      radiusMax: 60,
      speed: 55,
      color: "#ef4444",
    },
    virus: {
      target: 3,
      radius: 16,
      drift: 30,
    },
    infection: {
      orange: { duration: 15, target: 150, penalty: 100, color: "#f59e0b" },
      red: { duration: 10, target: 300, penalty: 200, color: "#ef4444" },
    },
    growth: {
      // mass added = eaten.radius * factor
      gain: 1.2,
      loss: 0.6, // mass lost when damaged
    },
    camera: {
      // Zoom out as player grows so the cell never dominates the screen.
      // screenFill = player radius / min(viewport).
      // Below startFill: scale 1. Above maxFill: scale clamps at minScale.
      // Between: linear lerp.
      startFill: 0.10,  // begin easing early
      maxFill: 0.22,    // fully zoomed
      minScale: 0.18,   // show up to ~5.5x more world when huge
      lerpRate: 4,
    },
  };

  // ---------- Helpers ----------
  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist2 = (ax, ay, bx, by) => {
    const dx = ax - bx;
    const dy = ay - by;
    return dx * dx + dy * dy;
  };
  const TAU = Math.PI * 2;

  // mass -> radius
  const radiusFromMass = (m) => Math.sqrt(m) * 3.2;

  // ---------- Canvas ----------
  const canvas = document.getElementById("arena");
  const ctx = canvas.getContext("2d");

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  const view = { w: () => window.innerWidth, h: () => window.innerHeight };

  // ---------- Input ----------
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false };
  window.addEventListener("keydown", (e) => {
    keys.add(e.code);
    if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("mousemove", (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  });
  window.addEventListener("mousedown", () => (mouse.down = true));
  window.addEventListener("mouseup", () => (mouse.down = false));

  // ---------- World / entities ----------
  /** @type {Entity[]} */
  let entities = [];
  let entityCount = 0;
  const typeCounts = { food: 0, bacteria: 0, hostile: 0, virus: 0 };
  /** @type {Player} */
  let player;
  let camera = { x: 0, y: 0 };
  let cameraScale = 1; // world units per screen unit (1 = no zoom)
  let startTime = 0;
  let running = false;
  let dead = false;
  let deathReason = "";
  let dashCooldown = 0;

  // Time-based spawning bookkeeping
  let spawnTimer = 0;

  let nextId = 1;
  const id = () => nextId++;

  function makeEntity(type, x, y, opts = {}) {
    const radius = opts.radius ?? radiusFromMass(opts.mass ?? 10);
    return {
      id: id(),
      type,
      x,
      y,
      vx: opts.vx ?? 0,
      vy: opts.vy ?? 0,
      radius,
      mass: opts.mass ?? Math.max(4, (radius * radius) / 10),
      color: opts.color ?? "#86efac",
      kind: opts.kind ?? null, // for viruses
      wobble: Math.random() * TAU,
      wobble2: Math.random() * TAU,
      hue: rand(-8, 8), // small per-entity color jitter
      alive: true,
    };
  }

  function spawnFood() {
    const x = rand(40, CFG.world.w - 40);
    const y = rand(40, CFG.world.h - 40);
    entities.push(makeEntity("food", x, y, { radius: CFG.food.radius, mass: CFG.food.mass, color: CFG.food.color }));
    typeCounts.food++;
    entityCount++;
  }
  function spawnBacteria() {
    const r = rand(CFG.bacteria.radiusMin, CFG.bacteria.radiusMax);
    const mass = (r * r) / 4;
    const x = rand(60, CFG.world.w - 60);
    const y = rand(60, CFG.world.h - 60);
    const a = rand(0, TAU);
    const e = makeEntity("bacteria", x, y, {
      radius: r,
      mass,
      color: CFG.bacteria.color,
      vx: Math.cos(a) * CFG.bacteria.speed,
      vy: Math.sin(a) * CFG.bacteria.speed,
    });
    entities.push(e);
    typeCounts.bacteria++;
    entityCount++;
  }
  function spawnHostile() {
    const r = rand(CFG.hostile.radiusMin, CFG.hostile.radiusMax);
    const mass = (r * r) / 2;
    // spawn far from player. Mirror to opposite edge if clamping would
    // drop us next to the player (avoids instant kills when near a wall).
    const angle = rand(0, TAU);
    const dist = Math.max(view.w(), view.h()) * 0.6 + 300;
    let x = player.x + Math.cos(angle) * dist;
    let y = player.y + Math.sin(angle) * dist;
    x = clamp(x, 60, CFG.world.w - 60);
    y = clamp(y, 60, CFG.world.h - 60);
    const minSep = 400;
    if (dist2(x, y, player.x, player.y) < minSep * minSep) {
      x = CFG.world.w - x;
      y = CFG.world.h - y;
      x = clamp(x, 60, CFG.world.w - 60);
      y = clamp(y, 60, CFG.world.h - 60);
    }
    const a = rand(0, TAU);
    entities.push(
      makeEntity("hostile", x, y, {
        radius: r,
        mass,
        color: CFG.hostile.color,
        vx: Math.cos(a) * CFG.hostile.speed,
        vy: Math.sin(a) * CFG.hostile.speed,
      })
    );
    typeCounts.hostile++;
    entityCount++;
  }
  function spawnVirus(kind) {
    const r = CFG.virus.radius;
    const x = rand(80, CFG.world.w - 80);
    const y = rand(80, CFG.world.h - 80);
    const color = kind === "red" ? CFG.infection.red.color : CFG.infection.orange.color;
    entities.push(
      makeEntity("virus", x, y, {
        radius: r,
        mass: 0,
        color,
        kind,
        vx: rand(-CFG.virus.drift, CFG.virus.drift),
        vy: rand(-CFG.virus.drift, CFG.virus.drift),
      })
    );
    typeCounts.virus++;
    entityCount++;
  }

  function fillWorld() {
    for (let i = 0; i < CFG.food.target; i++) spawnFood();
    for (let i = 0; i < CFG.bacteria.target; i++) spawnBacteria();
    for (let i = 0; i < CFG.hostile.target / 2; i++) spawnHostile();
    for (let i = 0; i < CFG.virus.target / 2; i++) spawnVirus(Math.random() < 0.5 ? "orange" : "red");
  }

  // ---------- Player ----------
  function makePlayer() {
    return {
      x: CFG.world.w / 2,
      y: CFG.world.h / 2,
      vx: 0,
      vy: 0,
      mass: CFG.player.startMass,
      score: 0,
      infected: null, // { kind, timeLeft, eaten, target, penalty }
      alive: true,
      wobble: 0,
    };
  }

  // ---------- Infection ----------
  function infect(kind) {
    const def = CFG.infection[kind];
    player.infected = {
      kind,
      timeLeft: def.duration,
      timeMax: def.duration,
      eaten: 0,
      target: def.target,
      penalty: def.penalty,
    };
  }

  function clearInfection() {
    player.infected = null;
  }

  function die(reason) {
    if (dead) return;
    dead = true;
    deathReason = reason;
    showGameOver(reason);
  }

  // ---------- Update ----------
  function update(dt) {
    if (!player.alive) return;

    // Player input — keyboard (WASD/Arrows) or mouse aim as fallback
    let nx = 0, ny = 0;
    const left = keys.has("KeyA") || keys.has("ArrowLeft");
    const right = keys.has("KeyD") || keys.has("ArrowRight");
    const up = keys.has("KeyW") || keys.has("ArrowUp");
    const down = keys.has("KeyS") || keys.has("ArrowDown");
    if (left || right || up || down) {
      const kx = (right ? 1 : 0) - (left ? 1 : 0);
      const ky = (down ? 1 : 0) - (up ? 1 : 0);
      const klen = Math.hypot(kx, ky) || 1;
      nx = kx / klen;
      ny = ky / klen;
    } else {
      const vw = view.w();
      const vh = view.h();
      const dx = mouse.x - vw / 2;
      const dy = mouse.y - vh / 2;
      const dlen = Math.hypot(dx, dy) || 1;
      nx = dx / dlen;
      ny = dy / dlen;
    }

    const pr = radiusFromMass(player.mass);
    const sp = Math.max(40, CFG.player.minSpeed - player.mass * CFG.player.speedByMass);
    player.vx = nx * sp;
    player.vy = ny * sp;

    // Dash
    if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - dt);
    if (keys.has("Space") && dashCooldown <= 0 && player.mass > CFG.player.dashCost + 5) {
      player.vx += nx * CFG.player.dashImpulse;
      player.vy += ny * CFG.player.dashImpulse;
      player.mass -= CFG.player.dashCost;
      dashCooldown = CFG.player.dashCooldown;
    }

    // Integrate
    player.x = clamp(player.x + player.vx * dt, pr, CFG.world.w - pr);
    player.y = clamp(player.y + player.vy * dt, pr, CFG.world.h - pr);
    player.wobble += dt * 4;

    // Infection timer
    if (player.infected) {
      player.infected.timeLeft -= dt;
      if (player.infected.timeLeft <= 0) {
        die(`Infection overwhelmed your cell (${player.infected.kind}).`);
        return;
      }
    }

    // Entities integration
    const ents = entities;
    const entLen = ents.length;
    for (let i = 0; i < entLen; i++) {
      const e = ents[i];
      if (!e.alive) continue;
      if (e.type === "bacteria" || e.type === "hostile") {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.wobble += dt * 2;
        if (e.x < e.radius || e.x > CFG.world.w - e.radius) e.vx *= -1;
        if (e.y < e.radius || e.y > CFG.world.h - e.radius) e.vy *= -1;
        e.x = clamp(e.x, e.radius, CFG.world.w - e.radius);
        e.y = clamp(e.y, e.radius, CFG.world.h - e.radius);
        if (e.type === "hostile") {
          const ax = player.x - e.x;
          const ay = player.y - e.y;
          const al = Math.hypot(ax, ay) || 1;
          e.vx += (ax / al) * 12 * dt;
          e.vy += (ay / al) * 12 * dt;
          const sl = Math.hypot(e.vx, e.vy);
          const cap = CFG.hostile.speed;
          if (sl > cap) {
            e.vx = (e.vx / sl) * cap;
            e.vy = (e.vy / sl) * cap;
          }
        }
      } else if (e.type === "virus") {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.wobble += dt * 3;
        if (e.x < e.radius || e.x > CFG.world.w - e.radius) e.vx *= -1;
        if (e.y < e.radius || e.y > CFG.world.h - e.radius) e.vy *= -1;
      }
    }

    // Collisions
    for (let i = 0; i < entLen; i++) {
      const e = ents[i];
      if (!e.alive) continue;
      const d2 = dist2(player.x, player.y, e.x, e.y);
      const rr = pr + e.radius;
      if (d2 > rr * rr) continue;

      if (e.type === "food") {
        e.alive = false;
        typeCounts.food--;
        const gain = e.mass * CFG.growth.gain;
        player.mass += gain;
        player.score += 1;
        if (player.infected) player.infected.eaten += 1;
      } else if (e.type === "bacteria") {
        if (pr * CFG.player.eatRadiusRatio > e.radius) {
          e.alive = false;
          typeCounts.bacteria--;
          const gain = e.mass * CFG.growth.gain;
          player.mass += gain;
          player.score += 2;
          if (player.infected) player.infected.eaten += Math.max(2, Math.round(e.mass / 3));
        } else if (e.radius * 0.9 > pr) {
          player.mass -= CFG.growth.loss * e.mass * dt * 6;
        }
      } else if (e.type === "hostile") {
        if (pr * 0.9 > e.radius) {
          e.alive = false;
          typeCounts.hostile--;
          player.mass += e.mass * CFG.growth.gain;
          player.score += 5;
        } else {
          die("Consumed by a larger organism.");
          return;
        }
      } else if (e.type === "virus") {
        e.alive = false;
        typeCounts.virus--;
        if (!player.infected) infect(e.kind);
        else player.infected.timeLeft = Math.max(player.infected.timeLeft, CFG.infection[e.kind].duration);
      }
    }

    // Check infection cure
    if (player.infected && player.infected.eaten >= player.infected.target) {
      clearInfection();
    }

    // Starvation guard
    if (player.mass < 4) {
      die("You dissolved into the medium.");
      return;
    }

    // Camera follows player
    camera.x = player.x;
    camera.y = player.y;

    // Smooth zoom out as player grows. Scale < 1 = zoom out (more world visible).
    const minSide = Math.min(view.w(), view.h());
    const fill = pr / minSide;
    let targetScale = 1;
    if (fill > CFG.camera.maxFill) {
      targetScale = CFG.camera.minScale;
    } else if (fill > CFG.camera.startFill) {
      const t = (fill - CFG.camera.startFill) / (CFG.camera.maxFill - CFG.camera.startFill);
      targetScale = 1 - (1 - CFG.camera.minScale) * t;
    }
    const k = 1 - Math.exp(-CFG.camera.lerpRate * dt);
    cameraScale += (targetScale - cameraScale) * k;

    // Replenish entities (target counts)
    spawnTimer += dt;
    if (spawnTimer > 0.5) {
      spawnTimer = 0;
      while (typeCounts.food < CFG.food.target) spawnFood();
      while (typeCounts.bacteria < CFG.bacteria.target) spawnBacteria();
      while (typeCounts.hostile < CFG.hostile.target) spawnHostile();
      while (typeCounts.virus < CFG.virus.target) spawnVirus(Math.random() < 0.5 ? "orange" : "red");
    }

    // In-place compaction (drop dead)
    let w = 0;
    for (let i = 0; i < entityCount; i++) {
      const e = ents[i];
      if (e.alive) {
        if (w !== i) ents[w] = e;
        w++;
      }
    }
    ents.length = w;
    entityCount = w;
  }

  // ---------- Render ----------
  // Pre-baked grid tile. Large enough to cover any viewport.
  const GRID_SIZE = 80;
  const GRID_TILE_W = 2560;
  const GRID_TILE_H = 1600;
  const gridCanvas = document.createElement("canvas");
  gridCanvas.width = GRID_TILE_W;
  gridCanvas.height = GRID_TILE_H;
  (() => {
    const g = gridCanvas.getContext("2d");
    g.fillStyle = "rgba(74, 222, 128, 0.06)";
    for (let x = 0; x < GRID_TILE_W; x += GRID_SIZE) {
      for (let y = 0; y < GRID_TILE_H; y += GRID_SIZE) {
        g.fillRect(x, y, 1.2, 1.2);
      }
    }
  })();

  // Cached player body gradient (rebuilt only on bucket change or infection).
  let playerGradKey = "";
  let playerGrad = null;
  function getPlayerGradient(r, infKind) {
    const bucket = (r * 2) | 0; // 0.5px buckets
    const key = bucket + "|" + (infKind || "none");
    if (key === playerGradKey && playerGrad) return playerGrad;
    const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    if (infKind) {
      g.addColorStop(0, "#fde68a");
      g.addColorStop(1, infKind === "red" ? "#7f1d1d" : "#b45309");
    } else {
      g.addColorStop(0, "#a7f3d0");
      g.addColorStop(1, "#065f46");
    }
    playerGradKey = key;
    playerGrad = g;
    return g;
  }

  function drawBackground() {
    const w = view.w();
    const h = view.h();
    const grad = ctx.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, Math.max(w, h));
    grad.addColorStop(0, "rgba(20, 60, 45, 0.35)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const offX = ((camera.x - w / 2) % GRID_SIZE + GRID_SIZE) % GRID_SIZE;
    const offY = ((camera.y - h / 2) % GRID_SIZE + GRID_SIZE) % GRID_SIZE;
    ctx.drawImage(gridCanvas, -offX, -offY);

    // drifting particles
    drawParticles(w, h);

    const bx = CFG.world.w / 2 - camera.x + w / 2;
    const by = CFG.world.h / 2 - camera.y + h / 2;
    ctx.strokeStyle = "rgba(74, 222, 128, 0.25)";
    ctx.lineWidth = 2;
    ctx.strokeRect(bx - CFG.world.w / 2, by - CFG.world.h / 2, CFG.world.w, CFG.world.h);
  }

  // Ambient drifting particles (plankton). Cheap: small soft dots.
  const PARTICLE_COUNT = 90;
  const particles = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    particles.push({
      x: Math.random() * CFG.world.w,
      y: Math.random() * CFG.world.h,
      r: rand(0.6, 1.8),
      vx: rand(-12, 12),
      vy: rand(-8, 8),
      a: rand(0.05, 0.18),
      phase: Math.random() * TAU,
    });
  }
  function drawParticles(vw, vh) {
    const t = performance.now() / 1000;
    const cx = camera.x - vw / 2;
    const cy = camera.y - vh / 2;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = particles[i];
      // wrap inside world
      p.x += p.vx * 0.016;
      p.y += p.vy * 0.016;
      if (p.x < 0) p.x += CFG.world.w;
      if (p.x > CFG.world.w) p.x -= CFG.world.w;
      if (p.y < 0) p.y += CFG.world.h;
      if (p.y > CFG.world.h) p.y -= CFG.world.h;
      const sx = p.x - cx;
      const sy = p.y - cy;
      if (sx < -10 || sx > vw + 10 || sy < -10 || sy > vh + 10) continue;
      const flicker = 0.7 + Math.sin(t * 1.5 + p.phase) * 0.3;
      ctx.fillStyle = `rgba(134, 239, 172, ${(p.a * flicker).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, p.r, 0, TAU);
      ctx.fill();
    }
  }

  // Compute organic membrane radius at angle a for entity e at time t.
  // Two-frequency noise + per-entity phase = no two cells look alike.
  function membraneR(e, a, t) {
    const r = e.radius;
    const w1 = Math.sin(a * 3 + e.wobble + t * 1.8);
    const w2 = Math.sin(a * 5 - e.wobble2 * 1.3 + t * 1.2);
    const w3 = Math.sin(a + t * 0.8 + e.wobble2);
    return r * (1 + w1 * 0.05 + w2 * 0.025 + w3 * 0.015);
  }

  function drawEntity(e, t, sx0, sy0) {
    const sx = e.x + sx0;
    const sy = e.y + sy0;
    const r0 = e.radius;
    const breath = 1 + Math.sin(e.wobble + t * 2) * 0.04;
    const r = r0 * breath;
    // squish along velocity (soft, no alloc on hot path)
    const vlen = Math.hypot(e.vx, e.vy) || 1;
    const sxScale = e.vx ? 1 - Math.min(0.12, Math.abs(e.vx) / 600) : 1;
    const syScale = e.vy ? 1 - Math.min(0.12, Math.abs(e.vy) / 600) : 1;

    if (e.type === "food") {
      // soft glow halo
      const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 2.2);
      halo.addColorStop(0, "rgba(134, 239, 172, 0.45)");
      halo.addColorStop(1, "rgba(134, 239, 172, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 2.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.fill();
      // tiny highlight
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.arc(sx - r * 0.3, sy - r * 0.3, r * 0.3, 0, TAU);
      ctx.fill();
      return;
    }

    if (e.type === "bacteria") {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(e.wobble * 0.18);
      ctx.scale(sxScale, syScale);
      // outer membrane (organic wobble)
      ctx.fillStyle = "rgba(74, 222, 128, 0.18)";
      ctx.beginPath();
      const N = 22;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        const rr = membraneR(e, a, t);
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      // body with inner glow
      const grad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.95);
      grad.addColorStop(0, "#bbf7d0");
      grad.addColorStop(1, e.color);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, 0, TAU);
      ctx.fill();
      // nucleus (slight blur via shadow)
      ctx.save();
      ctx.shadowColor = "rgba(6,40,28,0.55)";
      ctx.shadowBlur = r * 0.25;
      ctx.fillStyle = "rgba(6,40,28,0.6)";
      ctx.beginPath();
      ctx.arc(r * 0.25, -r * 0.18, r * 0.22, 0, TAU);
      ctx.fill();
      ctx.restore();
      // highlight
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath();
      ctx.arc(-r * 0.3, -r * 0.35, r * 0.18, 0, TAU);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (e.type === "hostile") {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(e.wobble * 0.12);
      ctx.scale(sxScale, syScale);
      // angry membrane with soft spikes
      ctx.fillStyle = "rgba(239, 68, 68, 0.18)";
      ctx.beginPath();
      const spikes = 14;
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * TAU;
        const spike = i % 2 === 0 ? 1.16 : 0.88;
        const wob = Math.sin(a * 2 + t * 1.5 + e.wobble2) * 0.04;
        const rr = r * (spike + wob);
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      // body
      const grad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.95);
      grad.addColorStop(0, "#fca5a5");
      grad.addColorStop(1, e.color);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, 0, TAU);
      ctx.fill();
      // dark core
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.4)";
      ctx.shadowBlur = r * 0.3;
      ctx.fillStyle = "#1a0606";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, 0, TAU);
      ctx.fill();
      ctx.restore();
      // angry eye
      ctx.fillStyle = "#fff5f5";
      ctx.beginPath();
      ctx.arc(r * 0.18, -r * 0.12, r * 0.14, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#1a0606";
      ctx.beginPath();
      ctx.arc(r * 0.2, -r * 0.1, r * 0.07, 0, TAU);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (e.type === "virus") {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(e.wobble * 0.28);
      // spiky outer
      const spikes = 10;
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i / (spikes * 2)) * TAU;
        const rr = i % 2 === 0 ? r * 1.45 : r * 0.8;
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      // body
      const grad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.9);
      grad.addColorStop(0, "#fff7ed");
      grad.addColorStop(0.4, e.color);
      grad.addColorStop(1, "rgba(0,0,0,0.4)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.72, 0, TAU);
      ctx.fill();
      // dark center
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.32, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayer(t, sx0, sy0) {
    const sx = player.x + sx0;
    const sy = player.y + sy0;
    const r0 = radiusFromMass(player.mass);
    const r = r0 * (1 + Math.sin(t * 5) * 0.03);
    const inf = player.infected;
    const vlen = Math.hypot(player.vx, player.vy) || 1;
    const sqX = player.vx ? 1 - Math.min(0.14, Math.abs(player.vx) / 500) : 1;
    const sqY = player.vy ? 1 - Math.min(0.14, Math.abs(player.vy) / 500) : 1;

    // ground shadow (soft, beneath cell)
    const shadowAlpha = 0.35 + Math.sin(t * 4) * 0.05;
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy + r * 0.6, r * 0.95, r * 0.35, 0, 0, TAU);
    ctx.fill();

    // infected aura
    if (inf) {
      const auraColor = inf.kind === "red" ? "rgba(239, 68, 68, 0.35)" : "rgba(245, 158, 11, 0.35)";
      ctx.fillStyle = auraColor;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 1.6 + Math.sin(t * 8) * 4, 0, TAU);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(sqX, sqY);
    // membrane (organic, two-frequency)
    ctx.fillStyle = "rgba(74, 222, 128, 0.22)";
    ctx.beginPath();
    const N = 26;
    const wob = player.wobble;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      const w1 = Math.sin(a * 3 + wob + t * 2);
      const w2 = Math.sin(a * 4 - t * 1.4);
      const rr = r * (1 + w1 * 0.06 + w2 * 0.025);
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // body with cached gradient
    ctx.fillStyle = getPlayerGradient(r, inf ? inf.kind : null);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, TAU);
    ctx.fill();

    // nucleus (slight blur)
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = r * 0.3;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.arc(r * 0.25, -r * 0.2, r * 0.22, 0, TAU);
    ctx.fill();
    ctx.restore();

    // specular highlight
    ctx.fillStyle = "rgba(255,255,255,0.3)";
    ctx.beginPath();
    ctx.arc(-r * 0.32, -r * 0.38, r * 0.18, 0, TAU);
    ctx.fill();

    ctx.restore();
  }

  function drawAimScreen() {
    if (!player) return;
    const dpr = canvas.width / view.w();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sx = player.x - camera.x + view.w() / 2;
    const sy = player.y - camera.y + view.h() / 2;
    ctx.strokeStyle = "rgba(74, 222, 128, 0.18)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(mouse.x, mouse.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function render(t) {
    const w = view.w();
    const h = view.h();
    const dpr = canvas.width / w;
    const s = cameraScale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * w / 2 * (1 - s), dpr * h / 2 * (1 - s));
    const sx0 = -camera.x + w / 2;
    const sy0 = -camera.y + h / 2;
    drawBackground();
    for (let i = 0; i < entityCount; i++) drawEntity(entities[i], t, sx0, sy0);
    drawPlayer(t, sx0, sy0);
    drawAimScreen();
  }

  // ---------- HUD ----------
  const ui = {
    hud: document.getElementById("hud"),
    mass: document.getElementById("hud-mass"),
    score: document.getElementById("hud-score"),
    time: document.getElementById("hud-time"),
    dash: document.getElementById("hud-dash"),
    infPanel: document.getElementById("infection-panel"),
    infName: document.getElementById("infection-name"),
    infTimer: document.getElementById("infection-timer"),
    infProgress: document.getElementById("infection-progress"),
    infTarget: document.getElementById("infection-target"),
    infPenalty: document.getElementById("infection-penalty"),
    start: document.getElementById("screen-start"),
    over: document.getElementById("screen-over"),
    overTitle: document.getElementById("over-title"),
    overReason: document.getElementById("over-reason"),
    overMass: document.getElementById("over-mass"),
    overScore: document.getElementById("over-score"),
    overTime: document.getElementById("over-time"),
  };

  let hudTimer = 0;
  const hudLast = { mass: "", score: "", time: "", dash: "", infHidden: true, infKind: "", infTimer: "", infProgress: -1, infTarget: "", infPenalty: "" };
  function updateHud() {
    if (!player) return;
    const mass = Math.floor(player.mass);
    const massStr = String(mass);
    if (massStr !== hudLast.mass) {
      ui.mass.textContent = massStr;
      hudLast.mass = massStr;
    }
    const scoreStr = String(player.score);
    if (scoreStr !== hudLast.score) {
      ui.score.textContent = scoreStr;
      hudLast.score = scoreStr;
    }
    const t = ((performance.now() - startTime) / 1000) | 0;
    const timeStr = t + "s";
    if (timeStr !== hudLast.time) {
      ui.time.textContent = timeStr;
      hudLast.time = timeStr;
    }
    const dashStr = dashCooldown > 0 ? dashCooldown.toFixed(1) + "s" : "OK";
    if (dashStr !== hudLast.dash) {
      ui.dash.textContent = dashStr;
      hudLast.dash = dashStr;
    }

    if (player.infected) {
      const inf = player.infected;
      if (hudLast.infHidden) {
        ui.infPanel.classList.remove("hidden");
        hudLast.infHidden = false;
      }
      if (inf.kind !== hudLast.infKind) {
        ui.infPanel.classList.toggle("is-orange", inf.kind === "orange");
        ui.infPanel.classList.toggle("is-red", inf.kind === "red");
        ui.infName.textContent = inf.kind === "red" ? "Red Virus" : "Orange Virus";
        hudLast.infKind = inf.kind;
      }
      const infTimerStr = inf.timeLeft.toFixed(1) + "s";
      if (infTimerStr !== hudLast.infTimer) {
        ui.infTimer.textContent = infTimerStr;
        hudLast.infTimer = infTimerStr;
      }
      const pct = clamp(inf.eaten / inf.target, 0, 1) * 100;
      if (Math.abs(pct - hudLast.infProgress) > 0.5) {
        ui.infProgress.style.width = pct + "%";
        hudLast.infProgress = pct;
      }
      const targetStr = `Eat ${Math.max(0, inf.target - inf.eaten)} more biomass`;
      if (targetStr !== hudLast.infTarget) {
        ui.infTarget.textContent = targetStr;
        hudLast.infTarget = targetStr;
      }
      const penaltyStr = `-${inf.penalty} on fail`;
      if (penaltyStr !== hudLast.infPenalty) {
        ui.infPenalty.textContent = penaltyStr;
        hudLast.infPenalty = penaltyStr;
      }
    } else if (!hudLast.infHidden) {
      ui.infPanel.classList.add("hidden");
      hudLast.infHidden = true;
      hudLast.infKind = "";
    }
  }

  // ---------- Screens ----------
  function showStart() {
    ui.start.classList.remove("hidden");
    ui.over.classList.add("hidden");
    ui.hud.classList.add("hidden");
  }
  function showGameplay() {
    ui.start.classList.add("hidden");
    ui.over.classList.add("hidden");
    ui.hud.classList.remove("hidden");
  }
  function showGameOver(reason) {
    ui.over.classList.remove("hidden");
    ui.hud.classList.add("hidden");
    ui.overTitle.textContent = reason.toLowerCase().includes("infection") ? "Overwhelmed" : "Consumed";
    ui.overReason.textContent = reason;
    ui.overMass.textContent = Math.floor(player.mass);
    ui.overScore.textContent = player.score;
    const t = ((performance.now() - startTime) / 1000) | 0;
    ui.overTime.textContent = t + "s";
  }

  // ---------- Loop ----------
  let lastT = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (running && !dead) {
      update(dt);
      render(now / 1000);
      hudTimer += dt;
      if (hudTimer >= 0.1) {
        hudTimer = 0;
        updateHud();
      }
    } else if (dead) {
      render(now / 1000);
    } else {
      renderIdle(now / 1000);
    }
    requestAnimationFrame(frame);
  }

  // Idle ambient render so the start screen has motion
  function renderIdle(t) {
    const w = view.w();
    const h = view.h();
    const dpr = canvas.width / w;
    camera.x = CFG.world.w / 2;
    camera.y = CFG.world.h / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const sx0 = -camera.x + w / 2;
    const sy0 = -camera.y + h / 2;
    drawBackground();
    for (let i = 0; i < entityCount; i++) drawEntity(entities[i], t, sx0, sy0);
  }

  // ---------- Game lifecycle ----------
  function newGame() {
    entities = [];
    entityCount = 0;
    typeCounts.food = 0;
    typeCounts.bacteria = 0;
    typeCounts.hostile = 0;
    typeCounts.virus = 0;
    player = makePlayer();
    dashCooldown = 0;
    cameraScale = 1;
    startTime = performance.now();
    running = true;
    dead = false;
    deathReason = "";
    fillWorld();
    showGameplay();
  }

  document.getElementById("btn-start").addEventListener("click", newGame);
  document.getElementById("btn-retry").addEventListener("click", newGame);

  // Init
  player = makePlayer();
  fillWorld();
  showStart();
  requestAnimationFrame((t) => {
    lastT = t;
    frame(t);
  });
})();
