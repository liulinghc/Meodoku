/**
 * 猫咪运行时贴图：assets/cats/<id>.png（384×384 RGBA，透明底）。
 *
 * 图片加载与缓存走 platform/images；绘制层只通过这里取图。
 * 图片未就绪或加载失败时 get() 返回 null，draw.catFace 自动回退程序化猫头，
 * 因此分享卡、开放数据域之外的任何页面都不需要等待图片加载完成。
 */
var cats = require('../data/cats');
var images = require('../platform/images');

var DIR = 'assets/cats/';

function path(id) {
  return DIR + id + '.png';
}

function get(id) {
  if (!id || !cats.has(id)) return null;
  return images.get(path(id));
}

/** 启动期预加载 16 只猫；全部完成或失败后回调（可选）。 */
function preload(cb) {
  var list = [];
  for (var i = 0; i < cats.all.length; i++) {
    list.push(path(cats.all[i].id));
  }
  images.preload(list, cb);
}

module.exports = { dir: DIR, path: path, get: get, preload: preload };
