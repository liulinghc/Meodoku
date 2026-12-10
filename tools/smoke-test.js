#!/usr/bin/env node
/**
 * 冒烟测试（Node 环境，不依赖微信开发者工具）。
 *
 * 覆盖：
 *   4×4–9×9 正式关卡包（唯一解/档位/去重/紧凑解码）/ 运行时规则判胜 /
 *   三场景+结算渲染 / 触摸交互 / 提示与资源 / 重开与冲突反馈 /
 *   计时与猫爪评分 / 结算奖励与导航 / 存档落盘与重载 /
 *   S5 每日挑战/签到/图鉴/成就/商店 服务与页面流程 / 分享卡片与安全深链 / 小屏布局
 *
 * 说明：Canvas 是桩实现，这里只看"逻辑与坐标是否正确、有没有抛异常"，
 * 真实帧率必须在开发者工具真机调试里看。
 *
 * 用法：node tools/smoke-test.js
 */
var path = require('path');
var fs = require('fs');

/* ---------------- wx 环境桩 ---------------- */

var store = {};
var handlers = {};
var audioLog = [];
var networkType = 'wifi';
var tempSeq = 0;
var shareLog = {
  direct: [],
  imageMenu: [],
  albumSaves: [],
  tempSizes: [],
  tempTypes: [],
  menu: null
};
var shareImageLog = { loads: [], fail: false };
var sharedCanvasStub = null; // 在 FakeCanvas 定义后创建
var rankLog = {
  posts: [],
  set: [],
  removed: [],
  auth: 'undetermined',
  authorizeResult: 'granted',
  openSettingResult: 'granted',
  setOk: true,
  removeOk: true,
  friends: [],
  selfKV: [],
  selfInfo: null,
  friendError: '',
  onMessage: null,
  friendCalls: 0,
  autoDeliver: true
};
var gameClubLog = {
  managers: 0,
  loads: [],
  shows: 0,
  failNext: false
};
var keepScreenLog = [];
var adLog = {
  rewardedCreated: 0,
  interstitialCreated: 0,
  rewardedUnit: '',
  interstitialUnit: '',
  rewardedShows: 0,
  interstitialShows: 0,
  rewardedLoads: 0,
  interstitialLoads: 0,
  onLoad: 0,
  onError: 0,
  onClose: 0,
  mode: 'success',      // success | notended | manual | fail
  interstitialFail: false,
  rewardedClose: null,
  emitClose: function (ended) {
    if (adLog.rewardedClose) adLog.rewardedClose({ isEnded: !!ended });
  },
  reset: function () {
    adLog.mode = 'success';
    adLog.interstitialFail = false;
  }
};

function FakeCtx() {
  this.ops = 0;
  this.texts = [];
  this.strokes = [];
  this.images = [];
  this.fills = [];
}
['setTransform', 'clearRect', 'fillRect', 'beginPath', 'closePath', 'moveTo', 'lineTo',
  'arcTo', 'arc', 'rect', 'clip', 'fill', 'stroke', 'save', 'restore',
  'quadraticCurveTo', 'bezierCurveTo', 'translate', 'scale', 'rotate'].forEach(function (m) {
  FakeCtx.prototype[m] = function () { this.ops++; };
});
// 记录最近一帧实际绘制的文字、笔画与图片，便于检查文案/描边/二维码位置
FakeCtx.prototype.clearRect = function () {
  this.ops++;
  this.texts.length = 0;
  this.strokes.length = 0;
  this.images.length = 0;
  this.fills.length = 0;
};
// 记录 fillRect：棋盘缓存层的顶光/底影用平涂色带，不经过 stroke
FakeCtx.prototype.fillRect = function (x, y, w, h) {
  this.ops++;
  this.fills.push({ style: this.fillStyle, x: x, y: y, w: w, h: h });
};
FakeCtx.prototype.stroke = function () {
  this.ops++;
  this.strokes.push({ color: this.strokeStyle, width: this.lineWidth });
};
FakeCtx.prototype.fillText = function (s) {
  this.ops++;
  this.texts.push(String(s));
};
FakeCtx.prototype.measureText = function (s) { return { width: String(s).length * 8 }; };
FakeCtx.prototype.drawImage = function (img, x, y, w, h) {
  this.ops++;
  this.images.push({ img: img, x: x, y: y, w: w, h: h });
};
function FakeGradient() {}
FakeGradient.prototype.addColorStop = function () {};
FakeCtx.prototype.createLinearGradient = function () { this.ops++; return new FakeGradient(); };
FakeCtx.prototype.createRadialGradient = function () { this.ops++; return new FakeGradient(); };

function FakeCanvas(w, h) {
  this.width = w || 375;
  this.height = h || 812;
  this._ctx = new FakeCtx();
}
FakeCanvas.prototype.getContext = function () { return this._ctx; };
FakeCanvas.prototype.toTempFilePath = function (opts) {
  shareLog.tempSizes.push([this.width, this.height]);
  var type = (opts && opts.fileType) === 'png' ? 'png' : 'jpg';
  shareLog.tempTypes.push(type);
  opts.success({ tempFilePath: '/tmp/share-' + (++tempSeq) + '.' + type });
};

sharedCanvasStub = new FakeCanvas(1, 1);

global.wx = {
  createCanvas: function () { return new FakeCanvas(375, 812); },
  createOffscreenCanvas: function (o) { return new FakeCanvas(o.width, o.height); },
  getWindowInfo: function () {
    return {
      windowWidth: 375,
      windowHeight: 812,
      pixelRatio: 3,
      statusBarHeight: 44,
      safeArea: { top: 44, bottom: 778, left: 0, right: 375, width: 375, height: 734 },
      platform: 'devtools'
    };
  },
  getMenuButtonBoundingClientRect: function () {
    return { width: 87, height: 32, top: 48, right: 365, bottom: 80, left: 278 };
  },
  getStorageSync: function (k) { return store[k] === undefined ? '' : store[k]; },
  setStorageSync: function (k, v) { store[k] = v; },
  removeStorageSync: function (k) { delete store[k]; },
  onTouchStart: function (fn) { handlers.start = fn; },
  onTouchMove: function (fn) { handlers.move = fn; },
  onTouchEnd: function (fn) { handlers.end = fn; },
  onTouchCancel: function (fn) { handlers.cancel = fn; },
  onHide: function (fn) { handlers.hide = fn; },
  onShow: function (fn) { handlers.show = fn; },
  onError: function (fn) { handlers.error = fn; },
  onUnhandledRejection: function (fn) { handlers.rejection = fn; },
  onMemoryWarning: function (fn) { handlers.memory = fn; },
  setKeepScreenOn: function (opts) { keepScreenLog.push(opts); },
  vibrateShort: function () {},
  // 分享桩：不真正打开微信面板，只记录 payload 与参数
  shareAppMessage: function (payload) { shareLog.direct.push(payload); },
  showShareMenu: function (opts) { shareLog.menu = opts; },
  onShareAppMessage: function (fn) { handlers.shareApp = fn; },
  onShareTimeline: function (fn) { handlers.shareTimeline = fn; },
  getNetworkType: function (opts) {
    if (opts && opts.success) opts.success({ networkType: networkType });
  },
  getLaunchOptionsSync: function () { return { query: {} }; },
  getOpenDataContext: function () {
    return {
      canvas: sharedCanvasStub,
      postMessage: function (m) {
        rankLog.posts.push(m);
        // 真机为异步投递；测试里同步转交，便于断言开放数据域结果
        if (rankLog.autoDeliver && rankLog.onMessage) rankLog.onMessage(m);
      }
    };
  },
  getSharedCanvas: function () { return sharedCanvasStub; },
  onMessage: function (fn) { rankLog.onMessage = fn; },
  setUserCloudStorage: function (opts) {
    rankLog.set.push((opts.KVDataList || []).slice());
    if (rankLog.setOk) { if (opts.success) opts.success({}); }
    else if (opts.fail) opts.fail({ errMsg: 'mock set fail' });
  },
  removeUserCloudStorage: function (opts) {
    rankLog.removed.push((opts.keyList || []).slice());
    if (rankLog.removeOk) { if (opts.success) opts.success({}); }
    else if (opts.fail) opts.fail({ errMsg: 'mock remove fail' });
  },
  getSetting: function (opts) {
    if (rankLog.auth === 'fail') { if (opts.fail) opts.fail({}); return; }
    var setting = {};
    if (rankLog.auth === 'granted') setting['scope.WxFriendInteraction'] = true;
    else if (rankLog.auth === 'denied') setting['scope.WxFriendInteraction'] = false;
    if (opts.success) opts.success({ authSetting: setting });
  },
  authorize: function (opts) {
    rankLog.auth = rankLog.authorizeResult === 'granted' ? 'granted' : 'denied';
    if (rankLog.authorizeResult === 'granted') { if (opts.success) opts.success({}); }
    else if (opts.fail) opts.fail({ errMsg: 'auth deny' });
  },
  openSetting: function (opts) {
    if (rankLog.openSettingResult === 'failed') {
      if (opts.fail) opts.fail({ errMsg: 'openSetting fail' });
      return;
    }
    var ok = rankLog.openSettingResult === 'granted';
    rankLog.auth = ok ? 'granted' : 'denied';
    if (opts.success) {
      opts.success({ authSetting: { 'scope.WxFriendInteraction': ok } });
    }
  },
  getFriendCloudStorage: function (opts) {
    rankLog.friendCalls++;
    if (rankLog.friendError) {
      if (opts.fail) opts.fail({ errMsg: rankLog.friendError });
      return;
    }
    if (opts.success) opts.success({ data: rankLog.friends });
  },
  getUserCloudStorage: function (opts) {
    if (opts.success) opts.success({ KVDataList: rankLog.selfKV });
  },
  getUserInfo: function (opts) {
    if (opts.success) opts.success({ data: rankLog.selfInfo ? [rankLog.selfInfo] : [] });
  },
  createPageManager: function () {
    gameClubLog.managers++;
    return {
      load: function (opts) {
        gameClubLog.loads.push(opts);
        var failed = gameClubLog.failNext;
        // 同步 thenable，让同步冒烟测试能立即断言 load/show 的反馈
        return {
          then: function (ok, fail) {
            if (failed) {
              if (fail) fail({ errCode: -2, errMsg: 'mock game club fail' });
            } else if (ok) {
              ok({ mock: true });
            }
            return this;
          }
        };
      },
      show: function () { gameClubLog.shows++; }
    };
  },
  createImage: function () {
    var img = { onload: null, onerror: null, width: 258, height: 258, _src: '' };
    Object.defineProperty(img, 'src', {
      get: function () { return this._src; },
      set: function (v) {
        this._src = String(v || '');
        shareImageLog.loads.push(this._src);
        // 模拟包内本地图（分享二维码 / 猫咪贴图）；好友头像等远程图片仍不自动触发
        if (/assets\/(share|cats)\/.*\.png$/.test(this._src)) {
          if (shareImageLog.fail || /missing\.png$/.test(this._src)) {
            if (this.onerror) this.onerror({ errMsg: 'mock image fail' });
          } else if (this.onload) {
            this.onload();
          }
        }
      }
    });
    return img;
  },
  showShareImageMenu: function (opts) {
    shareLog.imageMenu.push(opts.path);
    if (opts.success) opts.success({});
  },
  saveImageToPhotosAlbum: function (opts) {
    shareLog.albumSaves.push(opts.filePath);
    if (opts.success) opts.success({});
  },
  // 广告桩：同步 thenable，方便同步冒烟断言；真实广告为异步原生组件
  createRewardedVideoAd: function (opts) {
    adLog.rewardedCreated++;
    adLog.rewardedUnit = opts && opts.adUnitId;
    var ad = {
      onLoad: function (fn) { adLog.onLoad++; if (fn) fn(); },
      onError: function (fn) { adLog.onError++; },
      onClose: function (fn) { adLog.onClose++; adLog.rewardedClose = fn; },
      load: function () {
        adLog.rewardedLoads++;
        if (adLog.mode === 'fail') {
          return { then: function () { return this; }, catch: function (fn) { if (fn) fn({ errMsg: 'mock load fail' }); return this; } };
        }
        return { then: function (ok) { if (ok) ok({}); return this; }, catch: function () { return this; } };
      },
      show: function () {
        adLog.rewardedShows++;
        if (adLog.mode === 'fail') {
          return { then: function () { return this; }, catch: function (fn) { if (fn) fn({ errMsg: 'mock fill fail' }); return this; } };
        }
        if (adLog.mode === 'success' || adLog.mode === 'notended') {
          if (adLog.rewardedClose) {
            adLog.rewardedClose({ isEnded: adLog.mode === 'success' });
          }
        }
        return { then: function (ok) { if (ok) ok({}); return this; }, catch: function () { return this; } };
      },
      destroy: function () {}
    };
    return ad;
  },
  createInterstitialAd: function (opts) {
    adLog.interstitialCreated++;
    adLog.interstitialUnit = opts && opts.adUnitId;
    return {
      onLoad: function () {},
      onError: function () {},
      onClose: function () {},
      load: function () {
        adLog.interstitialLoads++;
        return {
          then: function (ok) { if (ok) ok({}); return this; },
          catch: function () { return this; }
        };
      },
      show: function () {
        adLog.interstitialShows++;
        if (adLog.interstitialFail) {
          return {
            then: function () { return this; },
            catch: function (fn) { if (fn) fn({ errMsg: 'mock interstitial fail' }); return this; }
          };
        }
        return {
          then: function (ok) { if (ok) ok({}); return this; },
          catch: function () { return this; }
        };
      },
      destroy: function () {}
    };
  },
  // 音效桩：只记录播放了哪个文件，不真正发声
  createInnerAudioContext: function () {
    var ctx = {
      src: '', volume: 1, autoplay: false, loop: false, obeyMuteSwitch: true,
      play: function () { audioLog.push(ctx.src); },
      stop: function () {},
      destroy: function () {},
      onError: function () {},
      onEnded: function () {}
    };
    return ctx;
  }
};

global.requestAnimationFrame = function () { return 1; };
global.cancelAnimationFrame = function () {};

/* ---------------- 测试骨架 ---------------- */

var passed = 0;
var failed = 0;
var t0 = Date.now();

function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log('  ✓ ' + name);
  } else {
    failed++;
    console.log('  ✗ ' + name + (detail ? '  → ' + detail : ''));
  }
}

function tap(x, y) {
  handlers.start({ touches: [{ identifier: 1, clientX: x, clientY: y }] });
  handlers.end({ changedTouches: [{ identifier: 1, clientX: x, clientY: y }] });
}

function frames(app, n) {
  for (var i = 0; i < n; i++) app.frame(1 / 60);
}

function sceneName(app) {
  var top = app.sm.top();
  return top ? top.sceneName : null;
}

function countCells(game, value) {
  var n = 0;
  for (var i = 0; i < game.cells.length; i++) if (game.cells[i] === value) n++;
  return n;
}

function hasConflict(game) {
  for (var k in game.conflict) if (game.conflict.hasOwnProperty(k)) return true;
  return false;
}

/** 按 key 取工具胶囊，避免测试依赖工具栏顺序 */
function toolOf(layout, key) {
  for (var i = 0; i < layout.tools.length; i++) {
    if (layout.tools[i].key === key) return layout.tools[i];
  }
  return null;
}

function audioHas(name) {
  return audioLog.indexOf('assets/audio/' + name + '.wav') !== -1;
}

function tapCell(app, game, r, c) {
  var rc = app.layout.cellRect(game.L.geom, r, c);
  tap(game.L.board.x + rc.x + rc.size / 2, game.L.board.y + rc.y + rc.size / 2);
}

function fillSolution(app, game) {
  var sol = game.level.solution;
  for (var r = 0; r < game.n; r++) {
    var c = sol[r];
    if (game.cells[r * game.n + c] === 2) continue;
    tapCell(app, game, r, c);
    tapCell(app, game, r, c);
  }
}

/* ---------------- 1. 关卡包 ---------------- */

console.log('[1] 关卡包');
var gen = require('./lib/generate');
var diff = require('../js/domain/difficulty');
var pack = require('../levels/pack-001');
var pack2 = require('../levels/pack-002');
var allPacks = pack.levels.concat(pack2.levels);
var levelsIndex = require('../levels/index');
var levelsSvcEarly = require('../js/services/levels');

check('关卡总数 600（30 章）', allPacks.length === 600 && levelsIndex.total() === 600,
  '实际 ' + allPacks.length);
check('章节数为 30', levelsSvcEarly.chapterCount() === 30,
  'chapterCount=' + levelsSvcEarly.chapterCount());
check('末章区间 581–600', (function () {
  var r = levelsSvcEarly.chapterRange(30);
  return r.start === 581 && r.end === 600;
})());

var bad = [];
var signatures = {};
var duplicateCount = 0;
for (var i = 0; i < allPacks.length; i++) {
  var lv = allPacks[i];
  var region = gen.decodeRegionString(lv.r, lv.n);
  var v = gen.validateLevel(lv);
  var connected = gen.regionsConnected(lv.n, region);
  var info = gen.solveInfo(lv.n, region, 2);
  var matches = info.count === 1 && gen.sameSolution(info.first, lv.solution);
  var sig = diff.canonicalSignature(lv.n, region);
  if (signatures[sig]) duplicateCount++;
  signatures[sig] = true;
  if (!v.ok || !connected || !matches) {
    bad.push(lv.id + ':' + (v.errors.join('|') || '') + (connected ? '' : '断开') + (matches ? '' : '解不符'));
  }
}
check('全部唯一解 / 合法 / 区域连通', bad.length === 0, bad.slice(0, 3).join('; '));
check('600 关布局无重复（含对称/重编号）', duplicateCount === 0, '重复 ' + duplicateCount);
check('索引从 1 开始且连续', levelsIndex.get(1) === allPacks[0] &&
  levelsIndex.get(300) === allPacks[299] && levelsIndex.get(600) === allPacks[599],
  'get(600)=' + (levelsIndex.get(600) && levelsIndex.get(600).id));
check('越界返回 null', levelsIndex.get(0) === null && levelsIndex.get(601) === null);
check('稳定 ID 可跨包查询', levelsIndex.indexOfId('E001') === 1 &&
  levelsIndex.indexOfId('M031') === 31 && levelsIndex.indexOfId('M600') === 600 &&
  levelsIndex.indexOfId('L031') === 0 && levelsIndex.indexOfId('L999') === 0,
  'M031→' + levelsIndex.indexOfId('M031') + ' M600→' + levelsIndex.indexOfId('M600'));
check('尺寸覆盖 4/5/6/7/8/9', (function () {
  var set = {};
  for (var k = 0; k < allPacks.length; k++) set[allPacks[k].n] = true;
  return set[4] && set[5] && set[6] && set[7] && set[8] && set[9];
})());
check('尺寸分布 10/10/130/230/130/90', (function () {
  var c = {};
  for (var k = 0; k < allPacks.length; k++) c[allPacks[k].n] = (c[allPacks[k].n] || 0) + 1;
  return c[4] === 10 && c[5] === 10 && c[6] === 130 &&
    c[7] === 230 && c[8] === 130 && c[9] === 90;
})());
check('首关为 4×4 教学关', levelsIndex.get(1).n === 4, 'n=' + levelsIndex.get(1).n);
check('前 10 关均为 4×4 / T1 / 零分支', (function () {
  for (var k = 0; k < 10; k++) {
    var l = allPacks[k];
    if (l.n !== 4 || l.t !== 1 || l.b !== 0) return false;
  }
  return true;
})(), allPacks.slice(0, 10).map(function (l) {
  return l.n + '/' + l.t + '/' + l.d + '/' + l.b;
}).join(' '));
check('第 11–20 关为 5×5 教学段', (function () {
  for (var k = 10; k < 20; k++) {
    if (allPacks[k].n !== 5 || allPacks[k].t !== 1 || allPacks[k].b !== 0) return false;
  }
  return true;
})());
check('第 21–30 关为 6×6 教学段且零分支', (function () {
  for (var k = 20; k < 30; k++) {
    if (allPacks[k].n !== 6 || allPacks[k].t !== 2 || allPacks[k].b !== 0) return false;
  }
  return true;
})());
check('前 30 关稳定 ID 为 E001–E030', (function () {
  for (var k = 0; k < 30; k++) {
    if (!allPacks[k] || allPacks[k].id !== 'E' + String(k + 1).padStart(3, '0')) return false;
  }
  return true;
})(), allPacks[0].id + '…' + allPacks[29].id);
check('L1–3 预放 3/2/1 只答案猫', (function () {
  for (var k = 0; k < 3; k++) {
    var l = levelsIndex.get(k + 1);
    if (l.givens.length !== 3 - k) return false;
    for (var g = 0; g < l.givens.length; g++) {
      var idx = l.givens[g];
      if (l.solution[Math.floor(idx / l.n)] !== idx % l.n) return false;
    }
  }
  return true;
})());
check('L4 高亮真实突破口，L5 起不再高亮', (function () {
  var l4 = levelsIndex.get(4);
  return l4.focus >= 0 && l4.givens.length === 0 &&
    levelsIndex.get(5).focus === -1;
})());
check('第 2 章教学段预放 3/2/1/1/1/1 且 L21 有高亮', (function () {
  var expected = [3, 2, 1, 1, 1, 1, 0, 0, 0, 0];
  for (var k = 0; k < 10; k++) {
    var l = levelsIndex.get(21 + k);
    if (l.givens.length !== expected[k]) return false;
    for (var g = 0; g < l.givens.length; g++) {
      var idx = l.givens[g];
      if (l.solution[Math.floor(idx / l.n)] !== idx % l.n) return false;
    }
  }
  return levelsIndex.get(21).focus >= 0 && levelsIndex.get(22).focus === -1;
})());
check('前 30 关全部零分支', (function () {
  for (var k = 0; k < 30; k++) {
    if (allPacks[k].b !== 0) return false;
  }
  return true;
})(), allPacks.slice(0, 30).map(function (l) { return l.n + ':' + l.d; }).join(','));
check('第 2 章（21–40）全部 6×6', (function () {
  for (var k = 20; k < 40; k++) {
    if (allPacks[k].n !== 6) return false;
  }
  return true;
})());
check('档位分布 20/106/241/143/90', (function () {
  var c = {};
  for (var k = 0; k < allPacks.length; k++) c[allPacks[k].t] = (c[allPacks[k].t] || 0) + 1;
  return c[1] === 20 && c[2] === 106 && c[3] === 241 && c[4] === 143 && c[5] === 90;
})());
check('紧凑关卡已解码为 regions/solution', (function () {
  var a = levelsIndex.get(1);
  return Array.isArray(a.regions) && a.regions.length === a.n &&
    Array.isArray(a.solution) && a.solution.length === a.n &&
    a.regions.join('').length === a.n * a.n;
})());
check('每关档位与难度分由同一判据产生', (function () {
  var badTier = 0;
  for (var k = 0; k < allPacks.length; k++) {
    var l = allPacks[k];
    var dec = levelsIndex.get(k + 1);
    var a = diff.analyzeDifficulty(l.n, gen.decodeRegionString(l.r, l.n), dec.givens);
    if (!a || a.tier !== l.t || a.score !== l.d || a.branchCount !== l.b) badTier++;
  }
  return badTier === 0;
})());

/* 区域配色：按区域相邻关系取色，保证相邻区域色差足够 */
var regionColors = require('../js/ui/region-colors');
var themeData = require('../js/data/theme');

function regionGridOf(level) {
  var out = [];
  for (var r = 0; r < level.n; r++) {
    for (var c = 0; c < level.n; c++) {
      out.push(level.regions[r].charCodeAt(c) - 97);
    }
  }
  return out;
}

function minAdjacentDeltaE(grid, n, palette) {
  var map = regionColors.assign(grid, n, palette);
  var min = Infinity;
  var dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (var r = 0; r < n; r++) {
    for (var c = 0; c < n; c++) {
      var g0 = grid[r * n + c];
      for (var d = 0; d < dirs.length; d++) {
        var rr = r + dirs[d][0];
        var cc = c + dirs[d][1];
        if (rr >= n || cc < 0 || cc >= n) continue;
        var g1 = grid[rr * n + cc];
        if (g1 === g0) continue;
        var de = regionColors.deltaE(map[g0], map[g1]);
        if (de < min) min = de;
      }
    }
  }
  return min;
}

check('区域配色按相邻关系分配且结果确定', (function () {
  var lv1 = levelsIndex.get(1);
  var grid = regionGridOf(lv1);
  var a = regionColors.assign(grid, lv1.n, themeData.base.region);
  var b = regionColors.assign(grid, lv1.n, themeData.base.region);
  var seen = {};
  for (var k = 0; k < a.length; k++) seen[a[k]] = true;
  return a.length === lv1.n && Object.keys(seen).length === lv1.n &&
    a.join('|') === b.join('|');
})());

var colorWorst = { de: Infinity, at: '' };
check('全部关卡相邻区域色差 ≥ 30（含皮肤）', (function () {
  var ok = true;
  for (var s = 0; s < themeData.skins.length; s++) {
    var pal = themeData.skins[s].colors;
    for (var k = 0; k < allPacks.length; k++) {
      var lv = levelsIndex.get(k + 1);
      var de = minAdjacentDeltaE(regionGridOf(lv), lv.n, pal);
      if (de < colorWorst.de) colorWorst = { de: de, at: themeData.skins[s].id + '@' + lv.id };
      if (de < 30) ok = false;
    }
  }
  return ok;
})(), 'worst=' + colorWorst.de.toFixed(1) + ' @ ' + colorWorst.at);
console.log('    最小相邻 ΔE=' + colorWorst.de.toFixed(1) + '（' + colorWorst.at + '）');

// 本地动态生成能力：运行时域模块同一套管线（每日挑战后续直接复用）
var runtimeGen = require('../js/domain/generate');
var dynamic = runtimeGen.generateLevel(20261119, 5, { attempts: 6000, tier: 2 });
check('运行时本地生成 5×5 成功', !!dynamic);
if (dynamic) {
  var dynCheck = runtimeGen.validateLevel(dynamic);
  var dynRegion = dynamic.regions ? runtimeGen.decodeRegions(dynamic.regions, 5) :
    runtimeGen.decodeRegionString(dynamic.regionString, 5);
  var dynInfo = runtimeGen.solveInfo(5, dynRegion, 2);
  check('运行时生成关卡唯一解/合法', dynCheck.ok && dynInfo.count === 1,
    dynCheck.errors.join('|'));
  check('运行时生成档位匹配', dynamic.tier === 2, 'tier=' + dynamic.tier);
}

// 生成器答案 × 运行时规则交叉验证（运行时判胜不读答案）
var rulesMod = require('../js/domain/rules');
var runtimeBad = [];
for (var ri = 0; ri < allPacks.length; ri++) {
  var rlv = allPacks[ri];
  var rgrid = gen.decodeRegionString(rlv.r, rlv.n);
  var rcats = [];
  for (var rr = 0; rr < rlv.n; rr++) {
    var rc = rlv.s.charCodeAt(rr) - 48;
    rcats.push(rr * rlv.n + rc);
  }
  if (!rulesMod.analyze(rcats, rlv.n, rgrid).solved) runtimeBad.push(rlv.id);
}
check('运行时规则判定全部答案通关', runtimeBad.length === 0, runtimeBad.slice(0, 3).join(','));

// 规则边界：斜对角相邻必须判冲突；同一条斜线但中间隔格不算冲突
var ruleLatin = [];
for (var lr = 0; lr < 5; lr++) {
  for (var lc = 0; lc < 5; lc++) ruleLatin.push((lr + lc) % 5);
}
var diagFull = rulesMod.analyze([0, 6, 12, 18, 24], 5, ruleLatin);
check('五猫全填但斜角相邻仍不通关',
  diagFull.solved === false && diagFull.conflict[0] === true && diagFull.conflict[6] === true,
  'solved=' + diagFull.solved + ' conflict=' + JSON.stringify(diagFull.conflict));
var diagFar = rulesMod.analyze([0, 12], 5, ruleLatin);
check('同一斜线但不相邻不判冲突（只禁相邻）',
  diagFar.conflict[0] !== true && diagFar.conflict[12] !== true,
  JSON.stringify(diagFar.conflict));

/* ---------------- 2. 启动与渲染 ---------------- */

console.log('[2] 启动与三场景渲染');
var App = require('../js/app');
var levelsSvc = require('../js/services/levels');
var copyMod = require('../js/data/copy');
var app = new App();
app.start();
frames(app, 3);
var menuCap = app.env.menu;
var catArtMod = require('../js/ui/cat-art');
var catArtMissing = require('../js/data/cats').all.filter(function (c) {
  return !catArtMod.get(c.id);
});
check('16 只猫贴图启动预加载并命中缓存',
  catArtMissing.length === 0,
  'missing=' + catArtMissing.map(function (c) { return c.id; }).join(','));
check('启动后请求屏幕常亮',
  keepScreenLog.length > 0 &&
  keepScreenLog[keepScreenLog.length - 1].keepScreenOn === true,
  'calls=' + keepScreenLog.length);
var keepShow0 = keepScreenLog.length;
handlers.show({ query: '' });
check('切回前台重新请求屏幕常亮',
  keepScreenLog.length === keepShow0 + 1 &&
  keepScreenLog[keepScreenLog.length - 1].keepScreenOn === true,
  'calls=' + keepScreenLog.length);
var capBottom = menuCap ? menuCap.bottom : 0;
check('首次启动自动展示玩法说明', sceneName(app) === 'guide');
check('玩法说明覆盖首页入栈', app.sm.stack[0] && app.sm.stack[0].sceneName === 'home');
check('玩法说明有绘制调用', app.renderer.ctx.ops > 100, 'ops=' + app.renderer.ctx.ops);
checkNoBadText('玩法说明');
var guideL = app.layout.guide();
check('玩法说明以弹窗展示（不整屏）',
  guideL.card.x > 0 && guideL.card.y > 0 &&
  guideL.card.x + guideL.card.w < app.env.width &&
  guideL.card.y + guideL.card.h < app.env.height,
  'card=' + [guideL.card.x, guideL.card.y, guideL.card.w, guideL.card.h].map(function (v) {
    return v.toFixed(1);
  }).join(','));
check('弹窗下方保留首页画面',
  app.renderer.ctx.texts.indexOf(copyMod.titleMain) !== -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.titleAccent) !== -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.guideTitle) !== -1);
check('玩法说明卡片避开胶囊区', guideL.card.y >= capBottom,
  'cardY=' + guideL.card.y + ' capBottom=' + capBottom);
check('玩法说明按钮在屏内', guideL.cta.y + guideL.cta.h <= 812 + 0.5);
check('规则分页展示，首页不铺全部操作说明',
  app.sm.top().page === 0 &&
  app.renderer.ctx.texts.indexOf(copyMod.guideTap1) === -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.guideGuardLine1) === -1);
tap(guideL.cta.x + guideL.cta.w / 2, guideL.cta.y + guideL.cta.h / 2);
frames(app, 1);
check('第二页展示三态点击', app.sm.top().page === 1 &&
  app.renderer.ctx.texts.indexOf(copyMod.guideTap1) !== -1);
tap(guideL.cta.x + guideL.cta.w / 2, guideL.cta.y + guideL.cta.h / 2);
frames(app, 1);
check('第三页展示工具与新手保护', app.sm.top().page === 2 &&
  app.renderer.ctx.texts.indexOf(copyMod.guideGuardLine1) !== -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.guideExcludeLine) !== -1);
var guideLineBottom = guideL.tip.y + 44 * app.layout.s + 3 * 21 * app.layout.s +
  app.theme.font.guideNote;
check('第三页四条说明在卡片内', guideLineBottom <= guideL.tip.y + guideL.tip.h + 0.5,
  'bottom=' + guideLineBottom.toFixed(1) + ' cardBottom=' + (guideL.tip.y + guideL.tip.h).toFixed(1));
tap(guideL.cta.x + guideL.cta.w / 2, guideL.cta.y + guideL.cta.h / 2);
frames(app, 2);
check('读完三页关闭玩法说明回到首页', sceneName(app) === 'home');
check('玩法说明已记入存档', app.save.data.guideSeen === true);
check('首页有绘制调用', app.renderer.ctx.ops > 100, 'ops=' + app.renderer.ctx.ops);
check('游戏名称更新为喵喵迷阵',
  copyMod.title === '喵喵迷阵' &&
  require('../js/data/config').APP_NAME === '喵喵迷阵');

// 分享菜单：右上角好友转发 + 朋友圈（API 存在时）一次注册完成
check('右上角分享菜单注册好友与朋友圈',
  typeof handlers.shareApp === 'function' &&
  typeof handlers.shareTimeline === 'function' &&
  !!shareLog.menu &&
  shareLog.menu.withShareTicket === false &&
  shareLog.menu.menus.indexOf('shareAppMessage') !== -1 &&
  shareLog.menu.menus.indexOf('shareTimeline') !== -1,
  'menu=' + JSON.stringify(shareLog.menu));
var menuHome = handlers.shareApp();
check('非分享页面菜单转发使用默认文案与首页深链',
  menuHome.title === copyMod.shareDefaultTitle &&
  menuHome.query === 'f=share&t=home' &&
  !menuHome.imageUrl,
  'menu=' + JSON.stringify(menuHome));
var menuHomeTimeline = handlers.shareTimeline();
check('朋友圈参数不带本地临时图片',
  menuHomeTimeline.title === copyMod.shareDefaultTitle &&
  menuHomeTimeline.query === 'f=share&t=home' &&
  !menuHomeTimeline.imageUrl,
  'menu=' + JSON.stringify(menuHomeTimeline));

var homeFlow = app.layout.home();
check('首页标题胶囊 / 猫咪舞台 / 名牌 / 主按钮 / 三宫格依次排开',
  homeFlow.deco.stage.cy - homeFlow.deco.stage.r >
    homeFlow.kicker.y + homeFlow.kicker.h &&
  homeFlow.catTag.y > homeFlow.deco.stage.cy &&
  homeFlow.catTag.y + homeFlow.catTag.h <= homeFlow.cta.y &&
  homeFlow.cta.y + homeFlow.cta.h <= homeFlow.cards[0].y &&
  homeFlow.cards[0].y + homeFlow.cards[0].h < homeFlow.footerY);
check('新档只解锁第 1 关', app.progress.isUnlocked(1) && !app.progress.isUnlocked(2) &&
  !app.progress.isUnlocked(300));

var HomeScene = require('../js/ui/screens/home');
var homeIntro = new HomeScene(app);
homeIntro.L = app.layout.home();

// 首页背景两团色斑：提高到 28% 贴近猫贴纸的奶油底，仍是平涂、不抢主体
var homeCircleLog = [];
var realHomeCircle = app.renderer.circle;
app.renderer.circle = function (cx, cy, radius, color) {
  homeCircleLog.push({ radius: radius, color: color, alpha: this.ctx.globalAlpha });
  return realHomeCircle.apply(this, arguments);
};
homeIntro._renderBg(app.renderer);
app.renderer.circle = realHomeCircle;
var blobCalls = homeCircleLog.filter(function (c) { return c.alpha === 0.28; });
check('首页两团背景色斑保持 28% 透明度',
  blobCalls.length === 2 &&
  blobCalls.some(function (c) { return c.color === app.theme.color.brandSoft; }) &&
  blobCalls.some(function (c) { return c.color === app.theme.color.ctaSoft; }) &&
  blobCalls.every(function (c) { return c.radius > 50; }),
  'calls=' + blobCalls.length);

homeIntro.t = 0.30;
check('首页入场：标题与舞台先落位，按钮随后升起',
  homeIntro._intro(0).p === 1 && homeIntro._intro(0.12).p === 1 &&
  homeIntro._intro(0.26).p > 0 && homeIntro._intro(0.26).p < 1 &&
  homeIntro._intro(0.38).p === 0);
homeIntro.t = 0.44;
check('首页入场：三宫格依次错峰出现',
  homeIntro._intro(0.38).p > 0 &&
  homeIntro._intro(0.38).p < 1 &&
  homeIntro._intro(0.50).p === 0,
  'first=' + homeIntro._intro(0.38).p.toFixed(2));
homeIntro.t = 0.70;
check('首页入场在 0.7s 内收尾',
  homeIntro._intro(0.38).p === 1 &&
  homeIntro._intro(0.44).p === 1 &&
  homeIntro._intro(0.50).p === 1);

var homePar = homeIntro.L.deco.parallax;
homeIntro.onTouchStart(app.env.width, app.env.height);
check('首页触摸视差跟随手指并限幅',
  homeIntro.parTX === homePar.x && homeIntro.parTY === homePar.y,
  'target=' + homeIntro.parTX.toFixed(1) + ',' + homeIntro.parTY.toFixed(1));
homeIntro.update(0.25);
check('首页触摸视差缓动到位',
  Math.abs(homeIntro.parX - homePar.x) < 0.01 &&
  Math.abs(homeIntro.parY - homePar.y) < 0.01);
homeIntro.onTouchEnd(0, 0, false);
homeIntro.update(0.25);
check('首页松手后视差回正',
  Math.abs(homeIntro.parX) < 0.01 && Math.abs(homeIntro.parY) < 0.01);
check('DPR 上限为 2', app.env.dpr === 2, 'dpr=' + app.env.dpr);
check('主画布按 DPR 放大', app.renderer.canvas.width === 750, 'width=' + app.renderer.canvas.width);

/* 微信右上角胶囊：系统绘制在画布之上，游戏顶栏必须整体让开 */
check('读取右上角胶囊区域', !!menuCap && menuCap.left === 278 &&
  menuCap.right === 365 && menuCap.bottom === 80,
  menuCap ? JSON.stringify(menuCap) : 'null');
var capHome = app.layout.home();
function circleTop(c) { return c.cy - c.r; }
check('首页顶栏整体位于胶囊下方', capHome.topBar.y >= capBottom,
  'top=' + capHome.topBar.y + ' capBottom=' + capBottom);
check('首页顶部按钮不与胶囊重叠',
  capHome.coin.y >= capBottom &&
  circleTop(capHome.gear) >= capBottom &&
  circleTop(capHome.checkin) >= capBottom &&
  circleTop(capHome.gameClub) >= capBottom);
check('首页不再放帮助圆钮，玩法说明移入设置页',
  !capHome.help && !!app.layout.settings().help);
check('首页右侧竖列为设置→签到→游戏圈',
  capHome.gear.cx === capHome.checkin.cx &&
  capHome.checkin.cx === capHome.gameClub.cx &&
  capHome.gear.cy < capHome.checkin.cy &&
  capHome.checkin.cy < capHome.gameClub.cy &&
  capHome.gameClub.cx + capHome.gameClub.r <= app.env.width - capHome.margin + 0.5,
  'gear=' + capHome.gear.cy.toFixed(1) +
  ' checkin=' + capHome.checkin.cy.toFixed(1) +
  ' gameClub=' + capHome.gameClub.cy.toFixed(1));
check('首页右侧竖列间距松开且游戏圈在最下',
  Math.abs((capHome.checkin.cy - capHome.gear.cy) -
    (capHome.gameClub.cy - capHome.checkin.cy)) < 0.001 &&
  capHome.checkin.cy - capHome.gear.cy >= 50 * capHome.s,
  'gap=' + (capHome.checkin.cy - capHome.gear.cy).toFixed(1));
check('首页游戏圈不与猫咪舞台横向重叠',
  capHome.gameClub.cx - capHome.gameClub.r >
    capHome.deco.stage.cx + capHome.deco.stage.r,
  'clubLeft=' + (capHome.gameClub.cx - capHome.gameClub.r).toFixed(1) +
  ' stageRight=' + (capHome.deco.stage.cx + capHome.deco.stage.r).toFixed(1));
