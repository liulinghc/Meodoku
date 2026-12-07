/**
 * 通用确认弹窗：覆盖在当前场景上，下层画面保留并压暗。
 * 只负责展示与回调；保存/续玩等业务仍由调用方决定。
 */
var hit = require('../hit');
var uiKit = require('../widgets/ui-kit');

function ConfirmScene(app) {
  this.app = app;
  this.L = null;
  this.opts = null;
}

ConfirmScene.prototype.enter = function (opts) {
  this.opts = opts || {};
  this.L = this.app.layout.confirm();
};

ConfirmScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var L = app.layout.confirm();
  var o = this.opts || {};
  this.L = L;

  var stack = app.sm.stack;
  var below = stack.length > 1 ? stack[stack.length - 2] : null;
  if (below && below.render) below.render(r);
  else r.fill(th.color.bg);

  r.ctx.globalAlpha = 1;
  r.fill(th.color.mask);
  uiKit.card(r, L.card, th, { radius: th.radius.board });

  r.text(o.title || '', r.w / 2, L.titleY, {
    size: th.font.guideTitle,
    weight: '700',
    color: th.color.text,
    align: 'center',
    maxWidth: L.card.w - 32
  });

  var body = L.body;
  if (o.body1) {
    r.text(o.body1, body.x, body.y, {
      size: th.font.body,
      color: th.color.textSoft,
      maxWidth: body.w
    });
  }
  if (o.body2) {
    r.text(o.body2, body.x, body.y + body.lineH, {
      size: th.font.body,
      color: th.color.textSoft,
      maxWidth: body.w
    });
  }

  uiKit.button(r, L.cancel, o.cancelText || '', th, { style: 'soft' });
  uiKit.button(r, L.ok, o.okText || '', th, { style: 'primary' });
};

ConfirmScene.prototype._finish = function (confirmed) {
  var app = this.app;
  var o = this.opts || {};
  app.sm.pop();
  var cb = confirmed ? o.onOk : o.onCancel;
  if (cb) cb();
};

ConfirmScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap) return;
  var L = this.L;
  if (!L) return;
  if (hit.inRect(x, y, L.ok)) {
    this._finish(true);
    return;
  }
  if (hit.inRect(x, y, L.cancel)) {
    this._finish(false);
    return;
  }
  if (!hit.inRect(x, y, L.card)) this._finish(false);
};

module.exports = ConfirmScene;
