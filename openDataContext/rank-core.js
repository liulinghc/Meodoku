/**
 * 好友排行纯逻辑（开放数据域与 Node 冒烟测试共用）。
 *
 * 边界：
 * - 不依赖 wx、绘制或主域任何模块；开放数据域不能 require 主域代码。
 * - 只解析微信托管数据（KVDataList），不读写本地存档。
 * - 今日榜只认与请求日期相同的记录；主线榜认首次通关数。
 * - 无尽双榜只认当天记录：层数多者靠前，同层数用时短者靠前。
 * - 名次为并列名次：今日榜同用时同爪数并列，主线榜同通关数并列，
 *   无尽同层数同用时并列。
 */

var DAILY_KEY = 'md_daily_v1';
var MAIN_KEY = 'md_main_v1';
var ENDLESS_TIMED_KEY = 'md_endless_time_v1';
var ENDLESS_CASUAL_KEY = 'md_endless_casual_v1';
var DAY_MS = 24 * 3600 * 1000;
var ENDLESS_MAX_MS = 7 * DAY_MS;

function isEndless(board) {
  return board === 'endlessTimed' || board === 'endlessCasual';
}

function toInt(v) {
  if (typeof v !== 'number' || !isFinite(v)) return null;
  return Math.floor(v);
}

function toStr(v) {
  return typeof v === 'string' ? v : '';
}

function decode(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  try {
    var out = JSON.parse(raw);
    return out && typeof out === 'object' ? out : null;
  } catch (e) {
    return null;
  }
}

/** KVDataList → { key: value }；值保持原始字符串 */
function kvMap(list) {
  var out = {};
  if (!list || !list.length) return out;
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || typeof item.key !== 'string') continue;
    out[item.key] = item.value;
  }
  return out;
}

function parseDaily(raw, today) {
  var o = decode(raw);
  if (!o || o.date !== today) return null;
  var timeMs = toInt(o.timeMs);
  if (timeMs === null || timeMs < 0 || timeMs > DAY_MS) return null;
  var paws = toInt(o.paws);
  if (paws === null) paws = 1;
  paws = Math.max(1, Math.min(3, paws));
  return { timeMs: timeMs, paws: paws };
}

function parseMain(raw) {
  var o = decode(raw);
  if (!o) return null;
  var cleared = toInt(o.cleared);
  if (cleared === null || cleared < 0) return null;
  return { cleared: cleared };
}

function parseEndless(raw, today) {
  var o = decode(raw);
  if (!o || o.date !== today) return null;
  var floors = toInt(o.floors);
  if (floors === null || floors < 1 || floors > 9999) return null;
  var timeMs = toInt(o.timeMs);
  if (timeMs === null || timeMs < 0 || timeMs > ENDLESS_MAX_MS) return null;
  return { floors: floors, timeMs: timeMs };
}

/**
 * 好友托管数据 → 统一条目。
 * 官方 UserGameData 字段为 avatarUrl/nickname/openid/KVDataList；
 * 文档偶有 openId/nickName 写法，这里两种都兼容。
 */
function parseUser(user, today) {
  if (!user) return null;
  var openId = toStr(user.openid || user.openId);
  if (!openId) return null;
  var map = kvMap(user.KVDataList || user.kvDataList || []);
  return {
    openId: openId,
    nickname: toStr(user.nickname || user.nickName).slice(0, 20),
    avatarUrl: toStr(user.avatarUrl),
    daily: parseDaily(map[DAILY_KEY], today),
    main: parseMain(map[MAIN_KEY]),
    endlessTimed: parseEndless(map[ENDLESS_TIMED_KEY], today),
    endlessCasual: parseEndless(map[ENDLESS_CASUAL_KEY], today),
    isSelf: false
  };
}

/**
 * 合并好友榜与自己的托管数据。
 * - 自己可能出现在好友列表里；以自己 getUserCloudStorage 的数据为准。
 * - 好友列表里没有自己时补一条自己，保证“我”始终可见。
 */
function buildBoard(friends, selfKV, selfInfo, today) {
  var selfId = selfInfo ? toStr(selfInfo.openId || selfInfo.openid) : '';
  var list = [];
  var byId = {};

  if (friends && friends.length) {
    for (var i = 0; i < friends.length; i++) {
      var entry = parseUser(friends[i], today);
      if (!entry || byId[entry.openId]) continue;
      byId[entry.openId] = entry;
      list.push(entry);
    }
  }

  var self = selfId ? byId[selfId] : null;
  if (!self) {
    self = {
      openId: selfId || '__self__',
      nickname: '',
      avatarUrl: '',
      daily: null,
      main: null,
      endlessTimed: null,
      endlessCasual: null,
      isSelf: true
    };
    if (byId[self.openId]) self = byId[self.openId];
    else {
      byId[self.openId] = self;
      list.push(self);
    }
  }

  if (selfInfo) {
    self.nickname = toStr(selfInfo.nickName || selfInfo.nickname).slice(0, 20);
    self.avatarUrl = toStr(selfInfo.avatarUrl);
  }

  // 自己的托管数据未取到（API 缺失/请求失败）时，保留好友列表里可能存在的
  // 自己成绩，避免把已经拿到的分数误清空；成功返回空列表仍按“无成绩”处理
  if (selfKV) {
    var own = kvMap(selfKV.KVDataList || selfKV.kvDataList);
    self.daily = parseDaily(own[DAILY_KEY], today);
    self.main = parseMain(own[MAIN_KEY]);
    self.endlessTimed = parseEndless(own[ENDLESS_TIMED_KEY], today);
    self.endlessCasual = parseEndless(own[ENDLESS_CASUAL_KEY], today);
  }

  for (var j = 0; j < list.length; j++) {
    list[j].isSelf = selfId ? list[j].openId === selfId : list[j].isSelf;
  }
  self.isSelf = true;

  return { list: list, self: self };
}