var capPage = app.layout.page();
check('子页面页头位于胶囊下方',
  capPage.topBar.y >= capBottom &&
  circleTop(capPage.back) >= capBottom);

var envMod = require('../js/platform/env');
var realMenuApi = wx.getMenuButtonBoundingClientRect;
wx.getMenuButtonBoundingClientRect = function () { throw new Error('unsupported'); };
var noMenuEnv = envMod.read();
wx.getMenuButtonBoundingClientRect = realMenuApi;
var LayoutNoMenu = require('../js/ui/layout');
var noMenuLayout = new LayoutNoMenu(noMenuEnv);
check('胶囊 API 异常时安全降级', noMenuEnv.menu === null &&
  Math.abs(noMenuLayout.topInset() -
    (noMenuEnv.safeTop + 8 * noMenuLayout.s)) < 0.001);

/* ---------------- 2b. 画风底座：令牌 / 转场 / 点按反馈 ---------------- */

console.log('[2b] 画风底座');
var drawMod = require('../js/ui/draw');
var themeBase = require('../js/data/theme').base;
var homeFx = app.layout.home();
check('共享圆形图标按钮已导出', typeof drawMod.iconCircle === 'function');
check('签到入口、游戏圈与隐私盾牌图标已导出',
  typeof drawMod.iconCheckin === 'function' &&
  typeof drawMod.iconGameClub === 'function' &&
  typeof drawMod.iconShield === 'function');
var iconCtx = new FakeCtx();
var iconR = {
  ctx: iconCtx,
  strokeRoundRect: function () { iconCtx.ops++; },
  circle: function () { iconCtx.ops++; }
};
drawMod.iconCheckin(iconR, 20, 20, 20, '#6E4A42');
drawMod.iconGameClub(iconR, 20, 20, 20, '#6E4A42');
drawMod.iconShield(iconR, 20, 20, 16, '#5FAF7C');
check('签到、游戏圈与隐私图标可独立绘制', iconCtx.ops > 20,
  'ops=' + iconCtx.ops);
var xCtx = new FakeCtx();
drawMod.xMarkTile({ ctx: xCtx }, 30, 30, 40);
check('棋盘 X 统一白色主笔加暖棕细描边',
  xCtx.strokes.length === 2 &&
  xCtx.strokes[0].color === themeBase.color.xDark &&
  xCtx.strokes[1].color === themeBase.color.xLight &&
  xCtx.strokes[0].width > xCtx.strokes[1].width,
  'strokes=' + JSON.stringify(xCtx.strokes));
var exIconCtx = new FakeCtx();
var exIconR = {
  ctx: exIconCtx,
  strokeRoundRect: function (x, y, w, h, r, color, lw) {
    exIconCtx.strokeStyle = color;
    exIconCtx.lineWidth = lw;
    exIconCtx.stroke();
  },
  line: function (x1, y1, x2, y2, color, lw) {
    exIconCtx.strokeStyle = color;
    exIconCtx.lineWidth = lw;
    exIconCtx.stroke();
  }
};
drawMod.iconExclude(exIconR, 30, 30, 20, '#6E4A42');
check('排除图标画多枚 X 表示批量标空',
  exIconCtx.strokes.length === 5 &&
  exIconCtx.strokes.every(function (s) { return s.color === '#6E4A42'; }),
  'strokes=' + exIconCtx.strokes.length);
check('圆润中文字体栈已启用', /PingFang SC/.test(app.renderer.ctx.font || ''),
  'font=' + app.renderer.ctx.font);
check('子页面标题字号大于正文、小于首页标题',
  app.theme.font.pageTitle > app.theme.font.body &&
  app.theme.font.pageTitle < app.theme.font.homeTitle,
  'pageTitle=' + app.theme.font.pageTitle + ' body=' + app.theme.font.body);
check('底色与主文字为暖色纸感',
  themeBase.color.bg === '#F7F1E9' && themeBase.color.text === '#6E4A42');

app.transition.start();
check('转场从 0 开始', app.transition.progress() === 0);
frames(app, 1);
var tp = app.transition.progress();
check('转场淡入中（0 < p < 1）', tp > 0 && tp < 1, 'p=' + tp.toFixed(3));
frames(app, 12);
check('转场在 200ms 内收尾', app.transition.progress() === 1);
check('转场不修改画布透明度', app.renderer.ctx.globalAlpha === 1);

app.transition.start();
frames(app, 1);
tap(homeFx.gear.cx, homeFx.gear.labelY);
frames(app, 1);
check('转场期间点击仍然生效', sceneName(app) === 'settings');
var settingsFx = app.layout.settings();
tap(settingsFx.back.cx, settingsFx.back.cy);
frames(app, 1);
check('关闭后回到首页', sceneName(app) === 'home');

var fxX = 2;
var fxY = app.env.height - 2;
tap(fxX, fxY);
check('按下即产生点按水波',
  app.touchFx.life > 0 && app.touchFx.x === fxX && app.touchFx.y === fxY,
  'life=' + app.touchFx.life);
frames(app, 16);
check('点按水波自动结束', app.touchFx.life === 0);

/* ---------------- 2c. 猫咪形象 v4：16 只猫的马卡龙柔光外观 ---------------- */

console.log('[2c] 猫咪形象 v4');
var catsMod = require('../js/data/cats');
var themeBase = require('../js/data/theme').base;
var CATS = catsMod.all;
var EAR_SET = { point: 1, round: 1, fold: 1 };
var EYE_SET = { dot: 1, sparkle: 1, gentle: 1, wide: 1, happy: 1, sleepy: 1 };
var MOUTH_SET = { smile: 1, w: 1, open: 1, tongue: 1, line: 1, pout: 1, smirk: 1, fang: 1 };
var PATTERN_SET = { plain: 1, blaze: 1, tabby: 1, muzzle: 1, spot: 1, calico: 1 };
var ACC_SET = {
  bell: 1, scarf: 1, glasses: 1, flower: 1, tear: 1, bow: 1,
  star: 1, leaf: 1, collar: 1, headphones: 1, crown: 1
};

check('16 只猫都配置了耳形/眼神/嘴型/斑纹/配饰/配饰色',
  CATS.length === 16 && CATS.every(function (c) {
    return EAR_SET[c.ear] && EYE_SET[c.eyes] && MOUTH_SET[c.mouth] &&
      PATTERN_SET[c.pattern] && ACC_SET[c.accessory] && themeBase.color[c.acc];
  }));

var signatures = CATS.map(function (c) {
  return [c.ear, c.eyes, c.mouth, c.pattern, c.accessory, c.acc].join('/');
});
check('16 只猫外观签名两两不同（含嘴型与配饰色）',
  new Set(signatures).size === CATS.length,
  '唯一签名=' + new Set(signatures).size);
check('耳形/眼神/嘴型/斑纹/配饰五类都有多种变化',
  new Set(CATS.map(function (c) { return c.ear; })).size === 3 &&
  new Set(CATS.map(function (c) { return c.eyes; })).size === 6 &&
  new Set(CATS.map(function (c) { return c.mouth; })).size === 8 &&
  new Set(CATS.map(function (c) { return c.pattern; })).size === 6 &&
  new Set(CATS.map(function (c) { return c.accessory; })).size === 11);
check('所有猫都不使用单眼罩式斑纹',
  CATS.every(function (c) { return c.pattern !== 'mask' && c.pattern !== 'patch'; }));
check('三花猫使用双色斑块且避开单眼罩式设计',
  (function (c) {
    return c.pattern === 'calico' && !!c.patch2 && c.patch2 !== c.patch;
  })(catsMod.get('yingjing')));
check('墨墨使用亮点眼+浅色口鼻+铃铛，无单眼罩',
  (function (c) {
    return c.ear === 'point' && c.eyes === 'sparkle' && c.mouth === 'smile' &&
      c.pattern === 'muzzle' && c.accessory === 'bell' && c.acc === 'gold';
  })(catsMod.get('mo')));
check('catFace 调用签名保持不变', drawMod.catFace.length === 6);

function faceOps(cat, size, expression) {
  var c = new FakeCtx();
  drawMod.catFace({ ctx: c }, 100, 100, size, cat, { expression: expression });
  return c.ops;
}

// 临时屏蔽贴图，专门验证程序化回退仍绘制完整细节
function faceOpsVector(cat, size, expression) {
  var c = new FakeCtx();
  var realGet = catArtMod.get;
  catArtMod.get = function () { return null; };
  try {
    drawMod.catFace({ ctx: c }, 100, 100, size, cat, { expression: expression });
  } finally {
    catArtMod.get = realGet;
  }
  return c.ops;
}

function faceHasImage(cat, size) {
  var c = new FakeCtx();
  drawMod.catFace({ ctx: c }, 100, 100, size, cat, {});
  return c.images.length === 1 && c.images[0].img &&
    String(c.images[0].img._src || '').indexOf('assets/cats/') === 0;
}

var plainCat = {
  base: '#CCCCCC', patch: '#FFFFFF', inner: '#F4B8C8',
  ear: 'round', eyes: 'dot', mouth: 'smile', pattern: 'plain',
  accessory: '', acc: 'brand'
};
var plainOps = faceOps(plainCat, 120);
check('猫咪头形为正圆（直径 2R）',
  (function () {
    var arcs = [];
    var c = new FakeCtx();
    c.arc = function (x, y, radius, start, end) {
      arcs.push([x, y, radius, start, end]);
      this.ops++;
    };
    drawMod.catFace({ ctx: c }, 100, 100, 120, plainCat, {});
    var R = 120 * 0.37;
    return arcs.some(function (a) {
      return Math.abs(a[0] - 100) < 0.01 && Math.abs(a[1] - 100) < 0.01 &&
        Math.abs(a[2] - R) < 0.01 && Math.abs(a[3]) < 1e-6 &&
        Math.abs(a[4] - Math.PI * 2) < 1e-6;
    });
  })());
check('全部 11 种配饰都接入了真实绘制',
  Object.keys(ACC_SET).every(function (acc) {
    var cat = {};
    for (var k in plainCat) cat[k] = plainCat[k];
    cat.accessory = acc;
    return faceOps(cat, 120) - plainOps >= 2;
  }));
check('全部 6 种眼神 / 8 种嘴型 / 6 种斑纹都能绘制',
  Object.keys(EYE_SET).every(function (eyes) {
    var cat = {};
    for (var k in plainCat) cat[k] = plainCat[k];
    cat.eyes = eyes;
    return faceOps(cat, 44) > 0;
  }) &&
  Object.keys(MOUTH_SET).every(function (mouth) {
    var cat = {};
    for (var k in plainCat) cat[k] = plainCat[k];
    cat.mouth = mouth;
    return faceOps(cat, 44) > 0;
  }) &&
  Object.keys(PATTERN_SET).every(function (pattern) {
    var cat = {};
    for (var k in plainCat) cat[k] = plainCat[k];
    cat.pattern = pattern;
    return faceOps(cat, 44) > 0;
  }));

check('每只猫在 28px 格内仍能画出完整细节（程序化回退）',
  CATS.every(function (c) { return faceOpsVector(c, 28) >= 30; }),
  '最小绘制指令数=' + Math.min.apply(null, CATS.map(function (c) { return faceOpsVector(c, 28); })));
check('16 只猫在 28px 使用运行时贴图',
  CATS.every(function (c) { return faceHasImage(c, 28); }));
check('16 只猫在 44px / 120px 尺寸下均可渲染',
  CATS.every(function (c) { return faceOps(c, 44) > 0 && faceOps(c, 120) > 0; }));
check('normal / happy / surprised / sleepy 四种表情均可绘制（程序化回退）',
  ['normal', 'happy', 'surprised', 'sleepy'].every(function (e) {
    return faceOpsVector(CATS[0], 120, e) > 0;
  }));
check('未知表情安全回退到 normal（程序化回退）',
  faceOpsVector(CATS[0], 44, 'unknown') === faceOpsVector(CATS[0], 44, 'normal'));
check('旧数据缺少外观参数时向后兼容',
  faceOps({ base: '#CCCCCC', patch: '#FFFFFF', inner: '#F4B8C8' }, 44) > 0);

/* ---------------- 2b. 猫咪庆祝贴纸 ---------------- */

check('catJoy 绘制接口存在且签名稳定',
  typeof drawMod.catJoy === 'function' && drawMod.catJoy.length === 5);

// catJoy 每枚贴纸 rotate 一次；椭圆高光走 translate/scale，不会干扰计数
function joyRun(motion, t, size) {
  var c = new FakeCtx();
  var turns = [];
  c.rotate = function (angle) { this.ops++; turns.push(angle); };
  drawMod.catJoy({ ctx: c }, 100, 100, size == null ? 120 : size,
    { motion: motion, t: t });
  return { ops: c.ops, strokes: c.strokes, images: c.images, turns: turns };
}

var joyStatic0 = joyRun(false, 0);
var joyStatic5 = joyRun(false, 5);
var joyAnim0 = joyRun(true, 0);
var joyAnim5 = joyRun(true, 5);
check('庆祝贴纸为 6 枚且不依赖图片资源',
  joyStatic0.turns.length === 6 && joyStatic0.images.length === 0 && joyStatic0.ops > 0,
  'stickers=' + joyStatic0.turns.length + ' images=' + joyStatic0.images.length);
check('庆祝贴纸沿用白贴纸边 + 暖棕细线',
  (function () {
    var whites = 0;
    var lines = 0;
    for (var i = 0; i < joyStatic0.strokes.length; i++) {
      if (joyStatic0.strokes[i].color === app.theme.color.card) whites++;
      if (joyStatic0.strokes[i].color === app.theme.color.catLine) lines++;
    }
    return whites === 6 && lines === 6;
  })(),
  'strokes=' + JSON.stringify(joyStatic0.strokes));
check('分享卡静态贴纸不随时间浮动（motion: false）',
  JSON.stringify(joyStatic0.turns) === JSON.stringify(joyStatic5.turns));
check('结算页贴纸随时间轻微浮动（motion: true）',
  JSON.stringify(joyAnim0.turns) !== JSON.stringify(joyAnim5.turns));
check('catJoy 缺省 opts 安全绘制', (function () {
  var c = new FakeCtx();
  drawMod.catJoy({ ctx: c }, 100, 100, 60);
  return c.ops > 0;
})());

/* ---------------- 3. 页面跳转 ---------------- */

console.log('[3] 导航');
var homeL = app.layout.home();
check('首页不再放帮助圆钮，玩法说明仍可从设置页打开',
  !homeL.help && !!app.layout.settings().help);
tap((menuCap.left + menuCap.right) / 2, (menuCap.top + menuCap.bottom) / 2);
frames(app, 1);
check('点击胶囊区域不会误触游戏顶部按钮',
  sceneName(app) === 'home' && app.toast.text === '',
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);
tap(homeL.cta.x + homeL.cta.w / 2, homeL.cta.y + homeL.cta.h / 2);
frames(app, 1);
check('首页 → 关卡地图', sceneName(app) === 'levelmap');

// 场景刚入栈、首帧尚未渲染时也可能收到触摸（快速连点/低帧率），不能读空布局
var freshMap = app.sm.factories.levelmap(app);
var mapPreRenderError = null;
try {
  freshMap.onTouchEnd(app.env.width / 2, app.env.height / 2, true);
} catch (e) {
  mapPreRenderError = e;
}
check('地图首帧前点击不访问未定义布局', !mapPreRenderError,
  mapPreRenderError && mapPreRenderError.message);

var mapScene = app.sm.top();
var nodes = mapScene._computeNodes();
check('地图节点数与关卡数一致', nodes.length === 20, '实际 ' + nodes.length);
var mapLayout0 = mapScene.L;
check('地图章节头为通栏白卡并带进度条',
  mapLayout0.chapter.x >= 0 &&
  mapLayout0.chapter.x + mapLayout0.chapter.w <= app.env.width + 0.5 &&
  mapLayout0.chapter.bar.x >= mapLayout0.chapter.x &&
  mapLayout0.chapter.bar.x + mapLayout0.chapter.bar.w <=
    mapLayout0.chapter.x + mapLayout0.chapter.w &&
  mapLayout0.chapter.title.x < mapLayout0.chapter.progress.x);
check('地图章节翻页钮在横幅内',
  mapLayout0.chapter.prev.cx - mapLayout0.chapter.prev.r >= mapLayout0.chapter.x &&
  mapLayout0.chapter.next.cx + mapLayout0.chapter.next.r <=
    mapLayout0.chapter.x + mapLayout0.chapter.w,
  'prev=' + mapLayout0.chapter.prev.cx + ' next=' + mapLayout0.chapter.next.cx);
check('地图路径与通关爪印参数已加入布局',
  mapLayout0.path.dash > 0 && mapLayout0.path.gap > 0 &&
  mapLayout0.path.width > 0 &&
  mapLayout0.path.endPad > mapLayout0.nodeR &&
  mapLayout0.paws.size >= 16 * app.layout.s &&
  mapLayout0.paws.gap * 2 + mapLayout0.paws.size * 0.55 < mapLayout0.nodeR * 2);
check('地图进度条加粗并带爪印标记参数',
  mapLayout0.chapter.bar.h >= 7 * app.layout.s &&
  mapLayout0.chapter.bar.paw > 0 &&
  mapLayout0.chapter.bar.h <= 10 * app.layout.s);
check('地图当前关探头与锁定角标参数在布局内',
  mapLayout0.pin.offset > 0 && mapLayout0.pin.r > 0 &&
  mapLayout0.pin.catSize > 0 &&
  mapLayout0.lockBadge.offset > 0 && mapLayout0.lockBadge.r > 0 &&
  mapLayout0.lockBadge.size > 0 &&
  mapLayout0.pin.offset < 1 && mapLayout0.lockBadge.offset < 1);
check('地图已通关路段爪印足迹参数可用',
  mapLayout0.path.paw.size > 0 &&
  mapLayout0.path.paw.spacing > mapLayout0.path.paw.size &&
  mapLayout0.path.paw.side > 0);
check('地图节点沿蛇形路径折返',
  nodes[0].x < nodes[1].x && nodes[1].x < nodes[2].x && nodes[2].x < nodes[3].x &&
  nodes[3].x === nodes[4].x && nodes[4].x > nodes[5].x,
  'x=' + [nodes[0].x, nodes[3].x, nodes[4].x, nodes[5].x].map(function (v) {
    return v.toFixed(1);
  }).join(','));
tap(nodes[0].x, nodes[0].y);
frames(app, 1);
check('地图 → 对局', sceneName(app) === 'game');

var gameL0 = app.sm.top();
check('L1 首次进入展示“带锁的猫”规则卡',
  !!gameL0.coach && gameL0.coach.id === 'given');
frames(app, 5);
check('规则卡显示期间暂停计时', gameL0.elapsed === 0, 'elapsed=' + gameL0.elapsed);
var coachL = app.layout.coach();
check('首次规则卡避开胶囊区', coachL.card.y >= capBottom,
  'cardY=' + coachL.card.y + ' capBottom=' + capBottom);
tap(coachL.cta.x + coachL.cta.w / 2, coachL.cta.y + coachL.cta.h / 2);
frames(app, 2);
check('规则卡读完后关闭', !gameL0.coach &&
  app.progress.coachSeen('given') === true);

var gameLx = app.layout.game(gameL0.n);
check('对局顶栏与按钮均避开胶囊区',
  gameLx.topBar.y >= capBottom &&
  circleTop(gameLx.back) >= capBottom &&
  circleTop(gameLx.help) >= capBottom,
  'top=' + gameLx.topBar.y + ' capBottom=' + capBottom);
check('对局页显示齿轮设置入口且避开胶囊',
  !!gameLx.gear && circleTop(gameLx.gear) >= capBottom &&
  gameLx.gear.cx + gameLx.gear.r < gameLx.help.cx - gameLx.help.r,
  'gearRight=' + (gameLx.gear && (gameLx.gear.cx + gameLx.gear.r).toFixed(1)) +
  ' helpLeft=' + (gameLx.help.cx - gameLx.help.r).toFixed(1));
tap(gameLx.gear.cx, gameLx.gear.cy);
frames(app, 1);
check('对局页齿轮打开设置页', sceneName(app) === 'settings');
var setInGame = app.layout.settings();
check('从对局进入的设置页返回按钮避开胶囊',
  setInGame.topBar.y >= capBottom && circleTop(setInGame.back) >= capBottom);
tap(setInGame.back.cx, setInGame.back.cy);
frames(app, 1);
check('设置页返回对局', sceneName(app) === 'game');
tap(gameLx.help.cx, gameLx.help.cy);
frames(app, 1);
check('对局内可打开玩法说明', sceneName(app) === 'guide');
var guideL3 = app.layout.guide();
tap(guideL3.close.cx, guideL3.close.cy);
frames(app, 1);
check('关闭说明后回到对局', sceneName(app) === 'game');

/* ---------------- 4. 棋盘交互、计时与提示 ---------------- */

console.log('[4] 对局交互 / 计时 / 提示');
var copy = require('../js/data/copy');
var fmt = require('../js/core/format');

// L1：预放猫只读
var l1 = app.sm.top();
check('L1 预放 3 只猫且都来自答案', (function () {
  if (l1.givens.length !== 3) return false;
  for (var g = 0; g < l1.givens.length; g++) {
    var idx = l1.givens[g];
    if (l1.cells[idx] !== 2) return false;
    if (l1.level.solution[Math.floor(idx / l1.n)] !== idx % l1.n) return false;
  }
  return true;
})());
var givenCell = l1.givens[0];
var movesAtLock = l1.moves;
tapCell(app, l1, Math.floor(givenCell / l1.n), givenCell % l1.n);
check('预放猫点击无效，不能删除', l1.cells[givenCell] === 2 &&
  l1.moves === movesAtLock && app.toast.text === copy.toastGivenLocked,
  'cell=' + l1.cells[givenCell] + ' moves=' + l1.moves + ' toast=' + app.toast.text);

// 落猫格接触阴影：每只猫下方两层扁椭圆，压在内衬之上、猫头之下
var catShadowLog = [];
var realEllipseFill = drawMod.ellipseFill;
drawMod.ellipseFill = function (ctx, cx, cy, rx, ry, color) {
  catShadowLog.push({ cx: cx, cy: cy, rx: rx, ry: ry, color: color });
  return realEllipseFill.apply(this, arguments);
};
frames(app, 1);
drawMod.ellipseFill = realEllipseFill;
var catShadowSoft = drawMod.alpha(app.theme.color.catLine, 0.05);
var catShadowCore = drawMod.alpha(app.theme.color.catLine, 0.07);
var softShadows = catShadowLog.filter(function (e) { return e.color === catShadowSoft; });
var coreShadows = catShadowLog.filter(function (e) { return e.color === catShadowCore; });
check('每只猫下方绘制双层接触阴影',
  softShadows.length === l1.givens.length && coreShadows.length === l1.givens.length &&
  softShadows.concat(coreShadows).every(function (e) { return e.rx > e.ry && e.ry > 0; }),
  'soft=' + softShadows.length + ' core=' + coreShadows.length + ' cats=' + l1.givens.length);

// 引导关：无操作后在正确格显示“点两下”操作引导，阈值随关卡从 3 秒放宽到 10 秒
var tutorialSvc = require('../js/services/tutorial');
var gameCfg = require('../js/data/config');
check('双击引导仅作用于前 10 关', tutorialSvc.isTapHintLevel(1, false) &&
  tutorialSvc.isTapHintLevel(10, false) && !tutorialSvc.isTapHintLevel(11, false) &&
  !tutorialSvc.isTapHintLevel(3, true));
check('双击引导阈值随关卡从 3 秒放宽到 10 秒', (function () {
  if (tutorialSvc.tapHintSeconds(1) !== gameCfg.TAP_HINT_SECONDS_MIN) return false;
  if (tutorialSvc.tapHintSeconds(10) !== gameCfg.TAP_HINT_SECONDS_MAX) return false;
  for (var k = 2; k <= 10; k++) {
    if (tutorialSvc.tapHintSeconds(k) <= tutorialSvc.tapHintSeconds(k - 1)) return false;
  }
  return true;
})(), 'L1=' + tutorialSvc.tapHintSeconds(1) + ' L10=' + tutorialSvc.tapHintSeconds(10));
var l1Wait = tutorialSvc.tapHintSeconds(1);
l1.idleT = l1Wait - 0.1;
check('引导关 3 秒内不显示双击提示', l1._tapHintTarget() === -1,
  'idleT=' + l1.idleT.toFixed(2));
l1.idleT = l1Wait;
var tipIdx = l1._tapHintTarget();
check('3 秒无操作后指向正确落子格', tipIdx >= 0 &&
  l1.level.solution[Math.floor(tipIdx / l1.n)] === tipIdx % l1.n &&
  l1.cells[tipIdx] !== 2,
  'idx=' + tipIdx);
frames(app, 1);
check('双击提示已绘制在棋盘上', app.renderer.ctx.texts.indexOf(copy.tapHintDouble) !== -1,
  'texts=' + app.renderer.ctx.texts.join('/'));

l1._apply(tipIdx, 1, true);
l1.idleT = l1Wait;
frames(app, 1);
check('正确格已打叉时改提示“点一下”',
  app.renderer.ctx.texts.indexOf(copy.tapHintOnce) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.tapHintDouble) === -1,
  'texts=' + app.renderer.ctx.texts.join('/'));
l1._apply(tipIdx, 0, true);
l1.idleT = 0;

// 锁关：未解锁关卡不能被代码入口直接跳过
app.sm.pop();
frames(app, 1);
var frontierBefore = app.save.data.unlocked;
app.sm.push('game', { levelIndex: 7 });
frames(app, 1);
check('未解锁关卡不能直接进入', sceneName(app) === 'levelmap' &&
  app.toast.text === copy.toastLocked,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);

// 临时把测试前沿推到第 7 关（无预放、无规则卡），测通用三态交互；
// 第 5 节开始前恢复，继续验证真实解锁链。
app.save.data.unlocked = 7;
app.sm.push('game', { levelIndex: 7 });
frames(app, 1);
var game = app.sm.top();
check('测试前沿允许进入第 7 关', sceneName(app) === 'game' && game.index === 7,
  'scene=' + sceneName(app) + ' index=' + (game && game.index));
var n = game.n;
var G = app.layout.game(n);

check('通用交互关卡无预放/无高亮/无规则卡', game.index === 7 &&
  game.givens.length === 0 && game.focus === -1 && !game.coach);
check('非教学关规则条三卡等亮', game._activeRule() === -1,
  'active=' + game._activeRule());
check('静态棋盘图层已生成', !!game.boardLayer);
// 棋盘缓存层：每格顶沿一条窄高光 + 底沿一条薄投影，只画一次，不进入每帧循环
var boardCtx = game.boardLayer.layer.ctx;
var tileHiStyle = drawMod.alpha(app.theme.color.card, 0.38);
var tileShStyle = drawMod.alpha(app.theme.color.catLine, 0.075);
var tileHiFills = boardCtx.fills.filter(function (f) { return f.style === tileHiStyle; });
var tileShFills = boardCtx.fills.filter(function (f) { return f.style === tileShStyle; });
check('棋盘每格缓存顶光与底影（各 N×N 条）',
  tileHiFills.length === n * n && tileShFills.length === n * n &&
  tileHiFills.every(function (f) { return f.w > 0 && f.h > 0; }) &&
  tileShFills.every(function (f) { return f.w > 0 && f.h > 0; }),
  'hi=' + tileHiFills.length + ' sh=' + tileShFills.length + ' n=' + n);
check('棋盘底影位于顶光下方（同格垂直分层）',
  tileShFills.every(function (f, i) {
    return f.y > tileHiFills[i].y + f.h;
  }),
  tileShFills.length ? ('hiY=' + tileHiFills[0].y + ' shY=' + tileShFills[0].y) : 'none');
check('棋盘不越界（底部色带之上）', G.board.y + G.board.size <= G.band.y + 0.5,
  'bottom=' + (G.board.y + G.board.size).toFixed(1) + ' band=' + G.band.y.toFixed(1));
check('所有棋盘格子边长 ≥ 28px', G.geom.tile >= 28, 'tile=' + G.geom.tile.toFixed(1));

// 阶段 3：对局页纵向层级 —— HUD 胶囊 / 低对比图例 / 三卡规则条 / 内衬棋盘
check('HUD 两枚胶囊在屏幕内且不重叠',
  G.hud.progress.x >= 0 &&
  G.hud.time.x + G.hud.time.w <= app.env.width + 0.5 &&
  G.hud.progress.x + G.hud.progress.w + G.hud.gap <= G.hud.time.x + 0.5,
  'p=' + G.hud.progress.x.toFixed(1) + ' t=' + G.hud.time.x.toFixed(1));
check('HUD 胶囊位于标题栏下方、图例上方',
  G.hud.y >= G.topBar.y + G.topBar.h && G.hud.y + G.hud.h < G.legend.y,
  'hudBottom=' + (G.hud.y + G.hud.h).toFixed(1) + ' legend=' + G.legend.y.toFixed(1));
check('图例在 HUD 与规则条之间',
  G.legend.y >= G.hud.y + G.hud.h && G.legend.y + G.legend.h < G.rules.y);
check('规则条在棋盘上方且不重叠',
  G.rules.y + G.rules.h <= G.board.y + 0.5,
  'rulesBottom=' + (G.rules.y + G.rules.h).toFixed(1) + ' board=' + G.board.y.toFixed(1));
check('规则条为三块等宽文字卡且放得下',
  G.rules.cardW > 0 &&
  G.rules.x + G.rules.cardW * 3 + G.rules.gap * 2 <= G.rules.x + G.rules.w + 0.5,
  'cardW=' + G.rules.cardW.toFixed(1));
check('棋盘带内衬边距', G.board.inset > 0, 'inset=' + G.board.inset.toFixed(1));
check('工具栏默认四枚：撤销/重开/排除/提示',
  G.tools.map(function (t) { return t.key; }).join(',') ===
    'undo,restart,exclude,hint',
  'keys=' + G.tools.map(function (t) { return t.key; }).join(','));
check('工具胶囊在底部色带内且互不重叠', (function () {
  for (var ti = 0; ti < G.tools.length; ti++) {
    var c = G.tools[ti].capsule;
    if (!c || c.y < G.band.y - 0.5 || c.y + c.h > app.env.height + 0.5) return false;
    if (ti && G.tools[ti - 1].capsule.x + G.tools[ti - 1].capsule.w > c.x + 0.5) return false;
  }
  return true;
})());

var undoCap = toolOf(G, 'undo').capsule;
tap(undoCap.x + 2 * app.layout.s, undoCap.y + undoCap.h / 2);
check('工具胶囊左缘也可点中', app.toast.text === copy.toastNoUndo,
  'toast=' + app.toast.text);

tapCell(app, game, 0, 0);
check('点一次 → X 标记', game.cells[0] === 1, 'cell=' + game.cells[0]);
check('X 标记带书写动画时间戳', !!game.markAt[0], 'markAt=' + game.markAt[0]);
tapCell(app, game, 0, 0);
check('点两次 → 猫', game.cells[0] === 2, 'cell=' + game.cells[0]);
check('放猫后清除 X 动画时间戳', game.markAt[0] === undefined);
check('合法放置有反馈波纹', game.fx.length > 0 && game.fx[0].kind === 'ok');
check('统计已记录放猫', app.progress.catsPlaced() === 1, 'catsPlaced=' + app.progress.catsPlaced());
check('步数已记录', game.moves === 2, 'moves=' + game.moves);

// 同一行再放一只 → 冲突反馈 + 失误统计
tapCell(app, game, 0, 1);
tapCell(app, game, 0, 1);
check('同行两只猫触发冲突', hasConflict(game));
check('冲突计入失误', game.mistakes === 1, 'mistakes=' + game.mistakes);
check('冲突提示说明原因', app.toast.text === copy.errorRow, 'toast=' + app.toast.text);
check('冲突触发棋盘震动', game.shakeT > 0, 'shakeT=' + game.shakeT);
check('冲突放置显示红色波纹', game.fx.length > 0 && game.fx[game.fx.length - 1].kind === 'bad');

var conflictCells0 = game.cells.join('');
var conflictHints0 = game.hintsUsed;
var conflictCoins0 = app.progress.coins();
game._exclude();
check('冲突盘面拒绝排除且不扣资源',
  game.cells.join('') === conflictCells0 &&
  game.hintsUsed === conflictHints0 &&
  app.progress.coins() === conflictCoins0 &&
  app.toast.text === copy.toastExcludeConflict,
  'toast=' + app.toast.text);

var undoBtn = toolOf(G, 'undo');
var restartBtn = toolOf(G, 'restart');
var excludeBtn = toolOf(G, 'exclude');
var hintBtn = toolOf(G, 'hint');

frames(app, 20);
check('重开前计时已推进', game.elapsed > 0.2, 'elapsed=' + game.elapsed.toFixed(2));

tap(undoBtn.cx, undoBtn.cy);
check('撤销回到 X', game.cells[1] === 1, 'cell=' + game.cells[1]);

var beforeRestart = {
  elapsed: game.elapsed,
  moves: game.moves,
  mistakes: game.mistakes,
  hintsUsed: game.hintsUsed
};
tap(restartBtn.cx, restartBtn.cy);
check('重开清空棋盘', game.cells[0] === 0 && game.cells[1] === 0);
check('重开清除 X 动画时间戳', Object.keys(game.markAt).length === 0,
  'markAt=' + Object.keys(game.markAt).join('/'));
check('重开重置计时', game.elapsed < 0.05, 'elapsed=' + game.elapsed.toFixed(3));
check('重开重置步数与失误', game.moves === 0 && game.mistakes === 0);
check('重开有明确提示', app.toast.text === copy.toastRestarted);

tap(undoBtn.cx, undoBtn.cy);
check('撤销恢复重开前盘面', game.cells[0] === 2 && game.cells[1] === 1);
check('撤销重开同时恢复用时/步数/失误/提示',
  Math.abs(game.elapsed - beforeRestart.elapsed) < 0.001 &&
  game.moves === beforeRestart.moves &&
  game.mistakes === beforeRestart.mistakes &&
  game.hintsUsed === beforeRestart.hintsUsed,
  'elapsed=' + game.elapsed.toFixed(3) + ' moves=' + game.moves +
  ' mistakes=' + game.mistakes + ' hints=' + game.hintsUsed);

tap(restartBtn.cx, restartBtn.cy);
check('再次重开清空盘面', game.cells[0] === 0 && game.cells[1] === 0);

frames(app, 30);
check('对局计时在推进', game.elapsed > 0.4, 'elapsed=' + game.elapsed.toFixed(2));

var ticketsBefore = app.progress.tickets();
var catsBefore = countCells(game, 2);
tap(hintBtn.cx, hintBtn.cy);
check('前 10 关提示免费，不扣提示券', app.progress.tickets() === ticketsBefore,
  'tickets=' + app.progress.tickets());
check('免费提示有明确文案', app.toast.text === copy.toastHintFree,
  'toast=' + app.toast.text);
check('提示只放下一只猫', countCells(game, 2) === catsBefore + 1);
check('提示落在答案格', (function () {
  for (var k = 0; k < game.cells.length; k++) {
    if (game.cells[k] !== 2) continue;
    var r = Math.floor(k / game.n);
    var c = k % game.n;
    return game.level.solution[r] === c;
  }
  return false;
})());
check('提示后盘面无冲突', !hasConflict(game));
check('提示计入本局统计', game.hintsUsed === 1 &&
  app.progress.d().stats.hintsUsed >= 1);

// 第二提示：自动排除（按规则推导确定空格，不读答案）
var excludeMarks = game._excludableCells();
var ticketsEx0 = app.progress.tickets();
var coinsEx0 = app.progress.coins();
var hintsEx0 = game.hintsUsed;
check('自动排除能找出当前确定空格',
  excludeMarks.length > 0 &&
  excludeMarks.every(function (mi) { return game.cells[mi] === 0; }),
  'marks=' + excludeMarks.length);
audioLog.length = 0;
tap(excludeBtn.cx, excludeBtn.cy);
check('教学关自动排除免费，不扣券/金币',
  app.progress.tickets() === ticketsEx0 && app.progress.coins() === coinsEx0,
  'tickets=' + app.progress.tickets() + ' coins=' + app.progress.coins());
check('免费排除不写首次付费说明标记',
  app.progress.excludePaidSeen() === false);
check('自动排除一次标出全部确定空格',
  excludeMarks.every(function (mi) { return game.cells[mi] === 1; }) &&
  countCells(game, 1) === excludeMarks.length,
  'marks=' + countCells(game, 1) + ' expected=' + excludeMarks.length);
check('自动排除有明确文案',
  app.toast.text === fmt(copy.toastExcludeFree, excludeMarks.length),
  'toast=' + app.toast.text);
check('自动排除计入提示统计', game.hintsUsed === hintsEx0 + 1);
check('自动排除播放专属音效', audioHas('exclude'));
check('自动排除整组写入撤销栈',
  !!game.undoStack.length &&
  !!game.undoStack[game.undoStack.length - 1].marks);
tap(undoBtn.cx, undoBtn.cy);
check('撤销一次清空整组排除标记',
  countCells(game, 1) === 0 &&
  excludeMarks.every(function (mi) { return game.cells[mi] === 0; }),
  'marks=' + countCells(game, 1));
check('撤销排除不回退已用提示次数', game.hintsUsed === hintsEx0 + 1);

/* ---------------- 4b. 切后台与中断续玩 ---------------- */

console.log('[4b] 切后台与中断续玩');
frames(app, 20); // 保证用时超过 0.5s，续玩提示会展示
var snapshot = game.cells.slice();
var snapshotIndex = game.index;
var elapsedAtHide = game.elapsed;

handlers.hide();
var savedResume = app.progress.getResume(snapshotIndex);
check('切后台保存未完成盘面', !!savedResume && savedResume.cells.join('') === snapshot.join(''),
  'resume=' + (savedResume && savedResume.cells.join('')));
check('切后台立即双写存档', !!store['md:save:v1']);

app.sm.pop();
frames(app, 1);
app.sm.push('game', { levelIndex: snapshotIndex });
frames(app, 1);
game = app.sm.top();

check('重进同关恢复盘面', game.cells.join('') === snapshot.join(''),
  'cells=' + game.cells.join(''));
check('重进同关恢复用时与提示计数', game.elapsed >= elapsedAtHide - 0.02 &&
  game.elapsed < elapsedAtHide + 0.5 && game.hintsUsed === 2,
  'elapsed=' + game.elapsed.toFixed(2) + ' hints=' + game.hintsUsed);
check('续玩不恢复撤销栈', game.undoStack.length === 0);
check('续玩有提示文案', app.toast.text === copy.toastResumed, 'toast=' + app.toast.text);

/* ---------------- 5. 通关、结算与下一关 ---------------- */

console.log('[5] 通关与结算');

// 恢复测试前沿（第 4 节曾临时推到第 7 关）
app.save.data.unlocked = frontierBefore;

// 回到第 1 关：预放猫 + 免费提示直接补齐最后一只
app.sm.pop();
frames(app, 1);
app.progress.clearResume();
app.sm.push('game', { levelIndex: 1 });
frames(app, 1);
game = app.sm.top();
check('重进 L1 仍保留预放猫，且规则卡不再重复', game.givens.length === 3 &&
  countCells(game, 2) === 3 && !game.coach);
var l1Tickets = app.progress.tickets();
var l1Hint = toolOf(game.L, 'hint');
tap(l1Hint.cx, l1Hint.cy);
check('L1 免费提示不扣券', app.progress.tickets() === l1Tickets);
check('按答案摆放后判定通关', game.solvedFlag === true);
check('通关时空白格自动补成 X', game.cells.every(function (v) { return v !== 0; }),
  'cells=' + game.cells.join(''));
