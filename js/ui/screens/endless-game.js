/**
 * 无尽对局：逐层解题，通关后自动进入下一层。
 *
 * 与主线对局分开实现，避免把主线续玩、教学规则卡、提示/排除和广告逻辑
 * 带进无尽模式。判定仍只走 domain/rules；不给提示、不读答案。
 * 限时每层独立倒计时，误放扣时；悠闲不限时，误放达到上限结束。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var config = require('../../data/config');
var rules = require('../../domain/rules');
var hit = require('../hit');
var clock = require('../../core/clock');
var format = require('../../core/format');
var regionColors = require('../region-colors');
var Renderer = require('../renderer');

var EMPTY = 0;
var MARK = 1;
var CAT = 2;
var POP_MS = 220;
var FX_LIFE = 0.5;
var ERROR_SHAKE = 0.18;
var SETTLE_MS = 0.55;

function parseRegions(rows, n) {
  var out = [];
  for (var r = 0; r < n; r++) {
    for (var c = 0; c < n; c++) out.push(rows[r].charCodeAt(c) - 97);
  }
  return out;
}

function EndlessGameScene(app) {
  this.app = app;
  this.mode = 'timed';
  this.level = null;
  this.n = 6;
  this.floor = 0;
  this.regions = [];
  this.regionColors = [];
  this.cells = [];
  this.givens = [];
  this.givenSet = {};
  this.popAt = {};
  this.markAt = {};
  this.undoStack = [];
  this.conflict = {};
  this.solvedFlag = false;
  this.boardLayer = null;
  this.L = null;

  this.elapsedMs = 0;
  this.timerMs = 0;
  this.mistakes = 0;
  this.runCoins = 0;
  this.celebrateT = 0;
  this.settleT = 0;
  this.fx = [];
  this.shakeT = 0;
  this.paused = false;
  this.ended = false;
  this.startBest = { floors: 0, timeMs: 0 };
}

EndlessGameScene.prototype.enter = function (params) {
  var app = this.app;
  if (!app.endless.unlocked()) {
    app.toast.show(copy.toastChapterLocked);
    app.sm.pop();
    return;
  }
  this.mode = params && params.mode === 'casual' ? 'casual' : 'timed';
  app.endless.setMode(this.mode);
  this.floor = 0;
  this.elapsedMs = 0;
  this.mistakes = 0;
  this.runCoins = 0;
  this.ended = false;
  this.paused = false;
  this.startBest = app.endless.best(this.mode);
  this._startLevel(0);
};

EndlessGameScene.prototype._startLevel = function (floor) {
  var app = this.app;
  var level = app.endless.levelAt(floor);
  if (!level) {
    this._finish('quit');
    return;
  }
  this.level = level;
  this.floor = floor;
  this.n = level.n;
  this.regions = parseRegions(level.regions, this.n);
  this.regionColors = regionColors.assign(this.regions, this.n, app.theme.region);
  this.givens = (level.givens || []).slice();
  this.givenSet = {};
  this.cells = [];
  for (var i = 0; i < this.n * this.n; i++) this.cells.push(EMPTY);
  for (var g = 0; g < this.givens.length; g++) {
    var gi = this.givens[g];
    if (gi >= 0 && gi < this.cells.length) {
      this.cells[gi] = CAT;
      this.givenSet[gi] = true;
    }
  }
  this.popAt = {};
  this.markAt = {};
  this.undoStack = [];
  this.conflict = {};
  this.solvedFlag = false;
  this.celebrateT = 0;
  this.settleT = 0;
  this.fx = [];
  this.shakeT = 0;
  this.timerMs = this.mode === 'timed' ? app.endless.secondsFor(this.n) * 1000 : 0;

  this.L = app.layout.endlessGame(this.n);
  this.boardLayer = this._buildBoardLayer();
  this._recompute();
};

EndlessGameScene.prototype._updateFx = function (dt) {
  if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);
  for (var i = this.fx.length - 1; i >= 0; i--) {
    this.fx[i].t += dt;
    if (this.fx[i].t > FX_LIFE) this.fx.splice(i, 1);
  }
};

EndlessGameScene.prototype.update = function (dt) {
  this._updateFx(dt);
  if (this.paused || this.ended) return;

  if (this.solvedFlag) {
    this.celebrateT += dt;
    this.settleT -= dt;
    if (this.settleT <= 0) this._nextFloor();
    return;
  }

  this.elapsedMs += dt * 1000;
  if (this.mode === 'timed') {
    this.timerMs -= dt * 1000;
    if (this.timerMs <= 0) {
      this.timerMs = 0;
      this._finish('timeout');
    }
  }
};

EndlessGameScene.prototype._nextFloor = function () {
  if (this.ended) return;
  this.floor += 1;
  var coins = this.app.endless.awardFloor();
  this.runCoins += coins;
  this.app.endless.recordRun(this.mode, this.floor, Math.round(this.elapsedMs));
  if (coins > 0) {
    this.app.toast.show(format(copy.endlessFloorGain, this.floor, coins));
  } else {
    this.app.toast.show(format(copy.endlessFloorGainCapped, this.floor));
  }
  this._startLevel(this.floor);
};

EndlessGameScene.prototype._finish = function (reason) {
  if (this.ended) return;
  this.ended = true;
  var app = this.app;
  var floors = this.floor;
  var timeMs = Math.round(this.elapsedMs);
  var result = { newBest: false, newToday: false, best: app.endless.best(this.mode) };
  if (floors > 0) {
    result = app.endless.recordRun(this.mode, floors, timeMs);
    // 只上传今日最佳；排行服务内部会再次校验开关和日期
    if (app.leaderboard.submitEndless) app.leaderboard.submitEndless(this.mode);
  }
  var best = result.best;
  var newBest = false;
  if (floors > 0 && best.floors > 0) {
    if (floors > this.startBest.floors) newBest = true;
    else if (floors === this.startBest.floors &&
      (!this.startBest.timeMs || timeMs < this.startBest.timeMs)) newBest = true;
  }

  // 从“结束确认”弹窗进入结算时，先退掉弹窗与已结束的对局，
  // 避免结算页返回后落回一个无法操作的死棋盘
  while (app.sm.top() && app.sm.top().sceneName === 'confirm') app.sm.pop();
  app.sm.replace('endless-result', {
    mode: this.mode,
    floors: floors,
    timeMs: timeMs,
    coins: this.runCoins,
    reason: reason,
    newBest: newBest,
    best: best
  });
};

/* ---------------- 输入 ---------------- */

