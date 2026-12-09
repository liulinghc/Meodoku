/**
 * 广告奖励与频控。
 *
 * 只使用微信官方激励视频/插屏能力，所有 wx.* 在 platform/ads.js：
 * - 四个激励场景共用一个广告位：结算翻倍 / 提示补给 / 每日宝箱 / 补签卡补给。
 * - 完成 10 关前不出现任何入口；主线结算翻倍从第 11 关起。
 * - 激励视频每日总计 8 次，分场景另有上限；只有完整观看才发奖。
 * - 插屏只在结算返回地图时 arm，每日 3 次、间隔 ≥120 秒、首日不弹。
 * - 失败/提前关闭/无填充/达上限都不发奖、不扣资源，由 UI 隐藏或提示。
 *
 * 计数放在存档 ads 字段（不升 schema）；旧档缺省按 0 处理。
 */
var config = require('../data/config');
var clock = require('../core/clock');
var date = require('../core/date');
var platform = require('../platform/ads');

function emptyCounts() {
  return { total: 0, result: 0, hint: 0, chest: 0, interstitial: 0 };
}

function AdReward(progress, daily, signin) {
  this.progress = progress;
  this.daily = daily;
  this.signin = signin;
  this.save = progress.save;
  this._busy = false;
  this._interArmed = false;
}

AdReward.prototype.d = function () { return this.save.data; };

/** 启动时记录首个使用日期（插屏首日保护）并补齐当天/本周计数 */
AdReward.prototype.init = function () {
  this._ensure();
};

/** 跨自然日重置激励计数；跨自然周重置补签卡补给次数 */
AdReward.prototype._ensure = function () {
  var d = this.d();
  if (!d.ads || typeof d.ads !== 'object') {
    d.ads = {
      firstDate: '',
      date: '',
      counts: emptyCounts(),
      week: '',
      makeupCount: 0,
      lastInterstitialAt: 0
    };
  }

  var a = d.ads;
  var today = date.key(clock.now());
  var changed = false;

  if (!a.counts || typeof a.counts !== 'object') a.counts = emptyCounts();
  for (var k in emptyCounts()) {
    if (a.counts.hasOwnProperty(k)) continue;
    a.counts[k] = 0;
    changed = true;
  }

  if (a.date !== today) {
    a.date = today;
    a.counts = emptyCounts();
    changed = true;
  }
  if (!date.isKey(a.firstDate)) {
    a.firstDate = today;
    changed = true;
  }
  var week = date.weekKey(today);
  if (a.week !== week) {
    a.week = week;
    a.makeupCount = 0;
    changed = true;
  }
  if (changed) this.save.touch();
  return a;
};

AdReward.prototype._count = function (kind) {
  var c = this._ensure().counts;
  return kind === 'interstitial' ? c.interstitial : (c[kind] || 0);
};

AdReward.prototype._limitOk = function (kind) {
  var a = this._ensure();
  var lim = config.AD_LIMITS;
  if (a.counts.total >= lim.dailyTotal) return false;
  if (kind === 'makeup') return a.makeupCount < lim.makeupPerWeek;
  return (a.counts[kind] || 0) < lim[kind];
};

/** 所有激励场景的共同门槛：开关、广告位、平台能力、冷却、主线进度 */
AdReward.prototype._base = function () {
  if (!config.ADS_ENABLED) return false;
  if (!config.AD_UNITS || !config.AD_UNITS.rewarded) return false;
  if (!platform.rewardedAvailable()) return false;
  return this.progress.completedCount() >= config.AD_LIMITS.unlockClears;
};

AdReward.prototype.canResult = function (info) {
  if (!this._base() || !info) return false;
  if (!info.firstClear || info.replay || info.guarded) return false;
  if (!(info.coins > 0)) return false;
  if (info.daily) return this._limitOk('result');
  return info.levelIndex >= config.AD_LIMITS.mainLevelMin && this._limitOk('result');
};

AdReward.prototype.canHint = function () {
  return this._base() &&
    this.progress.tickets() <= 0 &&
    this.progress.coins() < config.HINT_COIN_COST &&
    this._limitOk('hint');
};

AdReward.prototype.canChest = function () {
  var st = this.daily.status();
  return this._base() && st.cleared && !st.guarded && this._limitOk('chest');
};