check('补 X 不影响猫数量与通关判定',
  countCells(game, 2) === game.n && game.solvedFlag === true,
  'cats=' + countCells(game, 2));
check('结算前记录用时', game.timeMs > 0, 'timeMs=' + game.timeMs);
check('用过提示 → 1 猫爪', game.resultInfo && game.resultInfo.paws === 1);
check('首通金币已到账（20）', app.progress.coins() === 120, 'coins=' + app.progress.coins());
check('通关记录含猫爪与最佳用时', (function () {
  var e = app.progress.d().completed['1'];
  return !!e && e.paws === 1 && e.bestTimeMs > 0;
})());

frames(app, 2);
check('通关先播放庆祝动画再结算',
  game.celebrateT > 0 && sceneName(app) === 'game',
  'celebrateT=' + game.celebrateT.toFixed(2) + ' scene=' + sceneName(app));

frames(app, 50);
check('通关后进入结算页', sceneName(app) === 'result');
var result = app.sm.top();
check('结算数据带下一关', result.info.nextIndex === 2, 'next=' + result.info.nextIndex);
check('结算数据含步数', result.info.moves === game.moves, 'moves=' + result.info.moves);
check('结算页不残留提示 toast', app.toast.text === '');
check('结算副标题占位符全部填充', (function () {
  var fmt = require('../js/core/format');
  return String(fmt(copy.resultSub, 1, game.n, game.n)).indexOf('%') === -1;
})());

var R = app.layout.result();
check('结算按钮在安全区内', R.cta.y + R.cta.h <= app.env.height - app.env.safeBottom + 0.5);
check('结算信息卡不与按钮重叠', R.stats.y + R.stats.h < R.cta.y);
check('结算内容避开胶囊区', R.cat.cy - R.cat.r >= capBottom,
  'catTop=' + (R.cat.cy - R.cat.r) + ' capBottom=' + capBottom);
check('结算主按钮带立体底座', R.ctaDepth > 0, 'depth=' + R.ctaDepth);
check('结算新解锁摘要位于评级与信息卡之间',
  R.unlockY > R.ratingY && R.unlockY < R.stats.y,
  'rating=' + R.ratingY.toFixed(1) + ' unlock=' + R.unlockY.toFixed(1) +
  ' stats=' + R.stats.y.toFixed(1));
check('结算最佳缎带挂在信息卡右上角',
  R.stats.ribbon.x >= R.stats.x &&
  R.stats.ribbon.x + R.stats.ribbon.w <= R.stats.x + R.stats.w + 0.5 &&
  R.stats.ribbon.y < R.stats.y &&
  R.stats.ribbon.y + R.stats.ribbon.h > R.stats.y,
  'ribbon=' + R.stats.ribbon.x.toFixed(1) + ',' + R.stats.ribbon.y.toFixed(1));

// 阶段 4：分阶段入场、逐爪盖章、数字滚动、双层彩纸与角标
result.t = 0;
check('结算分阶段入场：首帧从猫开始',
  result._stage('cat').a === 0 && result._stage('title').a === 0 &&
  result._stage('stats').a === 0);
result.t = 0.1;
check('结算分阶段入场：标题晚于猫',
  result._stage('cat').a > result._stage('title').a &&
  result._stage('title').a > 0 && result._stage('stats').a === 0);
result.t = 0.25;
check('猫爪逐个盖章：第一枚先落',
  result._pawK(0) > 0 && result._pawK(1) === 0 && result._pawK(2) === 0);
result.t = 0.45;
check('猫爪逐个盖章：三枚依次落下',
  result._pawK(0) === 1 && result._pawK(1) > 0 && result._pawK(1) < 1 &&
  result._pawK(2) > 0 && result._pawK(2) < 1);

var fmtResult = require('../js/core/format');
result.t = 0.5;
app.renderer.begin();
result.render(app.renderer);
var resultTextsMid = app.renderer.ctx.texts.slice();
check('结算用时与步数从 0 滚动',
  resultTextsMid.indexOf('00:00') >= 0 && resultTextsMid.indexOf('0') >= 0);

result.t = 1.2;
app.renderer.begin();
result.render(app.renderer);
var resultTextsEnd = app.renderer.ctx.texts.slice();
check('结算数字滚动到最终值',
  resultTextsEnd.indexOf(fmtResult.duration(result.info.timeMs)) >= 0 &&
  resultTextsEnd.indexOf(String(result.info.moves)) >= 0);

// 贴纸层挂在猫头锚点上、先于猫脸绘制；降低动效时只静止不隐藏
check('结算页在猫咪后方绘制庆祝贴纸', (function () {
  var realJoy = drawMod.catJoy;
  var calls = [];
  drawMod.catJoy = function (rr, cx, cy, size, opts) {
    calls.push({ cx: cx, cy: cy, size: size, motion: opts && opts.motion });
    return realJoy(rr, cx, cy, size, opts);
  };
  var st = app.save.data.settings || (app.save.data.settings = {});
  var reduceBefore = st.reduceMotion;
  try {
    st.reduceMotion = false;
    result.t = 1.2;
    app.renderer.begin();
    result.render(app.renderer);
  } finally {
    st.reduceMotion = reduceBefore;
    drawMod.catJoy = realJoy;
  }
  return calls.length === 1 &&
    Math.abs(calls[0].cx - R.cat.cx) < 0.5 &&
    Math.abs(calls[0].cy - R.cat.cy) <= 2.5 * app.layout.s &&
    calls[0].size > 0 &&
    calls[0].motion === true;
})(), 'cat=' + JSON.stringify(R.cat));
check('降低动效时结算贴纸照常绘制但保持静止', (function () {
  var realJoy = drawMod.catJoy;
  var calls = [];
  drawMod.catJoy = function (rr, cx, cy, size, opts) {
    calls.push(opts || {});
    return realJoy(rr, cx, cy, size, opts);
  };
  var st = app.save.data.settings || (app.save.data.settings = {});
  var reduceBefore = st.reduceMotion;
  try {
    st.reduceMotion = true;
    result.t = 1.2;
    app.renderer.begin();
    result.render(app.renderer);
  } finally {
    st.reduceMotion = reduceBefore;
    drawMod.catJoy = realJoy;
  }
  return calls.length === 1 && calls[0].motion === false;
})());
check('新纪录缎带文案已绘制',
  resultTextsEnd.indexOf(copy.resultBestTagNew) >= 0);
check('结算彩纸分远近两层且不超过 24 个', (function () {
  var far = 0;
  var near = 0;
  for (var pi = 0; pi < result.particles.length; pi++) {
    if (result.particles[pi].layer === 0) far++;
    else if (result.particles[pi].layer === 1) near++;
  }
  return result.particles.length === 24 && far === 10 && near === 14;
})());
check('结算展示本局新解锁猫咪与成就', (function () {
  var ResultMod = require('../js/ui/screens/result');
  var temp = new ResultMod(app);
  var info = {};
  for (var k in result.info) if (result.info.hasOwnProperty(k)) info[k] = result.info[k];
  info.newCats = [{ id: 'test', cat: { name: '测试猫' } }];
  info.newAchievements = [{ id: 'first_clear' }];
  temp.enter(info);
  temp.t = 1.2;
  app.renderer.begin();
  temp.render(app.renderer);
  var wanted = fmtResult(copy.resultUnlockBoth,
    fmtResult(copy.resultUnlockCatOne, '测试猫'),
    fmtResult(copy.resultUnlockAchievements, 1));
  var texts = app.renderer.ctx.texts;
  return temp._unlockLabel(info) === wanted && texts.indexOf(wanted) >= 0;
})());
check('结算没有新解锁时不显示摘要', (function () {
  var ResultMod = require('../js/ui/screens/result');
  var temp = new ResultMod(app);
  return temp._unlockLabel({}) === '' &&
    temp._unlockLabel({ newCats: [], newAchievements: [] }) === '';
})());
check('结算奖励只放射一次（重绘不新增粒子）', (function () {
  var before = result.particles.length;
  result.t = 0.62;
  app.renderer.begin();
  result.render(app.renderer);
  app.renderer.begin();
  result.render(app.renderer);
  return result.particles.length === before;
})());
check('结算重复进入会重置动画',
  (function () {
    result.enter(result.info);
    var reset = result.t === 0 && result.particles.length === 24;
    result.t = 1.2;
    app.renderer.begin();
    result.render(app.renderer);
    return reset;
  })());

// 动效未结束时按钮也必须可点击（不锁输入）
result.t = 0;
tap(R.cta.x + R.cta.w / 2, R.cta.y + R.cta.h / 2);
frames(app, 2);
check('入场动效未结束时点击仍生效', sceneName(app) === 'game' && app.sm.top().index === 2);
check('下一关 → 新对局', sceneName(app) === 'game' && app.sm.top().index === 2);
check('新对局计时重置', app.sm.top().elapsed < 0.2, 'elapsed=' + app.sm.top().elapsed.toFixed(2));

var game2 = app.sm.top();
check('L2 规则卡换成“行列各一只”', !!game2.coach && game2.coach.id === 'rowcol');
check('L2 规则条高亮“行列各一”', game2._activeRule() === 1,
  'active=' + game2._activeRule());
if (game2.coach) {
  var coach2 = app.layout.coach();
  tap(coach2.cta.x + coach2.cta.w / 2, coach2.cta.y + coach2.cta.h / 2);
  frames(app, 1);
  check('规则卡关闭后本关规则条仍保持高亮', game2._activeRule() === 1,
    'active=' + game2._activeRule());
}
tap(G.back.cx, G.back.cy);
frames(app, 2);
check('对局 → 地图', sceneName(app) === 'levelmap');
check('地图当前关推进到第 2 关', levelsSvc.current(app.progress) === 2);
check('通关第 1 关只解锁第 2 关', app.progress.isUnlocked(2) && !app.progress.isUnlocked(3));

var map2 = app.sm.top();
var nodes2 = map2._computeNodes();
tap(nodes2[1].x, nodes2[1].y);
frames(app, 20);
check('地图 → 第 2 关对局', sceneName(app) === 'game' && app.sm.top().index === 2);

game2 = app.sm.top();
fillSolution(app, game2);
check('无提示无错格 → 3 猫爪', game2.resultInfo && game2.resultInfo.paws === 3);
check('完美加成金币已到账（+30）', app.progress.coins() === 150, 'coins=' + app.progress.coins());
check('第 2 关记录 3 猫爪', (function () {
  var e = app.progress.d().completed['2'];
  return !!e && e.paws === 3;
})());

frames(app, 50);
check('第 2 关也进入结算', sceneName(app) === 'result');
var result2 = app.sm.top();
check('结算展示首通奖励 30', result2.info.coins === 30, 'coins=' + result2.info.coins);

var R2 = app.layout.result();
tap(R2.map.x + R2.map.w / 2, R2.map.y + R2.map.h / 2);
frames(app, 2);
check('结算 → 返回地图', sceneName(app) === 'levelmap');
check('地图当前关推进到第 3 关', levelsSvc.current(app.progress) === 3);
check('通关第 2 关解锁第 3 关', app.progress.isUnlocked(3) && !app.progress.isUnlocked(4));

// 第 3 关首次出现“每区一猫”规则卡，规则条应切到第 1 张卡
app.sm.push('game', { levelIndex: 3 });
frames(app, 1);
var game3 = app.sm.top();
check('L3 规则卡为“每区一猫”', !!game3.coach && game3.coach.id === 'region');
check('L3 规则条高亮“每区一猫”', game3._activeRule() === 0,
  'active=' + game3._activeRule());
if (game3.coach) {
  var coach3 = app.layout.coach();
  tap(coach3.cta.x + coach3.cta.w / 2, coach3.cta.y + coach3.cta.h / 2);
  frames(app, 1);
}
app.sm.pop();
frames(app, 1);
check('地图可读取历史猫爪评分', app.progress.pawsOf(1) === 1 && app.progress.pawsOf(2) === 3,
  'paws=' + app.progress.pawsOf(1) + '/' + app.progress.pawsOf(2));

// 结算页“下一关”守卫：解锁前沿未覆盖时不能越关
app.sm.push('result', { levelIndex: 3, nextIndex: 999 });
frames(app, 1);
var guardResult = app.sm.top();
check('结算页可构造锁定目标', sceneName(app) === 'result' &&
  guardResult.info.nextIndex === 999);
guardResult._next();
frames(app, 1);
check('结算页不能跳到未解锁关卡', sceneName(app) === 'levelmap' &&
  app.toast.text === copy.toastLocked,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);

// 9×9 关卡：正式包在后续章节，直接从地图压入对局验证大尺寸渲染
var nine = null;
var eight = null;
for (var li = 0; li < levelsSvc.all.length; li++) {
  if (!nine && levelsSvc.all[li].n === 9) nine = levelsSvc.all[li];
  if (!eight && levelsSvc.all[li].n === 8) eight = levelsSvc.all[li];
}
check('关卡包包含 8×8 与 9×9', !!eight && !!nine);
app.sm.push('game', { levelIndex: nine.index });
frames(app, 2);
check('未解锁的 9×9 关卡不能直接进入', sceneName(app) === 'levelmap' &&
  app.toast.text === copy.toastLocked,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);

var nineFrontier = app.save.data.unlocked;
app.save.data.unlocked = nine.index;
app.sm.push('game', { levelIndex: nine.index });
frames(app, 2);
check('前沿覆盖后 9×9 关卡可进入', sceneName(app) === 'game' && app.sm.top().n === 9,
  'n=' + (app.sm.top().n || '?'));
app.save.data.unlocked = nineFrontier;
var G9 = app.layout.game(9);
check('9×9 棋盘不越界', G9.board.y + G9.board.size <= G9.band.y + 0.5,
  'bottom=' + (G9.board.y + G9.board.size).toFixed(1) + ' band=' + G9.band.y.toFixed(1));
check('9×9 格子边长 ≥ 28px', G9.geom.tile >= 28, 'tile=' + G9.geom.tile.toFixed(1));
check('9×9 使用单行规则条', G9.collapsed === true);
check('9×9 仍为三块等宽规则卡',
  G9.rules.x + G9.rules.cardW * 3 + G9.rules.gap * 2 <=
    G9.rules.x + G9.rules.w + 0.5);
check('9×9 工具胶囊不越界',
  G9.tools.length === 4 &&
  G9.tools[0].capsule.x >= 0 &&
  G9.tools[G9.tools.length - 1].capsule.x +
    G9.tools[G9.tools.length - 1].capsule.w <= app.env.width + 0.5);
var G8 = app.layout.game(8);
check('8×8 棋盘布局可用', G8.board.y + G8.board.size <= G8.band.y + 0.5 &&
  G8.geom.tile >= 28, 'tile=' + G8.geom.tile.toFixed(1));
frames(app, 5);

/* ---------------- 6. 存档 ---------------- */

console.log('[6] 存档');
app.save.flushHard();
check('主槽已写入', !!store['md:save:v1']);

var Save = require('../js/services/save');
var save2 = new Save();
var data2 = save2.load();
check('重新载入后进度仍在', !!data2.completed['1'] && !!data2.completed['2']);
check('重新载入后猫爪仍在', data2.completed['1'].paws === 1 && data2.completed['2'].paws === 3);
check('重新载入后最佳用时仍在', data2.completed['2'].bestTimeMs > 0);
check('重新载入后资源仍在（教学提示免费）', data2.coins === 150 && data2.tickets === 3,
  'coins=' + data2.coins + ' tickets=' + data2.tickets);
check('统计包含提示与对局时长', data2.stats.hintsUsed === 3 && data2.stats.playedMs > 0,
  'hints=' + data2.stats.hintsUsed);
check('schema 校验生效', data2.schema === 4);

var save3 = new Save();
store['md:save:v1'] = 'not-json-object';
save3.load();
check('主槽损坏时回退备份', save3.data.schema === 4 && !!save3.data.completed['2']);
store['md:save:v1'] = app.save.data;

// schema 1（旧 200 关）→ schema 4：旧前 30 关已被教学曲线替换
var dropped = Save.normalize({
  schema: 1,
  coins: 77,
  tickets: 2,
  unlocked: 4,
  lastLevel: 3,
  completed: {
    '1': { at: 1, tries: 1, paws: 2, bestTimeMs: 1000 },
    '2': { at: 2, tries: 1, paws: 3, bestTimeMs: 900 },
    '3': { at: 3, tries: 1, paws: 1, bestTimeMs: 800 }
  },
  stats: { catsPlaced: 10 }
});
check('旧档 schema1 迁移到 schema4', dropped.schema === 4 && dropped.coins === 77);
check('旧档主线按新内容重置', Object.keys(dropped.completed).length === 0 &&
  dropped.unlocked === 1 && dropped.lastLevel === 1 && dropped.resume.index === 0,
  'completed=' + Object.keys(dropped.completed).length +
  ' unlocked=' + dropped.unlocked + ' last=' + dropped.lastLevel);
check('旧档侧线资源与统计保留', dropped.tickets === 2 && dropped.stats.catsPlaced === 10,
  'tickets=' + dropped.tickets + ' cats=' + dropped.stats.catsPlaced);

// 旧 300 关全通档：不得把旧前沿/通关记录挂到新 600 关题面
var fullLegacy = Save.normalize({
  schema: 1,
  coins: 88,
  unlocked: 301,
  lastLevel: 300,
  completed: { '200': { at: 1, tries: 1, paws: 3, bestTimeMs: 5000 } }
});
check('旧 300 关全通档不越界到新内容', fullLegacy.unlocked === 1 &&
  Object.keys(fullLegacy.completed).length === 0 && fullLegacy.coins === 88,
  'unlocked=' + fullLegacy.unlocked + ' completed=' + Object.keys(fullLegacy.completed).length);

// 当前内容版本的续玩数据：合法盘面保留，损坏盘面丢弃
var CURRENT_CONTENT = Save.defaults().contentVersion;
var lvResumeIndex = 41;
var lvResume = levelsIndex.get(lvResumeIndex);
var cleanCells = [];
for (var ci = 0; ci < lvResume.n * lvResume.n; ci++) cleanCells.push(ci % 3);
var resumedData = Save.normalize({
  schema: 4,
  contentVersion: CURRENT_CONTENT,
  unlocked: 41,
  lastLevel: 41,
  completed: { '41': { at: 1, tries: 1, paws: 2, bestTimeMs: 1000 } },
  resume: { index: lvResumeIndex, n: lvResume.n, cells: cleanCells,
    timeMs: 1234, moves: 5, mistakes: 1, hintsUsed: 0 }
});
check('当前版本合法续玩数据可通过存档校验', resumedData.resume.index === lvResumeIndex &&
  resumedData.resume.cells.length === lvResume.n * lvResume.n && resumedData.resume.timeMs === 1234 &&
  resumedData.resume.moves === 5 && !!resumedData.completed['41'],
  'new=' + lvResumeIndex);
var badResumeData = Save.normalize({
  schema: 4,
  contentVersion: CURRENT_CONTENT,
  unlocked: 41,
  lastLevel: 41,
  resume: { index: lvResumeIndex, n: lvResume.n, cells: [9, 9],
    timeMs: 1, moves: 1, mistakes: 0, hintsUsed: 0 }
});
check('非法续玩数据被丢弃', badResumeData.resume.index === 0 && badResumeData.resume.cells.length === 0);

/* ---------------- 6b. S5 服务层 ---------------- */

console.log('[6b] S5 服务层（每日 / 签到 / 图鉴 / 成就 / 商店）');
(function () {
  var clock = require('../js/core/clock');
  var date = require('../js/core/date');
  var config = require('../js/data/config');
  var ProgressSvc = require('../js/services/progress');
  var DailySvc = require('../js/services/daily');
  var SigninSvc = require('../js/services/signin');
  var CollectionSvc = require('../js/services/collection');
  var AchievementsSvc = require('../js/services/achievements');
  var ShopSvc = require('../js/services/shop');
  var catData = require('../js/data/cats');
  var dailyRaw = require('../levels/daily-365');

  function makeS5(seed) {
    var save = {
      data: Save.defaults(),
      dirty: false,
      touch: function () { this.dirty = true; }
    };
    if (seed) {
      for (var k in seed) {
        if (seed.hasOwnProperty(k)) save.data[k] = seed[k];
      }
    }
    var progress = new ProgressSvc(save);
    var daily = new DailySvc(progress);
    var signin = new SigninSvc(progress, daily);
    var collection = new CollectionSvc(progress);
    var achievements = new AchievementsSvc(progress, collection);
    var shop = new ShopSvc(progress);
    return {
      save: save,
      progress: progress,
      daily: daily,
      signin: signin,
      collection: collection,
      achievements: achievements,
      shop: shop
    };
  }

  var REAL_NOW = function () { return Date.now(); };
  function at(y, m, d, h) {
    return new Date(y, m - 1, d, h || 10, 0, 0, 0).getTime();
  }
  function setDay(y, m, d) {
    clock.setSource(function () { return at(y, m, d); });
  }

  try {
    /* ---- 日历题库与选关 ---- */
    check('每日题库 365 道（312 T3 + 53 T4）',
      dailyRaw.t3.length === 312 && dailyRaw.t4.length === 53,
      't3=' + dailyRaw.t3.length + ' t4=' + dailyRaw.t4.length);
    check('每日题 ID 全库唯一', (function () {
      var seen = {};
      var dup = 0;
      var pools = [dailyRaw.t3, dailyRaw.t4];
      for (var p = 0; p < pools.length; p++) {
        for (var i = 0; i < pools[p].length; i++) {
          if (seen[pools[p][i].id]) dup++;
          seen[pools[p][i].id] = true;
        }
      }
      return dup === 0;
    })());

    var poolSvc = makeS5();
    var sameA = poolSvc.daily.level('2026-11-19');
    var sameB = poolSvc.daily.level('2026-11-19');
    check('同一日期取题稳定（全设备同题）', sameA && sameB && sameA.id === sameB.id &&
      sameA.dailySlot === sameB.dailySlot, 'id=' + (sameA && sameA.id));
    check('周日使用 T4 池', date.isSunday('2026-11-22') &&
      poolSvc.daily.level('2026-11-22').dailyPool === 't4');
    check('工作日使用 T3 池', poolSvc.daily.level('2026-11-19').dailyPool === 't3');

    var poolLevel = poolSvc.daily.level('2026-11-19');
    var poolCats = [];
    for (var pr = 0; pr < poolLevel.n; pr++) poolCats.push(pr * poolLevel.n + poolLevel.solution[pr]);
    check('每日题面解码后可通过运行时规则',
      rulesMod.analyze(poolCats, poolLevel.n,
        runtimeGen.decodeRegions(poolLevel.regions, poolLevel.n)).solved);

    /* ---- 每日挑战：发奖 / 连胜 / 重玩 ---- */
    var dl = makeS5();
    var dlCoins0 = dl.progress.coins();
    setDay(2026, 11, 17);
    var day1 = dl.daily.complete({ timeMs: 60000, paws: 3 });
    check('每日首通发基础金币与连胜加成',
      day1.ok && day1.streak === 1 &&
      day1.coins === config.DAILY_BASE_COINS + config.DAILY_STREAK_STEP,
      'coins=' + day1.coins);
    check('每日通关发放 1–2 枚碎片',
      day1.fragments >= config.DAILY_FRAGMENT_MIN && day1.fragments <= config.DAILY_FRAGMENT_MAX,
      'fragments=' + day1.fragments);
    check('每日奖励到账并写入历史',
      dl.progress.coins() === dlCoins0 + day1.coins &&
      dl.progress.fragments() === day1.fragments && dl.daily.isCleared('2026-11-17'));

    var replaySameDay = dl.daily.complete({ timeMs: 1, paws: 3 });
    check('同日重玩不重复发奖',
      replaySameDay.replay === true && replaySameDay.coins === 0 &&
      dl.progress.coins() === dlCoins0 + day1.coins);

    setDay(2026, 11, 18);
    var day2 = dl.daily.complete({ timeMs: 50000, paws: 3 });
    check('连续第二天连胜 +1，奖励递增',
      day2.ok && day2.streak === 2 &&
      day2.coins === config.DAILY_BASE_COINS + config.DAILY_STREAK_STEP * 2,
      'streak=' + day2.streak + ' coins=' + day2.coins);

    setDay(2026, 11, 19);
    var day3 = dl.daily.complete({ timeMs: 40000, paws: 3 });
    check('连续第三天累计连胜与最佳', day3.streak === 3 && dl.daily.bestStreak() === 3 &&
      dl.daily.totalDays() === 3);

    setDay(2026, 11, 21);
    var broken = dl.daily.complete({ timeMs: 30000, paws: 3 });
    check('跳过一天后连胜重置为 1', broken.streak === 1 && broken.coins ===
      config.DAILY_BASE_COINS + config.DAILY_STREAK_STEP, 'streak=' + broken.streak);
    check('历史只保留已通关日期', Object.keys(dl.save.data.daily.history).length === 4);

    /* ---- 每日挑战：当日续玩盘面 ---- */
    setDay(2026, 11, 19);
    var pendingDl = makeS5();
    var pendingLevel = pendingDl.daily.level('2026-11-19');
    var pendingCells = [];
    for (var pci = 0; pci < pendingLevel.n * pendingLevel.n; pci++) pendingCells.push(0);
    pendingCells[pendingLevel.solution[0]] = 2;
    pendingDl.daily.savePending({
      date: '2026-11-19',
      n: pendingLevel.n,
      cells: pendingCells,
      timeMs: 4200,
      moves: 3,
      mistakes: 1,
      hintsUsed: 0
    });
    var pendingSaved = pendingDl.daily.pendingFor('2026-11-19');
    check('每日挑战可保存当日盘面',
      !!pendingSaved && pendingSaved.cells[pendingLevel.solution[0]] === 2 &&
      pendingSaved.moves === 3 && pendingDl.daily.status().pending === true);
    var pendingNorm = Save.normalize(pendingDl.save.data);
    check('每日续玩盘面可通过存档校验',
      !!pendingNorm.daily.pending &&
      pendingNorm.daily.pending.date === '2026-11-19' &&
      pendingNorm.daily.pending.cells.length === pendingLevel.n * pendingLevel.n &&
      pendingNorm.daily.pending.timeMs === 4200);
    check('每日续玩不占用主线单槽',
      pendingNorm.resume.index === 0 && pendingNorm.resume.cells.length === 0);
    pendingDl.daily.complete({ date: '2026-11-19', timeMs: 4200, paws: 2 });
    check('完成每日挑战后清除续玩盘面',
      !pendingDl.daily.pendingFor('2026-11-19') && pendingDl.daily.status().pending === false);

    /* ---- 改时间：止损式守护 ---- */
    var guard = makeS5();
    setDay(2026, 11, 20);
    guard.daily.complete({ timeMs: 1000, paws: 1 });
    var guardCoins = guard.progress.coins();
    setDay(2026, 11, 19);
    var gRes = guard.daily.complete({ timeMs: 1000, paws: 3 });
    check('时钟回拨当天不发奖、不计连胜',
      gRes.ok === false && gRes.guarded === true && guard.daily.guarded() &&
      guard.progress.coins() === guardCoins);
    setDay(2026, 11, 21);
    check('回拨守护只标记当天', guard.daily.guarded() === false);
    var gNext = guard.daily.complete({ timeMs: 1000, paws: 3 });
    check('次日恢复正常发奖', gNext.ok === true && gNext.guarded === false);

    /* ---- 签到：7 日循环 / 里程碑 / 补签 ---- */
    var si = makeS5();
    var R = config.SIGNIN_REWARDS;
    var siCoins0 = si.progress.coins();
    var siTickets0 = si.progress.tickets();
    var siFrags0 = si.progress.fragments();

    setDay(2026, 11, 10);
    var c1 = si.signin.claim();
    check('签到第 1 天领取', c1.ok && c1.day === 1 && c1.streak === 1 &&
      si.progress.coins() === siCoins0 + R[0].coins, 'coins=' + si.progress.coins());
    setDay(2026, 11, 11);
    var c2 = si.signin.claim();
    check('签到第 2 天连续', c2.ok && c2.day === 2 && c2.streak === 2);
    setDay(2026, 11, 12);
    var c3 = si.signin.claim();
    check('签到第 3 天发提示券', c3.ok && c3.day === 3 && c3.tickets === 1 &&
      si.progress.tickets() === siTickets0 + 1);
    setDay(2026, 11, 13);
    si.signin.claim();
    setDay(2026, 11, 14);
    si.signin.claim();
    setDay(2026, 11, 15);
    si.signin.claim();
    setDay(2026, 11, 16);
    var c7 = si.signin.claim();

    var expectedCoins = siCoins0;
    for (var i = 0; i < 7; i++) expectedCoins += R[i].coins;
    expectedCoins += 50; // 7 日累计里程碑
    check('签到第 7 天发金币/券/碎片并触发里程碑',
      c7.ok && c7.day === 7 && c7.fragments === 1 && c7.tickets === 1 &&
      c7.milestones.length === 1 && c7.milestones[0].days === 7,
      'milestones=' + c7.milestones.length);
    check('签到 7 日总账正确',
      si.progress.coins() === expectedCoins &&
      si.progress.tickets() === siTickets0 + 3 &&
      si.progress.fragments() === siFrags0 + 1,
      'coins=' + si.progress.coins() + ' tickets=' + si.progress.tickets());
    check('里程碑不可重复领取', si.signin.milestones()[0].claimed === true &&
      si.save.data.signin.claimedMilestones['7'] === true);
    check('7 日循环全部标记已完成', si.signin.week().every(function (w) { return w.done; }));

    // 漏签 1 天：需补签卡，补签后连续；本周第二次补签受限
    setDay(2026, 11, 18);
    var missSt = si.signin.status();
    check('漏签 1 天且无卡时不能补签',
      missSt.gap === 2 && missSt.missed === true && missSt.canMakeup === false &&
      missSt.makeupCards === 0);
    si.progress.addMakeupCards(1);
    check('有补签卡后允许补签', si.signin.status().canMakeup === true);
    var mk = si.signin.makeup();
    check('补签昨天并消耗 1 张卡', mk.ok && mk.day === 1 && mk.streak === 8 &&
      si.progress.makeupCards() === 0 &&
      si.save.data.signin.lastDate === '2026-11-17' &&
      si.save.data.signin.history['2026-11-17'].makeup === 1,
      'streak=' + mk.streak);
    var c18 = si.signin.claim();
    check('补签后当天继续连续', c18.ok && c18.day === 2 && c18.streak === 9 &&
      si.signin.status().totalDays === 9);
    setDay(2026, 11, 19);
    si.signin.claim();
    setDay(2026, 11, 21);
    si.progress.addMakeupCards(1);
    var weekSt = si.signin.status();
    check('同一自然周补签次数受限',
      weekSt.gap === 2 && weekSt.canMakeup === false && weekSt.makeupCards === 1);
    check('超限时补签接口拒绝', si.signin.makeup().ok === false);

    // 漏签多天：补签不处理，重新从第 1 天开始
    var si2 = makeS5();
    setDay(2026, 11, 10);
    si2.signin.claim();
    setDay(2026, 11, 13);
    check('漏签多天标记 missed', si2.signin.status().missed === true);
    var resetClaim = si2.signin.claim();
    check('漏签多天后签到从第 1 天重新开始',
      resetClaim.ok && resetClaim.day === 1 && resetClaim.streak === 1);

    // 改时间守护：签到同样受 daily 回拨标记保护
    var si3 = makeS5();
    setDay(2026, 11, 10);
    si3.signin.claim();
    var si3Coins = si3.progress.coins();
    setDay(2026, 11, 12);
    si3.daily.noteSeen();
    setDay(2026, 11, 11);
    var blocked = si3.signin.claim();
    check('时钟回拨当天签到不发奖',
      blocked.ok === false && blocked.reason === 'guarded' &&
      si3.progress.coins() === si3Coins);

    /* ---- 图鉴：阈值 / 出战 / 合成 ---- */
    var col = makeS5();
    check('初始无猫解锁', col.collection.refresh().length === 0 && col.collection.count() === 0);
    for (var ci = 1; ci <= 29; ci++) col.progress.completeLevel(ci, { paws: 1, timeMs: 1000 });
    col.collection.refresh();
    check('通关 1 关解锁墨墨并自动出战',
      col.collection.isUnlocked('mo') && col.collection.equippedId() === 'mo');
    check('29 关时未提前解锁奶糖', !col.collection.isUnlocked('naitang'));
    col.progress.completeLevel(30, { paws: 1, timeMs: 1000 });
    col.collection.refresh();
    check('满 30 关精确解锁奶糖', col.collection.isUnlocked('naitang'));
    check('未到 60 关的橘座仍锁定', !col.collection.isUnlocked('juzuo'));

    col.save.data.signin.totalDays = 7;
    col.collection.refresh();
    check('签到 7 天解锁抹茶', col.collection.isUnlocked('mocha'));
    col.save.data.daily.total = 7;
    col.collection.refresh();
    check('每日 7 天解锁奶茶', col.collection.isUnlocked('naicha'));
    for (var ai = 0; ai < 6; ai++) {
      col.save.data.achievements[config.ACHIEVEMENTS[ai].id] = { unlockedAt: 1, claimedAt: 0 };
    }
    col.collection.refresh();
    check('达成 6 个成就解锁乌云', col.collection.isUnlocked('wuyun'));

    col.save.data.fragments = 2;
    var craftFail = col.collection.craft('jiaotang');
    check('碎片不足不能合成', craftFail.ok === false && craftFail.reason === 'fragments');
    col.progress.addFragments(1);
    var craftOk = col.collection.craft('jiaotang');
    check('3 碎片合成焦糖并扣除碎片',
      craftOk.ok && col.collection.isUnlocked('jiaotang') && col.progress.fragments() === 0);
    check('已解锁猫不可重复合成', col.collection.craft('jiaotang').reason === 'owned');
    check('非合成猫不可合成', col.collection.craft('juzuo').reason === 'not_craft');
    check('可切换已解锁的出战猫',
      col.collection.equip('naitang') && col.collection.equippedCat().id === 'naitang');
    check('未解锁猫不能出战', col.collection.equip('yecha') === false);
    check('图鉴共 16 只', col.collection.total() === 16 && catData.all.length === 16);

    /* ---- 成就：只标记，手动领取 ---- */
    var ac = makeS5();
    ac.progress.completeLevel(1, { paws: 2, timeMs: 1000 });
    var achCoins0 = ac.progress.coins();
    ac.achievements.check();
    check('首通成就自动标记', ac.achievements.isUnlocked('first_clear'));
    check('可领取成就数只统计未领', ac.achievements.claimableCount() === 1,
      'claimable=' + ac.achievements.claimableCount());
    check('标记成就不自动发金币', ac.progress.coins() === achCoins0);
    var claimA = ac.achievements.claim('first_clear');
    check('领取后不再计入可领取', ac.achievements.claimableCount() === 0);
    check('手动领取成就发奖', claimA.ok && claimA.coins === 50 &&
      ac.progress.coins() === achCoins0 + 50);
    check('成就不可重复领取', ac.achievements.claim('first_clear').reason === 'claimed');
    check('未达成成就不可领取', ac.achievements.claim('clear_50').reason === 'locked');

    for (var pi = 1; pi <= 20; pi++) ac.progress.completeLevel(pi, { paws: 3, timeMs: 1000 });
    ac.achievements.check();
    check('20 个三爪成就达成', ac.achievements.isUnlocked('perfect_20'));
    check('成就进度按目标封顶',
      ac.achievements.progressOf(ac.achievements.getDef('clear_50')).current === 20);

    for (var si2i = 0; si2i < 8; si2i++) ac.save.data.collection.unlocked[catData.all[si2i].id] = 1;
    ac.save.data.daily.total = 7;
    ac.save.data.signin.totalDays = 7;
    var coinsBeforeBatch = ac.progress.coins();
    ac.achievements.check();
    check('图鉴 / 每日 / 签到成就达成',
      ac.achievements.isUnlocked('collection_8') &&
      ac.achievements.isUnlocked('daily_7') &&
      ac.achievements.isUnlocked('signin_7'));
    check('批量标记仍不发金币', ac.progress.coins() === coinsBeforeBatch);
    var ticketsBeforeClaim = ac.progress.tickets();
    var claimP = ac.achievements.claim('perfect_20');
    check('带券成就领取同时发券',
      claimP.ok && claimP.tickets === 1 && ac.progress.tickets() === ticketsBeforeClaim + 1);

    /* ---- 商店：扣币 / 售罄 / 换肤 ---- */
    var sh = makeS5();
    var shCoins = sh.progress.coins();
    var shTickets = sh.progress.tickets();
    var buyTicket = sh.shop.buy('ticket');
    check('商店购买提示券',
      buyTicket.ok && sh.progress.tickets() === shTickets + 1 &&
      sh.progress.coins() === shCoins - 45);
    var shCoinsAfter = sh.progress.coins();
    var buyPoor = sh.shop.buy('makeup');
    check('金币不足时购买失败且不扣款',
      buyPoor.ok === false && buyPoor.reason === 'coins' &&
      sh.progress.coins() === shCoinsAfter && sh.progress.makeupCards() === 0);

    var sh2 = makeS5({ coins: 1200 });
    var m1 = sh2.shop.buy('skin-mint');
    check('购买皮肤并立即使用',
      m1.ok && sh2.progress.coins() === 900 &&
      sh2.shop.ownsSkin('skin-mint') && sh2.progress.currentSkin() === 'skin-mint');
    check('已拥有皮肤不再出售', sh2.shop.isSoldOut(sh2.shop.item('skin-mint')) &&
      sh2.shop.buy('skin-mint').reason === 'owned');
    check('可切回已拥有的基础皮肤', sh2.shop.useSkin('cream') &&
      sh2.progress.currentSkin() === 'cream');
    check('未拥有皮肤不能使用', sh2.shop.useSkin('skin-night') === false);
    var night = sh2.shop.buy('skin-night');
    check('购买第二款皮肤切换成功',
      night.ok && sh2.progress.coins() === 100 &&
      sh2.progress.currentSkin() === 'skin-night');
    var makeupBuy = sh2.shop.buy('makeup');
    check('购买补签卡并清空余额',
      makeupBuy.ok && sh2.progress.coins() === 0 && sh2.progress.makeupCards() === 1);
    check('所有货币始终非负',
      sh2.progress.coins() >= 0 && sh2.progress.tickets() >= 0 &&
      sh2.progress.makeupCards() >= 0 && sh2.progress.fragments() >= 0);
    check('商店共 5 个商品', sh.shop.items().length === 5);
  } finally {
    clock.setSource(REAL_NOW);
  }
})();

/* ---------------- 6b2. 章节解锁与无尽模式服务 ---------------- */

