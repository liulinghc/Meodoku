/**
 * 无尽结算：只展示本次层数/用时/金币与本机最佳，不做分阶段锁输入。
 * 奖励在 endless 服务逐层入账，本页不再发奖、不重复写成绩。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var config = require('../../data/config');
var hit = require('../hit');
var format = require('../../core/format');
var uiKit = require('../widgets/ui-kit');

var STAGE = { cat: 0, title: 0.06, stats: 0.12, best: 0.20, buttons: 0.26 };
var STAGE_IN = 0.18;

function EndlessResultScene(app) {
  this.app = app;
  this.info = null;
  this.L = null;
  this.t = 0;
}

EndlessResultScene.prototype.enter = function (params) {
  var p = params || {};
  this.info = {
    mode: p.mode === 'casual' ? 'casual' : 'timed',
    floors: p.floors || 0,
    timeMs: p.timeMs || 0,
    coins: p.coins || 0,
    reason: p.reason || 'quit',
    newBest: !!p.newBest,
    best: p.best || { floors: 0, timeMs: 0 }
  };
  this.t = 0;
};

EndlessResultScene.prototype.update = function (dt) {
  this.t += dt;
};

EndlessResultScene.prototype._fade = function (delay) {
  if (this.app.motionOff()) return 1;
  var span = STAGE_IN;
  return uiKit.clamp01((this.t - delay) / span);
};

EndlessResultScene.prototype._reasonText = function () {
  if (this.info.reason === 'timeout') return copy.endlessTimeout;
  if (this.info.reason === 'mistakes') return copy.endlessMistakeEnd;
  return copy.endlessQuitEnd;
};

EndlessResultScene.prototype._bestText = function () {
  var b = this.info.best;
  if (!b || !b.floors) return copy.endlessResultNoRecord;
  return format(copy.endlessBestValue, b.floors, format.duration(b.timeMs));
};

EndlessResultScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var L = app.layout.endlessResult();
  this.L = L;
  var info = this.info;

  r.fill(th.color.bg);
  this._renderTop(r, L);

  var catA = this._fade(STAGE.cat);
  var catScale = app.motionOff() ? 1 : (0.82 + 0.18 * uiKit.easeOutBack(catA));
  if (catA > 0) {
    r.ctx.globalAlpha = catA;
    // 与主线结算同一套庆祝贴纸；贴图本身表情不变，只补氛围
    draw.catJoy(r, L.cat.cx, L.cat.cy, L.cat.size * catScale, {
      t: this.t,
      motion: !app.motionOff()
    });
    draw.catFace(r, L.cat.cx, L.cat.cy, L.cat.size * catScale,
      app.collection.equippedCat(), { expression: 'happy' });
    r.ctx.globalAlpha = 1;
  }

  var titleA = this._fade(STAGE.title);
  if (titleA > 0) {
    r.ctx.globalAlpha = titleA;
    r.text(copy.endlessResultTitle, r.w / 2, L.headTitleY, {
      size: th.font.banner,
      weight: '800',
      color: th.color.text,
      align: 'center'
    });
    r.text(format(copy.endlessResultSub, this._reasonText(), info.floors), r.w / 2,
      L.headSubY, {
        size: th.font.small,
        color: th.color.textSoft,
        align: 'center'
      });
    r.ctx.globalAlpha = 1;
  }

  this._renderStats(r, L, titleA);
  this._renderBest(r, L);

  var btnA = this._fade(STAGE.buttons);
  r.ctx.globalAlpha = btnA;
  uiKit.button(r, L.primary, copy.endlessResultRetry, th, { size: th.font.body });
  uiKit.button(r, L.secondary, copy.endlessResultBack, th,
    { style: 'soft', size: th.font.body });
  r.ctx.globalAlpha = 1;
};

EndlessResultScene.prototype._renderTop = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card,
    draw.iconBack, 20 * s, th.color.text);
  r.text(this.info.mode === 'casual' ? copy.endlessModeCasual : copy.endlessModeTimed,
    r.w / 2, L.titleY, {
      size: th.font.pageTitle,
      weight: '800',
      color: th.color.text,
      align: 'center'
    });
  if (config.LEADERBOARD_ENTRY_ENABLED) {
    draw.iconCircle(r, L.rank.cx, L.rank.cy, L.rank.r, th.color.card,
      draw.iconTrophy, 19 * s, th.color.text);
  }
};

EndlessResultScene.prototype._renderStats = function (r, L, alpha) {
  if (alpha <= 0) return;
  var th = this.app.theme;
  var s = this.app.layout.s;
  var st = L.stats;
  var info = this.info;
  var items = [
    { label: copy.endlessResultFloors, value: String(info.floors) },
    { label: copy.endlessResultTime, value: format.duration(info.timeMs) },
    { label: copy.endlessResultCoins, value: '+' + info.coins }
  ];

  r.ctx.globalAlpha = alpha;
  uiKit.card(r, st, th);
  for (var i = 1; i < items.length; i++) {
    var divX = st.x + st.colW * i;
    r.line(divX, st.y + 14 * s, divX, st.y + st.h - 14 * s, th.color.border, 1);
  }
  for (var j = 0; j < items.length; j++) {
    var cx = st.x + st.colW * (j + 0.5);
    r.text(items[j].label, cx, st.y + 24 * s, {
      size: th.font.micro,
      color: th.color.textSoft,
      align: 'center'
    });
    r.text(items[j].value, cx, st.y + 52 * s, {
      size: th.font.banner,
      weight: '800',
      color: j === 2 ? th.color.cta : th.color.text,
      align: 'center',
      maxWidth: st.colW - 8 * s
    });
  }
  r.ctx.globalAlpha = 1;
};

EndlessResultScene.prototype._renderBest = function (r, L) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var b = L.best;
  var a = this._fade(STAGE.best);
  if (a <= 0) return;

  r.ctx.globalAlpha = a;
  uiKit.card(r, b, th);
  draw.iconTrophy(r, b.x + 20 * s, b.y + b.h / 2, 15 * s, th.color.cta);
  r.text(copy.endlessResultBest, b.x + 38 * s, b.y + b.h / 2 + 1, {
    size: th.font.small,
    color: th.color.textSoft
  });
  r.text(this._bestText(), b.x + b.w - 16 * s, b.y + b.h / 2 + 1, {
    size: th.font.small,
    weight: '700',
    color: this.info.best.floors ? th.color.text : th.color.textSoft,
    align: 'right',
    maxWidth: b.w - 130 * s
  });

  if (this.info.newBest && this.info.floors > 0) {
    var label = copy.endlessNewBest;
    var rw = uiKit.ribbonWidth(r, label, th, s);
    uiKit.ribbon(r, b.x + (b.w - rw) / 2, b.y - 9 * s, rw, 18 * s,
      th.color.cta, label, th);
  }
  r.ctx.globalAlpha = 1;
};

EndlessResultScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap) return;
  var app = this.app;
  var L = this.L;
  if (!L) return;
  if (hit.inCircleLoose(x, y, L.back, 4)) {
    app.sm.pop();
    return;
  }
  if (config.LEADERBOARD_ENTRY_ENABLED && hit.inCircleLoose(x, y, L.rank, 4)) {
    app.sm.push('leaderboard', { source: 'endless', mode: this.info.mode });
    return;
  }
  if (hit.inRect(x, y, L.primary)) {
    app.sm.replace('endless-game', { mode: this.info.mode });
    return;
  }
  if (hit.inRect(x, y, L.secondary)) {
    app.sm.pop();
  }
};

module.exports = EndlessResultScene;
