/**
 * 分享卡 / 海报绘制。全部在本机离屏 Canvas 完成，不依赖服务器。
 *
 * 两种比例：
 * - friend：5:4（800×640），用于 wx.shareAppMessage 会话卡片；
 * - poster：3:4（750×1000），用于 wx.showShareImageMenu 图片分享/保存。
 *
 * 卡片只包含游戏数据（关卡、用时、步数、连胜、图鉴数量等），
 * 不出现昵称、头像、手机号、位置等个人信息。
 * 颜色全部取自 theme 令牌，形状/字号集中在 TYPE 与相对坐标里。
 */
var Renderer = require('./renderer');
var draw = require('./draw');
var copy = require('../data/copy');
var config = require('../data/config');
var format = require('../core/format');
var platform = require('../platform/share');

var RATIO = {
  friend: { w: 400, h: 320, dpr: 2 },
  poster: { w: 375, h: 500, dpr: 2 }
};

// 竖版海报底部二维码区：逻辑像素；图片本身带白边，外加白色圆角底
var POSTER_QR = {
  footerOffset: 102,
  tile: 88,
  image: 80,
  inset: 4,
  gap: 14,
  titleY: 26,
  subY: 45
};

var TYPE = {
  brand: 18,
  tagline: 9,
  label: 9,
  kicker: 10,
  friendTitle: 30,
  posterTitle: 30,
  statLabel: 9,
  statValue: 17,
  meta: 11,
  quote: 10,
  foot: 10,
  footSub: 8,
  name: 26,
  albumTitle: 11,
  pill: 9,
  dateBig: 28,
  datePoster: 27
};

var RARITY_TOKEN = {
  common: 'rarityCommon',
  rare: 'rarityRare',
  epic: 'rarityEpic'
};

function accentOf(th, kind, data) {
  if (kind === 'album' && data && data.cat) {
    var rc = th.color[RARITY_TOKEN[data.cat.rarity] || 'rarityCommon'];
    return { main: rc, soft: draw.alpha(rc, 0.14), label: copy.shareLabelAlbum };
  }
  if (kind === 'daily') {
    return { main: th.color.bandDeep, soft: th.color.brandSoft, label: copy.shareLabelDaily };
  }
  if (kind === 'chapter') {
    return { main: th.color.gold, soft: th.color.highlight, label: copy.shareLabelChapter };
  }
  return { main: th.color.cta, soft: th.color.ctaSoft, label: copy.shareLabelLevel };
}

function shortDate(dateKey) {
  var p = String(dateKey || '').split('-');
  if (p.length !== 3) return String(dateKey || '');
  return parseInt(p[1], 10) + '/' + parseInt(p[2], 10);
}

function longDate(dateKey) {
  var p = String(dateKey || '').split('-');
  if (p.length !== 3) return String(dateKey || '');
  return format(copy.shareDateTitle, parseInt(p[1], 10), parseInt(p[2], 10));
}

function tierName(tier) {
  return copy.tierNames[(tier || 0) - 1] || '';
}

function drawBackdrop(r, th, w, h) {
  r.fill(th.color.bg);
  r.circle(w * 0.94, h * 0.06, w * 0.30, draw.alpha(th.color.cta, 0.08));
  r.circle(w * 0.03, h * 0.92, w * 0.36, draw.alpha(th.color.brand, 0.09));
  r.circle(w * 0.88, h * 0.90, w * 0.17, draw.alpha(th.color.success, 0.08));
  draw.iconPaw(r, w * 0.91, h * 0.60, w * 0.055, draw.alpha(th.color.bandDeep, 0.12));
  draw.iconPaw(r, w * 0.10, h * 0.18, w * 0.040, draw.alpha(th.color.cta, 0.12));
}

function drawCardBase(r, th, x, y, w, h, rad) {
  draw.softShadow(r, x, y, w, h, rad);
  r.roundRect(x, y, w, h, rad, th.color.card);
  r.strokeRoundRect(x, y, w, h, rad, th.color.border, 1);
}