console.log('[6b2] 章节解锁与无尽模式服务');
(function () {
  var clock = require('../js/core/clock');
  var config = require('../js/data/config');
  var ProgressSvc = require('../js/services/progress');
  var EndlessSvc = require('../js/services/endless');
  var REAL_NOW = function () { return Date.now(); };

  function makeServices() {
    var save = {
      data: Save.defaults(),
      dirty: false,
      touch: function () { this.dirty = true; }
    };
    var progress = new ProgressSvc(save);
    var endless = new EndlessSvc(progress);
    return { save: save, progress: progress, endless: endless };
  }

  // 章节制解锁：1–40 顺序，之后整章开放、20/20 才推进
  var cu = makeServices();
  check('新档只解锁第 1 关',
    cu.progress.isUnlocked(1) && !cu.progress.isUnlocked(2));
  for (var ci = 1; ci <= 39; ci++) {
    cu.progress.completeLevel(ci, { timeMs: 1000, paws: 1 });
  }
  check('第 1 章 20/20 后第 2 章开放且未越过第 3 章',
    cu.progress.chapterCompleted(1) &&
    cu.save.data.unlocked === 40 &&
    cu.progress.isUnlocked(21) && !cu.progress.isUnlocked(41) &&
    !cu.progress.chapterCompleted(2),
    'unlocked=' + cu.save.data.unlocked);
  cu.progress.completeLevel(40, { timeMs: 1000, paws: 1 });
  check('第 2 章 20/20 后整章开放第 3 章',
    cu.progress.chapterCompleted(2) &&
    cu.save.data.unlocked === 60 &&
    cu.progress.isUnlocked(41) && cu.progress.isUnlocked(60) &&
    !cu.progress.isUnlocked(61),
    'unlocked=' + cu.save.data.unlocked);
  check('第 2 章完成满足无尽解锁条件', cu.endless.unlocked() === true);

  var c3 = makeServices();
  c3.save.data.unlocked = 60;
  for (var c3i = 41; c3i <= 59; c3i++) {
    c3.progress.completeLevel(c3i, { timeMs: 1000, paws: 1 });
  }
  check('第 3 章未满 20 关不推进前沿', c3.save.data.unlocked === 60);
  check('本章未完成时下一关落在本章缺口',
    c3.progress.nextPlayable(50) === 60);
  c3.progress.completeLevel(60, { timeMs: 1000, paws: 1 });
  check('第 3 章 20/20 后推进到第 4 章末尾', c3.save.data.unlocked === 80);
  check('章节完成后下一关指向下一章起点',
    c3.progress.nextPlayable(60) === 61);

  var e0 = makeServices();
  check('未完成第 2 章时无尽模式锁定', e0.endless.unlocked() === false);
  for (var ei = 41; ei <= 80; ei++) {
    e0.save.data.completed[ei] = { at: 0, tries: 1, paws: 1, bestTimeMs: 0 };
  }
  check('累计 40 关通关也可解锁无尽', e0.endless.unlocked() === true);

  // 模式与节奏
  var em = makeServices().endless;
  check('无尽默认限时模式且只接受两种模式',
    em.mode() === 'timed' &&
    em.setMode('casual') === 'casual' &&
    em.mode() === 'casual' &&
    em.setMode('fast') === 'casual');
  check('各尺寸限时 90/120/150/180 秒',
    em.secondsFor(6) === 90 && em.secondsFor(7) === 120 &&
    em.secondsFor(8) === 150 && em.secondsFor(9) === 180);
  check('层数分段 8/20/35 切换尺寸',
    em.sizeForFloor(0) === 6 && em.sizeForFloor(7) === 6 &&
    em.sizeForFloor(8) === 7 && em.sizeForFloor(19) === 7 &&
    em.sizeForFloor(20) === 8 && em.sizeForFloor(34) === 8 &&
    em.sizeForFloor(35) === 9 && em.sizeForFloor(99) === 9);

  // 同一日期全设备同题序、同尺寸当天不重复、只用第 41 关后的题目
  try {
    clock.setSource(function () {
      return new Date(2026, 11, 9, 10, 0, 0, 0).getTime();
    });
    var ea = makeServices().endless;
    var eb = makeServices().endless;
    var sameOrder = true;
    var sizeOk = true;
    var unique6 = {};
    var unique7 = {};
    var unique8 = {};
    var unique9 = {};
    for (var fi = 0; fi < 42; fi++) {
      var la = ea.levelAt(fi);
      var lb = eb.levelAt(fi);
      var want = fi < 8 ? 6 : fi < 20 ? 7 : fi < 35 ? 8 : 9;
      if (!la || !lb || la.id !== lb.id) sameOrder = false;
      if (!la || la.n !== want || la.index <= config.ENDLESS_UNLOCK_CLEARS) sizeOk = false;
      if (la) {
        var bucket = la.n === 6 ? unique6 : la.n === 7 ? unique7 :
          la.n === 8 ? unique8 : unique9;
        if (bucket[la.id]) sizeOk = false;
        bucket[la.id] = true;
      }
    }
    check('同一天所有设备生成同一无尽题序', sameOrder);
    check('无尽题序按 6→7→8→9 分档且当天不重复、不取前 40 关',
      sizeOk);
    check('无尽题库覆盖第 41–600 关', ea.poolSize() === 560,
      'pool=' + ea.poolSize());
  } finally {
    clock.setSource(REAL_NOW);
  }

  // 本机最佳 / 今日最佳
  var er = makeServices();
  var end = er.endless;
  var r1 = end.recordRun('timed', 5, 100000);
  check('记录层数与用时并同时更新最佳/今日',
    r1.newBest && r1.newToday &&
    end.best('timed').floors === 5 &&
    end.today('timed').floors === 5);
  var r2 = end.recordRun('timed', 4, 50000);
  check('更少层数不覆盖最佳',
    !r2.newBest && !r2.newToday &&
    end.best('timed').floors === 5);
  var r3 = end.recordRun('timed', 5, 90000);
  check('同层数更快刷新成绩',
    r3.newBest && r3.newToday &&
    end.best('timed').timeMs === 90000);
  var r4 = end.recordRun('timed', 6, 120000);
  check('更多层数刷新本机最佳', r4.newBest &&
    end.best('timed').floors === 6);
  end.recordRun('casual', 2, 30000);
  check('限时与悠闲成绩互相隔离',
    end.best('timed').floors === 6 &&
    end.best('casual').floors === 2);

  try {
    clock.setSource(function () {
      return new Date(2026, 11, 9, 10, 0, 0, 0).getTime();
    });
    var ed = makeServices().endless;
    ed.recordRun('timed', 3, 30000);
    clock.setSource(function () {
      return new Date(2026, 11, 10, 10, 0, 0, 0).getTime();
    });
    check('跨零点今日成绩清空、本机最佳保留',
      ed.today('timed').floors === 0 &&
      ed.best('timed').floors === 3 &&
      ed.todayValue('timed') === null);
  } finally {
    clock.setSource(REAL_NOW);
  }

  // 逐层金币与每日封顶
  var eco = makeServices();
  var coinBefore = eco.progress.coins();
  var gained = 0;
  for (var gi = 0; gi < 25; gi++) gained += eco.endless.awardFloor();
  check('每层 6 金币、每日封顶 120',
    gained === 120 &&
    eco.progress.coins() - coinBefore === 120 &&
    eco.endless.awardFloor() === 0,
    'gained=' + gained + ' coins=' + (eco.progress.coins() - coinBefore));
})();

/* ---------------- 6c. S5 存档 ---------------- */

console.log('[6c] S5 存档迁移与清洗');
check('默认 schema 为 4', Save.defaults().schema === 4);
check('默认未看过玩法说明', Save.defaults().guideSeen === false);
check('默认未看过首次付费排除说明',
  Save.defaults().excludePaidSeen === false &&
  Save.normalize({ schema: 3 }).excludePaidSeen === false);
check('首次付费排除标记按布尔清洗',
  Save.normalize({ schema: 4, excludePaidSeen: true }).excludePaidSeen === true &&
  Save.normalize({ schema: 4, excludePaidSeen: 'yes' }).excludePaidSeen === false);
check('玩法说明状态按布尔清洗',
  Save.normalize({ schema: 3, guideSeen: true }).guideSeen === true &&
  Save.normalize({ schema: 3, guideSeen: 'yes' }).guideSeen === false);
check('日历日期校验拒绝不存在的日期',
  require('../js/core/date').isKey('2026-02-30') === false &&
  require('../js/core/date').isKey('2026-13-40') === false &&
  require('../js/core/date').isKey('2026-02-28') === true);

var mig3 = Save.normalize({ schema: 2, coins: 321, tickets: 7 });
check('schema2 存档补全 S5 默认结构',
  mig3.schema === 4 && mig3.coins === 321 && mig3.tickets === 7 &&
  mig3.makeupCards === 0 && mig3.fragments === 0 &&
  !!mig3.daily && !!mig3.signin && !!mig3.collection &&
  !!mig3.achievements && mig3.cosmetics.current === 'cream');

var hist40 = {};
for (var hi = 0; hi < 40; hi++) {
  hist40[require('../js/core/date').add('2026-01-01', hi)] = {
    coins: 10, fragments: 1, timeMs: 1, paws: 3, streak: 1
  };
}
hist40['bad'] = { coins: 1 };
var cleanSave = Save.normalize({
  schema: 3,
  daily: { history: hist40, timeGuardDate: '2026-13-40' },
  signin: { history: hist40 },
  collection: { unlocked: { mo: 1, dragon: 1 }, equipped: 'dragon' },
  achievements: { first_clear: { unlockedAt: 1, claimedAt: 2 }, hack: { unlockedAt: 1 } },
  cosmetics: { skins: { cream: true, 'skin-rainbow': true }, current: 'skin-rainbow' }
});
check('每日历史只保留最近 31 天',
  Object.keys(cleanSave.daily.history).length === 31 &&
  !cleanSave.daily.history['2026-01-01'] && !!cleanSave.daily.history['2026-02-09'],
  'len=' + Object.keys(cleanSave.daily.history).length);
check('非法日期与非法守护日被丢弃',
  !cleanSave.daily.history.bad && cleanSave.daily.timeGuardDate === '');
check('未知猫与非法出战猫被丢弃',
  !!cleanSave.collection.unlocked.mo && !cleanSave.collection.unlocked.dragon &&
  cleanSave.collection.equipped === '');
check('未知成就被丢弃、已知成就保留',
  !!cleanSave.achievements.first_clear && !cleanSave.achievements.hack);
check('未知皮肤被丢弃并回退默认皮肤',
  !!cleanSave.cosmetics.skins.cream && !cleanSave.cosmetics.skins['skin-rainbow'] &&
  cleanSave.cosmetics.current === 'cream');

var s5Persist = Save.normalize({
  schema: 3,
  coins: 222,
  tickets: 9,
  makeupCards: 2,
  fragments: 4,
  daily: {
    date: '2026-11-19', streak: 4, bestStreak: 6, total: 9, claimed: true,
    history: { '2026-11-19': { coins: 110, fragments: 2, timeMs: 30000, paws: 3, streak: 4 } },
    lastSeenTs: 1700000000000
  },
  signin: {
    lastDate: '2026-11-19', streak: 5, cycleDay: 5, totalDays: 12,
    claimedMilestones: { '7': true },
    history: { '2026-11-19': { coins: 60, tickets: 0, day: 5, makeup: 0 } }
  },
  collection: { unlocked: { mo: 1, naitang: 2 }, equipped: 'naitang' },
  achievements: { first_clear: { unlockedAt: 5, claimedAt: 6 } },
  cosmetics: { skins: { cream: true, 'skin-mint': true }, current: 'skin-mint' },
  guideSeen: true
});
store['md:save:v1'] = JSON.stringify(s5Persist);
var reloadS5 = new Save();
var rd5 = reloadS5.load();
check('S5 状态经 JSON 落盘后可完整重载',
  rd5.schema === 4 && rd5.coins === 222 && rd5.tickets === 9 &&
  rd5.makeupCards === 2 && rd5.fragments === 4 &&
  rd5.daily.streak === 4 && rd5.daily.bestStreak === 6 &&
  rd5.daily.history['2026-11-19'].coins === 110 &&
  rd5.signin.totalDays === 12 && rd5.signin.claimedMilestones['7'] === true &&
  rd5.collection.equipped === 'naitang' &&
  rd5.achievements.first_clear.claimedAt === 6 &&
  rd5.cosmetics.current === 'skin-mint' && rd5.guideSeen === true);
store['md:save:v1'] = app.save.data;

/* ---------------- 7. 返回与调试浮层 ---------------- */

console.log('[7] 返回、章节与调试');
frames(app, 1);
var game9L = app.sm.top().L;
tap(game9L.back.cx, game9L.back.cy);
frames(app, 2);
check('9×9 对局 → 地图', sceneName(app) === 'levelmap');

var map3 = app.sm.top();
map3.render(app.renderer);
var mapL = map3.L;
var mapNodes3 = map3._computeNodes();
check('已通关节点之间的路径段点亮，未通关段保持灰色',
  map3._segmentDone(mapNodes3[0], mapNodes3[1]) &&
  !map3._segmentDone(mapNodes3[1], mapNodes3[2]));
var mapVisual = { badge: 0, lock: 0, pin: [], pawBrand: 0, barPaw: 0 };
var mapBar = mapL.chapter.bar;
var realMapBadge = drawMod.stickerBadge;
var realMapCatFace = drawMod.catFace;
var realMapIconLock = drawMod.iconLock;
var realMapIconPaw = drawMod.iconPaw;
drawMod.stickerBadge = function () {
  mapVisual.badge++;
  return realMapBadge.apply(this, arguments);
};
drawMod.catFace = function (rr, cx, cy, size, cat, opts) {
  mapVisual.pin.push({ x: cx, y: cy, size: size, cat: cat });
  return realMapCatFace.apply(this, arguments);
};
drawMod.iconLock = function () {
  mapVisual.lock++;
  return realMapIconLock.apply(this, arguments);
};
drawMod.iconPaw = function (rr, cx, cy, size, color) {
  if (color === app.theme.color.band) mapVisual.pawBrand++;
  if (color === app.theme.color.card &&
    Math.abs(cy - (mapBar.y + mapBar.h / 2)) < 0.01) mapVisual.barPaw++;
  return realMapIconPaw.apply(this, arguments);
};
map3.render(app.renderer);
drawMod.stickerBadge = realMapBadge;
drawMod.catFace = realMapCatFace;
drawMod.iconLock = realMapIconLock;
drawMod.iconPaw = realMapIconPaw;
var mapCur = mapNodes3[2];
check('地图节点改用贴纸徽章（含当前关探头底座）',
  mapVisual.badge >= 4, 'badges=' + mapVisual.badge);
check('地图锁定节点保留淡色关卡号与角标小锁',
  mapVisual.lock === 17 && app.renderer.ctx.texts.indexOf('20') !== -1,
  'locks=' + mapVisual.lock);
check('地图当前关显示当前出战猫探头',
  mapVisual.pin.length === 1 &&
  mapVisual.pin[0].x > mapCur.x && mapVisual.pin[0].y < mapCur.y &&
  mapVisual.pin[0].size > 0,
  'pins=' + mapVisual.pin.length);
check('已通关路径绘制品牌色爪印足迹',
  mapVisual.pawBrand >= 2, 'paws=' + mapVisual.pawBrand);
check('章节进度条填充端有白色爪印标记',
  mapVisual.barPaw === 1, 'barPaw=' + mapVisual.barPaw);
var navFrontier = app.save.data.unlocked;
tap(map3.nextC.cx, map3.nextC.cy);
map3.render(app.renderer);
check('未解锁章节不能向前跳转', map3.chapter === 1 &&
  app.toast.text === copy.toastChapterLocked,
  'chapter=' + map3.chapter + ' toast=' + app.toast.text);
check('未通关章节的节点仍锁定', !app.progress.isUnlocked(21));

app.save.data.unlocked = 21;
tap(map3.nextC.cx, map3.nextC.cy);
map3.render(app.renderer);
check('章节起点解锁后可切到第 2 章', map3.chapter === 2 &&
  map3._computeNodes()[0].index === 21,
  'chapter=' + map3.chapter);
check('章节起点解锁后节点可进入', app.progress.isUnlocked(21));
var slideStart = map3._slideState(app.renderer);
map3.update(0.13);
var slideMid = map3._slideState(app.renderer);
check('切章横向滑入带方向与缓出',
  !!slideStart && !!slideMid &&
  slideStart.dx > 0 && slideMid.dx > 0 && slideMid.dx < slideStart.dx,
  slideStart && slideMid ? slideStart.dx.toFixed(1) + '→' + slideMid.dx.toFixed(1) : 'no slide');
map3.update(0.2);
check('切章滑动自动收尾', map3.slide === null);
app.save.data.unlocked = navFrontier;
tap(map3.prevC.cx, map3.prevC.cy);
map3.render(app.renderer);
check('地图可切回第 1 章', map3.chapter === 1 && map3._computeNodes()[0].index === 1);

map3.chapter = 30;
map3.render(app.renderer);
check('第 30 章节点 581–600', map3._computeNodes()[0].index === 581 &&
  map3._computeNodes()[19].index === 600);
map3.chapter = 1;

tap(mapL.back.cx, mapL.back.cy);
frames(app, 2);
check('地图 → 首页', sceneName(app) === 'home');

/* ---------------- 7b. S5 页面流程 ---------------- */

console.log('[7b] S5 页面流程（签到 / 每日 / 图鉴 / 成就 / 商店）');
var configUI = require('../js/data/config');
var themeData = require('../js/data/theme');
var uiKitTest = require('../js/ui/widgets/ui-kit');
check('五个经济/收集页共用卡片、图标托、进度条、按钮、印章与缎带',
  typeof uiKitTest.card === 'function' &&
  typeof uiKitTest.iconTray === 'function' &&
  typeof uiKitTest.progress === 'function' &&
  typeof uiKitTest.button === 'function' &&
  typeof uiKitTest.stamp === 'function' &&
  typeof uiKitTest.ribbon === 'function');

function checkNoBadText(label) {
  var texts = app.renderer.ctx.texts || [];
  var bad = texts.filter(function (t) { return /%[ds]|undefined|NaN/.test(t); });
  check(label + '文案无占位符/NaN', texts.length > 0 && bad.length === 0,
    bad.slice(0, 3).join(' | '));
}

// 首页 → 签到 → 领取 → 返回
var HL7 = app.layout.home();
tap(HL7.checkin.cx, HL7.checkin.labelY);
frames(app, 1);
check('首页签到入口进入签到页', sceneName(app) === 'checkin');
checkNoBadText('签到页');
var CL7 = app.layout.checkin();
var coinsBeforeSignin = app.progress.coins();
tap(CL7.claim.x + CL7.claim.w / 2, CL7.claim.y + CL7.claim.h / 2);
frames(app, 2);
check('签到页领取到账',
  app.signin.claimedToday() &&
  app.progress.coins() === coinsBeforeSignin + configUI.SIGNIN_REWARDS[0].coins,
  'coins=' + app.progress.coins());
check('签到领取有成功提示', app.toast.text === copy.toastCheckinDone);
check('签到后按钮变为已签到', app.sm.top().makeupMode === 0);
var checkinScene7 = app.sm.top();
frames(app, 12);
check('签到盖章回弹且里程碑进度擦出',
  checkinScene7._stampScale(0) > 0 &&
  checkinScene7._mileRatio() > 0 &&
  checkinScene7._mileRatio() <= 1);
check('签到里程碑进度条贴在标题行且不越界',
  CL7.miles.bar.x >= CL7.margin &&
  CL7.miles.bar.x + CL7.miles.bar.w <= app.env.width - CL7.margin + 0.5 &&
  CL7.miles.bar.y + CL7.miles.bar.h < CL7.miles.y,
  'bar=' + JSON.stringify(CL7.miles.bar));
tap(CL7.back.cx, CL7.back.cy);
frames(app, 2);
check('签到页返回首页', sceneName(app) === 'home');

// 首页 → 每日挑战 → 对局 → 结算 → 首页
var HL8 = app.layout.home();
tap(HL8.cards[0].x + HL8.cards[0].w / 2, HL8.cards[0].y + HL8.cards[0].h / 2);
frames(app, 1);
check('首页每日入口进入每日页', sceneName(app) === 'daily');
checkNoBadText('每日页');
var dailySt = app.daily.status();
check('每日页有今日题面', !!dailySt.level && dailySt.level.daily === true &&
  dailySt.level.tier >= 3, 'tier=' + (dailySt.level && dailySt.level.tier));
var dailyScene7 = app.sm.top();
frames(app, 12);
var DH7 = dailyScene7.L.hero;
check('每日日期印章落在题面卡内',
  DH7.date.cx - DH7.date.r >= DH7.x &&
  DH7.date.cx + DH7.date.r <= DH7.x + DH7.w &&
  DH7.cat.cx + DH7.cat.size / 2 <= DH7.x + DH7.w);
check('每日历史盖章回弹且连胜火焰轻跳',
  dailyScene7._stampScale(0) > 0 &&
  Math.abs(dailyScene7._flameBounce()) > 0);
var DL7 = app.layout.daily();
var coinsBeforeDaily = app.progress.coins();
var mainResumeBeforeDaily = app.progress.d().resume.index;
tap(DL7.cta.x + DL7.cta.w / 2, DL7.cta.y + DL7.cta.h / 2);
frames(app, 1);
check('每日页进入每日对局',
  sceneName(app) === 'game' && app.sm.top().dailyMode === true &&
  app.sm.top().dailyDate === app.daily.todayKey());

var dg7 = app.sm.top();

// 只进入、一次都没操作就返回：不应留下“继续挑战”状态
tap(dg7.L.back.cx, dg7.L.back.cy);
frames(app, 2);
check('每日挑战无操作返回不产生续玩状态',
  sceneName(app) === 'daily' &&
  !app.daily.pendingFor(app.daily.todayKey()) &&
  app.daily.status().pending === false &&
  app.toast.text !== copy.toastDailySaved,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);
var DL7noop = app.layout.daily();
tap(DL7noop.cta.x + DL7noop.cta.w / 2, DL7noop.cta.y + DL7noop.cta.h / 2);
frames(app, 1);
dg7 = app.sm.top();

// 挑战模式回归：斜角相邻的两只猫必须判冲突，不能进入结算
dg7._restart();
tapCell(app, dg7, 0, 0);
tapCell(app, dg7, 0, 0);
tapCell(app, dg7, 1, 1);
tapCell(app, dg7, 1, 1);
frames(app, 2);
check('每日挑战斜角相邻两只猫判冲突且不结算',
  dg7.conflict[0] === true && dg7.conflict[dg7.n + 1] === true &&
  dg7.solvedFlag === false && sceneName(app) === 'game',
  'conflict=' + JSON.stringify(dg7.conflict) + ' scene=' + sceneName(app));
dg7._restart();
frames(app, 1);

// 当日续玩：放下一只正确的猫后离开，再回来应恢复盘面与统计
var pendIdx = -1;
for (var pr7 = 0; pr7 < dg7.n; pr7++) {
  var pc7 = dg7.level.solution[pr7];
  var pi7 = pr7 * dg7.n + pc7;
  if (!dg7.givenSet[pi7] && dg7.cells[pi7] === 0) { pendIdx = pi7; break; }
}
tapCell(app, dg7, Math.floor(pendIdx / dg7.n), pendIdx % dg7.n);
tapCell(app, dg7, Math.floor(pendIdx / dg7.n), pendIdx % dg7.n);
frames(app, 20);
var pendingMoves = dg7.moves;
var pendingElapsed = dg7.elapsed;
tap(dg7.L.back.cx, dg7.L.back.cy);
frames(app, 2);
check('每日挑战中途返回先弹确认',
  sceneName(app) === 'confirm' &&
  app.sm.top().opts.title === copy.dailyExitTitle,
  'scene=' + sceneName(app));
checkNoBadText('每日退出确认弹窗');
var C7 = app.layout.confirm();
check('确认弹窗按钮在卡片内且互不重叠',
  C7.cancel.x >= C7.card.x &&
  C7.cancel.y + C7.cancel.h <= C7.card.y + C7.card.h + 0.5 &&
  C7.ok.x + C7.ok.w <= C7.card.x + C7.card.w + 0.5 &&
  C7.cancel.x + C7.cancel.w <= C7.ok.x + 0.5);
tap(C7.cancel.x + C7.cancel.w / 2, C7.cancel.y + C7.cancel.h / 2);
frames(app, 2);
check('取消确认留在每日对局', sceneName(app) === 'game' && app.sm.top() === dg7);
check('取消确认不显示保存提示', app.toast.text !== copy.toastDailySaved,
  'toast=' + app.toast.text);
tap(dg7.L.back.cx, dg7.L.back.cy);
frames(app, 2);
C7 = app.layout.confirm();
tap(C7.ok.x + C7.ok.w / 2, C7.ok.y + C7.ok.h / 2);
frames(app, 2);
check('确认退出每日挑战回到每日页',
  sceneName(app) === 'daily' && app.toast.text === copy.toastDailySaved,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);
var dailyPendingNow = app.daily.pendingFor(app.daily.todayKey());
check('离开每日挑战时保存当日盘面',
  !!dailyPendingNow && dailyPendingNow.cells[pendIdx] === 2 &&
  dailyPendingNow.moves === pendingMoves,
  'pending=' + (dailyPendingNow && dailyPendingNow.moves));
check('每日续玩与主线续玩槽互不覆盖',
  app.progress.d().resume.index === mainResumeBeforeDaily,
  'mainResume=' + app.progress.d().resume.index +
  ' before=' + mainResumeBeforeDaily);
var DL7b = app.layout.daily();
check('每日页识别到待续玩状态', app.daily.status().pending === true);
tap(DL7b.cta.x + DL7b.cta.w / 2, DL7b.cta.y + DL7b.cta.h / 2);
frames(app, 1);
dg7 = app.sm.top();
check('再次进入每日挑战恢复盘面',
  sceneName(app) === 'game' && dg7.dailyMode === true &&
  dg7.cells[pendIdx] === 2 && dg7.moves === pendingMoves,
  'cells=' + dg7.cells[pendIdx] + ' moves=' + dg7.moves);
check('恢复每日挑战用时',
  Math.abs(dg7.elapsed - pendingElapsed) < 0.1,
  'elapsed=' + dg7.elapsed.toFixed(2) + ' before=' + pendingElapsed.toFixed(2));
check('恢复每日挑战有明确提示', app.toast.text === copy.toastDailyResumed,
  'toast=' + app.toast.text);

fillSolution(app, dg7);
frames(app, 50);
check('每日对局完成进入每日结算',
  sceneName(app) === 'result' && app.sm.top().info.daily === true);
var dailyInfo = app.sm.top().info;
check('每日结算首通发币与碎片',
  dailyInfo.firstClear === true && dailyInfo.coins > 0 && dailyInfo.fragments >= 1 &&
  app.progress.coins() === coinsBeforeDaily + dailyInfo.coins,
  'coins=' + dailyInfo.coins + ' frag=' + dailyInfo.fragments);
check('每日结算写入今日历史', app.daily.isCleared(app.daily.todayKey()) &&
  app.daily.totalDays() >= 1);
check('每日通关后清除续玩盘面',
  !app.daily.pendingFor(app.daily.todayKey()) &&
  app.daily.status().pending === false);

var RD7 = app.layout.result();
tap(RD7.cta.x + RD7.cta.w / 2, RD7.cta.y + RD7.cta.h / 2);
frames(app, 2);
check('每日结算一键回首页', sceneName(app) === 'home');

// 同一天重玩不计奖励
var HL9 = app.layout.home();
tap(HL9.cards[0].x + HL9.cards[0].w / 2, HL9.cards[0].y + HL9.cards[0].h / 2);
frames(app, 1);
var DL8 = app.layout.daily();
var coinsBeforeReplay = app.progress.coins();
tap(DL8.cta.x + DL8.cta.w / 2, DL8.cta.y + DL8.cta.h / 2);
frames(app, 1);
var dg8 = app.sm.top();
fillSolution(app, dg8);
frames(app, 50);
check('每日重玩进入结算且不发奖',
  sceneName(app) === 'result' && app.sm.top().info.replay === true &&
  app.sm.top().info.coins === 0 && app.progress.coins() === coinsBeforeReplay);
var RD8 = app.layout.result();
tap(RD8.cta.x + RD8.cta.w / 2, RD8.cta.y + RD8.cta.h / 2);
frames(app, 2);
check('每日重玩后返回首页', sceneName(app) === 'home');

// 首页 → 图鉴 → 详情 → 成就 → 领取
var HL10 = app.layout.home();
tap(HL10.cards[1].x + HL10.cards[1].w / 2, HL10.cards[1].y + HL10.cards[1].h / 2);
frames(app, 1);
check('首页图鉴入口进入图鉴', sceneName(app) === 'album');
checkNoBadText('图鉴页');
var album7 = app.sm.top();
var AL7 = app.layout.album();
check('图鉴展示 16 只猫、4 列网格',
  album7.cells.length === 16 && AL7.grid.cols === 4);
check('图鉴详情卡避开胶囊区', AL7.detail.y >= capBottom,
  'detailY=' + AL7.detail.y + ' capBottom=' + capBottom);
check('图鉴成就入口带可领取红点锚点',
  app.achievements.claimableCount() > 0 &&
  AL7.ach.badge.cx >= AL7.ach.x &&
  AL7.ach.badge.cx <= AL7.ach.x + AL7.ach.w + 0.5 &&
  AL7.ach.badge.cy >= AL7.ach.y &&
  AL7.ach.badge.cy <= AL7.ach.y + AL7.ach.h + 0.5,
  'claimable=' + app.achievements.claimableCount());
check('墨墨已解锁、奶糖仍锁定',
  app.collection.isUnlocked('mo') && !app.collection.isUnlocked('naitang'));

var cellNai = album7.cells[1];
tap(cellNai.x + cellNai.w / 2, cellNai.y + cellNai.h / 2);
frames(app, 12);
check('点击锁定猫打开详情', album7.selected === 'naitang' && album7.detailAction === '');
check('图鉴详情卡上滑淡入且结束重置透明度',
  album7._detailEase() > 0.5 && app.renderer.ctx.globalAlpha === 1,
  'ease=' + album7._detailEase().toFixed(2));
tap(AL7.detail.close.cx, AL7.detail.close.cy);
frames(app, 1);
check('详情右上角可关闭', album7.selected === null);

var cellMo = album7.cells[0];
tap(cellMo.x + cellMo.w / 2, cellMo.y + cellMo.h / 2);
frames(app, 1);
check('点击已出战猫显示已出战状态',
  album7.selected === 'mo' && album7.detailAction === '');
tap(AL7.detail.close.cx, AL7.detail.close.cy);
frames(app, 1);

tap(AL7.ach.x + AL7.ach.w / 2, AL7.ach.y + AL7.ach.h / 2);
frames(app, 1);
check('图鉴右上角进入成就页', sceneName(app) === 'achievements');
checkNoBadText('成就页');
var AS7 = app.sm.top();
check('成就页列出 9 条成就', AS7.rows.length === configUI.ACHIEVEMENTS.length);
check('首通成就已由进度自动标记',
  app.achievements.isUnlocked('first_clear') &&
  !app.achievements.isClaimed('first_clear') && !!AS7.rows[0].btn);
var coinsBeforeAch = app.progress.coins();
var ar = AS7.rows[0].btn;
tap(ar.x + ar.w / 2, ar.y + ar.h / 2);
frames(app, 2);
check('成就领取入账并标记已领',
  app.achievements.isClaimed('first_clear') &&
  app.progress.coins() === coinsBeforeAch + configUI.ACHIEVEMENTS[0].coins);
check('成就领取提示', app.toast.text === copy.toastAchievementClaimed);
var achRow0 = AS7.rows[0];
check('成就行含图标托与内嵌进度条',
  !!achRow0.bar &&
  achRow0.bar.x >= achRow0.x &&
  achRow0.bar.x + achRow0.bar.w <= achRow0.x + achRow0.w + 0.5 &&
  achRow0.bar.y + achRow0.bar.h <= achRow0.y + achRow0.h + 0.5);
check('成就领取生成飞向资源胶囊的金币',
  AS7.flights.length > 0 &&
  AS7.L.wallet.coin.cx >= AS7.L.wallet.x &&
  AS7.L.wallet.coin.cx <= AS7.L.wallet.x + AS7.L.wallet.w);
var achWallet7 = AS7.L.wallet;
var achTitleW7 = app.renderer.measure(copy.achievementsTitle, app.theme.font.pageTitle, '800');
check('成就资源胶囊不压标题且金币数字区避开券图标',
  achWallet7.x >= app.env.width / 2 + achTitleW7 / 2 + 4 &&
  achWallet7.coin.cx + 9 * app.layout.s + 34 * app.layout.s <=
    achWallet7.ticket.cx - 13 * app.layout.s + 0.5,
  'walletX=' + achWallet7.x.toFixed(1) + ' titleRight=' +
    (app.env.width / 2 + achTitleW7 / 2).toFixed(1));
tap(AS7.L.back.cx, AS7.L.back.cy);
frames(app, 2);
check('成就页返回图鉴', sceneName(app) === 'album');
tap(AL7.back.cx, AL7.back.cy);
frames(app, 2);
check('图鉴返回首页', sceneName(app) === 'home');

// 首页 → 商店 → 买券/补签卡/皮肤 → 当前皮肤不重复扣款
var HL11 = app.layout.home();
tap(HL11.cards[2].x + HL11.cards[2].w / 2, HL11.cards[2].y + HL11.cards[2].h / 2);
frames(app, 1);
check('首页商店入口进入商店', sceneName(app) === 'shop');
checkNoBadText('商店页');
var shop7 = app.sm.top();
var SL7 = app.layout.shop();
check('商店渲染 5 个商品', shop7.rows.length === 5);
check('商店皮肤行展示真实色板预览', (function () {
  var skinItem = null;
  var items = app.shop.items();
  for (var it = 0; it < items.length; it++) {
    if (items[it].type === 'skin') { skinItem = items[it]; break; }
  }
  var colors = shop7._skinColors(skinItem);
  if (!colors || colors.length !== 4) return false;
  var seen = {};
  for (var ci = 0; ci < colors.length; ci++) {
    if (!/^#[0-9A-Fa-f]{6}$/.test(colors[ci]) || seen[colors[ci]]) return false;
    seen[colors[ci]] = true;
  }
  return shop7._skinColors({ type: 'ticket' }) === null;
})());

var shopCoins0 = app.progress.coins();
var shopTickets0 = app.progress.tickets();
tap(shop7.rows[0].btn.x + shop7.rows[0].btn.w / 2, shop7.rows[0].btn.y + shop7.rows[0].btn.h / 2);
frames(app, 2);
check('商店购买提示券',
  app.progress.tickets() === shopTickets0 + 1 &&
  app.progress.coins() === shopCoins0 - 45);
check('商店购买后金币飞向余额胶囊',
  shop7.flights.length > 0 &&
  SL7.wallet.coin.cx >= SL7.wallet.x &&
  SL7.wallet.coin.cx <= SL7.wallet.x + SL7.wallet.w);

var shopCoins1 = app.progress.coins();
var shopCards0 = app.progress.makeupCards();
tap(shop7.rows[1].btn.x + shop7.rows[1].btn.w / 2, shop7.rows[1].btn.y + shop7.rows[1].btn.h / 2);
frames(app, 2);
check('商店购买补签卡',
  app.progress.makeupCards() === shopCards0 + 1 &&
  app.progress.coins() === shopCoins1 - 100);

app.progress.addCoins(1000);
frames(app, 1);
var coinsBeforeSkin = app.progress.coins();
tap(shop7.rows[2].btn.x + shop7.rows[2].btn.w / 2,
  shop7.rows[2].btn.y + shop7.rows[2].btn.h / 2);
frames(app, 2);
check('商店购买皮肤并切换棋盘配色',
  app.progress.currentSkin() === 'skin-mint' &&
  app.progress.coins() === coinsBeforeSkin - 300 &&
  app.theme.region[0] === themeData.palette('skin-mint')[0] &&
  app.theme.region[0] !== themeData.palette('cream')[0]);
var coinsAfterSkin = app.progress.coins();
tap(shop7.rows[2].btn.x + shop7.rows[2].btn.w / 2,
  shop7.rows[2].btn.y + shop7.rows[2].btn.h / 2);
frames(app, 1);
check('当前皮肤按钮不会重复扣款',
  shop7.rows[2].action === '' && app.progress.coins() === coinsAfterSkin);
tap(SL7.back.cx, SL7.back.cy);
frames(app, 2);
check('商店返回首页', sceneName(app) === 'home');

/* ---------------- 7c. 设置页 / 音效 / 辅助选项 ---------------- */

console.log('[7c] 设置页 / 音效 / 辅助选项');
var settingsSvc = require('../js/services/settings');
var SaveSvc = require('../js/services/save');
check('设置默认值不再保留未使用的 haptic 字段',
  !Object.prototype.hasOwnProperty.call(settingsSvc.DEFAULTS, 'haptic') &&
  !Object.prototype.hasOwnProperty.call(SaveSvc.defaults().settings, 'haptic'));
var audioNames = ['tap', 'mark', 'place', 'clear', 'exclude',
  'conflict', 'hint', 'reward', 'win'];
check('九种本地音效文件随包内置', audioNames.every(function (n) {
  return fs.existsSync(path.join(__dirname, '..', 'assets', 'audio', n + '.wav'));
}));

var HL12 = app.layout.home();
tap(HL12.gear.cx, HL12.gear.cy);
frames(app, 1);
check('首页齿轮进入设置页', sceneName(app) === 'settings');
checkNoBadText('设置页');
var SET7 = app.layout.settings();
check('设置页列出音效/降低动效/左手三项开关',
  SET7.rows.length === 3 &&
  SET7.rows[0].key === 'sound' &&
  SET7.rows[1].key === 'reduceMotion' &&
  SET7.rows[2].key === 'leftHand');
check('设置页开关全部位于卡片内且不与文字重叠',
  SET7.rows.every(function (row) {
    return row.toggle.x >= SET7.card.x &&
      row.toggle.x + row.toggle.w <= SET7.card.x + SET7.card.w + 0.5 &&
      row.y >= SET7.card.y &&
      row.y + row.h <= SET7.card.y + SET7.card.h + 0.5 &&
      row.toggle.x > row.labelX;
  }));
check('设置页玩法说明卡加高后两行文案仍在卡内',
  SET7.help.h >= 60 && SET7.help.subY + 5 < SET7.help.y + SET7.help.h &&
  SET7.help.labelY > SET7.help.y + 8,
  'h=' + SET7.help.h.toFixed(1) + ' label=' + SET7.help.labelY.toFixed(1) +
  ' sub=' + SET7.help.subY.toFixed(1));
check('设置页玩法说明/隐私政策/关于/页脚依次排开且不越界',
  SET7.help.y + SET7.help.h <= SET7.privacy.y &&
  SET7.privacy.y + SET7.privacy.h <= SET7.about.y &&
  SET7.about.y + SET7.about.h <= SET7.footerY + 0.5 &&
  SET7.footerY <= app.env.height - app.env.safeBottom + 0.5,
  'footer=' + SET7.footerY.toFixed(1));

var soundRow = SET7.rows[0];
var motionRow = SET7.rows[1];
var leftRow = SET7.rows[2];
function tapToggle(row) {
  tap(row.toggle.x + row.toggle.w / 2, row.toggle.y + row.toggle.h / 2);
}

check('音效默认开启', settingsSvc.get(app.save, 'sound') === true &&
  app.audio.enabled === true);
audioLog.length = 0;
tapToggle(soundRow);
frames(app, 1);
check('关闭音效写入存档并立即静音',
  settingsSvc.get(app.save, 'sound') === false &&
  app.save.data.settings.sound === false &&
  app.audio.enabled === false);
audioLog.length = 0;
tap(SET7.help.x + 8, SET7.help.y + SET7.help.h / 2);
frames(app, 1);
check('静音时打开玩法说明不播放音效',
  sceneName(app) === 'guide' && audioLog.length === 0,
  'plays=' + audioLog.join(','));
var GSET = app.layout.guide();
tap(GSET.close.cx, GSET.close.cy);
frames(app, 1);
check('玩法说明关闭回设置页且仍静音',
  sceneName(app) === 'settings' && audioLog.length === 0);

tap(SET7.privacy.x + 8, SET7.privacy.y + SET7.privacy.h / 2);
frames(app, 1);
check('设置页隐私政策入口打开隐私页', sceneName(app) === 'privacy');
checkNoBadText('隐私政策页');
var PRIV = app.layout.privacy();
var privScene = app.sm.top();
check('隐私政策页卡片与内容区在屏内',
  PRIV.card.x >= 0 && PRIV.card.x + PRIV.card.w <= app.env.width + 0.5 &&
  PRIV.card.y >= PRIV.topBar.y + PRIV.topBar.h &&
  PRIV.card.y + PRIV.card.h <= app.env.height - app.env.safeBottom + 0.5 &&
  PRIV.view.w > 0 && PRIV.view.h > 0,
  'card=' + JSON.stringify(PRIV.card));
check('隐私政策页展示更新日期与章节标题',
  app.renderer.ctx.texts.indexOf(copy.privacyUpdated) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.privacySections[0].title) !== -1);
