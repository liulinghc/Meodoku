/**
 * 好友排行榜业务层。
 *
 * 规则：
 * - 默认关闭；只有用户主动开启并授权 scope.WxFriendInteraction 后才上传。
 * - 今日榜只上传当天首次通关的用时与猫爪；主线榜只上传首次通关数。
 * - 无尽双榜只上传当天最佳层数与用时；日期不匹配的记录不上传。
 * - 四个托管 key（今日/主线/限时无尽/悠闲无尽），不占用存档 schema。
 * - 关闭/删除只删除微信托管成绩，不重置任何本地进度。
 * - 排行榜不设奖励，不上报任何昵称、头像或本地存档内容。
 */
var config = require('../data/config');
var clock = require('../core/clock');
var settings = require('./settings');
var platform = require('../platform/leaderboard');
var levels = require('./levels');

var KEYS = [
  config.LEADERBOARD_KEY_DAILY,
  config.LEADERBOARD_KEY_MAIN,
  config.LEADERBOARD_KEY_ENDLESS_TIMED,
  config.LEADERBOARD_KEY_ENDLESS_CASUAL
];

function Leaderboard(progress, daily, endless) {
  this.progress = progress;
  this.daily = daily;
  this.endless = endless || null;
  this.save = progress.save;
  // 托管数据操作串行执行：避免“关闭删除”与在途上传竞态，
  // 防止用户关闭后旧请求又把成绩写回去
  this._ops = [];
  this._running = false;
}

Leaderboard.prototype._enqueue = function (fn) {
  this._ops.push(fn);
  if (this._running) return;
  this._running = true;
  var self = this;
  function next() {
    var op = self._ops.shift();
    if (!op) {
      self._running = false;
      return;
    }
    op(next);
  }
  next();
};

/** 上传前再确认一次开关：排队期间被关闭的请求直接作废 */
Leaderboard.prototype._write = function (items, cb) {
  var self = this;
  this._enqueue(function (next) {
    if (!self.enabled()) {
      cb(false);
      next();
      return;
    }
    platform.setScores(items, function (ok) {
      cb(ok);
      next();
    });
  });
};

Leaderboard.prototype.keys = function () {
  return KEYS.slice();
};

Leaderboard.prototype.supported = function () {
  return platform.supported();
};

Leaderboard.prototype.optIn = function () {
  return !!settings.get(this.save, 'leaderboardOptIn');
};

Leaderboard.prototype.enabled = function () {
  return this.optIn() && this.supported();
};

Leaderboard.prototype.pendingDelete = function () {
  return !!settings.get(this.save, 'leaderboardPendingDelete');
};

Leaderboard.prototype.authState = function (cb) {
  platform.authState(cb);
};

Leaderboard.prototype.authorize = function (cb) {
  platform.authorize(cb);
};

Leaderboard.prototype.openSetting = function (cb) {
  platform.openSetting(cb);
};

Leaderboard.prototype.network = function (cb) {
  platform.network(cb);
};

Leaderboard.prototype.prepareCanvas = function (w, h, dpr) {
  return platform.prepareShared(w, h, dpr);
};

Leaderboard.prototype.canvas = function () {
  return platform.sharedCanvas();
};

Leaderboard.prototype.post = function (msg) {
  return platform.postMessage(msg);
};

function clampPaws(v) {
  v = Math.floor(v || 1);
  return Math.max(1, Math.min(3, v));
}

Leaderboard.prototype.dailyValue = function (dateKey) {
  var hist = this.daily.d().daily.history;
  var rec = hist && hist[dateKey];
  if (!rec) return null;
  var timeMs = Math.max(0, Math.round(rec.timeMs || 0));
  return JSON.stringify({
    wxgame: {
      // 标准字段保留；今日榜以自定义 timeMs 为准（越小越好）
      score: Math.round(timeMs / 1000),
      update_time: Math.floor(clock.now() / 1000)
    },
    timeMs: timeMs,
    date: dateKey,
    paws: clampPaws(rec.paws),
    v: 1
  });
};

Leaderboard.prototype.mainValue = function () {
  var cleared = this.progress.completedCount();
  var total = levels.total();
  return JSON.stringify({
    wxgame: {
      score: cleared,
      update_time: Math.floor(clock.now() / 1000)
    },
    cleared: cleared,
    total: total,
    v: 1
  });
};

