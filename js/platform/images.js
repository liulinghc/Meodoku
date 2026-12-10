/**
 * 包内本地图片加载（wx.createImage），按 src 缓存，不发起网络请求。
 *
 * 与分享二维码一样，wx.* 只出现在平台层；加载失败或 API 缺失时回调 null，
 * 由绘制层回退到程序化绘制。图片对象只创建一次，重复调用共享同一个 Image。
 */
var logger = require('../core/logger');

var cache = {};

function api(name) {
  return typeof wx !== 'undefined' && typeof wx[name] === 'function';
}

/** 已加载成功的图片；未加载、加载中或失败都返回 null。 */
function get(src) {
  var item = cache[src];
  return item && !item.loading && item.img ? item.img : null;
}

/**
 * 加载包内图片。成功后缓存 Image 并回调；失败回调 null。
 * 同一 src 的并发请求会排队等同一个结果。
 */
function load(src, cb) {
  cb = cb || function () {};
  if (!src) {
    cb(null);
    return;
  }
  var item = cache[src];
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
  cache[src] = item;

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
        logger.warn('本地图片回调异常: ' + e.message);
      }
    }
  }

  try {
    var img = wx.createImage();
    img.onload = function () { finish(img); };
    img.onerror = function () {
      logger.warn('本地图片加载失败: ' + src);
      finish(null);
    };
    img.src = src;
  } catch (e) {
    logger.warn('本地图片加载异常: ' + e.message);
    finish(null);
  }
}

/** 预加载一组图片；全部结束（成功或失败）后回调，用于启动期预热。 */
function preload(list, cb) {
  list = list || [];
  var total = list.length;
  var done = 0;
  if (!total) {
    if (cb) cb();
    return;
  }
  function one() {
    done++;
    if (done === total && cb) cb();
  }
  for (var i = 0; i < total; i++) load(list[i], one);
}

module.exports = { get: get, load: load, preload: preload };