check('隐私政策内容超过视口并可滚动阅读',
  privScene.contentH > PRIV.view.h && privScene.maxScroll > 0,
  'content=' + privScene.contentH.toFixed(1) +
  ' view=' + PRIV.view.h.toFixed(1) +
  ' max=' + privScene.maxScroll.toFixed(1));
privScene.onTouchStart(PRIV.view.x + 10, PRIV.view.y + 80);
privScene.onTouchMove(PRIV.view.x + 10, PRIV.view.y + 20, 0, -60);
check('隐私政策页上滑后滚动位置增加', privScene.scroll > 0,
  'scroll=' + privScene.scroll.toFixed(1));
privScene.onTouchEnd(PRIV.view.x + 10, PRIV.view.y + 20, false);
tap(PRIV.back.cx, PRIV.back.cy);
frames(app, 1);
check('隐私政策返回设置页', sceneName(app) === 'settings');
audioLog.length = 0;
app.audio.lastAt = {}; // 清掉节流时间戳，模拟用户间隔后再次点击
tapToggle(soundRow);
frames(app, 1);
check('重新开启音效立即恢复并试听',
  settingsSvc.get(app.save, 'sound') === true &&
  app.audio.enabled === true && audioHas('tap'),
  'plays=' + audioLog.join(','));
check('未知音效名安全忽略', app.audio.play('not-a-sound') === false);

tapToggle(motionRow);
frames(app, 1);
check('降低动效写入存档并立即生效',
  settingsSvc.get(app.save, 'reduceMotion') === true &&
  app.motionOff() === true);
tap(SET7.back.cx, SET7.back.cy);
frames(app, 2);
check('设置页返回首页', sceneName(app) === 'home');
var homeRM = app.sm.top();
homeRM.update(0.1);
app.touchFx.start(40, 120);
check('降低动效时首页入场直接完成/无视差且不产生水波',
  homeRM._intro(0).p === 1 && homeRM.parX === 0 &&
  homeRM.parY === 0 && app.touchFx.life === 0,
  'parX=' + homeRM.parX + ' life=' + app.touchFx.life);
var ResultModRM = require('../js/ui/screens/result');
var tempRM = new ResultModRM(app);
tempRM.enter({ levelIndex: 1, n: 4, timeMs: 1000, moves: 4, hints: 0,
  mistakes: 0, paws: 3, coins: 0, firstClear: true, isNewBest: false,
  bestTimeMs: 1000, nextIndex: 0 });
check('降低动效时结算跳过彩纸与分段入场',
  tempRM.particles.length === 0 &&
  tempRM._stage('stats').a === 1 && tempRM._pawK(2) === 1);

// 关闭降低动效，恢复默认，避免影响后续布局/连续帧测试
tap(HL12.gear.cx, HL12.gear.cy);
frames(app, 1);
tapToggle(motionRow);
frames(app, 1);
check('关闭降低动效恢复默认', settingsSvc.get(app.save, 'reduceMotion') === false &&
  app.motionOff() === false);

// 左手模式：工具栏整体镜像
tapToggle(leftRow);
frames(app, 1);
check('左手模式写入存档并立即镜像',
  settingsSvc.get(app.save, 'leftHand') === true &&
  app.layout.leftHand === true);
var LHL = app.layout.game(7);
check('左手工具栏从左到右为提示/排除/重开/撤销',
  LHL.tools.map(function (t) { return t.key; }).join(',') ===
    'hint,exclude,restart,undo',
  'keys=' + LHL.tools.map(function (t) { return t.key; }).join(','));
tapToggle(leftRow);
frames(app, 1);
var RHL = app.layout.game(7);
check('关闭左手模式恢复右手工具栏',
  settingsSvc.get(app.save, 'leftHand') === false &&
  app.layout.leftHand === false &&
  RHL.tools.map(function (t) { return t.key; }).join(',') ===
    'undo,restart,exclude,hint');
tap(SET7.back.cx, SET7.back.cy);
frames(app, 2);
check('辅助选项恢复默认后回到首页', sceneName(app) === 'home');

/* ---------------- 7c.1 游戏圈入口（PageManager，不切场景） ---------------- */

console.log('[7c.1] 游戏圈入口');
var GC = app.layout.home();
var gcCoins0 = app.progress.coins();
var gcTickets0 = app.progress.tickets();
check('游戏圈入口在右侧竖列最下且配置 openlink 非空',
  GC.gameClub.cy > GC.checkin.cy && GC.checkin.cy > GC.gear.cy &&
  configUI.GAME_CLUB_ENABLED === true &&
  configUI.GAME_CLUB_OPENLINK.length > 20 &&
  configUI.GAME_CLUB_OPENLINK.indexOf('-SSE') === 0);
check('游戏圈可用时在首页显示，页面管理器尚未预创建',
  app.gameClub.available() === true &&
  gameClubLog.managers === 0 && gameClubLog.loads.length === 0);
app.toast.clear();
tap(GC.gameClub.cx, GC.gameClub.labelY);
frames(app, 1);
check('首次点游戏圈只加载并显示页面，不切换场景',
  sceneName(app) === 'home' &&
  gameClubLog.managers === 1 &&
  gameClubLog.loads.length === 1 &&
  gameClubLog.shows === 1 &&
  app.toast.text === '');
check('游戏圈加载使用配置中的帖子 openlink',
  gameClubLog.loads[0].openlink === configUI.GAME_CLUB_OPENLINK);
tap(GC.gameClub.cx, GC.gameClub.cy);
frames(app, 1);
check('再次点游戏圈复用页面管理器，不重复 load',
  gameClubLog.managers === 1 &&
  gameClubLog.loads.length === 1 &&
  gameClubLog.shows === 2 &&
  sceneName(app) === 'home');

// 失败：只 toast，实例丢弃，下一次可重试
app.gameClub._manager = null;
app.gameClub._loaded = false;
gameClubLog.failNext = true;
app.toast.clear();
tap(GC.gameClub.cx, GC.gameClub.cy);
frames(app, 1);
check('游戏圈加载失败只提示并留在首页',
  sceneName(app) === 'home' &&
  app.toast.text === copy.toastGameClubFail &&
  app.gameClub._manager === null &&
  app.gameClub.busy() === false,
  'managers=' + gameClubLog.managers + ' loads=' + gameClubLog.loads.length);
gameClubLog.failNext = false;
app.toast.clear();
tap(GC.gameClub.cx, GC.gameClub.cy);
frames(app, 1);
check('游戏圈失败后可重新加载', gameClubLog.loads.length === 3 &&
  gameClubLog.shows === 3 && app.toast.text === '');
check('游戏圈不改变金币、提示券或场景',
  app.progress.coins() === gcCoins0 &&
  app.progress.tickets() === gcTickets0 &&
  sceneName(app) === 'home');

// 基础库没有 PageManager 时入口必须直接隐藏，而不是留死按钮
var pageManagerApi = wx.createPageManager;
delete wx.createPageManager;
check('缺少 PageManager 时游戏圈入口不可用', app.gameClub.available() === false);
wx.createPageManager = pageManagerApi;
check('恢复 PageManager 后游戏圈入口可用', app.gameClub.available() === true);

/* ---------------- 7d. 第二提示的付费/资源守卫 ---------------- */

console.log('[7d] 自动排除付费与资源守卫');
var paidFrontier = app.save.data.unlocked;
app.save.data.unlocked = 11;
app.sm.push('game', { levelIndex: 11 });
frames(app, 1);
var gp = app.sm.top();
check('第 11 关起排除为付费提示',
  sceneName(app) === 'game' && gp.index === 11 && gp._freeHint() === false);
if (gp.coach) {
  var pCoach = app.layout.coach();
  tap(pCoach.cta.x + pCoach.cta.w / 2, pCoach.cta.y + pCoach.cta.h / 2);
  frames(app, 1);
}
var pIdx = gp.level.solution[0];
tapCell(app, gp, 0, pIdx);
tapCell(app, gp, 0, pIdx);
check('付费排除测试盘面有一只猫',
  !gp.coach && gp.cells[pIdx] === 2 && countCells(gp, 2) === 1,
  'cell=' + gp.cells[pIdx] + ' coach=' + (gp.coach && gp.coach.id));
var pMarks = gp._excludableCells();
var pCoins0 = app.progress.coins();
var pTickets0 = app.progress.tickets();
var pHints0 = gp.hintsUsed;
var pCells0 = gp.cells.join('');
var pExcludeBtn = toolOf(gp.L, 'exclude');
audioLog.length = 0;
tap(pExcludeBtn.cx, pExcludeBtn.cy);
frames(app, 1);
var pConfirmL = app.layout.confirm();
check('首次付费排除先弹确认，不立即扣费',
  sceneName(app) === 'confirm' &&
  app.progress.coins() === pCoins0 &&
  gp.cells.join('') === pCells0 &&
  app.progress.excludePaidSeen() === false,
  'scene=' + sceneName(app) + ' coins=' + app.progress.coins());
check('首次付费确认说明不用选格 / 不删猫 / 不退金币',
  app.renderer.ctx.texts.indexOf(copy.excludeConfirmTitle) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.excludeConfirmBody1) !== -1 &&
  app.renderer.ctx.texts.indexOf(
    fmt(copy.excludeConfirmBody2, configUI.EXCLUDE_COIN_COST)) !== -1,
  'texts=' + app.renderer.ctx.texts.slice(-8).join('|'));

tap(pConfirmL.cancel.x + pConfirmL.cancel.w / 2,
  pConfirmL.cancel.y + pConfirmL.cancel.h / 2);
frames(app, 1);
check('取消付费排除不扣费、不打 X、不写标记',
  sceneName(app) === 'game' &&
  app.progress.coins() === pCoins0 &&
  gp.cells.join('') === pCells0 &&
  app.progress.excludePaidSeen() === false,
  'scene=' + sceneName(app) + ' coins=' + app.progress.coins());

tap(pExcludeBtn.cx, pExcludeBtn.cy);
frames(app, 1);
check('取消后再次点击仍先确认', sceneName(app) === 'confirm');
pConfirmL = app.layout.confirm();
tap(pConfirmL.ok.x + pConfirmL.ok.w / 2, pConfirmL.ok.y + pConfirmL.ok.h / 2);
frames(app, 1);
check('确认后扣 15 金币、不扣提示券，并写入首次标记',
  sceneName(app) === 'game' &&
  app.progress.coins() === pCoins0 - configUI.EXCLUDE_COIN_COST &&
  app.progress.tickets() === pTickets0 &&
  app.progress.excludePaidSeen() === true &&
  app.save.data.excludePaidSeen === true,
  'coins=' + app.progress.coins() + ' seen=' + app.progress.excludePaidSeen());
check('付费排除文案含金币与格子数',
  pMarks.length > 0 && app.toast.text ===
    fmt(copy.toastExcludeCoin, configUI.EXCLUDE_COIN_COST, pMarks.length),
  'toast=' + app.toast.text);
check('付费排除一次标出全部确定空格',
  pMarks.every(function (mi) { return gp.cells[mi] === 1; }));
check('付费排除计入提示统计', gp.hintsUsed === pHints0 + 1);
check('付费排除播放专属音效', audioHas('exclude'));
tap(toolOf(gp.L, 'undo').cx, toolOf(gp.L, 'undo').cy);
check('撤销付费排除恢复空格且不退金币',
  pMarks.every(function (mi) { return gp.cells[mi] === 0; }) &&
  app.progress.coins() === pCoins0 - configUI.EXCLUDE_COIN_COST,
  'coins=' + app.progress.coins());

tap(pExcludeBtn.cx, pExcludeBtn.cy);
check('已确认后再次付费排除不再弹确认', sceneName(app) === 'game');
check('第二次付费排除直接扣费并再次标 X',
  app.progress.coins() === pCoins0 - configUI.EXCLUDE_COIN_COST * 2 &&
  pMarks.every(function (mi) { return gp.cells[mi] === 1; }),
  'coins=' + app.progress.coins());
var pHintsAfterTwo = gp.hintsUsed;
tap(toolOf(gp.L, 'undo').cx, toolOf(gp.L, 'undo').cy);

var pCoinsGuard = app.progress.coins();
app.progress.coins = function () { return 0; };
var pCellsBefore = gp.cells.join('');
gp._exclude();
delete app.progress.coins;
check('金币不足时不排除、不扣统计',
  app.progress.coins() === pCoinsGuard && gp.cells.join('') === pCellsBefore &&
  gp.hintsUsed === pHintsAfterTwo && app.toast.text === copy.toastNoExcludeRes,
  'coins=' + app.progress.coins() + ' toast=' + app.toast.text);

gp._restart();
var nHints = gp.hintsUsed;
var nCoins = app.progress.coins();
gp._exclude();
check('没有可排除格子时给出提示且不扣资源',
  gp.hintsUsed === nHints && app.progress.coins() === nCoins &&
  app.toast.text === copy.toastNoExcludeCell,
  'toast=' + app.toast.text);

// 错猫但未冲突：未过滤的推导会把真解格当成空格；排除必须与唯一解取交集
app.sm.push('game', { levelIndex: 7 });
frames(app, 1);
var gs = app.sm.top();
var gsWrongC = (gs.level.solution[0] + 1) % gs.n;
var gsSafe = gs.level.solution[0];
tapCell(app, gs, 0, gsWrongC);
tapCell(app, gs, 0, gsWrongC);
var gsUnfiltered = gs._excludableCells();
check('错猫盘面：原始推导会包含真解格',
  gs.cells[gsWrongC] === 2 && !hasConflict(gs) &&
  gsUnfiltered.indexOf(gsSafe) !== -1,
  'wrongC=' + gsWrongC + ' safe=' + gsSafe +
  ' marks=' + gsUnfiltered.length);
gs._exclude();
var gsMarkedSolution = false;
for (var gi = 0; gi < gs.cells.length; gi++) {
  if (gs.cells[gi] !== 1) continue;
  if (gs.level.solution[Math.floor(gi / gs.n)] === gi % gs.n) gsMarkedSolution = true;
}
check('自动排除不会把真解格打成 X',
  gs.cells[gsSafe] === 0 && !gsMarkedSolution &&
  countCells(gs, 1) > 0,
  'safeCell=' + gs.cells[gsSafe] + ' marks=' + countCells(gs, 1));
app.sm.pop();
frames(app, 1);

app.sm.pop();
frames(app, 1);
app.save.data.unlocked = paidFrontier;

/* ---------------- 7e. 分享（卡片 / 面板 / 菜单 / 深链） ---------------- */

console.log('[7e] 分享功能');
var shareCardMod = require('../js/ui/share-card');
var catsData = require('../js/data/cats');
var shareCfg = require('../js/data/config');
var shareCoins0 = app.progress.coins();
var shareTickets0 = app.progress.tickets();
var shareUnlocked0 = app.save.data.unlocked;

// 官方固定小程序码作为包内资源，不联网；源图至少 256 像素，PNG 无损绘制
var shareQrFile = path.join(__dirname, '..', shareCfg.SHARE_QR_PATH);
var shareQrPng = fs.existsSync(shareQrFile) ? fs.readFileSync(shareQrFile) : null;
var shareQrPngOk = !!shareQrPng &&
  shareQrPng.slice(1, 4).toString() === 'PNG' &&
  shareQrPng.readUInt32BE(16) >= 256 &&
  shareQrPng.readUInt32BE(20) >= 256;
check('分享海报内置官方二维码素材',
  shareCfg.SHARE_QR_ENABLED === true &&
  /^assets\/share\/[^/]+\.png$/.test(shareCfg.SHARE_QR_PATH) &&
  shareQrPngOk &&
  shareQrPng.length < 200 * 1024,
  'path=' + shareCfg.SHARE_QR_PATH +
  ' bytes=' + (shareQrPng ? shareQrPng.length : 0));

// 隐私政策先行：必须说明分享只在主动操作时触发、只含游戏数据、相册只写不读
var sharePrivacy = null;
for (var psi = 0; psi < copy.privacySections.length; psi++) {
  if (String(copy.privacySections[psi].title).indexOf('分享') !== -1) {
    sharePrivacy = copy.privacySections[psi];
    break;
  }
}
check('隐私政策新增主动分享条款',
  /2026-12-09/.test(copy.privacyUpdated) &&
  !!sharePrivacy &&
  /本机/.test(sharePrivacy.body) &&
  /昵称/.test(sharePrivacy.body) &&
  /主动/.test(sharePrivacy.body) &&
  /二维码/.test(sharePrivacy.body),
  'section=' + (sharePrivacy && sharePrivacy.title));
check('隐私政策说明相册只写不读',
  copy.privacySections.some(function (sec) {
    return /相册/.test(sec.body) && /不会读取相册/.test(sec.body);
  }));

// 分享上下文：主线关卡 / 章节完成 / 每日 / 图鉴
var shInfoLevel = {
  levelIndex: 1, n: 4, timeMs: 61000, moves: 9, paws: 3,
  firstClear: true, coins: 30
};
var ctxLevel = app.share.resultContext(shInfoLevel);
var shLevelTitle = fmt(copy.shareLevelTitle, 1, fmt.duration(61000));
check('结算分享上下文：主线关卡标题/数据/地图深链',
  ctxLevel.kind === 'level' &&
  ctxLevel.title === shLevelTitle &&
  ctxLevel.query === 'f=share&t=map&c=1' &&
  ctxLevel.data.levelIndex === 1 &&
  ctxLevel.data.n === 4 &&
  ctxLevel.data.timeMs === 61000 &&
  ctxLevel.data.moves === 9 &&
  ctxLevel.data.paws === 3 &&
  !!ctxLevel.data.cat,
  'kind=' + ctxLevel.kind + ' title=' + ctxLevel.title + ' query=' + ctxLevel.query);

var ctxChapter = app.share.resultContext({
  levelIndex: 20, n: 6, timeMs: 92000, moves: 15, paws: 2, chapterCompleted: true
});
check('章节 20/20 结算切换为章节完成分享',
  ctxChapter.kind === 'chapter' &&
  ctxChapter.title === fmt(copy.shareChapterTitle, 1) &&
  ctxChapter.query === 'f=share&t=map&c=1' &&
  ctxChapter.data.chapterStart === 1 &&
  ctxChapter.data.chapterEnd === 20,
  'kind=' + ctxChapter.kind + ' title=' + ctxChapter.title);

var ctxChapterPartial = app.share.resultContext({
  levelIndex: 20, n: 6, timeMs: 92000, moves: 15, paws: 2, chapterCompleted: false
});
check('章节未 20/20 时分享仍用关卡卡',
  ctxChapterPartial.kind === 'level' &&
  ctxChapterPartial.data.levelIndex === 20,
  'kind=' + ctxChapterPartial.kind);

var shDailyDate = '2026-12-08';
var ctxDaily = app.share.resultContext({
  daily: true, dailyDate: shDailyDate, n: 5, timeMs: 45000, moves: 8,
  paws: 3, streak: 4, bestStreak: 6, dailyTotal: 9
});
check('每日挑战结算分享使用日期与连胜文案',
  ctxDaily.kind === 'daily' &&
  ctxDaily.query === 'f=share&t=daily' &&
  ctxDaily.title === fmt(copy.shareDailyTitle,
    fmt(copy.shareDateTitle, 12, 8), 4) &&
  ctxDaily.data.date === shDailyDate &&
  ctxDaily.data.streak === 4 &&
  ctxDaily.data.bestStreak === 6 &&
  ctxDaily.data.totalDays === 9,
  'title=' + ctxDaily.title);

var shUnlockedCat = null;
var shLockedCat = null;
for (var sci = 0; sci < catsData.all.length; sci++) {
  if (!shUnlockedCat && app.collection.isUnlocked(catsData.all[sci].id)) {
    shUnlockedCat = catsData.all[sci];
  }
  if (!shLockedCat && !app.collection.isUnlocked(catsData.all[sci].id)) {
    shLockedCat = catsData.all[sci];
  }
}
if (!shLockedCat) shLockedCat = { id: '__unknown_cat__', name: '锁定猫', rarity: 'common' };
var ctxAlbum = app.share.albumContext(shUnlockedCat);
check('图鉴分享只对已解锁猫生成上下文',
  !!shUnlockedCat && !!ctxAlbum &&
  ctxAlbum.kind === 'album' &&
  ctxAlbum.query === 'f=share&t=album&c=' + encodeURIComponent(shUnlockedCat.id) &&
  ctxAlbum.title === fmt(copy.shareAlbumTitle, shUnlockedCat.name) &&
  app.share.albumContext(shLockedCat) === null,
  'cat=' + (shUnlockedCat && shUnlockedCat.id) + ' locked=' + shLockedCat.id);

// 四类卡片 × 两种比例都能在本机绘制并导出
function shCaptureCanvas(fn) {
  var realCreate = wx.createCanvas;
  var captured = null;
  wx.createCanvas = function () {
    captured = realCreate();
    return captured;
  };
  try {
    fn();
  } finally {
    wx.createCanvas = realCreate;
  }
  return captured;
}

var shVariants = [
  { label: '主线关卡', ctx: ctxLevel,
    texts: [copy.shareCleared, fmt(copy.shareLevelHead, 1), fmt.duration(61000)] },
  { label: '章节完成', ctx: ctxChapter,
    texts: [copy.shareChapterDone, fmt(copy.shareChapterHead, 1),
      fmt(copy.shareChapterRange, 1, 20)] },
  { label: '每日挑战', ctx: ctxDaily,
    texts: [copy.shareToday, fmt(copy.shareStreakPill, 4)] },
  { label: '猫咪图鉴', ctx: ctxAlbum,
    texts: [shUnlockedCat.name, shUnlockedCat.title,
      fmt(copy.shareCollected, app.collection.count(), app.collection.total())] }
];
var shVariantBad = [];
for (var shvi = 0; shvi < shVariants.length; shvi++) {
  var shTypes = ['friend', 'poster'];
  for (var shti = 0; shti < shTypes.length; shti++) {
    var shType = shTypes[shti];
    var shCardPath = null;
    var shCardCanvas = shCaptureCanvas(function () {
      shareCardMod.generate(app, shVariants[shvi].ctx, shType, function (p) {
        shCardPath = p;
      });
    });
    var shTexts = shCardCanvas ? shCardCanvas._ctx.texts : [];
    var shMissing = shVariants[shvi].texts.filter(function (t) {
      return shTexts.indexOf(t) === -1;
    });
    if (!shCardPath || shTexts.indexOf(copy.shareBrand) === -1 || shMissing.length) {
      shVariantBad.push(shVariants[shvi].label + '/' + shType + ':' +
        (shMissing.join('|') || (shCardPath ? 'brand' : 'noCanvas')));
    }
  }
}
check('四类卡片与竖版海报均可本地绘制并导出',
  shVariantBad.length === 0, shVariantBad.slice(0, 3).join(','));
var shJoyCalls = [];
check('分享卡在猫咪后方绘制静态庆祝贴纸', (function () {
  var realJoy = drawMod.catJoy;
  drawMod.catJoy = function (rr, cx, cy, size, opts) {
    shJoyCalls.push(opts || {});
    return realJoy(rr, cx, cy, size, opts);
  };
  try {
    shareCardMod.generate(app, ctxLevel, 'friend', function () {});
    shareCardMod.generate(app, ctxLevel, 'poster', function () {});
  } finally {
    drawMod.catJoy = realJoy;
  }
  return shJoyCalls.length === 2 &&
    shJoyCalls.every(function (o) { return o.motion === false; });
})(), 'calls=' + JSON.stringify(shJoyCalls));
check('二维码本地图片只加载一次并复用',
  shareImageLog.loads.filter(function (src) {
    return src === shareCfg.SHARE_QR_PATH;
  }).length === 1,
  'loads=' + JSON.stringify(shareImageLog.loads));

// 好友转发：5:4（800×640）+ 微信转发参数（无成功回调）
shareLog.direct.length = 0;
shareLog.tempSizes.length = 0;
shareLog.tempTypes.length = 0;
var shFriendCard = null;
var shFriendCode = 'pending';
shFriendCard = shCaptureCanvas(function () {
  app.share.sendFriend(ctxLevel, function (code) { shFriendCode = code; });
});
var shFriendPayload = shareLog.direct[0] || {};

// 分享卡上除二维码外还可能画猫咪贴图；只筛 assets/share/ 下的码图做断言
function shareQrDraws(card) {
  if (!card) return [];
  return card._ctx.images.filter(function (d) {
    return d.img && String(d.img._src || '').indexOf('assets/share/') === 0;
  });
}
check('好友分享生成 5:4 卡片（800×640）',
  shFriendCode === null &&
  shareLog.tempSizes.length === 1 &&
  shareLog.tempSizes[0][0] === 800 &&
  shareLog.tempSizes[0][1] === 640,
  'code=' + shFriendCode + ' sizes=' + JSON.stringify(shareLog.tempSizes));
check('好友分享调用微信转发并带标题/深链/本地图片',
  shareLog.direct.length === 1 &&
  shFriendPayload.title === shLevelTitle &&
  shFriendPayload.query === 'f=share&t=map&c=1' &&
  /^\/tmp\/share-\d+\.jpg$/.test(shFriendPayload.imageUrl || ''),
  'payload=' + JSON.stringify(shFriendPayload));
check('5:4 卡片绘制品牌、通关与关卡数据',
  !!shFriendCard &&
  shFriendCard._ctx.texts.indexOf(copy.shareBrand) !== -1 &&
  shFriendCard._ctx.texts.indexOf(copy.shareCleared) !== -1 &&
  shFriendCard._ctx.texts.indexOf(fmt(copy.shareLevelHead, 1)) !== -1 &&
  shFriendCard._ctx.texts.indexOf(fmt.duration(61000)) !== -1);
check('5:4 好友卡不绘制二维码（卡片本身可点击）',
  !!shFriendCard &&
  shareQrDraws(shFriendCard).length === 0 &&
  shFriendCard._ctx.texts.indexOf(copy.shareQrTitle) === -1 &&
  shareLog.tempTypes[0] === 'jpg');

// 海报：3:4（750×1000），优先系统图片分享弹窗
shareLog.tempSizes.length = 0;
shareLog.tempTypes.length = 0;
shareLog.imageMenu.length = 0;
var shPosterCard = null;
var shPosterEvent = null;
shPosterCard = shCaptureCanvas(function () {
  app.share.sendPoster(ctxLevel, function (code, mode) {
    shPosterEvent = { code: code, mode: mode };
  });
});
check('海报生成 3:4 竖版（750×1000）并打开图片分享弹窗',
  !!shPosterEvent &&
  shPosterEvent.code === null &&
  shPosterEvent.mode === 'menu' &&
  shareLog.tempSizes.length === 1 &&
  shareLog.tempSizes[0][0] === 750 &&
  shareLog.tempSizes[0][1] === 1000 &&
  shareLog.tempTypes[0] === 'png' &&
  shareLog.imageMenu.length === 1,
  'event=' + JSON.stringify(shPosterEvent) +
  ' sizes=' + JSON.stringify(shareLog.tempSizes) +
  ' types=' + JSON.stringify(shareLog.tempTypes));
var shQrDraw = shareQrDraws(shPosterCard)[0] || null;
check('竖版海报底部绘制官方二维码与隐私提示',
  !!shPosterCard &&
  shareQrDraws(shPosterCard).length === 1 &&
  !!shQrDraw &&
  shQrDraw.w >= 78 && shQrDraw.h >= 78 &&
  shQrDraw.x >= 20 && shQrDraw.y > 380 &&
  shQrDraw.x + shQrDraw.w <= 375 - 20 &&
  shQrDraw.y + shQrDraw.h <= 500 - 20 &&
  shPosterCard._ctx.texts.indexOf(copy.shareQrTitle) !== -1 &&
  shPosterCard._ctx.texts.indexOf(copy.shareFootSub) !== -1,
  'draw=' + JSON.stringify(shQrDraw));

// 包内二维码缺失时退回原页脚，不留空白码框，也不影响海报导出
var shQrAssetPath = shareCfg.SHARE_QR_PATH;
shareCfg.SHARE_QR_PATH = 'assets/share/missing.png';
shareLog.tempSizes.length = 0;
shareLog.tempTypes.length = 0;
var shNoQrCard = null;
var shNoQrPath = null;
shNoQrCard = shCaptureCanvas(function () {
  shareCardMod.generate(app, ctxLevel, 'poster', function (p) { shNoQrPath = p; });
});
shareCfg.SHARE_QR_PATH = shQrAssetPath;
check('二维码缺图时海报回退原页脚且不留空白码框',
  !!shNoQrPath &&
  !!shNoQrCard &&
  shareQrDraws(shNoQrCard).length === 0 &&
  shNoQrCard._ctx.texts.indexOf(copy.shareFoot) !== -1 &&
  shNoQrCard._ctx.texts.indexOf(copy.shareQrTitle) === -1 &&
  shareLog.tempTypes[0] === 'jpg',
  'path=' + shNoQrPath + ' types=' + JSON.stringify(shareLog.tempTypes));

// 开关关闭时完全不加载二维码，海报保持无码版
var shQrLoadsBefore = shareImageLog.loads.length;
shareCfg.SHARE_QR_ENABLED = false;
var shOffQrCard = shCaptureCanvas(function () {
  shareCardMod.generate(app, ctxLevel, 'poster', function () {});
});
shareCfg.SHARE_QR_ENABLED = true;
check('二维码开关关闭时不加载也不绘制',
  !!shOffQrCard &&
  shareQrDraws(shOffQrCard).length === 0 &&
  shOffQrCard._ctx.texts.indexOf(copy.shareFoot) !== -1 &&
  shareImageLog.loads.length === shQrLoadsBefore);

// 无图片分享弹窗时，海报降级为保存相册
var realShareImageMenu = wx.showShareImageMenu;
var realAlbumSave = wx.saveImageToPhotosAlbum;
delete wx.showShareImageMenu;
check('无图片分享弹窗时海报降级为保存相册',
  app.share.posterMode() === 'save');
shareLog.albumSaves.length = 0;
var shSaveEvent = null;
app.share.sendPoster(ctxLevel, function (code, mode) {
  shSaveEvent = { code: code, mode: mode };
});
check('保存海报写入相册并回调 saved',
  !!shSaveEvent &&
  shSaveEvent.code === null &&
  shSaveEvent.mode === 'saved' &&
  shareLog.albumSaves.length === 1 &&
  /^\/tmp\/share-\d+\.png$/.test(shareLog.albumSaves[0]),
  'event=' + JSON.stringify(shSaveEvent) +
  ' saves=' + JSON.stringify(shareLog.albumSaves));
wx.showShareImageMenu = realShareImageMenu;

// 断网预检：不生成图片、不拉起转发表单
networkType = 'none';
var shOfflineDirect = shareLog.direct.length;
var shOfflineSizes = shareLog.tempSizes.length;
var shOfflineCode = null;
app.share.sendFriend(ctxChapter, function (code) { shOfflineCode = code; });
networkType = 'wifi';
check('断网时好友分享提前拦截且不生成图片',
  shOfflineCode === 'offline' &&
  shareLog.direct.length === shOfflineDirect &&
  shareLog.tempSizes.length === shOfflineSizes,
  'code=' + shOfflineCode);

// 结算页真实入口：圆钮 → 面板 → 好友/海报
app.sm.push('result', shInfoLevel);
frames(app, 1);
var shResultScene = app.sm.top();
shResultScene.t = 1;
frames(app, 1);
var shR = app.layout.result();
check('结算页分享圆钮在胶囊下方且在猫咪右侧留白',
  shR.share.cy - shR.share.r >= capBottom &&
  shR.share.cx + shR.share.r <= app.env.width + 0.5 &&
  shR.share.cx - shR.share.r > shR.cat.cx + shR.cat.r,
  'shareLeft=' + (shR.share.cx - shR.share.r).toFixed(1) +
  ' catRight=' + (shR.cat.cx + shR.cat.r).toFixed(1));
var shDirectBefore = shareLog.direct.length;
tap(shR.share.cx, shR.share.cy);
frames(app, 1);
check('结算页分享圆钮打开分享面板',
  sceneName(app) === 'share' && app.sm.top().context.kind === 'level');
var shSheetL = app.layout.shareSheet(2);
var shSheetScene = app.sm.top();
check('分享面板好友/海报两行与取消按钮在屏内',
  shSheetL.sheet.x >= 0 &&
  shSheetL.sheet.x + shSheetL.sheet.w <= app.env.width + 0.5 &&
  shSheetL.sheet.y >= app.layout.topInset() + 8 * app.layout.s - 0.5 &&
  shSheetL.sheet.y + shSheetL.sheet.h <= app.env.height - app.env.safeBottom + 0.5 &&
  shSheetL.rows.length === 2 &&
  shSheetL.rows[0].y + shSheetL.rows[0].h <= shSheetL.rows[1].y &&
  shSheetL.rows[1].y + shSheetL.rows[1].h < shSheetL.cancel.y &&
  shSheetL.cancel.y + shSheetL.cancel.h <=
    shSheetL.sheet.y + shSheetL.sheet.h + 0.5,
  'sheet=' + JSON.stringify(shSheetL.sheet));
check('分享面板说明只含游戏数据',
  shSheetScene.rows.join(',') === 'friend,poster' &&
  app.renderer.ctx.texts.indexOf(copy.shareSheetTitle) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.shareSheetSub) !== -1);
tap(shSheetL.rows[0].x + 30, shSheetL.rows[0].y + shSheetL.rows[0].h / 2);
frames(app, 1);
check('好友行复用 5:4 卡片并直接拉起微信转发',
  sceneName(app) === 'result' &&
  shareLog.direct.length === shDirectBefore + 1 &&
  shareLog.direct[shareLog.direct.length - 1].query === 'f=share&t=map&c=1',
  'direct=' + shareLog.direct.length);

tap(shR.share.cx, shR.share.cy);
frames(app, 1);
var shSheetL2 = app.layout.shareSheet(2);
var shMenuBefore = shareLog.imageMenu.length;
tap(shSheetL2.rows[1].x + 30, shSheetL2.rows[1].y + shSheetL2.rows[1].h / 2);
frames(app, 1);
check('海报行打开图片分享弹窗并关闭面板',
  sceneName(app) === 'result' &&
  shareLog.imageMenu.length === shMenuBefore + 1);

// 菜单转发复用当前页上下文与缓存卡片；朋友圈不带本地图片
var shMenuResult = handlers.shareApp();
var shMenuResultTimeline = handlers.shareTimeline();
check('结算页菜单转发复用已生成的 5:4 卡片',
  shMenuResult.title === shLevelTitle &&
  shMenuResult.query === 'f=share&t=map&c=1' &&
  !!shMenuResult.imageUrl &&
  !shMenuResultTimeline.imageUrl,
  'menu=' + JSON.stringify(shMenuResult));
app.sm.pop();
frames(app, 1);
check('退出结算页分享后回到首页', sceneName(app) === 'home');

// 每日页入口
app.sm.push('daily');
frames(app, 1);
var shDailyScene = app.sm.top();
var shDL = app.layout.daily();
var shDailyCtx = shDailyScene.shareContext();
check('每日页分享入口位于页头右侧且不压返回键',
  shDL.share.cx - shDL.share.r >= shDL.back.cx + shDL.back.r &&
  shDL.share.cx + shDL.share.r <= app.env.width + 0.5,
  'share=' + JSON.stringify(shDL.share));
check('每日页分享上下文与今日状态一致',
  shDailyCtx.kind === 'daily' &&
  shDailyCtx.query === 'f=share&t=daily' &&
  (shDailyCtx.title === copy.shareDailyOpenTitle ||
    shDailyCtx.title.indexOf(copy.shareLabelDaily) !== -1),
  'title=' + shDailyCtx.title);
tap(shDL.share.cx, shDL.share.cy);
frames(app, 1);
check('每日页分享入口打开分享面板',
  sceneName(app) === 'share' && app.sm.top().context.kind === 'daily');
var shMenuDaily = handlers.shareApp();
check('每日页菜单转发使用每日文案',
  shMenuDaily.title === shDailyCtx.title &&
  shMenuDaily.query === 'f=share&t=daily');
tap(app.layout.shareSheet(2).cancel.x + 10,
  app.layout.shareSheet(2).cancel.y + 10);
frames(app, 1);
check('分享面板取消返回每日页', sceneName(app) === 'daily');
app.sm.pop();
frames(app, 1);

// 图鉴详情：已解锁猫可分享，未解锁猫连入口都不画
app.sm.push('album', { catId: shUnlockedCat.id });
frames(app, 1);
var shAlbumScene = app.sm.top();
shAlbumScene.detailT = 1;
frames(app, 1);
var shAL = app.layout.album();
check('图鉴已解锁猫详情显示分享圆钮',
  shAlbumScene.selected === shUnlockedCat.id &&
  shAL.detail.share.cy === shAL.detail.close.cy &&
  shAL.detail.share.cx - shAL.detail.share.r >= shAL.detail.x &&
  shAL.detail.share.cx + shAL.detail.share.r <= shAL.detail.x + shAL.detail.w);
tap(shAL.detail.share.cx, shAL.detail.share.cy);
frames(app, 1);
check('图鉴详情分享打开面板且上下文为猫咪图鉴',
  sceneName(app) === 'share' && app.sm.top().context.kind === 'album' &&
  app.sm.top().context.data.cat.id === shUnlockedCat.id);
app.sm.pop();
frames(app, 1);
app.sm.pop();
frames(app, 1);
check('退出图鉴分享后回到首页', sceneName(app) === 'home');

app.sm.push('album', { catId: shLockedCat.id });
frames(app, 1);
check('图鉴不能通过参数直接打开未解锁猫详情',
  app.sm.top().selected === null);
app.sm.pop();
frames(app, 1);

// 安全深链：只开可达页面，不直接开局、不越章、不越图鉴
var shMapUnlocked = app.share._route('f=share&t=map&c=1&src=smoke-map', false);
frames(app, 1);
check('分享深链可打开已解锁章节地图',
  shMapUnlocked && sceneName(app) === 'levelmap' &&
  app.sm.top().chapter === 1);
app.sm.pop();
frames(app, 1);

var shLockedChapter = 0;
for (var shci = levelsSvc.chapterCount(); shci >= 1; shci--) {
  if (!app.progress.isUnlocked(levelsSvc.chapterRange(shci).start)) {
    shLockedChapter = shci;
    break;
  }
}
var shLockedRoute = app.share._route(
  'f=share&t=map&c=' + shLockedChapter + '&src=smoke-locked', false);
frames(app, 1);
check('分享深链不会越权打开锁定章节',
  shLockedChapter > 0 &&
  shLockedRoute &&
  sceneName(app) === 'levelmap' &&
  app.sm.top().chapter < shLockedChapter &&
  app.toast.text === copy.shareLockedChapter,
  'lockedChapter=' + shLockedChapter +
  ' got=' + (app.sm.top() && app.sm.top().chapter) +
  ' toast=' + app.toast.text);
app.sm.pop();
frames(app, 1);

var shStackLen = app.sm.stack.length;
check('非法章节/非分享参数不改变场景',
  app.share._route('f=share&t=map&c=99&src=smoke-bad', false) === false &&
  app.share._route('foo=1&t=daily', false) === false &&
  app.sm.stack.length === shStackLen);

