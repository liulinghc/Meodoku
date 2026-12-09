/**
 * 场景栈。只有栈顶接收输入与更新；下层保留在栈里但不渲染。
 * 进/出场景时通知 app.transition 播一次淡入；每次按下通知 app.touchFx 画水波。
 */
var logger = require('./logger');

function SceneManager(app) {
  this.app = app;
  this.factories = {};
  this.stack = [];
}

SceneManager.prototype.register = function (name, factory) {
  this.factories[name] = factory;
};

SceneManager.prototype.top = function () {
  return this.stack.length ? this.stack[this.stack.length - 1] : null;
};

SceneManager.prototype.push = function (name, params) {
  var factory = this.factories[name];
  if (!factory) { logger.error('未知场景: ' + name); return null; }
  var prev = this.top();
  if (prev && prev.pause) prev.pause();
  var scene = factory(this.app);
  scene.sceneName = name;
  this.stack.push(scene);
  if (scene.enter) scene.enter(params || {});
  if (this.app.transition) this.app.transition.start();
  return scene;
};

SceneManager.prototype.pop = function () {
  if (this.stack.length <= 1) return;
  var scene = this.stack.pop();
  if (scene && scene.exit) scene.exit();
  var top = this.top();
  if (top && top.resume) top.resume();
  if (this.app.transition) this.app.transition.start();
};

SceneManager.prototype.replace = function (name, params) {
  if (this.stack.length) {
    var scene = this.stack.pop();
    if (scene && scene.exit) scene.exit();
  }
  return this.push(name, params);
};

SceneManager.prototype.update = function (dt) {
  // 到账弹窗是模态反馈：暂停下层场景更新，避免对局计时在弹窗期间继续走
  if (this.app.adGain && this.app.adGain.active()) return;
  var top = this.top();
  if (top && top.update) top.update(dt);
};

SceneManager.prototype.render = function (r) {
  var top = this.top();
  if (top && top.render) top.render(r);
};

SceneManager.prototype.onTouchStart = function (x, y) {
  if (this.app.touchFx) this.app.touchFx.start(x, y);
  // 到账弹窗是最上层：吞掉本场景的按下与拖动，避免棋盘/按钮在弹窗下响应
  if (this.app.adGain && this.app.adGain.active()) return;
  var top = this.top();
  if (top && top.onTouchStart) top.onTouchStart(x, y);
};

SceneManager.prototype.onTouchMove = function (x, y, dx, dy) {
  if (this.app.adGain && this.app.adGain.active()) return;
  var top = this.top();
  if (top && top.onTouchMove) top.onTouchMove(x, y, dx, dy);
};

SceneManager.prototype.onTouchEnd = function (x, y, isTap) {
  if (this.app.adGain && this.app.adGain.active()) {
    if (isTap) {
      this.app.adGain.dismiss();
      if (this.app.audio) this.app.audio.play('tap');
    }
    return;
  }
  var top = this.top();
  // 对局页按落子/打叉/冲突播放专门音效，避免再叠一层通用 tap。
  if (isTap && top && top.sceneName !== 'game' && top.sceneName !== 'endless-game' &&
    this.app.audio) {
    this.app.audio.play('tap');
  }
  if (top && top.onTouchEnd) top.onTouchEnd(x, y, isTap);
};

SceneManager.prototype.onTouchCancel = function () {
  if (this.app.adGain && this.app.adGain.active()) return;
  var top = this.top();
  if (top && top.onTouchCancel) top.onTouchCancel();
};

/** 切后台：自顶向下通知各场景落盘（对局需要保存续玩盘面） */
SceneManager.prototype.onHide = function () {
  for (var i = this.stack.length - 1; i >= 0; i--) {
    var s = this.stack[i];
    if (s && s.onHide) s.onHide();
  }
};

/** 回前台：自顶向下通知（无尽对局需要暂停并等待玩家点按继续） */
SceneManager.prototype.onShow = function () {
  for (var i = this.stack.length - 1; i >= 0; i--) {
    var s = this.stack[i];
    if (s && s.onShow) s.onShow();
  }
};

module.exports = SceneManager;
