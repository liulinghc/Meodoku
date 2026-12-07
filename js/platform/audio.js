/**
 * 本地音效池。
 * 只播放随包内置的短 WAV，不下载、不联网；所有 wx.* 调用集中在这里。
 * 小池子（最多 5 个 InnerAudioContext）复用实例，避免连续点击时创建过多音频对象。
 */
var clock = require('../core/clock');
var logger = require('../core/logger');

var FILES = {
  tap: 'assets/audio/tap.wav',
  mark: 'assets/audio/mark.wav',
  place: 'assets/audio/place.wav',
  clear: 'assets/audio/clear.wav',
  exclude: 'assets/audio/exclude.wav',
  conflict: 'assets/audio/conflict.wav',
  hint: 'assets/audio/hint.wav',
  reward: 'assets/audio/reward.wav',
  win: 'assets/audio/win.wav'
};

// 文件时长（秒），用于估算池内实例的占用时间。
var DURATION = {
  tap: 0.12,
  mark: 0.17,
  place: 0.38,
  clear: 0.30,
  exclude: 0.28,
  conflict: 0.44,
  hint: 0.60,
  reward: 0.72,
  win: 1.85
};

var MIN_GAP = 0.055;
var MASTER = 0.72;
var MAX_SLOTS = 5;

function Audio() {
  this.enabled = true;
  this.supported = null;
  this.slots = [];
  this.lastAt = {};
  this.master = MASTER;
}

Audio.prototype._create = function () {
  if (this.supported === false) return null;
  var ctx = null;
  try {
    if (typeof wx === 'undefined' || !wx.createInnerAudioContext) {
      this.supported = false;
      return null;
    }
    ctx = wx.createInnerAudioContext();
    ctx.autoplay = false;
    ctx.loop = false;
    // 尊重系统静音键；游戏内再提供独立开关。
    ctx.obeyMuteSwitch = true;
    ctx.volume = this.master;
    if (ctx.onError) {
      ctx.onError(function () {
        logger.warn('音效播放失败，已跳过');
      });
    }
    this.supported = true;
    return ctx;
  } catch (e) {
    this.supported = false;
    logger.warn('当前环境不支持 InnerAudioContext');
    return null;
  }
};

Audio.prototype._slot = function () {
  var now = clock.now();
  for (var i = 0; i < this.slots.length; i++) {
    if (!this.slots[i] || now >= this.slots[i].until) return this.slots[i];
  }
  if (this.slots.length < MAX_SLOTS) {
    var ctx = this._create();
    if (!ctx) return null;
    var slot = { ctx: ctx, until: 0 };
    this.slots.push(slot);
    return slot;
  }
  // 池满：抢最早空出来的那个，优先保证最新操作有声音。
  var best = null;
  for (var k = 0; k < this.slots.length; k++) {
    if (!best || this.slots[k].until < best.until) best = this.slots[k];
  }
  return best;
};

/**
 * 播放一个音效；未支持、关闭或同音效过密时静默返回 false。
 */
Audio.prototype.play = function (name) {
  if (!this.enabled || !FILES[name]) return false;
  var now = clock.now();
  if (this.lastAt[name] && now - this.lastAt[name] < MIN_GAP) return false;
  var slot = this._slot();
  if (!slot) return false;

  try {
    slot.ctx.stop();
    slot.ctx.src = FILES[name];
    slot.ctx.volume = this.master;
    slot.ctx.play();
    slot.until = now + (DURATION[name] || 0.3) + 0.08;
    this.lastAt[name] = now;
    return true;
  } catch (e) {
    logger.warn('音效播放失败：' + name);
    return false;
  }
};

Audio.prototype.stopAll = function () {
  for (var i = 0; i < this.slots.length; i++) {
    if (!this.slots[i] || !this.slots[i].ctx) continue;
    try { this.slots[i].ctx.stop(); } catch (e) { /* 已销毁或不可用 */ }
    this.slots[i].until = 0;
  }
};

Audio.prototype.setEnabled = function (on) {
  var next = on !== false;
  if (next === this.enabled) return this.enabled;
  this.enabled = next;
  if (!next) this.stopAll();
  return this.enabled;
};

Audio.prototype.setVolume = function (v) {
  this.master = Math.max(0, Math.min(1, v));
  for (var i = 0; i < this.slots.length; i++) {
    if (this.slots[i] && this.slots[i].ctx) {
      try { this.slots[i].ctx.volume = this.master; } catch (e) { /* 无音量属性 */ }
    }
  }
  return this.master;
};

Audio.prototype.destroy = function () {
  this.stopAll();
  for (var i = 0; i < this.slots.length; i++) {
    if (!this.slots[i] || !this.slots[i].ctx) continue;
    try { this.slots[i].ctx.destroy(); } catch (e) { /* 已销毁 */ }
  }
  this.slots = [];
};

module.exports = Audio;
