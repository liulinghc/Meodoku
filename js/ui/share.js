/**
 * 分享编排：把各页面的分享上下文变成真实可用的微信转发 / 海报。
 *
 * 职责边界：
 * - 平台能力（wx.*）只在 platform/share.js；
 * - 卡片绘制只在 ui/share-card.js；
 * - 本文件负责标题、深链 query、缓存、网络预检与启动参数路由。
 *
 * 分享不设奖励、不读答案、不绕过 progress.isUnlocked；
 * 深链只打开地图/每日/图鉴等可达页面，不直接开局。
 */
var copy = require('../data/copy');
var config = require('../data/config');
var format = require('../core/format');
var levels = require('../services/levels');
var platform = require('../platform/share');
var shareCard = require('./share-card');

var CACHE_LIMIT = 6;
var HANDLED_KINDS = { level: 1, chapter: 1, daily: 1, album: 1 };

function dateLabel(dateKey) {
  var p = String(dateKey || '').split('-');
  if (p.length !== 3) return String(dateKey || '');
  return format(copy.shareDateTitle, parseInt(p[1], 10), parseInt(p[2], 10));
}

function parseQuery(q) {
  if (!q) return {};
  if (typeof q === 'object') return q;
  var out = {};
  var parts = String(q).split('&');
  for (var i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    var eq = parts[i].indexOf('=');
    var k = eq < 0 ? parts[i] : parts[i].slice(0, eq);
    var v = eq < 0 ? '' : parts[i].slice(eq + 1);
    try { k = decodeURIComponent(k); v = decodeURIComponent(v); } catch (e) { /* 保持原值 */ }
    out[k] = v;
  }
  return out;
}

function Share(app) {
  this.app = app;
  this._cache = {};
  this._order = [];
  this._seen = {};
}

/** 右上角菜单转发使用的同步参数（图片仅复用已生成过的卡片） */
Share.prototype.menuPayload = function (kind) {
  var ctx = this.contextOfTop() || this.defaultContext();
  var payload = {
    title: ctx.title || copy.shareDefaultTitle,
    query: ctx.query || 'f=share&t=home'
  };
  if (kind !== 'timeline') {
    var path = this._cache[this._key(ctx) + ':friend'];
    if (path) payload.imageUrl = path;
  }
  return payload;
};

Share.prototype.bindMenu = function () {
  var self = this;
  platform.bindMenu(function (kind) {
    return self.menuPayload(kind);
  });
};

/** 当前栈顶页面的分享上下文；没有则返回 null */
Share.prototype.contextOfTop = function () {
  var top = this.app.sm && this.app.sm.top();
  if (top && typeof top.shareContext === 'function') {
    try {
      return top.shareContext() || null;
    } catch (e) {
      return null;
    }
  }
  return null;
};

Share.prototype.defaultContext = function () {
  var cat = this.app.collection ? this.app.collection.equippedCat() : null;
  return {
    kind: 'default',
    title: copy.shareDefaultTitle,
    query: 'f=share&t=home',
    key: 'default:' + (cat ? cat.id : ''),
    data: { cat: cat }
  };
};