EndlessGameScene.prototype.onTouchStart = function () {
  // 触摸开始不改变计时；暂停恢复在触摸结束处理，避免误触立即被吃掉。
};

EndlessGameScene.prototype._cellAt = function (x, y) {
  var L = this.L;
  if (!L) return -1;
  var g = L.geom;
  var lx = x - L.board.x;
  var ly = y - L.board.y;
  if (lx < 0 || ly < 0 || lx > L.board.size || ly > L.board.size) return -1;

  var step = g.tile + g.gap;
  var col = Math.floor((lx - g.pad) / step);
  var row = Math.floor((ly - g.pad) / step);
  if (col < 0 || col >= this.n || row < 0 || row >= this.n) return -1;

  var ox = lx - g.pad - col * step;
  var oy = ly - g.pad - row * step;
  if (ox < 0 || oy < 0 || ox > g.tile || oy > g.tile) return -1;
  return row * this.n + col;
};

EndlessGameScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap) return;
  if (this.paused) {
    this.paused = false;
    this.app.audio.play('tap');
    return;
  }
  if (this.ended || this.solvedFlag) return;
  var app = this.app;
  var L = this.L;
  if (!L) return;

  if (hit.inCircleLoose(x, y, L.back, 4)) {
    this._askQuit();
    return;
  }
  for (var i = 0; i < L.tools.length; i++) {
    var tool = L.tools[i];
    if (!hit.inRect(x, y, tool.capsule)) continue;
    if (tool.key === 'undo') this._undo();
    else this._askQuit();
    return;
  }

  var idx = this._cellAt(x, y);
  if (idx >= 0) this._cycle(idx);
};

EndlessGameScene.prototype._askQuit = function () {
  var app = this.app;
  var self = this;
  app.sm.push('confirm', {
    title: copy.endlessQuitTitle,
    body1: copy.endlessQuitBody1,
    body2: copy.endlessQuitBody2,
    cancelText: copy.endlessQuitCancel,
    okText: copy.endlessQuitOk,
    onOk: function () { self._finish('quit'); }
  });
};

