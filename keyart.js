/* Key art shared by the in-game poster frame and the marketing covers. */
(function () {
  'use strict';

  var FONT = "'Arial Black', 'Arial Bold', 'Liberation Sans', 'DejaVu Sans', 'Noto Sans', sans-serif";

  function lerp(a, b, t) { return a + (b - a) * t; }
  function hexRgb(h) {
    h = h.replace('#', '');
    var n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgba(h, a) {
    var c = hexRgb(h);
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
  }
  function rr(c, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.lineTo(x + w - rad, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rad);
    c.lineTo(x + w, y + h - rad);
    c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    c.lineTo(x + rad, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rad);
    c.lineTo(x, y + rad);
    c.quadraticCurveTo(x, y, x + rad, y);
    c.closePath();
  }

  var BRICK_COLORS = ['#3fe0ff', '#8b7dff', '#ff8a5c', '#ffd34d', '#7dffc4', '#5aa9ff'];

  function draw(ctx, w, h, opts) {
    opts = opts || {};
    var title = opts.title || 'SHATTERWALL';
    var seed = opts.seed || 7;
    function rnd() {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    }

    var unit = Math.min(w, h);
    var impactX = w * 0.5;
    var impactY = h * (w > h ? 0.42 : 0.34);

    /* background */
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a1226');
    bg.addColorStop(0.45, '#080d1c');
    bg.addColorStop(1, '#0c1020');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    var glow = ctx.createRadialGradient(impactX, impactY, 0, impactX, impactY, Math.max(w, h) * 0.8);
    glow.addColorStop(0, 'rgba(90,220,255,0.35)');
    glow.addColorStop(0.25, 'rgba(110,120,255,0.16)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    /* faint grid */
    ctx.strokeStyle = 'rgba(120,170,255,0.07)';
    ctx.lineWidth = Math.max(1, unit * 0.002);
    var step = w / 18;
    for (var gx = 0; gx <= w + step; gx += step) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (var gy = 0; gy <= h + step; gy += step) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }

    /* wall */
    var cols = w > h ? 11 : 7;
    var bw = w / cols;
    var bh = bw * (w > h ? 0.5 : 0.46);
    var rows = Math.ceil((impactY + bh * 3.4) / bh);
    var holeR = unit * (w > h ? 0.36 : 0.34);

    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var x = c * bw;
        var y = r * bh;
        var cxp = x + bw / 2;
        var cyp = y + bh / 2;
        var dx = (cxp - impactX) / holeR;
        var dy = (cyp - impactY) / (holeR * 0.85);
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 1) continue;
        var fade = Math.min(1, (dist - 1) * 1.8);
        var col = BRICK_COLORS[Math.floor(rnd() * BRICK_COLORS.length)];
        var pad = Math.max(1.5, bw * 0.035);
        var alpha = 0.32 + 0.68 * fade;

        ctx.globalAlpha = alpha;
        var grad = ctx.createLinearGradient(0, y, 0, y + bh);
        grad.addColorStop(0, rgba(col, 0.95));
        grad.addColorStop(1, rgba(col, 0.35));
        ctx.fillStyle = grad;
        rr(ctx, x + pad, y + pad, bw - pad * 2, bh - pad * 2, Math.min(8, bh * 0.22));
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = Math.max(1, bw * 0.008);
        rr(ctx, x + pad, y + pad, bw - pad * 2, bh - pad * 2, Math.min(8, bh * 0.22));
        ctx.stroke();
        ctx.globalAlpha = 1;

        /* cracks on the bricks bordering the hole */
        if (dist < 1.5) {
          ctx.strokeStyle = 'rgba(10,14,26,0.7)';
          ctx.lineWidth = Math.max(1.4, bw * 0.016);
          ctx.beginPath();
          ctx.moveTo(cxp, y + pad);
          ctx.lineTo(cxp + (rnd() - 0.5) * bw * 0.4, y + bh * 0.5);
          ctx.lineTo(cxp + (rnd() - 0.5) * bw * 0.5, y + bh - pad);
          ctx.stroke();
        }
      }
    }

    /* impact core */
    var core = ctx.createRadialGradient(impactX, impactY, 0, impactX, impactY, holeR * 0.85);
    core.addColorStop(0, 'rgba(255,255,255,0.95)');
    core.addColorStop(0.18, 'rgba(190,250,255,0.7)');
    core.addColorStop(0.5, 'rgba(90,200,255,0.22)');
    core.addColorStop(1, 'rgba(90,200,255,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(impactX, impactY, holeR * 0.85, 0, Math.PI * 2);
    ctx.fill();

    /* radiating energy lines */
    for (var i = 0; i < 12; i++) {
      var a = (i / 12) * Math.PI * 2 + 0.3;
      var len = holeR * (0.8 + rnd() * 0.7);
      ctx.strokeStyle = 'rgba(190,245,255,' + (0.12 + rnd() * 0.28).toFixed(2) + ')';
      ctx.lineWidth = Math.max(1.2, unit * 0.004);
      ctx.beginPath();
      ctx.moveTo(impactX + Math.cos(a) * holeR * 0.28, impactY + Math.sin(a) * holeR * 0.28);
      ctx.lineTo(impactX + Math.cos(a) * len, impactY + Math.sin(a) * len);
      ctx.stroke();
    }

    /* ball + comet trail */
    var ballR = unit * 0.055;
    var startX = w * 0.12;
    var startY = h * (w > h ? 0.92 : 0.98);
    for (var t = 0; t < 26; t++) {
      var p = t / 26;
      var tx = lerp(startX, impactX, p * p * 0.9 + p * 0.1);
      var ty = lerp(startY, impactY, p);
      var rr2 = ballR * (0.25 + p * 0.95);
      ctx.fillStyle = 'rgba(120,230,255,' + (p * p * 0.5).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(tx, ty, rr2, 0, Math.PI * 2);
      ctx.fill();
    }
    var bgl = ctx.createRadialGradient(impactX, impactY, 0, impactX, impactY, ballR);
    bgl.addColorStop(0, '#ffffff');
    bgl.addColorStop(0.5, '#e6fdff');
    bgl.addColorStop(0.82, '#7fe4ff');
    bgl.addColorStop(1, 'rgba(127,228,255,0)');
    ctx.fillStyle = bgl;
    ctx.beginPath();
    ctx.arc(impactX, impactY, ballR, 0, Math.PI * 2);
    ctx.fill();

    /* debris */
    for (var d = 0; d < 34; d++) {
      var ang = rnd() * Math.PI * 2;
      var dd = holeR * (0.55 + rnd() * 1.5);
      var px = impactX + Math.cos(ang) * dd;
      var py = impactY + Math.sin(ang) * dd * 0.9;
      var size = unit * (0.008 + rnd() * 0.018);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rnd() * Math.PI * 2);
      ctx.fillStyle = rgba(BRICK_COLORS[Math.floor(rnd() * BRICK_COLORS.length)], 0.5 + rnd() * 0.5);
      ctx.fillRect(-size / 2, -size / 2, size, size * 0.8);
      ctx.restore();
    }

    /* vignette */
    var vg = ctx.createRadialGradient(w / 2, h * 0.5, unit * 0.3, w / 2, h * 0.5, Math.max(w, h) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.72)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    /* title */
    var titleY = h * (w > h ? 0.855 : 0.86);
    drawTitle(ctx, title, w / 2, titleY, w, h, unit);
  }

  function drawTitle(ctx, str, cx, cy, w, h, unit) {
    var size = unit * 0.19;
    var maxW = w * 0.88;
    ctx.font = '900 ' + Math.round(size) + 'px ' + FONT;
    var spacing = size * 0.015;
    function measure(sz, sp) {
      ctx.font = '900 ' + Math.round(sz) + 'px ' + FONT;
      var total = 0;
      for (var i = 0; i < str.length; i++) total += ctx.measureText(str[i]).width + sp;
      return total - sp;
    }
    var guard = 0;
    while (measure(size, spacing) > maxW && guard++ < 60) {
      size *= 0.96;
      spacing = size * 0.015;
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.transform(1, 0, -0.1, 1, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    var widths = [];
    var total = 0;
    ctx.font = '900 ' + Math.round(size) + 'px ' + FONT;
    for (var i = 0; i < str.length; i++) {
      var wch = ctx.measureText(str[i]).width;
      widths.push(wch);
      total += wch + spacing;
    }
    total -= spacing;
    var x = -total / 2;

    /* glow */
    ctx.shadowColor = 'rgba(63,224,255,0.55)';
    ctx.shadowBlur = size * 0.5;
    ctx.fillStyle = 'rgba(63,224,255,0.35)';
    for (var g = 0; g < str.length; g++) {
      ctx.fillText(str[g], x + widths[g] / 2, 0);
      x += widths[g] + spacing;
    }
    ctx.shadowBlur = 0;
    x = -total / 2;

    /* dark outline pass */
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, size * 0.16);
    ctx.strokeStyle = 'rgba(6,10,20,0.95)';
    for (var o = 0; o < str.length; o++) {
      ctx.strokeText(str[o], x + widths[o] / 2, 0);
      x += widths[o] + spacing;
    }
    x = -total / 2;

    /* gradient fill */
    var fill = ctx.createLinearGradient(0, -size * 0.6, 0, size * 0.6);
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.42, '#8fe9ff');
    fill.addColorStop(0.75, '#5fa8ff');
    fill.addColorStop(1, '#8b7dff');
    ctx.fillStyle = fill;
    for (var f = 0; f < str.length; f++) {
      ctx.fillText(str[f], x + widths[f] / 2, 0);
      x += widths[f] + spacing;
    }
    ctx.restore();
  }

  window.KeyArt = { draw: draw };
})();
