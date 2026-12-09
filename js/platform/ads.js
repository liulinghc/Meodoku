/**
 * 微信广告平台封装（激励视频 + 插屏）。
 *
 * 这里是小游戏内唯一直接调用 wx 广告接口的层：
 * - wx.createRewardedVideoAd：全局单例，只创建一次，只注册一次
 *   onLoad/onError/onClose。show() 失败时最多 load + show 重试两次，
 *   仍失败则冷却 60 秒，期间上层隐藏入口。
 * - 只有 onClose 的 res.isEnded === true 才算完整观看；旧基础库返回
 *   undefined 时按未看完处理，不发奖励（与项目规则一致）。
 * - wx.createInterstitialAd：首次需要展示时才创建，失败静默，不重复重试。
 *
 * 所有能力都按 API 存在性降级；不支持、离线、无填充都不阻塞游戏主流程。
 */
var logger = require('../core/logger');
var config = require('../data/config');

function has(name) {
  return typeof wx !== 'undefined' && typeof wx[name] === 'function';
}

// 开发者工具没有真实广告环境，真实广告位会触发
// operateWXDataForAd:fail system apperror。检测只做一次，真机不受影响。
var devtoolsFlag;
function isDevtools() {
  if (devtoolsFlag !== undefined) return devtoolsFlag;
  devtoolsFlag = false;
  try {
    if (typeof wx === 'undefined') return devtoolsFlag;
    var info = typeof wx.getDeviceInfo === 'function' ? wx.getDeviceInfo() :
      (typeof wx.getSystemInfoSync === 'function' ? wx.getSystemInfoSync() :
        (typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : null));
    devtoolsFlag = !!(info && info.platform === 'devtools');
  } catch (e) {
    devtoolsFlag = false;
  }
  return devtoolsFlag;
}

function devtoolsBlocked() {
  return config.AD_BLOCK_DEVTOOLS !== false && isDevtools();
}

function rewardedSupported() {
  return has('createRewardedVideoAd') &&
    !!(config.AD_UNITS && config.AD_UNITS.rewarded);
}

function interstitialSupported() {
  // 插屏没有可见入口/奖励，开发者工具里直接跳过，避免记录一次假展示
  if (devtoolsBlocked()) return false;
  return has('createInterstitialAd') &&
    !!(config.AD_UNITS && config.AD_UNITS.interstitial);
}

var cooldownMs = (config.AD_LIMITS && config.AD_LIMITS.cooldownMs) || 60000;

/* ---------------- 激励视频 ---------------- */

var rewarded = null;
var pending = null;
var coolUntil = 0;

function ensureRewarded() {
  if (rewarded) return rewarded;
  if (!rewardedSupported()) return null;

  try {
    var ad = wx.createRewardedVideoAd({ adUnitId: config.AD_UNITS.rewarded });
    if (!ad) return null;

    if (typeof ad.onLoad === 'function') {
      ad.onLoad(function () {
        coolUntil = 0;
      });
    }
    if (typeof ad.onError === 'function') {
      ad.onError(function (err) {
        logger.warn('激励视频错误: ' + ((err && err.errMsg) || 'unknown'));
        // 只处理加载/展示阶段的错误；已经播起来的广告等 onClose 决定结果
        if (pending && !pending.playing) {
          coolUntil = Date.now() + cooldownMs;
          finish(pending, { ok: false, reason: 'error' });
        }
      });
    }
    if (typeof ad.onClose === 'function') {
      ad.onClose(function (res) {
        var p = pending;
        if (!p) return;
        var ended = !!(res && res.isEnded === true);
        if (!res) {
          logger.warn('激励视频未返回 isEnded，按未完整观看处理');
        }
        finish(p, { ok: ended, reason: ended ? '' : 'notended' });
      });
    }
    rewarded = ad;
    return ad;
  } catch (e) {
    logger.warn('创建激励视频失败: ' + e.message);
    coolUntil = Date.now() + cooldownMs;
    return null;
  }
}

function finish(p, result) {
  if (!p || p.done) return;
  p.done = true;
  if (pending === p) pending = null;
  p.cb(result);
}

/**
 * 展示激励视频。cb({ ok, reason }) 只会被调用一次。
 * 返回是否已接受本次请求；unsupported/busy/cooldown 会同步回调失败。
 */
