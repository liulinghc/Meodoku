/**
 * 屏幕常亮。失败静默——锁屏只影响体验，不影响玩法与进度。
 * 前台启动与切回前台时各调用一次，避免系统在切后台后重置状态。
 */
var logger = require('../core/logger');

function keepOn() {
  try {
    if (typeof wx === 'undefined' || typeof wx.setKeepScreenOn !== 'function') return;
    wx.setKeepScreenOn({ keepScreenOn: true });
  } catch (e) {
    logger.warn('屏幕常亮设置失败: ' + e.message);
  }
}

module.exports = { keepOn: keepOn };