handlers.show({ query: 'f=share&t=daily&src=smoke-hot' });
frames(app, 1);
check('从分享卡热启动可到达每日页', sceneName(app) === 'daily');
app.sm.pop();
frames(app, 1);

var shDupFirst = app.share._route('f=share&t=daily&src=smoke-dup', true);
var shDupSecond = app.share._route('f=share&t=daily&src=smoke-dup', true);
check('同一条分享入口只路由一次',
  shDupFirst === true && shDupSecond === false);
app.sm.pop();
frames(app, 1);

var shGuideBackup = app.save.data.guideSeen;
app.save.data.guideSeen = false;
var shColdBlocked = app.share._route('f=share&t=daily&src=smoke-cold', true);
app.save.data.guideSeen = shGuideBackup;
check('首次启动未读玩法说明时不跳转分享深链',
  shColdBlocked === false && sceneName(app) === 'home');

var shAlbumRoute = app.share._route(
  'f=share&t=album&c=' + encodeURIComponent(shUnlockedCat.id) + '&src=smoke-album',
  false);
frames(app, 1);
check('分享深链可打开已解锁猫咪详情',
  shAlbumRoute && sceneName(app) === 'album' &&
  app.sm.top().selected === shUnlockedCat.id);
app.sm.pop();
frames(app, 1);

var shAlbumLockedRoute = app.share._route(
  'f=share&t=album&c=' + encodeURIComponent(shLockedCat.id) + '&src=smoke-album-locked',
  false);
frames(app, 1);
check('分享深链不能打开未解锁/不存在的猫',
  shAlbumLockedRoute && sceneName(app) === 'album' &&
  app.sm.top().selected === null);
app.sm.pop();
frames(app, 1);
check('分享深链全程没有直接进入对局',
  sceneName(app) === 'home');

// 能力降级：没有海报能力时不画空行，没有任何分享能力时给提示
delete wx.showShareImageMenu;
delete wx.saveImageToPhotosAlbum;
var shOpenNoPoster = app.share.open(ctxAlbum);
frames(app, 1);
check('海报能力缺失时分享面板只保留好友行',
  shOpenNoPoster && sceneName(app) === 'share' &&
  app.sm.top().rows.join(',') === 'friend' &&
  app.layout.shareSheet(1).rows.length === 1);
app.sm.pop();
frames(app, 1);
wx.showShareImageMenu = realShareImageMenu;
wx.saveImageToPhotosAlbum = realAlbumSave;

var realShareAppMessage = wx.shareAppMessage;
delete wx.shareAppMessage;
delete wx.showShareImageMenu;
delete wx.saveImageToPhotosAlbum;
var shOpenNone = app.share.open(ctxLevel);
check('没有任何分享能力时入口只给提示、不压空面板',
  shOpenNone === false && sceneName(app) === 'home' &&
  app.toast.text === copy.shareUnsupported,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text);
wx.shareAppMessage = realShareAppMessage;
wx.showShareImageMenu = realShareImageMenu;
wx.saveImageToPhotosAlbum = realAlbumSave;

// 低版本无朋友圈 API 时只注册好友转发
var realTimeline = wx.onShareTimeline;
delete wx.onShareTimeline;
app.share.bindMenu();
check('无朋友圈 API 时菜单只注册好友转发',
  !!shareLog.menu &&
  shareLog.menu.menus.join(',') === 'shareAppMessage',
  'menus=' + JSON.stringify(shareLog.menu && shareLog.menu.menus));
wx.onShareTimeline = realTimeline;
app.share.bindMenu();
check('恢复朋友圈 API 后菜单重新注册两项',
  !!shareLog.menu &&
  shareLog.menu.menus.join(',') === 'shareAppMessage,shareTimeline');

// 面板内断网失败：留在面板并提示，不锁死按钮
networkType = 'none';
app.share.open(ctxLevel);
frames(app, 1);
var shSheetOffline = app.sm.top();
var shSheetOfflineL = app.layout.shareSheet(2);
tap(shSheetOfflineL.rows[0].x + 30,
  shSheetOfflineL.rows[0].y + shSheetOfflineL.rows[0].h / 2);
frames(app, 1);
check('面板内断网分享失败时保留面板并提示',
  sceneName(app) === 'share' &&
  app.toast.text === copy.shareOffline &&
  shSheetOffline.busy === false,
  'scene=' + sceneName(app) + ' toast=' + app.toast.text +
  ' busy=' + shSheetOffline.busy);
networkType = 'wifi';
app.sm.pop();
frames(app, 1);

check('分享全程不改变金币、提示券与解锁进度',
  app.progress.coins() === shareCoins0 &&
  app.progress.tickets() === shareTickets0 &&
  app.save.data.unlocked === shareUnlocked0);

/* ---------------- 7f. 好友排行（可选，默认关闭） ---------------- */

console.log('[7f] 好友排行');
while (sceneName(app) !== 'home' && app.sm.stack.length > 1) app.sm.pop();
frames(app, 1);

var rankCore = require('../openDataContext/rank-core');
var rankIndex = require('../openDataContext/index');
var rankToday = app.daily.todayKey();
var rankCoins0 = app.progress.coins();
var rankTickets0 = app.progress.tickets();

check('主域配置与开放数据域使用同一组托管 key',
  configUI.LEADERBOARD_KEY_DAILY === rankCore.DAILY_KEY &&
  configUI.LEADERBOARD_KEY_MAIN === rankCore.MAIN_KEY &&
  configUI.LEADERBOARD_KEY_ENDLESS_TIMED === rankCore.ENDLESS_TIMED_KEY &&
  configUI.LEADERBOARD_KEY_ENDLESS_CASUAL === rankCore.ENDLESS_CASUAL_KEY);
check('好友排行配置与开放数据域声明',
  configUI.VERSION === '1.3.0' &&
  configUI.STAGE === 'S9' &&
  configUI.LEADERBOARD_KEY_DAILY === 'md_daily_v1' &&
  configUI.LEADERBOARD_KEY_MAIN === 'md_main_v1' &&
  configUI.LEADERBOARD_KEY_ENDLESS_TIMED === 'md_endless_time_v1' &&
  configUI.LEADERBOARD_KEY_ENDLESS_CASUAL === 'md_endless_casual_v1' &&
  configUI.LEADERBOARD_TOP_N === 10 &&
  configUI.LEADERBOARD_ENTRY_ENABLED === true &&
  JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'game.json'), 'utf8'))
    .openDataContext === 'openDataContext',
  'version=' + configUI.VERSION + ' stage=' + configUI.STAGE);

// 排行榜入口已放出；文字标签与热区仍只由 layout.home() 产出
var homeBadgeLog = [];
var homeGlyphColors = {};
var homeRingCount = 0;
var realHomeBadge = drawMod.stickerBadge;
var realHomeStrokeCircle = app.renderer.strokeCircle;
var realHomeGear = drawMod.iconGear;
var realHomeCheckin = drawMod.iconCheckin;
var realHomeGameClub = drawMod.iconGameClub;
var realHomeTrophy = drawMod.iconTrophy;
drawMod.stickerBadge = function (rr, cx, cy, radius, bg, ss) {
  homeBadgeLog.push({ cx: cx, cy: cy, r: radius, bg: bg });
  return realHomeBadge.apply(this, arguments);
};
drawMod.iconGear = function (rr, cx, cy, size, color) {
  homeGlyphColors.gear = color;
  return realHomeGear.apply(this, arguments);
};
drawMod.iconCheckin = function (rr, cx, cy, size, color) {
  homeGlyphColors.checkin = color;
  return realHomeCheckin.apply(this, arguments);
};
drawMod.iconGameClub = function (rr, cx, cy, size, color) {
  homeGlyphColors.gameClub = color;
  return realHomeGameClub.apply(this, arguments);
};
drawMod.iconTrophy = function (rr, cx, cy, size, color) {
  homeGlyphColors.trophy = color;
  return realHomeTrophy.apply(this, arguments);
};
app.renderer.strokeCircle = function (cx, cy, radius, color, lw) {
  var hc = app.theme.color;
  if (color === drawMod.alpha(hc.brand, 0.16) ||
    color === drawMod.alpha(hc.cta, 0.16) ||
    color === drawMod.alpha(hc.gold, 0.16)) homeRingCount++;
  return realHomeStrokeCircle.apply(this, arguments);
};
frames(app, 1);
drawMod.stickerBadge = realHomeBadge;
drawMod.iconGear = realHomeGear;
drawMod.iconCheckin = realHomeCheckin;
drawMod.iconGameClub = realHomeGameClub;
drawMod.iconTrophy = realHomeTrophy;
app.renderer.strokeCircle = realHomeStrokeCircle;
check('首页四入口统一白底贴纸徽章',
  homeBadgeLog.length === 4 &&
  homeBadgeLog.every(function (b) { return b.bg === app.theme.color.card; }),
  'badges=' + homeBadgeLog.map(function (b) { return b.bg; }).join(','));
check('首页右侧入口图标统一暖棕，奖杯保留金色',
  homeGlyphColors.gear === app.theme.color.text &&
  homeGlyphColors.checkin === app.theme.color.text &&
  homeGlyphColors.gameClub === app.theme.color.text &&
  homeGlyphColors.trophy === app.theme.color.gold,
  JSON.stringify(homeGlyphColors));
check('首页入口标签提升到首页专用 12 号字',
  app.theme.font.homeEntry === 12);
check('首页功能卡图标托带彩色细环',
  homeRingCount === 3, 'rings=' + homeRingCount);
app.renderer.begin();
drawMod.stickerBadge(app.renderer, 100, 100, 20, app.theme.color.card, 1);
var badgeHi = 0, badgeShade = 0;
for (var bhI = 0; bhI < app.renderer.ctx.fills.length; bhI++) {
  var bhStyle = app.renderer.ctx.fills[bhI].style;
  if (bhStyle === drawMod.alpha(app.theme.color.card, 0.30)) badgeHi++;
  if (bhStyle === drawMod.alpha(app.theme.color.catLine, 0.06)) badgeShade++;
}
check('贴纸徽章自带顶光与底影',
  badgeHi === 1 && badgeShade === 1);
frames(app, 1);
check('首页四个入口都有文字标签',
  copyMod.homeRank === '排行榜' &&
  copyMod.homeSettings === '设置' &&
  copyMod.homeCheckin === '签到' &&
  copyMod.homeGameClub === '游戏圈' &&
  app.renderer.ctx.texts.indexOf(copyMod.homeRank) !== -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.homeSettings) !== -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.homeCheckin) !== -1 &&
  app.renderer.ctx.texts.indexOf(copyMod.homeGameClub) !== -1);
var homeEntryL = app.layout.home();
check('首页入口文字在图标下方且热区覆盖文字',
  homeEntryL.rank.labelY > homeEntryL.rank.cy + homeEntryL.rank.r &&
  homeEntryL.gear.labelY > homeEntryL.gear.cy + homeEntryL.gear.r &&
  homeEntryL.checkin.labelY > homeEntryL.checkin.cy + homeEntryL.checkin.r &&
  homeEntryL.gameClub.labelY > homeEntryL.gameClub.cy + homeEntryL.gameClub.r &&
  [homeEntryL.rank, homeEntryL.gear, homeEntryL.checkin, homeEntryL.gameClub].every(function (e) {
    return e.labelY >= e.hit.y && e.labelY <= e.hit.y + e.hit.h &&
      e.cx >= e.hit.x && e.cx <= e.hit.x + e.hit.w;
  }));
check('首页右列入口热区不重叠',
  homeEntryL.gear.hit.y + homeEntryL.gear.hit.h <= homeEntryL.checkin.hit.y &&
  homeEntryL.checkin.hit.y + homeEntryL.checkin.hit.h <= homeEntryL.gameClub.hit.y &&
  homeEntryL.gameClub.hit.x + homeEntryL.gameClub.hit.w <= app.env.width &&
  homeEntryL.rank.hit.x >= 0);
// 保底开关仍可隐藏两处排行入口；验证后恢复默认可见
configUI.LEADERBOARD_ENTRY_ENABLED = false;
tap(homeEntryL.rank.cx, homeEntryL.rank.labelY);
frames(app, 1);
check('关闭开关后首页奖杯文字位置不进入排行', sceneName(app) === 'home');
app.sm.push('daily');
frames(app, 1);
tap(app.layout.daily().rank.cx, app.layout.daily().rank.cy);
frames(app, 1);
check('关闭开关后每日页奖杯位置不进入排行', sceneName(app) === 'daily');
app.sm.pop();
frames(app, 1);
configUI.LEADERBOARD_ENTRY_ENABLED = true;

var rankPrivacySec = null;
for (var rpi = 0; rpi < copy.privacySections.length; rpi++) {
  if (String(copy.privacySections[rpi].title).indexOf('好友排行') !== -1) {
    rankPrivacySec = copy.privacySections[rpi];
    break;
  }
}
var gameClubPrivacySec = null;
for (var gci = 0; gci < copy.privacySections.length; gci++) {
  if (String(copy.privacySections[gci].title).indexOf('游戏圈') !== -1) {
    gameClubPrivacySec = copy.privacySections[gci];
    break;
  }
}
check('隐私政策扩为 11 节并说明可选好友排行',
  copy.privacySections.length === 11 &&
  !!rankPrivacySec &&
  /默认关闭/.test(rankPrivacySec.title + rankPrivacySec.body) &&
  /不设任何奖励/.test(rankPrivacySec.body) &&
  /删除/.test(rankPrivacySec.body) &&
  /昵称/.test(rankPrivacySec.body) &&
  /开放数据域/.test(rankPrivacySec.body),
  'sections=' + copy.privacySections.length);
check('隐私政策说明游戏圈只在主动点击时打开',
  !!gameClubPrivacySec &&
  /主动点击/.test(gameClubPrivacySec.body) &&
  /微信/.test(gameClubPrivacySec.body) &&
  /不读取/.test(gameClubPrivacySec.body) &&
  /打开失败/.test(gameClubPrivacySec.body),
  gameClubPrivacySec ? gameClubPrivacySec.title : 'missing');
check('隐私政策说明排行与分享需要联网且默认关闭',
  copy.privacySections.some(function (sec) {
    return /好友排行与主动分享需要联网/.test(sec.body) &&
      /默认关闭/.test(sec.body) &&
      /核心玩法.*离线/.test(sec.body);
  }));

var adPrivacySec = null;
for (var api = 0; api < copy.privacySections.length; api++) {
  if (String(copy.privacySections[api].title).indexOf('广告') !== -1) {
    adPrivacySec = copy.privacySections[api];
    break;
  }
}
check('隐私政策新增第 10 节广告并说明可选 / 完整观看 / 无第三方',
  !!adPrivacySec &&
  adPrivacySec.title.indexOf('10.') === 0 &&
  /激励视频/.test(adPrivacySec.body) &&
  /插屏/.test(adPrivacySec.body) &&
  /完整观看/.test(adPrivacySec.body) &&
  /提前关闭/.test(adPrivacySec.body) &&
  /不会扣除/.test(adPrivacySec.body) &&
  /第三方广告/.test(adPrivacySec.body) &&
  /首日不展示/.test(adPrivacySec.body) &&
  copy.privacySections[10].title.indexOf('11. 联系我们') === 0,
  adPrivacySec ? adPrivacySec.title : 'missing');
check('设置关于行不再宣称无广告',
  copy.settingsAboutLine2.indexOf('广告可选') !== -1 &&
  copy.settingsAboutLine2.indexOf('无广告') === -1,
  copy.settingsAboutLine2);

var rankKV = function (key, obj) {
  return { key: key, value: JSON.stringify(obj) };
};
var rankDailyRaw = JSON.stringify({
  wxgame: { score: 61, update_time: 1 },
  timeMs: 61000, date: rankToday, paws: 2, v: 1
});
check('今日榜只解析当天且合法的成绩',
  rankCore.parseDaily(rankDailyRaw, rankToday).timeMs === 61000 &&
  rankCore.parseDaily(rankDailyRaw, rankToday).paws === 2 &&
  rankCore.parseDaily(rankDailyRaw, '2000-01-01') === null &&
  rankCore.parseDaily(JSON.stringify({ date: rankToday, timeMs: -1 }), rankToday) === null &&
  rankCore.parseDaily(JSON.stringify({
    date: rankToday, timeMs: 25 * 3600 * 1000
  }), rankToday) === null &&
  rankCore.parseDaily(JSON.stringify({
    date: rankToday, timeMs: 1000, paws: 99
  }), rankToday).paws === 3);
check('主线榜解析首次通关数并拒绝缺省值',
  rankCore.parseMain(JSON.stringify({ cleared: 37 })).cleared === 37 &&
  rankCore.parseMain(JSON.stringify({ cleared: -1 })) === null &&
  rankCore.parseMain('not-json') === null);
check('无尽榜只解析当天、合法层数与用时',
  rankCore.parseEndless(JSON.stringify({
    date: rankToday, floors: 7, timeMs: 125000
  }), rankToday).floors === 7 &&
  rankCore.parseEndless(JSON.stringify({
    date: rankToday, floors: 7, timeMs: 125000
  }), '2000-01-01') === null &&
  rankCore.parseEndless(JSON.stringify({ date: rankToday, floors: 0, timeMs: 1 }), rankToday) === null &&
  rankCore.parseEndless(JSON.stringify({
    date: rankToday, floors: 10000, timeMs: 1
  }), rankToday) === null &&
  rankCore.parseEndless(JSON.stringify({
    date: rankToday, floors: 3, timeMs: 8 * 24 * 3600 * 1000
  }), rankToday) === null &&
  rankCore.parseEndless(JSON.stringify({ date: rankToday, floors: 3 }), rankToday) === null);

var rankFriends = [
  {
    openid: 'f1', nickname: '猫一', avatarUrl: '',
    KVDataList: [
      rankKV(rankCore.DAILY_KEY, { date: rankToday, timeMs: 61000, paws: 2 }),
      rankKV(rankCore.ENDLESS_TIMED_KEY, {
        date: rankToday, floors: 4, timeMs: 50000
      })
    ]
  },
  {
    openid: 'f2', nickname: '猫二', avatarUrl: '',
    KVDataList: [
      rankKV(rankCore.DAILY_KEY, { date: rankToday, timeMs: 61000, paws: 3 }),
      rankKV(rankCore.MAIN_KEY, { cleared: 12, total: 600 }),
      rankKV(rankCore.ENDLESS_TIMED_KEY, {
        date: rankToday, floors: 6, timeMs: 70000
      }),
      rankKV(rankCore.ENDLESS_CASUAL_KEY, {
        date: rankToday, floors: 3, timeMs: 20000
      })
    ]
  },
  {
    openid: 'f3', nickname: '猫三', avatarUrl: '',
    KVDataList: [
      rankKV(rankCore.DAILY_KEY, { date: rankToday, timeMs: 59000, paws: 1 }),
      rankKV(rankCore.MAIN_KEY, { cleared: 7, total: 600 }),
      rankKV(rankCore.ENDLESS_TIMED_KEY, {
        date: rankToday, floors: 6, timeMs: 60000
      })
    ]
  },
  {
    openid: 'f4', nickname: '旧猫', avatarUrl: '',
    KVDataList: [
      rankKV(rankCore.DAILY_KEY, { date: '2000-01-01', timeMs: 30000, paws: 3 }),
      rankKV(rankCore.MAIN_KEY, { cleared: 20, total: 600 }),
      rankKV(rankCore.ENDLESS_TIMED_KEY, {
        date: '2000-01-01', floors: 9, timeMs: 30000
      })
    ]
  }
];
var rankSelfKV = [
  rankKV(rankCore.DAILY_KEY, { date: rankToday, timeMs: 50000, paws: 1 }),
  rankKV(rankCore.MAIN_KEY, { cleared: 7, total: 600 }),
  rankKV(rankCore.ENDLESS_TIMED_KEY, { date: rankToday, floors: 5, timeMs: 40000 }),
  rankKV(rankCore.ENDLESS_CASUAL_KEY, { date: rankToday, floors: 2, timeMs: 30000 })
];
var rankSelfInfo = { openId: 'me', nickName: '我', avatarUrl: '' };

var rankDaily = rankCore.buildRanking(rankFriends, { KVDataList: rankSelfKV },
  rankSelfInfo, rankToday, 'daily', 10, true);
check('今日榜按用时升序、同用时猫爪多者靠前',
  rankDaily.rows.length === 4 &&
  rankDaily.rows[0].isSelf &&
  rankDaily.rows[0].score.timeMs === 50000 &&
  rankDaily.rows[1].entry.nickname === '猫三' &&
  rankDaily.rows[2].entry.nickname === '猫二' &&
  rankDaily.rows[3].entry.nickname === '猫一' &&
  rankDaily.rows[0].rank === 1 &&
  rankDaily.rows[3].rank === 4,
  'order=' + rankDaily.rows.map(function (x) { return x.entry.nickname; }).join(','));

var rankMain = rankCore.buildRanking(rankFriends, { KVDataList: rankSelfKV },
  rankSelfInfo, rankToday, 'main', 10, true);
check('主线榜按首通数排序且同关数并列',
  rankMain.rows.length === 4 &&
  rankMain.rows[0].entry.nickname === '旧猫' &&
  rankMain.rows[0].rank === 1 &&
  rankMain.rows[1].entry.nickname === '猫二' &&
  rankMain.rows[1].rank === 2 &&
  rankMain.rows[2].rank === 3 &&
  rankMain.rows[3].rank === 3 &&
  rankMain.rows[2].score.cleared === 7 &&
  rankMain.rows[3].score.cleared === 7 &&
  rankMain.rows[3].isSelf === true,
  'ranks=' + rankMain.rows.map(function (x) { return x.rank; }).join(','));

var rankEndlessTimed = rankCore.buildRanking(rankFriends, { KVDataList: rankSelfKV },
  rankSelfInfo, rankToday, 'endlessTimed', 10, true);
check('无尽限时榜按层数降序、同层用时短者靠前',
  rankEndlessTimed.rows.length === 4 &&
  rankEndlessTimed.rows[0].entry.nickname === '猫三' &&
  rankEndlessTimed.rows[1].entry.nickname === '猫二' &&
  rankEndlessTimed.rows[2].isSelf &&
  rankEndlessTimed.rows[3].entry.nickname === '猫一' &&
  rankEndlessTimed.rows[0].rank === 1 &&
  rankEndlessTimed.rows[1].rank === 2 &&
  rankEndlessTimed.rows[3].rank === 4,
  'order=' + rankEndlessTimed.rows.map(function (x) {
    return (x.entry.nickname || 'self') + ':' + x.score.floors + '/' + x.score.timeMs;
  }).join(','));
var rankEndlessCasual = rankCore.buildRanking(rankFriends, { KVDataList: rankSelfKV },
  rankSelfInfo, rankToday, 'endlessCasual', 10, true);
check('无尽悠闲榜与限时榜数据互相隔离',
  rankEndlessCasual.rows.length === 2 &&
  rankEndlessCasual.rows[0].entry.nickname === '猫二' &&
  rankEndlessCasual.rows[0].score.floors === 3 &&
  rankEndlessCasual.rows[1].isSelf &&
  rankEndlessCasual.rows[1].score.floors === 2,
  'rows=' + rankEndlessCasual.rows.length);
var rankEndlessTieFriends = [
  { openid: 'e1', nickname: 'E1', avatarUrl: '', KVDataList: [
    rankKV(rankCore.ENDLESS_TIMED_KEY, { date: rankToday, floors: 5, timeMs: 60000 })
  ] },
  { openid: 'e2', nickname: 'E2', avatarUrl: '', KVDataList: [
    rankKV(rankCore.ENDLESS_TIMED_KEY, { date: rankToday, floors: 5, timeMs: 60000 })
  ] }
];
var rankEndlessTie = rankCore.buildRanking(rankEndlessTieFriends,
  { KVDataList: [] }, { openId: 'me', nickName: '我' }, rankToday,
  'endlessTimed', 10, true);
check('无尽同层数同用时并列名次',
  rankEndlessTie.rows[0].rank === 1 &&
  rankEndlessTie.rows[1].rank === 1,
  'ranks=' + rankEndlessTie.rows.map(function (x) { return x.rank; }).join(','));

var rankManyFriends = [];
for (var rmi = 0; rmi < 12; rmi++) {
  rankManyFriends.push({
    openid: 'm' + rmi, nickname: 'M' + rmi, avatarUrl: '',
    KVDataList: [rankKV(rankCore.DAILY_KEY, {
      date: rankToday, timeMs: 10000 + rmi * 1000, paws: 1
    })]
  });
}
var rankOutside = rankCore.buildRanking(rankManyFriends, { KVDataList: rankSelfKV },
  rankSelfInfo, rankToday, 'daily', 10, true);
check('好友过多时只显示前 10 名并补上自己',
  rankOutside.rows.length === 11 &&
  rankOutside.rows[9].entry.nickname === 'M9' &&
  rankOutside.rows[10].isSelf === true &&
  rankOutside.rows[10].gap === true &&
  rankOutside.rows[10].rank === 13 &&
  rankOutside.total === 13);
var rankNoSelf = rankCore.buildRanking(rankManyFriends, { KVDataList: rankSelfKV },
  rankSelfInfo, rankToday, 'daily', 10, false);
check('未参与时不强行补自己', rankNoSelf.rows.length === 10 &&
  !rankNoSelf.rows.some(function (x) { return x.isSelf; }));
check('排行用时格式为 m:ss',
  rankCore.formatTime(61000) === '1:01' &&
  rankCore.formatTime(5000) === '0:05');

var lb = app.leaderboard;
check('好友排行默认关闭且平台能力可用',
  lb.optIn() === false &&
  lb.pendingDelete() === false &&
  lb.supported() === true);

rankLog.set.length = 0;
lb.submitMain();
check('未开启时不上传主线成绩', rankLog.set.length === 0);

lb.enable();
check('开启写入偏好并清除待删除标记',
  lb.optIn() === true && lb.pendingDelete() === false);

rankLog.set.length = 0;
lb.submitMain();
var rankMainUpload = rankLog.set.length ? JSON.parse(rankLog.set[0][0].value) : null;
check('主线成绩只上传首通数与总数',
  rankLog.set.length === 1 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_MAIN &&
  rankMainUpload.cleared === app.progress.completedCount() &&
  rankMainUpload.total === levelsSvc.total() &&
  rankMainUpload.wxgame.score === app.progress.completedCount(),
  JSON.stringify(rankMainUpload));

var rankHist = app.daily.d().daily.history;
var rankHistBackup = rankHist[rankToday];
rankHist[rankToday] = { timeMs: 61234, paws: 2, streak: 1 };
rankLog.set.length = 0;
lb.submitDaily('2000-01-01');
check('今日榜拒绝非当天成绩', rankLog.set.length === 0);
lb.submitDaily(rankToday);
var rankDailyUpload = rankLog.set.length ? JSON.parse(rankLog.set[0][0].value) : null;
check('今日成绩上传用时、日期与猫爪',
  rankLog.set.length === 1 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_DAILY &&
  rankDailyUpload.timeMs === 61234 &&
  rankDailyUpload.date === rankToday &&
  rankDailyUpload.paws === 2 &&
  rankDailyUpload.wxgame.score === 61,
  JSON.stringify(rankDailyUpload));

rankLog.set.length = 0;
lb.syncAll();
check('补传同时写入两个托管 key',
  rankLog.set.length === 1 &&
  rankLog.set[0].length === 2 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_MAIN &&
  rankLog.set[0][1].key === configUI.LEADERBOARD_KEY_DAILY);
delete rankHist[rankToday];
rankLog.set.length = 0;
lb.syncAll();
check('当天无成绩时只补传主线',
  rankLog.set.length === 1 &&
  rankLog.set[0].length === 1 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_MAIN);

// 无尽双榜：只上传当天最佳，两种模式分别写自己的 key
app.endless.recordRun('timed', 3, 45000);
app.endless.recordRun('casual', 2, 30000);
var rankEndlessTimedRaw = JSON.parse(lb.endlessValue('timed'));
var rankEndlessCasualRaw = JSON.parse(lb.endlessValue('casual'));
check('无尽成绩值包含层数、用时、日期与模式',
  rankEndlessTimedRaw.floors === 3 &&
  rankEndlessTimedRaw.timeMs === 45000 &&
  rankEndlessTimedRaw.date === rankToday &&
  rankEndlessTimedRaw.mode === 'timed' &&
  rankEndlessTimedRaw.wxgame.score === 3 &&
  rankEndlessCasualRaw.floors === 2 &&
  rankEndlessCasualRaw.mode === 'casual',
  JSON.stringify(rankEndlessTimedRaw));
rankLog.set.length = 0;
lb.submitEndless('timed');
check('无尽限时成绩写入限时 key',
  rankLog.set.length === 1 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_ENDLESS_TIMED &&
  JSON.parse(rankLog.set[0][0].value).floors === 3);
rankLog.set.length = 0;
lb.submitEndless('casual');
check('无尽悠闲成绩写入悠闲 key',
  rankLog.set.length === 1 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_ENDLESS_CASUAL &&
  JSON.parse(rankLog.set[0][0].value).floors === 2);
rankLog.set.length = 0;
lb.syncAll();
check('补传包含主线与两种无尽共三个当天 key',
  rankLog.set.length === 1 &&
  rankLog.set[0].length === 3 &&
  rankLog.set[0][0].key === configUI.LEADERBOARD_KEY_MAIN &&
  rankLog.set[0][1].key === configUI.LEADERBOARD_KEY_ENDLESS_TIMED &&
  rankLog.set[0][2].key === configUI.LEADERBOARD_KEY_ENDLESS_CASUAL,
  'keys=' + (rankLog.set[0] || []).map(function (x) { return x.key; }).join(','));

rankLog.removed.length = 0;
var rankDisableOk = null;
lb.disable(function (ok) { rankDisableOk = ok; });
check('关闭排行删除四个托管 key 并清标记',
  rankDisableOk === true &&
  lb.optIn() === false &&
  lb.pendingDelete() === false &&
  rankLog.removed.length === 1 &&
  rankLog.removed[0].length === 4 &&
  rankLog.removed[0].indexOf(configUI.LEADERBOARD_KEY_DAILY) !== -1 &&
  rankLog.removed[0].indexOf(configUI.LEADERBOARD_KEY_MAIN) !== -1 &&
  rankLog.removed[0].indexOf(configUI.LEADERBOARD_KEY_ENDLESS_TIMED) !== -1 &&
  rankLog.removed[0].indexOf(configUI.LEADERBOARD_KEY_ENDLESS_CASUAL) !== -1);

// 删除失败：保留待删除标记，下次回前台重试
lb.enable();
rankLog.removeOk = false;
lb.disable(function () {});
check('删除失败保留待删除标记', lb.pendingDelete() === true && lb.optIn() === false);
rankLog.removeOk = true;
lb.retryPending();
check('回到前台重试删除成功后清标记', lb.pendingDelete() === false);
check('排行上传与删除不改变金币和提示券',
  app.progress.coins() === rankCoins0 &&
  app.progress.tickets() === rankTickets0);

// 页面入口几何：首页奖杯竖放在金币下方；每日页在分享左侧
var rankHomeL = app.layout.home();
check('首页排行奖杯竖放在金币下方且不与右列重叠',
  rankHomeL.rank.cy - rankHomeL.rank.r > rankHomeL.coin.y + rankHomeL.coin.h &&
  Math.abs(rankHomeL.rank.cx - (rankHomeL.coin.x + 18 * rankHomeL.s)) < 0.001 &&
  rankHomeL.rank.cx - rankHomeL.rank.r >= rankHomeL.margin - 0.5 &&
  rankHomeL.gear.cx - rankHomeL.gear.r > rankHomeL.rank.cx + rankHomeL.rank.r);
var rankDailyL = app.layout.daily();
check('每日页排行入口在分享左侧且不重叠',
  rankDailyL.share.cx - rankDailyL.share.r >
  rankDailyL.rank.cx + rankDailyL.rank.r);
var rankTabsL = app.layout.leaderboard().tabs;
check('排行四标签等宽排开且不重叠',
  Math.abs(rankTabsL.daily.w - rankTabsL.endlessCasual.w) < 0.01 &&
  rankTabsL.daily.x + rankTabsL.daily.w <= rankTabsL.main.x &&
  rankTabsL.main.x + rankTabsL.main.w <= rankTabsL.endlessTimed.x &&
  rankTabsL.endlessTimed.x + rankTabsL.endlessTimed.w <= rankTabsL.endlessCasual.x &&
  rankTabsL.endlessCasual.x + rankTabsL.endlessCasual.w <= app.env.width,
  'x=' + [rankTabsL.daily.x, rankTabsL.main.x,
    rankTabsL.endlessTimed.x, rankTabsL.endlessCasual.x].join(','));

// 页面流程：说明 → 开启 → 列表 → 切榜 → 拖动 → 设置关闭
rankLog.auth = 'granted';
rankLog.friends = rankFriends;
rankLog.selfKV = rankSelfKV;
rankLog.selfInfo = rankSelfInfo;
rankLog.friendError = '';
rankLog.posts.length = 0;
networkType = 'wifi';

tap(app.layout.home().rank.cx, app.layout.home().rank.labelY);
frames(app, 1);
var rankScene = app.sm.top();
check('首页奖杯进入排行说明页',
  sceneName(app) === 'leaderboard' &&
  rankScene.mode === 'intro',
  'scene=' + sceneName(app) + ' mode=' + rankScene.mode);
check('说明页绘制开启按钮与隐私说明',
  app.renderer.ctx.texts.indexOf(copy.rankIntroTitle) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.rankEnable) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.rankPrivacyNote) !== -1);

var rankIntroL = app.layout.leaderboard();
tap(rankIntroL.intro.cta.x + rankIntroL.intro.cta.w / 2,
  rankIntroL.intro.cta.y + rankIntroL.intro.cta.h / 2);
frames(app, 1);
var rankViews = rankLog.posts.filter(function (m) { return m.type === 'view'; });
var rankLastView = rankViews.length ? rankViews[rankViews.length - 1] : null;
check('开启后进入列表并下发视图配置',
  lb.optIn() === true &&
  rankScene.mode === 'ready' &&
  !!rankLastView &&
  rankLastView.board === 'daily' &&
  rankLastView.config.topN === 10 &&
  rankLastView.config.keys.daily === configUI.LEADERBOARD_KEY_DAILY &&
  rankLastView.config.today === rankToday &&
  Math.abs(rankLastView.config.w - app.layout.leaderboard().list.w) < 0.01 &&
  Math.abs(rankLastView.config.h - app.layout.leaderboard().list.h) < 0.01 &&
  rankLog.posts.some(function (m) { return m.type === 'refresh'; }),
  'mode=' + rankScene.mode + ' posts=' + rankLog.posts.map(function (m) {
    return m.type;
  }).join(','));
check('sharedCanvas 尺寸按列表与 DPR 设置',
  sharedCanvasStub.width ===
    Math.round(app.layout.leaderboard().list.w * app.env.dpr) &&
  sharedCanvasStub.height ===
    Math.round(app.layout.leaderboard().list.h * app.env.dpr),
  sharedCanvasStub.width + 'x' + sharedCanvasStub.height);
check('开放数据域按当天成绩渲染好友榜',
  rankIndex.state.status === 'ready' &&
  rankIndex.state.board === 'daily' &&
  rankIndex.state.rows.length === 4 &&
  rankIndex.state.rows[0].isSelf &&
  rankIndex.state.rows[1].entry.nickname === '猫三',
  'status=' + rankIndex.state.status + ' rows=' + rankIndex.state.rows.length);
check('列表绘制不抛错且出现分数文案',
  app.renderer.ctx.texts.indexOf(copy.rankNote) !== -1);

var rankReadyL = app.layout.leaderboard();
rankLog.posts.length = 0;
tap(rankReadyL.tabs.main.x + rankReadyL.tabs.main.w / 2,
  rankReadyL.tabs.main.y + rankReadyL.tabs.main.h / 2);
frames(app, 1);
var rankMainViews = rankLog.posts.filter(function (m) { return m.type === 'view'; });
check('切换到主线榜并重新排序',
  rankScene.board === 'main' &&
  rankLog.posts.length === 1 &&
  rankMainViews[0].board === 'main' &&
  rankMainViews[0].config.board === 'main' &&
  rankIndex.state.board === 'main' &&
  rankIndex.state.rows[0].entry.nickname === '旧猫');
rankLog.posts.length = 0;
tap(rankReadyL.tabs.endlessTimed.x + rankReadyL.tabs.endlessTimed.w / 2,
  rankReadyL.tabs.endlessTimed.y + rankReadyL.tabs.endlessTimed.h / 2);
frames(app, 1);
var rankEndlessViews = rankLog.posts.filter(function (m) { return m.type === 'view'; });
check('切换到无尽限时榜并按层数/用时排序',
  rankScene.board === 'endlessTimed' &&
  !!rankEndlessViews.length &&
  rankEndlessViews[0].board === 'endlessTimed' &&
  rankIndex.state.board === 'endlessTimed' &&
  rankIndex.state.rows.length === 4 &&
  rankIndex.state.rows[0].entry.nickname === '猫三' &&
  rankIndex.state.rows[2].isSelf,
  'board=' + rankIndex.state.board + ' rows=' + rankIndex.state.rows.length);
rankLog.posts.length = 0;
tap(rankReadyL.tabs.endlessCasual.x + rankReadyL.tabs.endlessCasual.w / 2,
  rankReadyL.tabs.endlessCasual.y + rankReadyL.tabs.endlessCasual.h / 2);
frames(app, 1);
check('切换到无尽悠闲榜只显示该模式成绩',
  rankScene.board === 'endlessCasual' &&
  rankIndex.state.board === 'endlessCasual' &&
  rankIndex.state.rows.length === 2 &&
  rankIndex.state.rows[0].entry.nickname === '猫二' &&
  rankIndex.state.rows[1].isSelf,
  'board=' + rankIndex.state.board + ' rows=' + rankIndex.state.rows.length);
tap(rankReadyL.tabs.daily.x + rankReadyL.tabs.daily.w / 2,
  rankReadyL.tabs.daily.y + rankReadyL.tabs.daily.h / 2);
frames(app, 1);

rankLog.posts.length = 0;
var rankListL = app.layout.leaderboard();
handlers.start({
  touches: [{ identifier: 9, clientX: rankListL.list.x + 40,
    clientY: rankListL.list.y + 60 }]
});
handlers.move({
  changedTouches: [{ identifier: 9, clientX: rankListL.list.x + 40,
    clientY: rankListL.list.y + 20 }],
  touches: []
});
handlers.end({
  changedTouches: [{ identifier: 9, clientX: rankListL.list.x + 40,
    clientY: rankListL.list.y + 20 }]
});
check('列表拖动下发滚动增量',
  rankLog.posts.some(function (m) {
    return m.type === 'scroll' && m.dy < 0;
  }));

rankLog.posts.length = 0;
tap(rankListL.refresh.cx, rankListL.refresh.cy);
frames(app, 1);
check('刷新圆钮重新拉取好友成绩',
  rankLog.posts.some(function (m) { return m.type === 'refresh'; }) &&
  rankLog.friendCalls > 0);

// 好友数据拉取失败：切标签不能把错误态盖成“只有我”
rankLog.friendError = 'getFriendCloudStorage:fail auth deny';
tap(rankListL.refresh.cx, rankListL.refresh.cy);
frames(app, 1);
var rankAuthStatus = rankIndex.state.status;
tap(rankListL.tabs.main.x + rankListL.tabs.main.w / 2,
  rankListL.tabs.main.y + rankListL.tabs.main.h / 2);
