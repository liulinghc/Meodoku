/**
 * 好友排行页。
 *
 * 主域负责：授权、隐私说明、上传/删除成绩、页头与标签；
 * 开放数据域负责：读取好友托管数据、排序、把列表画进 sharedCanvas。
 * 默认关闭；没有授权或没有网络时只显示说明/错误，不影响其它玩法。
 */
var draw = require('../draw');
var copy = require('../../data/copy');
var config = require('../../data/config');
var hit = require('../hit');
var uiKit = require('../widgets/ui-kit');

function LeaderboardScene(app) {
  this.app = app;
  this.L = null;
  this.mode = 'checking';
  this.board = 'daily';
  this.busy = false;
  this.settingsOpen = false;
  this.shared = null;
  this.dragging = false;
}

LeaderboardScene.prototype.enter = function (params) {
  var p = params || {};
  this.mode = 'checking';
  this.board = 'daily';
  if (p.source === 'endless') {
    this.board = p.mode === 'casual' ? 'endlessCasual' : 'endlessTimed';
  }
  this.busy = false;
  this.settingsOpen = false;
  this.shared = null;
  this.dragging = false;
  this._check();
};

LeaderboardScene.prototype._check = function () {
  var app = this.app;
  var self = this;

  // 上次关闭时删除失败：进入排行页先补删，再决定显示哪种状态
  app.leaderboard.retryPending();

  if (!app.leaderboard.supported()) {
    this.mode = 'unsupported';
    return;
  }

  app.leaderboard.authState(function (state) {
    if (app.sm.top() !== self) return;
    if (app.leaderboard.optIn()) {
      // 曾开启但微信侧授权被清空时，同样引导去设置重新允许
      self.mode = (state === 'denied' || state === 'undetermined') ? 'denied' : 'ready';
    } else {
      self.mode = state === 'denied' ? 'denied' : 'intro';
    }
    if (self.mode === 'ready') self._startView(true);
  });
};

/** 主域 → 开放数据域的视图配置；颜色/字号/几何全部来自 theme/layout */
LeaderboardScene.prototype._config = function (L) {
  var app = this.app;
  var th = app.theme;
  var row = L.row;
  return {
    w: L.list.w,
    h: L.list.h,
    dpr: app.env.dpr,
    board: this.board,
    today: app.daily.todayKey(),
    selfEnabled: true,
    keys: {
      daily: config.LEADERBOARD_KEY_DAILY,
      main: config.LEADERBOARD_KEY_MAIN,
      endlessTimed: config.LEADERBOARD_KEY_ENDLESS_TIMED,
      endlessCasual: config.LEADERBOARD_KEY_ENDLESS_CASUAL
    },
    topN: config.LEADERBOARD_TOP_N,
    rowH: row.rowH,
    pad: row.pad,
    topPad: row.topPad,
    gap: row.gap,
    rankW: row.rankW,
    rankCX: row.rankCX,
    rankR: row.rankR,
    avatarSize: row.avatarSize,
    rowRadius: row.rowRadius,
    selfGap: row.selfGap,
    fonts: {
      title: th.font.banner,
      body: th.font.body,
      small: th.font.small,
      micro: th.font.micro
    },
    colors: {
      text: th.color.text,
      textSoft: th.color.textSoft,
      border: th.color.border,
      brand: th.color.brand,
      brandSoft: th.color.brandSoft,
      cta: th.color.cta,
      conflict: th.color.conflict,
      selfBg: th.color.brandSoft,
      avatarBg: th.color.surfaceWarm,
      avatarText: th.color.textSoft,
      rankGold: th.color.rankGold,
      rankSilver: th.color.rankSilver,
      rankBronze: th.color.rankBronze,
      rankText: th.color.rankText
    },
    copy: {
      rankMe: copy.rankMe,
      rankNoDaily: copy.rankNoDaily,
      rankNoMain: copy.rankNoMain,
      rankNoEndless: copy.rankNoEndless,
      rankDailyScore: copy.rankDailyScore,
      rankMainScore: copy.rankMainScore,
      rankEndlessScore: copy.rankEndlessScore,
      rankLoading: copy.rankLoading,
      rankEmpty: copy.rankEmpty,
      rankEmptySub: copy.rankEmptySub,
      rankError: copy.rankError,
      rankErrorSub: copy.rankErrorSub,
      rankAuthError: copy.rankAuthError,
      rankAuthErrorSub: copy.rankAuthErrorSub
    }
  };
};