function scoreOf(entry, board) {
  if (board === 'main') return entry.main;
  if (board === 'endlessTimed') return entry.endlessTimed;
  if (board === 'endlessCasual') return entry.endlessCasual;
  return entry.daily;
}

function sortRows(rows, board) {
  rows.sort(function (a, b) {
    if (board === 'main') {
      if (b.score.cleared !== a.score.cleared) {
        return b.score.cleared - a.score.cleared;
      }
      return a.entry.openId < b.entry.openId ? -1 : (a.entry.openId > b.entry.openId ? 1 : 0);
    }
    if (isEndless(board)) {
      if (b.score.floors !== a.score.floors) return b.score.floors - a.score.floors;
      if (a.score.timeMs !== b.score.timeMs) return a.score.timeMs - b.score.timeMs;
      return a.entry.openId < b.entry.openId ? -1 : (a.entry.openId > b.entry.openId ? 1 : 0);
    }
    if (a.score.timeMs !== b.score.timeMs) return a.score.timeMs - b.score.timeMs;
    if (b.score.paws !== a.score.paws) return b.score.paws - a.score.paws;
    return a.entry.openId < b.entry.openId ? -1 : (a.entry.openId > b.entry.openId ? 1 : 0);
  });
}

function tieKey(score, board) {
  if (board === 'main') return String(score.cleared);
  if (isEndless(board)) return score.floors + ':' + score.timeMs;
  return score.timeMs + ':' + score.paws;
}

/**
 * 生成榜单：前 topN 名 + 自己。
 * selfEnabled 为 false 时不补自己（未参与排行榜）。
 */
function buildRanking(friends, selfKV, selfInfo, today, board, topN, selfEnabled) {
  var packed = buildBoard(friends, selfKV, selfInfo, today);
  var rows = [];
  for (var i = 0; i < packed.list.length; i++) {
    var entry = packed.list[i];
    var score = scoreOf(entry, board);
    if (!score) continue;
    rows.push({ entry: entry, score: score, rank: 0, isSelf: entry.isSelf });
  }
  sortRows(rows, board);

  var lastKey = null;
  var lastRank = 0;
  for (var j = 0; j < rows.length; j++) {
    var key = tieKey(rows[j].score, board);
    if (key !== lastKey) {
      lastRank = j + 1;
      lastKey = key;
    }
    rows[j].rank = lastRank;
  }

  var selfRow = null;
  for (var k = 0; k < rows.length; k++) {
    if (rows[k].isSelf) { selfRow = rows[k]; break; }
  }

  var limit = Math.max(1, topN || 10);
  var visible = rows.slice(0, limit);
  var selfInTop = false;
  for (var m = 0; m < visible.length; m++) {
    if (visible[m].isSelf) { selfInTop = true; break; }
  }

  if (selfEnabled && !selfInTop) {
    visible.push({
      entry: packed.self,
      score: selfRow ? selfRow.score : null,
      rank: selfRow ? selfRow.rank : 0,
      isSelf: true,
      gap: true
    });
  }

  return {
    rows: visible,
    total: rows.length,
    self: selfRow,
    selfInTop: selfInTop,
    board: board
  };
}

/** 毫秒 → m:ss；榜单与分享卡保持同一种简洁写法 */
function formatTime(ms) {
  var total = Math.max(0, Math.round((ms || 0) / 1000));
  var m = Math.floor(total / 60);
  var sec = total % 60;
  return m + ':' + (sec < 10 ? '0' : '') + sec;
}

module.exports = {
  DAILY_KEY: DAILY_KEY,
  MAIN_KEY: MAIN_KEY,
  ENDLESS_TIMED_KEY: ENDLESS_TIMED_KEY,
  ENDLESS_CASUAL_KEY: ENDLESS_CASUAL_KEY,
  decode: decode,
  kvMap: kvMap,
  parseDaily: parseDaily,
  parseMain: parseMain,
  parseEndless: parseEndless,
  parseUser: parseUser,
  buildBoard: buildBoard,
  buildRanking: buildRanking,
  formatTime: formatTime
};
