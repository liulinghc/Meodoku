/**
 * 设置页：音效、降低动效、左手工具栏、玩法说明、隐私政策与关于。
 * 每个开关都写存档并立即生效，不保留悬空设置项。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var config = require('../../data/config');
var hit = require('../hit');
var format = require('../../core/format');
var settings = require('../../services/settings');
var uiKit = require('../widgets/ui-kit');

var ICONS = {
  sound: { draw: draw.iconSound, tint: 'brand' },
  reduceMotion: { draw: draw.iconMotion, tint: 'cta' },
  leftHand: { draw: draw.iconLeftHand, tint: 'success' }
};

function SettingsScene(app) {
  this.app = app;
  this.L = null;
}

SettingsScene.prototype.enter = function () {
  this.L = this.app.layout.settings();
};

SettingsScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var L = app.layout.settings();
  this.L = L;

  r.fill(th.color.bg);
  this._renderTop(r);
  this._renderPrefs(r);
  this._renderHelp(r);
  this._renderPrivacy(r);
  this._renderAbout(r);
};

SettingsScene.prototype._renderTop = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;

  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card,
    draw.iconBack, 20 * s, th.color.text);
  r.text(copy.settingsTitle, r.w / 2, L.topBar.y + L.topBar.h / 2, {
    size: th.font.pageTitle,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });
};

SettingsScene.prototype._renderPrefs = function (r) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var L = this.L;

  uiKit.card(r, L.card, th);
  r.text(copy.settingsPrefs, L.card.x + L.pad + 4 * s, L.headerY, {
    size: th.font.small,
    weight: '700',
    color: th.color.textSoft
  });

  for (var i = 0; i < L.rows.length; i++) {
    var row = L.rows[i];
    var def = ICONS[row.key];
    var on = !!settings.get(app.save, row.key);
    if (i > 0) {
      r.line(row.labelX, row.y, L.card.x + L.card.w - L.pad, row.y,
        th.color.border, 1);
    }
    uiKit.iconTray(r, row.icon.cx, row.icon.cy, row.icon.r,
      th.color[def.tint], def.draw, 16 * s, th.color[def.tint]);

    var label = row.key === 'sound' ? copy.settingsSound :
      (row.key === 'reduceMotion' ? copy.settingsMotion : copy.settingsLeftHand);
    var sub = row.key === 'sound' ? copy.settingsSoundSub :
      (row.key === 'reduceMotion' ? copy.settingsMotionSub : copy.settingsLeftHandSub);
    r.text(label, row.labelX, row.labelY, {
      size: th.font.body,
      weight: '700',
      color: th.color.text,
      maxWidth: row.toggle.x - row.labelX - 10 * s
    });
    r.text(sub, row.labelX, row.subY, {
      size: th.font.small,
      color: th.color.textSoft,
      maxWidth: row.toggle.x - row.labelX - 10 * s
    });

    uiKit.toggle(r, row.toggle, on, th);
  }
};

SettingsScene.prototype._renderLink = function (r, item, tint, icon, iconColor, label, sub) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var maxW = item.chevron.cx - item.labelX - 14 * s;

  uiKit.card(r, item, th);
  uiKit.iconTray(r, item.icon.cx, item.icon.cy, item.icon.r,
    tint, icon, 16 * s, iconColor);
  r.text(label, item.labelX, item.labelY, {
    size: th.font.body,
    weight: '700',
    color: th.color.text,
    maxWidth: maxW
  });
  r.text(sub, item.labelX, item.subY, {
    size: th.font.small,
    color: th.color.textSoft,
    maxWidth: maxW
  });
  r.text('›', item.chevron.cx, item.chevron.cy, {
    size: 22 * s,
    weight: '700',
    color: th.color.textSoft,
    align: 'center'
  });
};

SettingsScene.prototype._renderHelp = function (r) {
  var th = this.app.theme;
  this._renderLink(r, this.L.help, th.color.band, draw.iconBulb,
    th.color.bandDeep, copy.settingsHelp, copy.settingsHelpSub);
};

SettingsScene.prototype._renderPrivacy = function (r) {
  var th = this.app.theme;
  this._renderLink(r, this.L.privacy, th.color.success, draw.iconShield,
    th.color.success, copy.settingsPrivacy, copy.settingsPrivacySub);
};

SettingsScene.prototype._renderAbout = function (r) {
  var th = this.app.theme;
  var s = this.app.layout.s;
  var L = this.L;
  var a = L.about;

  uiKit.card(r, a, th, { fill: th.color.surfaceWarm, border: false });
  r.text(copy.settingsAbout, a.x + L.pad, a.titleY, {
    size: th.font.body,
    weight: '700',
    color: th.color.text
  });
  r.text(copy.settingsAboutLine1, a.x + L.pad, a.lineY, {
    size: th.font.small,
    color: th.color.textSoft
  });
  r.text(copy.settingsAboutLine2, a.x + L.pad, a.line2Y, {
    size: th.font.small,
    color: th.color.textSoft
  });

  r.text(format(copy.version, config.VERSION, config.STAGE), r.w / 2, L.footerY, {
    size: th.font.micro,
    color: th.color.textSoft,
    align: 'center'
  });
};

SettingsScene.prototype.onTouchEnd = function (x, y, isTap) {
  if (!isTap) return;
  var app = this.app;
  var L = this.L;
  if (!L) return;

  if (hit.inCircleLoose(x, y, L.back, 4)) {
    app.sm.pop();
    return;
  }

  for (var i = 0; i < L.rows.length; i++) {
    var row = L.rows[i];
    if (!hit.inRect(x, y, row)) continue;
    settings.toggle(app.save, row.key);
    app.applySettings();
    // 从静音切回有声时给一个即时试听；其它开关由通用点按音反馈。
    if (row.key === 'sound' && settings.get(app.save, 'sound')) {
      app.audio.play('tap');
    }
    return;
  }

  if (hit.inRect(x, y, L.help)) {
    app.sm.push('guide');
    return;
  }
  if (hit.inRect(x, y, L.privacy)) {
    app.sm.push('privacy');
  }
};

module.exports = SettingsScene;