LeaderboardScene.prototype._postView = function () {
  var app = this.app;
  var L = app.layout.leaderboard();
  this.L = L;
  this.shared = app.leaderboard.prepareCanvas(L.list.w, L.list.h, app.env.dpr);
  app.leaderboard.post({
    type: 'view',
    board: this.board,
    config: this._config(L)
  });
};

LeaderboardScene.prototype._startView = function (refetch) {
  var app = this.app;
  var self = this;
  this._postView();
  if (!refetch) return;
  app.leaderboard.post({ type: 'refresh' });
  // 未上传过的最新成绩先补传，再刷新一次；失败则保留当前列表
  if (app.leaderboard.enabled()) {
    app.leaderboard.syncAll(function (ok) {
      if (ok && app.sm.top() === self) {
        app.leaderboard.post({ type: 'refresh' });
      }
    });
  }
};

LeaderboardScene.prototype._switchBoard = function (board) {
  if (this.board === board) return;
  this.board = board;
  this._postView();
  this.app.audio.play('tap');
};

LeaderboardScene.prototype._refresh = function () {
  var app = this.app;
  var self = this;
  if (this.busy) return;
  app.leaderboard.network(function (type) {
    if (app.sm.top() !== self) return;
    if (type === 'none') {
      app.toast.show(copy.rankOffline);
      return;
    }
    app.leaderboard.authState(function (state) {
      if (app.sm.top() !== self) return;
      // 页面停留期间权限被系统收回：切回可操作的拒权说明，而不是只留错误列表
      if (state === 'denied' || state === 'undetermined') {
        self.mode = 'denied';
        return;
      }
      // 重新下发视图：页面停留跨过零点时，今日榜的日期与成绩过滤一起更新
      self._postView();
      app.leaderboard.post({ type: 'refresh' });
    });
  });
};

LeaderboardScene.prototype._enable = function () {
  var app = this.app;
  var self = this;
  if (this.busy) return;
  this.busy = true;

  app.leaderboard.network(function (type) {
    if (app.sm.top() !== self) return;
    if (type === 'none') {
      self.busy = false;
      app.toast.show(copy.rankOffline);
      return;
    }
    app.leaderboard.authState(function (state) {
      if (app.sm.top() !== self) return;
      if (state === 'granted') {
        self._enableNow();
        return;
      }
      if (state === 'denied') {
        self.busy = false;
        self.mode = 'denied';
        return;
      }
      app.leaderboard.authorize(function (res) {
        if (app.sm.top() !== self) return;
        if (res === 'granted') self._enableNow();
        else {
          self.busy = false;
          self.mode = 'denied';
        }
      });
    });
  });
};

LeaderboardScene.prototype._enableNow = function () {
  var app = this.app;
  this.busy = false;
  app.leaderboard.enable();
  this.mode = 'ready';
  app.toast.show(copy.rankEnabled);
  this._startView(true);
};

LeaderboardScene.prototype._openSetting = function () {
  var app = this.app;
  var self = this;
  if (this.busy) return;
  this.busy = true;
  app.leaderboard.openSetting(function (state) {
    if (app.sm.top() !== self) return;
    if (state === 'granted') {
      if (!app.leaderboard.optIn()) self._enableNow();
      else {
        self.busy = false;
        self.mode = 'ready';
        self._startView(true);
      }
      return;
    }
    self.busy = false;
    self.mode = 'denied';
  });
};

LeaderboardScene.prototype._openSettingsPanel = function () {
  this.settingsOpen = true;
};

LeaderboardScene.prototype._askDisable = function () {
  var app = this.app;
  var self = this;
  app.sm.push('confirm', {
    title: copy.rankDeleteConfirmTitle,
    body1: copy.rankDeleteConfirmBody1,
    body2: copy.rankDeleteConfirmBody2,
    cancelText: copy.rankDeleteConfirmCancel,
    okText: copy.rankDeleteConfirmOk,
    onOk: function () { self._disable(); }
  });
};