/** 无尽成绩值：只取当天记录，跨零点后不补传昨天的成绩 */
Leaderboard.prototype.endlessValue = function (mode) {
  if (!this.endless) return null;
  var rec = this.endless.todayValue(mode);
  if (!rec) return null;
  return JSON.stringify({
    wxgame: {
      score: rec.floors,
      update_time: Math.floor(clock.now() / 1000)
    },
    floors: rec.floors,
    timeMs: rec.timeMs,
    date: rec.date,
    mode: mode === 'casual' ? 'casual' : 'timed',
    v: 1
  });
};

/** 开启时清掉待删除标记，避免旧的删除重试把新成绩删掉 */
Leaderboard.prototype.enable = function () {
  settings.set(this.save, 'leaderboardOptIn', true);
  settings.set(this.save, 'leaderboardPendingDelete', false);
};

/** 关闭：先停用，再尽力删除托管成绩；失败则留待下次重试 */
Leaderboard.prototype.disable = function (cb) {
  cb = cb || function () {};
  settings.set(this.save, 'leaderboardOptIn', false);
  settings.set(this.save, 'leaderboardPendingDelete', true);
  this.remove(cb);
};

Leaderboard.prototype.remove = function (cb) {
  cb = cb || function () {};
  var self = this;
  this._enqueue(function (next) {
    platform.removeScores(KEYS, function (ok) {
      if (ok) settings.set(self.save, 'leaderboardPendingDelete', false);
      cb(ok);
      next();
    });
  });
};

/**
 * 首次通关上报。只在用户已开启且 API 可用时调用；
 * 失败静默，下一次进入排行页/切回前台会整体补传。
 */
Leaderboard.prototype.submitDaily = function (dateKey, cb) {
  cb = cb || function () {};
  if (!this.enabled()) { cb(false); return false; }
  if (!dateKey || dateKey !== this.daily.todayKey()) { cb(false); return false; }
  var value = this.dailyValue(dateKey);
  if (!value) { cb(false); return false; }
  this._write([{ key: config.LEADERBOARD_KEY_DAILY, value: value }], cb);
  return true;
};

Leaderboard.prototype.submitMain = function (cb) {
  cb = cb || function () {};
  if (!this.enabled()) { cb(false); return false; }
  this._write([{
    key: config.LEADERBOARD_KEY_MAIN,
    value: this.mainValue()
  }], cb);
  return true;
};

/** 无尽挑战结束上报当天最佳；未开启或当天无成绩时静默跳过 */
Leaderboard.prototype.submitEndless = function (mode, cb) {
  cb = cb || function () {};
  if (!this.enabled()) { cb(false); return false; }
  var value = this.endlessValue(mode);
  if (!value) { cb(false); return false; }
  var key = mode === 'casual' ?
    config.LEADERBOARD_KEY_ENDLESS_CASUAL : config.LEADERBOARD_KEY_ENDLESS_TIMED;
  this._write([{ key: key, value: value }], cb);
  return true;
};

/** 补传当前全部成绩；只有当天真实有记录的项目才会上传 */
Leaderboard.prototype.syncAll = function (cb) {
  cb = cb || function () {};
  if (!this.enabled()) { cb(false); return false; }

  var items = [{
    key: config.LEADERBOARD_KEY_MAIN,
    value: this.mainValue()
  }];
  var today = this.daily.todayKey();
  var dailyValue = this.dailyValue(today);
  if (dailyValue) {
    items.push({ key: config.LEADERBOARD_KEY_DAILY, value: dailyValue });
  }
  var timed = this.endlessValue('timed');
  if (timed) {
    items.push({ key: config.LEADERBOARD_KEY_ENDLESS_TIMED, value: timed });
  }
  var casual = this.endlessValue('casual');
  if (casual) {
    items.push({ key: config.LEADERBOARD_KEY_ENDLESS_CASUAL, value: casual });
  }
  this._write(items, cb);
  return true;
};

Leaderboard.prototype.retryPending = function () {
  if (!this.pendingDelete()) return;
  this.remove(function () {});
};

/** 切回前台：优先补删，其次补传；都只在用户已开启/有待办时发生 */
Leaderboard.prototype.onShow = function () {
  if (this.pendingDelete()) {
    this.retryPending();
    return;
  }
  if (this.enabled()) this.syncAll(function () {});
};

module.exports = Leaderboard;