frames(app, 1);
check('好友数据失败后切榜仍保留错误态',
  rankAuthStatus === 'auth' && rankIndex.state.status === 'auth');
rankLog.friendError = '';
tap(rankListL.refresh.cx, rankListL.refresh.cy);
frames(app, 1);
check('网络恢复后刷新找回好友榜', rankIndex.state.status === 'ready');
tap(rankListL.tabs.daily.x + rankListL.tabs.daily.w / 2,
  rankListL.tabs.daily.y + rankListL.tabs.daily.h / 2);
frames(app, 1);

tap(rankListL.bottom.settings.x + rankListL.bottom.settings.w / 2,
  rankListL.bottom.settings.y + rankListL.bottom.settings.h / 2);
frames(app, 1);
check('排行设置面板显示开关与删除项',
  rankScene.settingsOpen === true &&
  app.renderer.ctx.texts.indexOf(copy.rankSettingsTitle) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.rankDeleteLabel) !== -1);

var rankSheetL = app.layout.rankSheet();
tap(rankSheetL.rows[1].x + 20, rankSheetL.rows[1].y + rankSheetL.rows[1].h / 2);
frames(app, 1);
check('删除成绩前弹出确认弹窗',
  sceneName(app) === 'confirm' &&
  app.sm.top().opts.title === copy.rankDeleteConfirmTitle);
var rankConfirmL = app.layout.confirm();
tap(rankConfirmL.cancel.x + rankConfirmL.cancel.w / 2,
  rankConfirmL.cancel.y + rankConfirmL.cancel.h / 2);
frames(app, 1);
check('取消删除保留排行设置面板',
  sceneName(app) === 'leaderboard' && rankScene.settingsOpen === true);

tap(rankSheetL.rows[1].x + 20, rankSheetL.rows[1].y + rankSheetL.rows[1].h / 2);
frames(app, 1);
rankConfirmL = app.layout.confirm();
rankLog.removed.length = 0;
tap(rankConfirmL.ok.x + rankConfirmL.ok.w / 2,
  rankConfirmL.ok.y + rankConfirmL.ok.h / 2);
frames(app, 1);
check('确认后关闭排行、删除成绩并回到说明页',
  sceneName(app) === 'leaderboard' &&
  rankScene.mode === 'intro' &&
  rankScene.settingsOpen === false &&
  lb.optIn() === false &&
  lb.pendingDelete() === false &&
  rankLog.removed.length === 1 &&
  rankLog.removed[0].length === 4 &&
  app.toast.text === copy.rankRemoved &&
  rankIndex.state.rows.length === 0,
  'mode=' + rankScene.mode + ' toast=' + app.toast.text);

// 拒绝授权 → 去设置开启；仍拒绝则留在说明
app.sm.pop();
frames(app, 1);
rankLog.auth = 'denied';
tap(app.layout.home().rank.cx, app.layout.home().rank.cy);
frames(app, 1);
rankScene = app.sm.top();
check('权限被拒时显示去设置说明',
  sceneName(app) === 'leaderboard' &&
  rankScene.mode === 'denied' &&
  app.renderer.ctx.texts.indexOf(copy.rankDeniedTitle) !== -1);

rankLog.openSettingResult = 'denied';
tap(app.layout.leaderboard().intro.cta.x + 20,
  app.layout.leaderboard().intro.cta.y + 10);
frames(app, 1);
check('设置里仍拒绝时留在权限说明',
  rankScene.mode === 'denied' && rankScene.busy === false);
rankLog.openSettingResult = 'granted';
tap(app.layout.leaderboard().intro.cta.x + 20,
  app.layout.leaderboard().intro.cta.y + 10);
frames(app, 1);
check('设置里允许后自动开启并进入列表',
  rankScene.mode === 'ready' && lb.optIn() === true);
lb.disable(function () {});
app.sm.pop();
frames(app, 1);

// 不支持开放数据域：只给说明，不留死按钮
var rankOpenCtx = wx.getOpenDataContext;
delete wx.getOpenDataContext;
tap(app.layout.home().rank.cx, app.layout.home().rank.cy);
frames(app, 1);
check('缺少开放数据域时显示不支持说明',
  sceneName(app) === 'leaderboard' &&
  app.sm.top().mode === 'unsupported' &&
  app.renderer.ctx.texts.indexOf(copy.rankUnsupportedTitle) !== -1);
wx.getOpenDataContext = rankOpenCtx;
app.sm.pop();
frames(app, 1);

// 每日挑战页入口
app.sm.push('daily');
frames(app, 1);
var rankDailyPageL = app.layout.daily();
tap(rankDailyPageL.rank.cx, rankDailyPageL.rank.cy);
frames(app, 1);
check('每日挑战页奖杯进入排行',
  sceneName(app) === 'leaderboard');
app.sm.pop();
app.sm.pop();
frames(app, 1);

// 首通上报钩子：只有首次通关才调对应榜单
var GameSceneCls = require('../js/ui/screens/game');
var rankLv = levelsSvc.get(1);
function solvedGame(dailyMode) {
  var gs = new GameSceneCls(app);
  gs.dailyMode = !!dailyMode;
  gs.dailyDate = rankToday;
  gs.n = rankLv.n;
  gs.regions = [];
  for (var rr = 0; rr < rankLv.n; rr++) {
    for (var cc = 0; cc < rankLv.n; cc++) {
      var code = rankLv.regions[rr].charCodeAt(cc) - 97;
      gs.regions.push(code < 0 || code >= rankLv.n ? 0 : code);
    }
  }
  gs.cells = [];
  for (var k = 0; k < rankLv.n * rankLv.n; k++) gs.cells.push(0);
  for (var r2 = 0; r2 < rankLv.n; r2++) {
    gs.cells[r2 * rankLv.n + rankLv.solution[r2]] = 2;
  }
  gs.hintsAtSolve = 0;
  gs.mistakes = 0;
  gs.timeMs = 42000;
  gs.moves = 8;
  return gs;
}
var rankHookCalls = { main: 0, daily: 0, dailyKey: '' };
var rankOldSubmitMain = lb.submitMain;
var rankOldSubmitDaily = lb.submitDaily;
var rankOldCompleteLevel = app.progress.completeLevel;
var rankOldDailyComplete = app.daily.complete;
var rankOldMetaRefresh = app.metaRefresh;
lb.submitMain = function () { rankHookCalls.main++; };
lb.submitDaily = function (key) { rankHookCalls.daily++; rankHookCalls.dailyKey = key; };
app.metaRefresh = function () { return { cats: [], achievements: [] }; };
app.progress.completeLevel = function () {
  return { firstClear: true, coins: 20, isNewBest: true, bestTimeMs: 42000 };
};
app.daily.complete = function (info) {
  return {
    ok: true, coins: 80, fragments: 0, streak: 1, bestStreak: 1, total: 1,
    timeMs: info.timeMs, paws: info.paws
  };
};

var rankMainGame = solvedGame(false);
rankMainGame._settle();
check('主线首次通关上报主线榜',
  rankHookCalls.main === 1 &&
  rankHookCalls.daily === 0 &&
  rankMainGame.resultInfo.firstClear === true);

app.progress.completeLevel = function () {
  return { firstClear: false, coins: 0, isNewBest: false, bestTimeMs: 42000 };
};
var rankReplayGame = solvedGame(false);
rankReplayGame._settle();
check('主线重玩不重复上报', rankHookCalls.main === 1);

var rankDailyGame = solvedGame(true);
rankDailyGame._settle();
check('每日首通上报今日榜且只传当天',
  rankHookCalls.daily === 1 &&
  rankHookCalls.dailyKey === rankToday &&
  rankDailyGame.resultInfo.daily === true);

app.progress.completeLevel = rankOldCompleteLevel;
app.daily.complete = rankOldDailyComplete;
app.metaRefresh = rankOldMetaRefresh;
lb.submitMain = rankOldSubmitMain;
lb.submitDaily = rankOldSubmitDaily;

// 清理：恢复参与状态、入口开关与注入的每日记录
if (lb.optIn()) lb.disable(function () {});
if (rankHistBackup) rankHist[rankToday] = rankHistBackup;
else delete rankHist[rankToday];
configUI.LEADERBOARD_ENTRY_ENABLED = false;
rankLog.auth = 'undetermined';
rankLog.autoDeliver = true;
networkType = 'wifi';

/* ---------------- 7f2. 无尽模式页面 ---------------- */

console.log('[7f2] 无尽模式页面（横幅 / 大厅 / 对局 / 结算）');
var endlessUnlockedOld = app.endless.unlocked;
app.endless.unlocked = function () { return true; };
configUI.LEADERBOARD_ENTRY_ENABLED = true;

var homeNormalL = app.layout.home();
var homeEndlessL = app.layout.home({ endless: true });
check('未解锁时首页不绘制无尽横幅', !homeNormalL.endless);
check('解锁后横幅位于主按钮与三宫格之间且不越界',
  !!homeEndlessL.endless &&
  homeEndlessL.endless.y >= homeEndlessL.cta.y + homeEndlessL.cta.h &&
  homeEndlessL.endless.y + homeEndlessL.endless.h <= homeEndlessL.cards[0].y &&
  homeEndlessL.endless.x >= 0 &&
  homeEndlessL.endless.x + homeEndlessL.endless.w <= app.env.width,
  homeEndlessL.endless ? JSON.stringify(homeEndlessL.endless) : 'missing');
var homeSceneE = app.sm.top();
homeSceneE.t = 1;
homeSceneE.render(app.renderer);
check('首页绘制无尽横幅标题与说明',
  app.renderer.ctx.texts.indexOf(copy.homeEndless) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.homeEndlessSub) !== -1);

tap(homeEndlessL.endless.x + homeEndlessL.endless.w / 2,
  homeEndlessL.endless.y + homeEndlessL.endless.h / 2);
frames(app, 1);
check('点击横幅进入无尽大厅', sceneName(app) === 'endless');
var endlessLobby = app.sm.top();
endlessLobby.render(app.renderer);
var lobbyL = endlessLobby.L;
check('无尽大厅模式卡 / 规则 / 开始按钮在屏内',
  lobbyL.modes.timed.y + lobbyL.modes.timed.h <= lobbyL.rules.y &&
  lobbyL.rules.y + lobbyL.rules.h <= lobbyL.cta.y &&
  lobbyL.cta.y + lobbyL.cta.h <= app.env.height,
  'rulesBottom=' + (lobbyL.rules.y + lobbyL.rules.h) + ' ctaY=' + lobbyL.cta.y);
check('无尽大厅默认展示限时规则',
  endlessLobby.mode === 'timed' &&
  app.renderer.ctx.texts.indexOf(copy.endlessRuleTimed1) !== -1);
checkNoBadText('无尽大厅');

tap(lobbyL.modes.casual.x + lobbyL.modes.casual.w / 2,
  lobbyL.modes.casual.y + lobbyL.modes.casual.h / 2);
frames(app, 1);
check('切换悠闲模式并即时更新规则',
  endlessLobby.mode === 'casual' &&
  app.endless.mode() === 'casual' &&
  app.renderer.ctx.texts.indexOf(copy.endlessRuleCasual1) !== -1);

tap(lobbyL.rank.cx, lobbyL.rank.cy);
frames(app, 1);
check('大厅奖杯进入无尽悠闲榜',
  sceneName(app) === 'leaderboard' &&
  app.sm.top().board === 'endlessCasual');
app.sm.pop();
frames(app, 1);

tap(lobbyL.cta.x + lobbyL.cta.w / 2, lobbyL.cta.y + lobbyL.cta.h / 2);
frames(app, 1);
var eg = app.sm.top();
var egGiven = eg.level.givens ? eg.level.givens.length : 0;
check('悠闲对局从 6×6 首层开始且不限时',
  sceneName(app) === 'endless-game' &&
  eg.mode === 'casual' && eg.floor === 0 && eg.n === 6 &&
  eg.timerMs === 0 && eg.cells.length === 36,
  'mode=' + eg.mode + ' n=' + eg.n + ' timer=' + eg.timerMs);
check('无尽开局预放猫锁定',
  countCells(eg, 2) === egGiven &&
  Object.keys(eg.givenSet).length === egGiven);
check('无尽棋盘缓存层与主线同样有顶光/底影', (function () {
  if (!eg.boardLayer) return false;
  var bc = eg.boardLayer.layer.ctx;
  var hi = bc.fills.filter(function (f) {
    return f.style === drawMod.alpha(app.theme.color.card, 0.38);
  });
  var sh = bc.fills.filter(function (f) {
    return f.style === drawMod.alpha(app.theme.color.catLine, 0.075);
  });
  return hi.length === eg.n * eg.n && sh.length === eg.n * eg.n;
})(), 'fills=' + (eg.boardLayer ? eg.boardLayer.layer.ctx.fills.length : 'none'));

var freeIdx = -1;
for (var efi = 0; efi < eg.cells.length; efi++) {
  if (!eg.givenSet[efi]) { freeIdx = efi; break; }
}
var freeR = Math.floor(freeIdx / eg.n);
var freeC = freeIdx % eg.n;
tapCell(app, eg, freeR, freeC);
var cycle1 = eg.cells[freeIdx];
tapCell(app, eg, freeR, freeC);
var cycle2 = eg.cells[freeIdx];

// 无尽对局的落猫接触阴影与主线一致
var egShadowLog = [];
var realEgEllipseFill = drawMod.ellipseFill;
drawMod.ellipseFill = function (ctx, cx, cy, rx, ry, color) {
  egShadowLog.push({ rx: rx, ry: ry, color: color });
  return realEgEllipseFill.apply(this, arguments);
};
frames(app, 1);
drawMod.ellipseFill = realEgEllipseFill;
var egSoft = egShadowLog.filter(function (e) {
  return e.color === drawMod.alpha(app.theme.color.catLine, 0.05);
});
var egCore = egShadowLog.filter(function (e) {
  return e.color === drawMod.alpha(app.theme.color.catLine, 0.07);
});
check('无尽落猫同样绘制双层接触阴影',
  egSoft.length === countCells(eg, 2) && egCore.length === countCells(eg, 2) &&
  egSoft.every(function (e) { return e.rx > e.ry; }),
  'soft=' + egSoft.length + ' core=' + egCore.length + ' cats=' + countCells(eg, 2));

tap(eg.L.endless.undo.cx, eg.L.endless.undo.cy);
var cycle3 = eg.cells[freeIdx];
tap(eg.L.endless.undo.cx, eg.L.endless.undo.cy);
check('三态点击与撤销回退',
  cycle1 === 1 && cycle2 === 2 && cycle3 === 1 &&
  eg.cells[freeIdx] === 0,
  cycle1 + '→' + cycle2 + '→' + cycle3 + '→' + eg.cells[freeIdx]);
check('开局无冲突', !hasConflict(eg));

var coinsBeforeFloor = app.progress.coins();
fillSolution(app, eg);
check('填满唯一解自动判定通关', eg.solvedFlag === true);
frames(app, 40);
check('通关一层自动进入下一层',
  eg.floor === 1 && eg.solvedFlag === false &&
  eg.cells.length === 36);
check('每层到账 6 金币并提示',
  app.progress.coins() === coinsBeforeFloor + 6 &&
  app.toast.text === fmt(copy.endlessFloorGain, 1, 6),
  'coins=' + (app.progress.coins() - coinsBeforeFloor) + ' toast=' + app.toast.text);

// 悠闲模式：第 4 次误放结束
var pairA = -1;
var pairB = -1;
for (var pr = 0; pr < eg.n && pairA < 0; pr++) {
  for (var pc = 0; pc < eg.n - 1; pc++) {
    var p0 = pr * eg.n + pc;
    var p1 = p0 + 1;
    if (!eg.givenSet[p0] && !eg.givenSet[p1] &&
      eg.cells[p0] === 0 && eg.cells[p1] === 0) {
      pairA = p0;
      pairB = p1;
      break;
    }
  }
}
eg.mistakes = 3;
tapCell(app, eg, Math.floor(pairA / eg.n), pairA % eg.n);
tapCell(app, eg, Math.floor(pairA / eg.n), pairA % eg.n);
tapCell(app, eg, Math.floor(pairB / eg.n), pairB % eg.n);
tapCell(app, eg, Math.floor(pairB / eg.n), pairB % eg.n);
frames(app, 1);
var casualEnd = app.sm.top();
check('悠闲第 4 次误放结束并进入结算',
  sceneName(app) === 'endless-result' &&
  casualEnd.info.reason === 'mistakes' &&
  casualEnd.info.floors === 1,
  'scene=' + sceneName(app) + ' reason=' + (casualEnd && casualEnd.info.reason));
casualEnd.t = 1;
casualEnd.render(app.renderer);
check('无尽结算展示层数/用时/金币与重试/返回',
  app.renderer.ctx.texts.indexOf(copy.endlessResultTitle) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.endlessResultRetry) !== -1 &&
  app.renderer.ctx.texts.indexOf(copy.endlessResultBack) !== -1);
check('无尽结算同样绘制庆祝贴纸', (function () {
  var realJoy = drawMod.catJoy;
  var calls = [];
  drawMod.catJoy = function (rr, cx, cy, size, opts) {
    calls.push(opts || {});
    return realJoy(rr, cx, cy, size, opts);
  };
  try {
    casualEnd.t = 1;
    app.renderer.begin();
    casualEnd.render(app.renderer);
  } finally {
    drawMod.catJoy = realJoy;
  }
  return calls.length === 1 && calls[0].motion === true;
})());
checkNoBadText('无尽结算');
var endlessResultL = app.layout.endlessResult();
check('无尽结算按钮在屏内',
  endlessResultL.primary.y + endlessResultL.primary.h <= app.env.height &&
  endlessResultL.secondary.y + endlessResultL.secondary.h <=
    endlessResultL.primary.y);

tap(endlessResultL.primary.x + endlessResultL.primary.w / 2,
  endlessResultL.primary.y + endlessResultL.primary.h / 2);
frames(app, 1);
check('再来一局重置到首层',
  sceneName(app) === 'endless-game' &&
  app.sm.top().floor === 0 &&
  app.sm.top().mode === 'casual');

// 主动结束：确认后结算，返回应回到大厅而不是死棋盘
var egQuit = app.sm.top();
tap(egQuit.L.back.cx, egQuit.L.back.cy);
frames(app, 1);
check('无尽对局返回先弹结束确认',
  sceneName(app) === 'confirm' &&
  app.sm.top().opts.title === copy.endlessQuitTitle);
var endlessConfirmL = app.layout.confirm();
tap(endlessConfirmL.ok.x + endlessConfirmL.ok.w / 2,
  endlessConfirmL.ok.y + endlessConfirmL.ok.h / 2);
frames(app, 1);
check('确认结束后进入无尽结算',
  sceneName(app) === 'endless-result' &&
  app.sm.top().info.reason === 'quit' &&
  app.sm.top().info.floors === 0);
tap(app.layout.endlessResult().back.cx, app.layout.endlessResult().back.cy);
frames(app, 1);
check('无尽结算返回到大厅而非已结束棋盘',
  sceneName(app) === 'endless');

// 限时模式：误放扣 5 秒，时间耗尽结束
endlessLobby = app.sm.top();
endlessLobby.render(app.renderer);
lobbyL = app.layout.endless();
tap(lobbyL.modes.timed.x + lobbyL.modes.timed.w / 2,
  lobbyL.modes.timed.y + lobbyL.modes.timed.h / 2);
frames(app, 1);
tap(lobbyL.cta.x + lobbyL.cta.w / 2, lobbyL.cta.y + lobbyL.cta.h / 2);
frames(app, 1);
var tg = app.sm.top();
check('限时对局首层倒计时 90 秒',
  sceneName(app) === 'endless-game' &&
  tg.mode === 'timed' && tg.n === 6 &&
  tg.timerMs > 89000 && tg.timerMs <= 90000,
  'timer=' + (tg && tg.timerMs));
var timedA = -1;
var timedB = -1;
for (var tr = 0; tr < tg.n && timedA < 0; tr++) {
  for (var tc = 0; tc < tg.n - 1; tc++) {
    var tw0 = tr * tg.n + tc;
    var tw1 = tw0 + 1;
    if (!tg.givenSet[tw0] && !tg.givenSet[tw1] &&
      tg.cells[tw0] === 0 && tg.cells[tw1] === 0) {
      timedA = tw0;
      timedB = tw1;
      break;
    }
  }
}
tapCell(app, tg, Math.floor(timedA / tg.n), timedA % tg.n);
tapCell(app, tg, Math.floor(timedA / tg.n), timedA % tg.n);
var timedBefore = tg.timerMs;
tapCell(app, tg, Math.floor(timedB / tg.n), timedB % tg.n);
tapCell(app, tg, Math.floor(timedB / tg.n), timedB % tg.n);
check('限时误放扣 5 秒并提示',
  tg.mistakes === 1 &&
  Math.abs((timedBefore - tg.timerMs) - 5000) < 0.01 &&
  app.toast.text === fmt(copy.endlessMistakePenalty, 5),
  'before=' + timedBefore + ' timer=' + tg.timerMs + ' toast=' + app.toast.text);
tg.timerMs = 1;
tg.update(0.01);
frames(app, 1);
check('时间耗尽进入结算',
  sceneName(app) === 'endless-result' &&
  app.sm.top().info.reason === 'timeout',
  'scene=' + sceneName(app));
tap(app.layout.endlessResult().back.cx, app.layout.endlessResult().back.cy);
frames(app, 1);
check('限时结算返回大厅', sceneName(app) === 'endless');
tap(app.layout.endless().back.cx, app.layout.endless().back.cy);
frames(app, 1);
check('无尽大厅返回首页', sceneName(app) === 'home');

app.endless.unlocked = endlessUnlockedOld;
configUI.LEADERBOARD_ENTRY_ENABLED = false;

/* ---------------- 7g. S6 广告（激励视频 / 插屏） ---------------- */

console.log('[7g] S6 广告（微信激励视频 / 插屏）');
(function () {
  var configAd = require('../js/data/config');
  var platformAds = require('../js/platform/ads');
  var clockAd = require('../js/core/clock');
  var dateAd = require('../js/core/date');
  var ProgressSvc = require('../js/services/progress');
  var DailySvc = require('../js/services/daily');
  var SigninSvc = require('../js/services/signin');
  var AdRewardSvc = require('../js/services/ad-reward');

  // Node 桩环境也报告 platform=devtools；默认阻止真实广告，这里放行以测广告流程。
  var AD_BLOCK_DEFAULT = configAd.AD_BLOCK_DEVTOOLS;
  configAd.AD_BLOCK_DEVTOOLS = false;

  function at(y, m, d, h, mi) {
    return new Date(y, m - 1, d, h || 10, mi || 0, 0, 0).getTime();
  }
  clockAd.setSource(function () { return at(2026, 12, 9, 10, 0); });
  var TODAY = dateAd.key(clockAd.now());
  var YESTERDAY = dateAd.add(TODAY, -1);

  function makeAds(cleared) {
    var save = {
      data: Save.defaults(),
      dirty: false,
      touch: function () { this.dirty = true; }
    };
    var progress = new ProgressSvc(save);
    var daily = new DailySvc(progress);
    var signin = new SigninSvc(progress, daily);
    var ads = new AdRewardSvc(progress, daily, signin);
    ads.init();
    for (var i = 1; i <= (cleared || 0); i++) {
      progress.completeLevel(i, { paws: 1, timeMs: 1000 });
    }
    return {
      save: save,
      progress: progress,
      daily: daily,
      signin: signin,
      ads: ads
    };
  }

  check('S6 广告位为真实 ID 且默认开启',
    configAd.ADS_ENABLED === true &&
    configAd.AD_INTERSTITIAL_ENABLED === true &&
    configAd.AD_UNITS.rewarded === 'adunit-ef030453ad9cd42f' &&
    configAd.AD_UNITS.interstitial === 'adunit-0fcdf1ec93355317' &&
    configAd.AD_LIMITS.dailyTotal === 8 &&
    configAd.AD_LIMITS.result === 3 &&
    configAd.AD_LIMITS.hint === 5 &&
    configAd.AD_LIMITS.chest === 1 &&
    configAd.AD_LIMITS.makeupPerWeek === 1 &&
    configAd.AD_LIMITS.interstitialDaily === 3 &&
    configAd.AD_LIMITS.interstitialGapMs === 120000 &&
    configAd.AD_REWARDS.chestCoins === 30 &&
    configAd.AD_REWARDS.chestFragments === 1);
  check('广告平台能力可用（冒烟桩提供官方接口）',
    platformAds.rewardedSupported() && platformAds.interstitialSupported());

  // 开发者工具没有真实广告环境：不能调用 create/show，否则会触发
  // operateWXDataForAd:fail system apperror；入口提示改用真机预览。
  var devCreated = adLog.rewardedCreated;
  var devShows = adLog.rewardedShows;
  var devAck = null;
  configAd.AD_BLOCK_DEVTOOLS = true;
  var acceptedDev = platformAds.showRewarded(function (res) { devAck = res; });
  check('开发者工具不调用真实广告并返回明确原因',
    AD_BLOCK_DEFAULT === true &&
    acceptedDev === false && !!devAck && devAck.reason === 'devtools' &&
    adLog.rewardedCreated === devCreated &&
    adLog.rewardedShows === devShows,
    devAck ? JSON.stringify(devAck) : 'no ack');
  configAd.AD_BLOCK_DEVTOOLS = false;

  /* ---- 门槛：10 关前全部隐藏；主线翻倍从第 11 关起 ---- */
  var g = makeAds(9);
  g.save.data.coins = 0;
  g.save.data.tickets = 0;
  g.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  g.save.data.daily.history[TODAY] = { timeMs: 60000, paws: 2 };
  var mainInfo = { levelIndex: 11, firstClear: true, coins: 20 };
  check('完成 10 关前四个激励入口全部不出现',
    !g.ads.canResult(mainInfo) &&
    !g.ads.canHint() &&
    !g.ads.canChest() &&
    !g.ads.canMakeup());

  g.progress.completeLevel(10, { paws: 1, timeMs: 1000 });
  g.save.data.coins = 0;
  check('完成 10 关后开放，主线翻倍只从第 11 关起',
    g.ads.canResult(mainInfo) &&
    !g.ads.canResult({ levelIndex: 10, firstClear: true, coins: 20 }) &&
    !g.ads.canResult({ levelIndex: 11, firstClear: true, coins: 20, replay: true }) &&
    !g.ads.canResult({ levelIndex: 11, firstClear: true, coins: 20, guarded: true }) &&
    g.ads.canResult({ daily: true, firstClear: true, coins: 80 }) &&
    g.ads.canHint() &&
    g.ads.canChest() &&
    g.ads.canMakeup());

  configAd.ADS_ENABLED = false;
  check('ADS_ENABLED 关闭时四个入口全部不出现',
    !g.ads.canResult(mainInfo) && !g.ads.canHint() &&
    !g.ads.canChest() && !g.ads.canMakeup());
  configAd.ADS_ENABLED = true;

  /* ---- 激励视频：完整观看才发奖；提前关闭不发奖 ---- */
  adLog.reset();
  var r = makeAds(10);
  r.save.data.ads.firstDate = YESTERDAY;
  r.save.data.coins = 50;
  var createdBefore = adLog.rewardedCreated;
  var coins0 = r.progress.coins();
  var resultAck = null;
  var acceptedR = r.ads.start('result', mainInfo, function (res) {
    resultAck = res;
  });
  check('激励视频完整观看后结算金币翻倍',
    acceptedR === true &&
    !!resultAck && resultAck.ok === true && resultAck.gain.coins === 20 &&
    r.progress.coins() === coins0 + 20 &&
    r.save.data.ads.counts.result === 1 &&
    r.save.data.ads.counts.total === 1,
    resultAck ? JSON.stringify(resultAck) : 'no ack');
  check('激励视频只创建一个单例且使用配置广告位',
    adLog.rewardedCreated === createdBefore + 1 &&
    adLog.rewardedUnit === configAd.AD_UNITS.rewarded);

  adLog.mode = 'manual';
  var busyAck = null;
  var pendingAck = null;
  var coinsBeforeManual = r.progress.coins();
  var acceptedM = r.ads.start('result', mainInfo, function (res) {
    pendingAck = res;
  });
  var acceptedBusy = r.ads.start('result', mainInfo, function (res) {
    busyAck = res;
  });
  adLog.emitClose(false);
  check('播放期间重复点击返回 busy，提前关闭不发奖不扣资源',
    acceptedM === true && acceptedBusy === false &&
    !!busyAck && busyAck.reason === 'busy' &&
    !!pendingAck && pendingAck.ok === false && pendingAck.reason === 'notended' &&
    r.progress.coins() === coinsBeforeManual &&
    r.save.data.ads.counts.result === 1 &&
    r.save.data.ads.counts.total === 1,
    pendingAck ? JSON.stringify(pendingAck) : 'no ack');
  adLog.reset();

  /* ---- 提示补给：券 0 且金币 <45 才出现，只发 1 张券 ---- */
  adLog.reset();
  var h = makeAds(10);
  h.save.data.ads.firstDate = YESTERDAY;
  h.save.data.tickets = 0;
  h.save.data.coins = 10;
  var hintAck = null;
  var hintBefore = h.progress.tickets();
  var acceptedH = h.ads.start('hint', null, function (res) { hintAck = res; });
  check('提示补给只发 1 张券且不自动使用',
    acceptedH === true && !!hintAck && hintAck.ok === true &&
    hintAck.gain.tickets === 1 &&
    hintBefore === 0 && h.progress.tickets() === 1 &&
    h.save.data.ads.counts.hint === 1 &&
    !h.ads.canHint());
  var h2 = makeAds(10);
  h2.save.data.ads.firstDate = YESTERDAY;
  h2.save.data.tickets = 0;
  h2.save.data.coins = configAd.HINT_COIN_COST;
  var h3 = makeAds(10);
  h3.save.data.ads.firstDate = YESTERDAY;
  h3.save.data.tickets = 1;
  h3.save.data.coins = 0;
  check('提示券足够或金币足够时不出现广告补给',
    !h2.ads.canHint() && !h3.ads.canHint());

  /* ---- 每日宝箱：当日每日通关后 1 次/日 ---- */
  adLog.reset();
  var c = makeAds(10);
  c.save.data.ads.firstDate = YESTERDAY;
  c.save.data.daily.history[TODAY] = { timeMs: 60000, paws: 2 };
  var chestCoins0 = c.progress.coins();
  var chestFrag0 = c.progress.fragments();
  var chestAck = null;
  var acceptedC = c.ads.start('chest', null, function (res) { chestAck = res; });
  check('每日宝箱完整观看发 30 金币 + 1 碎片且每日一次',
    acceptedC === true && !!chestAck && chestAck.ok === true &&
    chestAck.gain.coins === 30 && chestAck.gain.fragments === 1 &&
    c.progress.coins() === chestCoins0 + 30 &&
    c.progress.fragments() === chestFrag0 + 1 &&
    c.save.data.ads.counts.chest === 1 &&
    !c.ads.canChest());
  var c2 = makeAds(10);
  c2.save.data.ads.firstDate = YESTERDAY;
  c2.save.data.daily.history[TODAY] = { timeMs: 60000, paws: 2 };
  c2.save.data.daily.timeGuardDate = TODAY;
  check('时间回拨受限日不出现每日宝箱', !c2.ads.canChest());

  /* ---- 补签卡补给：漏 1 天且无卡，每周 1 次 ---- */
  adLog.reset();
  var m = makeAds(10);
  m.save.data.ads.firstDate = YESTERDAY;
  m.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  m.save.data.makeupCards = 0;
  var makeupAck = null;
  var acceptedMk = m.ads.start('makeup', null, function (res) { makeupAck = res; });
  check('补签卡补给只加 1 张卡且不自动补签',
    acceptedMk === true && !!makeupAck && makeupAck.ok === true &&
    makeupAck.gain.makeup === 1 &&
    m.progress.makeupCards() === 1 &&
    m.save.data.ads.makeupCount === 1 &&
    !m.ads.canMakeup());
  var m2 = makeAds(10);
  m2.save.data.ads.firstDate = YESTERDAY;
  m2.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  m2.save.data.makeupCards = 0;
  m2.save.data.ads.makeupCount = 1;
  var m3 = makeAds(10);
  m3.save.data.ads.firstDate = YESTERDAY;
  m3.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  m3.save.data.makeupCards = 0;
  m3.save.data.signin.makeupUsed = configAd.MAKEUP_WEEKLY_LIMIT;
  m3.save.data.signin.makeupWeek = dateAd.weekKey(TODAY);
  check('补签卡每周限 1 次且不绕过补签上限',
    !m2.ads.canMakeup() && !m3.ads.canMakeup());

  /* ---- 频控：每日总量 / 跨日重置 / 跨周重置 ---- */
  adLog.reset();
  var cap = makeAds(10);
  cap.save.data.ads.firstDate = YESTERDAY;
  cap.save.data.coins = 0;
  cap.save.data.tickets = 0;
  cap.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  cap.save.data.daily.history[TODAY] = { timeMs: 60000, paws: 2 };
  var capOks = 0;
  for (var ci = 0; ci < 3; ci++) {
    cap.ads.start('result', mainInfo, function (res) { if (res.ok) capOks++; });
  }
  check('结算翻倍每日限 3 次',
    capOks === 3 && cap.save.data.ads.counts.result === 3 &&
    !cap.ads.canResult(mainInfo));
  cap.save.data.ads.counts.total = 8;
  cap.save.data.ads.counts.result = 0;
  cap.save.data.ads.counts.hint = 0;
  cap.save.data.ads.counts.chest = 0;
  cap.save.data.ads.makeupCount = 0;
  cap.save.data.coins = 0;
  cap.save.data.tickets = 0;
  check('激励视频每日总计 8 次后四个入口全部关闭',
    !cap.ads.canResult(mainInfo) &&
    !cap.ads.canHint() &&
    !cap.ads.canChest() &&
    !cap.ads.canMakeup());
  cap.save.data.ads.date = dateAd.add(TODAY, -1);
  cap.ads.init();
  check('跨自然日重置激励计数且保留首日记录',
    cap.save.data.ads.counts.total === 0 &&
    cap.save.data.ads.firstDate === YESTERDAY &&
    cap.ads.canResult(mainInfo));
  cap.save.data.ads.week = dateAd.add(dateAd.weekKey(TODAY), -7);
  cap.save.data.ads.makeupCount = 1;
  cap.ads.init();
  check('跨自然周重置补签卡补给次数',
    cap.save.data.ads.makeupCount === 0);

  /* ---- 插屏：首日不弹 / 每日 3 次 / 间隔 120 秒 / 失败静默 ---- */
  adLog.reset();
  var inter = makeAds(10);
  inter.ads.armInterstitial();
  check('插屏使用首日不展示',
    inter.ads.takeInterstitial() === false);
  inter.save.data.ads.firstDate = YESTERDAY;
  inter.save.data.ads.lastInterstitialAt = 0;
  inter.ads.armInterstitial();
  var interCreatedBefore = adLog.interstitialCreated;
  check('次日结算返回地图后可展示并记账',
    inter.ads.takeInterstitial() === true &&
    inter.save.data.ads.counts.interstitial === 1 &&
    inter.save.data.ads.lastInterstitialAt === clockAd.now());
  check('插屏只创建一个实例且使用配置广告位',
    inter.ads.showInterstitial() === true &&
    adLog.interstitialCreated === interCreatedBefore + 1 &&
    adLog.interstitialUnit === configAd.AD_UNITS.interstitial);
  inter.ads.armInterstitial();
  check('插屏 120 秒间隔内不重复',
    inter.ads.takeInterstitial() === false);
  clockAd.setSource(function () { return at(2026, 12, 9, 10, 3); });
  inter.ads.armInterstitial();
  check('间隔超过 120 秒后可再次展示',
    inter.ads.takeInterstitial() === true &&
    inter.save.data.ads.counts.interstitial === 2);
  inter.save.data.ads.counts.interstitial = configAd.AD_LIMITS.interstitialDaily;
  inter.save.data.ads.lastInterstitialAt = clockAd.now() - 200000;
  inter.ads.armInterstitial();
  check('插屏每日最多 3 次',
    inter.ads.takeInterstitial() === false);
  inter.save.data.ads.counts.interstitial = 0;
  inter.save.data.ads.lastInterstitialAt = 0;
  inter.ads.armInterstitial();
  inter.ads.takeInterstitial();
  var showsBeforeFail = adLog.interstitialShows;
  var loadsBeforeFail = adLog.interstitialLoads;
  adLog.interstitialFail = true;
  var failShown = inter.ads.showInterstitial();
  check('插屏加载失败静默且只重试一次',
    failShown === true &&
    adLog.interstitialShows - showsBeforeFail === 2 &&
    adLog.interstitialLoads - loadsBeforeFail === 1);
  adLog.interstitialFail = false;
  adLog.reset();
})();

