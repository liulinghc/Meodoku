/**
 * 开放数据域入口。
 *
 * 主域只负责：申请好友权限、上传/删除托管数据、设置 sharedCanvas 尺寸、
 * 通过 postMessage 下发视图配置与刷新/滚动指令。
 * 本域只负责：拉取好友托管数据、按榜单规则排序、把列表画到 sharedCanvas。
 * 开放数据域不能向主域回传消息，也不读写主域存档；所有数据只在本次会话内缓存。
 */
var core = require('./rank-core');
var render = require('./render');

var state = {
  config: null,
  board: 'daily',
  today: '',
  selfEnabled: true,
  status: 'idle',
  friends: null,
  selfKV: null,
  selfInfo: null,
  rows: [],
  total: 0,
  scroll: 0,
  seq: 0
};

function normalizeBoard(board) {
  if (board === 'main' || board === 'endlessTimed' || board === 'endlessCasual') {
    return board;
  }
  return 'daily';
}

function sharedCanvas() {
  if (typeof wx === 'undefined' || typeof wx.getSharedCanvas !== 'function') return null;
  try { return wx.getSharedCanvas(); } catch (e) { return null; }
}

function draw() {
  var canvas = sharedCanvas();
  if (!canvas || !state.config) return;
  render.draw(canvas, state, draw);
}

function contentHeight() {
  if (!state.config || !state.rows.length) return 0;
  var h = state.config.topPad;
  for (var i = 0; i < state.rows.length; i++) {
    h += state.config.rowH;
    if (state.rows[i].gap) h += state.config.selfGap;
  }
  return h;
}

function clampScroll() {
  if (!state.config) return;
  var max = Math.max(0, contentHeight() - state.config.h);
  if (state.scroll > max) state.scroll = max;
  if (state.scroll < 0) state.scroll = 0;
}

function recompute() {
  if (!state.config) return;
  var ranking = core.buildRanking(
    state.friends || [],
    state.selfKV,
    state.selfInfo,
    state.today,
    state.board,
    state.config.topN,
    state.selfEnabled
  );
  state.rows = ranking.rows;
  state.total = ranking.total;
  state.status = 'ready';
  clampScroll();
}

function isAuthError(err) {
  var msg = String((err && (err.errMsg || err.error)) || '').toLowerCase();
  return msg.indexOf('auth') !== -1 || msg.indexOf('permission') !== -1 ||
    msg.indexOf('scope') !== -1 || msg.indexOf('deny') !== -1 ||
    msg.indexOf('拒绝') !== -1 || msg.indexOf('未授权') !== -1;
}

/**
 * 拉取好友 + 自己的托管数据。好友列表是主体；自己的数据与昵称头像
 * 单独拉取，任一失败都不影响好友列表继续展示。
 */
function fetchAll() {
  if (!state.config) return;
  if (typeof wx === 'undefined' || typeof wx.getFriendCloudStorage !== 'function') {
    state.status = 'error';
    draw();
    return;
  }

  var seq = state.seq + 1;
  state.seq = seq;
  state.status = 'loading';
  state.scroll = 0;
  draw();

  var keyList = [
    state.config.keys.daily,
    state.config.keys.main,
    state.config.keys.endlessTimed,
    state.config.keys.endlessCasual
  ];

  function alive() { return seq === state.seq; }

  // 好友、自己的成绩、自己的昵称头像三路并发，任一先到都可以先画；
  // 后续到达再整体重算，不能只重算第一次，否则自己的成绩可能一直缺失
  function finishSelf() {
    if (!alive() || !state.friends) return;
    recompute();
    draw();
  }

  wx.getFriendCloudStorage({
    keyList: keyList,
    success: function (res) {
      if (!alive()) return;
      state.friends = (res && res.data) || [];
      recompute();
      draw();
    },
    fail: function (err) {
      if (!alive()) return;
      state.friends = null;
      state.status = isAuthError(err) ? 'auth' : 'error';
      draw();
    }
  });

  if (typeof wx.getUserCloudStorage === 'function') {
    wx.getUserCloudStorage({
      keyList: keyList,
      success: function (res) {
        if (!alive()) return;
        state.selfKV = res || null;
        finishSelf();
      },
      fail: function () { finishSelf(); }
    });
  }

  if (typeof wx.getUserInfo === 'function') {
    wx.getUserInfo({
      openIdList: ['selfOpenId'],
      lang: 'zh_CN',
      success: function (res) {
        if (!alive()) return;
        var list = res && res.data;
        if (list && list.length) state.selfInfo = list[0];
        finishSelf();
      },
      fail: function () { finishSelf(); }
    });
  }
}

function applyView(config, board) {
  var prevBoard = state.board;
  state.config = config;
  state.board = normalizeBoard(board);
  state.today = config.today || '';
  state.selfEnabled = !!config.selfEnabled;
  if (prevBoard !== state.board) state.scroll = 0;
  // 只有好友数据真正到手才重算；拉取失败后切标签不能把错误态盖成“只有我”
  if (state.friends) recompute();
  else if (!state.status || state.status === 'idle') state.status = 'loading';
  draw();
}

if (typeof wx !== 'undefined' && typeof wx.onMessage === 'function') {
  wx.onMessage(function (msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'view') {
      if (!msg.config) return;
      applyView(msg.config, msg.board);
      return;
    }
    if (msg.type === 'refresh') {
      fetchAll();
      return;
    }
    if (msg.type === 'scroll') {
      if (!state.config) return;
      state.scroll += msg.dy || 0;
      clampScroll();
      draw();
      return;
    }
    if (msg.type === 'reset') {
      state.friends = null;
      state.selfKV = null;
      state.selfInfo = null;
      state.rows = [];
      state.total = 0;
      state.scroll = 0;
      state.status = 'loading';
      draw();
    }
  });
}

module.exports = {
  state: state,
  recompute: recompute,
  fetchAll: fetchAll,
  draw: draw
};
