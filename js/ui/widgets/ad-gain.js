/**
 * 激励视频到账反馈。四类广告奖励共用同一张弹窗：
 * 结算翻倍 / 每日宝箱 / 提示补给 / 补签卡补给。
 *
 * 弹窗是全局最上层，任意点击只负责收下并关闭，不穿透到下层场景；
 * 奖励已在 services/ad-reward.js 入账，这里只做反馈，不能二次发奖。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var format = require('../../core/format');
var uiKit = require('./ui-kit');

var CONTENT = {
  result: {
    title: 'adResultGainTitle',
    amount: 'adResultGainAmount',
    note: 'adResultGainNote',
    ok: 'adResultGainOk',
    icon: 'coin'
  },
  chest: {
    title: 'adChestGainTitle',
    amount: 'adChestGainAmount',
    note: 'adChestGainNote',
    ok: 'adChestGainOk',
    icon: 'coin'
  },
  hint: {
    title: 'adHintGainTitle',
    amount: 'adHintGainAmount',
    note: 'adHintGainNote',
    ok: 'adHintGainOk',
    icon: 'ticket'
  },
  makeup: {
    title: 'adMakeupGainTitle',
    amount: 'adMakeupGainAmount',
    note: 'adMakeupGainNote',
    ok: 'adMakeupGainOk',
    icon: 'calendar'
  }
};

function AdGain(app) {
  this.app = app;
  this.current = null;
}

AdGain.prototype.show = function (kind, gain) {
  this.current = {
    kind: kind,
    gain: gain || {},
    t: 0
  };
};

AdGain.prototype.active = function () {
  return !!this.current;
};

AdGain.prototype.dismiss = function () {
  this.current = null;
};

AdGain.prototype.update = function (dt) {
  if (this.current) this.current.t += dt;
};

AdGain.prototype._content = function (kind) {
  return CONTENT[kind] || CONTENT.result;
};

AdGain.prototype._amount = function (kind, gain) {
  if (kind === 'chest') return format(copy.adChestGainAmount, gain.coins || 0);
  if (kind === 'hint') return format(copy.adHintGainAmount, gain.tickets || 0);
  if (kind === 'makeup') return format(copy.adMakeupGainAmount, gain.makeup || 0);
  return format(copy.adResultGainAmount, gain.coins || 0);
};

AdGain.prototype._note = function (kind, gain) {
  if (kind === 'chest') return format(copy.adChestGainNote, gain.fragments || 0);
  if (kind === 'hint') return copy.adHintGainNote;
  if (kind === 'makeup') return copy.adMakeupGainNote;
  return copy.adResultGainNote;
};

AdGain.prototype.render = function (r) {
  var g = this.current;
  if (!g) return;

  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var L = app.layout.adGain();
  var content = this._content(g.kind);
  var k = app.motionOff() ? 1 : uiKit.clamp01(g.t / 0.22);
  var ctx = r.ctx;
  var cx = L.card.x + L.card.w / 2;
  var cy = L.card.y + L.card.h / 2;
  var scale = 0.88 + 0.12 * uiKit.easeOutCubic(k);

  ctx.save();
  ctx.globalAlpha = k;
  r.fill(th.color.mask);

  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);

  uiKit.card(r, L.card, th, { radius: th.radius.board });

  // 图标槽：金币 / 提示券 / 补签卡共用同一个位置与光环
  r.circle(L.icon.cx, L.icon.cy, L.icon.r * 1.35,
    draw.alpha(th.color.highlight, 0.8));
  if (content.icon === 'ticket') {
    draw.iconTicket(r, L.icon.cx, L.icon.cy, L.icon.r * 1.9, th.color.bandDeep);
  } else if (content.icon === 'calendar') {
    draw.iconCalendar(r, L.icon.cx, L.icon.cy, L.icon.r * 1.9, th.color.cta);
  } else {
    draw.iconCoin(r, L.icon.cx, L.icon.cy, L.icon.r * 1.9, th.color.coinFace);
  }
  draw.iconStar(r, L.icon.cx - L.icon.r * 1.5, L.icon.cy - L.icon.r * 0.45,
    7 * s, th.color.gold);
  draw.iconStar(r, L.icon.cx + L.icon.r * 1.45, L.icon.cy + L.icon.r * 0.35,
    5 * s, th.color.coinFace);

  r.text(copy[content.title], cx, L.titleY, {
    size: th.font.guideTitle,
    weight: '800',
    color: th.color.text,
    align: 'center',
    maxWidth: L.card.w - 40 * s
  });
  r.text(this._amount(g.kind, g.gain), cx, L.amountY, {
    size: th.font.title,
    weight: '800',
    color: th.color.coinDeep,
    align: 'center',
    maxWidth: L.card.w - 40 * s
  });
  r.text(this._note(g.kind, g.gain), cx, L.noteY, {
    size: th.font.guideBody,
    color: th.color.textSoft,
    align: 'center',
    maxWidth: L.card.w - 40 * s
  });
  uiKit.button(r, L.ok, copy[content.ok], th, {
    style: 'primary',
    size: th.font.small
  });

  ctx.restore();
};

module.exports = AdGain;
