/**
 * 隐私政策：说明本机的存档范围、离线运行方式与不收集个人信息的边界。
 * 内容较长，卡片内部支持纵向拖动；只影响阅读，不改任何业务数据。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var hit = require('../hit');
var uiKit = require('../widgets/ui-kit');

function PrivacyScene(app) {
  this.app = app;
  this.L = null;
  this.scroll = 0;
  this.maxScroll = 0;
  this.contentH = 0;
  this.blocks = [];
  this.dragging = false;
}

PrivacyScene.prototype.enter = function () {
  this.L = null;
  this.scroll = 0;
  this.maxScroll = 0;
  this.contentH = 0;
  this.blocks = [];
  this.dragging = false;
};

PrivacyScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var L = app.layout.privacy();
  this.L = L;

  r.fill(th.color.bg);
  this._renderTop(r, L);
  uiKit.card(r, L.card, th);
  this._build(r, L);

  var baseY = L.view.y - this.scroll;
  r.clipRect(L.view.x, L.view.y, L.view.w, L.view.h);
  for (var i = 0; i < this.blocks.length; i++) {
    var b = this.blocks[i];
    for (var j = 0; j < b.lines.length; j++) {
      r.text(b.lines[j], b.x, baseY + b.y + j * b.lineH + b.lineH / 2, {
        size: b.size,
        weight: b.weight,
        color: b.color
      });
    }
  }
  r.unclip();

  this._renderScrollbar(r, L);
  r.ctx.globalAlpha = 1;
};

PrivacyScene.prototype._renderTop = function (r, L) {
  var th = this.app.theme;
  var s = this.app.layout.s;

  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card,
    draw.iconBack, 20 * s, th.color.text);
  r.text(copy.privacyTitle, r.w / 2, L.titleY, {
    size: th.font.pageTitle,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });
};

/**
 * 逐字折行：隐私政策包含固定文案，不需要富文本；
 * 保证长段落在窄屏上也不会画到卡片外。
 */
PrivacyScene.prototype._wrap = function (r, text, maxW, size, weight) {
  var lines = [];
  var line = '';
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (line && r.measure(line + ch, size, weight) > maxW) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
};

PrivacyScene.prototype._build = function (r, L) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var blocks = [];
  var y = 0;
  var scene = this;

  function add(text, size, weight, color, gapBefore) {
    if (gapBefore) y += gapBefore;
    var lines = scene._wrap(r, text, L.text.w, size, weight);
    blocks.push({
      x: L.text.x,
      y: y,
      lines: lines,
      size: size,
      weight: weight,
      color: color,
      lineH: L.text.lineH
    });
    y += lines.length * L.text.lineH;
  }

  add(copy.privacyUpdated, th.font.micro, '400', th.color.textSoft, 0);
  add(copy.privacyIntro, th.font.guideBody, '400', th.color.text, 8 * s);
  for (var i = 0; i < copy.privacySections.length; i++) {
    var sec = copy.privacySections[i];
    add(sec.title, th.font.guideBody, '700', th.color.text, L.text.sectionGap);
    add(sec.body, th.font.guideBody, '400', th.color.textSoft, L.text.titleGap);
  }
  y += L.text.endPad;

  this.blocks = blocks;
  this.contentH = y;
  this.maxScroll = Math.max(0, y - L.view.h);
  if (this.scroll > this.maxScroll) this.scroll = this.maxScroll;
};

PrivacyScene.prototype._renderScrollbar = function (r, L) {
  if (this.maxScroll <= 0) return;
  var th = this.app.theme;
  var s = this.app.layout.s;
  var track = L.scroll;
  var thumbH = Math.max(24 * s, track.h * track.h / this.contentH);
  var travel = track.h - thumbH;
  var ratio = this.maxScroll ? this.scroll / this.maxScroll : 0;
  var thumbY = track.y + travel * ratio;

  r.roundRect(track.x, track.y, track.w, track.h, track.w / 2, th.color.bgSunken);
  r.roundRect(track.x, thumbY, track.w, thumbH, track.w / 2,
    draw.alpha(th.color.textSoft, 0.35));
};

PrivacyScene.prototype.onTouchStart = function (x, y) {
  var L = this.L;
  this.dragging = !!(L && this.maxScroll > 0 && hit.inRect(x, y, L.card));
};

PrivacyScene.prototype.onTouchMove = function (x, y, dx, dy) {
  if (!this.dragging) return;
  this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll - dy));
};

PrivacyScene.prototype.onTouchEnd = function (x, y, isTap) {
  this.dragging = false;
  if (!isTap) return;
  var L = this.L || this.app.layout.privacy();
  if (hit.inCircleLoose(x, y, L.back, 4)) {
    this.app.sm.pop();
  }
};

PrivacyScene.prototype.onTouchCancel = function () {
  this.dragging = false;
};

module.exports = PrivacyScene;
