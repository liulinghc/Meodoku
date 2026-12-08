/**
 * 好友排行榜平台封装。所有 wx.* 只出现在这里。
 *
 * 能力边界：
 * - 主域只写/删微信托管数据（wx.setUserCloudStorage / removeUserCloudStorage）；
 * - 读取好友数据只能在开放数据域（openDataContext）内完成，主域不调用；
 * - 授权 scope.WxFriendInteraction 由主域在用户主动点击后申请；
 * - 任一 API 缺失时返回失败，不阻塞游戏主流程。
 */
var logger = require('../core/logger');

var SCOPE = 'scope.WxFriendInteraction';

function api(name) {
  return typeof wx !== 'undefined' && typeof wx[name] === 'function';
}

function context() {
  if (!api('getOpenDataContext')) return null;
  try {
    return wx.getOpenDataContext();
  } catch (e) {
    logger.warn('获取开放数据域失败: ' + e.message);
    return null;
  }
}

function supported() {
  if (!api('getOpenDataContext') || !api('setUserCloudStorage') ||
    !api('removeUserCloudStorage')) return false;
  // 旧基础库可能只有上下文对象而没有共享画布；此时同样按“不支持”处理，避免空白榜
  var ctx = context();
  return !!(ctx && ctx.canvas);
}

function sharedCanvas() {
  var ctx = context();
  return ctx && ctx.canvas ? ctx.canvas : null;
}

/**
 * 设置 sharedCanvas 尺寸（只能在主域设置）。
 * 尺寸变化会清空画布，调用方需要在之后 postMessage 重画。
 */
function prepareShared(w, h, dpr) {
  var canvas = sharedCanvas();
  if (!canvas) return null;
  var pw = Math.max(1, Math.round(w * (dpr || 1)));
  var ph = Math.max(1, Math.round(h * (dpr || 1)));
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  return canvas;
}

function postMessage(msg) {
  var ctx = context();
  if (!ctx || typeof ctx.postMessage !== 'function') return false;
  try {
    ctx.postMessage(msg);
    return true;
  } catch (e) {
    logger.warn('开放数据域消息失败: ' + e.message);
    return false;
  }
}

/** cb('wifi'|'none'|'unknown')；只做预检，不把网络状态写进存档 */
function network(cb) {
  cb = cb || function () {};
  if (!api('getNetworkType')) {
    cb('unknown');
    return;
  }
  try {
    wx.getNetworkType({
      success: function (res) { cb(res && res.networkType ? res.networkType : 'unknown'); },
      fail: function () { cb('unknown'); }
    });
  } catch (e) {
    cb('unknown');
  }
}

/** cb('granted'|'denied'|'undetermined'|'unknown') */
function authState(cb) {
  cb = cb || function () {};
  if (!api('getSetting')) {
    cb('unknown');
    return;
  }
  try {
    wx.getSetting({
      success: function (res) {
        var v = res && res.authSetting ? res.authSetting[SCOPE] : undefined;
        if (v === true) cb('granted');
        else if (v === false) cb('denied');
        else cb('undetermined');
      },
      fail: function () { cb('unknown'); }
    });
  } catch (e) {
    cb('unknown');
  }
}

/** 用户主动点击后申请好友信息权限；拒绝时不重复弹窗 */
function authorize(cb) {
  cb = cb || function () {};
  if (!api('authorize')) {
    cb('unsupported');
    return;
  }
  try {
    wx.authorize({
      scope: SCOPE,
      success: function () { cb('granted'); },
      fail: function () { cb('denied'); }
    });
  } catch (e) {
    cb('denied');
  }
}

/** 只有用户主动点击时才能调用；授权结果通过回调返回 */
function openSetting(cb) {
  cb = cb || function () {};
  if (!api('openSetting')) {
    cb('unsupported');
    return;
  }
  try {
    wx.openSetting({
      success: function (res) {
        var v = res && res.authSetting ? res.authSetting[SCOPE] : undefined;
        cb(v === true ? 'granted' : 'denied');
      },
      fail: function () { cb('failed'); }
    });
  } catch (e) {
    cb('failed');
  }
}

/**
 * 写入托管数据。items: [{ key, value }]，value 为已序列化字符串。
 * 成功/失败只用于决定是否重试，不发奖励、不影响关卡进度。
 */
function setScores(items, cb) {
  cb = cb || function () {};
  if (!items || !items.length) {
    cb(false, 'empty');
    return;
  }
  if (!api('setUserCloudStorage')) {
    cb(false, 'unsupported');
    return;
  }
  var list = [];
  for (var i = 0; i < items.length; i++) {
    list.push({ key: String(items[i].key), value: String(items[i].value) });
  }
  try {
    wx.setUserCloudStorage({
      KVDataList: list,
      success: function () { cb(true); },
      fail: function (err) {
        logger.warn('排行成绩写入失败: ' + ((err && err.errMsg) || 'unknown'));
        cb(false, err);
      }
    });
  } catch (e) {
    logger.warn('排行成绩写入异常: ' + e.message);
    cb(false, e);
  }
}

/** 删除指定托管 key；成功后才清 pendingDelete */
function removeScores(keys, cb) {
  cb = cb || function () {};
  if (!keys || !keys.length) {
    cb(false, 'empty');
    return;
  }
  if (!api('removeUserCloudStorage')) {
    cb(false, 'unsupported');
    return;
  }
  try {
    wx.removeUserCloudStorage({
      keyList: keys.slice(),
      success: function () { cb(true); },
      fail: function (err) {
        logger.warn('排行成绩删除失败: ' + ((err && err.errMsg) || 'unknown'));
        cb(false, err);
      }
    });
  } catch (e) {
    logger.warn('排行成绩删除异常: ' + e.message);
    cb(false, e);
  }
}

module.exports = {
  SCOPE: SCOPE,
  supported: supported,
  sharedCanvas: sharedCanvas,
  prepareShared: prepareShared,
  postMessage: postMessage,
  network: network,
  authState: authState,
  authorize: authorize,
  openSetting: openSetting,
  setScores: setScores,
  removeScores: removeScores
};
