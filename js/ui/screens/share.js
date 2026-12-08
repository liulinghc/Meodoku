/**
 * 分享面板：底部白卡 + 两枚真实动作。
 * 好友卡片走 wx.shareAppMessage；海报走 wx.showShareImageMenu（或保存相册）。
 * 没有可用能力时不生成按钮；生成图片期间只锁本面板的重复点击，不锁全局输入。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var hit = require('../hit');
var uiKit = require('../widgets/ui-kit');

function ShareScene(app) {
  this.app = app;
  this.context = null;
  this.L = null;
  this.t = 0;
  this.busy = false;
  this.busyAction = '';
  this.rows = [];
}

ShareScene.prototype.enter = function (params) {
  this.context = (params && params.context) || null;
  this.t = 0;
  this.busy = false;
  this.busyAction = '';
  this.rows = [];
  if (this.app.share.friendAvailable()) this.rows.push('friend');
  if (this.app.share.posterMode()) this.rows.push('poster');
};

ShareScene.prototype.update = function (dt) {
  this.t += dt;
};

ShareScene.prototype.shareContext = function () {
  return this.context;
};

ShareScene.prototype._ease = function () {
  if (this.app.motionOff()) return 1;
  return uiKit.easeOutCubic(uiKit.clamp01(this.t / 0.18));
};

ShareScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var L = app.layout.shareSheet(this.rows.length);
  this.L = L;
  var ease = this._ease();
  var ctx = r.ctx;

  // 遮罩只压暗，不改变任何命中区域
  ctx.save();
  ctx.globalAlpha = ease;
  r.rect(0, 0, r.w, r.h, th.color.mask);
  ctx.globalAlpha = ease;
  ctx.translate(0, (1 - ease) * 22 * s);
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = ease;
  ctx.translate(0, (1 - ease) * 22 * s);

  uiKit.card(r, L.sheet, th, { radius: L.sheet.r });

  r.text(copy.shareSheetTitle, L.sheet.x + 20 * s, L.titleY, {
    size: th.font.banner, weight: '800', color: th.color.text
  });
  r.text(copy.shareSheetSub, L.sheet.x + 20 * s, L.subY, {
    size: th.font.micro, color: th.color.textSoft
  });

  for (var i = 0; i < this.rows.length; i++) {
    this._renderRow(r, L.rows[i], this.rows[i], i);
  }

  var cancel = L.cancel;
  r.roundRect(cancel.x, cancel.y, cancel.w, cancel.h, cancel.h / 2, th.color.bgSunken);
  r.text(copy.shareCancel, cancel.x + cancel.w / 2, cancel.y + cancel.h / 2 + 0.5, {
    size: th.font.body, weight: '600', color: th.color.textSoft, align: 'center'
  });

  ctx.globalAlpha = 1;
  ctx.restore();
};

ShareScene.prototype._renderRow = function (r, rect, kind, index) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var active = this.busy && this.busyAction === kind;
  var dim = this.busy && !active;

  r.save();
  r.ctx.globalAlpha = dim ? 0.45 : 1;

  r.roundRect(rect.x, rect.y, rect.w, rect.h, 16 * s, th.color.surfaceWarm);
  if (active) {
    r.strokeRoundRect(rect.x, rect.y, rect.w, rect.h, 16 * s,
      draw.alpha(th.color.cta, 0.32), 1.4 * s);
  }

  var title = copy.shareFriend;
  var sub = copy.shareFriendSub;
  var tint = th.color.cta;
  var icon = draw.iconShare;

  if (kind === 'poster') {
    var mode = app.share.posterMode();
    title = mode === 'save' ? copy.sharePosterSave : copy.sharePoster;
    sub = mode === 'save' ? copy.sharePosterSaveSub : copy.sharePosterSub;
    tint = th.color.bandDeep;
    icon = draw.iconPoster;
  }
  if (active) {
    title = copy.sharePreparing;
    sub = '';
  }

  uiKit.iconTray(r, rect.icon.cx, rect.icon.cy, rect.icon.r, tint, icon,
    19 * s, tint);

  r.text(title, rect.textX, rect.titleY, {
    size: th.font.body, weight: '700', color: th.color.text
  });
  if (sub) {
    r.text(sub, rect.textX, rect.subY, {
      size: th.font.micro, color: th.color.textSoft
    });
  }

  r.ctx.globalAlpha = 1;
  r.restore();
};

ShareScene.prototype._fail = function (code, isPoster) {
  var app = this.app;
  this.busy = false;
  this.busyAction = '';
  if (app.sm.top() !== this) return;

  if (code === 'offline') app.toast.show(copy.shareOffline);
  else if (code === 'unsupported') {
    app.toast.show(isPoster ? copy.sharePosterUnsupported : copy.shareUnsupported);
  } else if (code === 'denied') app.toast.show(copy.sharePosterDenied);
  else app.toast.show(copy.sharePosterFail);
};

ShareScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap || this.busy) return;
  var L = this.L;
  if (!L) return;
  var app = this.app;

  if (hit.inRect(x, y, L.cancel) || !hit.inRect(x, y, L.sheet)) {
    app.sm.pop();
    return;
  }

  var index = -1;
  for (var i = 0; i < L.rows.length; i++) {
    if (hit.inRect(x, y, L.rows[i])) { index = i; break; }
  }
  if (index < 0) return;

  var kind = this.rows[index];
  this.busy = true;
  this.busyAction = kind;
  var self = this;

  if (kind === 'friend') {
    app.share.sendFriend(this.context, function (code) {
      if (code) {
        self._fail(code, false);
        return;
      }
      if (self.app.sm.top() === self) self.app.sm.pop();
    });
    return;
  }

  app.share.sendPoster(this.context, function (code, mode) {
    if (code) {
      self._fail(code, true);
      return;
    }
    if (self.app.sm.top() !== self) return;
    self.app.sm.pop();
    if (mode === 'saved') self.app.toast.show(copy.sharePosterSaved);
  });
};

module.exports = ShareScene;