function drawTagPillRight(r, th, xRight, y, label, accent) {
  var size = TYPE.label;
  var tw = r.measure(label, size, '700');
  var w = tw + 20;
  var x = xRight - w;
  r.roundRect(x, y, w, 21, 10.5, accent.soft);
  r.text(label, x + w / 2, y + 10.8, {
    size: size, weight: '700', color: accent.main, align: 'center'
  });
  return { x: x, y: y, w: w, h: 21 };
}

function drawHeader(r, th, card, accent, pad) {
  var lx = card.x + pad;
  var ly = card.y + 12;
  r.circle(lx + 16, ly + 17, 17, th.color.brandSoft);
  draw.iconPaw(r, lx + 16, ly + 17, 17, th.color.bandDeep);
  r.text(copy.shareBrand, lx + 42, ly + 11, {
    size: TYPE.brand, weight: '800', color: th.color.text
  });
  r.text(copy.shareTagline, lx + 42, ly + 28, {
    size: TYPE.tagline, color: th.color.textSoft
  });
  drawTagPillRight(r, th, card.x + card.w - pad, ly + 6, accent.label, accent);
  r.line(lx, card.y + 58, card.x + card.w - pad, card.y + 58,
    draw.alpha(th.color.border, 0.85), 1);
}

/** 竖版海报底部：左二维码、右侧说明；二维码始终放在白底内，不倾斜、不裁切 */
function drawQrFooter(r, th, card, pad, qrImg) {
  var lineY = card.y + card.h - POSTER_QR.footerOffset;
  r.line(card.x + pad, lineY, card.x + card.w - pad, lineY,
    draw.alpha(th.color.border, 0.85), 1);

  var tileX = card.x + pad;
  var tileY = lineY + 8;
  r.roundRect(tileX, tileY, POSTER_QR.tile, POSTER_QR.tile, 12, th.color.card);
  r.strokeRoundRect(tileX, tileY, POSTER_QR.tile, POSTER_QR.tile, 12,
    draw.alpha(th.color.border, 0.9), 1);

  r.ctx.drawImage(qrImg,
    tileX + POSTER_QR.inset, tileY + POSTER_QR.inset,
    POSTER_QR.image, POSTER_QR.image);

  var tx = tileX + POSTER_QR.tile + POSTER_QR.gap;
  var maxW = card.x + card.w - pad - tx;
  r.text(copy.shareQrTitle, tx, tileY + POSTER_QR.titleY, {
    size: TYPE.foot + 1, weight: '700', color: th.color.text, maxWidth: maxW
  });
  r.text(copy.shareFootSub, tx, tileY + POSTER_QR.subY, {
    size: TYPE.footSub, color: th.color.textSoft, maxWidth: maxW
  });
}

function drawFooter(r, th, card, pad, centered) {
  var lineY = card.y + card.h - (centered ? 62 : 40);
  var y = lineY + (centered ? 18 : 14);
  r.line(card.x + pad, lineY, card.x + card.w - pad, lineY,
    draw.alpha(th.color.border, 0.85), 1);

  if (centered) {
    var cx = card.x + card.w / 2;
    var footW = r.measure(copy.shareFoot, TYPE.foot, '700');
    draw.iconPaw(r, cx - footW / 2 - 10, y, 14, th.color.cta);
    r.text(copy.shareFoot, cx + 4, y, {
      size: TYPE.foot, weight: '700', color: th.color.text, align: 'center'
    });
    r.text(copy.shareFootSub, cx, y + 15, {
      size: TYPE.footSub, color: th.color.textSoft, align: 'center'
    });
    return;
  }

  draw.iconPaw(r, card.x + pad + 6, y, 14, th.color.cta);
  r.text(copy.shareFoot, card.x + pad + 15, y, {
    size: TYPE.foot, weight: '700', color: th.color.text
  });
  r.text(copy.shareFootSub, card.x + card.w - pad, y, {
    size: TYPE.footSub, color: th.color.textSoft, align: 'right'
  });
}

function drawPaws(r, cx, cy, count, size, th) {
  var gap = size * 1.32;
  var start = cx - gap * 2 / 2;
  for (var i = 0; i < 3; i++) {
    draw.iconPaw(r, start + gap * i, cy, size,
      i < count ? th.color.cta : draw.alpha(th.color.text, 0.16));
  }
}

