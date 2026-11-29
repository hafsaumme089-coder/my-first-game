(() => {
  "use strict";

  const CANVAS_W = 480;
  const CANVAS_H = 270;
  const TILE = 16;
  const GRAVITY = 940;
  const MAX_FALL = 420;
  const MOVE_ACCEL = 1150;
  const MOVE_MAX = 138;
  const GROUND_FRICTION = 1350;
  const AIR_DRAG = 520;
  const JUMP_VEL = -292;
  const DOUBLE_JUMP_VEL = -265;
  const DASH_SPEED = 290;
  const DASH_TIME = 0.16;
  const DASH_COOLDOWN = 0.95;

  const STORAGE_KEY = "pixel_quest_skybound_v1";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const audio = new window.RetroAudio();

  // DOM References
  const ui = {
    hud: document.getElementById("gameHud"),
    hearts: document.getElementById("heartsContainer"),
    dashFill: document.getElementById("dashFill"),
    stageLabel: document.getElementById("hudStageLabel"),
    timer: document.getElementById("hudTimer"),
    comboPill: document.getElementById("comboPill"),
    coins: document.getElementById("hudCoins"),
    score: document.getElementById("hudScore"),
    toast: document.getElementById("stageToast"),
    toastKicker: document.getElementById("toastKicker"),
    toastTitle: document.getElementById("toastTitle"),

    screenTitle: document.getElementById("screenTitle"),
    screenPause: document.getElementById("screenPause"),
    screenSettings: document.getElementById("screenSettings"),
    screenControls: document.getElementById("screenControls"),
    screenClear: document.getElementById("screenClear"),
    screenGameOver: document.getElementById("screenGameOver"),

    titleHighScore: document.getElementById("titleHighScore"),
    titleStars: document.getElementById("titleStars"),
    pauseStageName: document.getElementById("pauseStageName"),

    clearStars: document.getElementById("clearStars"),
    clearCoins: document.getElementById("clearCoins"),
    clearTime: document.getElementById("clearTime"),
    clearTimeBonus: document.getElementById("clearTimeBonus"),
    clearTotalScore: document.getElementById("clearTotalScore"),
    btnNextStage: document.getElementById("btnNextStage"),

    gameOverScore: document.getElementById("gameOverScore"),
    gameOverBest: document.getElementById("gameOverBest"),

    toggleSfx: document.getElementById("toggleSfx"),
    toggleBgm: document.getElementById("toggleBgm"),
    toggleCrt: document.getElementById("toggleCrt"),
    toggleTouch: document.getElementById("toggleTouch"),
    btnMuteHud: document.getElementById("btnMuteHud"),
  };

  // Persistent Save State
  const save = loadSave();

  function loadSave() {
    const defaults = {
      highScore: 0,
      starsByLevel: {},
      settings: {
        sfx: true,
        bgm: true,
        crt: true,
        touchMode: "auto", // "auto" | "on" | "off"
      },
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        highScore: Number(parsed.highScore) || 0,
        starsByLevel: parsed.starsByLevel || {},
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
      };
    } catch {
      return defaults;
    }
  }

  function persistSave() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch {
      // Ignore storage quota errors
    }
  }

  // Game State
  let gameState = "TITLE"; // TITLE, PLAYING, PAUSED, CLEAR, GAMEOVER
  let modalReturnState = "TITLE";
  let selectedStageIdx = 0;
  let globalTime = 0;
  let toastTimeout = null;

  // Input State
  const input = {
    left: false,
    right: false,
    jumpHeld: false,
    jumpPressed: false,
    dashPressed: false,
  };

  // Level Runtime Data
  let level = null;
  let grid = [];
  let mapCols = 0;
  let mapRows = 0;
  let coins = [];
  let hearts = [];
  let enemies = [];
  let springs = [];
  let checkpoints = [];
  let movingPlatforms = [];
  let particles = [];
  let popups = [];
  let goalFlag = { x: 0, y: 0 };
  let spawnPoint = { x: 32, y: 160 };

  let player = null;
  let camera = { x: 0, y: 0, shake: 0 };
  let stageStats = {
    score: 0,
    coinsCollected: 0,
    totalCoins: 0,
    elapsed: 0,
    combo: 1,
    comboTimer: 0,
    tookDamage: false,
  };

  // =========================================================================
  // INITIALIZATION & SETTINGS SYNC
  // =========================================================================

  function applySettings() {
    audio.sfxEnabled = save.settings.sfx;
    audio.bgmEnabled = save.settings.bgm;
    document.body.classList.toggle("crt-enabled", save.settings.crt);

    const hasTouch =
      "ontouchstart" in window ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth <= 820;

    const showTouch =
      save.settings.touchMode === "on" ||
      (save.settings.touchMode === "auto" && hasTouch);
    document.body.classList.toggle("show-touch-deck", showTouch);

    // Sync Toggle Buttons
    syncToggleBtn(ui.toggleSfx, save.settings.sfx);
    syncToggleBtn(ui.toggleBgm, save.settings.bgm);
    syncToggleBtn(ui.toggleCrt, save.settings.crt);

    ui.toggleTouch.textContent = save.settings.touchMode.toUpperCase();
    ui.toggleTouch.classList.toggle("is-on", save.settings.touchMode === "on");

    // Sync HUD Mute Icon opacity
    const anyAudio = save.settings.sfx || save.settings.bgm;
    ui.btnMuteHud.style.opacity = anyAudio ? "1" : "0.5";
  }

  function syncToggleBtn(btn, isOn) {
    btn.textContent = isOn ? "ON" : "OFF";
    btn.classList.toggle("is-on", isOn);
    btn.setAttribute("aria-pressed", String(isOn));
  }

  function updateTitleStats() {
    ui.titleHighScore.textContent = String(save.highScore).padStart(6, "0");
    const totalStars = Object.values(save.starsByLevel).reduce((a, b) => a + b, 0);
    ui.titleStars.textContent = `${totalStars}/${window.GAME_LEVELS.length * 3}`;
  }

  // =========================================================================
  // LEVEL LOADING
  // =========================================================================

  function loadLevel(stageIdx, carryScore = 0) {
    selectedStageIdx = stageIdx;
    level = window.GAME_LEVELS[stageIdx];
    grid = level.map.map((row) => row.split(""));
    mapRows = grid.length;
    mapCols = grid[0].length;

    coins = [];
    hearts = [];
    enemies = [];
    springs = [];
    checkpoints = [];
    particles = [];
    popups = [];
    spawnPoint = { x: 32, y: 128 };

    for (let r = 0; r < mapRows; r++) {
      for (let c = 0; c < mapCols; c++) {
        const ch = grid[r][c];
        const wx = c * TILE;
        const wy = r * TILE;
        if (ch === "P") {
          spawnPoint = { x: wx + 2, y: wy - 2 };
          grid[r][c] = ".";
        } else if (ch === "C") {
          coins.push({ x: wx + 4, y: wy + 4, collected: false, bobOffset: c * 0.4 });
          grid[r][c] = ".";
        } else if (ch === "H") {
          hearts.push({ x: wx + 3, y: wy + 3, collected: false, bobOffset: c * 0.5 });
          grid[r][c] = ".";
        } else if (ch === "E") {
          enemies.push({
            x: wx + 1,
            y: wy + 4,
            w: 14,
            h: 12,
            vx: 34,
            alive: true,
            squishTimer: 0,
            frame: 0,
          });
          grid[r][c] = ".";
        } else if (ch === "S") {
          springs.push({ col: c, row: r, x: wx, y: wy, bounceTimer: 0 });
        } else if (ch === "K") {
          checkpoints.push({ x: wx, y: wy, active: false });
          grid[r][c] = ".";
        } else if (ch === "F") {
          goalFlag = { x: wx, y: wy };
          grid[r][c] = ".";
        }
      }
    }

    movingPlatforms = (level.movingPlatforms || []).map((mp) => ({
      originX: mp.xTiles * TILE,
      originY: mp.yTiles * TILE,
      x: mp.xTiles * TILE,
      y: mp.yTiles * TILE,
      prevX: mp.xTiles * TILE,
      prevY: mp.yTiles * TILE,
      w: mp.wTiles * TILE,
      h: 8,
      dx: mp.dx,
      dy: mp.dy,
      speed: mp.speed,
      phase: 0,
    }));

    player = {
      x: spawnPoint.x,
      y: spawnPoint.y,
      w: 12,
      h: 15,
      vx: 0,
      vy: 0,
      facing: 1,
      hp: 3,
      maxHp: 3,
      onGround: false,
      coyoteTimer: 0,
      jumpBuffer: 0,
      jumpsLeft: 2,
      dashTimer: 0,
      dashCooldown: 0,
      invulnTimer: 0,
      walkCycle: 0,
      ridingPlatform: null,
    };

    stageStats = {
      score: carryScore,
      coinsCollected: 0,
      totalCoins: coins.length,
      elapsed: 0,
      combo: 1,
      comboTimer: 0,
      tookDamage: false,
    };

    camera.x = Math.max(0, player.x - CANVAS_W * 0.35);
    camera.y = 0;
    camera.shake = 0;

    syncHud(true);
    showToast(`WORLD ${level.world}`, level.name);
  }

  function showToast(kicker, title) {
    ui.toastKicker.textContent = kicker;
    ui.toastTitle.textContent = title;
    ui.toast.classList.remove("is-hidden");
    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      ui.toast.classList.add("is-hidden");
    }, 2000);
  }

  // =========================================================================
  // UI SCREEN MANAGEMENT
  // =========================================================================

  function hideAllScreens() {
    ui.screenTitle.classList.add("is-hidden");
    ui.screenPause.classList.add("is-hidden");
    ui.screenSettings.classList.add("is-hidden");
    ui.screenControls.classList.add("is-hidden");
    ui.screenClear.classList.add("is-hidden");
    ui.screenGameOver.classList.add("is-hidden");
  }

  function openTitle() {
    gameState = "TITLE";
    audio.stopBgm();
    hideAllScreens();
    ui.hud.classList.add("is-hidden");
    ui.screenTitle.classList.remove("is-hidden");
    updateTitleStats();
  }

  function startGame(stageIdx, carryScore = 0) {
    audio.ensureContext();
    loadLevel(stageIdx, carryScore);
    hideAllScreens();
    ui.hud.classList.remove("is-hidden");
    gameState = "PLAYING";
    if (save.settings.bgm) audio.startBgm();
  }

  function pauseGame() {
    if (gameState !== "PLAYING") return;
    gameState = "PAUSED";
    audio.playClick();
    ui.pauseStageName.textContent = `WORLD ${level.world} • ${level.name}`;
    ui.screenPause.classList.remove("is-hidden");
  }

  function resumeGame() {
    if (gameState !== "PAUSED") return;
    audio.playClick();
    hideAllScreens();
    gameState = "PLAYING";
  }

  function openSettings(fromState) {
    modalReturnState = fromState;
    audio.playClick();
    hideAllScreens();
    ui.screenSettings.classList.remove("is-hidden");
  }

  function closeSettings() {
    audio.playClick();
    hideAllScreens();
    if (modalReturnState === "PAUSED") {
      ui.screenPause.classList.remove("is-hidden");
    } else {
      ui.screenTitle.classList.remove("is-hidden");
    }
  }

  function triggerStageClear() {
    gameState = "CLEAR";
    audio.stopBgm();
    audio.playClear();

    const timeSec = Math.floor(stageStats.elapsed);
    const timeBonus = Math.max(0, (level.parTime - timeSec) * 20);
    const noDamageBonus = stageStats.tookDamage ? 0 : 300;
    stageStats.score += 500 + timeBonus + noDamageBonus;

    // Calculate 1 to 3 stars
    let stars = 1;
    const coinRatio = stageStats.totalCoins > 0 ? stageStats.coinsCollected / stageStats.totalCoins : 1;
    if (coinRatio >= 0.65) stars++;
    if (timeSec <= level.parTime + 10 && (!stageStats.tookDamage || coinRatio >= 0.9)) stars++;
    stars = Math.min(3, stars);

    if (stageStats.score > save.highScore) {
      save.highScore = stageStats.score;
    }
    const prevStars = save.starsByLevel[level.id] || 0;
    if (stars > prevStars) {
      save.starsByLevel[level.id] = stars;
    }
    persistSave();

    // Update Clear Modal
    const starEls = ui.clearStars.querySelectorAll(".star-slot");
    starEls.forEach((el, idx) => {
      el.classList.toggle("is-earned", idx < stars);
    });
    ui.clearCoins.textContent = `${stageStats.coinsCollected}/${stageStats.totalCoins}`;
    ui.clearTime.textContent = formatTime(stageStats.elapsed);
    ui.clearTimeBonus.textContent = `+${timeBonus + noDamageBonus}`;
    ui.clearTotalScore.textContent = String(stageStats.score).padStart(6, "0");

    const hasNext = selectedStageIdx < window.GAME_LEVELS.length - 1;
    ui.btnNextStage.textContent = hasNext ? "NEXT STAGE ▶" : "PLAY AGAIN ▶";
    ui.screenClear.classList.remove("is-hidden");
  }

  function triggerGameOver() {
    gameState = "GAMEOVER";
    audio.stopBgm();
    audio.playGameOver();

    if (stageStats.score > save.highScore) {
      save.highScore = stageStats.score;
      persistSave();
    }

    ui.gameOverScore.textContent = String(stageStats.score).padStart(6, "0");
    ui.gameOverBest.textContent = String(save.highScore).padStart(6, "0");
    ui.screenGameOver.classList.remove("is-hidden");
  }

  // =========================================================================
  // HUD UPDATES
  // =========================================================================

  function renderHearts(animateHit = false) {
    ui.hearts.innerHTML = "";
    for (let i = 0; i < player.maxHp; i++) {
      const filled = i < player.hp;
      const span = document.createElement("span");
      span.className = "heart-icon" + (filled ? "" : " is-empty") + (animateHit && i === player.hp ? " is-hit" : "");
      span.innerHTML = `
        <svg viewBox="0 0 12 11" class="pixel-svg">
          <path d="M2 1h3v1h2V1h3v1h1v4h-1v1H9v1H8v1H7v1H5V9H4V8H3V7H2V6H1V2h1V1z"
                fill="${filled ? "#ff4d6d" : "#4b5278"}"/>
          ${filled ? '<rect x="2" y="2" width="2" height="2" fill="#ffb3c1"/>' : ""}
        </svg>`;
      ui.hearts.appendChild(span);
    }
  }

  function syncHud(rebuildHearts = false, hitFlash = false) {
    if (!player || !level) return;
    if (rebuildHearts) renderHearts(hitFlash);

    const dashReadyPct = Math.max(0, Math.min(100, (1 - player.dashCooldown / DASH_COOLDOWN) * 100));
    ui.dashFill.style.width = `${dashReadyPct}%`;

    ui.stageLabel.textContent = `${level.world} ${level.name}`;
    ui.timer.textContent = formatTime(stageStats.elapsed);
    ui.coins.textContent = `${String(stageStats.coinsCollected).padStart(2, "0")}/${String(stageStats.totalCoins).padStart(2, "0")}`;
    ui.score.textContent = String(stageStats.score).padStart(6, "0");

    if (stageStats.combo > 1 && stageStats.comboTimer > 0) {
      ui.comboPill.textContent = `x${stageStats.combo} COMBO!`;
      ui.comboPill.classList.remove("is-hidden");
    } else {
      ui.comboPill.classList.add("is-hidden");
    }
  }

  function formatTime(sec) {
    const total = Math.max(0, Math.floor(sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  // =========================================================================
  // PHYSICS & GAMEPLAY STEP
  // =========================================================================

  function tileAt(col, row) {
    if (row < 0) return ".";
    if (col < 0 || col >= mapCols) return "#";
    if (row >= mapRows) return ".";
    return grid[row][col];
  }

  function isSolidTile(ch) {
    return ch === "#" || ch === "=" || ch === "S";
  }

  function addPopup(x, y, text, color = "#ffd166") {
    popups.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function spawnParticles(x, y, color, count = 8, speed = 75) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const spd = speed * (0.4 + Math.random() * 0.7);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 20,
        size: Math.random() > 0.5 ? 3 : 2,
        color,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
      });
    }
  }

  function damagePlayer(knockDir = 0) {
    if (player.invulnTimer > 0 || gameState !== "PLAYING") return;
    player.hp -= 1;
    player.invulnTimer = 1.25;
    stageStats.tookDamage = true;
    stageStats.combo = 1;
    stageStats.comboTimer = 0;
    camera.shake = 6;
    audio.playHurt();
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff4d6d", 10, 95);
    renderHearts(true);

    if (player.hp <= 0) {
      triggerGameOver();
      return;
    }
    player.vy = -195;
    if (knockDir !== 0) player.vx = knockDir * 120;
  }

  function respawnAtCheckpoint() {
    player.x = spawnPoint.x;
    player.y = spawnPoint.y;
    player.vx = 0;
    player.vy = 0;
    player.dashTimer = 0;
    damagePlayer(0);
  }

  function stepGame(dt) {
    stageStats.elapsed += dt;

    if (stageStats.comboTimer > 0) {
      stageStats.comboTimer -= dt;
      if (stageStats.comboTimer <= 0) stageStats.combo = 1;
    }

    // Update moving platforms
    for (const mp of movingPlatforms) {
      mp.prevX = mp.x;
      mp.prevY = mp.y;
      mp.phase += dt * mp.speed;
      const t = (Math.sin(mp.phase) + 1) * 0.5;
      mp.x = mp.originX + mp.dx * t;
      mp.y = mp.originY + mp.dy * t;
    }

    // Carry player if standing on a moving platform
    if (player.ridingPlatform) {
      const mp = player.ridingPlatform;
      player.x += mp.x - mp.prevX;
      player.y += mp.y - mp.prevY;
    }

    // Timers
    if (player.invulnTimer > 0) player.invulnTimer -= dt;
    if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    if (player.jumpBuffer > 0) player.jumpBuffer -= dt;
    if (input.jumpPressed) {
      player.jumpBuffer = 0.11;
      input.jumpPressed = false;
    }

    // Dash Activation
    if (input.dashPressed) {
      input.dashPressed = false;
      if (player.dashCooldown <= 0 && player.dashTimer <= 0) {
        player.dashTimer = DASH_TIME;
        player.dashCooldown = DASH_COOLDOWN;
        player.vx = player.facing * DASH_SPEED;
        player.vy = 0;
        audio.playDash();
        spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#4cc9f0", 7, 65);
      }
    }

    // Horizontal Movement
    if (player.dashTimer > 0) {
      player.dashTimer -= dt;
      player.vy = 0;
      if (Math.random() < 0.7) {
        particles.push({
          x: player.x + 4,
          y: player.y + 5,
          vx: 0,
          vy: 0,
          size: 4,
          color: "#4cc9f0",
          life: 0.14,
          maxLife: 0.14,
        });
      }
    } else {
      const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (moveDir !== 0) {
        player.facing = moveDir;
        player.vx += moveDir * MOVE_ACCEL * dt;
        player.vx = Math.max(-MOVE_MAX, Math.min(MOVE_MAX, player.vx));
        if (player.onGround) player.walkCycle += dt * 12;
      } else {
        const decel = (player.onGround ? GROUND_FRICTION : AIR_DRAG) * dt;
        if (Math.abs(player.vx) <= decel) player.vx = 0;
        else player.vx -= Math.sign(player.vx) * decel;
      }

      // Gravity
      player.vy = Math.min(MAX_FALL, player.vy + GRAVITY * dt);

      // Variable jump height cut
      if (!input.jumpHeld && player.vy < -110) {
        player.vy *= 0.85;
      }
    }

    // Coyote time & Jump execution
    if (player.onGround) {
      player.coyoteTimer = 0.1;
      player.jumpsLeft = 2;
    } else {
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    }

    if (player.jumpBuffer > 0) {
      if (player.coyoteTimer > 0) {
        player.vy = JUMP_VEL;
        player.onGround = false;
        player.coyoteTimer = 0;
        player.jumpsLeft = 1;
        player.jumpBuffer = 0;
        audio.playJump(false);
        spawnParticles(player.x + player.w / 2, player.y + player.h, "#f7f3e3", 5, 45);
      } else if (player.jumpsLeft > 0) {
        player.vy = DOUBLE_JUMP_VEL;
        player.jumpsLeft = 0;
        player.jumpBuffer = 0;
        audio.playJump(true);
        spawnParticles(player.x + player.w / 2, player.y + player.h, "#4cc9f0", 7, 55);
      }
    }

    // Move X & Resolve Solid Collisions
    player.x += player.vx * dt;
    if (player.x < 0) {
      player.x = 0;
      player.vx = 0;
    }
    if (player.x + player.w > mapCols * TILE) {
      player.x = mapCols * TILE - player.w;
      player.vx = 0;
    }
    resolveHorizontalTiles();

    // Move Y & Resolve Solid / One-way / Moving Platform Collisions
    const prevBottom = player.y + player.h;
    player.y += player.vy * dt;
    player.onGround = false;
    player.ridingPlatform = null;
    resolveVerticalTiles(prevBottom);
    resolveMovingPlatforms(prevBottom);

    // Check Pit Fall
    if (player.y > mapRows * TILE + 24) {
      respawnAtCheckpoint();
      return;
    }

    // Check Hazards (Spikes)
    checkHazardTiles();

    // Check Springs
    for (const sp of springs) {
      if (sp.bounceTimer > 0) sp.bounceTimer -= dt;
      if (rectsOverlap(player.x, player.y, player.w, player.h, sp.x + 2, sp.y + 4, 12, 12) && player.vy >= 0) {
        player.vy = -415;
        player.onGround = false;
        player.jumpsLeft = 1;
        sp.bounceTimer = 0.25;
        audio.playSpring();
        spawnParticles(sp.x + 8, sp.y + 4, "#ffd166", 8, 70);
      }
    }

    // Check Coins
    for (const c of coins) {
      if (c.collected) continue;
      if (rectsOverlap(player.x, player.y, player.w, player.h, c.x, c.y, 9, 10)) {
        c.collected = true;
        stageStats.coinsCollected++;
        if (stageStats.comboTimer > 0) {
          stageStats.combo = Math.min(5, stageStats.combo + 1);
        } else {
          stageStats.combo = 1;
        }
        stageStats.comboTimer = 2.4;
        const pts = 50 * stageStats.combo;
        stageStats.score += pts;
        audio.playCoin(stageStats.combo);
        spawnParticles(c.x + 4, c.y + 5, "#ffd166", 6, 55);
        addPopup(c.x, c.y - 4, `+${pts}`, "#ffd166");
      }
    }

    // Check Heart Pickups
    for (const h of hearts) {
      if (h.collected) continue;
      if (rectsOverlap(player.x, player.y, player.w, player.h, h.x, h.y, 10, 10)) {
        h.collected = true;
        if (player.hp < player.maxHp) {
          player.hp++;
          renderHearts(false);
          addPopup(h.x, h.y - 4, "+1 HP", "#38d9a9");
        } else {
          stageStats.score += 150;
          addPopup(h.x, h.y - 4, "+150", "#38d9a9");
        }
        audio.playCheckpoint();
        spawnParticles(h.x + 5, h.y + 5, "#ff4d6d", 8, 60);
      }
    }

    // Check Checkpoints
    for (const cp of checkpoints) {
      if (!cp.active && rectsOverlap(player.x, player.y, player.w, player.h, cp.x, cp.y - 8, 16, 24)) {
        cp.active = true;
        spawnPoint = { x: cp.x + 2, y: cp.y - 2 };
        audio.playCheckpoint();
        spawnParticles(cp.x + 8, cp.y, "#38d9a9", 10, 75);
        addPopup(cp.x, cp.y - 10, "CHECKPOINT!", "#38d9a9");
      }
    }

    // Update & Check Enemies
    for (const en of enemies) {
      if (!en.alive) {
        if (en.squishTimer > 0) en.squishTimer -= dt;
        continue;
      }
      en.frame += dt * 6;
      en.x += en.vx * dt;

      // Turn around at walls or ledges
      const aheadX = en.vx > 0 ? en.x + en.w + 1 : en.x - 1;
      const aheadCol = Math.floor(aheadX / TILE);
      const bodyRow = Math.floor((en.y + en.h * 0.5) / TILE);
      const floorRow = Math.floor((en.y + en.h + 2) / TILE);
      const wallTile = tileAt(aheadCol, bodyRow);
      const floorTile = tileAt(aheadCol, floorRow);
      if (isSolidTile(wallTile) || (!isSolidTile(floorTile) && floorTile !== "-")) {
        en.vx = -en.vx;
      }

      if (rectsOverlap(player.x, player.y, player.w, player.h, en.x, en.y, en.w, en.h)) {
        const stompThreshold = en.y + en.h * 0.55;
        if (player.vy > 0 && prevBottom <= stompThreshold) {
          en.alive = false;
          en.squishTimer = 0.35;
          player.vy = -245;
          player.jumpsLeft = 1;
          stageStats.score += 100 * stageStats.combo;
          audio.playStomp();
          spawnParticles(en.x + en.w / 2, en.y + 6, "#a855f7", 8, 70);
          addPopup(en.x, en.y - 6, `+${100 * stageStats.combo}`, "#c084fc");
        } else {
          const knockDir = player.x + player.w / 2 < en.x + en.w / 2 ? -1 : 1;
          damagePlayer(knockDir);
        }
      }
    }

    // Check Goal Flag
    if (rectsOverlap(player.x, player.y, player.w, player.h, goalFlag.x + 2, goalFlag.y - 14, 12, 30)) {
      triggerStageClear();
      return;
    }

    // Update Particles & Popups
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 22 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    // Smooth Camera Follow
    const targetCamX = player.x + player.w / 2 - CANVAS_W * 0.38;
    const maxCamX = Math.max(0, mapCols * TILE - CANVAS_W);
    camera.x += (Math.max(0, Math.min(maxCamX, targetCamX)) - camera.x) * Math.min(1, dt * 8);
    if (camera.shake > 0) camera.shake = Math.max(0, camera.shake - dt * 24);

    syncHud(false);
  }

  function resolveHorizontalTiles() {
    const topRow = Math.floor((player.y + 1) / TILE);
    const botRow = Math.floor((player.y + player.h - 1) / TILE);
    if (player.vx > 0) {
      const rightCol = Math.floor((player.x + player.w) / TILE);
      for (let r = topRow; r <= botRow; r++) {
        if (isSolidTile(tileAt(rightCol, r))) {
          player.x = rightCol * TILE - player.w;
          player.vx = 0;
          break;
        }
      }
    } else if (player.vx < 0) {
      const leftCol = Math.floor(player.x / TILE);
      for (let r = topRow; r <= botRow; r++) {
        if (isSolidTile(tileAt(leftCol, r))) {
          player.x = (leftCol + 1) * TILE;
          player.vx = 0;
          break;
        }
      }
    }
  }

  function resolveVerticalTiles(prevBottom) {
    const leftCol = Math.floor((player.x + 1) / TILE);
    const rightCol = Math.floor((player.x + player.w - 1) / TILE);
    if (player.vy >= 0) {
      const botRow = Math.floor((player.y + player.h) / TILE);
      for (let c = leftCol; c <= rightCol; c++) {
        const ch = tileAt(c, botRow);
        const tileTop = botRow * TILE;
        if (isSolidTile(ch) || (ch === "-" && prevBottom <= tileTop + 5)) {
          player.y = tileTop - player.h;
          player.vy = 0;
          player.onGround = true;
          break;
        }
      }
    } else {
      const topRow = Math.floor(player.y / TILE);
      for (let c = leftCol; c <= rightCol; c++) {
        if (isSolidTile(tileAt(c, topRow))) {
          player.y = (topRow + 1) * TILE;
          player.vy = 0;
          break;
        }
      }
    }
  }

  function resolveMovingPlatforms(prevBottom) {
    if (player.vy < 0) return;
    for (const mp of movingPlatforms) {
      const horizOverlap = player.x + player.w > mp.x + 1 && player.x < mp.x + mp.w - 1;
      if (horizOverlap && prevBottom <= mp.y + 6 && player.y + player.h >= mp.y) {
        player.y = mp.y - player.h;
        player.vy = 0;
        player.onGround = true;
        player.ridingPlatform = mp;
        break;
      }
    }
  }

  function checkHazardTiles() {
    const leftCol = Math.floor((player.x + 2) / TILE);
    const rightCol = Math.floor((player.x + player.w - 2) / TILE);
    const topRow = Math.floor((player.y + 4) / TILE);
    const botRow = Math.floor((player.y + player.h - 1) / TILE);

    for (let r = topRow; r <= botRow; r++) {
      for (let c = leftCol; c <= rightCol; c++) {
        if (tileAt(c, r) === "^") {
          damagePlayer(-player.facing || -1);
          return;
        }
      }
    }
  }

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  // =========================================================================
  // RENDERING (PIXEL ART CANVAS)
  // =========================================================================

  function render() {
    if (gameState === "TITLE" || !level) {
      renderTitleBackdrop();
      return;
    }

    const theme = level.theme;
    drawBackdrop(theme, camera.x);

    ctx.save();
    const shakeX = camera.shake > 0 ? Math.round((Math.random() - 0.5) * camera.shake) : 0;
    const shakeY = camera.shake > 0 ? Math.round((Math.random() - 0.5) * camera.shake) : 0;
    ctx.translate(-Math.round(camera.x) + shakeX, -Math.round(camera.y) + shakeY);

    // Draw Tilemap (only visible columns)
    const startCol = Math.max(0, Math.floor(camera.x / TILE) - 1);
    const endCol = Math.min(mapCols - 1, startCol + Math.ceil(CANVAS_W / TILE) + 2);

    for (let r = 0; r < mapRows; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const ch = grid[r][c];
        if (ch === ".") continue;
        const wx = c * TILE;
        const wy = r * TILE;
        if (ch === "#") {
          const above = tileAt(c, r - 1);
          drawGroundTile(wx, wy, theme, above !== "#");
        } else if (ch === "=") {
          drawBrickTile(wx, wy, theme);
        } else if (ch === "-") {
          drawOneWayTile(wx, wy, theme);
        } else if (ch === "^") {
          drawSpikesTile(wx, wy);
        }
      }
    }

    // Moving Platforms
    for (const mp of movingPlatforms) {
      ctx.fillStyle = "#090a14";
      ctx.fillRect(Math.round(mp.x), Math.round(mp.y), mp.w, mp.h);
      ctx.fillStyle = theme.oneWay;
      ctx.fillRect(Math.round(mp.x) + 1, Math.round(mp.y) + 1, mp.w - 2, mp.h - 3);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(mp.x) + 2, Math.round(mp.y) + 1, mp.w - 4, 1);
    }

    // Springs
    for (const sp of springs) {
      const compressed = sp.bounceTimer > 0 ? 4 : 0;
      ctx.fillStyle = "#354073";
      ctx.fillRect(sp.x + 2, sp.y + 12, 12, 4);
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(sp.x + 3, sp.y + 8 + compressed, 10, 4);
      ctx.fillStyle = "#ff4d6d";
      ctx.fillRect(sp.x + 2, sp.y + 5 + compressed, 12, 3);
    }

    // Checkpoints
    for (const cp of checkpoints) {
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(cp.x + 7, cp.y - 6, 2, 22);
      ctx.fillStyle = cp.active ? "#38d9a9" : "#64748b";
      const wave = cp.active ? Math.sin(globalTime * 8) * 1.5 : 0;
      ctx.fillRect(cp.x + 9, cp.y - 5 + wave, 8, 6);
    }

    // Goal Sky Flag
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(goalFlag.x + 6, goalFlag.y - 18, 3, 34);
    ctx.fillStyle = "#ffd166";
    ctx.fillRect(goalFlag.x + 5, goalFlag.y - 20, 5, 3);
    const flagWave = Math.sin(globalTime * 6) * 2;
    ctx.fillStyle = "#38d9a9";
    ctx.fillRect(goalFlag.x + 9, goalFlag.y - 16 + flagWave, 11, 8);
    ctx.fillStyle = "#ffd166";
    ctx.fillRect(goalFlag.x + 12, goalFlag.y - 14 + flagWave, 4, 4);

    // Coins
    for (const c of coins) {
      if (c.collected) continue;
      const bob = Math.round(Math.sin(globalTime * 5 + c.bobOffset) * 2);
      const spinW = Math.abs(Math.cos(globalTime * 5 + c.bobOffset)) > 0.35 ? 8 : 4;
      const cx = Math.round(c.x + (8 - spinW) / 2);
      const cy = Math.round(c.y + bob);
      ctx.fillStyle = "#090a14";
      ctx.fillRect(cx - 1, cy - 1, spinW + 2, 11);
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(cx, cy, spinW, 9);
      ctx.fillStyle = "#fff3b0";
      ctx.fillRect(cx + 1, cy + 1, Math.max(1, spinW - 3), 4);
    }

    // Hearts
    for (const h of hearts) {
      if (h.collected) continue;
      const bob = Math.round(Math.sin(globalTime * 4 + h.bobOffset) * 2);
      ctx.fillStyle = "#ff4d6d";
      ctx.fillRect(h.x, h.y + 1 + bob, 4, 4);
      ctx.fillRect(h.x + 5, h.y + 1 + bob, 4, 4);
      ctx.fillRect(h.x + 1, h.y + 3 + bob, 7, 4);
      ctx.fillRect(h.x + 3, h.y + 7 + bob, 3, 2);
    }

    // Enemies (Pixel Slimes)
    for (const en of enemies) {
      if (!en.alive && en.squishTimer <= 0) continue;
      const ex = Math.round(en.x);
      const ey = Math.round(en.y);
      if (!en.alive) {
        ctx.fillStyle = "#9333ea";
        ctx.fillRect(ex - 2, ey + 8, en.w + 4, 4);
        continue;
      }
      const bounce = Math.sin(en.frame) > 0 ? 1 : 0;
      ctx.fillStyle = "#090a14";
      ctx.fillRect(ex - 1, ey + bounce - 1, en.w + 2, en.h - bounce + 2);
      ctx.fillStyle = "#a855f7";
      ctx.fillRect(ex, ey + bounce, en.w, en.h - bounce);
      ctx.fillStyle = "#d8b4fe";
      ctx.fillRect(ex + 2, ey + bounce + 2, 4, 2);
      // Eyes
      const eyeOffset = en.vx > 0 ? 3 : 1;
      ctx.fillStyle = "#090a14";
      ctx.fillRect(ex + eyeOffset + 2, ey + bounce + 5, 2, 3);
      ctx.fillRect(ex + eyeOffset + 7, ey + bounce + 5, 2, 3);
    }

    // Player Hero Sprite
    if (player.invulnTimer <= 0 || Math.floor(player.invulnTimer * 16) % 2 === 0) {
      drawHero(Math.round(player.x), Math.round(player.y), player.facing, player.walkCycle, !player.onGround);
    }

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Floating Popups
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    for (const pop of popups) {
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = "#090a14";
      ctx.fillText(pop.text, Math.round(pop.x) + 1, Math.round(pop.y) + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  function renderTitleBackdrop() {
    const theme = window.GAME_LEVELS[selectedStageIdx].theme;
    const scroll = globalTime * 28;
    drawBackdrop(theme, scroll);

    // Decorative Pixel Ground Strip & Running Hero on Title Screen
    for (let x = -(Math.floor(scroll) % 16); x < CANVAS_W; x += 16) {
      drawGroundTile(x, CANVAS_H - 32, theme, true);
      drawGroundTile(x, CANVAS_H - 16, theme, false);
    }

    const demoY = CANVAS_H - 47 - Math.abs(Math.sin(globalTime * 3.2)) * 18;
    drawHero(96, Math.round(demoY), 1, globalTime * 11, Math.abs(Math.sin(globalTime * 3.2)) > 0.25);
  }

  function drawBackdrop(theme, camX) {
    const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    grad.addColorStop(0, theme.skyTop);
    grad.addColorStop(0.55, theme.skyMid);
    grad.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Twinkling pixel stars
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    for (let i = 0; i < 24; i++) {
      const sx = ((i * 97 - camX * 0.08) % CANVAS_W + CANVAS_W) % CANVAS_W;
      const sy = (i * 43) % 120;
      if (Math.sin(globalTime * 3 + i) > -0.4) {
        ctx.fillRect(Math.round(sx), sy, 2, 2);
      }
    }

    // Parallax Clouds
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    for (let i = 0; i < 6; i++) {
      const cx = ((i * 120 - camX * 0.15 - globalTime * 6) % (CANVAS_W + 80) + CANVAS_W + 80) % (CANVAS_W + 80) - 40;
      const cy = 28 + (i % 3) * 26;
      ctx.fillRect(Math.round(cx), cy, 34, 10);
      ctx.fillRect(Math.round(cx) + 6, cy - 5, 20, 6);
    }

    // Far Hills
    ctx.fillStyle = theme.hillFar;
    for (let i = -1; i < 7; i++) {
      const hx = i * 96 - ((camX * 0.22) % 96);
      drawPixelHill(Math.round(hx), CANVAS_H - 28, 110, 68);
    }

    // Near Hills
    ctx.fillStyle = theme.hillNear;
    for (let i = -1; i < 8; i++) {
      const hx = i * 80 - ((camX * 0.38) % 80);
      drawPixelHill(Math.round(hx), CANVAS_H - 16, 92, 46);
    }
  }

  function drawPixelHill(x, baseY, w, h) {
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const frac = 1 - s / steps;
      const sw = Math.round(w * frac);
      const sh = Math.round(h / steps);
      ctx.fillRect(x + Math.round((w - sw) / 2), baseY - (s + 1) * sh, sw, sh + 1);
    }
  }

  function drawGroundTile(x, y, theme, hasGrass) {
    ctx.fillStyle = theme.groundBody;
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = theme.groundDark;
    ctx.fillRect(x + 2, y + 7, 4, 3);
    ctx.fillRect(x + 10, y + 11, 4, 3);
    if (hasGrass) {
      ctx.fillStyle = theme.groundTop;
      ctx.fillRect(x, y, TILE, 5);
      ctx.fillRect(x + 2, y + 5, 3, 2);
      ctx.fillRect(x + 10, y + 5, 4, 2);
    }
  }

  function drawBrickTile(x, y, theme) {
    ctx.fillStyle = "#090a14";
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = theme.brick;
    ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(x + 1, y + 7, TILE - 2, 2);
    ctx.fillRect(x + 7, y + 1, 2, 6);
    ctx.fillRect(x + 3, y + 9, 2, 6);
    ctx.fillRect(x + 12, y + 9, 2, 6);
  }

  function drawOneWayTile(x, y, theme) {
    ctx.fillStyle = "#090a14";
    ctx.fillRect(x, y, TILE, 6);
    ctx.fillStyle = theme.oneWay;
    ctx.fillRect(x + 1, y + 1, TILE - 2, 4);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(x + 1, y + 1, TILE - 2, 1);
  }

  function drawSpikesTile(x, y) {
    ctx.fillStyle = "#94a3b8";
    for (let i = 0; i < 2; i++) {
      const sx = x + i * 8;
      ctx.fillRect(sx + 3, y + 6, 2, 10);
      ctx.fillRect(sx + 2, y + 9, 4, 7);
      ctx.fillRect(sx + 1, y + 12, 6, 4);
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(sx + 3, y + 6, 1, 5);
      ctx.fillStyle = "#94a3b8";
    }
  }

  function drawHero(x, y, facing, walkCycle, inAir) {
    // Flowing Scarf
    ctx.fillStyle = "#ff4d6d";
    const scarfX = facing > 0 ? x - 3 : x + 11;
    const scarfBob = inAir ? -1 : Math.round(Math.sin(walkCycle) * 1);
    ctx.fillRect(scarfX, y + 5 + scarfBob, 4, 3);

    // Cap / Hair
    ctx.fillStyle = "#ff4d6d";
    ctx.fillRect(x + 2, y, 8, 4);
    ctx.fillRect(facing > 0 ? x + 3 : x + 1, y + 2, 8, 2);

    // Face
    ctx.fillStyle = "#ffd1a9";
    ctx.fillRect(x + 2, y + 4, 8, 4);
    ctx.fillStyle = "#1a1c2c";
    const eyeX = facing > 0 ? x + 7 : x + 3;
    ctx.fillRect(eyeX, y + 5, 2, 2);

    // Tunic
    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(x + 2, y + 8, 8, 4);

    // Legs
    ctx.fillStyle = "#1e293b";
    if (inAir) {
      ctx.fillRect(x + 2, y + 12, 3, 3);
      ctx.fillRect(x + 7, y + 11, 3, 3);
    } else {
      const step = Math.round(Math.sin(walkCycle) * 2);
      ctx.fillRect(x + 2 + step, y + 12, 3, 3);
      ctx.fillRect(x + 7 - step, y + 12, 3, 3);
    }
  }

  // =========================================================================
  // MAIN GAME LOOP (FIXED TIMESTEP)
  // =========================================================================

  let lastTime = performance.now();
  let accumulator = 0;
  const FIXED_DT = 1 / 60;

  function loop(now) {
    const frameDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    globalTime += frameDt;

    if (gameState === "PLAYING") {
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        stepGame(FIXED_DT);
        accumulator -= FIXED_DT;
      }
    }

    render();
    requestAnimationFrame(loop);
  }

  // =========================================================================
  // INPUT & EVENT WIRING
  // =========================================================================

  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
      e.preventDefault();
    }

    if (code === "ArrowLeft" || code === "KeyA") input.left = true;
    if (code === "ArrowRight" || code === "KeyD") input.right = true;
    if (code === "Space" || code === "ArrowUp" || code === "KeyW" || code === "KeyZ") {
      if (!input.jumpHeld) input.jumpPressed = true;
      input.jumpHeld = true;
    }
    if (code === "ShiftLeft" || code === "ShiftRight" || code === "KeyX") {
      if (!e.repeat) input.dashPressed = true;
    }
    if (code === "KeyP" || code === "Escape") {
      if (gameState === "PLAYING") pauseGame();
      else if (gameState === "PAUSED") resumeGame();
    }
    if (code === "KeyM") {
      toggleMuteQuick();
    }
    if (code === "Enter" && gameState === "TITLE") {
      startGame(selectedStageIdx, 0);
    }
  });

  window.addEventListener("keyup", (e) => {
    const code = e.code;
    if (code === "ArrowLeft" || code === "KeyA") input.left = false;
    if (code === "ArrowRight" || code === "KeyD") input.right = false;
    if (code === "Space" || code === "ArrowUp" || code === "KeyW" || code === "KeyZ") {
      input.jumpHeld = false;
    }
  });

  window.addEventListener("blur", () => {
    input.left = false;
    input.right = false;
    input.jumpHeld = false;
  });

  // Virtual Touch Deck Bindings
  document.querySelectorAll("[data-action]").forEach((btn) => {
    const action = btn.dataset.action;

    const press = (e) => {
      e.preventDefault();
      audio.ensureContext();
      btn.classList.add("is-active");
      if (action === "left") input.left = true;
      if (action === "right") input.right = true;
      if (action === "jump") {
        input.jumpPressed = true;
        input.jumpHeld = true;
      }
      if (action === "dash") input.dashPressed = true;
    };

    const release = (e) => {
      e.preventDefault();
      btn.classList.remove("is-active");
      if (action === "left") input.left = false;
      if (action === "right") input.right = false;
      if (action === "jump") input.jumpHeld = false;
    };

    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("pointerleave", release);
  });

  // Stage Selector Chips
  document.querySelectorAll(".stage-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      audio.playClick();
      document.querySelectorAll(".stage-chip").forEach((c) => c.classList.remove("is-selected"));
      chip.classList.add("is-selected");
      selectedStageIdx = Number(chip.dataset.stage) || 0;
    });
  });

  // Title Buttons
  document.getElementById("btnStartGame").addEventListener("click", () => {
    audio.playClick();
    startGame(selectedStageIdx, 0);
  });

  document.getElementById("btnOpenControls").addEventListener("click", () => {
    audio.playClick();
    hideAllScreens();
    ui.screenControls.classList.remove("is-hidden");
  });

  document.getElementById("btnCloseControls").addEventListener("click", () => {
    audio.playClick();
    hideAllScreens();
    ui.screenTitle.classList.remove("is-hidden");
  });

  document.getElementById("btnOpenSettings").addEventListener("click", () => openSettings("TITLE"));
  document.getElementById("btnPauseOptions").addEventListener("click", () => openSettings("PAUSED"));
  document.getElementById("btnCloseSettings").addEventListener("click", closeSettings);

  // Pause & HUD Buttons
  document.getElementById("btnPauseHud").addEventListener("click", pauseGame);
  document.getElementById("btnResume").addEventListener("click", resumeGame);
  document.getElementById("btnRestartStage").addEventListener("click", () => {
    audio.playClick();
    startGame(selectedStageIdx, 0);
  });
  document.getElementById("btnQuitTitle").addEventListener("click", () => {
    audio.playClick();
    openTitle();
  });

  function toggleMuteQuick() {
    const anyOn = save.settings.sfx || save.settings.bgm;
    save.settings.sfx = !anyOn;
    save.settings.bgm = !anyOn;
    persistSave();
    applySettings();
    if (gameState === "PLAYING") {
      if (save.settings.bgm) audio.startBgm();
      else audio.stopBgm();
    }
  }
  ui.btnMuteHud.addEventListener("click", toggleMuteQuick);

  // Settings Toggles
  ui.toggleSfx.addEventListener("click", () => {
    save.settings.sfx = !save.settings.sfx;
    persistSave();
    applySettings();
    audio.playClick();
  });

  ui.toggleBgm.addEventListener("click", () => {
    save.settings.bgm = !save.settings.bgm;
    persistSave();
    applySettings();
    audio.playClick();
    if (gameState === "PLAYING") {
      if (save.settings.bgm) audio.startBgm();
      else audio.stopBgm();
    }
  });

  ui.toggleCrt.addEventListener("click", () => {
    save.settings.crt = !save.settings.crt;
    persistSave();
    applySettings();
    audio.playClick();
  });

  ui.toggleTouch.addEventListener("click", () => {
    const modes = ["auto", "on", "off"];
    const nextIdx = (modes.indexOf(save.settings.touchMode) + 1) % modes.length;
    save.settings.touchMode = modes[nextIdx];
    persistSave();
    applySettings();
    audio.playClick();
  });

  // Stage Clear & Game Over Actions
  ui.btnNextStage.addEventListener("click", () => {
    audio.playClick();
    const nextIdx = selectedStageIdx + 1;
    if (nextIdx < window.GAME_LEVELS.length) {
      startGame(nextIdx, stageStats.score);
    } else {
      startGame(0, 0);
    }
  });

  document.getElementById("btnReplayStage").addEventListener("click", () => {
    audio.playClick();
    startGame(selectedStageIdx, 0);
  });

  document.getElementById("btnClearTitle").addEventListener("click", () => {
    audio.playClick();
    openTitle();
  });

  document.getElementById("btnRetryGameOver").addEventListener("click", () => {
    audio.playClick();
    startGame(selectedStageIdx, 0);
  });

  document.getElementById("btnGameOverTitle").addEventListener("click", () => {
    audio.playClick();
    openTitle();
  });

  window.addEventListener("resize", applySettings);

  // Boot
  applySettings();
  openTitle();
  requestAnimationFrame(loop);
})();