/** 结算页：每日 / 章节完成 / 普通关卡三种卡片 */
Share.prototype.resultContext = function (info) {
  info = info || {};
  var cat = this.app.collection.equippedCat();

  if (info.daily) {
    var dailyLevel = this.app.daily.level(info.dailyDate);
    return {
      kind: 'daily',
      title: format(copy.shareDailyTitle, dateLabel(info.dailyDate), info.streak || 0),
      query: 'f=share&t=daily',
      key: 'daily:' + info.dailyDate + ':' + (info.timeMs || 0) + ':' +
        (info.moves || 0) + ':' + (cat ? cat.id : ''),
      data: {
        date: info.dailyDate,
        n: info.n,
        tier: dailyLevel ? dailyLevel.tier : 0,
        timeMs: info.timeMs,
        moves: info.moves,
        paws: info.paws,
        streak: info.streak || 0,
        bestStreak: info.bestStreak || 0,
        totalDays: info.dailyTotal || 0,
        cat: cat
      }
    };
  }

  var index = info.levelIndex || 0;
  var chapter = levels.chapterOf(index);
  var level = levels.get(index);
  var paws = info.paws || 1;

  if (index > 0 && index % config.CHAPTER_SIZE === 0) {
    var range = levels.chapterRange(chapter);
    return {
      kind: 'chapter',
      title: format(copy.shareChapterTitle, chapter),
      query: 'f=share&t=map&c=' + chapter,
      key: 'chapter:' + chapter + ':' + index + ':' + (info.timeMs || 0) + ':' +
        (info.moves || 0) + ':' + (cat ? cat.id : ''),
      data: {
        chapter: chapter,
        chapterStart: range.start,
        chapterEnd: range.end,
        levelIndex: index,
        n: info.n,
        tier: level ? level.tier : 0,
        timeMs: info.timeMs,
        moves: info.moves,
        paws: paws,
        cat: cat
      }
    };
  }

  return {
    kind: 'level',
    title: format(copy.shareLevelTitle, index, format.duration(info.timeMs)),
    query: 'f=share&t=map&c=' + (chapter || 1),
    key: 'level:' + index + ':' + (info.timeMs || 0) + ':' +
      (info.moves || 0) + ':' + (cat ? cat.id : ''),
    data: {
      levelIndex: index,
      chapter: chapter,
      n: info.n,
      tier: level ? level.tier : 0,
      timeMs: info.timeMs,
      moves: info.moves,
      paws: paws,
      cat: cat
    }
  };
};

/** 每日挑战页：未通关时也能分享“今日谜题” */
Share.prototype.dailyContext = function (status) {
  status = status || this.app.daily.status();
  var lv = status.level;
  var cat = this.app.collection.equippedCat();
  return {
    kind: 'daily',
    title: status.cleared
      ? format(copy.shareDailyTitle, dateLabel(status.date), status.streak || 0)
      : copy.shareDailyOpenTitle,
    query: 'f=share&t=daily',
    key: 'daily-page:' + status.date + ':' + (status.cleared ? 1 : 0) + ':' +
      (cat ? cat.id : ''),
    data: {
      date: status.date,
      n: lv ? lv.n : 0,
      tier: lv ? lv.tier : 0,
      streak: status.streak || 0,
      bestStreak: status.bestStreak || 0,
      totalDays: status.total || 0,
      cleared: !!status.cleared,
      cat: cat
    }
  };
};

/** 图鉴详情：只分享已解锁的猫，锁定猫返回 null */
Share.prototype.albumContext = function (cat) {
  if (!cat || !this.app.collection || !this.app.collection.isUnlocked(cat.id)) return null;
  return {
    kind: 'album',
    title: format(copy.shareAlbumTitle, cat.name),
    query: 'f=share&t=album&c=' + encodeURIComponent(cat.id),
    key: 'album:' + cat.id + ':' + this.app.collection.count(),
    data: { cat: cat }
  };
};

Share.prototype._key = function (ctx) {
  if (ctx.key) return ctx.key;
  return ctx.kind + ':' + ctx.query;
};

Share.prototype._remember = function (key, path) {
  if (!path) return;
  if (!this._cache[key]) this._order.push(key);
  this._cache[key] = path;
  while (this._order.length > CACHE_LIMIT) {
    var old = this._order.shift();
    delete this._cache[old];
  }
};

Share.prototype._withCard = function (context, type, cb) {
  var self = this;
  var cacheKey = this._key(context) + ':' + type;
  if (this._cache[cacheKey]) {
    cb(this._cache[cacheKey]);
    return;
  }
  shareCard.generate(this.app, context, type, function (path) {
    if (path) self._remember(cacheKey, path);
    cb(path);
  });
};

/** 主动转发给好友；先做网络预检，避免断网时打开选人面板后才失败 */
Share.prototype.sendFriend = function (context, cb) {
  cb = cb || function () {};
  var self = this;
  if (!platform.available()) {
    cb('unsupported');
    return;
  }
  platform.getNetworkType(function (type) {
    if (type === 'none') {
      cb('offline');
      return;
    }
    self._withCard(context, 'friend', function (path) {
      var payload = {
        title: context.title || copy.shareDefaultTitle,
        query: context.query || 'f=share&t=home'
      };
      if (path) payload.imageUrl = path;
      cb(platform.shareAppMessage(payload) ? null : 'unsupported');
    });
  });
};