EndlessGameScene.prototype._cycle = function (i) {
  if (this.solvedFlag) return;
  if (this.givenSet[i]) {
    this.app.audio.play('tap');
    return;
  }
  var prev = this.cells[i];
  var next = prev === EMPTY ? MARK : (prev === MARK ? CAT : EMPTY);
  this.undoStack.push({ i: i, prev: prev });
  if (this.undoStack.length > 300) this.undoStack.shift();
  this._apply(i, next);
  if (next === CAT && this.conflict[i]) {
    this.mistakes++;
    this.shakeT = ERROR_SHAKE;
    this.fx.push({ i: i, kind: 'bad', t: 0 });
    this.app.audio.play('conflict');
    if (this.mode === 'timed') {
      this.timerMs = Math.max(0, this.timerMs - config.ENDLESS_MISTAKE_PENALTY_MS);
      this.app.toast.show(format(copy.endlessMistakePenalty,
        config.ENDLESS_MISTAKE_PENALTY_MS / 1000));
      if (this.timerMs <= 0) {
        this._finish('timeout');
        return;
      }
    } else if (this.mistakes >= config.ENDLESS_CASUAL_MAX_MISTAKES) {
      this._finish('mistakes');
      return;
    }
  } else if (next === CAT) {
    this.fx.push({ i: i, kind: 'ok', t: 0 });
    this.app.audio.play('place');
  } else if (next === MARK) {
    this.app.audio.play('mark');
  } else {
    this.app.audio.play('clear');
  }
};

EndlessGameScene.prototype._undo = function () {
  if (!this.undoStack.length) {
    this.app.toast.show(copy.toastNoUndo);
    return;
  }
  var op = this.undoStack.pop();
  this._apply(op.i, op.prev);
  this.app.audio.play('clear');
};

EndlessGameScene.prototype._apply = function (i, v) {
  if (this.givenSet[i]) return;
  this.cells[i] = v;
  if (v === CAT) {
    this.popAt[i] = clock.now();
    delete this.markAt[i];
  } else {
    delete this.popAt[i];
    if (v === MARK) this.markAt[i] = clock.now();
    else delete this.markAt[i];
  }
  this._recompute();
};

EndlessGameScene.prototype._recompute = function () {
  var list = [];
  for (var i = 0; i < this.cells.length; i++) {
    if (this.cells[i] === CAT) list.push(i);
  }
  var res = rules.analyze(list, this.n, this.regions);
  this.conflict = res.conflict;
  if (res.solved && !this.solvedFlag) {
    this.solvedFlag = true;
    this.settleT = SETTLE_MS;
    this.celebrateT = 0;
    this.app.audio.play('win');
  } else if (!res.solved) {
    this.solvedFlag = false;
  }
};

EndlessGameScene.prototype.onHide = function () {
  if (!this.ended) this.paused = true;
};

EndlessGameScene.prototype.onShow = function () {
  if (!this.ended) this.paused = true;
};

/* ---------------- 渲染 ---------------- */

EndlessGameScene.prototype._regionColor = function (g) {
  if (this.regionColors && this.regionColors[g]) return this.regionColors[g];
  var region = this.app.theme.region;
  return region[g % region.length];
};

EndlessGameScene.prototype._catFor = function () {
  return this.app.collection.equippedCat();
};

EndlessGameScene.prototype._regionHasCat = function (g) {
  for (var i = 0; i < this.n * this.n; i++) {
    if (this.cells[i] === CAT && this.regions[i] === g) return true;
  }
  return false;
};

EndlessGameScene.prototype._foundCount = function () {
  var seen = {};
  var count = 0;
  for (var i = 0; i < this.cells.length; i++) {
    if (this.cells[i] !== CAT) continue;
    var g = this.regions[i];
    if (seen[g]) continue;
    seen[g] = true;
    count++;
  }
  return count;
};

EndlessGameScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  r.fill(th.color.bg);
  this._renderTop(r);
  this._renderHud(r);
  this._renderLegend(r);
  this._renderRules(r);
  this._renderBoard(r);
  this._renderBand(r);
  if (this.paused) this._renderPause(r);
  r.ctx.globalAlpha = 1;
};

