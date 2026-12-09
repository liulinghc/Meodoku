/**
 * 进度与货币。所有写操作都经过这里，保证统一标脏存档。
 */
var config = require('../data/config');
var clock = require('../core/clock');

function Progress(save) {
  this.save = save;
}

Progress.prototype.d = function () { return this.save.data; };

/* ---------------- 金币 ---------------- */

Progress.prototype.coins = function () { return this.d().coins; };

Progress.prototype.addCoins = function (n) {
  if (!n) return this.d().coins;
  this.d().coins = Math.max(0, this.d().coins + n);
  this.save.touch();
  return this.d().coins;
};

Progress.prototype.spendCoins = function (n) {
  if (this.d().coins < n) return false;
  this.d().coins -= n;
  this.save.touch();
  return true;
};

/* ---------------- 门票 ---------------- */

Progress.prototype.tickets = function () { return this.d().tickets; };

Progress.prototype.addTickets = function (n) {
  this.d().tickets = Math.max(0, this.d().tickets + (n || 0));
  this.save.touch();
  return this.d().tickets;
};

Progress.prototype.spendTicket = function () {
  if (this.d().tickets <= 0) return false;
  this.d().tickets--;
  this.save.touch();
  return true;
};

/* ---------------- 补签卡 ---------------- */

Progress.prototype.makeupCards = function () { return this.d().makeupCards; };

Progress.prototype.addMakeupCards = function (n) {
  this.d().makeupCards = Math.max(0, this.d().makeupCards + (n || 0));
  this.save.touch();
};

Progress.prototype.spendMakeupCard = function () {
  if (this.d().makeupCards <= 0) return false;
  this.d().makeupCards--;
  this.save.touch();
  return true;
};

/* ---------------- 猫爪碎片 ---------------- */

Progress.prototype.fragments = function () { return this.d().fragments; };

Progress.prototype.addFragments = function (n) {
  this.d().fragments = Math.max(0, this.d().fragments + (n || 0));
  this.save.touch();
};

Progress.prototype.spendFragments = function (n) {
  if (this.d().fragments < n) return false;
  this.d().fragments -= n;
  this.save.touch();
  return true;
};

/* ---------------- 猫与皮肤 ---------------- */

Progress.prototype.unlockedCats = function () { return this.d().collection.unlocked; };

Progress.prototype.isCatUnlocked = function (id) {
  return !!this.d().collection.unlocked[id];
};

Progress.prototype.equippedCatId = function () { return this.d().collection.equipped; };

Progress.prototype.setEquippedCat = function (id) {
  if (!this.d().collection.unlocked[id]) return false;
  if (this.d().collection.equipped === id) return true;
  this.d().collection.equipped = id;
  this.save.touch();
  return true;
};

Progress.prototype.ownedSkins = function () { return this.d().cosmetics.skins; };

Progress.prototype.currentSkin = function () { return this.d().cosmetics.current; };

Progress.prototype.setCurrentSkin = function (id) {
  if (!this.d().cosmetics.skins[id]) return false;
  if (this.d().cosmetics.current === id) return true;
  this.d().cosmetics.current = id;
  this.save.touch();
  return true;
};

/* ---------------- 关卡进度 ---------------- */

Progress.prototype.isUnlocked = function (index) {
  if (config.UNLOCK_ALL) return true;
  return index <= this.d().unlocked;
};

Progress.prototype.isCompleted = function (index) {
  return !!this.d().completed[index];
};

function chapterStart(chapter) {
  return (chapter - 1) * config.CHAPTER_SIZE + 1;
}

/** 某章是否 20/20 全部通关。第 1–2 章用于顺序引导，第 3 章起整章开放。 */
Progress.prototype.chapterCompleted = function (chapter) {
  var start = chapterStart(chapter);
  var end = start + config.CHAPTER_SIZE - 1;
  for (var i = start; i <= end; i++) {
    if (!this.d().completed[i]) return false;
  }
  return true;
};

/**
 * 结算页“下一关”的落点：
 * - 本章未完成时，取本章第一个已解锁且未通关的关；
 * - 本章 20/20 后，取下一章起点（解锁前沿已推进到下一章末尾）；
 * - 全部完成返回 0。
 */
Progress.prototype.nextPlayable = function (index) {
  var total = config.CHAPTER_SIZE * config.CHAPTER_COUNT;
  var chapter = Math.floor((index - 1) / config.CHAPTER_SIZE) + 1;
  var start = chapterStart(chapter);
  var end = Math.min(total, start + config.CHAPTER_SIZE - 1);
  if (!this.chapterCompleted(chapter)) {
    for (var i = start; i <= end; i++) {
      if (this.isUnlocked(i) && !this.isCompleted(i)) return i;
    }
    return 0;
  }
  var next = end + 1;
  return next <= total && this.isUnlocked(next) ? next : 0;
};

/** 已通关关卡的历史最高猫爪数；未通关返回 0 */
Progress.prototype.pawsOf = function (index) {
  var e = this.d().completed[index];
  return e ? e.paws || 0 : 0;
};

/* ---------------- 中断续玩 ---------------- */

function emptyResume() {
  return { index: 0, n: 0, cells: [], timeMs: 0, moves: 0, mistakes: 0, hintsUsed: 0 };
}

