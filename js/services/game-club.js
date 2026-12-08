/**
 * 游戏圈业务层。
 *
 * - 入口只由首页在 available() 为真时绘制；支持缺失时直接隐藏；
 * - 用户第一次点击才创建 PageManager 并 load，成功后 show；
 * - 同一个 PageManager 复用，后续点击只 show，避免重复 load 触发 -7；
 * - 打开失败只回给调用方提示，不切场景、不发奖励、不影响玩法。
 */
var config = require('../data/config');
var platform = require('../platform/game-club');

function GameClub() {
  this._manager = null;
  this._loaded = false;
  this._busy = false;
}

GameClub.prototype.openlink = function () {
  return String(config.GAME_CLUB_OPENLINK || '').trim();
};

GameClub.prototype.available = function () {
  return !!(config.GAME_CLUB_ENABLED && this.openlink() && platform.supported());
};

GameClub.prototype.busy = function () {
  return this._busy;
};

/**
 * 打开游戏圈。返回 true 表示本次已发起打开流程；
 * 失败时 cb(false) 由界面提示，不抛错、不改变场景与存档。
 */
GameClub.prototype.open = function (cb) {
  cb = cb || function () {};
  if (this._busy) return false;
  if (!this.available()) {
    cb(false, 'unsupported');
    return false;
  }

  var self = this;
  this._busy = true;

  function done(ok, value) {
    self._busy = false;
    cb(ok, value);
  }

  // 已加载过：只显示，不重复 load
  if (this._manager && this._loaded) {
    if (platform.show(this._manager)) {
      done(true);
    } else {
      // 显示失败时丢弃缓存，下一次点击重新创建并加载
      this._manager = null;
      this._loaded = false;
      done(false, 'show');
    }
    return true;
  }

  var pageManager = this._manager || platform.create();
  if (!pageManager) {
    done(false, 'unsupported');
    return false;
  }
  this._manager = pageManager;

  platform.load(pageManager, this.openlink(), function (ok, value) {
    if (!ok) {
      // 加载失败不保留半成品实例，允许用户下一次重新尝试
      if (self._manager === pageManager) {
        self._manager = null;
        self._loaded = false;
      }
      done(false, value);
      return;
    }

    self._loaded = true;
    if (!platform.show(pageManager)) {
      self._manager = null;
      self._loaded = false;
      done(false, 'show');
      return;
    }
    done(true, value);
  });

  return true;
};

module.exports = GameClub;
