/**
 * 微信转发/分享平台封装。
 *
 * 只暴露经过官方文档核实的接口：
 * - wx.shareAppMessage：主动转发给好友，图片比例 5:4；官方参数没有成功/失败回调，
 *   因此不能据此发奖励，调用成功只代表已拉起选人面板。
 * - wx.onShareAppMessage：右上角菜单转发，回调同步返回 title/imageUrl/query。
 * - wx.onShareTimeline / wx.showShareMenu({ menus })：朋友圈分享，Beta，
 *   当前仅 Android 支持，必须按 API 存在性降级。
 * - Canvas.toTempFilePath：把离屏画布保存成本地临时图片，供转发使用；
 *   带二维码的海报走 PNG，普通卡片走 JPG。
 * - wx.createImage：加载包内固定二维码，不发起网络请求。
 * - wx.showShareImageMenu：打开系统图片分享弹窗（可分享/保存/下载）。
 * - wx.saveImageToPhotosAlbum：保存海报到相册，失败时不弹系统错误。
 *
 * 所有分享能力都是可选的：API 不存在时返回失败，不阻塞游戏主流程。
 */
var logger = require('../core/logger');

function api(name) {
  return typeof wx !== 'undefined' && typeof wx[name] === 'function';
}

function available() {
  return api('shareAppMessage');
}

function timelineAvailable() {
  return api('onShareTimeline');
}

function posterMenuAvailable() {
  return api('showShareImageMenu');
}

function albumSaveAvailable() {
  return api('saveImageToPhotosAlbum');
}

/** 后续调用 wx.createCanvas 得到离屏画布（主画布已在 App 启动时创建） */
function createCanvas() {
  if (!api('createCanvas')) return null;
  try {
    return wx.createCanvas();
  } catch (e) {
    logger.warn('创建分享画布失败: ' + e.message);
    return null;
  }
}

/**
 * 画布 → 本地临时文件；失败回调 null，由上层降级为纯文字分享。
 * 默认 JPG 0.92；带二维码的海报传 { fileType: 'png' }，避免高频图形被压缩。
 */
function canvasToTempFilePath(canvas, options, cb) {
  if (typeof options === 'function') {
    cb = options;
    options = null;
  }
  cb = cb || function () {};
  options = options || {};
  if (!canvas || typeof canvas.toTempFilePath !== 'function') {
    cb(null);
    return;
  }
  var w = Math.max(1, Math.round(canvas.width || 1));
  var h = Math.max(1, Math.round(canvas.height || 1));
  var fileType = options.fileType === 'png' ? 'png' : 'jpg';
  var payload = {
    x: 0,
    y: 0,
    width: w,
    height: h,
    destWidth: w,
    destHeight: h,
    fileType: fileType,
    success: function (res) { cb(res && res.tempFilePath ? res.tempFilePath : null); },
    fail: function (err) {
      logger.warn('分享图导出失败: ' + ((err && err.errMsg) || 'unknown'));
      cb(null);
    }
  };
  if (fileType === 'jpg') {
    payload.quality = typeof options.quality === 'number' ? options.quality : 0.92;
  }
  try {
    canvas.toTempFilePath(payload);
  } catch (e) {
    logger.warn('分享图导出异常: ' + e.message);
    cb(null);
  }
}

var imageCache = {};

/**
 * 读取包内本地图片（二维码等），成功后缓存 Image 对象。
 * 只在平台层调用 wx.createImage；失败回调 null，由绘制层回退。
 */
function loadImage(src, cb) {
  cb = cb || function () {};
  if (!src) {
    cb(null);
    return;
  }
  var item = imageCache[src];
  if (item) {
    if (item.loading) item.cbs.push(cb);
    else cb(item.img || null);
    return;
  }
  if (!api('createImage')) {
    cb(null);
    return;
  }
  item = { img: null, loading: true, cbs: [cb] };
  imageCache[src] = item;

  function finish(img) {
    if (!item.loading) return;
    item.loading = false;
    item.img = img || null;
    var list = item.cbs;
    item.cbs = [];
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](item.img);
      } catch (e) {
        logger.warn('分享图片回调异常: ' + e.message);
      }
    }
  }

  try {
    var img = wx.createImage();
    img.onload = function () { finish(img); };
    img.onerror = function () {
      logger.warn('分享图片加载失败: ' + src);
      finish(null);
    };
    img.src = src;
  } catch (e) {
    logger.warn('分享图片加载异常: ' + e.message);
    finish(null);
  }
}