Share.prototype.friendAvailable = function () {
  return platform.available();
};

/** 海报模式：优先系统图片分享弹窗（可分享+保存），否则退回保存到相册 */
Share.prototype.posterMode = function () {
  if (platform.posterMenuAvailable()) return 'menu';
  if (platform.albumSaveAvailable()) return 'save';
  return '';
};

Share.prototype.sendPoster = function (context, cb) {
  cb = cb || function () {};
  var self = this;
  var mode = this.posterMode();
  if (!mode) {
    cb('unsupported');
    return;
  }
  this._withCard(context, 'poster', function (path) {
    if (!path) {
      cb('generate');
      return;
    }
    if (mode === 'menu') {
      platform.showShareImageMenu(path, function (code) {
        cb(code || null, 'menu');
      });
      return;
    }
    platform.saveImageToPhotosAlbum(path, function (code) {
      cb(code || null, 'saved');
    });
  });
};

Share.prototype.open = function (context) {
  if (!context) return false;
  if (!platform.available() && !this.posterMode()) {
    this.app.toast.show(copy.shareUnsupported);
    return false;
  }
  if (this.app.sm.top() && this.app.sm.top().sceneName === 'share') return false;
  this.app.sm.push('share', { context: context });
  return true;
};

Share.prototype.openForResult = function (info) {
  return this.open(this.resultContext(info));
};

/**
 * 处理从分享卡进入的启动参数。
 * 只支持 t=daily / map / album；地图章节必须已解锁，
 * 锁定章节退回当前章节并提示，绝不直接开局或越关。
 */
Share.prototype._route = function (rawQuery, isCold) {
  var q = parseQuery(rawQuery);
  if (q.f !== 'share') return false;

  var sig = typeof rawQuery === 'string' ? rawQuery : JSON.stringify(rawQuery);
  if (this._seen[sig]) return false;
  this._seen[sig] = true;

  if (isCold && !this.app.save.data.guideSeen) return false;
  var sm = this.app.sm;
  var top = sm.top();
  if (top && top.sceneName === 'guide') return false;
  if (top && top.sceneName === 'share') {
    sm.pop();
    top = sm.top();
  }

  var t = q.t;
  if (t === 'daily') {
    if (top && top.sceneName === 'daily') return false;
    sm.push('daily');
    return true;
  }

  if (t === 'map') {
    var chapter = parseInt(q.c, 10);
    var maxChapter = levels.chapterCount();
    if (!(chapter >= 1 && chapter <= maxChapter)) return false;
    var start = levels.chapterRange(chapter).start;
    var unlocked = this.app.progress.isUnlocked(start);
    if (top && top.sceneName === 'levelmap') sm.pop();
    sm.push('levelmap', unlocked ? { chapter: chapter } : {});
    if (!unlocked) this.app.toast.show(copy.shareLockedChapter);
    return true;
  }

  if (t === 'album') {
    var catId = q.c || '';
    var cats = require('../data/cats');
    var canOpen = cats.has(catId) && this.app.collection.isUnlocked(catId);
    if (top && top.sceneName === 'album') sm.pop();
    sm.push('album', canOpen ? { catId: catId } : {});
    return true;
  }

  return false;
};

/** 冷启动：App 场景栈就绪后调用一次 */
Share.prototype.handleLaunch = function () {
  var opt = platform.launchOptions();
  return this._route(opt && opt.query, true);
};

/** 热启动（wx.onShow）：处理从分享卡返回/新开的数据 */
Share.prototype.handleShow = function (options) {
  return this._route(options && options.query, false);
};

module.exports = Share;
module.exports.parseQuery = parseQuery;
module.exports.dateLabel = dateLabel;
module.exports.HANDLED_KINDS = HANDLED_KINDS;