EndlessGameScene.prototype._modeName = function () {
  return this.mode === 'casual' ? copy.endlessModeCasual : copy.endlessModeTimed;
};

EndlessGameScene.prototype._renderTop = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card,
    draw.iconBack, 20 * s, th.color.text);

  r.text(format(copy.endlessGameTitle, this._modeName()), r.w / 2, L.topBar.y + 19 * s, {
    size: th.font.pageTitle,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });
  var sub = format(copy.endlessGameSub, this.floor + 1, this.n, this.n);
  if (this.mode === 'casual') sub += '  ·  ' + format.duration(this.elapsedMs);
  r.text(sub, r.w / 2, L.topBar.y + 37 * s, {
    size: th.font.micro,
    color: th.color.textSoft,
    align: 'center'
  });
};

EndlessGameScene.prototype._renderHud = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var hud = L.hud;
  var p = hud.progress;
  var t = hud.time;
  var midY = p.y + p.h / 2;
  var self = this;

  draw.softShadow(r, p.x, p.y, p.w, p.h, p.h / 2);
  r.roundRect(p.x, p.y, p.w, p.h, p.h / 2, th.color.card);
  draw.iconTrophy(r, p.x + p.h * 0.62, midY, p.h * 0.46, th.color.cta);
  r.text(format(copy.endlessFloorLabel, this.floor + 1), p.x + p.h * 1.08, midY + 1, {
    size: th.font.body,
    weight: '800',
    color: th.color.text
  });
  r.text(this._foundCount() + '/' + this.n,
    p.x + p.w - 12 * s, midY + 1, {
      size: th.font.small,
      weight: '700',
      color: th.color.progress,
      align: 'right'
    });

  draw.softShadow(r, t.x, t.y, t.w, t.h, t.h / 2);
  r.roundRect(t.x, t.y, t.w, t.h, t.h / 2, th.color.card);

  if (this.mode === 'timed') {
    var low = this.timerMs <= 10000;
    draw.iconClock(r, t.x + t.h * 0.62, midY, t.h * 0.48,
      low ? th.color.conflict : th.color.textSoft);
    r.text(format.duration(this.timerMs), t.x + t.h * 1.02, midY + 1, {
      size: th.font.body,
      weight: '800',
      color: low ? th.color.conflict : th.color.text
    });
    var divX = t.x + t.w - 52 * s;
    r.line(divX, t.y + 7 * s, divX, t.y + t.h - 7 * s, th.color.border, 1);
    draw.iconPaw(r, divX + 10 * s, midY, t.h * 0.42,
      this.mistakes ? th.color.conflict : th.color.textSoft);
    r.text(String(this.mistakes), t.x + t.w - 8 * s, midY + 1, {
      size: th.font.small,
      weight: '700',
      color: this.mistakes ? th.color.conflict : th.color.textSoft,
      align: 'right'
    });
  } else {
    draw.iconPaw(r, t.x + t.h * 0.62, midY, t.h * 0.48,
      this.mistakes ? th.color.conflict : th.color.textSoft);
    r.text(copy.endlessMistakeLabel.replace('%d', this.mistakes) +
      ' / ' + config.ENDLESS_CASUAL_MAX_MISTAKES,
      t.x + t.h * 1.02, midY + 1, {
        size: th.font.small,
        weight: '700',
        color: this.mistakes ? th.color.conflict : th.color.textSoft
      });
  }
};

EndlessGameScene.prototype._renderLegend = function (r) {
  var s = this.app.layout.s;
  var lg = this.L.legend;
  var n = this.n;
  var item = lg.item;
  var totalW = n * item + (n - 1) * lg.gap;
  var x0 = (r.w - totalW) / 2;
  var y0 = lg.y + (lg.h - item) / 2;

  r.ctx.globalAlpha = 0.76;
  for (var g = 0; g < n; g++) {
    var x = x0 + g * (item + lg.gap);
    var color = this._regionColor(g);
    var found = this._regionHasCat(g);
    r.roundRect(x, y0, item, item, 5 * s, color);
    if (found) {
      r.ctx.globalAlpha = 0.48;
      draw.iconCheck(r, x + item / 2, y0 + item / 2, item * 0.52, draw.xColorFor(color));
      r.ctx.globalAlpha = 0.76;
    } else {
      draw.catFace(r, x + item / 2, y0 + item * 0.52, item * 0.82,
        this._catFor(), {});
    }
  }
  r.ctx.globalAlpha = 1;
};