/**
 * 主动转发。官方无成功/失败回调，返回值只表示是否成功调用了 API。
 * imageUrl 可以是本地临时文件路径；为空时微信会使用当前画面截图。
 */
function shareAppMessage(payload) {
  if (!available()) return false;
  try {
    wx.shareAppMessage(payload || {});
    return true;
  } catch (e) {
    logger.warn('转发调用失败: ' + e.message);
    return false;
  }
}

/**
 * 绑定右上角菜单转发。getPayload(kind) 同步返回转发参数；
 * kind 为 'friend' 或 'timeline'。朋友圈仅在 API 存在时开启。
 */
function bindMenu(getPayload) {
  if (!api('showShareMenu') || !api('onShareAppMessage')) return;

  try {
    wx.onShareAppMessage(function () {
      return getPayload('friend') || {};
    });
  } catch (e) {
    logger.warn('绑定菜单转发失败: ' + e.message);
  }

  var menus = ['shareAppMessage'];
  if (timelineAvailable()) {
    try {
      wx.onShareTimeline(function () {
        return getPayload('timeline') || {};
      });
      menus.push('shareTimeline');
    } catch (e) {
      logger.warn('绑定朋友圈转发失败: ' + e.message);
    }
  }

  try {
    wx.showShareMenu({ withShareTicket: false, menus: menus });
  } catch (e) {
    // 低版本基础库不认 menus 参数时退回基础调用，不让游戏启动失败
    try {
      wx.showShareMenu({ withShareTicket: false });
    } catch (e2) {
      logger.warn('开启右上角转发失败: ' + e2.message);
    }
  }
}

/** 网络类型；API 不可用或失败时返回 unknown（按可分享处理） */
function getNetworkType(cb) {
  cb = cb || function () {};
  if (!api('getNetworkType')) {
    cb('unknown');
    return;
  }
  try {
    wx.getNetworkType({
      success: function (res) { cb((res && res.networkType) || 'unknown'); },
      fail: function () { cb('unknown'); }
    });
  } catch (e) {
    cb('unknown');
  }
}

/** 系统图片分享弹窗：path 必须是本地/临时文件路径 */
function showShareImageMenu(path, cb) {
  cb = cb || function () {};
  if (!posterMenuAvailable() || !path) {
    cb('unsupported');
    return;
  }
  try {
    wx.showShareImageMenu({
      path: path,
      success: function () { cb(null); },
      fail: function (err) {
        logger.warn('图片分享弹窗失败: ' + ((err && err.errMsg) || 'unknown'));
        cb('fail');
      }
    });
  } catch (e) {
    logger.warn('图片分享弹窗异常: ' + e.message);
    cb('fail');
  }
}

/** 保存到系统相册；成功/denied/fail/unsupported */
function saveImageToPhotosAlbum(path, cb) {
  cb = cb || function () {};
  if (!albumSaveAvailable() || !path) {
    cb('unsupported');
    return;
  }
  try {
    wx.saveImageToPhotosAlbum({
      filePath: path,
      success: function () { cb(null); },
      fail: function (err) {
        var msg = String((err && err.errMsg) || '');
        if (msg.indexOf('auth') !== -1 || msg.indexOf('deny') !== -1 ||
          msg.indexOf('authorize') !== -1) {
          cb('denied');
        } else {
          logger.warn('保存海报失败: ' + (msg || 'unknown'));
          cb('fail');
        }
      }
    });
  } catch (e) {
    logger.warn('保存海报异常: ' + e.message);
    cb('fail');
  }
}

/** 冷启动参数；只在平台支持时返回对象 */
function launchOptions() {
  if (typeof wx === 'undefined' || typeof wx.getLaunchOptionsSync !== 'function') return null;
  try {
    return wx.getLaunchOptionsSync();
  } catch (e) {
    logger.warn('读取启动参数失败: ' + e.message);
    return null;
  }
}

module.exports = {
  available: available,
  timelineAvailable: timelineAvailable,
  posterMenuAvailable: posterMenuAvailable,
  albumSaveAvailable: albumSaveAvailable,
  createCanvas: createCanvas,
  loadImage: loadImage,
  canvasToTempFilePath: canvasToTempFilePath,
  shareAppMessage: shareAppMessage,
  bindMenu: bindMenu,
  getNetworkType: getNetworkType,
  showShareImageMenu: showShareImageMenu,
  saveImageToPhotosAlbum: saveImageToPhotosAlbum,
  launchOptions: launchOptions
};
