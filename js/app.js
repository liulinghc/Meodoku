/**
 * 应用装配：环境 → 布局/主题 → 渲染器 → 存档 → 服务 → 场景栈 → 主循环。
 * 所有全局单例挂在这里，界面通过 app 取用，禁止模块级可变状态。
 */
var envMod = require('./platform/env');
var Layout = require('./ui/layout');
var theme = require('./data/theme');
var Renderer = require('./ui/renderer');
var Input = require('./platform/input');
var SceneManager = require('./core/scene-manager');
var Ticker = require('./core/ticker');
var lifecycle = require('./platform/lifecycle');
var Audio = require('./platform/audio');
var screen = require('./platform/screen');
var clock = require('./core/clock');
var logger = require('./core/logger');

var Save = require('./services/save');
var Progress = require('./services/progress');
var Daily = require('./services/daily');
var Signin = require('./services/signin');
var Collection = require('./services/collection');
var Achievements = require('./services/achievements');
var Shop = require('./services/shop');
var Endless = require('./services/endless');
var Leaderboard = require('./services/leaderboard');
var GameClub = require('./services/game-club');
var AdReward = require('./services/ad-reward');
var settings = require('./services/settings');

var Toast = require('./ui/widgets/toast');
var TouchFx = require('./ui/widgets/touch-fx');
var AdGain = require('./ui/widgets/ad-gain');
var Transition = require('./ui/transition');
var Share = require('./ui/share');
var catArt = require('./ui/cat-art');

var HomeScene = require('./ui/screens/home');
var GuideScene = require('./ui/screens/guide');
var LevelmapScene = require('./ui/screens/levelmap');
var GameScene = require('./ui/screens/game');
var ResultScene = require('./ui/screens/result');
var DailyScene = require('./ui/screens/daily');
var CheckinScene = require('./ui/screens/checkin');
var AlbumScene = require('./ui/screens/album');
var AchievementsScene = require('./ui/screens/achievements');
var ShopScene = require('./ui/screens/shop');
var EndlessScene = require('./ui/screens/endless');
var EndlessGameScene = require('./ui/screens/endless-game');
var EndlessResultScene = require('./ui/screens/endless-result');
var SettingsScene = require('./ui/screens/settings');
var PrivacyScene = require('./ui/screens/privacy');
var LeaderboardScene = require('./ui/screens/leaderboard');
var ConfirmScene = require('./ui/screens/confirm');
var ShareScene = require('./ui/screens/share');

function App() {
  this.env = envMod.read();
  this.layout = new Layout(this.env);
  this.theme = theme.scale(this.layout.s);

  var canvas = wx.createCanvas();
  var ctx = canvas.getContext('2d');
  this.renderer = new Renderer(canvas, ctx, this.env.width, this.env.height, this.env.dpr);

  this.save = new Save();
  this.save.load();
  this.audio = new Audio();
  this.screen = screen;
  this.progress = new Progress(this.save);
  this.collection = new Collection(this.progress);
  this.daily = new Daily(this.progress);
  this.signin = new Signin(this.progress, this.daily);
  this.achievements = new Achievements(this.progress, this.collection);
  this.shop = new Shop(this.progress);
  this.endless = new Endless(this.progress);
  this.leaderboard = new Leaderboard(this.progress, this.daily, this.endless);
  this.gameClub = new GameClub();
  this.adReward = new AdReward(this.progress, this.daily, this.signin);
  this.adReward.init();
  this.applySkin();
  this.applySettings();

  this.toast = new Toast(this);
  this.touchFx = new TouchFx(this);
  this.adGain = new AdGain(this);
  this.transition = new Transition(this);

  this.sm = new SceneManager(this);
  this.input = new Input(this.sm);
  this.share = new Share(this);
  this.ticker = null;
  this.frames = 0;

  this._register();
  this.daily.noteSeen();
  this.metaRefresh();
}