LeaderboardScene.prototype._disable = function () {
  var app = this.app;
  var self = this;
  this.settingsOpen = false;
  app.leaderboard.disable(function (ok) {
    if (app.sm.top() !== self) return;
    app.leaderboard.post({ type: 'reset' });
    self.shared = null;
    self.mode = 'intro';
    app.toast.show(ok ? copy.rankRemoved : copy.rankActionFail);
  });
};

LeaderboardScene.prototype.render = function (r) {
  var app = this.app;
  var th = app.theme;
  var L = app.layout.leaderboard();
  this.L = L;

  r.fill(th.color.bg);
  this._renderTop(r, L);

  if (this.mode === 'checking') {
    uiKit.card(r, { x: L.intro.x, y: L.intro.y, w: L.intro.w, h: L.intro.h }, th);
    r.text(copy.rankLoading, r.w / 2, L.intro.y + L.intro.h / 2, {
      size: th.font.body, color: th.color.textSoft, align: 'center'
    });
    return;
  }
  if (this.mode === 'intro') {
    this._renderIntro(r, L);
    return;
  }
  if (this.mode === 'denied') {
    this._renderDenied(r, L);
    return;
  }
  if (this.mode === 'unsupported') {
    this._renderUnsupported(r, L);
    return;
  }

  this._renderReady(r, L);
  if (this.settingsOpen) this._renderSettings(r, L);

  r.ctx.globalAlpha = 1;
};

LeaderboardScene.prototype._renderTop = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;

  draw.iconCircle(r, L.back.cx, L.back.cy, L.back.r, th.color.card,
    draw.iconBack, 20 * s, th.color.text);
  r.text(copy.rankTitle, r.w / 2, L.titleY, {
    size: th.font.pageTitle,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });

  if (this.mode === 'ready') {
    draw.iconCircle(r, L.refresh.cx, L.refresh.cy, L.refresh.r, th.color.card,
      draw.iconRestart, 19 * s, th.color.text);
  }
};

LeaderboardScene.prototype._renderIntro = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var c = L.intro;

  uiKit.card(r, { x: c.x, y: c.y, w: c.w, h: c.h }, th);
  uiKit.iconTray(r, c.icon.cx, c.icon.cy, c.icon.r, th.color.brand,
    draw.iconTrophy, 30 * s, th.color.cta);

  r.text(copy.rankIntroTitle, r.w / 2, c.titleY, {
    size: th.font.banner,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });

  var lines = [copy.rankIntro1, copy.rankIntro2, copy.rankIntro3,
    copy.rankIntro4, copy.rankIntro5];
  for (var i = 0; i < lines.length; i++) {
    r.text(lines[i], c.lineX, c.lineY + i * c.lineH, {
      size: th.font.small,
      color: th.color.textSoft,
      maxWidth: c.lineW
    });
  }

  r.text(copy.rankPrivacyNote, c.lineX + c.lineW / 2, c.noteY, {
    size: th.font.micro,
    color: th.color.textSoft,
    align: 'center',
    maxWidth: c.lineW
  });

  uiKit.button(r, c.cta, this.busy ? copy.rankEnabling : copy.rankEnable, th, {
    disabled: this.busy,
    size: th.font.body
  });
  r.text(copy.rankBack, c.link.x + c.link.w / 2, c.link.y + c.link.h / 2, {
    size: th.font.small,
    color: th.color.textSoft,
    align: 'center'
  });
};