EndlessGameScene.prototype._renderRules = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var ru = this.L.rules;
  var labels = [copy.ruleColor, copy.ruleRowCol, copy.ruleTouch];
  for (var i = 0; i < 3; i++) {
    var x = ru.x + i * (ru.cardW + ru.gap);
    r.roundRect(x, ru.y, ru.cardW, ru.h, th.radius.card, th.color.card);
    r.strokeRoundRect(x, ru.y, ru.cardW, ru.h, th.radius.card,
      draw.alpha(th.color.border, 0.72), 1 * s);
    r.text(labels[i], x + ru.cardW / 2, ru.y + ru.h / 2 + 1, {
      size: th.font.rule,
      weight: '600',
      color: th.color.textSoft,
      align: 'center',
      maxWidth: ru.cardW - 12 * s
    });
  }
};

EndlessGameScene.prototype._buildBoardLayer = function () {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var L = this.L;
  var geom = L.geom;
  var size = L.board.size;
  var margin = 10 * s;
  var lw = size + margin * 2;

  var layer = app.renderer.layer(lw, lw);
  if (!layer) return null;
  var lr = new Renderer(layer.canvas, layer.ctx, lw, lw, app.renderer.dpr);
  lr.begin();
  var ctx = lr.ctx;

  ctx.fillStyle = th.color.shadowSoft;
  lr.roundPath(margin, margin + 4, size, size, th.radius.board);
  ctx.fill();
  ctx.fillStyle = th.color.shadowSofter;
  lr.roundPath(margin, margin + 8, size, size, th.radius.board);
  ctx.fill();
  lr.roundRect(margin, margin, size, size, th.radius.board, th.color.card);
  var inset = L.board.inset || 3 * s;
  lr.roundRect(margin + inset, margin + inset, size - inset * 2, size - inset * 2,
    Math.max(6 * s, th.radius.board - inset), th.color.surfaceWarm);
  lr.strokeRoundRect(margin, margin, size, size, th.radius.board, th.color.border, 1);

  for (var row = 0; row < this.n; row++) {
    for (var col = 0; col < this.n; col++) {
      var rc = app.layout.cellRect(geom, row, col);
      var tx = margin + rc.x;
      var ty = margin + rc.y;
      var color = this._regionColor(this.regions[row * this.n + col]);
      lr.roundRect(tx, ty, rc.size, rc.size, geom.radius, color);

      // 与主线棋盘同一套贴纸质感：顶沿窄高光 + 底沿薄投影，只画进缓存层
      var hiH = Math.max(1.5 * s, rc.size * 0.05);
      var shH = Math.max(2 * s, rc.size * 0.085);
      ctx.save();
      lr.roundPath(tx, ty, rc.size, rc.size, geom.radius);
      ctx.clip();
      ctx.fillStyle = draw.alpha(th.color.card, 0.38);
      ctx.fillRect(tx, ty, rc.size, hiH);
      ctx.fillStyle = draw.alpha(th.color.catLine, 0.075);
      ctx.fillRect(tx, ty + rc.size - shH, rc.size, shH);
      ctx.restore();
    }
  }
  return { layer: layer, x: L.board.x - margin, y: L.board.y - margin };
};

