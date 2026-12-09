/**
 * 开放数据域绘制层：只画好友榜列表，不画页面顶栏/标签/按钮。
 * 颜色、字号、间距全部由主域的 postMessage 配置传入，禁止在这里写死主题值。
 */

var core = require('./rank-core');

var FONT_FAMILY = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
var CACHE_LIMIT = 40;
var avatarCache = {};
var avatarOrder = [];

function font(size, weight) {
  return (weight || '400') + ' ' + Math.round(size) + 'px ' + FONT_FAMILY;
}

function roundPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fillText(ctx, str, x, y, size, weight, color, align, maxWidth) {
  ctx.font = font(size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  if (maxWidth) ctx.fillText(str, x, y, maxWidth);
  else ctx.fillText(str, x, y);
}

function replaceAll(str, token, value) {
  return String(str).split(token).join(String(value));
}

/** 与主域 format() 相同的 %s/%d 顺序替换 */
function fmt(template, values) {
  var out = String(template || '');
  var list = values || [];
  var index = 0;
  out = out.replace(/%[sd]/g, function () {
    var v = list[index];
    index++;
    return v === undefined || v === null ? '' : String(v);
  });
  return out;
}

function trimCache() {
  while (avatarOrder.length > CACHE_LIMIT) {
    var old = avatarOrder.shift();
    delete avatarCache[old];
  }
}

/** 头像按需加载；加载完成通知主域重画，失败保留字母占位 */
function avatarImage(url, onReady) {
  if (!url || typeof wx === 'undefined' || typeof wx.createImage !== 'function') {
    return null;
  }
  var item = avatarCache[url];
  if (!item) {
    item = { img: null, loading: true };
    avatarCache[url] = item;
    avatarOrder.push(url);
    trimCache();
    try {
      var img = wx.createImage();
      img.onload = function () {
        item.img = img;
        item.loading = false;
        if (onReady) onReady();
      };
      img.onerror = function () {
        item.loading = false;
      };
      img.src = url;
    } catch (e) {
      item.loading = false;
    }
  }
  return item.img;
}

function drawAvatar(ctx, cfg, row, cx, cy, size, onReady) {
  var colors = cfg.colors;
  var img = avatarImage(row.entry && row.entry.avatarUrl, onReady);
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fillStyle = colors.avatarBg;
  ctx.fill();

  var name = (row.entry && row.entry.nickname) || cfg.copy.rankMe || '?';
  fillText(ctx, name.charAt(0), cx, cy + 0.5, cfg.fonts.small, '700',
    colors.avatarText, 'center');
}

function drawRow(ctx, cfg, row, y, onReady) {
  var colors = cfg.colors;
  var copy = cfg.copy;
  var rowX = cfg.pad;
  var rowW = cfg.w - cfg.pad * 2;
  var rowH = cfg.rowH;
  var cy = y + rowH / 2;
  var rankW = cfg.rankW;
  var avatar = cfg.avatarSize;
  var gap = cfg.gap;
  var nameX = rowX + rankW + avatar + gap;

  if (row.isSelf) {
    roundPath(ctx, rowX, y + 2, rowW, rowH - 4, cfg.rowRadius);
    ctx.fillStyle = colors.selfBg;
    ctx.fill();
  }

  // 名次：前三名用金银铜圆章，其余用低对比数字
  if (row.rank >= 1 && row.rank <= 3) {
    var medal = [colors.rankGold, colors.rankSilver, colors.rankBronze][row.rank - 1];
    ctx.beginPath();
    ctx.arc(rowX + cfg.rankCX, cy, cfg.rankR, 0, Math.PI * 2);
    ctx.fillStyle = medal;
    ctx.fill();
    fillText(ctx, String(row.rank), rowX + cfg.rankCX, cy + 0.5,
      cfg.fonts.small, '800', colors.rankText, 'center');
  } else {
    fillText(ctx, row.rank ? String(row.rank) : '—',
      rowX + cfg.rankCX, cy + 0.5, cfg.fonts.small, '700',
      row.isSelf ? colors.cta : colors.textSoft, 'center');
  }

  drawAvatar(ctx, cfg, row, rowX + rankW + avatar / 2, cy, avatar, onReady);

  var scoreText = '';
  var scoreColor = row.isSelf ? colors.cta : colors.text;
  if (cfg.board === 'main') {
    scoreText = row.score ? fmt(copy.rankMainScore, [row.score.cleared]) : copy.rankNoMain;
  } else if (cfg.board === 'endlessTimed' || cfg.board === 'endlessCasual') {
    scoreText = row.score ?
      fmt(copy.rankEndlessScore, [row.score.floors, core.formatTime(row.score.timeMs)]) :
      copy.rankNoEndless;
  } else {
    scoreText = row.score ?
      fmt(copy.rankDailyScore, [core.formatTime(row.score.timeMs), row.score.paws]) :
      copy.rankNoDaily;
  }

  ctx.font = font(cfg.fonts.body, '700');
  var scoreW = ctx.measureText(scoreText).width;
  var scoreX = rowX + rowW - cfg.pad;
  var nameMax = scoreX - scoreW - gap - nameX;
  if (nameMax < 20) nameMax = 20;

  var name = (row.entry && row.entry.nickname) || copy.rankMe;
  fillText(ctx, name, nameX, cy,
    cfg.fonts.body, row.isSelf ? '800' : '600',
    row.isSelf ? colors.cta : colors.text, 'left', nameMax);

  fillText(ctx, scoreText, scoreX, cy, cfg.fonts.body, '700', scoreColor, 'right');

  ctx.beginPath();
  ctx.moveTo(rowX + cfg.pad, y + rowH);
  ctx.lineTo(rowX + rowW - cfg.pad, y + rowH);
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawCenter(ctx, cfg, title, sub, tint) {
  var colors = cfg.colors;
  var cy = cfg.h * 0.42;
  fillText(ctx, title, cfg.w / 2, cy, cfg.fonts.title, '700',
    tint || colors.text, 'center', cfg.w - cfg.pad * 2);
  if (sub) {
    fillText(ctx, sub, cfg.w / 2, cy + cfg.fonts.title + 14, cfg.fonts.body, '400',
      colors.textSoft, 'center', cfg.w - cfg.pad * 2);
  }
}

function draw(canvas, state, onReady) {
  if (!canvas) return;
  var cfg = state.config;
  if (!cfg) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var dpr = cfg.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cfg.w, cfg.h);

  if (state.status === 'error' || state.status === 'auth') {
    var isAuth = state.status === 'auth';
    drawCenter(ctx, cfg,
      isAuth ? cfg.copy.rankAuthError : cfg.copy.rankError,
      isAuth ? cfg.copy.rankAuthErrorSub : cfg.copy.rankErrorSub,
      cfg.colors.conflict);
    return;
  }

  if (state.status === 'loading' && (!state.rows || !state.rows.length)) {
    drawCenter(ctx, cfg, cfg.copy.rankLoading, '');
    return;
  }

  if (!state.rows || !state.rows.length) {
    drawCenter(ctx, cfg, cfg.copy.rankEmpty, cfg.copy.rankEmptySub);
    return;
  }

  var rows = state.rows;
  var rowH = cfg.rowH;
  var y = cfg.topPad - (state.scroll || 0);
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (row.gap) {
      var dotsY = y + cfg.selfGap / 2;
      for (var d = -1; d <= 1; d++) {
        ctx.beginPath();
        ctx.arc(cfg.w / 2 + d * cfg.selfGap * 0.45, dotsY, 2, 0, Math.PI * 2);
        ctx.fillStyle = cfg.colors.textSoft;
        ctx.fill();
      }
      y += cfg.selfGap;
    }
    if (y + rowH >= 0 && y <= cfg.h) {
      drawRow(ctx, cfg, row, y, onReady);
    }
    y += rowH;
  }
}

module.exports = {
  draw: draw,
  fmt: fmt
};
