/**
 * 对局界面。
 *
 * 分层：
 *   1. 静态棋盘（白框 + 色块）预渲染到离屏层，每帧只 drawImage 一次
 *   2. 动态标记（X / 猫 / 冲突圈）直绘
 *   3. 底部色带与工具栏
 *
 * 通关判定走 domain/rules（不读答案）；结算前二次校验，成功后 push 结算页。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var config = require('../../data/config');
var cats = require('../../data/cats');
var levels = require('../../services/levels');
var tutorial = require('../../services/tutorial');
var rules = require('../../domain/rules');
var hit = require('../hit');
var clock = require('../../core/clock');
var format = require('../../core/format');
var logger = require('../../core/logger');
var regionColors = require('../region-colors');
var Renderer = require('../renderer');

var EMPTY = 0;
var MARK = 1;
var CAT = 2;
var POP_MS = 220;
var FX_LIFE = 0.5;      // 放置反馈波纹时长（秒）
var ERROR_SHAKE = 0.18; // 冲突时棋盘短震动时长（秒）

var TOOL_DEF = {
  undo: { icon: draw.iconUndo, label: copy.toolUndo },
  restart: { icon: draw.iconRestart, label: copy.toolRestart },
  exclude: { icon: draw.iconExclude, label: copy.toolExclude },
  hint: { icon: draw.iconBulb, label: copy.toolHint }
};

function GameScene(app) {
  this.app = app;
  this.index = 1;
  this.dailyMode = false;
  this.dailyDate = '';
  this.n = 5;
  this.regions = [];
  this.regionColors = [];
  this.cells = [];
  this.givens = [];      // 预放猫格子（不可移动）
  this.givenSet = {};
  this.focus = -1;       // 教学关高亮格
  this.popAt = {};
  this.markAt = {};      // 打叉时间戳，用于逐笔显现
  this.undoStack = [];
  this.conflict = {};
  this.solvedFlag = false;
  this.boardLayer = null;

  this.elapsed = 0;      // 仅在对局进行中累加，切后台/结算时自然暂停
  this.timeMs = 0;
  this.moves = 0;
  this.mistakes = 0;
  this.hintsUsed = 0;
  this.hintsAtSolve = 0;
  this.settleDelay = 0;
  this.celebrateT = 0;
  this.fx = [];          // 放置反馈波纹（ok/bad）
  this.shakeT = 0;       // 冲突时的短震动倒计时
  this.resultInfo = null;
  this.resultOpened = false;
  this.resumeT = 0;      // 续玩盘面自动保存节流

  this.coach = null;     // 首次规则卡；显示期间暂停计时
  this.idleT = 0;
  this.idleShown = false;
  this.hintGlowT = 0;    // 闲置提示后，提示按钮的柔和高亮
}

/* ---------------- 生命周期 ---------------- */

GameScene.prototype.enter = function (params) {
  var app = this.app;
  this.dailyMode = !!(params && params.mode === 'daily');
  var level;
  if (this.dailyMode) {
    level = app.daily.available() ? app.daily.level() : null;
    if (!level) {
      logger.warn('每日挑战题库不可用');
      app.toast.show(copy.toastDailyUnavailable);
      app.sm.pop();
      return;
    }
    this.dailyDate = level.dailyDate;
    this.index = 0;
  } else {
    var index = (params && params.levelIndex) || 1;
    level = levels.get(index);
    if (!level) {
      logger.warn('关卡不存在: ' + index);
      level = levels.get(1);
    }
    if (!level) {
      logger.error('关卡包为空');
      app.toast.show('关卡数据缺失');
      app.sm.pop();
      return;
    }
    // 锁关守卫：地图之外的入口（结算下一关/未来入口）也不能越过解锁前沿。
    if (!app.progress.isUnlocked(level.index)) {
      logger.warn('关卡尚未解锁: ' + level.index);
      app.toast.show(copy.toastLocked);
      app.sm.pop();
      return;
    }
    this.dailyDate = '';
    this.index = level.index;
  }

  this.level = level;
  this.n = level.n;
  this.regions = parseRegions(level.regions, this.n);
  this.regionColors = regionColors.assign(this.regions, this.n, app.theme.region);
  this.givens = (level.givens || []).slice();
  this.givenSet = {};
  this.focus = level.focus >= 0 ? level.focus : -1;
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

  this.elapsed = 0;
  this.timeMs = 0;
  this.moves = 0;
  this.mistakes = 0;
  this.hintsUsed = 0;
  this.hintsAtSolve = 0;
  this.settleDelay = 0;
  this.celebrateT = 0;
  this.fx = [];          // 放置反馈波纹（ok/bad）
  this.shakeT = 0;       // 冲突时的短震动倒计时
  this.resultInfo = null;
  this.resultOpened = false;
  this.resumeT = 0;
  this.coach = null;
  this.idleT = 0;
  this.idleShown = false;
  this.hintGlowT = 0;

  // 续玩：主线走单槽 resume；每日挑战只恢复当天自己的 pending 盘面，
  // 两者互不覆盖，避免玩每日挑战时把主线进度挤掉。
  var resume = this.dailyMode ?
    app.daily.pendingFor(this.dailyDate) : app.progress.getResume(this.index);
  if (resume && resume.n === this.n && resume.cells.length === this.n * this.n) {
    this.cells = resume.cells.slice();
    this.elapsed = resume.timeMs / 1000;
    this.timeMs = resume.timeMs;
    this.moves = resume.moves;
    this.mistakes = resume.mistakes;
    this.hintsUsed = resume.hintsUsed;
    if (resume.moves > 0 || resume.timeMs > 500) {
      app.toast.show(this.dailyMode ? copy.toastDailyResumed : copy.toastResumed);
    }
  }
  // 预放猫永远以关卡数据为准：续玩档也不能把它们清掉或改掉
  this._applyGivens();

  this.L = app.layout.game(this.n);
  this.boardLayer = this._buildBoardLayer();

  this.coach = tutorial.coachFor(this.index, level, app.progress.d().coachSeen);
  if (!this.dailyMode) app.progress.setLastLevel(this.index);
  this._recompute();
};

/** 把关卡预放猫强制落回盘面（进入/重开/撤销后调用） */
GameScene.prototype._applyGivens = function () {
  for (var i = 0; i < this.givens.length; i++) {
    var idx = this.givens[i];
    if (idx >= 0 && idx < this.cells.length) {
      this.cells[idx] = CAT;
      delete this.popAt[idx];
    }
  }
};

/* ---------------- 更新 ---------------- */