function drawStatsFriend(r, th, x, labelY, valueY, data) {
  var gap = 78;
  var items = [];
  if (data.timeMs) {
    items.push({ label: copy.shareStatTime, value: format.duration(data.timeMs) });
    items.push({ label: copy.shareStatMoves, value: String(data.moves || 0) });
    items.push({ label: copy.shareStatPaws, paws: data.paws || 1 });
  } else {
    items.push({ label: copy.shareStatBoard, value: format(copy.shareBoardSize, data.n || 4, data.n || 4) });
    items.push({ label: copy.shareStatDiff, value: tierName(data.tier) || '—' });
    items.push({ label: copy.shareStatDays, value: String(data.totalDays || 0) });
  }

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var ix = x + gap * i;
    r.text(it.label, ix, labelY, {
      size: TYPE.statLabel, weight: '500', color: th.color.textSoft
    });
    if (it.paws) drawPaws(r, ix + 24, valueY, it.paws, 13, th);
    else r.text(it.value, ix, valueY, {
      size: TYPE.statValue, weight: '800', color: th.color.text
    });
  }
}

function drawStatsPoster(r, th, card, data, pad) {
  var x = card.x + 18;
  var y = card.y + card.h - 188;
  var w = card.w - 36;
  var h = 76;
  r.roundRect(x, y, w, h, 16, th.color.surfaceWarm);
  r.strokeRoundRect(x, y, w, h, 16, draw.alpha(th.color.border, 0.7), 1);

  var items = [];
  if (data.timeMs) {
    items.push({ label: copy.shareStatTime, value: format.duration(data.timeMs) });
    items.push({ label: copy.shareStatMoves, value: String(data.moves || 0) });
    items.push({ label: copy.shareStatPaws, paws: data.paws || 1 });
  } else {
    items.push({ label: copy.shareStatBoard, value: format(copy.shareBoardSize, data.n || 4, data.n || 4) });
    items.push({ label: copy.shareStatDiff, value: tierName(data.tier) || '—' });
    items.push({ label: copy.shareStatDays, value: String(data.totalDays || 0) });
  }

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var cx = x + w * (i * 2 + 1) / 6;
    r.text(it.label, cx, y + 24, {
      size: TYPE.statLabel + 1, weight: '500', color: th.color.textSoft, align: 'center'
    });
    if (it.paws) drawPaws(r, cx, y + 51, it.paws, 15, th);
    else r.text(it.value, cx, y + 51, {
      size: TYPE.statValue + 3, weight: '800', color: th.color.text, align: 'center'
    });
  }
}

function drawLevelFriend(r, th, card, data, accent) {
  var left = card.x + 22;
  var y = card.y + 72;
  var board = format(copy.shareBoardSize, data.n || 4, data.n || 4);
  var tier = tierName(data.tier);
  var sub = copy.shareLabelLevel + ' · ' + board + (tier ? ' · ' + tier : '');

  r.text(copy.shareCleared, left, y + 18, {
    size: TYPE.kicker, weight: '700', color: accent.main
  });
  r.text(format(copy.shareLevelHead, data.levelIndex || 1), left, y + 50, {
    size: TYPE.friendTitle, weight: '800', color: th.color.text
  });
  r.text(sub, left, y + 76, {
    size: TYPE.meta, color: th.color.textSoft, maxWidth: 188
  });
  drawStatsFriend(r, th, left, y + 104, y + 125, data);

  var cx = card.x + card.w - 76;
  var cy = card.y + 158;
  r.circle(cx, cy, 55, accent.soft);
  draw.catFace(r, cx, cy + 2, 96, data.cat, { expression: 'happy' });
}

