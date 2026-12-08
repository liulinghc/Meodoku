/**
 * 游戏圈平台封装。所有 wx.createPageManager 与 PageManager 调用集中在这里。
 *
 * 能力边界：
 * - 只打开开发者后台已发布的游戏圈内容（openlink 由调用方原样传入）；
 * - 基础库 3.6.7 起才有 createPageManager；缺失时由入口隐藏；
 * - 不读取帖子、评论、点赞，不写入任何托管数据，不发奖励；
 * - 不预加载、不自动打开，只在用户点击入口时由业务层调用。
 */
var logger = require('../core/logger');

function supported() {
  return typeof wx !== 'undefined' && typeof wx.createPageManager === 'function';
}

function create() {
  if (!supported()) return null;
  try {
    return wx.createPageManager() || null;
  } catch (e) {
    logger.warn('创建游戏圈页面失败: ' + e.message);
    return null;
  }
}

/**
 * 加载 openlink。官方 load 返回 Promise；这里用 then 的双回调兼容旧实现，
 * 避免依赖 .catch 的链式返回，也防止异步错误漏到业务层。
 * cb(ok, result)，只回调一次。
 */
function load(pageManager, openlink, cb) {
  cb = cb || function () {};
  if (!pageManager || typeof pageManager.load !== 'function') {
    cb(false, 'unsupported');
    return false;
  }

  var settled = false;
  function finish(ok, value) {
    if (settled) return;
    settled = true;
    cb(ok, value);
  }

  try {
    var promise = pageManager.load({ openlink: openlink });
    if (!promise || typeof promise.then !== 'function') {
      finish(false, 'unsupported');
      return false;
    }
    promise.then(
      function (res) { finish(true, res); },
      function (err) {
        logger.warn('游戏圈页面加载失败: ' + ((err && err.errMsg) || 'unknown'));
        finish(false, err);
      }
    );
    return true;
  } catch (e) {
    logger.warn('游戏圈页面加载异常: ' + e.message);
    finish(false, e);
    return false;
  }
}

function show(pageManager) {
  if (!pageManager || typeof pageManager.show !== 'function') return false;
  try {
    pageManager.show();
    return true;
  } catch (e) {
    logger.warn('游戏圈页面显示失败: ' + e.message);
    return false;
  }
}

module.exports = {
  supported: supported,
  create: create,
  load: load,
  show: show
};