GameScene.prototype.update = function (dt) {
  this._updateFx(dt);

  if (this.solvedFlag) {
    // 通关后先停留一小段时间展示庆祝，再进结算
    this.celebrateT += dt;
    if (this.settleDelay > 0) {
      this.settleDelay -= dt;
      if (this.settleDelay <= 0) this._openResult();
    }
    return;
  }

  // 规则卡显示期间暂停计时，不让新玩家读说明时被扣时间
  if (this.coach) return;

  this.elapsed += dt;
  this.resumeT += dt;
  if (this.resumeT >= 3) {
    this.resumeT = 0;
    this._saveResume();
  }

  this.idleT += dt;
  if (!this.idleShown && this.idleT >= config.IDLE_HINT_SECONDS) {
    this.idleShown = true;
    this.hintGlowT = 6;
    this.app.toast.show(copy.toastIdleHint);
  }
};

GameScene.prototype._updateFx = function (dt) {
  if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);
  if (this.hintGlowT > 0) this.hintGlowT = Math.max(0, this.hintGlowT - dt);
  for (var i = this.fx.length - 1; i >= 0; i--) {
    this.fx[i].t += dt;
    if (this.fx[i].t > FX_LIFE) this.fx.splice(i, 1);
  }
};

/* ---------------- 渲染 ---------------- */

GameScene.prototype.render = function (r) {
  var th = this.app.theme;
  r.fill(th.color.bg);

  this._renderTop(r);
  this._renderHud(r);
  this._renderLegend(r);
  this._renderRules(r);
  this._renderBoard(r);
  this._renderBand(r);
  if (this.coach) this._renderCoach(r);
};

GameScene.prototype._renderCoach = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.app.layout.coach();
  var c = L.card;

  r.fill(th.color.mask);
  draw.softShadow(r, c.x, c.y, c.w, c.h, th.radius.board);
  r.roundRect(c.x, c.y, c.w, c.h, th.radius.board, th.color.card);

  r.roundRect(c.x + 18 * s, c.y + 22 * s, 28 * s, 5 * s, 2.5 * s, th.color.cta);
  r.text(this.coach.title, L.titleX, L.titleY, {
    size: th.font.coachTitle,
    weight: '700',
    color: th.color.text
  });
  for (var i = 0; i < this.coach.lines.length; i++) {
    r.text(this.coach.lines[i], L.bodyX, L.bodyY + i * L.lineH, {
      size: th.font.coachBody,
      color: th.color.textSoft,
      maxWidth: L.bodyW
    });
  }

  draw.softShadow(r, L.cta.x, L.cta.y, L.cta.w, L.cta.h, L.cta.h / 2);
  r.roundRect(L.cta.x, L.cta.y, L.cta.w, L.cta.h, L.cta.h / 2, th.color.cta);
  r.text(copy.coachDone, L.cta.x + L.cta.w / 2, L.cta.y + L.cta.h / 2 + 1, {
    size: th.font.banner,
    weight: '700',
    color: th.color.textOnColor,
    align: 'center'
  });
};

GameScene.prototype._renderTop = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;

  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card, draw.iconBack, 20 * s, th.color.text);
  draw.iconCircle(r, L.gear.cx, L.gear.cy, L.gear.r, th.color.card,
    draw.iconGear, 16 * s, th.color.text);

  r.circle(L.help.cx, L.help.cy, L.help.r, th.color.card);
  r.text(copy.guideHelpMark, L.help.cx, L.help.cy + 1, {
    size: th.font.body,
    weight: '700',
    color: th.color.text,
    align: 'center'
  });

  r.text(this.dailyMode ? copy.dailyGameTitle : format(copy.levelTitle, this.index), r.w / 2, L.topBar.y + 19 * s, {
    size: th.font.pageTitle,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });
  var tierName = copy.tierNames[this.level.tier - 1] || '';
  var info = this.n + ' × ' + this.n;
  if (this.dailyMode) info = copy.dailyGameTag + '  ·  ' + info;
  if (tierName) info += '  ·  ' + tierName;
  r.text(info, r.w / 2, L.topBar.y + 37 * s, {
    size: th.font.micro,
    color: th.color.textSoft,
    align: 'center'
  });
};

/** 标题下的两枚白色 HUD 胶囊：进度 / 用时与失误 */
GameScene.prototype._renderHud = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var hud = this.L.hud;
  var p = hud.progress;
  var t = hud.time;
  var midY = p.y + p.h / 2;
  var found = this._foundCount();

  draw.softShadow(r, p.x, p.y, p.w, p.h, p.h / 2);
  r.roundRect(p.x, p.y, p.w, p.h, p.h / 2, th.color.card);
  draw.catFace(r, p.x + p.h * 0.62, p.y + p.h * 0.54, p.h * 0.78,
    this._catFor(0), {});
  r.text(copy.hudFoundLabel, p.x + p.h * 1.02, midY + 1, {
    size: th.font.small,
    color: th.color.textSoft
  });
  r.text(found + '/' + this.n, p.x + p.w - 12 * s, midY + 1, {
    size: th.font.body,
    weight: '800',
    color: th.color.progress,
    align: 'right'
  });

  draw.softShadow(r, t.x, t.y, t.w, t.h, t.h / 2);
  r.roundRect(t.x, t.y, t.w, t.h, t.h / 2, th.color.card);
  draw.iconClock(r, t.x + t.h * 0.62, midY, t.h * 0.48, th.color.textSoft);
  r.text(format.duration(Math.round(this.elapsed * 1000)), t.x + t.h * 1.02, midY + 1, {
    size: th.font.body,
    weight: '700',
    color: th.color.text
  });

  var divX = t.x + t.w - 70 * s;
  r.line(divX, t.y + 8 * s, divX, t.y + t.h - 8 * s, th.color.border, 1);
  var mistakeColor = this.mistakes > 0 ? th.color.conflict : th.color.textSoft;
  draw.iconPaw(r, divX + 11 * s, midY, t.h * 0.42, mistakeColor);
  r.text(format(copy.hudMistakes, this.mistakes), t.x + t.w - 10 * s, midY + 1, {
    size: th.font.small,
    weight: '600',
    color: mistakeColor,
    align: 'right'
  });
};

/** 当前关正在教学的规则条下标；没有教学规则返回 -1 */
GameScene.prototype._activeRule = function () {
  return tutorial.ruleStripIndex(this.index, this.dailyMode);
};

GameScene.prototype._renderLegend = function (r) {
  var s = this.app.layout.s;
  var lg = this.L.legend;
  var n = this.n;
  var item = lg.item;
  var totalW = n * item + (n - 1) * lg.gap;
  var x0 = (r.w - totalW) / 2;
  var y0 = lg.y + (lg.h - item) / 2;

  // 低对比辅助行：只保留色区进度，不与棋盘争夺注意力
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
      draw.catFace(r, x + item / 2, y0 + item * 0.52, item * 0.82, this._catFor(g), {});
    }
  }
  r.ctx.globalAlpha = 1;
};