function drawChapterFriend(r, th, card, data, accent) {
  var left = card.x + 22;
  var y = card.y + 72;
  var maxRange = data.chapterEnd || 0;
  var sub = maxRange
    ? format(copy.shareChapterRange, data.chapterStart || 1, maxRange)
    : copy.shareLabelChapter;

  r.text(copy.shareChapterDone, left, y + 18, {
    size: TYPE.kicker, weight: '700', color: accent.main
  });
  r.text(format(copy.shareChapterHead, data.chapter || 1), left, y + 50, {
    size: TYPE.friendTitle, weight: '800', color: th.color.text
  });
  r.text(sub, left, y + 76, {
    size: TYPE.meta, color: th.color.textSoft, maxWidth: 188
  });
  drawStatsFriend(r, th, left, y + 104, y + 125, data);

  var cx = card.x + card.w - 76;
  var cy = card.y + 158;
  r.circle(cx, cy, 55, accent.soft);
  draw.catFace(r, cx, cy + 2, 96, data.cat, { expression: 'happy' });
}

function drawDailyFriend(r, th, card, data, accent) {
  var left = card.x + 22;
  var y = card.y + 72;

  r.text(copy.shareToday, left, y + 18, {
    size: TYPE.kicker, weight: '700', color: accent.main
  });
  r.text(shortDate(data.date), left, y + 52, {
    size: TYPE.dateBig, weight: '800', color: th.color.text
  });

  var streak = format(copy.shareStreakPill, data.streak || 0);
  var sw = r.measure(streak, TYPE.pill + 1, '700') + 32;
  r.roundRect(left, y + 72, sw, 22, 11, accent.soft);
  draw.iconFlame(r, left + 11, y + 83, 13, th.color.cta);
  r.text(streak, left + 22, y + 83, {
    size: TYPE.pill + 1, weight: '700', color: accent.main
  });

  drawStatsFriend(r, th, left, y + 104, y + 125, data);

  var cx = card.x + card.w - 76;
  var cy = card.y + 158;
  r.circle(cx, cy, 55, accent.soft);
  draw.catFace(r, cx, cy + 2, 96, data.cat, { expression: 'happy' });
}

function wrapLines(r, text, maxW, size, weight, maxLines) {
  var s = String(text || '');
  var lines = [];
  var line = '';
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var test = line + ch;
    if (line && r.measure(test, size, weight) > maxW) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines) {
    var tail = s.slice(linedLength(lines));
    if (tail.length > 1 && lines.length) {
      var last = lines[maxLines - 1];
      while (last.length && r.measure(last + '…', size, weight) > maxW) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last + '…';
    }
  }
  return lines;
}

function linedLength(lines) {
  var n = 0;
  for (var i = 0; i < lines.length; i++) n += lines[i].length;
  return n;
}

function drawAlbumFriend(r, th, card, data, accent) {
  var cat = data.cat;
  if (!cat) return;
  var left = card.x + 22;
  var cx = left + 94;
  var cy = card.y + 164;
  r.circle(cx, cy, 58, th.color.ctaSoft);
  draw.catFace(r, cx, cy, 116, cat, { expression: 'happy' });

  var tx = left + 174;
  var maxW = card.x + card.w - 22 - tx;
  r.text(cat.name, tx, card.y + 104, {
    size: TYPE.name, weight: '800', color: th.color.text
  });
  r.text(cat.title || '', tx, card.y + 126, {
    size: TYPE.albumTitle, color: th.color.textSoft, maxWidth: maxW
  });

  var rarity = copy.rarityNames[cat.rarity] || '';
  if (rarity) {
    var rw = r.measure(rarity, TYPE.pill, '700') + 20;
    r.roundRect(tx, card.y + 140, rw, 21, 10.5, accent.soft);
    r.text(rarity, tx + rw / 2, card.y + 150.8, {
      size: TYPE.pill, weight: '700', color: accent.main, align: 'center'
    });
  }

  var lines = wrapLines(r, cat.quote || '', maxW, TYPE.quote, '400', 2);
  for (var i = 0; i < lines.length; i++) {
    r.text(lines[i], tx, card.y + 186 + i * 14, {
      size: TYPE.quote, color: th.color.textSoft
    });
  }

  var collection = data.collection || {};
  if (collection.unlocked != null) {
    r.text(format(copy.shareCollected, collection.unlocked, collection.total || 0),
      tx, card.y + 228, {
        size: TYPE.albumTitle, weight: '700', color: th.color.success
      });
  }
}