LeaderboardScene.prototype._renderDenied = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var c = L.intro;

  uiKit.card(r, { x: c.x, y: c.y, w: c.w, h: c.h }, th);
  uiKit.iconTray(r, c.icon.cx, c.icon.cy, c.icon.r, th.color.cta,
    draw.iconShield, 28 * s, th.color.cta);

  r.text(copy.rankDeniedTitle, r.w / 2, c.titleY, {
    size: th.font.banner,
    weight: '800',
    color: th.color.text,
    align: 'center'
  });
  r.text(copy.rankDeniedBody1, c.lineX, c.lineY, {
    size: th.font.small,
    color: th.color.textSoft,
    maxWidth: c.lineW
  });
  r.text(copy.rankDeniedBody2, c.lineX, c.lineY + c.lineH, {
    size: th.font.small,
    color: th.color.textSoft,
    maxWidth: c.lineW
  });

  uiKit.button(r, c.cta, copy.rankOpenSetting, th, {
    disabled: this.busy,
    size: th.font.body
  });

  var link = app.leaderboard.optIn() ? copy.rankDisable : copy.rankBack;
  r.text(link, c.link.x + c.link.w / 2, c.link.y + c.link.h / 2, {
    size: th.font.small,
    color: th.color.textSoft,
    align: 'center'
  });
};

LeaderboardScene.prototype._renderUnsupported = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var c = L.intro;

  uiKit.card(r, { x: c.x, y: c.y, w: c.w, h: c.h }, th);
  uiKit.iconTray(r, c.icon.cx, c.icon.cy, c.icon.r, th.color.bgSunken,
    draw.iconShield, 28 * s, th.color.textSoft);

  r.text(copy.rankUnsupportedTitle, r.w / 2, c.titleY, {
    size: th.font.body,
    weight: '700',
    color: th.color.text,
    align: 'center',
    maxWidth: c.w - 40 * s
  });
  r.text(copy.rankUnsupportedBody, r.w / 2, c.lineY, {
    size: th.font.small,
    color: th.color.textSoft,
    align: 'center',
    maxWidth: c.lineW
  });
  uiKit.button(r, c.cta, copy.rankBack, th, { size: th.font.body });
};

LeaderboardScene.prototype._renderReady = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;

  // 标签：选中品牌色，未选中奶油底
  var tabs = [
    { rect: L.tabs.daily, key: 'daily', label: copy.rankTabDaily },
    { rect: L.tabs.main, key: 'main', label: copy.rankTabMain },
    { rect: L.tabs.endlessTimed, key: 'endlessTimed', label: copy.rankTabEndlessTimed },
    { rect: L.tabs.endlessCasual, key: 'endlessCasual', label: copy.rankTabEndlessCasual }
  ];
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    var on = this.board === t.key;
    r.roundRect(t.rect.x, t.rect.y, t.rect.w, t.rect.h, t.rect.h / 2,
      on ? th.color.brand : th.color.surfaceWarm);
    if (!on) {
      r.strokeRoundRect(t.rect.x, t.rect.y, t.rect.w, t.rect.h, t.rect.h / 2,
        th.color.border, 1);
    }
    r.text(t.label, t.rect.x + t.rect.w / 2, t.rect.y + t.rect.h / 2 + 0.5, {
      size: th.font.small,
      weight: '700',
      color: on ? th.color.textOnColor : th.color.textSoft,
      align: 'center'
    });
  }

  uiKit.card(r, L.card, th);

  if (this.shared) {
    r.ctx.drawImage(this.shared, L.list.x, L.list.y, L.list.w, L.list.h);
  }

  var bottom = L.bottom;
  r.text(copy.rankNote, bottom.noteX, bottom.noteY, {
    size: th.font.micro,
    color: th.color.textSoft
  });

  var st = bottom.settings;
  r.roundRect(st.x, st.y, st.w, st.h, st.h / 2, th.color.brandSoft);
  r.text(copy.rankSettings, st.x + st.w / 2, st.y + st.h / 2 + 0.5, {
    size: th.font.micro,
    weight: '700',
    color: th.color.bandDeep,
    align: 'center'
  });
  r.ctx.globalAlpha = 1;
};