GameScene.prototype._renderRules = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var ru = this.L.rules;
  var active = this._activeRule();
  var labels = [copy.ruleColor, copy.ruleRowCol, copy.ruleTouch];

  for (var i = 0; i < 3; i++) {
    var x = ru.x + i * (ru.cardW + ru.gap);
    var on = i === active;
    r.roundRect(x, ru.y, ru.cardW, ru.h, th.radius.card,
      on ? th.color.ctaSoft : th.color.card);
    r.strokeRoundRect(x, ru.y, ru.cardW, ru.h, th.radius.card,
      on ? th.color.cta : draw.alpha(th.color.border, 0.72), on ? 2 * s : 1 * s);
    r.text(labels[i], x + ru.cardW / 2, ru.y + ru.h / 2 + 1, {
      size: th.font.rule,
      weight: on ? '700' : '600',
      color: on ? th.color.cta : th.color.textSoft,
      align: 'center',
      maxWidth: ru.cardW - 12 * s
    });
  }
};

GameScene.prototype._renderBoard = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var n = this.n;
  var geom = L.geom;

  // 冲突时整盘短促左右震动，幅度随时间衰减；降低动效时保持静止
  var reduce = this.app.motionOff();
  var shakeX = 0;
  if (this.shakeT > 0 && !reduce) {
    shakeX = Math.sin((ERROR_SHAKE - this.shakeT) * 90) * 3 * s * (this.shakeT / ERROR_SHAKE);
  }

  if (this.boardLayer) {
    this.app.renderer.drawLayer(this.boardLayer.layer, this.boardLayer.x + shakeX, this.boardLayer.y);
  }

  this._renderFocus(r, shakeX);

  var now = clock.now();

  for (var i = 0; i < n * n; i++) {
    var v = this.cells[i];
    if (v === EMPTY) continue;

    var row = Math.floor(i / n);
    var col = i % n;
    var rc = this.app.layout.cellRect(geom, row, col);
    var ax = L.board.x + rc.x + shakeX;
    var ay = L.board.y + rc.y;
    var cx = ax + rc.size / 2;
    var cy = ay + rc.size / 2;
    var g = this.regions[i];
    var color = this._regionColor(g);

    if (this.solvedFlag && !reduce) {
      cy += Math.sin(this.celebrateT * 9 + i * 1.3) * 2 * s;
    }

    if (v === MARK) {
      var xk = 1;
      if (this.markAt[i]) {
        xk = (now - this.markAt[i]) / 180;
        if (xk < 0) xk = 0;
        if (xk > 1) xk = 1;
      }
      draw.xMarkTilePartial(r, cx, cy, rc.size * 1.24, xk);
    } else {
      // 落猫格浅绿内衬，让猫从色块上“坐”出来
      var inset = rc.size * 0.055;
      r.roundRect(ax + inset, ay + inset, rc.size - inset * 2, rc.size - inset * 2,
        geom.radius * 0.72, th.color.successSoft);

      // 通关时所有猫背后一圈金色呼吸光（压在内衬之上、猫头之下）
      if (this.solvedFlag) {
        var hp = reduce ? 0.5 : (Math.sin(this.celebrateT * 8 + i * 1.3) + 1) / 2;
        r.circle(cx, cy, rc.size * 0.50, draw.alpha(th.color.gold, 0.10 + 0.10 * hp));
        r.strokeCircle(cx, cy, rc.size * 0.46,
          draw.alpha(th.color.gold, 0.28 + 0.22 * hp), 2 * s);
      }

      var k = 1;
      var pop = 0;
      if (this.popAt[i]) {
        k = (now - this.popAt[i]) / POP_MS;
        if (k < 0) k = 0;
        if (k > 1) k = 1;
        pop = Math.sin(Math.PI * k);
      }
      var ease = 1 - Math.pow(1 - k, 3);
      var scale = 0.72 + 0.28 * ease + 0.06 * pop;

      // 猫咪接触阴影：暖棕两层扁椭圆压在内衬上，让贴纸猫“落在”格子上
      var shCX = cx;
      var shCY = cy + rc.size * 0.415;
      draw.ellipseFill(r.ctx, shCX, shCY, rc.size * 0.32 * scale, rc.size * 0.070 * scale,
        draw.alpha(th.color.catLine, 0.05));
      draw.ellipseFill(r.ctx, shCX, shCY, rc.size * 0.22 * scale, rc.size * 0.048 * scale,
        draw.alpha(th.color.catLine, 0.07));

      // 落猫挤压回弹：横向略拉宽、纵向略压扁，回正时带一点弹跳
      r.ctx.save();
      r.ctx.translate(cx, cy);
      r.ctx.scale(1 + 0.10 * pop, 1 - 0.08 * pop);
      draw.catFace(r, 0, rc.size * 0.05, rc.size * 0.98 * scale, this._catFor(g), {});
      r.ctx.restore();

      // 最后一处落猫短促描边高亮
      if (this.popAt[i]) {
        var age = now - this.popAt[i];
        if (age >= 0 && age < 420) {
          var hk = 1 - age / 420;
          r.strokeRoundRect(ax - 1 * s, ay - 1 * s, rc.size + 2 * s, rc.size + 2 * s,
            geom.radius, draw.alpha(th.color.highlight, 0.95 * hk), 3 * s);
        }
      }

      // 预放猫加锁标：视觉上明确“这只不能动”
      if (this.givenSet[i]) {
        var br = Math.max(7 * s, rc.size * 0.15);
        var bx = ax + rc.size - br - 2 * s;
        var by = ay + br + 2 * s;
        r.circle(bx, by, br, th.color.card);
        r.strokeCircle(bx, by, br, th.color.border, 1 * s);
        draw.iconLock(r, bx, by, br * 1.5, th.color.textSoft);
      }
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
  this._renderTapHint(r, shakeX);
  if (this.solvedFlag) this._renderCelebrateSweep(r, shakeX);
};

/** 通关时一道高光扫过棋盘中心，随后进入结算 */
GameScene.prototype._renderCelebrateSweep = function (r, shakeX) {
  if (this.app.motionOff() || this.celebrateT > 0.7) return;
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var size = L.board.size;
  var ctx = r.ctx;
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

/** 引导关无操作 3 秒后，指向下一处正确落子格 */
GameScene.prototype._tapHintTarget = function () {
  if (!tutorial.isTapHintLevel(this.index, this.dailyMode)) return -1;
  if (this.solvedFlag || this.coach) return -1;
  if (this.idleT < tutorial.tapHintSeconds(this.index)) return -1;
  return this._hintCell();
};

GameScene.prototype._renderTapHint = function (r, shakeX) {
  var idx = this._tapHintTarget();
  if (idx < 0) return;

  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var rc = this.app.layout.cellRect(L.geom, Math.floor(idx / this.n), idx % this.n);
  var ax = L.board.x + rc.x + shakeX;
  var ay = L.board.y + rc.y;
  var cx = ax + rc.size / 2;
  var cy = ay + rc.size / 2;
  var now = clock.now();
  var pulse = (Math.sin(now / 260) + 1) / 2;

  r.strokeRoundRect(ax + 1 * s, ay + 1 * s, rc.size - 2 * s, rc.size - 2 * s,
    L.geom.radius, draw.alpha(th.color.cta, 0.55 + 0.35 * pulse), 3 * s);

  // 两圈错开的扩散环表示“连点两下”
  for (var k = 0; k < 2; k++) {
    var phase = ((now / 520) + k * 0.5) % 1;
    r.strokeCircle(cx, cy, rc.size * (0.13 + 0.30 * phase),
      draw.alpha(th.color.cta, 0.34 * (1 - phase)), 2 * s);
  }

  var label = this.cells[idx] === MARK ? copy.tapHintOnce : copy.tapHintDouble;
  var fs = th.font.tool;
  var pillH = Math.min(24 * s, rc.size * 0.42);
  var pillW = Math.min(rc.size - 6 * s, r.measure(label, fs, '700') + 18 * s);
  var px = cx - pillW / 2;
  var py = cy - pillH / 2;

  r.roundRect(px, py, pillW, pillH, pillH / 2, th.color.card);
  r.strokeRoundRect(px, py, pillW, pillH, pillH / 2,
    draw.alpha(th.color.cta, 0.55), 1 * s);
  r.text(label, cx, cy + 1, {
    size: fs,
    weight: '700',
    color: th.color.cta,
    align: 'center',
    maxWidth: pillW - 8 * s
  });
};

/** 教学关突破口：在空格上画柔和的呼吸光，放下猫后自动消失 */
GameScene.prototype._renderFocus = function (r, shakeX) {
  if (this.focus < 0 || this.focus >= this.cells.length) return;
  if (this.cells[this.focus] === CAT) return;

  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var geom = L.geom;
  var rc = this.app.layout.cellRect(geom, Math.floor(this.focus / this.n), this.focus % this.n);
  var ax = L.board.x + rc.x + shakeX;
  var ay = L.board.y + rc.y;
  var pulse = this.app.motionOff() ? 0.65 : (Math.sin(clock.now() / 320) + 1) / 2;

  r.roundRect(ax - 1, ay - 1, rc.size + 2, rc.size + 2, geom.radius,
    draw.alpha(th.color.highlight, 0.30 + 0.28 * pulse));
  r.strokeRoundRect(ax - 1, ay - 1, rc.size + 2, rc.size + 2, geom.radius,
    draw.alpha(th.color.cta, 0.55 + 0.35 * pulse), 2.5 * s);

  r.ctx.globalAlpha = 0.55 + 0.35 * pulse;
  draw.iconStar(r, ax + rc.size / 2, ay + rc.size / 2, rc.size * 0.42, th.color.cta);
  r.ctx.globalAlpha = 1;
};

/** 放置反馈：合法放置为品牌色扩散环，冲突放置为红色扩散环 */
GameScene.prototype._renderFx = function (r, shakeX) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var geom = L.geom;

  for (var f = 0; f < this.fx.length; f++) {
    var fx = this.fx[f];
    var rc = this.app.layout.cellRect(geom, Math.floor(fx.i / this.n), fx.i % this.n);
    var k = Math.min(1, fx.t / FX_LIFE);
    var e = 1 - Math.pow(1 - k, 2);
    var grow = rc.size * (0.05 + 0.30 * e);
    var color = fx.kind === 'bad' ? th.color.conflict : th.color.brand;

    r.strokeRoundRect(
      L.board.x + rc.x + shakeX - grow,
      L.board.y + rc.y - grow,
      rc.size + grow * 2,
      rc.size + grow * 2,
      geom.radius + grow * 0.5,
      draw.alpha(color, 0.9 * (1 - k)),
      3 * s * (1 - k * 0.6)
    );
  }
};

GameScene.prototype._renderBand = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var band = L.band;

  // 天蓝圆角底座：上圆角、向下延伸出屏幕，底座下沿留一层深色厚度
  var dockX = 8 * s;
  var dockY = band.y + 4 * s;
  var dockW = r.w - 16 * s;
  var dockH = band.h + 20 * s;
  r.roundRect(dockX, dockY + 5 * s, dockW, dockH, 26 * s, th.color.bandDeep);
  r.roundRect(dockX, dockY, dockW, dockH, 26 * s, th.color.band);

  // 淡爪印纹理：只在底座空白处，不抢工具胶囊
  r.ctx.globalAlpha = 0.10;
  for (var pi = 0; pi < L.bandPaws.length; pi++) {
    var paw = L.bandPaws[pi];
    draw.iconPaw(r, paw.cx, paw.cy, paw.size, th.color.card);
  }
  r.ctx.globalAlpha = 1;

  for (var i = 0; i < L.tools.length; i++) {
    var t = L.tools[i];
    var cap = t.capsule;
    var def = TOOL_DEF[t.key];

    // 闲置一段时间后，提示胶囊柔和呼吸，提醒玩家可以求助
    if (t.key === 'hint' && this.hintGlowT > 0) {
      var gk = (Math.sin(clock.now() / 260) + 1) / 2;
      r.strokeRoundRect(cap.x - 2 * s, cap.y - 2 * s, cap.w + 4 * s, cap.h + 4 * s,
        cap.h / 2 + 2 * s, draw.alpha(th.color.highlight, 0.45 + 0.45 * gk), 3 * s);
    }

    draw.softShadow(r, cap.x, cap.y, cap.w, cap.h, cap.h / 2);
    r.roundRect(cap.x, cap.y, cap.w, cap.h, cap.h / 2, th.color.card);

    var iconSize = 20 * s;
    var gap = 6 * s;
    var labelW = r.measure(def.label, th.font.tool, '600');
    var groupW = iconSize + gap + labelW;
    var gx = cap.x + (cap.w - groupW) / 2;
    var capMidY = cap.y + cap.h / 2;
    def.icon(r, gx + iconSize / 2, capMidY, iconSize, th.color.text);
    r.text(def.label, gx + iconSize + gap, capMidY + 1, {
      size: th.font.tool,
      weight: '600',
      color: th.color.text,
      align: 'left'
    });

    // 提示/排除胶囊右上角：教学关显示“免”，其余显示券数或金币价格
    if (t.key === 'hint' || t.key === 'exclude') {
      var free = this._freeHint();
      var tickets = this.app.progress.tickets();
      var cost = config.EXCLUDE_COIN_COST;
      var canPay = t.key === 'hint' ? (tickets > 0) : (this.app.progress.coins() >= cost);
      var badgeText = free ? copy.hintFreeBadge :
        (t.key === 'hint' ? String(Math.min(99, tickets)) : String(cost));
      var active = free || canPay;
      var br = 9 * s;
      var bx = cap.x + cap.w - br - 1 * s;
      var by = cap.y + br;
      r.circle(bx, by, br, active ? th.color.cta : th.color.bgSunken);
      r.strokeCircle(bx, by, br, th.color.card, 1.5 * s);
      r.text(badgeText, bx, by + 0.5, {
        size: th.font.micro,
        weight: '700',
        color: active ? th.color.textOnColor : th.color.textSoft,
        align: 'center'
      });
    }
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

/* ---------------- 棋盘图层 ---------------- */

GameScene.prototype._buildBoardLayer = function () {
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

  // 两层低透明度外扩当作阴影，避免每帧 shadowBlur
  ctx.fillStyle = th.color.shadowSoft;
  lr.roundPath(margin, margin + 4, size, size, th.radius.board);
  ctx.fill();
  ctx.fillStyle = th.color.shadowSofter;
  lr.roundPath(margin, margin + 8, size, size, th.radius.board);
  ctx.fill();

  // 白色底板 + 暖色内衬：格缝露出内衬，形成竞品同款“画框”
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

      // 区域板微立体：顶沿一道窄高光、底沿一层薄投影，接近贴纸的厚度感。
      // 只用平涂色带 + 圆角裁剪，不做渐变；只画进缓存层，不增加每帧开销。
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

/* ---------------- 状态 ---------------- */

GameScene.prototype._regionColor = function (g) {
  if (this.regionColors && this.regionColors[g]) return this.regionColors[g];
  var region = this.app.theme.region;
  return region[g % region.length];
};

GameScene.prototype._catFor = function (g) {
  // S5：装备的猫会出现在棋盘的每一只猫上；未解锁时回退默认猫
  return this.app.collection.equippedCat();
};

GameScene.prototype._regionHasCat = function (g) {
  var n = this.n;
  for (var i = 0; i < n * n; i++) {
    if (this.cells[i] === CAT && this.regions[i] === g) return true;
  }
  return false;
};

/** 已放猫的色区数量（同一区重复放猫只算 1） */
GameScene.prototype._foundCount = function () {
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

GameScene.prototype._recompute = function () {
  var list = [];
  for (var i = 0; i < this.cells.length; i++) {
    if (this.cells[i] === CAT) list.push(i);
  }
  var res = rules.analyze(list, this.n, this.regions);
  this.conflict = res.conflict;

  if (res.solved && !this.solvedFlag) {
    this.solvedFlag = true;
    this.timeMs = Math.round(this.elapsed * 1000);
    this.hintsAtSolve = this.hintsUsed;
    this.settleDelay = config.RESULT_DELAY;
    this.app.audio.play('win');
    this._settle();
  } else if (!res.solved) {
    this.solvedFlag = false;
  }
};

/** 只保存盘面与计数，不保存撤销栈/动画；已通关则不写 */
GameScene.prototype._saveResume = function () {
  if (this.solvedFlag || !this.level) return;
  var data = {
    n: this.n,
    cells: this.cells,
    timeMs: Math.round(this.elapsed * 1000),
    moves: this.moves,
    mistakes: this.mistakes,
    hintsUsed: this.hintsUsed
  };
  if (this.dailyMode) {
    // 一次操作都没有时不写 pending：否则只是进出一次，每日页也会
    // 显示“继续挑战”。重开后立即离开同样清掉旧盘面。
    if (this.moves <= 0) {
      this.app.daily.clearPending(this.dailyDate);
      return;
    }
    data.date = this.dailyDate;
    this.app.daily.savePending(data);
  } else {
    data.index = this.index;
    this.app.progress.saveResume(data);
  }
};

GameScene.prototype.onHide = function () {
  this._saveResume();
};

GameScene.prototype.exit = function () {
  this._saveResume();
};

GameScene.prototype._apply = function (i, v, silent) {
  if (this.givenSet[i]) return;
  this.cells[i] = v;
  if (v === CAT) {
    this.popAt[i] = clock.now();
    delete this.markAt[i];
    if (!silent) this.app.progress.addCatsPlaced(1);
  } else {
    delete this.popAt[i];
    if (v === MARK) this.markAt[i] = clock.now();
    else delete this.markAt[i];
  }
  this._recompute();

  // 错格按规则统计：放下即冲突算一次，提示放置不会触发
  if (!silent && v === CAT && this.conflict[i]) this.mistakes++;
};

GameScene.prototype._cycle = function (i) {
  if (this.solvedFlag) return;
  this.idleT = 0;
  this.hintGlowT = 0;
  if (this.givenSet[i]) {
    this.app.audio.play('tap');
    this.app.toast.show(copy.toastGivenLocked);
    return;
  }

  var prev = this.cells[i];
  var next = prev === EMPTY ? MARK : (prev === MARK ? CAT : EMPTY);
  this.undoStack.push({ i: i, prev: prev });
  if (this.undoStack.length > 300) this.undoStack.shift();
  this.moves++;
  this._apply(i, next);

  if (next === CAT) {
    if (this.conflict[i]) {
      this.shakeT = ERROR_SHAKE;
      this.fx.push({ i: i, kind: 'bad', t: 0 });
      this.app.audio.play('conflict');
      // 前 5 关的第一次冲突优先给“不会失败”的安抚；之后恢复具体原因
      var msg = tutorial.isMerciful(this.index, this.dailyMode) && this.mistakes <= 1 ?
        copy.toastMistakeSafe : this._conflictReason(i);
      this.app.toast.show(msg);
    } else {
      this.fx.push({ i: i, kind: 'ok', t: 0 });
      this.app.audio.play('place');
    }
  } else if (next === MARK) {
    this.app.audio.play('mark');
  } else {
    this.app.audio.play('clear');
  }

  this._saveResume();
};

/** 新放下的猫与哪只猫冲突，返回对应文案 */
GameScene.prototype._conflictReason = function (idx) {
  var n = this.n;
  var r = Math.floor(idx / n);
  var c = idx % n;
  var g = this.regions[idx];

  for (var j = 0; j < this.cells.length; j++) {
    if (j === idx || this.cells[j] !== CAT) continue;
    var r2 = Math.floor(j / n);
    var c2 = j % n;
    if (r2 === r) return copy.errorRow;
    if (c2 === c) return copy.errorCol;
    if (this.regions[j] === g) return copy.errorRegion;
    if (Math.abs(r2 - r) <= 1 && Math.abs(c2 - c) <= 1) return copy.errorAdjacent;
  }
  return copy.toastConflict;
};

GameScene.prototype._undo = function () {
  if (this.solvedFlag) return;
  this.idleT = 0;
  this.hintGlowT = 0;
  if (!this.undoStack.length) {
    this.app.toast.show(copy.toastNoUndo);
    return;
  }
  var op = this.undoStack.pop();
  if (op.marks) {
    // 自动排除是一组标记，撤销必须整组回退，不能只清掉最后一格。
    var cleared = 0;
    for (var m = 0; m < op.marks.length; m++) {
      var mi = op.marks[m];
      if (this.cells[mi] !== MARK) continue;
      this.cells[mi] = EMPTY;
      delete this.markAt[mi];
      cleared++;
    }
    this.app.progress.addUndos();
    this.app.audio.play(cleared ? 'clear' : 'tap');
    this._recompute();
  } else if (op.snapshot) {
    // 重开快照必须连同本局统计一起回滚：只恢复盘面会把计时/步数/失误
    // 留在重开后的 0，撤销再通关就能刷出三爪。
    this.cells = op.snapshot.slice();
    this.elapsed = op.elapsed || 0;
    this.moves = op.moves || 0;
    this.mistakes = op.mistakes || 0;
    this.hintsUsed = op.hintsUsed || 0;
    this.popAt = {};
    this.markAt = {};
    this._applyGivens();
    this.app.progress.addUndos();
    this.app.audio.play('clear');
    this._recompute();
  } else {
    this._apply(op.i, op.prev, true);
    this._applyGivens();
    this.app.progress.addUndos();
    this.app.audio.play('clear');
  }
  this._saveResume();
};

/**
 * 重新开始：清空盘面并重置本局计时/步数/失误。
 * 已消耗的提示券不回退，hintsUsed 也保留，避免"提示后重开拿满分"。
 * 清盘前压入完整快照（盘面 + 用时/步数/失误/提示），
 * 误触后撤销会一并恢复，避免“重开 → 撤销 → 满爪”的统计回滚。
 */
GameScene.prototype._restart = function () {
  if (this.solvedFlag) return;
  this.idleT = 0;
  this.hintGlowT = 0;

  // 预放猫不算玩家的操作：只统计/快照玩家自己放下的内容
  var has = false;
  for (var i = 0; i < this.cells.length; i++) {
    if (!this.givenSet[i] && this.cells[i] !== EMPTY) { has = true; break; }
  }

  if (has) {
    this.undoStack.push({
      snapshot: this.cells.slice(),
      elapsed: this.elapsed,
      moves: this.moves,
      mistakes: this.mistakes,
      hintsUsed: this.hintsUsed
    });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.app.progress.addErases();
  }

  for (var j = 0; j < this.cells.length; j++) this.cells[j] = EMPTY;
  this.popAt = {};
  this.markAt = {};
  this.fx = [];
  this.shakeT = 0;
  this.elapsed = 0;
  this.moves = 0;
  this.mistakes = 0;
  this.idleShown = false;
  this._applyGivens();
  this._recompute();
  this._saveResume();

  this.app.audio.play('tap');
  this.app.toast.show(copy.toastRestarted);
};

/* ---------------- 提示 ---------------- */

/**
 * 选一个"当前盘面可放"的答案格。
 * 优先返回被 R1–R3 局部推导强制的格子（某行/列/区只剩一个可放位置），
 * 否则退回第一个可放的答案格。盘面无冲突时可保证返回 -1 以外的值。
 */
GameScene.prototype._hintCell = function () {
  var n = this.n;
  var cells = this.cells;
  var regions = this.regions;
  var solution = this.level.solution;
  var hasRow = [];
  var hasCol = [];
  var hasRegion = [];
  var i;

  for (i = 0; i < cells.length; i++) {
    if (cells[i] !== CAT) continue;
    var r0 = Math.floor(i / n);
    var c0 = i % n;
    hasRow[r0] = true;
    hasCol[c0] = true;
    hasRegion[regions[i]] = true;
  }

  function canPlace(idx) {
    var r = Math.floor(idx / n);
    var c = idx % n;
    var g = regions[idx];
    if (hasRow[r] || hasCol[c] || hasRegion[g]) return false;
    for (var dr = -1; dr <= 1; dr++) {
      for (var dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        var rr = r + dr;
        var cc = c + dc;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        if (cells[rr * n + cc] === CAT) return false;
      }
    }
    return true;
  }

  var rowAvail = [];
  var colAvail = [];
  var regAvail = [];
  for (i = 0; i < cells.length; i++) {
    if (!canPlace(i)) continue;
    var r1 = Math.floor(i / n);
    var c1 = i % n;
    rowAvail[r1] = (rowAvail[r1] || 0) + 1;
    colAvail[c1] = (colAvail[c1] || 0) + 1;
    regAvail[regions[i]] = (regAvail[regions[i]] || 0) + 1;
  }

  var fallback = -1;
  for (var r = 0; r < n; r++) {
    var c = solution[r];
    var idx = r * n + c;
    if (!canPlace(idx)) continue;
    if (fallback < 0) fallback = idx;
    var g = regions[idx];
    if (rowAvail[r] === 1 || colAvail[c] === 1 || regAvail[g] === 1) return idx;
  }
  return fallback;
};

GameScene.prototype._freeHint = function () {
  return tutorial.isFreeHintLevel(this.index, this.dailyMode);
};

/** 返回 'ticket' | 'coin'；资源不足时提示并返回 '' */
GameScene.prototype._payHint = function () {
  var progress = this.app.progress;
  if (progress.tickets() > 0) {
    progress.spendTicket();
    return 'ticket';
  }
  if (progress.coins() >= config.HINT_COIN_COST) {
    progress.spendCoins(config.HINT_COIN_COST);
    return 'coin';
  }
  // 券和金币都不够时，只有满足广告门槛才提供“看视频补 1 张券”
  if (this.app.adReward.canHint()) {
    this._showHintAdConfirm();
    return '';
  }
  this.app.toast.show(copy.toastNoHintRes);
  return '';
};

GameScene.prototype._showHintAdConfirm = function () {
  var scene = this;
  this.app.sm.push('confirm', {
    title: copy.adHintTitle,
    body1: copy.adHintBody1,
    body2: copy.adHintBody2,
    cancelText: copy.adHintCancel,
    okText: copy.adHintOk,
    onOk: function () {
      scene._startHintAd();
    }
  });
};

/** 广告只补 1 张提示券，不自动使用提示，玩家仍需再次点击提示按钮 */
GameScene.prototype._startHintAd = function () {
  var self = this;
  this.app.adReward.start('hint', null, function (res) {
    if (res.ok) {
      self.app.audio.play('reward');
      self.app.adGain.show('hint', res.gain);
      return;
    }
    self.app.toast.show(res.reason === 'notended' ? copy.adNotEnded :
      (res.reason === 'devtools' ? copy.adBlockedDevtools : copy.adUnavailable));
  });
};

GameScene.prototype._hint = function () {
  if (this.solvedFlag) return;
  this.idleT = 0;
  this.hintGlowT = 0;
  var idx = this._hintCell();
  if (idx < 0) {
    this.app.toast.show(copy.toastNoHintCell);
    return;
  }

  // 前 10 关教学提示免费；仍计入 hintsUsed，避免用提示刷三爪
  var paid = this._freeHint() ? 'free' : this._payHint();
  if (!paid) return;

  this.hintsUsed++;
  this.app.progress.addHints(1);
  this._apply(idx, CAT);
  this.app.audio.play('hint');
  this._saveResume();

  if (!this.solvedFlag) {
    if (paid === 'free') this.app.toast.show(copy.toastHintFree);
    else if (paid === 'ticket') this.app.toast.show(copy.toastHintTicket);
    else this.app.toast.show(format(copy.toastHintCoin, config.HINT_COIN_COST));
  }
};

/**
 * 当前盘面上由“已有猫”直接排除的空格：
 * 同行/列/区已有猫，或与猫八邻域相邻。本函数只按规则推导；
 * 最终标记由 _exclude() 与唯一解取交集，防止错猫把真解格标成 X。
 */
GameScene.prototype._excludableCells = function () {
  var n = this.n;
  var hasRow = [];
  var hasCol = [];
  var hasRegion = [];
  var i;
  for (i = 0; i < this.cells.length; i++) {
    if (this.cells[i] !== CAT) continue;
    hasRow[Math.floor(i / n)] = true;
    hasCol[i % n] = true;
    hasRegion[this.regions[i]] = true;
  }

  var out = [];
  for (i = 0; i < this.cells.length; i++) {
    if (this.cells[i] !== EMPTY) continue;
    var r = Math.floor(i / n);
    var c = i % n;
    var blocked = !!(hasRow[r] || hasCol[c] || hasRegion[this.regions[i]]);
    if (!blocked) {
      for (var dr = -1; dr <= 1 && !blocked; dr++) {
        for (var dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          var rr = r + dr;
          var cc = c + dc;
          if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
          if (this.cells[rr * n + cc] === CAT) { blocked = true; break; }
        }
      }
    }
    if (blocked) out.push(i);
  }
  return out;
};

GameScene.prototype._hasConflict = function () {
  for (var k in this.conflict) {
    if (this.conflict.hasOwnProperty(k)) return true;
  }
  return false;
};

/**
 * 排除只补 X，不能把唯一解格当成空格。
 * 当前猫都正确时与 _excludableCells() 结果一致；有错猫时宁可少标。
 */
GameScene.prototype._safeExcludeMarks = function (marks) {
  var solution = this.level.solution;
  if (!solution) return marks;
  var out = [];
  for (var i = 0; i < marks.length; i++) {
    var idx = marks[i];
    var r = Math.floor(idx / this.n);
    var c = idx % this.n;
    if (solution[r] === c) continue;
    out.push(idx);
  }
  return out;
};

/** 首次付费排除先解释“不用选格、会扣金币、撤销不退” */
GameScene.prototype._showExcludeConfirm = function (marks) {
  var scene = this;
  var cost = config.EXCLUDE_COIN_COST;
  this.app.sm.push('confirm', {
    title: copy.excludeConfirmTitle,
    body1: copy.excludeConfirmBody1,
    body2: format(copy.excludeConfirmBody2, cost),
    cancelText: copy.excludeConfirmCancel,
    okText: copy.excludeConfirmOk,
    onOk: function () {
      scene._applyExclude(marks, false);
    }
  });
};

GameScene.prototype._applyExclude = function (marks, free) {
  if (this.solvedFlag) return;
  if (!marks || !marks.length) {
    this.app.toast.show(copy.toastNoExcludeCell);
    return;
  }

  var cost = config.EXCLUDE_COIN_COST;
  if (!free) {
    if (this.app.progress.coins() < cost) {
      this.app.toast.show(copy.toastNoExcludeRes);
      return;
    }
    this.app.progress.spendCoins(cost);
    this.app.progress.markExcludePaidSeen();
  }

  this.hintsUsed++;
  this.app.progress.addHints(1);
  var now = clock.now();
  for (var k = 0; k < marks.length; k++) {
    this.cells[marks[k]] = MARK;
    this.markAt[marks[k]] = now + k * 26;
    delete this.popAt[marks[k]];
  }
  this.undoStack.push({ marks: marks.slice() });
  if (this.undoStack.length > 300) this.undoStack.shift();
  this.app.audio.play('exclude');
  this._saveResume();

  this.app.toast.show(free ?
    format(copy.toastExcludeFree, marks.length) :
    format(copy.toastExcludeCoin, cost, marks.length));
};

/**
 * 第二提示：自动排除。把当前能确定是空格的格子一次性打叉，
 * 整组写入撤销栈；前 10 关教学免费，其余按 EXCLUDE_COIN_COST 扣金币。
 * 冲突盘面拒绝；付费前先用唯一解过滤，避免把真解格标成 X。
 */
GameScene.prototype._exclude = function () {
  if (this.solvedFlag) return;
  this.idleT = 0;
  this.hintGlowT = 0;

  // 冲突时任何“确定空格”的推导前提都不成立，先让玩家修正盘面
  if (this._hasConflict()) {
    this.app.audio.play('tap');
    this.app.toast.show(copy.toastExcludeConflict);
    return;
  }

  var marks = this._safeExcludeMarks(this._excludableCells());
  if (!marks.length) {
    this.app.audio.play('tap');
    this.app.toast.show(copy.toastNoExcludeCell);
    return;
  }

  var free = this._freeHint();
  if (!free) {
    if (this.app.progress.coins() < config.EXCLUDE_COIN_COST) {
      this.app.audio.play('tap');
      this.app.toast.show(copy.toastNoExcludeRes);
      return;
    }
    if (!this.app.progress.excludePaidSeen()) {
      this._showExcludeConfirm(marks);
      return;
    }
  }

  this._applyExclude(marks, free);
};

/* ---------------- 结算 ---------------- */

GameScene.prototype._settle = function () {
  var list = [];
  for (var i = 0; i < this.cells.length; i++) {
    if (this.cells[i] === CAT) list.push(i);
  }

  // 二次校验：只按规则，不读答案；异常时不结算，回到对局
  var check = rules.analyze(list, this.n, this.regions);
  if (!check.solved) {
    logger.warn('结算校验未通过，回到对局');
    this.solvedFlag = false;
    this.settleDelay = 0;
    return;
  }

  // 通关瞬间把剩余空格补成打叉，结算前的庆祝画面盘面完整，不做空白结算
  var markNow = clock.now();
  for (var j = 0; j < this.cells.length; j++) {
    if (this.cells[j] === EMPTY) {
      this.cells[j] = MARK;
      this.markAt[j] = markNow;
    }
  }

  var paws = 1;
  if (this.hintsAtSolve === 0) {
    paws = 2;
    if (this.mistakes === 0) paws = 3;
  }

  if (this.dailyMode) {
    var dailyRes = this.app.daily.complete({ date: this.dailyDate, timeMs: this.timeMs, paws: paws });
    var meta = this.app.metaRefresh();
    this.app.save.flushHard();
    // 只有当日首通才上传今日榜；默认关闭或未授权时服务内部直接跳过
    if (dailyRes.ok) this.app.leaderboard.submitDaily(this.app.daily.todayKey());
    this.resultInfo = {
      daily: true,
      dailyDate: this.dailyDate,
      levelIndex: 0,
      n: this.n,
      timeMs: this.timeMs,
      moves: this.moves,
      hints: this.hintsAtSolve,
      mistakes: this.mistakes,
      paws: paws,
      coins: dailyRes.coins || 0,
      fragments: dailyRes.fragments || 0,
      firstClear: !!dailyRes.ok,
      replay: !!dailyRes.replay,
      guarded: !!dailyRes.guarded,
      streak: dailyRes.streak || 0,
      bestStreak: dailyRes.bestStreak || 0,
      dailyTotal: dailyRes.total || 0,
      newCats: meta.cats,
      newAchievements: meta.achievements,
      nextIndex: 0
    };
    return;
  }

  var res = this.app.progress.completeLevel(this.index, { timeMs: this.timeMs, paws: paws });
  var meta2 = this.app.metaRefresh();
  this.app.save.flushHard();
  // 主线榜只认首次通关数；重玩不改变排名，不重复上传
  if (res.firstClear) this.app.leaderboard.submitMain();

  // 章节分享只认真正的 20/20，不按“第 20、40、…关”推断
  var chapterNo = Math.floor((this.index - 1) / config.CHAPTER_SIZE) + 1;
  var chapterDone = this.app.progress.chapterCompleted(chapterNo);

  this.resultInfo = {
    levelIndex: this.index,
    n: this.n,
    timeMs: this.timeMs,
    moves: this.moves,
    hints: this.hintsAtSolve,
    mistakes: this.mistakes,
    paws: paws,
    coins: res.coins,
    firstClear: res.firstClear,
    isNewBest: res.isNewBest,
    bestTimeMs: res.bestTimeMs,
    newCats: meta2.cats,
    newAchievements: meta2.achievements,
    chapterCompleted: chapterDone,
    nextIndex: this.app.progress.nextPlayable(this.index)
  };
};

GameScene.prototype._openResult = function () {
  if (this.resultOpened || !this.resultInfo) return;
  this.resultOpened = true;
  this.settleDelay = 0;
  this.app.toast.clear(); // 提示 toast 不跟随进入结算页
  this.app.sm.push('result', this.resultInfo);
};

/* ---------------- 输入 ---------------- */

GameScene.prototype._cellAt = function (x, y) {
  var L = this.L;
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
  if (ox < 0 || oy < 0 || ox > g.tile || oy > g.tile) return -1; // 点在缝隙里，忽略

  return row * this.n + col;
};

GameScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap) return;

  // 规则卡是唯一输入目标：读完点“知道啦”才继续
  if (this.coach) {
    var CL = this.app.layout.coach();
    if (hit.inRect(x, y, CL.cta)) this._dismissCoach();
    return;
  }

  if (this.solvedFlag) return;
  var app = this.app;
  var L = this.L;
  this.idleT = 0;

  if (hit.inCircleLoose(x, y, L.back, 4)) {
    app.audio.play('tap');
    // 每日挑战有进度时先确认，避免误触丢掉当天盘面；
    // 确认后仍走同一套 pending 保存与提示，不改奖励逻辑。
    if (this.dailyMode && this.moves > 0 && !this.solvedFlag) {
      var game = this;
      app.sm.push('confirm', {
        title: copy.dailyExitTitle,
        body1: copy.dailyExitBody1,
        body2: copy.dailyExitBody2,
        cancelText: copy.dailyExitCancel,
        okText: copy.dailyExitOk,
        onOk: function () {
          game._saveResume();
          app.toast.show(copy.toastDailySaved);
          if (app.sm.top() === game) app.sm.pop();
        }
      });
      return;
    }
    if (this.dailyMode) this._saveResume();
    app.sm.pop();
    return;
  }
  if (hit.inCircleLoose(x, y, L.gear, 4)) {
    app.audio.play('tap');
    app.sm.push('settings');
    return;
  }
  if (hit.inCircleLoose(x, y, L.help, 4)) {
    app.audio.play('tap');
    app.sm.push('guide');
    return;
  }
  for (var i = 0; i < L.tools.length; i++) {
    var t = L.tools[i];
    var onTool = t.capsule ? hit.inRect(x, y, t.capsule) : hit.inCircle(x, y, t);
    if (onTool) {
      if (t.key === 'undo') this._undo();
      else if (t.key === 'restart') this._restart();
      else if (t.key === 'exclude') this._exclude();
      else this._hint();
      return;
    }
  }

  var idx = this._cellAt(x, y);
  if (idx >= 0) this._cycle(idx);
};

/* ---------------- 工具 ---------------- */

GameScene.prototype._dismissCoach = function () {
  if (!this.coach) return;
  this.app.progress.markCoachSeen(this.coach.id);
  this.coach = null;
  this.idleT = 0;
  this.app.audio.play('tap');
};

function parseRegions(rows, n) {
  var out = [];
  for (var r = 0; r < n; r++) {
    var row = rows[r] || '';
    for (var c = 0; c < n; c++) {
      var code = row.charCodeAt(c) - 97; // 'a' -> 0
      if (isNaN(code) || code < 0 || code >= n) code = 0;
      out.push(code);
    }
  }
  return out;
}

module.exports = GameScene;