EndlessGameScene.prototype._renderBoard = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var n = this.n;
  var geom = L.geom;

  var reduce = this.app.motionOff();
  var shakeX = 0;
  if (this.shakeT > 0 && !reduce) {
    shakeX = Math.sin((ERROR_SHAKE - this.shakeT) * 90) * 3 * s *
      (this.shakeT / ERROR_SHAKE);
  }
  if (this.boardLayer) {
    this.app.renderer.drawLayer(this.boardLayer.layer,
      this.boardLayer.x + shakeX, this.boardLayer.y);
  }

  var now = clock.now();
  for (var i = 0; i < n * n; i++) {
    var v = this.cells[i];
    if (v === EMPTY) continue;

    var rc = this.app.layout.cellRect(geom, Math.floor(i / n), i % n);
    var ax = L.board.x + rc.x + shakeX;
    var ay = L.board.y + rc.y;
    var cx = ax + rc.size / 2;
    var cy = ay + rc.size / 2;

    if (v === MARK) {
      var xk = 1;
      if (this.markAt[i]) {
        xk = Math.min(1, Math.max(0, (now - this.markAt[i]) / 180));
      }
      draw.xMarkTilePartial(r, cx, cy, rc.size * 1.24, xk);
    } else {
      var inset = rc.size * 0.055;
      r.roundRect(ax + inset, ay + inset, rc.size - inset * 2, rc.size - inset * 2,
        geom.radius * 0.72, th.color.successSoft);
      if (this.solvedFlag) {
        var hp = reduce ? 0.5 : (Math.sin(this.celebrateT * 8 + i * 1.3) + 1) / 2;
        r.circle(cx, cy, rc.size * 0.50, draw.alpha(th.color.gold, 0.10 + 0.10 * hp));
        r.strokeCircle(cx, cy, rc.size * 0.46,
          draw.alpha(th.color.gold, 0.28 + 0.22 * hp), 2 * s);
      }
      var k = 1;
      var pop = 0;
      if (this.popAt[i]) {
        k = Math.min(1, Math.max(0, (now - this.popAt[i]) / POP_MS));
        pop = Math.sin(Math.PI * k);
      }
      var ease = 1 - Math.pow(1 - k, 3);
      var scale = 0.72 + 0.28 * ease + 0.06 * pop;

      // 与主线一致的接触阴影：内衬之上、猫头之下，随落猫缩放联动
      var shCX = cx;
      var shCY = cy + rc.size * 0.415;
      draw.ellipseFill(r.ctx, shCX, shCY, rc.size * 0.32 * scale, rc.size * 0.070 * scale,
        draw.alpha(th.color.catLine, 0.05));
      draw.ellipseFill(r.ctx, shCX, shCY, rc.size * 0.22 * scale, rc.size * 0.048 * scale,
        draw.alpha(th.color.catLine, 0.07));

      r.ctx.save();
      r.ctx.translate(cx, cy);
      r.ctx.scale(1 + 0.10 * pop, 1 - 0.08 * pop);
      draw.catFace(r, 0, rc.size * 0.05, rc.size * 0.98 * scale,
        this._catFor(), {});
      r.ctx.restore();
    }

    if (this.conflict[i]) {
      var cp = reduce ? 0.5 : (Math.sin(now / 110) + 1) / 2;
      r.roundRect(ax + 1.5 * s, ay + 1.5 * s, rc.size - 3 * s, rc.size - 3 * s,
        geom.radius, draw.alpha(th.color.conflict, 0.06 + 0.10 * cp));
      r.strokeRoundRect(ax + 1.5 * s, ay + 1.5 * s, rc.size - 3 * s, rc.size - 3 * s,
        geom.radius, draw.alpha(th.color.conflict, 0.72 + 0.24 * cp), 2.5 * s);
    }
  }

  this._renderFx(r, shakeX);
  if (this.solvedFlag && !reduce && this.celebrateT < 0.7) {
    this._renderSweep(r, shakeX);
  }
};

EndlessGameScene.prototype._renderFx = function (r, shakeX) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var geom = L.geom;
  for (var f = 0; f < this.fx.length; f++) {
    var fx = this.fx[f];
    var rc = this.app.layout.cellRect(geom,
      Math.floor(fx.i / this.n), fx.i % this.n);
    var k = Math.min(1, fx.t / FX_LIFE);
    var e = 1 - Math.pow(1 - k, 2);
    var grow = rc.size * (0.05 + 0.30 * e);
    var color = fx.kind === 'bad' ? th.color.conflict : th.color.brand;
    r.strokeRoundRect(
      L.board.x + rc.x + shakeX - grow,
      L.board.y + rc.y - grow,
      rc.size + grow * 2, rc.size + grow * 2,
      geom.radius + grow * 0.5,
      draw.alpha(color, 0.9 * (1 - k)), 3 * s * (1 - k * 0.6));
  }
};