LeaderboardScene.prototype._renderSettings = function (r, L) {
  var app = this.app;
  var th = app.theme;
  var s = app.layout.s;
  var S = app.layout.rankSheet();
  this.sheet = S;

  r.fill(th.color.mask);
  uiKit.card(r, S.sheet, th, { radius: S.sheet.r });

  r.text(copy.rankSettingsTitle, S.sheet.x + 20 * s, S.titleY, {
    size: th.font.banner,
    weight: '800',
    color: th.color.text
  });
  r.text(copy.rankSettingsSub, S.sheet.x + 20 * s, S.subY, {
    size: th.font.micro,
    color: th.color.textSoft
  });

  var toggleRow = S.rows[0];
  var deleteRow = S.rows[1];

  r.text(copy.rankToggleLabel, toggleRow.labelX, toggleRow.labelY, {
    size: th.font.body,
    weight: '700',
    color: th.color.text
  });
  r.text(copy.rankToggleSub, toggleRow.labelX, toggleRow.subY, {
    size: th.font.micro,
    color: th.color.textSoft,
    maxWidth: toggleRow.toggle.x - toggleRow.labelX - 10 * s
  });
  uiKit.toggle(r, toggleRow.toggle, true, th);

  r.text(copy.rankDeleteLabel, deleteRow.labelX, deleteRow.labelY, {
    size: th.font.body,
    weight: '700',
    color: th.color.conflict
  });
  r.text(copy.rankDeleteSub, deleteRow.labelX, deleteRow.subY, {
    size: th.font.micro,
    color: th.color.textSoft,
    maxWidth: deleteRow.w - 80 * s
  });

  uiKit.button(r, S.done, copy.rankSheetDone, th, { style: 'soft', size: th.font.body });
  r.ctx.globalAlpha = 1;
};

LeaderboardScene.prototype.onTouchStart = function (x, y) {
  var L = this.L;
  if (!L || this.mode !== 'ready' || this.settingsOpen) return;
  this.dragging = hit.inRect(x, y, L.list);
};

LeaderboardScene.prototype.onTouchMove = function (x, y, dx, dy) {
  if (!this.dragging) return;
  this.app.leaderboard.post({ type: 'scroll', dy: dy });
};

LeaderboardScene.prototype.onTouchCancel = function () {
  this.dragging = false;
};

LeaderboardScene.prototype.onTouchEnd = function (x, y, isTap) {
  this.dragging = false;
  if (!isTap) return;
  var app = this.app;
  var L = this.L || app.layout.leaderboard();

  if (this.settingsOpen) {
    var S = this.sheet || app.layout.rankSheet();
    this.sheet = S;
    if (hit.inRect(x, y, S.done)) {
      this.settingsOpen = false;
      return;
    }
    if (hit.inRect(x, y, S.rows[0]) || hit.inRect(x, y, S.rows[1])) {
      this._askDisable();
      return;
    }
    if (!hit.inRect(x, y, S.sheet)) this.settingsOpen = false;
    return;
  }

  if (hit.inCircleLoose(x, y, L.back, 4)) {
    app.sm.pop();
    return;
  }

  if (this.mode === 'intro') {
    if (hit.inRect(x, y, L.intro.cta)) {
      this._enable();
      return;
    }
    if (hit.inRect(x, y, L.intro.link)) app.sm.pop();
    return;
  }

  if (this.mode === 'denied') {
    if (hit.inRect(x, y, L.intro.cta)) {
      this._openSetting();
      return;
    }
    if (hit.inRect(x, y, L.intro.link)) {
      if (app.leaderboard.optIn()) this._askDisable();
      else app.sm.pop();
    }
    return;
  }

  if (this.mode === 'unsupported') {
    if (hit.inRect(x, y, L.intro.cta) || hit.inRect(x, y, L.intro.link)) {
      app.sm.pop();
    }
    return;
  }

  if (this.mode !== 'ready') return;

  if (hit.inCircleLoose(x, y, L.refresh, 4)) {
    this._refresh();
    return;
  }
  if (hit.inRect(x, y, L.tabs.daily)) {
    this._switchBoard('daily');
    return;
  }
  if (hit.inRect(x, y, L.tabs.main)) {
    this._switchBoard('main');
    return;
  }
  if (hit.inRect(x, y, L.tabs.endlessTimed)) {
    this._switchBoard('endlessTimed');
    return;
  }
  if (hit.inRect(x, y, L.tabs.endlessCasual)) {
    this._switchBoard('endlessCasual');
    return;
  }
  if (hit.inRect(x, y, L.bottom.settings)) {
    this._openSettingsPanel();
    return;
  }
};

module.exports = LeaderboardScene;