(function () {
  /* ---- 结算页按钮：只发一次；10 关前/第 10 关不画 ---- */
  var configAd = require('../js/data/config');
  var clockAd = require('../js/core/clock');
  var dateAd = require('../js/core/date');
  var ProgressSvc = require('../js/services/progress');
  var DailySvc = require('../js/services/daily');
  var SigninSvc = require('../js/services/signin');
  var AdRewardSvc = require('../js/services/ad-reward');
  var LayoutSvc = require('../js/ui/layout');

  var REAL_NOW = function () { return Date.now(); };
  function at(y, m, d, h) {
    return new Date(y, m - 1, d, h || 10, 0, 0, 0).getTime();
  }
  clockAd.setSource(function () { return at(2026, 12, 9, 10, 0); });
  var TODAY = dateAd.key(clockAd.now());
  var YESTERDAY = dateAd.add(TODAY, -1);

  function makeAds(cleared) {
    var save = {
      data: Save.defaults(),
      dirty: false,
      touch: function () { this.dirty = true; }
    };
    var progress = new ProgressSvc(save);
    var daily = new DailySvc(progress);
    var signin = new SigninSvc(progress, daily);
    var ads = new AdRewardSvc(progress, daily, signin);
    ads.init();
    for (var i = 1; i <= (cleared || 0); i++) {
      progress.completeLevel(i, { paws: 1, timeMs: 1000 });
    }
    return { save: save, progress: progress, ads: ads };
  }

  var uiAds = makeAds(10);
  uiAds.save.data.ads.firstDate = YESTERDAY;
  var oldAd = app.adReward;
  app.adReward = uiAds.ads;
  adLog.reset();

  var baseInfo = {
    levelIndex: 11,
    n: 6,
    timeMs: 42000,
    moves: 10,
    hints: 0,
    mistakes: 0,
    paws: 2,
    coins: 20,
    firstClear: true,
    isNewBest: false,
    bestTimeMs: 0,
    newCats: [],
    newAchievements: [],
    nextIndex: 12
  };
  app.sm.push('result', baseInfo);
  frames(app, 60);
  var RL = app.sm.top().L;
  var uiCoins0 = uiAds.progress.coins();
  tap(RL.ad.x + RL.ad.w / 2, RL.ad.y + RL.ad.h / 2);
  check('结算页广告按钮位于奖励与主按钮之间且可领取',
    sceneName(app) === 'result' &&
    app.sm.top().adClaimed === true &&
    uiAds.progress.coins() === uiCoins0 + 20,
    'coins=' + uiAds.progress.coins());
  frames(app, 1);
  check('看完激励视频弹出金币到账反馈',
    app.adGain.active() && app.adGain.current.kind === 'result' &&
    app.adGain.current.gain.coins === 20 &&
    app.renderer.ctx.texts.indexOf(copy.adResultGainTitle) >= 0 &&
    app.renderer.ctx.texts.indexOf(fmt(copy.adResultGainAmount, 20)) >= 0,
    'texts=' + app.renderer.ctx.texts.join('/'));
  // 点击主 CTA 位置：弹窗先吃掉这次点击，不穿透进下一关
  tap(RL.cta.x + RL.cta.w / 2, RL.cta.y + RL.cta.h / 2);
  frames(app, 1);
  check('奖励弹窗拦截下层按钮，收下后留在结算页',
    !app.adGain.active() && sceneName(app) === 'result',
    'scene=' + sceneName(app));
  tap(RL.ad.x + RL.ad.w / 2, RL.ad.y + RL.ad.h / 2);
  check('收下反馈后重复点击广告按钮不重复发奖',
    !app.adGain.active() &&
    uiAds.progress.coins() === uiCoins0 + 20 &&
    uiAds.save.data.ads.counts.result === 1);
  app.sm.pop();
  frames(app, 1);

  /* ---- 其余三个激励场景复用同一张到账弹窗 ---- */
  uiAds.save.data.daily.history[TODAY] = { timeMs: 60000, paws: 2 };
  app.sm.push('daily');
  frames(app, 2);
  var DL = app.layout.daily();
  var chestCoinsBefore = uiAds.progress.coins();
  tap(DL.reward.chest.x + DL.reward.chest.w / 2,
    DL.reward.chest.y + DL.reward.chest.h / 2);
  frames(app, 1);
  check('每日宝箱到账沿用金币到账弹窗',
    app.adGain.active() && app.adGain.current.kind === 'chest' &&
    uiAds.progress.coins() === chestCoinsBefore + 30 &&
    app.renderer.ctx.texts.indexOf(copy.adChestGainTitle) >= 0 &&
    app.renderer.ctx.texts.indexOf(fmt(copy.adChestGainAmount, 30)) >= 0 &&
    app.renderer.ctx.texts.indexOf(fmt(copy.adChestGainNote, 1)) >= 0,
    'texts=' + app.renderer.ctx.texts.join('/'));
  tap(10, 10);
  frames(app, 1);
  check('宝箱到账弹窗收下后关闭', !app.adGain.active());
  app.sm.pop();
  frames(app, 1);

  uiAds.save.data.tickets = 0;
  uiAds.save.data.coins = 10;
  app.sm.push('game', { levelIndex: 1 });
  frames(app, 2);
  var hintScene = app.sm.top();
  hintScene._startHintAd();
  frames(app, 1);
  check('提示补给到账沿用金币到账弹窗',
    app.adGain.active() && app.adGain.current.kind === 'hint' &&
    uiAds.progress.tickets() === 1 &&
    app.renderer.ctx.texts.indexOf(copy.adHintGainTitle) >= 0 &&
    app.renderer.ctx.texts.indexOf(fmt(copy.adHintGainAmount, 1)) >= 0,
    'texts=' + app.renderer.ctx.texts.join('/'));
  var hintElapsed0 = hintScene.elapsed;
  var hintAdT0 = app.adGain.current.t;
  frames(app, 30);
  check('到账弹窗期间对局计时暂停，弹窗自身继续计时',
    hintScene.elapsed === hintElapsed0 && app.adGain.current.t > hintAdT0,
    'elapsed=' + hintScene.elapsed + '/' + hintElapsed0);
  tap(10, 10);
  frames(app, 1);
  check('提示券到账弹窗收下后关闭', !app.adGain.active());
  app.sm.pop();
  frames(app, 1);

  uiAds.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  uiAds.save.data.makeupCards = 0;
  var appSigninLast = app.save.data.signin.lastDate;
  var appMakeupCards = app.save.data.makeupCards;
  app.save.data.signin.lastDate = dateAd.add(TODAY, -2);
  app.save.data.makeupCards = 0;
  app.sm.push('checkin');
  frames(app, 2);
  var makeupScene = app.sm.top();
  frames(app, 1);
  var CL = app.layout.checkin();
  tap(CL.makeup.ad.x + CL.makeup.ad.w / 2,
    CL.makeup.ad.y + CL.makeup.ad.h / 2);
  frames(app, 1);
  check('补签卡补给到账沿用金币到账弹窗',
    app.adGain.active() && app.adGain.current.kind === 'makeup' &&
    uiAds.progress.makeupCards() === 1 &&
    app.renderer.ctx.texts.indexOf(copy.adMakeupGainTitle) >= 0 &&
    app.renderer.ctx.texts.indexOf(fmt(copy.adMakeupGainAmount, 1)) >= 0,
    'texts=' + app.renderer.ctx.texts.join('/'));
  tap(10, 10);
  frames(app, 1);
  check('补签卡到账弹窗收下后关闭', !app.adGain.active());
  app.sm.pop();
  app.save.data.signin.lastDate = appSigninLast;
  app.save.data.makeupCards = appMakeupCards;
  frames(app, 1);

  var lv10Ads = makeAds(10);
  lv10Ads.save.data.ads.firstDate = YESTERDAY;
  app.adReward = lv10Ads.ads;
  var lowInfo = {};
  for (var k in baseInfo) if (baseInfo.hasOwnProperty(k)) lowInfo[k] = baseInfo[k];
  lowInfo.levelIndex = 10;
  app.sm.push('result', lowInfo);
  frames(app, 60);
  check('主线第 10 关结算不显示广告按钮',
    app.renderer.ctx.texts.indexOf(copy.adResultBtn) === -1);
  app.sm.pop();
  frames(app, 1);

  /* ---- 结算 → 地图：pop 回已有地图后延迟触发一次插屏 ---- */
  var interTaken = 0;
  var interShown = 0;
  app.adReward = {
    takeInterstitial: function () {
      interTaken++;
      // 第一次是地图首次 enter（未 arm），第二次是结算返回时的 resume
      return interTaken === 2;
    },
    showInterstitial: function () { interShown++; return true; }
  };
  app.sm.push('levelmap');
  app.sm.push('result');
  app.sm.pop();
  frames(app, 15);
  check('结算 pop 回地图后延迟展示一次插屏',
    interTaken === 2 && interShown === 1 &&
    app.sm.top().interstitialPending === false,
    'taken=' + interTaken + ' shown=' + interShown);
  app.sm.pop();
  frames(app, 1);
  app.adReward = oldAd;

  /* ---- 320×568 布局：奖励与广告并排，且与主 CTA 保持间距 ---- */
  var L375 = new LayoutSvc({
    width: 375, height: 812, dpr: 2, safeTop: 44, safeBottom: 34,
    menu: { bottom: 56 }
  });
  var L320 = new LayoutSvc({
    width: 320, height: 568, dpr: 2, safeTop: 20, safeBottom: 0
  });
  // 短视频胶囊把内容下推后，仍要保证广告按钮不贴近主 CTA。
  var L320M = new LayoutSvc({
    width: 320, height: 568, dpr: 2, safeTop: 20, safeBottom: 0,
    menu: { width: 87, height: 32, top: 48, right: 310, bottom: 80, left: 223 }
  });
  function adLayoutOk(L) {
    var r = L.result(true);
    var d = L.daily();
    var c = L.checkin();
    return r.reward.box &&
      r.ad.y >= r.stats.y + r.stats.h &&
      Math.abs(r.ad.y - r.reward.box.y) < 0.5 &&
      Math.abs(r.ad.h - r.reward.box.h) < 0.5 &&
      r.ad.x >= r.reward.box.x + r.reward.box.w &&
      r.ad.y + r.ad.h <= r.cta.y - 24 * L.s &&
      r.ad.x >= r.margin &&
      r.ad.x + r.ad.w <= L.w - r.margin + 0.5 &&
      d.reward.chest.x >= d.reward.x + d.reward.textW &&
      d.reward.chest.x + d.reward.chest.w <= d.reward.x + d.reward.w &&
      d.reward.chest.y >= d.reward.y &&
      d.reward.chest.y + d.reward.chest.h <= d.reward.y + d.reward.h &&
      c.makeup.ad.x >= c.makeup.x + c.makeup.textW &&
      c.makeup.ad.x + c.makeup.ad.w <= c.makeup.shop.x &&
      c.makeup.shop.x + c.makeup.shop.w <= c.makeup.x + c.makeup.w &&
      c.makeup.ad.y >= c.makeup.y &&
      c.makeup.ad.y + c.makeup.ad.h <= c.makeup.y + c.makeup.h;
  }
  check('广告入口在 375×812 布局内不重叠', adLayoutOk(L375));
  check('广告入口在 320×568 布局内不重叠', adLayoutOk(L320));
  check('广告入口在 320×568 有胶囊时仍不重叠', adLayoutOk(L320M));
  check('结算广告按钮放大到 46px 高并高于主 CTA 至少 24px',
    [L375, L320, L320M].every(function (L) {
      var r = L.result(true);
      return r.ad.h >= 46 * L.s - 0.5 &&
        r.ad.w > r.reward.box.w &&
        r.cta.y - (r.ad.y + r.ad.h) >= 24 * L.s;
    }));
  check('结算双按钮整体上移且距屏幕底部至少 24×s',
    [L375, L320, L320M].every(function (L) {
      var r = L.result(true);
      var bottomGap = L.h - L.safeBottom - (r.map.y + r.map.h);
      return r.cta.y + r.cta.h < r.map.y &&
        bottomGap >= 24 * L.s - 0.5 &&
        bottomGap <= 40 * L.s + 0.5;
    }));

  clockAd.setSource(REAL_NOW);
  adLog.reset();
})();

/* ---------------- 8. 小屏布局 ---------------- */

console.log('[8] 320×568 小屏布局');
var Layout = require('../js/ui/layout');
var small = new Layout({ width: 320, height: 568, dpr: 2, safeTop: 20, safeBottom: 0 });
var SG = small.game(7);
check('小屏棋盘不越界', SG.board.y + SG.board.size <= SG.band.y + 0.5,
  'bottom=' + (SG.board.y + SG.board.size).toFixed(1) + ' band=' + SG.band.y.toFixed(1));
check('小屏缩放被限制在 0.9~1.15', small.s >= 0.9 && small.s <= 1.15, 's=' + small.s);
var sConfirm = small.confirm();
var sBodyFont = Math.max(10, Math.round(15 * small.s));
var sConfirmBody2 = fmt(copy.excludeConfirmBody2, configUI.EXCLUDE_COIN_COST);
check('小屏排除确认两行文案放得下',
  copy.excludeConfirmBody1.length * sBodyFont <= sConfirm.body.w + 1 &&
  sConfirmBody2.length * sBodyFont <= sConfirm.body.w + 1,
  'bodyW=' + sConfirm.body.w.toFixed(1) +
  ' l1=' + (copy.excludeConfirmBody1.length * sBodyFont) +
  ' l2=' + (sConfirmBody2.length * sBodyFont));
var sGuide = small.guide();
var sGuideFont = Math.max(10, Math.round(12 * small.s));
var sGuideLineBottom = sGuide.tip.y + 44 * small.s + 3 * 21 * small.s + sGuideFont;
check('小屏玩法说明第 3 页四条说明不溢出',
  sGuideLineBottom <= sGuide.tip.y + sGuide.tip.h + 0.5,
  'bottom=' + sGuideLineBottom.toFixed(1) +
  ' cardBottom=' + (sGuide.tip.y + sGuide.tip.h).toFixed(1));
check('小屏图例不溢出', small.game(9).legend.item >= 14, 'item=' + small.game(9).legend.item.toFixed(1));
check('小屏对局纵向层级不重叠',
  SG.hud.y + SG.hud.h <= SG.legend.y &&
  SG.legend.y + SG.legend.h <= SG.rules.y &&
  SG.rules.y + SG.rules.h <= SG.board.y,
  'hud=' + SG.hud.y.toFixed(1) + ' legend=' + SG.legend.y.toFixed(1) +
  ' rules=' + SG.rules.y.toFixed(1) + ' board=' + SG.board.y.toFixed(1));
check('小屏 HUD 胶囊不溢出',
  SG.hud.progress.x >= 0 &&
  SG.hud.time.x + SG.hud.time.w <= 320 + 0.5);
check('小屏规则三卡放得下',
  SG.rules.cardW > 20 &&
  SG.rules.x + SG.rules.cardW * 3 + SG.rules.gap * 2 <= SG.rules.x + SG.rules.w + 0.5,
  'cardW=' + SG.rules.cardW.toFixed(1));
check('小屏工具胶囊在屏内且不重叠', (function () {
  for (var ti = 0; ti < SG.tools.length; ti++) {
    var c = SG.tools[ti].capsule;
    if (!c || c.x < 0 || c.x + c.w > 320 + 0.5) return false;
    if (c.y + c.h > 568 + 0.5) return false;
    if (ti && SG.tools[ti - 1].capsule.x + SG.tools[ti - 1].capsule.w > c.x + 0.5) return false;
  }
  return true;
})());

var SR = small.result();
check('小屏结算主按钮在屏内', SR.cta.y + SR.cta.h <= 568 + 0.5);
check('小屏结算次按钮在屏内', SR.map.y + SR.map.h <= 568 + 0.5);
check('小屏结算信息卡不与按钮重叠', SR.stats.y + SR.stats.h < SR.cta.y);
check('小屏结算新解锁摘要不压信息卡',
  SR.unlockY > SR.ratingY && SR.unlockY < SR.stats.y,
  'rating=' + SR.ratingY.toFixed(1) + ' unlock=' + SR.unlockY.toFixed(1) +
  ' stats=' + SR.stats.y.toFixed(1));
check('小屏结算最佳缎带不越界',
  SR.stats.ribbon.x >= SR.stats.x &&
  SR.stats.ribbon.x + SR.stats.ribbon.w <= SR.stats.x + SR.stats.w + 0.5,
  'ribbonRight=' + (SR.stats.ribbon.x + SR.stats.ribbon.w).toFixed(1));
check('小屏三爪横排放得下', SR.paws.size * 3 + SR.paws.gap * 2 <= 320);

var S4 = small.game(4);
check('小屏 4×4 棋盘不越界', S4.board.y + S4.board.size <= S4.band.y + 0.5);
check('小屏 4×4 格子边长 ≥ 40px', S4.geom.tile >= 40, 'tile=' + S4.geom.tile.toFixed(1));

var S8 = small.game(8);
check('小屏 8×8 棋盘不越界', S8.board.y + S8.board.size <= S8.band.y + 0.5,
  'bottom=' + (S8.board.y + S8.board.size).toFixed(1) + ' band=' + S8.band.y.toFixed(1));
check('小屏 8×8 格子边长 ≥ 24px', S8.geom.tile >= 24, 'tile=' + S8.geom.tile.toFixed(1));
check('小屏 8×8 图例不溢出', S8.legend.item * 8 + S8.legend.gap * 7 <= 320,
  'legend=' + (S8.legend.item * 8 + S8.legend.gap * 7).toFixed(1));

var S9 = small.game(9);
check('小屏 9×9 棋盘不越界', S9.board.y + S9.board.size <= S9.band.y + 0.5,
  'bottom=' + (S9.board.y + S9.board.size).toFixed(1) + ' band=' + S9.band.y.toFixed(1));
check('小屏 9×9 格子边长 ≥ 24px', S9.geom.tile >= 24, 'tile=' + S9.geom.tile.toFixed(1));
check('小屏 9×9 图例不溢出', S9.legend.item * 9 + S9.legend.gap * 8 <= 320,
  'legend=' + (S9.legend.item * 9 + S9.legend.gap * 8).toFixed(1));

var SH = small.home();
check('小屏首页内容依次排开不越界',
  SH.deco.stage.cy - SH.deco.stage.r > SH.kicker.y + SH.kicker.h &&
  SH.catTag.y + SH.catTag.h <= SH.cta.y &&
  SH.cta.y + SH.cta.h <= SH.cards[0].y &&
  SH.cards[0].y + SH.cards[0].h < SH.footerY && SH.footerY <= 568,
  'tagBottom=' + (SH.catTag.y + SH.catTag.h).toFixed(1) +
  ' cta=' + SH.cta.y.toFixed(1) +
  ' cardsBottom=' + (SH.cards[0].y + SH.cards[0].h).toFixed(1) +
  ' footer=' + SH.footerY.toFixed(1));
var SHE = small.home({ endless: true });
check('小屏无尽横幅不压三宫格与页脚',
  !!SHE.endless &&
  SHE.endless.y >= SHE.cta.y + SHE.cta.h &&
  SHE.endless.y + SHE.endless.h <= SHE.cards[0].y &&
  SHE.cards[0].y + SHE.cards[0].h < SHE.footerY &&
  SHE.footerY <= 568 + 0.5,
  'bannerBottom=' + (SHE.endless ? SHE.endless.y + SHE.endless.h : 0) +
  ' cardTop=' + SHE.cards[0].y.toFixed(1));
var SEL = small.endless();
check('小屏无尽大厅模式卡/规则/按钮在屏内',
  SEL.hero.y + SEL.hero.h <= SEL.modes.timed.y &&
  SEL.modes.timed.y + SEL.modes.timed.h <= SEL.rules.y &&
  SEL.modes.casual.y === SEL.modes.timed.y &&
  SEL.rules.y + SEL.rules.h <= SEL.cta.y &&
  SEL.cta.y + SEL.cta.h <= 568 + 0.5 &&
  SEL.modes.timed.x + SEL.modes.timed.w <= SEL.modes.casual.x,
  'rulesBottom=' + (SEL.rules.y + SEL.rules.h).toFixed(1) +
  ' ctaY=' + SEL.cta.y.toFixed(1));
var SEG = small.endlessGame(9);
check('小屏无尽对局棋盘与两枚工具在屏内',
  SEG.board.y + SEG.board.size <= SEG.band.y + 0.5 &&
  SEG.tools.length === 2 &&
  SEG.tools[0].capsule.x >= 0 &&
  SEG.tools[1].capsule.x + SEG.tools[1].capsule.w <= 320 + 0.5 &&
  SEG.tools[0].capsule.x + SEG.tools[0].capsule.w <=
    SEG.tools[1].capsule.x + 0.5,
  'boardBottom=' + (SEG.board.y + SEG.board.size).toFixed(1));
var SER = small.endlessResult();
check('小屏无尽结算卡片与按钮在屏内',
  SER.stats.y + SER.stats.h <= SER.best.y &&
  SER.best.y + SER.best.h <= SER.secondary.y &&
  SER.secondary.y + SER.secondary.h <= SER.primary.y &&
  SER.primary.y + SER.primary.h <= 568 + 0.5,
  'primaryBottom=' + (SER.primary.y + SER.primary.h).toFixed(1));

var SMAP = small.levelmap();
var smapRows = 5;
var smapTotalH = (smapRows - 1) * SMAP.nodeGap + SMAP.nodeR * 2;
var smapStartY = SMAP.list.y +
  Math.max(SMAP.nodePadTop, (SMAP.list.h - smapTotalH) / 2) + SMAP.nodeR;
var smapBottom = smapStartY + (smapRows - 1) * SMAP.nodeGap + SMAP.nodeR + 16 * small.s;
check('小屏地图章节横幅与进度条在屏内',
  SMAP.chapter.x >= 0 &&
  SMAP.chapter.x + SMAP.chapter.w <= 320 + 0.5 &&
  SMAP.chapter.bar.x >= SMAP.chapter.x &&
  SMAP.chapter.bar.x + SMAP.chapter.bar.w <=
    SMAP.chapter.x + SMAP.chapter.w &&
  SMAP.chapter.y + SMAP.chapter.h <= SMAP.list.y);
check('小屏地图 20 个节点与盖章不越界',
  smapBottom <= 568 + 0.5 &&
  SMAP.list.w / 4 + SMAP.nodeR + 10 * small.s <= 320 &&
  SMAP.paws.gap * 2 + SMAP.paws.size * 0.55 <= SMAP.nodeR * 2,
  'bottom=' + smapBottom.toFixed(1) + ' nodeR=' + SMAP.nodeR.toFixed(1) +
  ' pawW=' + (SMAP.paws.gap * 2 + SMAP.paws.size * 0.55).toFixed(1));
check('小屏地图当前关探头与角标小锁不越界',
  SMAP.list.w / 4 * 3.5 + SMAP.nodeR * SMAP.pin.offset + SMAP.pin.r <= 320 + 0.5 &&
  smapStartY - SMAP.nodeR * SMAP.pin.offset - SMAP.pin.r >=
    SMAP.chapter.y + SMAP.chapter.h &&
  SMAP.chapter.bar.h >= 6 * small.s &&
  SMAP.chapter.bar.paw < SMAP.chapter.bar.h * 2,
  'pinRight=' + (SMAP.list.w / 4 * 3.5 + SMAP.nodeR * SMAP.pin.offset + SMAP.pin.r).toFixed(1));

// 320×568 且带胶囊：顶栏让位后棋盘仍要可用
var smallMenu = new Layout({
  width: 320, height: 568, dpr: 2, safeTop: 20, safeBottom: 0,
  menu: { left: 223, top: 24, right: 310, bottom: 56, width: 87, height: 32 }
});
var SM9 = smallMenu.game(9);
check('小屏胶囊下顶栏避开胶囊', SM9.topBar.y >= 56,
  'top=' + SM9.topBar.y.toFixed(1));
check('小屏胶囊下 9×9 棋盘不越界',
  SM9.board.y + SM9.board.size <= SM9.band.y + 0.5,
  'bottom=' + (SM9.board.y + SM9.board.size).toFixed(1) +
  ' band=' + SM9.band.y.toFixed(1));
check('小屏胶囊下 9×9 格子边长 ≥ 24px', SM9.geom.tile >= 24,
  'tile=' + SM9.geom.tile.toFixed(1));
check('小屏胶囊下 4×4 格子边长 ≥ 40px', smallMenu.game(4).geom.tile >= 40,
  'tile=' + smallMenu.game(4).geom.tile.toFixed(1));

var SHM = smallMenu.home();
check('小屏胶囊下首页整体让开胶囊且不越界',
  SHM.topBar.y >= 56 &&
  SHM.deco.stage.cy - SHM.deco.stage.r > SHM.kicker.y + SHM.kicker.h &&
  SHM.catTag.y + SHM.catTag.h <= SHM.cta.y &&
  SHM.cards[0].y + SHM.cards[0].h < SHM.footerY,
  'stageTop=' + (SHM.deco.stage.cy - SHM.deco.stage.r).toFixed(1) +
  ' pillBottom=' + (SHM.kicker.y + SHM.kicker.h).toFixed(1) +
  ' tagBottom=' + (SHM.catTag.y + SHM.catTag.h).toFixed(1) +
  ' cta=' + SHM.cta.y.toFixed(1));
check('小屏胶囊下首页右侧竖列仍在胶囊下方且不越界',
  SHM.gear.cx === SHM.checkin.cx &&
  SHM.checkin.cx === SHM.gameClub.cx &&
  SHM.gear.cy - SHM.gear.r >= 56 &&
  SHM.gameClub.cy + SHM.gameClub.r <= 568 + 0.5 &&
  SHM.gameClub.cx + SHM.gameClub.r <= 320 + 0.5,
  'top=' + (SHM.gear.cy - SHM.gear.r).toFixed(1) +
  ' bottom=' + (SHM.gameClub.cy + SHM.gameClub.r).toFixed(1));
check('小屏首页四入口文字与热区都在屏内且互不重叠',
  SHM.rank.labelY > SHM.rank.cy + SHM.rank.r &&
  SHM.gear.labelY > SHM.gear.cy + SHM.gear.r &&
  SHM.checkin.labelY > SHM.checkin.cy + SHM.checkin.r &&
  SHM.gameClub.labelY > SHM.gameClub.cy + SHM.gameClub.r &&
  SHM.gear.hit.y + SHM.gear.hit.h <= SHM.checkin.hit.y &&
  SHM.checkin.hit.y + SHM.checkin.hit.h <= SHM.gameClub.hit.y &&
  SHM.rank.hit.x >= 0 &&
  SHM.gameClub.hit.x + SHM.gameClub.hit.w <= 320 + 0.5,
  'clubHitRight=' + (SHM.gameClub.hit.x + SHM.gameClub.hit.w).toFixed(1));
check('小屏首页游戏圈下探但不压猫舞台',
  SHM.gameClub.cx - SHM.gameClub.r >
    SHM.deco.stage.cx + SHM.deco.stage.r &&
  SH.gameClub.cx - SH.gameClub.r > SH.deco.stage.cx + SH.deco.stage.r,
  'clubLeft=' + (SHM.gameClub.cx - SHM.gameClub.r).toFixed(1) +
  ' stageRight=' + (SHM.deco.stage.cx + SHM.deco.stage.r).toFixed(1));

// S5 五个子页面：320×568 全部不越界、不重叠
var SDAILY = small.daily();
check('小屏每日页按钮在屏内', SDAILY.cta.y + SDAILY.cta.h <= 568 + 0.5);
check('小屏每日页奖励卡不与按钮重叠', SDAILY.reward.y + SDAILY.reward.h < SDAILY.cta.y);
check('小屏每日 7 日历史不溢出',
  SDAILY.history.x + SDAILY.history.cellW * 7 + SDAILY.history.gap * 6 <= 320 + 0.5,
  'right=' + (SDAILY.history.x + SDAILY.history.cellW * 7 + SDAILY.history.gap * 6).toFixed(1));
check('小屏每日日期印章与猫咪都在题面卡内',
  SDAILY.hero.date.cx - SDAILY.hero.date.r >= SDAILY.hero.x &&
  SDAILY.hero.date.cx + SDAILY.hero.date.r <= SDAILY.hero.x + SDAILY.hero.w &&
  SDAILY.hero.cat.cx + SDAILY.hero.cat.size / 2 <= SDAILY.hero.x + SDAILY.hero.w,
  'dateRight=' + (SDAILY.hero.date.cx + SDAILY.hero.date.r).toFixed(1) +
  ' catRight=' + (SDAILY.hero.cat.cx + SDAILY.hero.cat.size / 2).toFixed(1));
check('小屏每日分享圆钮在页头右侧且不与返回键重叠',
  SDAILY.share.cx + SDAILY.share.r <= 320 + 0.5 &&
  SDAILY.share.cx - SDAILY.share.r >= SDAILY.back.cx + SDAILY.back.r);

var SCHK = small.checkin();
check('小屏签到按钮在屏内', SCHK.claim.y + SCHK.claim.h <= 568 + 0.5);
check('小屏补签条在按钮上方', SCHK.makeup.y + SCHK.makeup.h < SCHK.claim.y);
check('小屏里程碑在补签条上方', SCHK.miles.y + SCHK.miles.h < SCHK.makeup.y);
check('小屏签到 7 格不溢出',
  SCHK.week.x + SCHK.week.cellW * 7 + SCHK.week.gap * 6 <= 320 + 0.5);
check('小屏里程碑进度条在屏内且不压住卡片',
  SCHK.miles.bar.x >= SCHK.margin &&
  SCHK.miles.bar.x + SCHK.miles.bar.w <= 320 + 0.5 &&
  SCHK.miles.bar.y + SCHK.miles.bar.h < SCHK.miles.y,
  'barRight=' + (SCHK.miles.bar.x + SCHK.miles.bar.w).toFixed(1));

var SALB = small.album();
check('小屏图鉴 4×4 网格在屏内', SALB.grid.y + SALB.grid.h <= 568 + 0.5,
  'bottom=' + (SALB.grid.y + SALB.grid.h).toFixed(1));
check('小屏图鉴格子宽度可用', SALB.grid.cellW >= 60, 'w=' + SALB.grid.cellW.toFixed(1));
check('小屏图鉴详情卡在屏内',
  SALB.detail.y + SALB.detail.h <= 568 + 0.5 &&
  SALB.detail.action.y + SALB.detail.action.h <= SALB.detail.y + SALB.detail.h + 0.5);
check('小屏图鉴详情分享与关闭对称且在卡内',
  SALB.detail.share.cy === SALB.detail.close.cy &&
  SALB.detail.share.cx - SALB.detail.share.r >= SALB.detail.x &&
  SALB.detail.close.cx + SALB.detail.close.r <= SALB.detail.x + SALB.detail.w);

var SACH = small.achievements();
check('小屏成就列表 9 条在屏内',
  SACH.list.y + SACH.list.rowH * 9 + SACH.list.gap * 8 <= 568 + 0.5,
  'bottom=' + (SACH.list.y + SACH.list.rowH * 9 + SACH.list.gap * 8).toFixed(1));
check('小屏成就行高可读', SACH.list.rowH >= 38, 'rowH=' + SACH.list.rowH.toFixed(1));
check('小屏成就资源胶囊在顶栏内',
  SACH.wallet.x >= 0 &&
  SACH.wallet.x + SACH.wallet.w <= 320 + 0.5 &&
  SACH.wallet.y >= SACH.topBar.y - 0.5 &&
  SACH.wallet.y + SACH.wallet.h <= SACH.topBar.y + SACH.topBar.h + 0.5,
  'walletRight=' + (SACH.wallet.x + SACH.wallet.w).toFixed(1));
check('小屏成就金币数字区避开券图标',
  SACH.wallet.coin.cx + 9 * small.s + 34 * small.s <=
    SACH.wallet.ticket.cx - 13 * small.s + 0.5,
  'coinEnd=' + (SACH.wallet.coin.cx + 43 * small.s).toFixed(1) +
  ' ticketStart=' + (SACH.wallet.ticket.cx - 13 * small.s).toFixed(1));

var SSHOP = small.shop();
check('小屏商店 5 个商品在屏内',
  SSHOP.list.y + SSHOP.list.rowH * 5 + SSHOP.list.gap * 4 <= 568 + 0.5,
  'bottom=' + (SSHOP.list.y + SSHOP.list.rowH * 5 + SSHOP.list.gap * 4).toFixed(1));
check('小屏商店行高可读', SSHOP.list.rowH >= 52, 'rowH=' + SSHOP.list.rowH.toFixed(1));
check('小屏商店金币飞行终点在余额卡内',
  SSHOP.wallet.coin.cx >= SSHOP.wallet.x &&
  SSHOP.wallet.coin.cx <= SSHOP.wallet.x + SSHOP.wallet.w &&
  SSHOP.wallet.coin.cy >= SSHOP.wallet.y &&
  SSHOP.wallet.coin.cy <= SSHOP.wallet.y + SSHOP.wallet.h);

var SGUIDE = small.guide();
check('小屏玩法说明弹窗在安全区内',
  SGUIDE.card.x >= 0 && SGUIDE.card.x + SGUIDE.card.w <= 320 + 0.5 &&
  SGUIDE.card.y >= 20 - 0.5 && SGUIDE.card.y + SGUIDE.card.h <= 568 + 0.5,
  'card=' + [SGUIDE.card.x, SGUIDE.card.y, SGUIDE.card.w, SGUIDE.card.h].map(function (v) {
    return v.toFixed(1);
  }).join(','));
var guideDotsTop = SGUIDE.dots[0].cy - SGUIDE.dots[0].r;
check('小屏玩法说明各区块不重叠',
  SGUIDE.dividerY <= SGUIDE.goal.y &&
  SGUIDE.dividerY <= SGUIDE.tap.y &&
  SGUIDE.dividerY <= SGUIDE.tip.y &&
  SGUIDE.goal.y + SGUIDE.goal.h <= guideDotsTop &&
  SGUIDE.tap.y + SGUIDE.tap.h <= guideDotsTop &&
  SGUIDE.tip.y + SGUIDE.tip.h <= guideDotsTop &&
  SGUIDE.tap.rows[2].y + SGUIDE.tap.rows[2].size <= SGUIDE.tap.y + SGUIDE.tap.h &&
  SGUIDE.dots[0].cy + SGUIDE.dots[0].r <= SGUIDE.cta.y &&
  SGUIDE.cta.y + SGUIDE.cta.h <= SGUIDE.card.y + SGUIDE.card.h);
check('小屏玩法说明关闭按钮在卡内',
  SGUIDE.close.cx - SGUIDE.close.r >= SGUIDE.card.x &&
  SGUIDE.close.cx + SGUIDE.close.r <= SGUIDE.card.x + SGUIDE.card.w &&
  SGUIDE.close.cy - SGUIDE.close.r >= SGUIDE.card.y &&
  SGUIDE.close.cy + SGUIDE.close.r <= SGUIDE.card.y + SGUIDE.card.h);
check('小屏玩法说明点击示例在卡内',
  SGUIDE.tap.rows[2].y + SGUIDE.tap.rows[2].size <= SGUIDE.tap.y + SGUIDE.tap.h + 0.5);

var SSET = small.settings();
check('小屏设置页开关与卡片在屏内',
  SSET.card.x >= 0 && SSET.card.x + SSET.card.w <= 320 + 0.5 &&
  SSET.rows.every(function (row) {
    return row.toggle.x + row.toggle.w <= SSET.card.x + SSET.card.w + 0.5 &&
      row.y + row.h <= SSET.card.y + SSET.card.h + 0.5;
  }));
check('小屏设置页帮助/隐私/关于卡依次排开且不越界',
  SSET.help.y + SSET.help.h <= SSET.privacy.y &&
  SSET.privacy.y + SSET.privacy.h <= SSET.about.y &&
  SSET.about.y + SSET.about.h <= 568 + 0.5 &&
  SSET.footerY <= 568 + 0.5,
  'footer=' + SSET.footerY.toFixed(1));

var SPRIV = small.privacy();
check('小屏隐私政策卡片与滚动条在屏内',
  SPRIV.card.x >= 0 &&
  SPRIV.card.x + SPRIV.card.w <= 320 + 0.5 &&
  SPRIV.card.y >= SPRIV.topBar.y + SPRIV.topBar.h &&
  SPRIV.card.y + SPRIV.card.h <= 568 + 0.5 &&
  SPRIV.view.w > 0 && SPRIV.view.h > 0 &&
  SPRIV.scroll.x >= SPRIV.card.x &&
  SPRIV.scroll.x + SPRIV.scroll.w <= SPRIV.card.x + SPRIV.card.w + 0.5,
  'card=' + JSON.stringify(SPRIV.card));

var SCONF = small.confirm();
check('小屏确认弹窗在屏内且按钮不重叠',
  SCONF.card.x >= 0 &&
  SCONF.card.x + SCONF.card.w <= 320 + 0.5 &&
  SCONF.card.y >= 20 - 0.5 &&
  SCONF.card.y + SCONF.card.h <= 568 + 0.5 &&
  SCONF.cancel.x + SCONF.cancel.w <= SCONF.ok.x + 0.5 &&
  SCONF.ok.x + SCONF.ok.w <= SCONF.card.x + SCONF.card.w + 0.5,
  'card=' + JSON.stringify(SCONF.card));

var SRES = small.result();
check('小屏结算分享圆钮在胶囊下方且在猫咪右侧留白',
  SRES.share.cy - SRES.share.r >= small.topInset() - 0.5 &&
  SRES.share.cx + SRES.share.r <= 320 + 0.5 &&
  SRES.share.cx - SRES.share.r > SRES.cat.cx + SRES.cat.r,
  'share=' + JSON.stringify(SRES.share));

var SGAIN = small.adGain();
check('小屏广告到账弹窗在屏内且按钮不压文案',
  SGAIN.card.x >= 0 &&
  SGAIN.card.x + SGAIN.card.w <= 320 + 0.5 &&
  SGAIN.card.y >= small.topInset() - 0.5 &&
  SGAIN.card.y + SGAIN.card.h <= 568 + 0.5 &&
  SGAIN.icon.cy - SGAIN.icon.r >= SGAIN.card.y &&
  SGAIN.amountY < SGAIN.ok.y &&
  SGAIN.ok.x >= SGAIN.card.x &&
  SGAIN.ok.x + SGAIN.ok.w <= SGAIN.card.x + SGAIN.card.w + 0.5 &&
  SGAIN.ok.y + SGAIN.ok.h <= SGAIN.card.y + SGAIN.card.h + 0.5,
  'card=' + JSON.stringify(SGAIN.card));

var sShare2 = small.shareSheet(2);
check('小屏分享面板两行与取消按钮都在屏内',
  sShare2.sheet.x >= 0 &&
  sShare2.sheet.x + sShare2.sheet.w <= 320 + 0.5 &&
  sShare2.sheet.y >= small.topInset() - 0.5 &&
  sShare2.sheet.y + sShare2.sheet.h <= 568 + 0.5 &&
  sShare2.rows.length === 2 &&
  sShare2.rows[0].y + sShare2.rows[0].h <= sShare2.rows[1].y &&
  sShare2.rows[1].y + sShare2.rows[1].h < sShare2.cancel.y &&
  sShare2.cancel.y + sShare2.cancel.h <=
    sShare2.sheet.y + sShare2.sheet.h + 0.5,
  'sheet=' + JSON.stringify(sShare2.sheet));
var sShare1 = small.shareSheet(1);
check('小屏单行分享面板不留空行',
  sShare1.rows.length === 1 &&
  sShare1.rows[0].y + sShare1.rows[0].h < sShare1.cancel.y &&
  sShare1.sheet.h < sShare2.sheet.h);

var sLb = small.leaderboard();
check('小屏排行说明卡与按钮在屏内',
  sLb.intro.y >= small.topInset() - 0.5 &&
  sLb.intro.y + sLb.intro.h <= sLb.bottom.y + sLb.bottom.h + 0.5 &&
  sLb.intro.cta.y + sLb.intro.cta.h <=
    sLb.intro.y + sLb.intro.h - 0.5 &&
  sLb.intro.link.y + sLb.intro.link.h <=
    sLb.intro.y + sLb.intro.h + 0.5 &&
  sLb.intro.lineY + sLb.intro.lineH * 4 < sLb.intro.noteY,
  'intro=' + JSON.stringify(sLb.intro));
check('小屏排行标签、白卡与底部设置不重叠',
  sLb.tabs.y + sLb.tabs.h <= sLb.card.y + 0.5 &&
  sLb.card.y + sLb.card.h < sLb.bottom.y + 0.5 &&
  sLb.list.h >= sLb.row.rowH * 3 &&
  sLb.bottom.settings.y + sLb.bottom.settings.h <= 568 + 0.5 &&
  sLb.row.rowH >= 40);
var sRankSheet = small.rankSheet();
check('小屏排行设置面板在屏内且按钮不重叠',
  sRankSheet.sheet.y >= small.topInset() - 0.5 &&
  sRankSheet.sheet.y + sRankSheet.sheet.h <= 568 + 0.5 &&
  sRankSheet.rows[1].y + sRankSheet.rows[1].h < sRankSheet.done.y &&
  sRankSheet.done.y + sRankSheet.done.h <=
    sRankSheet.sheet.y + sRankSheet.sheet.h + 0.5);
var sHomeL = small.home();
var sDailyL = small.daily();
check('小屏首页奖杯在金币下方且与每日页入口互不挤压',
  sHomeL.rank.cy - sHomeL.rank.r > sHomeL.coin.y + sHomeL.coin.h &&
  sHomeL.rank.cx - sHomeL.rank.r >= 0 &&
  sHomeL.checkin.cx - sHomeL.checkin.r > sHomeL.rank.cx + sHomeL.rank.r &&
  sDailyL.share.cx - sDailyL.share.r >
    sDailyL.rank.cx + sDailyL.rank.r &&
  sDailyL.rank.cx - sDailyL.rank.r > 0);

/* ---------------- 9. 连续帧 ---------------- */

console.log('[9] 连续渲染');
var f0 = Date.now();
try {
  frames(app, 300);
  check('300 帧无异常', true);
} catch (e) {
  check('300 帧无异常', false, e.message);
}
check('300 帧耗时 < 1500ms（桩渲染）', Date.now() - f0 < 1500, (Date.now() - f0) + 'ms');

/* ---------------- 汇总 ---------------- */

console.log('');
console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项，用时 ' + (Date.now() - t0) + 'ms');
if (failed) {
  process.exitCode = 1;
} else {
  console.log('冒烟测试通过');
}