AdReward.prototype.canMakeup = function () {
  var st = this.signin.status();
  if (!this._base() || st.guarded) return false;
  if (st.gap !== 2 || st.makeupCards > 0) return false;
  var s = this.d().signin;
  var weekUsed = s.makeupWeek === date.weekKey(st.date) &&
    s.makeupUsed >= config.MAKEUP_WEEKLY_LIMIT;
  if (weekUsed) return false;
  return this._limitOk('makeup');
};

AdReward.prototype._can = function (kind, ctx) {
  if (kind === 'result') return this.canResult(ctx);
  if (kind === 'hint') return this.canHint();
  if (kind === 'chest') return this.canChest();
  if (kind === 'makeup') return this.canMakeup();
  return false;
};

/**
 * 发起一次激励视频。cb({ ok, reason, gain }) 只调用一次；
 * 返回 false 表示请求未被接受（入口应保持原状）。
 */
AdReward.prototype.start = function (kind, ctx, cb) {
  var self = this;
  cb = cb || function () {};

  if (this._busy) {
    cb({ ok: false, reason: 'busy' });
    return false;
  }
  if (!this._can(kind, ctx)) {
    cb({ ok: false, reason: 'unavailable' });
    return false;
  }

  this._busy = true;
  var accepted = platform.showRewarded(function (res) {
    self._busy = false;
    if (!res || !res.ok) {
      cb({ ok: false, reason: (res && res.reason) || 'fail' });
      return;
    }
    // 播放期间状态可能变化（例如次数已满），发奖前再检查一次
    if (!self._can(kind, ctx)) {
      cb({ ok: false, reason: 'unavailable' });
      return;
    }
    cb({ ok: true, gain: self._grant(kind, ctx) });
  });

  if (!accepted) this._busy = false;
  return accepted;
};

/** 只有完整观看后才会走到这里；先记次数，再发对应奖励 */
AdReward.prototype._grant = function (kind, ctx) {
  var a = this._ensure();
  a.counts.total += 1;

  var gain = {};
  if (kind === 'result') {
    a.counts.result += 1;
    var extra = Math.max(0, Math.round(ctx.coins || 0));
    this.progress.addCoins(extra);
    gain.coins = extra;
  } else if (kind === 'hint') {
    a.counts.hint += 1;
    this.progress.addTickets(1);
    gain.tickets = 1;
  } else if (kind === 'chest') {
    a.counts.chest += 1;
    this.progress.addCoins(config.AD_REWARDS.chestCoins);
    this.progress.addFragments(config.AD_REWARDS.chestFragments);
    gain.coins = config.AD_REWARDS.chestCoins;
    gain.fragments = config.AD_REWARDS.chestFragments;
  } else if (kind === 'makeup') {
    a.makeupCount += 1;
    this.progress.addMakeupCards(1);
    gain.makeup = 1;
  }

  this.save.touch();
  return gain;
};

/* ---------------- 插屏 ---------------- */

/** 结算返回地图时 arm；真正展示在地图首帧后由场景调用 */
AdReward.prototype.armInterstitial = function () {
  if (!config.ADS_ENABLED || !config.AD_INTERSTITIAL_ENABLED) return;
  if (!config.AD_UNITS || !config.AD_UNITS.interstitial) return;
  if (!platform.interstitialSupported()) return;
  if (this.progress.completedCount() < config.AD_LIMITS.unlockClears) return;
  this._ensure();
  this._interArmed = true;
};

/**
 * 地图决定是否真正展示：检查首日保护、每日次数与最小间隔。
 * 返回 true 时已记账，UI 负责在首帧后调用 showInterstitial()。
 */
AdReward.prototype.takeInterstitial = function () {
  var armed = this._interArmed;
  this._interArmed = false;
  if (!armed) return false;
  if (!config.ADS_ENABLED || !config.AD_INTERSTITIAL_ENABLED) return false;
  if (!platform.interstitialSupported()) return false;
  if (this.progress.completedCount() < config.AD_LIMITS.unlockClears) return false;

  var a = this._ensure();
  var now = clock.now();
  if (a.firstDate === date.key(now)) return false;
  if (a.counts.interstitial >= config.AD_LIMITS.interstitialDaily) return false;
  if (now - a.lastInterstitialAt < config.AD_LIMITS.interstitialGapMs) return false;

  a.counts.interstitial += 1;
  a.lastInterstitialAt = now;
  this.save.touch();
  return true;
};

AdReward.prototype.showInterstitial = function () {
  return platform.showInterstitial();
};

AdReward.prototype.onShow = function () {
  this._ensure();
  platform.onShow();
};

AdReward.emptyCounts = emptyCounts;

module.exports = AdReward;