function drawLevelPoster(r, th, card, data, accent) {
  var cx = card.x + card.w / 2;
  var cy = card.y + 152;
  var board = format(copy.shareBoardSize, data.n || 4, data.n || 4);
  var tier = tierName(data.tier);
  var sub = copy.shareLabelLevel + ' · ' + board + (tier ? ' · ' + tier : '');

  r.text(copy.shareCleared, cx, card.y + 82, {
    size: TYPE.kicker + 1, weight: '700', color: accent.main, align: 'center'
  });
  r.circle(cx, cy, 72, accent.soft);
  draw.catFace(r, cx, cy + 2, 136, data.cat, { expression: 'happy' });
  r.text(format(copy.shareLevelHead, data.levelIndex || 1), cx, card.y + 254, {
    size: TYPE.posterTitle, weight: '800', color: th.color.text, align: 'center'
  });
  r.text(sub, cx, card.y + 278, {
    size: TYPE.meta, color: th.color.textSoft, align: 'center', maxWidth: card.w - 40
  });
  drawStatsPoster(r, th, card, data);
}

function drawChapterPoster(r, th, card, data, accent) {
  var cx = card.x + card.w / 2;
  var cy = card.y + 152;
  var maxRange = data.chapterEnd || 0;
  var sub = maxRange
    ? format(copy.shareChapterRange, data.chapterStart || 1, maxRange)
    : copy.shareLabelChapter;

  r.text(copy.shareChapterDone, cx, card.y + 82, {
    size: TYPE.kicker + 1, weight: '700', color: accent.main, align: 'center'
  });
  r.circle(cx, cy, 72, accent.soft);
  draw.catFace(r, cx, cy + 2, 136, data.cat, { expression: 'happy' });
  r.text(format(copy.shareChapterHead, data.chapter || 1), cx, card.y + 254, {
    size: TYPE.posterTitle, weight: '800', color: th.color.text, align: 'center'
  });
  r.text(sub, cx, card.y + 278, {
    size: TYPE.meta, color: th.color.textSoft, align: 'center', maxWidth: card.w - 40
  });
  drawStatsPoster(r, th, card, data);
}

function drawDailyPoster(r, th, card, data, accent) {
  var cx = card.x + card.w / 2;
  var cy = card.y + 150;

  r.text(copy.shareToday, cx, card.y + 82, {
    size: TYPE.kicker + 1, weight: '700', color: accent.main, align: 'center'
  });
  r.circle(cx, cy, 70, accent.soft);
  draw.catFace(r, cx, cy + 2, 132, data.cat, { expression: 'happy' });
  r.text(longDate(data.date), cx, card.y + 248, {
    size: TYPE.datePoster, weight: '800', color: th.color.text, align: 'center'
  });

  var streak = format(copy.shareStreakPill, data.streak || 0);
  var sw = r.measure(streak, TYPE.pill + 2, '700') + 36;
  var sx = cx - sw / 2;
  r.roundRect(sx, card.y + 262, sw, 24, 12, accent.soft);
  draw.iconFlame(r, sx + 12, card.y + 274, 14, th.color.cta);
  r.text(streak, sx + 24, card.y + 274, {
    size: TYPE.pill + 2, weight: '700', color: accent.main
  });

  drawStatsPoster(r, th, card, data);
}

function drawAlbumPoster(r, th, card, data, accent) {
  var cat = data.cat;
  if (!cat) return;
  var cx = card.x + card.w / 2;
  var cy = card.y + 148;

  r.text(copy.shareAlbumHead, cx, card.y + 78, {
    size: TYPE.kicker + 1, weight: '700', color: accent.main, align: 'center'
  });
  r.circle(cx, cy, 72, th.color.ctaSoft);
  draw.catFace(r, cx, cy + 2, 138, cat, { expression: 'happy' });

  r.text(cat.name, cx, card.y + 250, {
    size: TYPE.name + 2, weight: '800', color: th.color.text, align: 'center'
  });
  r.text(cat.title || '', cx, card.y + 272, {
    size: TYPE.albumTitle, color: th.color.textSoft, align: 'center',
    maxWidth: card.w - 40
  });

  var rarity = copy.rarityNames[cat.rarity] || '';
  if (rarity) {
    var rw = r.measure(rarity, TYPE.pill + 1, '700') + 24;
    r.roundRect(cx - rw / 2, card.y + 284, rw, 22, 11, accent.soft);
    r.text(rarity, cx, card.y + 295.5, {
      size: TYPE.pill + 1, weight: '700', color: accent.main, align: 'center'
    });
  }

  var lines = wrapLines(r, cat.quote || '', card.w - 60, TYPE.quote + 1, '400', 2);
  for (var i = 0; i < lines.length; i++) {
    r.text(lines[i], cx, card.y + 326 + i * 15, {
      size: TYPE.quote + 1, color: th.color.textSoft, align: 'center'
    });
  }

  var collection = data.collection || {};
  if (collection.unlocked != null) {
    r.text(format(copy.shareCollected, collection.unlocked, collection.total || 0),
      cx, card.y + 358, {
        size: TYPE.albumTitle + 1, weight: '700', color: th.color.success, align: 'center'
      });
  }
}

