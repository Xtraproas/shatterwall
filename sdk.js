/* CrazyGames SDK v3 wrapper.
   Every call is guarded: the game must behave identically when the SDK is
   missing, disabled (Basic Launch / local file), or failing. */
(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var useLocal = params.get('useLocalSdk') === 'true';
  var forceMute = params.get('muteAudio') === 'true';
  var mockAdsFail = params.get('adFail') === 'true';
  var forceMock = params.get('mockSdk') === '1';
  var noAds = params.get('noAds') === '1';

  var CGS = {
    ready: false,
    enabled: false,
    mock: false,
    environment: 'disabled',
    muted: forceMute,
    adblock: false,
    adsDisabled: noAds,
    _settingsListeners: [],
    _readyListeners: [],
    onAdStart: null
  };

  function real() {
    return (window.CrazyGames && window.CrazyGames.SDK) || null;
  }

  function emitReady() {
    CGS.ready = true;
    var list = CGS._readyListeners.slice();
    CGS._readyListeners.length = 0;
    for (var i = 0; i < list.length; i++) {
      try { list[i](CGS); } catch (e) {}
    }
  }

  CGS.onReady = function (fn) {
    if (CGS.ready) { try { fn(CGS); } catch (e) {} return; }
    CGS._readyListeners.push(fn);
  };

  function applySettings(settings) {
    if (!settings) return;
    if (typeof settings.muteAudio === 'boolean') CGS.muted = forceMute || settings.muteAudio;
    var list = CGS._settingsListeners.slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i](CGS.muted); } catch (e) {}
    }
  }

  CGS.onMuteChange = function (fn) { CGS._settingsListeners.push(fn); };

  /* Mock SDK: only when ?useLocalSdk=true and no real SDK is present.
     Lets QA exercise ad callbacks without the platform. */
  function makeMock() {
    CGS.mock = true;
    return {
      init: function () { return Promise.resolve(); },
      environment: 'disabled',
      game: {
        settings: { muteAudio: false, disableChat: false },
        addSettingsChangeListener: function () {},
        removeSettingsChangeListener: function () {},
        gameplayStart: function () {},
        gameplayStop: function () {},
        loadingStart: function () {},
        loadingStop: function () {},
        happytime: function () {}
      },
      ad: {
        hasAdblock: function () { return Promise.resolve(false); },
        requestAd: function (type, cbs) {
          var cb = cbs || {};
          setTimeout(function () {
            if (mockAdsFail) {
              if (cb.adError) cb.adError({ code: 'unfilled', message: 'Mock: no ad available' });
              return;
            }
            if (cb.adStarted) cb.adStarted();
            setTimeout(function () { if (cb.adFinished) cb.adFinished(); }, 400);
          }, 120);
        }
      }
    };
  }

  CGS.init = function () {
    var sdk = real();
    var mock = false;
    if (forceMock || (!sdk && useLocal)) { sdk = makeMock(); mock = true; }
    if (!sdk) {
      CGS.enabled = false;
      CGS.environment = 'disabled';
      emitReady();
      return Promise.resolve(CGS);
    }
    var boot;
    try {
      boot = sdk.init();
    } catch (e) {
      boot = Promise.reject(e);
    }
    return Promise.resolve(boot).then(function () {
      CGS.enabled = !mock;
      CGS.environment = sdk.environment || (mock ? 'disabled' : 'crazygames');
      if (!mock) {
        try {
          applySettings(sdk.game && sdk.game.settings);
          if (sdk.game && sdk.game.addSettingsChangeListener) {
            sdk.game.addSettingsChangeListener(applySettings);
          }
        } catch (e) {}
        try {
          if (sdk.ad && sdk.ad.hasAdblock) {
            sdk.ad.hasAdblock().then(function (blocked) {
              CGS.adblock = !!blocked;
            }).catch(function () {});
          }
        } catch (e) {}
      }
      emitReady();
      return CGS;
    }).catch(function () {
      CGS.enabled = false;
      CGS.environment = 'disabled';
      emitReady();
      return CGS;
    });
  };

  function safe(name) {
    try {
      var sdk = real();
      if (!sdk || !sdk.game || typeof sdk.game[name] !== 'function') return;
      sdk.game[name]();
    } catch (e) {}
  }

  CGS.loadingStart = function () { safe('loadingStart'); };
  CGS.loadingStop = function () { safe('loadingStop'); };
  CGS.gameplayStart = function () { safe('gameplayStart'); };
  CGS.gameplayStop = function () { safe('gameplayStop'); };
  CGS.happytime = function () { safe('happytime'); };

  /* Always resolves, so the game can never freeze waiting on an ad. */
  CGS.requestAd = function (type) {
    return new Promise(function (resolve) {
      var sdk = real();
      var done = false;
      var timer = null;
      function finish(result) {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      }
      if (!sdk || !sdk.ad || typeof sdk.ad.requestAd !== 'function') {
        finish({ ok: false, code: 'adsDisabled' });
        return;
      }
      timer = setTimeout(function () { finish({ ok: false, code: 'timeout' }); }, 20000);
      try {
        sdk.ad.requestAd(type, {
          adStarted: function () { if (CGS.onAdStart) CGS.onAdStart(); },
          adFinished: function () { finish({ ok: true }); },
          adError: function (err) {
            finish({ ok: false, code: (err && err.code) || 'other' });
          }
        });
      } catch (e) {
        finish({ ok: false, code: 'other' });
      }
    });
  };

  window.CGS = CGS;
})();