App.prototype._register = function () {
  this.sm.register('home', function (app) { return new HomeScene(app); });
  this.sm.register('guide', function (app) { return new GuideScene(app); });
  this.sm.register('levelmap', function (app) { return new LevelmapScene(app); });
  this.sm.register('game', function (app) { return new GameScene(app); });
  this.sm.register('result', function (app) { return new ResultScene(app); });
  this.sm.register('daily', function (app) { return new DailyScene(app); });
  this.sm.register('checkin', function (app) { return new CheckinScene(app); });
  this.sm.register('album', function (app) { return new AlbumScene(app); });
  this.sm.register('achievements', function (app) { return new AchievementsScene(app); });
  this.sm.register('shop', function (app) { return new ShopScene(app); });
  this.sm.register('endless', function (app) { return new EndlessScene(app); });
  this.sm.register('endless-game', function (app) { return new EndlessGameScene(app); });
  this.sm.register('endless-result', function (app) { return new EndlessResultScene(app); });
  this.sm.register('settings', function (app) { return new SettingsScene(app); });
  this.sm.register('privacy', function (app) { return new PrivacyScene(app); });
  this.sm.register('leaderboard', function (app) { return new LeaderboardScene(app); });
  this.sm.register('confirm', function (app) { return new ConfirmScene(app); });
  this.sm.register('share', function (app) { return new ShareScene(app); });
};

/** 设置变更后立即生效：音效开关 + 左手工具栏。 */
App.prototype.applySettings = function () {
  if (!this.audio) return;
  this.audio.setEnabled(settings.get(this.save, 'sound'));
  if (this.layout) this.layout.leftHand = !!settings.get(this.save, 'leftHand');
};

/** 降低动效开启时，装饰动画与场景转场直接走完成态。 */
App.prototype.motionOff = function () {
  return !!settings.get(this.save, 'reduceMotion');
};

/** 立即应用当前棋盘皮肤 */
App.prototype.applySkin = function () {
  this.theme.region = theme.palette(this.progress.currentSkin());
};

/**
 * 统一处理“进度变化后可能解锁的新内容”：
 * 猫 → 成就 → 再检查猫（图鉴数量成就可能触发成就猫）。
 */
App.prototype.metaRefresh = function () {
  var cats = this.collection.refresh();
  var achievements = this.achievements.check();
  cats = cats.concat(this.collection.refresh());
  achievements = achievements.concat(this.achievements.check());
  return { cats: cats, achievements: achievements };
};

App.prototype.start = function () {
  var self = this;

  this.input.bind();
  this.screen.keepOn();
  // 16 张包内贴图异步预热；未完成时绘制层回退程序化猫头，不阻塞启动
  catArt.preload();

  lifecycle.bind({
    onHide: function () {
      self.sm.onHide();
      self.audio.stopAll();
      self.save.flushHard();
    },
    onShow: function (options) {
      // 系统在切后台后可能重置常亮状态，回前台重新开启
      self.screen.keepOn();
      self.daily.noteSeen();
      self.metaRefresh();
      // 排行成绩补传 / 待删除重试；未开启时不做任何事
      self.leaderboard.onShow();
      // 广告加载失败后的冷却在回到前台时解除，但不自动预加载
      self.adReward.onShow();
      // 从分享卡进入 / 切回前台时，才按 query 路由到可达页面
      self.share.handleShow(options);
      // 无尽对局回前台先暂停，避免玩家没准备好时计时继续走
      self.sm.onShow();
    },
    onError: function (err) { logger.error(err); }
  });

  this.sm.push('home');
  if (!this.save.data.guideSeen) this.sm.push('guide');

  this.share.bindMenu();
  this.share.handleLaunch();

  this.ticker = new Ticker(function (dt) { self.frame(dt); });
  this.ticker.start();
  return this;
};

App.prototype.frame = function (dt) {
  this.frames++;
  this.sm.update(dt);
  this.toast.update(dt);
  this.touchFx.update(dt);
  this.adGain.update(dt);
  this.transition.update(dt);
  this.save.tick(clock.now());
  this.render();
};

App.prototype.render = function () {
  var r = this.renderer;
  r.begin();
  // 先铺底色：场景在转场时是半透明的，不能透出上一帧
  r.fill(this.theme.color.bg);

  var p = this.motionOff() ? 1 : this.transition.progress();
  if (p < 1) {
    var s = 0.985 + 0.015 * p;
    r.save();
    // 从 30% 透明度起步，避免切换瞬间整屏闪回奶油底
    r.ctx.globalAlpha = 0.3 + 0.7 * p;
    r.ctx.translate(r.w / 2, r.h / 2);
    r.ctx.scale(s, s);
    r.ctx.translate(-r.w / 2, -r.h / 2);
  }
  this.sm.render(r);
  if (p < 1) {
    r.ctx.globalAlpha = 1;
    r.restore();
  }

  // 到账弹窗盖在场景与转场之上，但让 toast 保持最上层
  this.adGain.render(r);
  this.touchFx.render(r);
  this.toast.render(r);
};

module.exports = App;