function drawFriend(r, th, context) {
  var data = context.data || {};
  var accent = accentOf(th, context.kind, data);
  var w = r.w;
  var h = r.h;
  var card = { x: 14, y: 14, w: w - 28, h: h - 28 };
  var pad = 22;

  drawBackdrop(r, th, w, h);
  drawCardBase(r, th, card.x, card.y, card.w, card.h, 24);
  drawHeader(r, th, card, accent, pad);

  if (context.kind === 'album') drawAlbumFriend(r, th, card, data, accent);
  else if (context.kind === 'daily') drawDailyFriend(r, th, card, data, accent);
  else if (context.kind === 'chapter') drawChapterFriend(r, th, card, data, accent);
  else drawLevelFriend(r, th, card, data, accent);

  drawFooter(r, th, card, pad, false);
}

function drawPoster(r, th, context, qrImg) {
  var data = context.data || {};
  var accent = accentOf(th, context.kind, data);
  var w = r.w;
  var h = r.h;
  var card = { x: 12, y: 12, w: w - 24, h: h - 24 };
  var pad = 20;

  drawBackdrop(r, th, w, h);
  drawCardBase(r, th, card.x, card.y, card.w, card.h, 26);
  drawHeader(r, th, card, accent, pad);

  if (context.kind === 'album') drawAlbumPoster(r, th, card, data, accent);
  else if (context.kind === 'daily') drawDailyPoster(r, th, card, data, accent);
  else if (context.kind === 'chapter') drawChapterPoster(r, th, card, data, accent);
  else drawLevelPoster(r, th, card, data, accent);

  if (qrImg) drawQrFooter(r, th, card, pad, qrImg);
  else drawFooter(r, th, card, pad, true);
}

/**
 * 生成分享图。
 * @param {Object} app 应用（theme / collection）
 * @param {Object} context { kind, data }
 * @param {String} type 'friend' | 'poster'
 * @param {Function} cb (tempFilePath|null)
 */
function generate(app, context, type, cb) {
  cb = cb || function () {};
  var rs = RATIO[type] || RATIO.friend;
  var canvas = platform.createCanvas();
  if (!canvas) {
    cb(null);
    return;
  }

  var data = context.data || {};
  if (!data.cat && app.collection) data.cat = app.collection.equippedCat();
  if (context.kind === 'album' && app.collection) {
    data.collection = {
      unlocked: app.collection.count(),
      total: app.collection.total()
    };
  }

  function paint(qrImg) {
    try {
      var ctx = canvas.getContext('2d');
      var r = new Renderer(canvas, ctx, rs.w, rs.h, rs.dpr);
      r.begin();
      if (type === 'poster') drawPoster(r, app.theme, context, qrImg);
      else drawFriend(r, app.theme, context);
      // 带二维码的海报用 PNG，避免 JPG 压缩糊掉模块；无码时仍走原 JPG
      platform.canvasToTempFilePath(canvas,
        type === 'poster' && qrImg ? { fileType: 'png' } : null, cb);
    } catch (e) {
      cb(null);
    }
  }

  if (type === 'poster' && config.SHARE_QR_ENABLED) {
    platform.loadImage(config.SHARE_QR_PATH, paint);
  } else {
    paint(null);
  }
}

module.exports = {
  generate: generate,
  RATIO: RATIO
};