function showRewarded(cb) {
  cb = cb || function () {};
  if (devtoolsBlocked()) {
    cb({ ok: false, reason: 'devtools' });
    return false;
  }
  if (!rewardedSupported()) {
    cb({ ok: false, reason: 'unsupported' });
    return false;
  }
  if (pending) {
    cb({ ok: false, reason: 'busy' });
    return false;
  }
  if (Date.now() < coolUntil) {
    cb({ ok: false, reason: 'cooldown' });
    return false;
  }

  var ad = ensureRewarded();
  if (!ad) {
    cb({ ok: false, reason: 'unavailable' });
    return false;
  }

  var p = {
    cb: cb,
    done: false,
    playing: false,
    attempt: 0
  };
  pending = p;
  tryShow(ad, p);
  return true;
}

function tryShow(ad, p) {
  if (!pending || p.done) return;

  var ret;
  var threw = false;
  try {
    ret = ad.show();
  } catch (e) {
    threw = true;
  }

  if (threw) {
    retry(ad, p);
    return;
  }
  if (!ret || typeof ret.then !== 'function') {
    // 老基础库没有 Promise 返回值时只能等 onClose/onError
    return;
  }

  ret.then(function () {
    if (!p.done) p.playing = true;
  }).catch(function () {
    if (!pending || p.done || p.playing) return;
    retry(ad, p);
  });
}

function retry(ad, p) {
  var max = (config.AD_LIMITS && config.AD_LIMITS.retryMax) || 0;
  p.attempt++;
  if (p.attempt > max) {
    coolUntil = Date.now() + cooldownMs;
    finish(p, { ok: false, reason: 'error' });
    return;
  }

  var wait = 500 * Math.pow(2, p.attempt - 1);
  setTimeout(function () {
    if (!pending || p.done) return;

    var load;
    try {
      load = typeof ad.load === 'function' ? ad.load() : null;
    } catch (e) {
      load = null;
    }

    if (load && typeof load.then === 'function') {
      load.then(function () {
        tryShow(ad, p);
      }).catch(function () {
        if (pending && !p.done) retry(ad, p);
      });
    } else {
      tryShow(ad, p);
    }
  }, wait);
}

function rewardedAvailable() {
  return rewardedSupported() && Date.now() >= coolUntil;
}

/* ---------------- 插屏 ---------------- */

var interstitial = null;
var interShowing = false;

function ensureInterstitial() {
  if (interstitial) return interstitial;
  if (!interstitialSupported()) return null;

  try {
    var ad = wx.createInterstitialAd({ adUnitId: config.AD_UNITS.interstitial });
    if (!ad) return null;

    if (typeof ad.onError === 'function') {
      ad.onError(function (err) {
        logger.warn('插屏广告错误: ' + ((err && err.errMsg) || 'unknown'));
        if (interShowing) interShowing = false;
      });
    }
    if (typeof ad.onClose === 'function') {
      ad.onClose(function () {
        interShowing = false;
      });
    }
    interstitial = ad;
    return ad;
  } catch (e) {
    logger.warn('创建插屏广告失败: ' + e.message);
    return null;
  }
}

/**
 * 展示插屏。失败静默，不重试多次，不回调、不阻塞地图。
 * 触发频率已由 services/ad-reward.js 统一控制。
 */
function showInterstitial() {
  if (!interstitialSupported() || interShowing) return false;
  var ad = ensureInterstitial();
  if (!ad) return false;

  interShowing = true;
  var done = false;

  function finish() {
    if (done) return;
    done = true;
    interShowing = false;
  }

  var ret;
  try {
    ret = ad.show();
  } catch (e) {
    finish();
    return false;
  }

  if (ret && typeof ret.then === 'function') {
    ret.then(finish).catch(function () {
      if (done) return;
      // 首次未预加载时允许 load 后再 show 一次；再失败就静默放弃
      var load;
      try {
        load = typeof ad.load === 'function' ? ad.load() : null;
      } catch (e) {
        load = null;
      }
      if (!load || typeof load.then !== 'function') {
        finish();
        return;
      }
      load.then(function () {
        if (done) return;
        var again;
        try {
          again = ad.show();
        } catch (e) {
          finish();
          return;
        }
        if (again && typeof again.then === 'function') again.then(finish).catch(finish);
        else finish();
      }).catch(finish);
    });
  }
  return true;
}

/* ---------------- 生命周期 ---------------- */

/** 切回前台时清除冷却，让入口可以重新尝试；不自动预加载 */
function onShow() {
  coolUntil = 0;
}

module.exports = {
  rewardedSupported: rewardedSupported,
  rewardedAvailable: rewardedAvailable,
  interstitialSupported: interstitialSupported,
  showRewarded: showRewarded,
  showInterstitial: showInterstitial,
  onShow: onShow
};