/** 返回指定关卡的续玩数据；没有或不是该关时返回 null */
Progress.prototype.getResume = function (index) {
  var r = this.d().resume;
  return r && r.index === index ? r : null;
};

Progress.prototype.saveResume = function (data) {
  this.d().resume = {
    index: data.index,
    n: data.n,
    cells: data.cells.slice(),
    timeMs: Math.max(0, Math.round(data.timeMs || 0)),
    moves: Math.max(0, data.moves || 0),
    mistakes: Math.max(0, data.mistakes || 0),
    hintsUsed: Math.max(0, data.hintsUsed || 0)
  };
  this.save.touch();
};

Progress.prototype.clearResume = function (index) {
  var r = this.d().resume;
  if (index && (!r || r.index !== index)) return;
  if (!r || (!r.index && !r.cells.length)) return;
  this.d().resume = emptyResume();
  this.save.touch();
};

Progress.prototype.completedCount = function () {
  var c = this.d().completed;
  var n = 0;
  for (var k in c) if (c.hasOwnProperty(k)) n++;
  return n;
};

Progress.prototype.setLastLevel = function (index) {
  if (this.d().lastLevel === index) return;
  this.d().lastLevel = index;
  this.save.touch();
};

/**
 * 记录通关并结算。
 * info: { timeMs, paws }，缺省时按 1 爪、无用时（兼容旧调用/演示入口）。
 * 返回本次结算结果，供结算页展示。
 */
Progress.prototype.completeLevel = function (index, info) {
  info = info || {};
  var d = this.d();
  var prev = d.completed[index];
  var firstClear = !prev;

  var timeMs = Math.max(0, Math.round(info.timeMs || 0));
  var paws = Math.min(3, Math.max(1, info.paws || 1));

  var entry = prev || { at: clock.now(), tries: 0, paws: 1, bestTimeMs: 0 };
  entry.tries = (entry.tries || 0) + 1;

  var prevBest = entry.bestTimeMs || 0;
  var isNewBest = timeMs > 0 && (!prevBest || timeMs < prevBest);
  if (isNewBest) entry.bestTimeMs = timeMs;
  if (paws > (entry.paws || 0)) entry.paws = paws;
  d.completed[index] = entry;

  // 第 1–40 关顺序解锁；第 40 关完成第 2 章后整章开放第 3 章。
  // 第 3 章起整章开放，只有 20/20 通关才把前沿推进到下一章末尾。
  var total = config.CHAPTER_SIZE * config.CHAPTER_COUNT;
  if (index <= 2 * config.CHAPTER_SIZE) {
    if (index < 2 * config.CHAPTER_SIZE) {
      if (d.unlocked < index + 1) d.unlocked = index + 1;
    } else if (this.chapterCompleted(2)) {
      d.unlocked = Math.max(d.unlocked, 3 * config.CHAPTER_SIZE);
    }
  } else {
    var chapter = Math.floor((index - 1) / config.CHAPTER_SIZE) + 1;
    if (this.chapterCompleted(chapter)) {
      var nextEnd = (chapter + 1) * config.CHAPTER_SIZE;
      if (nextEnd > total) nextEnd = total + 1;
      d.unlocked = Math.max(d.unlocked, nextEnd);
    }
  }

  var reward = 0;
  if (firstClear) {
    reward = config.LEVEL_COINS;
    if (paws === 3) reward += Math.round(config.LEVEL_COINS * config.LEVEL_PERFECT_BONUS);
    d.coins += reward;
  }
  if (timeMs > 0) d.stats.playedMs += timeMs;
  if (d.resume && d.resume.index === index) d.resume = emptyResume();

  this.save.touch();
  return {
    firstClear: firstClear,
    coins: reward,
    isNewBest: isNewBest,
    bestTimeMs: entry.bestTimeMs,
    paws: entry.paws
  };
};

/* ---------------- 新手规则卡 ---------------- */

Progress.prototype.coachSeen = function (id) {
  return !!this.d().coachSeen[id];
};

Progress.prototype.markCoachSeen = function (id) {
  if (!id || this.d().coachSeen[id]) return;
  this.d().coachSeen[id] = true;
  this.save.touch();
};

/* ---------------- 首次付费排除说明 ---------------- */

Progress.prototype.excludePaidSeen = function () {
  return !!this.d().excludePaidSeen;
};

Progress.prototype.markExcludePaidSeen = function () {
  if (this.d().excludePaidSeen) return;
  this.d().excludePaidSeen = true;
  this.save.touch();
};

/* ---------------- 统计 ---------------- */

Progress.prototype.addCatsPlaced = function (n) {
  this.d().stats.catsPlaced += n || 1;
  this.save.touch();
};

Progress.prototype.catsPlaced = function () {
  return this.d().stats.catsPlaced;
};

Progress.prototype.addErases = function (n) {
  this.d().stats.erases += n || 1;
  this.save.touch();
};

Progress.prototype.addUndos = function (n) {
  this.d().stats.undos += n || 1;
  this.save.touch();
};

Progress.prototype.addHints = function (n) {
  this.d().stats.hintsUsed += n || 1;
  this.save.touch();
};

module.exports = Progress;
