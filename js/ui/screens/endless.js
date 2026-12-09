/**
 * 无尽模式大厅：选择限时/悠闲，查看本机与今日最佳，开始挑战。
 * 解锁判据由 endless 服务统一负责；本页只做入口与说明，不写成绩。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var config = require('../../data/config');
var hit = require('../hit');
var format = require('../../core/format');
var uiKit = require('../widgets/ui-kit');

function EndlessScene(app) {
  this.app = app;
  this.L = null;
  this.mode = 'timed';
  this.t = 0;
}

EndlessScene.prototype.enter = function (params) {
  var app = this.app;
  if (!app.endless.unlocked()) {
    app.toast.show(copy.toastChapterLocked);
    app.sm.pop();
    return;
  }
  this.mode = (params && (params.mode === 'casual' || params.mode === 'timed')) ?
    params.mode : app.endless.mode();
  app.endless.setMode(this.mode);
  this.t = 0;
};

EndlessScene.prototype.update = function (dt) {
  this.t += dt;
};

EndlessScene.prototype._bestText = function (record) {
  if (!record || !record.floors) return copy.endlessNoRecord;
  return format(copy.endlessBestValue, record.floors, format.duration(record.timeMs));
};

EndlessScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var L = app.layout.endless();
  this.L = L;

  r.fill(th.color.bg);
  this._renderTop(r, L);

  var best = app.endless.best(this.mode);
  var today = app.endless.today(this.mode);
  this._renderHero(r, L, best, today);
  this._renderModes(r, L);
  this._renderRules(r, L);
  uiKit.button(r, L.cta, copy.endlessStart, th, { size: th.font.banner });
  r.ctx.globalAlpha = 1;
};

EndlessScene.prototype._renderTop = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card,
    draw.iconBack, 20 * s, th.color.text);
  r.text(copy.endlessTitle, r.w / 2, L.titleY, {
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

EndlessScene.prototype._renderHero = function (r, L, best, today) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var c = L.hero;

  uiKit.card(r, c, th);
  uiKit.iconTray(r, c.icon.cx, c.icon.cy, c.icon.r, th.color.brand,
    draw.iconTrophy, 28 * s, th.color.cta);

  r.text(copy.endlessHeroTitle, c.titleX, c.titleY, {
    size: th.font.banner,
    weight: '800',
    color: th.color.text
  });
  r.text(copy.endlessHeroSub, c.subX, c.subY, {
    size: th.font.small,
    color: th.color.textSoft,
    maxWidth: c.w - 96 * s
  });

  r.text(copy.endlessBest, c.bestLabelX, c.bestLabelY, {
    size: th.font.micro,
    color: th.color.textSoft
  });
  r.text(this._bestText(best), c.bestValueX, c.bestValueY, {
    size: th.font.small,
    weight: '700',
    color: th.color.text
  });

  r.text(copy.endlessToday, c.todayLabelX, c.todayLabelY, {
    size: th.font.micro,
    color: th.color.textSoft,
    align: 'right'
  });
  r.text(this._bestText(today), c.todayLabelX, c.todayValueY, {
    size: th.font.small,
    weight: '700',
    color: today && today.floors ? th.color.cta : th.color.textSoft,
    align: 'right'
  });
};

EndlessScene.prototype._renderModes = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var modes = [
    { key: 'timed', rect: L.modes.timed, name: copy.endlessModeTimed,
      sub: copy.endlessModeTimedSub, icon: draw.iconClock },
    { key: 'casual', rect: L.modes.casual, name: copy.endlessModeCasual,
      sub: copy.endlessModeCasualSub, icon: draw.iconPaw }
  ];

  for (var i = 0; i < modes.length; i++) {
    var m = modes[i];
    var on = this.mode === m.key;
    var c = m.rect;
    r.roundRect(c.x, c.y, c.w, c.h, th.radius.card,
      on ? th.color.ctaSoft : th.color.card);
    r.strokeRoundRect(c.x, c.y, c.w, c.h, th.radius.card,
      on ? th.color.cta : th.color.border, on ? 2 * s : 1 * s);

    draw.iconCircle(r, c.x + 24 * s, c.y + 26 * s, 15 * s,
      on ? th.color.card : th.color.surfaceWarm, m.icon, 17 * s,
      on ? th.color.cta : th.color.textSoft);

    r.text(m.name, c.x + 48 * s, c.y + 22 * s, {
      size: th.font.body,
      weight: '800',
      color: on ? th.color.bandDeep : th.color.text
    });
    r.text(m.sub, c.x + 48 * s, c.y + 40 * s, {
      size: th.font.micro,
      color: th.color.textSoft,
      maxWidth: c.w - 58 * s
    });

    var rec = app.endless.best(m.key);
    r.text(rec.floors ? format(copy.endlessModeBest, rec.floors) : copy.endlessNoRecord,
      c.x + 14 * s, c.y + c.h - 18 * s, {
        size: th.font.micro,
        weight: '600',
        color: on ? th.color.cta : th.color.textSoft
      });
  }
};

EndlessScene.prototype._renderRules = function (r, L) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var c = L.rules;
  var timed = this.mode === 'timed';
  var lines = timed ?
    [copy.endlessRuleTimed1, copy.endlessRuleTimed2, copy.endlessRuleShared] :
    [copy.endlessRuleCasual1, copy.endlessRuleCasual2, copy.endlessRuleShared];

  uiKit.card(r, c, th);
  for (var i = 0; i < lines.length; i++) {
    draw.iconPaw(r, c.lineX + 5 * s, c.lineY + i * c.lineH + 1 * s, 9 * s,
      draw.alpha(th.color.cta, 0.52));
    r.text(lines[i], c.lineX + 16 * s, c.lineY + i * c.lineH, {
      size: th.font.small,
      color: th.color.textSoft,
      maxWidth: c.lineW - 20
    });
  }
};

EndlessScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap) return;
  var app = this.app;
  var L = this.L;
  if (!L) return;

  if (hit.inCircleLoose(x, y, L.back, 4)) {
    app.sm.pop();
    return;
  }
  if (config.LEADERBOARD_ENTRY_ENABLED && hit.inCircleLoose(x, y, L.rank, 4)) {
    app.sm.push('leaderboard', { source: 'endless', mode: this.mode });
    return;
  }
  if (hit.inRect(x, y, L.modes.timed)) {
    this.mode = 'timed';
    app.endless.setMode(this.mode);
    app.audio.play('tap');
    return;
  }
  if (hit.inRect(x, y, L.modes.casual)) {
    this.mode = 'casual';
    app.endless.setMode(this.mode);
    app.audio.play('tap');
    return;
  }
  if (hit.inRect(x, y, L.cta)) {
    app.sm.push('endless-game', { mode: this.mode });
  }
};

module.exports = EndlessScene;
