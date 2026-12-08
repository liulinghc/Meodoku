/**
 * 设置读写。字段固定，缺省走默认值。
 * 新增字段不改变 schema：旧档缺键时按默认值补齐。
 */
var DEFAULTS = {
  sound: true,
  haptic: true,
  reduceMotion: false,
  leftHand: false,
  debug: false,
  // 好友排行默认关闭；pendingDelete 只在关闭后删除失败时置位，用于下次重试
  leaderboardOptIn: false,
  leaderboardPendingDelete: false
};

function fallback(key) {
  return DEFAULTS.hasOwnProperty(key) ? DEFAULTS[key] : false;
}

function get(save, key) {
  var s = save.data.settings;
  if (s && typeof s[key] !== 'undefined') return s[key];
  return fallback(key);
}

function set(save, key, value) {
  if (!save.data.settings) save.data.settings = {};
  if (save.data.settings[key] === value) return value;
  save.data.settings[key] = value;
  save.touch();
  return value;
}

function toggle(save, key) {
  return set(save, key, !get(save, key));
}

module.exports = { DEFAULTS: DEFAULTS, get: get, set: set, toggle: toggle };
