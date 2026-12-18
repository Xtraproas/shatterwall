/* Procedural Web Audio: no external files, no loading cost. */
(function () {
  'use strict';

  var A = {
    ctx: null,
    master: null,
    sfx: null,
    music: null,
    muted: false,
    userMuted: false,
    musicTimer: null,
    step: 0,
    lastPlay: Object.create(null)
  };

  A.init = function () {
    if (A.ctx) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      A.ctx = new AC();
    } catch (e) {
      A.ctx = null;
      return;
    }
    A.master = A.ctx.createGain();
    A.master.gain.value = A.muted ? 0 : 0.85;
    A.master.connect(A.ctx.destination);

    A.sfx = A.ctx.createGain();
    A.sfx.gain.value = 0.9;
    A.sfx.connect(A.master);

    A.music = A.ctx.createGain();
    A.music.gain.value = 0.0;
    A.music.connect(A.master);
  };

  A.resume = function () {
    A.init();
    if (!A.ctx) return;
    if (A.ctx.state === 'suspended') {
      A.ctx.resume().catch(function () {});
    }
  };

  A.setMuted = function (muted) {
    A.muted = !!muted;
    if (!A.ctx) return;
    var target = A.muted ? 0 : 0.85;
    A.master.gain.setTargetAtTime(target, A.ctx.currentTime, 0.02);
  };

  A.isMuted = function () { return A.muted; };

  function now() { return A.ctx ? A.ctx.currentTime : 0; }

  function tone(opts) {
    if (!A.ctx || A.muted) return;
    var t = now() + (opts.delay || 0);
    var osc = A.ctx.createOscillator();
    var gain = A.ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq, t);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + opts.dur);
    var peak = opts.gain == null ? 0.2 : opts.gain;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    osc.connect(gain);
    gain.connect(opts.bus || A.sfx);
    osc.start(t);
    osc.stop(t + opts.dur + 0.02);
  }

  function noise(opts) {
    if (!A.ctx || A.muted) return;
    var t = now() + (opts.delay || 0);
    var dur = opts.dur || 0.12;
    var frames = Math.max(1, Math.floor(A.ctx.sampleRate * dur));
    var buffer = A.ctx.createBuffer(1, frames, A.ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < frames; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    var src = A.ctx.createBufferSource();
    src.buffer = buffer;
    var filter = A.ctx.createBiquadFilter();
    filter.type = opts.filter || 'lowpass';
    filter.frequency.setValueAtTime(opts.freq || 1600, t);
    if (opts.to) filter.frequency.exponentialRampToValueAtTime(Math.max(60, opts.to), t + dur);
    var gain = A.ctx.createGain();
    gain.gain.setValueAtTime(opts.gain == null ? 0.2 : opts.gain, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(opts.bus || A.sfx);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  var lastAt = 0;
  function throttled(key, ms) {
    var t = performance.now();
    if (A.lastPlay[key] && t - A.lastPlay[key] < ms) return true;
    A.lastPlay[key] = t;
    return false;
  }

  A.play = function (name, value) {
    if (!A.ctx || A.muted) return;
    switch (name) {
      case 'launch':
        tone({ freq: 180, to: 720, dur: 0.14, type: 'triangle', gain: 0.16 });
        noise({ dur: 0.09, freq: 2400, to: 700, gain: 0.1 });
        break;
      case 'bounce':
        if (throttled('bounce', 40)) return;
        tone({ freq: 300 + Math.random() * 90, to: 220, dur: 0.06, type: 'square', gain: 0.07 });
        break;
      case 'hit':
        if (throttled('hit', 28)) return;
        tone({ freq: 480 + Math.random() * 120, dur: 0.05, type: 'triangle', gain: 0.11 });
        break;
      case 'break':
        if (throttled('break', 26)) return;
        noise({ dur: 0.14, freq: 2600, to: 320, gain: 0.19 });
        tone({ freq: 210, to: 110, dur: 0.12, type: 'sine', gain: 0.1 });
        break;
      case 'steel':
        tone({ freq: 1250, to: 900, dur: 0.09, type: 'square', gain: 0.07 });
        tone({ freq: 1860, dur: 0.06, type: 'sine', gain: 0.05, delay: 0.01 });
        break;
      case 'bomb':
        noise({ dur: 0.42, freq: 900, to: 80, gain: 0.3 });
        tone({ freq: 90, to: 42, dur: 0.4, type: 'sine', gain: 0.22 });
        break;
      case 'combo':
        tone({ freq: 520 + Math.min(value || 0, 12) * 60, dur: 0.1, type: 'triangle', gain: 0.1 });
        break;
      case 'coin':
        tone({ freq: 880, dur: 0.07, type: 'sine', gain: 0.09 });
        tone({ freq: 1320, dur: 0.1, type: 'sine', gain: 0.08, delay: 0.06 });
        break;
      case 'clear':
        [523, 659, 784, 1046].forEach(function (f, i) {
          tone({ freq: f, dur: 0.18, type: 'triangle', gain: 0.13, delay: i * 0.07 });
        });
        break;
      case 'over':
        [392, 311, 233, 175].forEach(function (f, i) {
          tone({ freq: f, dur: 0.26, type: 'sine', gain: 0.15, delay: i * 0.11 });
        });
        break;
      case 'ui':
        tone({ freq: 640, to: 880, dur: 0.06, type: 'sine', gain: 0.08 });
        break;
      case 'upgrade':
        [660, 880, 1180].forEach(function (f, i) {
          tone({ freq: f, dur: 0.14, type: 'triangle', gain: 0.11, delay: i * 0.06 });
        });
        break;
      case 'descend':
        noise({ dur: 0.2, freq: 500, to: 200, gain: 0.09 });
        break;
    }
  };

  /* Low, slow pulse under gameplay. Off by default until the first gesture. */
  A.startMusic = function () {
    A.init();
    if (!A.ctx || A.musicTimer) return;
    A.music.gain.setTargetAtTime(A.muted ? 0 : 0.5, A.ctx.currentTime, 0.4);
    var seq = [0, 7, 3, 10, 0, 7, 12, 3];
    var root = 110;
    A.musicTimer = setInterval(function () {
      if (!A.ctx || A.muted) return;
      if (document.hidden) return;
      var step = A.step++;
      var semis = seq[step % seq.length];
      var freq = root * Math.pow(2, semis / 12);
      tone({ freq: freq, dur: 0.5, type: 'sine', gain: 0.1, bus: A.music });
      if (step % 4 === 0) {
        noise({ dur: 0.08, freq: 6000, filter: 'highpass', gain: 0.03, bus: A.music });
      }
      if (step % 2 === 1) {
        tone({ freq: freq * 2, dur: 0.16, type: 'triangle', gain: 0.035, bus: A.music });
      }
    }, 480);
  };

  A.stopMusic = function () {
    if (A.musicTimer) {
      clearInterval(A.musicTimer);
      A.musicTimer = null;
    }
    if (A.ctx && A.music) {
      A.music.gain.setTargetAtTime(0, A.ctx.currentTime, 0.2);
    }
  };

  window.SFX = A;
})();
