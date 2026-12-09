/**
 * 无尽模式业务层。
 *
 * - 第 2 章 20/20 通关后解锁；两套模式共用同一份每日题序。
 * - 限时：每层独立倒计时，误放扣时，时间耗尽结束。
 * - 悠闲：不限时，误放达到上限结束。
 * - 只记录本机最佳与今日最佳；今日最佳在玩家开启好友排行后上传托管数据。
 * - 金币按层发放，按自然日封顶；不接广告、不发碎片、不写主线进度。
 */
var config = require('../data/config');
var clock = require('../core/clock');
var date = require('../core/date');
var levels = require('./levels');

var MODES = { timed: true, casual: true };
var POOL_FROM = config.ENDLESS_UNLOCK_CLEARS;

function todayKey() {
  return date.key(clock.now());
}

function emptyRecord() {
  return { date: '', floors: 0, timeMs: 0 };
}

function copyRecord(r) {
  return { date: r.date || '', floors: r.floors || 0, timeMs: r.timeMs || 0 };
}

function better(a, b) {
  if (!b || !b.floors) return a.floors > 0;
  if (a.floors !== b.floors) return a.floors > b.floors;
  if (a.floors <= 0) return false;
  if (!b.timeMs) return a.timeMs > 0;
  if (!a.timeMs) return false;
  return a.timeMs < b.timeMs;
}

/** FNV-1a + mulberry32：同一本地日期在所有设备上产生同一题序 */
function seedOf(str) {
  var h = 2166136261;
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rngOf(seed) {
  var a = seed >>> 0;
  return function () {
    a += 0x6D2B79F5;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  var out = list.slice();
  for (var i = out.length - 1; i > 0; i--) {
    var j = Math.floor(rng() * (i + 1));
    var tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function Endless(progress) {
  this.progress = progress;
  this.save = progress.save;
  this._poolDate = '';
  this._pool = null;
}

Endless.prototype.d = function () {
  return this.save.data.endless;
};

Endless.prototype.unlocked = function () {
  return this.progress.chapterCompleted(2) ||
    this.progress.completedCount() >= config.ENDLESS_UNLOCK_CLEARS;
};

Endless.prototype.mode = function () {
  var m = this.d().mode;
  return MODES[m] ? m : 'timed';
};

Endless.prototype.setMode = function (mode) {
  if (!MODES[mode] || this.d().mode === mode) return this.mode();
  this.d().mode = mode;
  this.save.touch();
  return mode;
};

Endless.prototype._modeData = function (mode) {
  return this.d()[mode === 'casual' ? 'casual' : 'timed'];
};

/** 本机历史最佳 */
Endless.prototype.best = function (mode) {
  return copyRecord(this._modeData(mode || this.mode()).best);
};

/** 今日最佳；跨零点自动视为空记录 */
Endless.prototype.today = function (mode) {
  var rec = this._modeData(mode || this.mode()).today;
  if (rec.date !== todayKey()) return emptyRecord();
  return copyRecord(rec);
};

/** 今日是否存在可上传的成绩（至少通 1 层且日期匹配） */
Endless.prototype.todayValue = function (mode) {
  var rec = this.today(mode);
  return rec.floors > 0 ? rec : null;
};

/**
 * 记录一局成绩。每通一层也可调用一次，保证进程被杀时本机最佳不丢；
 * 只有真正的最后一次调用会进入结算页，好友榜上传由结算页触发。
 */
Endless.prototype.recordRun = function (mode, floors, timeMs) {
  var m = mode === 'casual' ? 'casual' : 'timed';
  floors = Math.max(0, Math.floor(floors || 0));
  timeMs = Math.max(0, Math.round(timeMs || 0));
  if (floors <= 0) {
    return { newBest: false, newToday: false, best: this.best(m), today: this.today(m) };
  }

  var data = this._modeData(m);
  var today = todayKey();
  var newToday = false;
  var newBest = false;

  var incoming = { date: today, floors: floors, timeMs: timeMs };
  if (data.today.date !== today || better(incoming, data.today)) {
    data.today = incoming;
    newToday = true;
  }
  if (better(incoming, data.best)) {
    data.best = incoming;
    newBest = true;
  }
  if (newToday || newBest) this.save.touch();
  return {
    newBest: newBest,
    newToday: newToday,
    best: copyRecord(data.best),
    today: copyRecord(data.today)
  };
};

/** 通关一层的金币；当天累计达到上限后返回 0 */
Endless.prototype.awardFloor = function () {
  var d = this.d();
  var today = todayKey();
  if (d.rewardDate !== today) {
    d.rewardDate = today;
    d.rewardCoins = 0;
  }
  var remain = Math.max(0, config.ENDLESS_DAILY_COIN_CAP - d.rewardCoins);
  var amount = Math.min(config.ENDLESS_COINS_PER_FLOOR, remain);
  if (amount > 0) {
    d.rewardCoins += amount;
    this.progress.addCoins(amount);
    this.save.touch();
  }
  return amount;
};

Endless.prototype.secondsFor = function (n) {
  return config.ENDLESS_FLOOR_SECONDS[n] || 120;
};

/** 0-based 层号对应的盘面尺寸：6→7→8→9，之后维持 9×9 */
Endless.prototype.sizeForFloor = function (floor) {
  if (floor < 8) return 6;
  if (floor < 20) return 7;
  if (floor < 35) return 8;
  return 9;
};

Endless.prototype._ensurePool = function () {
  var today = todayKey();
  if (this._pool && this._poolDate === today) return this._pool;

  var bySize = { 6: [], 7: [], 8: [], 9: [] };
  for (var i = 0; i < levels.all.length; i++) {
    var lv = levels.all[i];
    if (lv.index <= POOL_FROM) continue;
    if (!bySize[lv.n]) continue;
    bySize[lv.n].push(lv);
  }
  var rng = rngOf(seedOf('md-endless:' + today));
  var pool = {};
  for (var n = 6; n <= 9; n++) pool[n] = shuffle(bySize[n], rng);
  this._pool = pool;
  this._poolDate = today;
  return pool;
};

/**
 * 每日题序：前 8 层 6×6、9–20 层 7×7、21–35 层 8×8，之后 9×9。
 * 同尺寸题目在当天内不重复；超出池子后从头循环（仅超长局会触发）。
 */
Endless.prototype.levelAt = function (floor) {
  floor = Math.max(0, Math.floor(floor || 0));
  var n = this.sizeForFloor(floor);
  var list = this._ensurePool()[n];
  if (!list || !list.length) {
    var fallback = levels.get(config.ENDLESS_UNLOCK_CLEARS + 1);
    return fallback;
  }
  var used;
  if (n === 6) used = floor;
  else if (n === 7) used = floor - 8;
  else if (n === 8) used = floor - 20;
  else used = floor - 35;
  return list[used % list.length];
};

Endless.prototype.poolSize = function () {
  var p = this._ensurePool();
  return p[6].length + p[7].length + p[8].length + p[9].length;
};

module.exports = Endless;