EndlessGameScene.prototype._renderSweep = function (r, shakeX) {
  var th = this.app.theme;
  var L = this.L;
  var ctx = r.ctx;
  var size = L.board.size;
  var t = Math.min(1, this.celebrateT / 0.55);
  var x = -size * 0.8 + size * 1.6 * t;

  ctx.save();
  r.roundPath(L.board.x + shakeX, L.board.y, size, size, th.radius.board);
  ctx.clip();
  ctx.translate(L.board.x + shakeX + size / 2, L.board.y + size / 2);
  ctx.rotate(-0.55);
  ctx.fillStyle = draw.alpha(th.color.card, 0.16);
  ctx.fillRect(x, -size, size * 0.26, size * 2);
  ctx.fillStyle = draw.alpha(th.color.highlight, 0.10 + 0.10 * (1 - t));
  ctx.fillRect(x + size * 0.20, -size, size * 0.06, size * 2);
  ctx.restore();
};

EndlessGameScene.prototype._drawFlag = function (r, cx, cy, size, color) {
  r.line(cx - size * 0.28, cy - size * 0.42, cx - size * 0.28, cy + size * 0.42,
    color, 2.2);
  r.roundRect(cx - size * 0.28, cy - size * 0.42, size * 0.62, size * 0.34,
    size * 0.08, color);
};

EndlessGameScene.prototype._renderBand = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var band = L.band;

  var dockX = 8 * s;
  var dockY = band.y + 4 * s;
  var dockW = r.w - 16 * s;
  var dockH = band.h + 20 * s;
  r.roundRect(dockX, dockY + 5 * s, dockW, dockH, 26 * s, th.color.bandDeep);
  r.roundRect(dockX, dockY, dockW, dockH, 26 * s, th.color.band);
  r.ctx.globalAlpha = 0.10;
  for (var pi = 0; pi < L.bandPaws.length; pi++) {
    var paw = L.bandPaws[pi];
    draw.iconPaw(r, paw.cx, paw.cy, paw.size, th.color.card);
  }
  r.ctx.globalAlpha = 1;

  for (var i = 0; i < L.tools.length; i++) {
    var t = L.tools[i];
    var cap = t.capsule;
    draw.softShadow(r, cap.x, cap.y, cap.w, cap.h, cap.h / 2);
    r.roundRect(cap.x, cap.y, cap.w, cap.h, cap.h / 2, th.color.card);
    var iconSize = 20 * s;
    var gap = 6 * s;
    var label = t.key === 'undo' ? copy.endlessToolUndo : copy.endlessToolQuit;
    var labelW = r.measure(label, th.font.tool, '600');
    var gx = cap.x + (cap.w - (iconSize + gap + labelW)) / 2;
    var midY = cap.y + cap.h / 2;
    if (t.key === 'undo') {
      draw.iconUndo(r, gx + iconSize / 2, midY, iconSize,
        this.undoStack.length ? th.color.text : th.color.textSoft);
    } else {
      this._drawFlag(r, gx + iconSize / 2, midY, iconSize * 0.9, th.color.textSoft);
    }
    r.text(label, gx + iconSize + gap, midY + 1, {
      size: th.font.tool,
      weight: '600',
      color: th.color.text,
      align: 'left'
    });
  }

  r.text(copy.tagline, r.w / 2, L.taglineY + 1, {
    size: th.font.tagline,
    weight: '600',
    color: th.color.bandShadow,
    align: 'center',
    maxWidth: r.w - 32 * s
  });
  r.text(copy.tagline, r.w / 2, L.taglineY, {
    size: th.font.tagline,
    weight: '600',
    color: th.color.textOnColor,
    align: 'center',
    maxWidth: r.w - 32 * s
  });
};

EndlessGameScene.prototype._renderPause = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  r.fill(th.color.mask);
  r.text(copy.endlessPausedTitle, r.w / 2, r.h / 2 - 16 * s, {
    size: th.font.hudValue,
    weight: '800',
    color: th.color.textOnColor,
    align: 'center'
  });
  r.text(copy.endlessPausedSub, r.w / 2, r.h / 2 + 20 * s, {
    size: th.font.body,
    color: th.color.textOnColor,
    align: 'center'
  });
};

module.exports = EndlessGameScene;
