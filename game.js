/* Shatterwall - aim, ricochet, break the descending wall. */
(function () {
  'use strict';

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d', { alpha: false });
  var params = new URLSearchParams(window.location.search);
  var FONT = "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";

  var TAU = Math.PI * 2;
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rndInt(a, b) { return Math.floor(rnd(a, b + 1)); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function fmt(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function smooth(p) { return p * p * (3 - 2 * p); }

  /* ---------------------------------------------------------------- save */

  var SAVE_KEY = 'shatterwall.save.v1';
  var save = {
    best: 0,
    bestWave: 0,
    coins: 0,
    runs: 0,
    perm: { ball: 0, shield: 0, coin: 0 },
    tutorialSeen: false
  };

  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;
      save.best = Math.max(0, d.best | 0);
      save.bestWave = Math.max(0, d.bestWave | 0);
      save.coins = Math.max(0, d.coins | 0);
      save.runs = Math.max(0, d.runs | 0);
      save.tutorialSeen = !!d.tutorialSeen;
      if (d.perm && typeof d.perm === 'object') {
        save.perm.ball = clamp(d.perm.ball | 0, 0, 2);
        save.perm.shield = clamp(d.perm.shield | 0, 0, 1);
        save.perm.coin = clamp(d.perm.coin | 0, 0, 2);
      }
    } catch (e) {}
  }

  var saveTimer = null;
  function writeSave() {
    var payload = JSON.stringify(save);
    try { localStorage.setItem(SAVE_KEY, payload); } catch (e) {}
    try {
      var sdk = window.CrazyGames && window.CrazyGames.SDK;
      if (sdk && sdk.data) sdk.data.setItem(SAVE_KEY, payload);
    } catch (e) {}
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
  }

  /* -------------------------------------------------------------- layout */

  var L = {
    W: 0, H: 0, dpr: 1, cols: 8, cellW: 80, cellH: 44, gap: 3,
    hudH: 56, gridTop: 64, topY: 40, launcherY: 660, dangerY: 620,
    ballR: 9, speed: 700, maxRows: 11
  };

  function resize() {
    var w = Math.max(240, window.innerWidth);
    var h = Math.max(320, window.innerHeight);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    L.W = w; L.H = h; L.dpr = dpr;
    L.hudH = clamp(Math.round(h * 0.075), 42, 62);
    L.gridTop = L.hudH + Math.round(clamp(h * 0.012, 4, 10));
    L.topY = L.hudH * 0.55;
    L.launcherY = h - clamp(Math.round(h * 0.058), 30, 52);
    L.dangerY = L.launcherY - clamp(Math.round(h * 0.05), 22, 44);
    L.cols = clamp(Math.round(w / 72), 5, 13);
    L.cellW = w / L.cols;
    L.cellH = clamp(Math.min(L.cellW * 0.62, (L.dangerY - L.gridTop) / 9), 20, 96);
    L.gap = clamp(L.cellW * 0.045, 2, 5);
    L.ballR = clamp(L.cellW * 0.1, 5.5, 11);
    L.speed = clamp(h * 1.02, 600, 1250);
    L.maxRows = Math.max(7, Math.floor((L.dangerY - L.gridTop) / L.cellH));
    rebuildBackground();
  }

  /* --------------------------------------------------------------- state */

  var G = {
    state: 'boot',
    wave: 1,
    score: 0,
    coins: 0,
    coinBricks: 0,
    ballsPerTurn: 4,
    damage: 1,
    ballScale: 1,
    descendEvery: 1,
    bricks: [],
    balls: [],
    particles: [],
    popups: [],
    ballsLeft: 4,
    combo: 0,
    turnCount: 0,
    aimAngle: 0,
    aiming: false,
    pointer: { x: 0, y: 0, has: false },
    descend: 0,
    descendT: 0,
    shake: 0,
    flash: 0,
    upgrades: { ball: 0, heavy: 0, big: 0, slow: 0, blast: 0, coin: 0 },
    blastCount: 0,
    choices: [],
    reviveUsed: false,
    shieldUsed: false,
    adPending: false,
    adToast: '',
    adToastT: 0,
    buttons: [],
    t: 0,
    hintT: 0,
    firstShot: false,
    newBest: false,
    paused: false,
    pausedByAd: false,
    userMuted: false,
    capture: params.get('capture') === '1',
    autoplay: params.get('autoplay') === '1',
    poster: false,
    started: false,
    overT: 0,
    adTested: false,
    clearDelay: -1,
    stats: { shots: 0, broken: 0, turns: 0 }
  };

  function gridBottom(b) { return L.gridTop + (b.row + 1) * L.cellH; }

  function brickRect(b) {
    return {
      x: b.col * L.cellW + L.gap,
      y: L.gridTop + b.row * L.cellH + G.descend + L.gap,
      w: L.cellW - L.gap * 2,
      h: L.cellH - L.gap * 2
    };
  }

  function makeBrick(col, row, hp, type) {
    return { col: col, row: row, hp: hp, maxHp: hp, type: type, flash: 0, dead: false };
  }

  function inPattern(p, r, c, rows, cols) {
    switch (p) {
      case 1: return (r + c) % 2 === 0;
      case 2: return c >= 1 && c <= cols - 2;
      case 3: {
        var mid = (cols - 1) / 2;
        return Math.abs(c - mid) <= (rows - r) * 0.85;
      }
      case 4: return r % 2 === 0 || c % 2 === 0;
      default: return true;
    }
  }

  function buildWave(n) {
    G.bricks.length = 0;
    G.descend = 0;
    var rows = clamp(3 + Math.floor((n - 1) / 2), 3, Math.max(4, L.maxRows - 3));
    var cols = L.cols;
    var pattern = (n - 1) % 5;
    var baseHp = 1 + Math.floor((n - 1) / 6);
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        if (!inPattern(pattern, r, c, rows, cols)) continue;
        var type = 'normal';
        var hp = baseHp;
        var roll = Math.random();
        if (n >= 2 && roll < 0.055) { type = 'bomb'; hp = 1; }
        else if (n >= 3 && roll < 0.15) { type = 'steel'; hp = 3; }
        else if (n >= 2 && roll < 0.27) { type = 'coin'; hp = 1; }
        else hp = clamp(baseHp + (Math.random() < 0.28 ? 1 : 0), 1, 4);
        G.bricks.push(makeBrick(c, r, hp, type));
      }
    }
    if (!G.bricks.length) G.bricks.push(makeBrick((cols - 1) >> 1, 0, 1, 'normal'));
  }

  /* ----------------------------------------------------------- particles */

  function spark(x, y, color, count, power) {
    var n = Math.min(count, 24);
    for (var i = 0; i < n; i++) {
      if (G.particles.length > 320) break;
      var a = rnd(0, TAU);
      var sp = rnd(60, 260) * (power || 1);
      G.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        life: rnd(0.28, 0.62),
        max: 0.62,
        size: rnd(2, 6),
        color: color,
        rot: rnd(0, TAU),
        vr: rnd(-8, 8),
        square: Math.random() < 0.55
      });
    }
  }

  function updateParticles(dt) {
    for (var i = G.particles.length - 1; i >= 0; i--) {
      var p = G.particles[i];
      p.life -= dt;
      if (p.life <= 0) { G.particles.splice(i, 1); continue; }
      p.vy += 620 * dt;
      p.vx *= (1 - 1.6 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
  }

  function popup(x, y, str, color, size) {
    G.popups.push({ x: x, y: y, text: str, color: color, life: 0.9, max: 0.9, size: size || 20 });
    if (G.popups.length > 14) G.popups.shift();
  }

  function updatePopups(dt) {
    for (var i = G.popups.length - 1; i >= 0; i--) {
      var p = G.popups[i];
      p.life -= dt;
      p.y -= 46 * dt;
      if (p.life <= 0) G.popups.splice(i, 1);
    }
  }

  function shake(amount) {
    G.shake = Math.min(16, G.shake + amount);
  }

  /* ------------------------------------------------------------ gameplay */

  function muzzle() {
    return { x: L.W / 2, y: L.launcherY - 4 };
  }

  function setAim(x, y) {
    var m = muzzle();
    var dx = x - m.x;
    var dy = Math.min(-12, y - m.y);
    var a = Math.atan2(dx, -dy);
    G.aimAngle = clamp(a, -1.32, 1.32);
    G.pointer.x = x;
    G.pointer.y = y;
    G.pointer.has = true;
  }

  function fire() {
    if (G.state !== 'aim' || G.ballsLeft <= 0) return;
    var m = muzzle();
    var speed = L.speed;
    G.balls.push({
      x: m.x, y: m.y,
      vx: Math.sin(G.aimAngle) * speed,
      vy: -Math.cos(G.aimAngle) * speed,
      r: L.ballR * G.ballScale,
      trail: [],
      hitCd: 0
    });
    G.ballsLeft--;
    G.stats.shots++;
    G.firstShot = true;
    G.state = G.ballsLeft > 0 ? 'aim' : 'flight';
    SFX.play('launch');
  }

  function brickColor(b) {
    if (b.type === 'steel') return '#93a7cc';
    if (b.type === 'bomb') return '#ff4d6d';
    if (b.type === 'coin') return '#ffd34d';
    if (b.maxHp >= 3) return '#ff8a5c';
    if (b.maxHp === 2) return '#8b7dff';
    return '#3fe0ff';
  }

  function collideWalls(b) {
    if (b.x - b.r < 0) {
      b.x = b.r;
      b.vx = Math.abs(b.vx);
      SFX.play('bounce');
    } else if (b.x + b.r > L.W) {
      b.x = L.W - b.r;
      b.vx = -Math.abs(b.vx);
      SFX.play('bounce');
    }
    if (b.y - b.r < L.topY) {
      b.y = L.topY + b.r;
      b.vy = Math.abs(b.vy);
      SFX.play('bounce');
    }
  }

  function hitBrick(b, ball) {
    b.flash = 1;
    b.hp -= G.damage;
    if (b.hp > 0) {
      SFX.play(b.type === 'steel' ? 'steel' : 'hit');
      spark(ball.x, ball.y, brickColor(b), 4, 0.55);
      shake(1.1);
      return;
    }
    destroyBrick(b);
  }

  function destroyBrick(b) {
    if (b.dead) return;
    b.dead = true;
    G.stats.broken++;
    var r = brickRect(b);
    var cx = r.x + r.w / 2;
    var cy = r.y + r.h / 2;
    G.combo++;
    var mult = 1 + Math.floor(G.combo / 4) * 0.5;
    G.score += Math.round(10 * b.maxHp * mult);
    if (G.score > save.best) {
      save.best = G.score;
      G.newBest = true;
    }
    spark(cx, cy, brickColor(b), b.type === 'bomb' ? 18 : 10, b.type === 'bomb' ? 1.6 : 1);
    shake(b.type === 'bomb' ? 6 : 2.2);

    if (G.combo % 4 === 0) {
      popup(cx, cy, 'COMBO x' + (1 + Math.floor(G.combo / 4) * 0.5), '#ffe680', clamp(L.cellW * 0.3, 13, 20));
      SFX.play('combo', G.combo);
    }

    if (b.type === 'coin') {
      var gain = Math.round(25 * (1 + 0.4 * G.upgrades.coin));
      G.coins += gain;
      save.coins += gain;
      G.coinBricks++;
      SFX.play('coin');
      popup(cx, cy, '+' + gain, '#ffd34d', clamp(L.cellW * 0.26, 12, 18));
    } else if (b.type === 'bomb') {
      SFX.play('bomb');
      explode(b, 2);
    } else {
      SFX.play('break');
    }

    if (G.upgrades.blast > 0) {
      G.blastCount++;
      if (G.blastCount % 5 === 0) explode(b, 1);
    }
  }

  function explode(src, dmg) {
    for (var i = 0; i < G.bricks.length; i++) {
      var o = G.bricks[i];
      if (o === src || o.dead) continue;
      if (Math.abs(o.col - src.col) <= 1 && Math.abs(o.row - src.row) <= 1) {
        o.hp -= dmg;
        o.flash = 1;
        if (o.hp <= 0) destroyBrick(o);
      }
    }
  }

  function collideBricks(b) {
    for (var i = 0; i < G.bricks.length; i++) {
      var br = G.bricks[i];
      if (br.dead) continue;
      var r = brickRect(br);
      var cx = clamp(b.x, r.x, r.x + r.w);
      var cy = clamp(b.y, r.y, r.y + r.h);
      var dx = b.x - cx;
      var dy = b.y - cy;
      if (dx * dx + dy * dy > b.r * b.r) continue;

      /* A brick this ball can destroy does not stop it: it punches through. */
      if (br.hp - G.damage <= 0) {
        hitBrick(br, b);
        var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        var ang = Math.atan2(b.vy, b.vx) + rnd(-0.055, 0.055);
        b.vx = Math.cos(ang) * sp;
        b.vy = Math.sin(ang) * sp;
        b.x += Math.cos(ang) * b.r * 0.75;
        b.y += Math.sin(ang) * b.r * 0.75;
        return;
      }

      var nx = 0;
      var ny = 0;
      if (dx * dx + dy * dy > 0.0001) {
        var d = Math.sqrt(dx * dx + dy * dy);
        nx = dx / d;
        ny = dy / d;
        b.x = cx + nx * b.r;
        b.y = cy + ny * b.r;
      } else {
        var left = b.x - r.x;
        var right = r.x + r.w - b.x;
        var top = b.y - r.y;
        var bottom = r.y + r.h - b.y;
        var m = Math.min(left, right, top, bottom);
        if (m === left) { nx = -1; b.x = r.x - b.r; }
        else if (m === right) { nx = 1; b.x = r.x + r.w + b.r; }
        else if (m === top) { ny = -1; b.y = r.y - b.r; }
        else { ny = 1; b.y = r.y + r.h + b.r; }
      }

      var dot = b.vx * nx + b.vy * ny;
      if (dot < 0) {
        b.vx -= 2 * dot * nx;
        b.vy -= 2 * dot * ny;
      }
      hitBrick(br, b);
      return;
    }
  }

  function updateBalls(dt) {
    for (var i = G.balls.length - 1; i >= 0; i--) {
      var b = G.balls[i];
      var dx = b.vx * dt;
      var dy = b.vy * dt;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var steps = Math.max(1, Math.ceil(dist / (b.r * 0.6)));
      var sx = dx / steps;
      var sy = dy / steps;
      for (var s = 0; s < steps; s++) {
        b.x += sx;
        b.y += sy;
        collideWalls(b);
        collideBricks(b);
      }
      b.trail.push(b.x, b.y);
      if (b.trail.length > 18) b.trail.splice(0, 2);
      if (b.y - b.r > L.H + 30) {
        G.balls.splice(i, 1);
      }
    }
  }

  function beginAim() {
    G.clearDelay = -1;
    G.balls.length = 0;
    G.ballsLeft = G.ballsPerTurn;
    G.combo = 0;
    G.state = 'aim';
    G.aiming = false;
  }

  function endTurn() {
    G.combo = 0;
    G.turnCount++;
    G.stats.turns++;
    if (G.bricks.length === 0) { waveClear(); return; }
    var every = G.upgrades.slow > 0 ? 2 : (G.wave <= 2 ? 2 : 1);
    if (G.turnCount % every === 0) {
      G.state = 'descend';
      G.descendT = 0;
      SFX.play('descend');
    } else {
      beginAim();
    }
  }

  function updateDescend(dt) {
    G.descendT += dt;
    var p = Math.min(1, G.descendT / 0.3);
    G.descend = L.cellH * smooth(p);
    if (p < 1) return;
    G.descend = 0;
    for (var i = 0; i < G.bricks.length; i++) G.bricks[i].row++;
    checkBreach();
  }

  function pushWallUp(n) {
    for (var i = G.bricks.length - 1; i >= 0; i--) {
      var b = G.bricks[i];
      if (gridBottom(b) > L.dangerY - n * L.cellH) {
        var r = brickRect(b);
        spark(r.x + r.w / 2, r.y + r.h / 2, brickColor(b), 8, 1);
        G.bricks.splice(i, 1);
      } else {
        b.row = Math.max(0, b.row - n);
      }
    }
  }

  function checkBreach() {
    var breach = false;
    for (var i = 0; i < G.bricks.length; i++) {
      if (gridBottom(G.bricks[i]) > L.dangerY) { breach = true; break; }
    }
    if (!breach) { beginAim(); return; }
    if (save.perm.shield > 0 && !G.shieldUsed) {
      G.shieldUsed = true;
      pushWallUp(3);
      popup(L.W / 2, L.dangerY - L.cellH * 2, 'SHIELD HOLDS', '#7dffc4', clamp(L.cellW * 0.34, 16, 26));
      shake(10);
      beginAim();
      return;
    }
    gameOver();
  }

  var UPGRADES = [
    { key: 'ball', name: 'EXTRA BALL', desc: '+1 ball every turn', max: 3, color: '#3fe0ff' },
    { key: 'heavy', name: 'HEAVY BALL', desc: '+1 damage per hit', max: 3, color: '#ff8a5c' },
    { key: 'big', name: 'BIG BALL', desc: '+18% ball size', max: 2, color: '#8b7dff' },
    { key: 'slow', name: 'SLOW WALL', desc: 'wall drops every 2nd turn', max: 1, color: '#7dffc4' },
    { key: 'blast', name: 'BLAST CORE', desc: 'every 5th brick explodes', max: 1, color: '#ff4d6d' },
    { key: 'coin', name: 'COIN RUSH', desc: '+40% coins', max: 2, color: '#ffd34d' }
  ];

  function recalc() {
    G.ballsPerTurn = 4 + G.upgrades.ball + save.perm.ball;
    G.damage = 1 + G.upgrades.heavy;
    G.ballScale = 1 + 0.18 * G.upgrades.big;
    G.descendEvery = G.upgrades.slow > 0 ? 2 : 1;
  }

  function waveClear() {
    if (G.state === 'clear') return;
    G.state = 'clear';
    var bonus = 50 + G.wave * 25;
    G.score += bonus;
    if (G.score > save.best) { save.best = G.score; G.newBest = true; }
    var coins = 20 + G.wave * 5;
    G.coins += coins;
    save.coins += coins;
    SFX.play('clear');
    popup(L.W / 2, L.H * 0.4, 'WAVE ' + G.wave + ' CLEAR', '#7dffc4', clamp(L.W * 0.045, 20, 40));
    if (G.wave % 5 === 0) CGS.happytime();
    CGS.gameplayStop();
    writeSave();
    requestMidgameAd(function () { showUpgrades(); });
  }

  function requestMidgameAd(then) {
    if (!CGS.ready || !CGS.enabled || CGS.adsDisabled) { then(); return; }
    G.adPending = true;
    CGS.requestAd('midgame').then(function (res) {
      G.adPending = false;
      G.pausedByAd = false;
      applyMute();
      if (!res.ok && res.code === 'adsDisabled') CGS.adsDisabled = true;
      then();
    });
  }

  function showUpgrades() {
    var pool = UPGRADES.filter(function (u) { return G.upgrades[u.key] < u.max; });
    var choices = [];
    while (choices.length < 3 && pool.length) {
      choices.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    if (!choices.length) { nextWave(); return; }
    G.choices = choices;
    G.state = 'upgrade';
    SFX.play('upgrade');
  }

  function applyUpgrade(u) {
    if (G.state !== 'upgrade' || !u) return;
    G.upgrades[u.key]++;
    recalc();
    SFX.play('ui');
    nextWave();
  }

  function nextWave() {
    G.wave++;
    if (G.wave > save.bestWave) save.bestWave = G.wave;
    buildWave(G.wave);
    G.turnCount = 0;
    G.descend = 0;
    beginAim();
    CGS.gameplayStart();
    writeSave();
  }

  function gameOver() {
    if (G.state === 'over') return;
    G.state = 'over';
    G.overT = 0;
    G.paused = false;
    save.runs++;
    if (G.wave > save.bestWave) save.bestWave = G.wave;
    writeSave();
    SFX.play('over');
    CGS.gameplayStop();
    if (G.newBest) CGS.happytime();
  }

  function revive() {
    G.reviveUsed = true;
    pushWallUp(3);
    if (G.bricks.length === 0) buildWave(G.wave);
    G.descend = 0;
    G.descendT = 0;
    beginAim();
    CGS.gameplayStart();
    popup(L.W / 2, L.H * 0.46, 'BACK IN', '#7dffc4', clamp(L.W * 0.04, 20, 34));
    SFX.play('upgrade');
  }

  function toast(msg) {
    G.adToast = msg;
    G.adToastT = 3.4;
  }

  function adMessage(code) {
    switch (code) {
      case 'adblock': return 'Ad blocked - allow ads to revive';
      case 'adsDisabled': return 'No ads available right now';
      case 'adCooldown': return 'Ad not ready yet - try again shortly';
      case 'unfilled': return 'No ad available right now';
      case 'timeout': return 'Ad took too long - try again';
      default: return 'Ad unavailable - try again later';
    }
  }

  function offerReviveAd() {
    if (G.adPending) return;
    if (!CGS.ready || !CGS.enabled || CGS.adsDisabled) { toast('No ads available right now'); return; }
    G.adPending = true;
    CGS.requestAd('rewarded').then(function (res) {
      G.adPending = false;
      G.pausedByAd = false;
      applyMute();
      if (res.ok) {
        revive();
      } else {
        if (res.code === 'adsDisabled') CGS.adsDisabled = true;
        toast(adMessage(res.code));
      }
    });
  }

  var REVIVE_COST = 150;
  function reviveWithCoins() {
    if (save.coins < REVIVE_COST) { toast('Need ' + REVIVE_COST + ' coins to revive'); return; }
    save.coins -= REVIVE_COST;
    writeSave();
    revive();
  }

  var PERM = {
    ball: { name: 'START +1 BALL', cost: 300, max: 2 },
    shield: { name: 'WALL SHIELD', cost: 500, max: 1 },
    coin: { name: 'COIN BONUS', cost: 400, max: 2 }
  };

  function buyPerm(key) {
    var def = PERM[key];
    if (!def) return;
    if (save.perm[key] >= def.max) return;
    if (save.coins < def.cost) { toast('Need ' + def.cost + ' coins'); return; }
    save.coins -= def.cost;
    save.perm[key]++;
    writeSave();
    recalc();
    SFX.play('upgrade');
  }

  function resetRun() {
    G.wave = 1;
    G.score = 0;
    G.coins = 0;
    G.coinBricks = 0;
    G.combo = 0;
    G.upgrades = { ball: 0, heavy: 0, big: 0, slow: 0, blast: 0, coin: 0 };
    G.reviveUsed = false;
    G.shieldUsed = false;
    G.newBest = false;
    G.blastCount = 0;
    G.turnCount = 0;
    G.descend = 0;
    G.descendT = 0;
    G.balls.length = 0;
    G.particles.length = 0;
    G.popups.length = 0;
    G.adToast = '';
    recalc();
    buildWave(1);
    beginAim();
    CGS.gameplayStart();
    writeSave();
  }

  function togglePause() {
    if (G.state === 'over' || G.state === 'upgrade' || G.state === 'boot') return;
    G.paused = !G.paused;
    if (G.paused) CGS.gameplayStop();
    else CGS.gameplayStart();
    SFX.play('ui');
  }

  /* ------------------------------------------------------------ rendering */

  var bgCanvas = null;
  var sprites = {};
  var ballSprite = null;

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
  }
  function mix(hex, target, amount) {
    var c = hexToRgb(hex);
    var t = hexToRgb(target);
    return 'rgb(' + Math.round(lerp(c.r, t.r, amount)) + ',' +
      Math.round(lerp(c.g, t.g, amount)) + ',' +
      Math.round(lerp(c.b, t.b, amount)) + ')';
  }

  function roundRect(c, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  function text(str, x, y, size, color, align, weight, baseline) {
    ctx.font = (weight || 800) + ' ' + Math.round(size) + 'px ' + FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = baseline || 'middle';
    ctx.fillText(str, x, y);
  }

  function rebuildBackground() {
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = Math.round(L.W * L.dpr);
    bgCanvas.height = Math.round(L.H * L.dpr);
    var b = bgCanvas.getContext('2d');
    b.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);

    var g = b.createLinearGradient(0, 0, 0, L.H);
    g.addColorStop(0, '#0b1226');
    g.addColorStop(0.5, '#080c18');
    g.addColorStop(1, '#0a0e1c');
    b.fillStyle = g;
    b.fillRect(0, 0, L.W, L.H);

    var rg = b.createRadialGradient(L.W * 0.5, L.H * 0.12, 0, L.W * 0.5, L.H * 0.12, Math.max(L.W, L.H) * 0.8);
    rg.addColorStop(0, 'rgba(63,224,255,0.12)');
    rg.addColorStop(0.45, 'rgba(139,125,255,0.06)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = rg;
    b.fillRect(0, 0, L.W, L.H);

    b.strokeStyle = 'rgba(120,160,255,0.055)';
    b.lineWidth = 1;
    var step = Math.max(30, L.W / 24);
    for (var x = 0; x <= L.W + step; x += step) {
      b.beginPath(); b.moveTo(x, 0); b.lineTo(x, L.H); b.stroke();
    }
    for (var y = 0; y <= L.H + step; y += step) {
      b.beginPath(); b.moveTo(0, y); b.lineTo(L.W, y); b.stroke();
    }

    b.strokeStyle = 'rgba(120,160,255,0.07)';
    b.setLineDash([4, 8]);
    for (var ry = L.gridTop + L.cellH; ry < L.dangerY; ry += L.cellH) {
      b.beginPath();
      b.moveTo(0, ry);
      b.lineTo(L.W, ry);
      b.stroke();
    }
    b.setLineDash([]);

    var vg = b.createRadialGradient(L.W / 2, L.H * 0.5, Math.min(L.W, L.H) * 0.3, L.W / 2, L.H * 0.5, Math.max(L.W, L.H) * 0.85);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.6)');
    b.fillStyle = vg;
    b.fillRect(0, 0, L.W, L.H);

    buildSprites();
  }

  function buildSprites() {
    sprites = {};
    var w = Math.max(6, L.cellW - L.gap * 2);
    var h = Math.max(6, L.cellH - L.gap * 2);
    var colors = ['#3fe0ff', '#8b7dff', '#ff8a5c', '#93a7cc', '#ff4d6d', '#ffd34d'];
    for (var i = 0; i < colors.length; i++) {
      var c = document.createElement('canvas');
      c.width = Math.round(w * L.dpr);
      c.height = Math.round(h * L.dpr);
      var x = c.getContext('2d');
      x.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
      var col = colors[i];
      var grad = x.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, mix(col, '#ffffff', 0.42));
      grad.addColorStop(0.55, col);
      grad.addColorStop(1, mix(col, '#000000', 0.42));
      x.shadowColor = rgba(col, 0.55);
      x.shadowBlur = Math.max(6, L.cellW * 0.12);
      x.fillStyle = grad;
      roundRect(x, 1, 1, w - 2, h - 2, Math.min(6, h * 0.22));
      x.fill();
      x.shadowBlur = 0;
      x.strokeStyle = 'rgba(255,255,255,0.22)';
      x.lineWidth = 1;
      roundRect(x, 1.5, 1.5, w - 3, h - 3, Math.min(6, h * 0.22));
      x.stroke();
      var hl = x.createLinearGradient(0, 0, 0, h * 0.45);
      hl.addColorStop(0, 'rgba(255,255,255,0.35)');
      hl.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = hl;
      roundRect(x, 2, 2, w - 4, h * 0.45, Math.min(5, h * 0.2));
      x.fill();
      sprites[col] = c;
    }

    var r = Math.max(4, L.ballR * 1.9);
    var bc = document.createElement('canvas');
    bc.width = Math.round(r * 2 * L.dpr);
    bc.height = Math.round(r * 2 * L.dpr);
    var bx = bc.getContext('2d');
    bx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    var bg = bx.createRadialGradient(r, r, 0, r, r, r);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.42, '#dff8ff');
    bg.addColorStop(0.75, '#59d8ff');
    bg.addColorStop(1, 'rgba(63,224,255,0)');
    bx.fillStyle = bg;
    bx.beginPath();
    bx.arc(r, r, r, 0, TAU);
    bx.fill();
    ballSprite = bc;
  }

  function drawBackground() {
    if (bgCanvas) {
      ctx.drawImage(bgCanvas, 0, 0, L.W, L.H);
    } else {
      ctx.fillStyle = '#080c18';
      ctx.fillRect(0, 0, L.W, L.H);
    }
  }

  function drawBricks() {
    for (var i = 0; i < G.bricks.length; i++) {
      var b = G.bricks[i];
      if (b.dead) continue;
      var r = brickRect(b);
      var sp = sprites[brickColor(b)];
      if (sp) ctx.drawImage(sp, r.x, r.y, r.w, r.h);
      else {
        ctx.fillStyle = brickColor(b);
        roundRect(ctx, r.x, r.y, r.w, r.h, 5);
        ctx.fill();
      }

      if (b.maxHp > 1) {
        var pips = b.hp;
        var pw = Math.max(2, r.w * 0.09);
        var gapP = pw * 0.9;
        var total = pips * pw + (pips - 1) * gapP;
        var px = r.x + r.w / 2 - total / 2;
        var py = r.y + r.h - Math.max(3, r.h * 0.16);
        ctx.fillStyle = 'rgba(6,10,20,0.55)';
        for (var k = 0; k < pips; k++) {
          ctx.fillRect(px + k * (pw + gapP), py, pw, Math.max(1.6, r.h * 0.07));
        }
      }

      if (b.type === 'bomb') {
        ctx.fillStyle = 'rgba(10,6,16,0.8)';
        ctx.beginPath();
        ctx.arc(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#ffe0e6';
        ctx.beginPath();
        ctx.arc(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.09, 0, TAU);
        ctx.fill();
      } else if (b.type === 'coin') {
        ctx.fillStyle = 'rgba(70,45,0,0.65)';
        ctx.font = '900 ' + Math.round(Math.min(r.w, r.h) * 0.6) + 'px ' + FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', r.x + r.w / 2, r.y + r.h / 2 + 1);
      }

      if (b.flash > 0) {
        ctx.fillStyle = 'rgba(255,255,255,' + (b.flash * 0.75).toFixed(3) + ')';
        roundRect(ctx, r.x, r.y, r.w, r.h, Math.min(6, r.h * 0.22));
        ctx.fill();
      }
    }
  }

  function drawDangerLine() {
    var y = L.dangerY;
    var pulse = 0.5 + 0.5 * Math.sin(G.t * 3.2);
    ctx.save();
    ctx.setLineDash([10, 9]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,77,109,' + (0.24 + pulse * 0.18).toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(L.W, y);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,77,109,' + (0.1 + pulse * 0.08).toFixed(3) + ')';
    ctx.fillRect(0, y - 1, L.W, 2);
    var tick = clamp(L.W * 0.02, 8, 18);
    ctx.fillStyle = 'rgba(255,77,109,' + (0.16 + pulse * 0.12).toFixed(3) + ')';
    for (var tx = 0; tx < L.W; tx += tick * 2) {
      ctx.fillRect(tx, y + 2, tick, 3);
    }
  }

  function drawBalls() {
    for (var i = 0; i < G.balls.length; i++) {
      var b = G.balls[i];
      for (var t = 0; t < b.trail.length; t += 2) {
        var a = (t / b.trail.length) * 0.5;
        ctx.fillStyle = 'rgba(120,232,255,' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(b.trail[t], b.trail[t + 1], b.r * (0.35 + a * 0.8), 0, TAU);
        ctx.fill();
      }
      if (ballSprite) {
        var s = b.r * 1.9;
        ctx.drawImage(ballSprite, b.x - s, b.y - s, s * 2, s * 2);
      } else {
        ctx.fillStyle = '#e8fbff';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.fill();
      }
    }
  }

  function drawLauncher() {
    var m = muzzle();
    var w = clamp(L.cellW * 0.9, 46, 96);
    var h = clamp(L.H * 0.052, 20, 40);
    ctx.save();
    ctx.translate(m.x, L.launcherY);

    var grad = ctx.createLinearGradient(0, -h / 2, 0, h);
    grad.addColorStop(0, '#2a3a63');
    grad.addColorStop(1, '#141c33');
    ctx.fillStyle = grad;
    roundRect(ctx, -w / 2, -h / 2, w, h, h * 0.4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,200,255,0.35)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, -w / 2, -h / 2, w, h, h * 0.4);
    ctx.stroke();

    ctx.save();
    ctx.rotate(G.aimAngle);
    var bl = clamp(L.H * 0.055, 22, 44);
    var bw = clamp(L.cellW * 0.26, 12, 24);
    var bg2 = ctx.createLinearGradient(0, 0, 0, -bl);
    bg2.addColorStop(0, '#3fe0ff');
    bg2.addColorStop(1, 'rgba(63,224,255,0.25)');
    ctx.fillStyle = bg2;
    roundRect(ctx, -bw / 2, -bl, bw, bl, bw * 0.4);
    ctx.fill();
    ctx.restore();

    var pipR = clamp(w * 0.055, 2.4, 4.4);
    var pipGap = pipR * 3;
    var totalW = (G.ballsPerTurn - 1) * pipGap;
    for (var i = 0; i < G.ballsPerTurn; i++) {
      var filled = i < G.ballsLeft;
      ctx.fillStyle = filled ? '#7dffc4' : 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(-totalW / 2 + i * pipGap, h * 0.75, pipR, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function aimPath() {
    var m = muzzle();
    var d = { x: Math.sin(G.aimAngle), y: -Math.cos(G.aimAngle) };
    var p = { x: m.x, y: m.y };
    var pts = [{ x: p.x, y: p.y }];
    for (var i = 0; i < 2; i++) {
      var tMin = 1e9;
      var axis = 0;
      if (d.x > 0.0001) { var t1 = (L.W - p.x) / d.x; if (t1 < tMin) { tMin = t1; axis = 1; } }
      else if (d.x < -0.0001) { var t2 = (0 - p.x) / d.x; if (t2 < tMin) { tMin = t2; axis = 1; } }
      if (d.y < -0.0001) { var t3 = (L.topY - p.y) / d.y; if (t3 < tMin) { tMin = t3; axis = 2; } }
      if (tMin > 1e8) break;
      p = { x: p.x + d.x * tMin, y: p.y + d.y * tMin };
      pts.push({ x: p.x, y: p.y });
      if (axis === 1) d = { x: -d.x, y: d.y };
      else if (axis === 2) d = { x: d.x, y: -d.y };
    }
    return { pts: pts, dir: d };
  }

  function drawAim() {
    var path = aimPath();
    ctx.save();
    ctx.lineCap = 'round';
    for (var i = 0; i < path.pts.length - 1; i++) {
      var a = path.pts[i];
      var b = path.pts[i + 1];
      var alpha = i === 0 ? 0.55 : 0.24;
      var len = Math.hypot(b.x - a.x, b.y - a.y);
      var dash = 13;
      var gap = 10;
      var steps = Math.max(1, Math.floor(len / (dash + gap)));
      for (var s = 0; s < steps; s++) {
        var t0 = (s * (dash + gap)) / len;
        var t1 = Math.min(1, (s * (dash + gap) + dash) / len);
        ctx.strokeStyle = 'rgba(160,240,255,' + (alpha * (1 - s / Math.max(1, steps)) ).toFixed(3) + ')';
        ctx.lineWidth = clamp(L.cellW * 0.05, 2, 4);
        ctx.beginPath();
        ctx.moveTo(lerp(a.x, b.x, t0), lerp(a.y, b.y, t0));
        ctx.lineTo(lerp(a.x, b.x, t1), lerp(a.y, b.y, t1));
        ctx.stroke();
      }
    }
    var last = path.pts[path.pts.length - 1];
    ctx.fillStyle = 'rgba(160,240,255,0.5)';
    ctx.beginPath();
    ctx.arc(last.x, last.y, clamp(L.cellW * 0.06, 2.5, 5), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    for (var i = 0; i < G.particles.length; i++) {
      var p = G.particles[i];
      var a = Math.max(0, p.life / p.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.square) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.5, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPopups() {
    for (var i = 0; i < G.popups.length; i++) {
      var p = G.popups[i];
      var a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a;
      text(p.text, p.x, p.y, p.size, p.color, 'center', 900);
      ctx.globalAlpha = 1;
    }
  }

  /* --------------------------------------------------------------- UI/HUD */

  function dim(alpha) {
    ctx.fillStyle = 'rgba(4,7,14,' + (alpha == null ? 0.62 : alpha) + ')';
    ctx.fillRect(0, 0, L.W, L.H);
  }

  function drawButton(id, x, y, w, h, label, opts) {
    opts = opts || {};
    var disabled = !!opts.disabled;
    var primary = !!opts.primary;
    var accent = opts.color || '#3fe0ff';
    var r = Math.min(14, h * 0.34);
    ctx.fillStyle = disabled
      ? 'rgba(255,255,255,0.045)'
      : (primary ? rgba(accent, 0.18) : 'rgba(255,255,255,0.07)');
    roundRect(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.strokeStyle = disabled
      ? 'rgba(255,255,255,0.08)'
      : (primary ? rgba(accent, 0.85) : 'rgba(255,255,255,0.18)');
    ctx.lineWidth = primary ? 2 : 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.stroke();
    var labelSize = opts.size || clamp(h * 0.34, 11, 20);
    var col = disabled ? 'rgba(255,255,255,0.3)' : '#eaf6ff';
    text(label, x + w / 2, opts.sub ? y + h * 0.4 : y + h / 2, labelSize, col, 'center', 800);
    if (opts.sub) {
      text(opts.sub, x + w / 2, y + h * 0.72, clamp(h * 0.22, 9, 14), disabled ? 'rgba(255,255,255,0.22)' : 'rgba(200,225,255,0.8)', 'center', 600);
    }
    G.buttons.push({ id: id, x: x, y: y, w: w, h: h, disabled: disabled });
  }

  function drawIconButton(id, x, y, r, kind, active) {
    ctx.fillStyle = active ? 'rgba(63,224,255,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = active ? 'rgba(63,224,255,0.7)' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#dcecff';
    if (kind === 'pause') {
      var bw = r * 0.22;
      ctx.fillRect(x - r * 0.3, y - r * 0.38, bw, r * 0.76);
      ctx.fillRect(x + r * 0.08, y - r * 0.38, bw, r * 0.76);
    } else if (kind === 'sound') {
      ctx.beginPath();
      ctx.moveTo(x - r * 0.42, y - r * 0.18);
      ctx.lineTo(x - r * 0.16, y - r * 0.18);
      ctx.lineTo(x + r * 0.08, y - r * 0.44);
      ctx.lineTo(x + r * 0.08, y + r * 0.44);
      ctx.lineTo(x - r * 0.16, y + r * 0.18);
      ctx.lineTo(x - r * 0.42, y + r * 0.18);
      ctx.closePath();
      ctx.fill();
      if (active) {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x - r * 0.55, y + r * 0.5);
        ctx.lineTo(x + r * 0.55, y - r * 0.5);
        ctx.stroke();
      }
    } else if (kind === 'play') {
      ctx.beginPath();
      ctx.moveTo(x - r * 0.26, y - r * 0.38);
      ctx.lineTo(x + r * 0.42, y);
      ctx.lineTo(x - r * 0.26, y + r * 0.38);
      ctx.closePath();
      ctx.fill();
    }
    G.buttons.push({ id: id, x: x - r * 1.35, y: y - r * 1.35, w: r * 2.7, h: r * 2.7, disabled: false });
  }

  function drawHUD() {
    var barH = L.hudH;
    var g = ctx.createLinearGradient(0, 0, 0, barH * 1.5);
    g.addColorStop(0, 'rgba(6,10,20,0.92)');
    g.addColorStop(1, 'rgba(6,10,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L.W, barH * 1.5);

    var pad = clamp(L.W * 0.03, 12, 24);
    text('SCORE', pad, barH * 0.3, clamp(L.W * 0.017, 9, 12), 'rgba(160,200,255,0.65)', 'left', 700);
    text(fmt(G.score), pad, barH * 0.62, clamp(L.W * 0.032, 17, 30), '#eaf6ff', 'left', 900);
    text('BEST ' + fmt(save.best), pad, barH * 0.88, clamp(L.W * 0.014, 8, 11), 'rgba(160,200,255,0.5)', 'left', 600);

    var pillW = clamp(L.W * 0.17, 86, 150);
    var pillH = clamp(barH * 0.42, 20, 30);
    ctx.fillStyle = 'rgba(63,224,255,0.12)';
    roundRect(ctx, L.W / 2 - pillW / 2, barH * 0.22, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(63,224,255,0.4)';
    ctx.lineWidth = 1;
    roundRect(ctx, L.W / 2 - pillW / 2, barH * 0.22, pillW, pillH, pillH / 2);
    ctx.stroke();
    text('WAVE ' + G.wave, L.W / 2, barH * 0.22 + pillH / 2, clamp(pillH * 0.52, 10, 15), '#bff3ff', 'center', 800);

    if (!G.paused && (G.state === 'aim' || G.state === 'flight' || G.state === 'descend')) {
      var r = clamp(barH * 0.3, 12, 20);
      var by = barH * 0.46;
      drawIconButton('pause', L.W - pad - r, by, r, 'pause', false);
      drawIconButton('sound', L.W - pad - r * 3.1, by, r, 'sound', G.userMuted || CGS.muted);
    }

    if (G.combo >= 4) {
      text('COMBO x' + (1 + Math.floor(G.combo / 4) * 0.5), L.W / 2, barH * 0.82, clamp(L.W * 0.018, 10, 14), '#ffe680', 'center', 800);
    }
  }

  function drawHint() {
    var y = L.launcherY - clamp(L.H * 0.12, 60, 110);
    var a = 0.55 + 0.25 * Math.sin(G.t * 2.4);
    var msg = finePointer() ? 'MOVE TO AIM  ·  CLICK TO FIRE' : 'DRAG TO AIM  ·  RELEASE TO FIRE';
    ctx.globalAlpha = a;
    text(msg, L.W / 2, y, clamp(L.W * 0.024, 11, 16), '#cfeaff', 'center', 700);
    ctx.globalAlpha = 1;
  }

  var fineQuery = window.matchMedia ? window.matchMedia('(pointer: fine)') : null;
  function finePointer() { return fineQuery ? fineQuery.matches : true; }

  function drawToast() {
    if (G.adToastT <= 0 || !G.adToast) return;
    var a = clamp(G.adToastT, 0, 1);
    var size = clamp(L.W * 0.026, 12, 18);
    ctx.font = '700 ' + Math.round(size) + 'px ' + FONT;
    var w = ctx.measureText(G.adToast).width + size * 2.2;
    var h = size * 2.4;
    var x = L.W / 2 - w / 2;
    var y = L.H - h - clamp(L.H * 0.03, 14, 30);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(12,18,34,0.95)';
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    text(G.adToast, L.W / 2, y + h / 2, size, '#dfeeff', 'center', 600);
    ctx.globalAlpha = 1;
  }

  function drawUpgrade() {
    dim(0.7);
    var cx = L.W / 2;
    var titleSize = clamp(L.W * 0.038, 18, 36);
    var top = L.H * 0.13;
    text('WAVE ' + G.wave + ' CLEARED', cx, top, titleSize, '#7dffc4', 'center', 900);
    text('CHOOSE AN UPGRADE', cx, top + titleSize * 1.5, clamp(L.W * 0.022, 11, 17), 'rgba(200,225,255,0.8)', 'center', 700);

    var n = G.choices.length;
    var wide = L.W >= 660;
    var panelW = Math.min(L.W * 0.92, 1000);
    var gap = clamp(L.W * 0.02, 8, 22);
    var cardW = wide ? (panelW - gap * (n - 1)) / n : panelW;
    var cardH = wide ? clamp(L.H * 0.36, 150, 290) : clamp(L.H * 0.145, 74, 120);
    var startY = top + titleSize * 2.6;

    for (var i = 0; i < n; i++) {
      var u = G.choices[i];
      var x = wide ? cx - panelW / 2 + i * (cardW + gap) : cx - panelW / 2;
      var y = wide ? startY : startY + i * (cardH + gap * 0.8);
      drawUpgradeCard(u, x, y, cardW, cardH, i);
    }
  }

  function drawUpgradeCard(u, x, y, w, h, index) {
    var accent = u.color;
    ctx.fillStyle = 'rgba(14,22,40,0.96)';
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.55);
    ctx.lineWidth = 2;
    roundRect(ctx, x + 1, y + 1, w - 2, h - 2, 16);
    ctx.stroke();
    ctx.fillStyle = rgba(accent, 0.9);
    roundRect(ctx, x + 14, y + 14, w - 28, 4, 2);
    ctx.fill();

    var titleSize = clamp(w * 0.085, 12, 22);
    var descSize = clamp(w * 0.062, 10, 15);
    if (w < 220 && h > 100) {
      text(u.name, x + w / 2, y + h * 0.36, titleSize, '#f2f8ff', 'center', 900);
      text(u.desc, x + w / 2, y + h * 0.58, descSize, 'rgba(200,225,255,0.8)', 'center', 600);
    } else {
      text(u.name, x + w / 2, y + h * 0.4, titleSize, '#f2f8ff', 'center', 900);
      text(u.desc, x + w / 2, y + h * 0.6, descSize, 'rgba(200,225,255,0.8)', 'center', 600);
    }

    var level = G.upgrades[u.key];
    var pipR = clamp(h * 0.018, 2, 4);
    var pipGap = pipR * 3.2;
    var totalW = (u.max - 1) * pipGap;
    for (var i = 0; i < u.max; i++) {
      ctx.fillStyle = i < level ? rgba(accent, 0.95) : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(x + w / 2 - totalW / 2 + i * pipGap, y + h - clamp(h * 0.16, 12, 22), pipR, 0, TAU);
      ctx.fill();
    }
    text(String(index + 1), x + w - 18, y + 24, clamp(w * 0.05, 9, 13), rgba(accent, 0.75), 'center', 800);

    G.buttons.push({ id: 'up' + index, x: x, y: y, w: w, h: h, disabled: false });
  }

  function drawOver() {
    dim(0.74);
    var cx = L.W / 2;
    var panelW = Math.min(L.W * 0.9, 560);
    var x = cx - panelW / 2;
    var y = L.H * 0.5 - Math.min(L.H * 0.4, 250);

    var titleSize = clamp(L.W * 0.045, 20, 40);
    var scoreSize = clamp(L.W * 0.075, 30, 64);
    text('WALL BREACHED', cx, y, titleSize, '#ff6b86', 'center', 900);
    var scoreY = y + clamp(L.H * 0.085, 40, 72);
    text(fmt(G.score), cx, scoreY, scoreSize, '#f2f8ff', 'center', 900);
    text('BEST ' + fmt(save.best) + '   ·   WAVE ' + G.wave + '   ·   +' + fmt(G.coins) + ' COINS',
      cx, scoreY + scoreSize * 0.62 + 10, clamp(L.W * 0.02, 10, 15), 'rgba(190,220,255,0.8)', 'center', 700);

    var by = scoreY + scoreSize * 0.62 + 44;
    var bh = clamp(L.H * 0.075, 44, 62);
    var gap = clamp(L.W * 0.02, 8, 16);
    var adsOn = !CGS.adsDisabled && CGS.enabled;

    if (!G.reviveUsed) {
      if (adsOn) {
        var halfW = (panelW - gap) / 2;
        drawButton('ad', x, by, halfW, bh, 'WATCH AD', {
          sub: 'REVIVE NOW', color: '#7dffc4', size: clamp(bh * 0.28, 10, 15)
        });
        drawButton('coins', x + halfW + gap, by, halfW, bh, REVIVE_COST + ' COINS', {
          sub: 'REVIVE NOW', color: '#ffd34d', disabled: save.coins < REVIVE_COST, size: clamp(bh * 0.28, 10, 15)
        });
      } else {
        drawButton('coins', x, by, panelW, bh, REVIVE_COST + ' COINS', {
          sub: 'REVIVE NOW', color: '#ffd34d', disabled: save.coins < REVIVE_COST, size: clamp(bh * 0.3, 11, 16)
        });
      }
      by += bh + gap;
    }

    drawButton('again', x, by, panelW, bh, 'PLAY AGAIN', { primary: true, size: clamp(bh * 0.34, 12, 18) });
    by += bh + gap * 1.6;

    var chipH = clamp(L.H * 0.062, 36, 52);
    var keys = ['ball', 'shield', 'coin'];
    var chipW = (panelW - gap * 2) / 3;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var def = PERM[k];
      var maxed = save.perm[k] >= def.max;
      var label = maxed ? def.name + ' MAX' : def.name;
      var sub = maxed ? '' : def.cost + ' COINS';
      drawButton('perm_' + k, x + i * (chipW + gap), by, chipW, chipH, label, {
        sub: sub,
        color: '#8b7dff',
        disabled: maxed || save.coins < def.cost,
        size: clamp(chipW * 0.09, 9, 13)
      });
    }
    text('COINS ' + fmt(save.coins), cx, by + chipH + clamp(L.H * 0.03, 14, 26), clamp(L.W * 0.02, 10, 14), 'rgba(255,211,77,0.9)', 'center', 700);
  }

  function drawPause() {
    dim(0.72);
    var cx = L.W / 2;
    var panelW = Math.min(L.W * 0.8, 420);
    var x = cx - panelW / 2;
    var y = L.H * 0.5 - 120;
    text('PAUSED', cx, y, clamp(L.W * 0.05, 22, 42), '#eaf6ff', 'center', 900);
    var bh = clamp(L.H * 0.075, 44, 60);
    var gap = clamp(L.W * 0.02, 8, 14);
    drawButton('resume', x, y + 56, panelW, bh, 'RESUME', { primary: true });
    drawButton('restart', x, y + 56 + bh + gap, panelW, bh, 'RESTART RUN', {});
    drawButton('sound2', x, y + 56 + (bh + gap) * 2, panelW, bh, (G.userMuted || CGS.muted) ? 'SOUND: OFF' : 'SOUND: ON', {});
  }

  function drawPoster() {
    if (window.KeyArt && window.KeyArt.draw) {
      window.KeyArt.draw(ctx, L.W, L.H, { title: 'SHATTERWALL' });
    } else {
      drawBackground();
      text('SHATTERWALL', L.W / 2, L.H / 2, clamp(L.W * 0.1, 24, 90), '#eaf6ff', 'center', 900);
    }
  }

  function render() {
    G.buttons.length = 0;
    if (G.poster) { drawPoster(); return; }
    drawBackground();
    ctx.save();
    if (G.shake > 0.3) {
      ctx.translate(rnd(-G.shake, G.shake) * 0.45, rnd(-G.shake, G.shake) * 0.45);
    }
    drawDangerLine();
    drawBricks();
    drawBalls();
    drawLauncher();
    if (G.state === 'aim' && !G.paused) drawAim();
    drawParticles();
    drawPopups();
    ctx.restore();

    if (G.state !== 'upgrade' && G.state !== 'over') drawHUD();
    if (!G.firstShot && G.state === 'aim' && !G.paused) drawHint();

    if (G.paused) drawPause();
    else if (G.state === 'upgrade') drawUpgrade();
    else if (G.state === 'over') drawOver();

    drawToast();
  }

  /* --------------------------------------------------------------- update */

  function update(dt) {
    G.t += dt;
    if (G.shake > 0) G.shake = Math.max(0, G.shake - (G.shake * 4 + 8) * dt);
    for (var i = 0; i < G.bricks.length; i++) {
      if (G.bricks[i].flash > 0) G.bricks[i].flash = Math.max(0, G.bricks[i].flash - dt * 4.5);
    }
    if (G.state === 'aim' || G.state === 'flight') updateBalls(dt);
    updateParticles(dt);
    updatePopups(dt);
    if (G.adToastT > 0) G.adToastT -= dt;

    if (G.state === 'descend') updateDescend(dt);
    if ((G.state === 'aim' || G.state === 'flight') && G.ballsLeft <= 0 && G.balls.length === 0) endTurn();

    for (var j = G.bricks.length - 1; j >= 0; j--) {
      if (G.bricks[j].dead) G.bricks.splice(j, 1);
    }

    if (G.bricks.length === 0 && (G.state === 'aim' || G.state === 'flight')) {
      if (G.clearDelay < 0) G.clearDelay = 0.45;
      G.clearDelay -= dt;
      if (G.clearDelay <= 0) {
        G.clearDelay = -1;
        waveClear();
      }
    }
    if (G.state === 'over') G.overT += dt;
  }

  /* ---------------------------------------------------------------- input */

  function pointerPos(e) {
    var rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function hitButton(x, y) {
    for (var i = G.buttons.length - 1; i >= 0; i--) {
      var b = G.buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  function toggleSound() {
    G.userMuted = !G.userMuted;
    applyMute();
  }

  function applyMute() {
    var muted = CGS.muted || G.userMuted;
    SFX.setMuted(muted);
    if (muted) SFX.stopMusic();
    else SFX.startMusic();
  }

  function activate(b) {
    if (!b || b.disabled) return;
    SFX.play('ui');
    switch (b.id) {
      case 'pause': togglePause(); break;
      case 'sound':
      case 'sound2': toggleSound(); break;
      case 'resume': G.paused = false; CGS.gameplayStart(); break;
      case 'restart': G.paused = false; resetRun(); break;
      case 'again': resetRun(); break;
      case 'ad': offerReviveAd(); break;
      case 'coins': reviveWithCoins(); break;
      case 'perm_ball': buyPerm('ball'); break;
      case 'perm_shield': buyPerm('shield'); break;
      case 'perm_coin': buyPerm('coin'); break;
      default:
        if (b.id.indexOf('up') === 0) {
          var idx = parseInt(b.id.slice(2), 10);
          applyUpgrade(G.choices[idx]);
        }
    }
  }

  function onDown(e) {
    SFX.resume();
    var p = pointerPos(e);
    var b = hitButton(p.x, p.y);
    if (b) {
      activate(b);
      e.preventDefault();
      return;
    }
    if (G.paused || G.state !== 'aim') return;
    G.aiming = true;
    setAim(p.x, p.y);
    e.preventDefault();
  }

  function onMove(e) {
    var p = pointerPos(e);
    if (G.aiming) {
      setAim(p.x, p.y);
      e.preventDefault();
    } else if (G.state === 'aim' && !G.paused && e.pointerType === 'mouse') {
      setAim(p.x, p.y);
    }
  }

  function onUp(e) {
    if (G.aiming) {
      G.aiming = false;
      var p = pointerPos(e);
      setAim(p.x, p.y);
      fire();
      e.preventDefault();
    }
  }

  function onKey(e) {
    var k = e.key;
    if (k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault();
    }
    if (e.repeat) return;
    SFX.resume();
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      if (G.state === 'aim' && !G.paused) { G.aimAngle = clamp(G.aimAngle - 0.07, -1.32, 1.32); }
    } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      if (G.state === 'aim' && !G.paused) { G.aimAngle = clamp(G.aimAngle + 0.07, -1.32, 1.32); }
    } else if (k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'Enter') {
      if (G.state === 'aim' && !G.paused) fire();
      else if (G.state === 'over') resetRun();
    } else if (k === 'p' || k === 'P') {
      togglePause();
    } else if (k === '1' || k === '2' || k === '3') {
      if (G.state === 'upgrade') applyUpgrade(G.choices[parseInt(k, 10) - 1]);
    }
  }

  /* ----------------------------------------------------------------- loop */

  var lastTs = 0;
  function frame(ts) {
    window.requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    if (!G.paused && !G.pausedByAd) {
      if (G.autoplay) botThink(dt);
      update(dt);
    }
    render();
  }

  /* --------------------------------------------------------------- capture */

  var botTimer = 0.35;
  function botTarget() {
    var bestCol = -1;
    var bestVal = -1e9;
    for (var c = 0; c < L.cols; c++) {
      var count = 0;
      var hp = 0;
      for (var i = 0; i < G.bricks.length; i++) {
        var b = G.bricks[i];
        if (b.dead || b.col !== c) continue;
        count++;
        hp += b.hp;
      }
      if (!count) continue;
      var val = count * 2.4 - hp * 0.7 - Math.abs(c - (L.cols - 1) / 2) * 0.45;
      if (val > bestVal) { bestVal = val; bestCol = c; }
    }
    if (bestCol < 0) return null;
    var row = -1;
    for (var j = 0; j < G.bricks.length; j++) {
      var bb = G.bricks[j];
      if (!bb.dead && bb.col === bestCol && bb.row > row) row = bb.row;
    }
    if (row < 0) return null;
    var rect = brickRect({ col: bestCol, row: row });
    return { x: rect.x + rect.w / 2, y: rect.y + rect.h * 0.65 };
  }

  function botThink(dt) {
    if (G.state === 'upgrade') {
      botTimer -= dt;
      if (botTimer <= 0) {
        applyUpgrade(G.choices[0]);
        botTimer = 0.5;
      }
      return;
    }
    if (G.state !== 'aim') return;
    botTimer -= dt;
    if (botTimer > 0) return;
    var target = botTarget();
    if (!target) return;
    var m = muzzle();
    G.aimAngle = clamp(Math.atan2(target.x - m.x, m.y - target.y) + rnd(-0.008, 0.008), -1.32, 1.32);
    fire();
    botTimer = 0.22;
  }

  function setupCapture() {
    window.__poster = function (on) {
      G.poster = !!on;
      render();
    };
    window.__step = function (dt) {
      if (G.poster) { render(); return; }
      botThink(dt);
      update(dt);
      render();
    };
    window.__info = function () {
      return { state: G.state, wave: G.wave, score: G.score, bricks: G.bricks.length, balls: G.balls.length };
    };
  }

  /* ----------------------------------------------------------------- boot */

  function boot() {
    loadSave();
    resize();
    recalc();
    buildWave(1);
    beginAim();

    window.addEventListener('resize', function () { resize(); });
    window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, { passive: false });
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp, { passive: false });
    window.addEventListener('pointercancel', function () { G.aiming = false; });
    window.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (SFX.ctx && SFX.ctx.state === 'running') SFX.ctx.suspend().catch(function () {});
      } else {
        if (SFX.ctx && SFX.ctx.state === 'suspended' && !(CGS.muted || G.userMuted)) {
          SFX.ctx.resume().catch(function () {});
        }
      }
    });

    CGS.onMuteChange(function () { applyMute(); });
    CGS.onAdStart = function () {
      G.pausedByAd = true;
      SFX.setMuted(true);
    };
    CGS.init().then(function () {
      CGS.loadingStart();
      CGS.loadingStop();
      applyMute();
      CGS.gameplayStart();
    });

    window.SW_INFO = function () {
      return {
        state: G.state,
        wave: G.wave,
        score: G.score,
        bricks: G.bricks.length,
        balls: G.balls.length,
        ballsLeft: G.ballsLeft,
        coins: save.coins,
        best: save.best,
        muted: CGS.muted || G.userMuted,
        sdk: CGS.environment,
        paused: G.paused,
        shots: G.stats.shots,
        broken: G.stats.broken,
        turns: G.stats.turns
      };
    };
    if (params.get('debug') === '1') {
      window.SW_DEBUG = {
        gameOver: gameOver,
        clearWave: waveClear,
        addCoins: function (n) { save.coins += n; writeSave(); },
        info: window.SW_INFO
      };
    }

    if (G.capture) {
      G.state = 'aim';
      G.poster = true;
      setupCapture();
      render();
      return;
    }
    render();
    window.requestAnimationFrame(frame);
  }

  boot();
})();
