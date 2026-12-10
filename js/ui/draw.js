/**
 * 绘制层：猫头（优先运行时贴图，缺图时程序化回退）、X、图标、色带。
 * 猫咪贴图经 ui/cat-art 与 platform/images 加载，调用方签名保持不变。
 */
var themeBase = require('../data/theme').base;
var catArt = require('./cat-art');

/* ---------------- 颜色工具 ---------------- */

function hexToRgb(hex) {
  var h = hex.replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  var n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function luminance(hex) {
  var c = hexToRgb(hex);
  return (c.r * 0.299 + c.g * 0.587 + c.b * 0.114) / 255;
}

/** 浅色底色配深棕图标，深色底色配白色图标（图例对勾/操作示例文字） */
function xColorFor(hex) {
  return luminance(hex) > 0.62 ? themeBase.color.xDark : themeBase.color.xLight;
}

function alpha(hex, a) {
  var c = hexToRgb(hex);
  return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
}

/** 混合两色，t=0 取 a，t=1 取 b */
function mix(a, b, t) {
  var ca = hexToRgb(a), cb = hexToRgb(b);
  var r = Math.round(ca.r + (cb.r - ca.r) * t);
  var g = Math.round(ca.g + (cb.g - ca.g) * t);
  var bl = Math.round(ca.b + (cb.b - ca.b) * t);
  return 'rgb(' + r + ',' + g + ',' + bl + ')';
}

/* ---------------- 基础形状 ---------------- */

function ellipseFill(ctx, cx, cy, rx, ry, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function softShadow(r, x, y, w, h, rad) {
  var ctx = r.ctx;
  ctx.fillStyle = themeBase.color.shadowSoft;
  r.roundPath(x, y + 3, w, h, rad);
  ctx.fill();
  ctx.fillStyle = themeBase.color.shadowSofter;
  r.roundPath(x, y + 6, w, h, rad);
  ctx.fill();
}

/**
 * 贴纸徽章：浅色圆底 + 白色切边 + 圆内顶光/底影 + 双层软影。
 * 首页入口与关卡节点共用，让图标和猫咪贴纸保持同一套厚度感。
 */
function stickerBadge(r, cx, cy, radius, bg, s) {
  s = s || 1;
  var ctx = r.ctx;
  var hiH = Math.max(1.5 * s, radius * 0.24);
  var shH = Math.max(2 * s, radius * 0.28);

  r.circle(cx, cy + 2 * s, radius, themeBase.color.shadowSoft);
  r.circle(cx, cy + 4 * s, radius, themeBase.color.shadowSofter);
  r.circle(cx, cy, radius, bg);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = alpha(themeBase.color.card, 0.30);
  ctx.fillRect(cx - radius, cy - radius, radius * 2, hiH);
  ctx.fillStyle = alpha(themeBase.color.catLine, 0.06);
  ctx.fillRect(cx - radius, cy + radius - shH, radius * 2, shH);
  ctx.restore();

  r.strokeCircle(cx, cy, radius - Math.max(1, 1.5 * s),
    alpha(themeBase.color.card, 0.85), Math.max(1, 1.5 * s));
}

/* ---------------- 猫头 ---------------- */

var CAT_EARS = { point: 1, round: 1, fold: 1 };
var CAT_EYES = { dot: 1, sparkle: 1, gentle: 1, wide: 1, happy: 1, sleepy: 1 };
var CAT_MOUTHS = { smile: 1, w: 1, open: 1, tongue: 1, line: 1, pout: 1, smirk: 1, fang: 1 };
var CAT_PATTERNS = { plain: 1, blaze: 1, tabby: 1, muzzle: 1, spot: 1, calico: 1 };
var CAT_ACCESSORIES = {
  bell: 1, scarf: 1, glasses: 1, flower: 1, tear: 1, bow: 1,
  star: 1, leaf: 1, collar: 1, headphones: 1, crown: 1
};
var CAT_EXPRESSIONS = { normal: 1, happy: 1, surprised: 1, sleepy: 1 };

function pick(value, allowed, fallback) {
  return allowed[value] ? value : fallback;
}

function token(name, fallback) {
  return themeBase.color[name] || fallback;
}

/** 圆形猫头：直径 2R，圆润亲切；头部略大以适配小格 */
function headPath(ctx, cx, cy, R) {
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.closePath();
}

function roundRectPath(ctx, x, y, w, h, rad) {
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** 尖耳：最经典的三角耳 */
function drawPointEar(ctx, cx, cy, R, side, fill, inner, ink, lw) {
  var sg = side;

  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.92, cy - R * 0.52);
  ctx.lineTo(cx + sg * R * 0.72, cy - R * 1.32);
  ctx.lineTo(cx + sg * R * 0.36, cy - R * 0.86);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.82, cy - R * 0.62);
  ctx.lineTo(cx + sg * R * 0.70, cy - R * 1.16);
  ctx.lineTo(cx + sg * R * 0.46, cy - R * 0.84);
  ctx.closePath();
  ctx.fillStyle = inner;
  ctx.fill();
}

/** 圆耳：圆角三角耳，软但不做成熊耳 */
function drawRoundEar(ctx, cx, cy, R, side, fill, inner, ink, lw) {
  var sg = side;

  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.92, cy - R * 0.52);
  ctx.lineTo(cx + sg * R * 0.78, cy - R * 1.16);
  ctx.quadraticCurveTo(cx + sg * R * 0.72, cy - R * 1.28, cx + sg * R * 0.60, cy - R * 1.16);
  ctx.lineTo(cx + sg * R * 0.36, cy - R * 0.86);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.82, cy - R * 0.62);
  ctx.lineTo(cx + sg * R * 0.73, cy - R * 1.04);
  ctx.quadraticCurveTo(cx + sg * R * 0.70, cy - R * 1.12, cx + sg * R * 0.63, cy - R * 1.04);
  ctx.lineTo(cx + sg * R * 0.47, cy - R * 0.84);
  ctx.closePath();
  ctx.fillStyle = inner;
  ctx.fill();
}

/** 折耳：矮圆的小折耳贴在头顶，避免高尖角像犄角 */
function drawFoldEar(ctx, cx, cy, R, side, fill, inner, ink, lw) {
  var sg = side;

  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.90, cy - R * 0.54);
  ctx.lineTo(cx + sg * R * 0.86, cy - R * 0.92);
  ctx.quadraticCurveTo(cx + sg * R * 0.84, cy - R * 1.06, cx + sg * R * 0.70, cy - R * 1.04);
  ctx.quadraticCurveTo(cx + sg * R * 0.54, cy - R * 1.00, cx + sg * R * 0.38, cy - R * 0.86);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 折下来的小耳尖：贴近头顶的一块软折片
  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.82, cy - R * 0.88);
  ctx.quadraticCurveTo(cx + sg * R * 0.74, cy - R * 1.00, cx + sg * R * 0.58, cy - R * 0.96);
  ctx.quadraticCurveTo(cx + sg * R * 0.64, cy - R * 0.88, cx + sg * R * 0.82, cy - R * 0.88);
  ctx.closePath();
  ctx.fillStyle = mix(fill, ink, 0.10);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.6, lw * 0.55);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + sg * R * 0.80, cy - R * 0.62);
  ctx.lineTo(cx + sg * R * 0.72, cy - R * 0.92);
  ctx.lineTo(cx + sg * R * 0.50, cy - R * 0.82);
  ctx.closePath();
  ctx.fillStyle = inner;
  ctx.fill();
}

function drawCatEar(ctx, cx, cy, R, side, ear, fill, inner, ink, lw) {
  if (ear === 'round') drawRoundEar(ctx, cx, cy, R, side, fill, inner, ink, lw);
  else if (ear === 'fold') drawFoldEar(ctx, cx, cy, R, side, fill, inner, ink, lw);
  else drawPointEar(ctx, cx, cy, R, side, fill, inner, ink, lw);
}

/** 斑纹（已裁剪在头内）：plain / blaze / tabby / muzzle / spot / calico，均不使用单眼罩 */
function drawCatPattern(ctx, cx, cy, R, pattern, patch, patch2, ink, base) {
  if (pattern === 'tabby') {
    ctx.strokeStyle = mix(base, ink, 0.28);
    ctx.lineWidth = Math.max(0.8, R * 0.085);
    ctx.lineCap = 'round';
    var stripes = [
      [0, -0.74, 0, -0.46],
      [-0.20, -0.70, -0.16, -0.48],
      [0.20, -0.70, 0.16, -0.48],
      [-0.60, 0.02, -0.86, -0.04],
      [-0.58, 0.18, -0.84, 0.12],
      [0.60, 0.02, 0.86, -0.04],
      [0.58, 0.18, 0.84, 0.12]
    ];
    for (var i = 0; i < stripes.length; i++) {
      var s = stripes[i];
      ctx.beginPath();
      ctx.moveTo(cx + R * s[0], cy + R * s[1]);
      ctx.lineTo(cx + R * s[2], cy + R * s[3]);
      ctx.stroke();
    }
  } else if (pattern === 'blaze') {
    ellipseFill(ctx, cx, cy - R * 0.56, R * 0.15, R * 0.32, patch);
    ellipseFill(ctx, cx, cy + R * 0.38, R * 0.28, R * 0.155, patch);
  } else if (pattern === 'muzzle') {
    ellipseFill(ctx, cx, cy + R * 0.38, R * 0.28, R * 0.155, patch);
  } else if (pattern === 'spot') {
    ellipseFill(ctx, cx + R * 0.34, cy - R * 0.50, R * 0.16, R * 0.18, patch);
  } else if (pattern === 'calico') {
    // 三花：奶油色口鼻 + 两处双色斑块，斑块避开眼睛，保持干净
    ellipseFill(ctx, cx - R * 0.56, cy - R * 0.52, R * 0.30, R * 0.22, patch);
    ellipseFill(ctx, cx + R * 0.64, cy + R * 0.38, R * 0.24, R * 0.17, patch2);
    ellipseFill(ctx, cx, cy + R * 0.38, R * 0.26, R * 0.145, patch);
  }
}

/**
 * 眼睛：dot / sparkle / gentle / wide / happy / sleepy。
 * 深色脸自动改用浅色眼，不描粗白圈；expression 可覆盖。
 */
function drawCatEyes(ctx, cx, cy, R, style, expr, ink, base, hasDetail) {
  var eyeDX = R * 0.36;
  var eyeY = cy - R * 0.02;
  var dark = luminance(base) < 0.45;
  var lineColor = dark ? themeBase.color.card : themeBase.color.catLine;
  var happy = expr === 'happy' || (expr === 'normal' && style === 'happy');
  var sleepy = expr === 'sleepy' || (expr === 'normal' && style === 'sleepy');
  var wide = expr === 'surprised' || (expr === 'normal' && style === 'wide');

  for (var si = -1; si <= 1; si += 2) {
    var ex = cx + si * eyeDX;

    if (happy) {
      ctx.beginPath();
      ctx.moveTo(ex - R * 0.16, eyeY + R * 0.04);
      ctx.quadraticCurveTo(ex, eyeY - R * 0.13, ex + R * 0.16, eyeY + R * 0.04);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = Math.max(1, R * 0.065);
      ctx.lineCap = 'round';
      ctx.stroke();
      continue;
    }

    if (sleepy) {
      ctx.beginPath();
      ctx.moveTo(ex - R * 0.16, eyeY);
      ctx.quadraticCurveTo(ex, eyeY + R * 0.13, ex + R * 0.16, eyeY);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = Math.max(1, R * 0.065);
      ctx.lineCap = 'round';
      ctx.stroke();
      continue;
    }

    if (wide) {
      // 大眼仍是实心眼，不描白色眼罩，避免“护目镜”
      var wrx = R * (expr === 'surprised' ? 0.17 : 0.155);
      var wry = R * (expr === 'surprised' ? 0.19 : 0.175);
      var weye = dark ? themeBase.color.card : ink;
      ellipseFill(ctx, ex, eyeY, wrx, wry, weye);
      if (dark) {
        ellipseFill(ctx, ex, eyeY + wry * 0.06, wrx * 0.58, wry * 0.62, ink);
      }
      if (hasDetail) {
        ctx.beginPath();
        ctx.arc(ex - wrx * 0.34, eyeY - wry * 0.38, wry * 0.30, 0, Math.PI * 2);
        ctx.fillStyle = themeBase.color.card;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex + wrx * 0.36, eyeY + wry * 0.34, wry * 0.15, 0, Math.PI * 2);
        ctx.fillStyle = themeBase.color.card;
        ctx.fill();
      }
      continue;
    }

    var rx = R * (style === 'sparkle' ? 0.14 : 0.13);
    var ry = R * (style === 'sparkle' ? 0.16 : 0.15);
    var eyeColor = dark ? themeBase.color.card : ink;
    ellipseFill(ctx, ex, eyeY, rx, ry, eyeColor);

    if (dark) {
      ellipseFill(ctx, ex, eyeY + ry * 0.06, rx * 0.58, ry * 0.62, ink);
    }

    if (hasDetail) {
      var hr = ry * 0.32;
      ctx.beginPath();
      ctx.arc(ex - rx * 0.34, eyeY - ry * 0.38, hr, 0, Math.PI * 2);
      ctx.fillStyle = themeBase.color.card;
      ctx.fill();
      // 第二点高光：让眼睛更明亮，但保持实心眼、不描白圈
      ctx.beginPath();
      ctx.arc(ex + rx * 0.40, eyeY + ry * 0.34, hr * (style === 'sparkle' ? 0.58 : 0.46), 0, Math.PI * 2);
      ctx.fillStyle = themeBase.color.card;
      ctx.fill();
    }

    if (style === 'gentle') {
      ctx.beginPath();
      ctx.moveTo(ex - rx * 1.10, eyeY - ry * 0.20);
      ctx.quadraticCurveTo(ex, eyeY - ry * 1.35, ex + rx * 1.10, eyeY - ry * 0.20);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = Math.max(0.7, R * 0.045);
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }
}

/** 嘴型：smile / w / open / tongue / line / pout / smirk / fang */
function drawCatMouth(ctx, cx, cy, R, mouth, expr, ink, lw, alphaValue, hasDetail) {
  if (expr === 'happy') mouth = 'open';
  else if (expr === 'surprised') mouth = 'open';
  else if (expr === 'sleepy') mouth = 'line';

  var y = cy + R * 0.35;
  var lineW = Math.max(0.8, lw * 0.60);

  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineWidth = lineW;
  ctx.globalAlpha = alphaValue * 0.62;

  if (mouth === 'open') {
    ellipseFill(ctx, cx, cy + R * 0.38, R * 0.075, R * 0.095, ink);
    if (hasDetail) {
      ellipseFill(ctx, cx, cy + R * 0.42, R * 0.048, R * 0.038, themeBase.color.catBlush);
    }
    ctx.globalAlpha = alphaValue;
    return;
  }

  if (mouth === 'tongue') {
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.09, y);
    ctx.quadraticCurveTo(cx, y + R * 0.07, cx + R * 0.09, y);
    ctx.stroke();
    ellipseFill(ctx, cx, y + R * 0.055, R * 0.055, R * 0.065, themeBase.color.catNose);
    ctx.globalAlpha = alphaValue;
    return;
  }

  if (mouth === 'line') {
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.07, y);
    ctx.lineTo(cx + R * 0.07, y);
    ctx.stroke();
    ctx.globalAlpha = alphaValue;
    return;
  }

  if (mouth === 'pout') {
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.075, y + R * 0.02);
    ctx.quadraticCurveTo(cx, y - R * 0.06, cx + R * 0.075, y + R * 0.02);
    ctx.stroke();
    ctx.globalAlpha = alphaValue;
    return;
  }

  if (mouth === 'smirk') {
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.05, y);
    ctx.quadraticCurveTo(cx + R * 0.04, y - R * 0.03, cx + R * 0.11, y - R * 0.07);
    ctx.stroke();
    ctx.globalAlpha = alphaValue;
    return;
  }

  if (mouth === 'fang') {
    // 深色小开口 + 白色小虎牙，浅色口鼻上也看得见
    ellipseFill(ctx, cx, y + R * 0.03, R * 0.105, R * 0.075, ink);
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.055, y - R * 0.035);
    ctx.lineTo(cx - R * 0.015, y + R * 0.055);
    ctx.lineTo(cx + R * 0.025, y - R * 0.035);
    ctx.closePath();
    ctx.fillStyle = themeBase.color.card;
    ctx.fill();
    if (hasDetail) {
      ellipseFill(ctx, cx, y + R * 0.070, R * 0.040, R * 0.025, themeBase.color.catBlush);
    }
    ctx.globalAlpha = alphaValue;
    return;
  }

  if (mouth === 'w') {
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.11, y - R * 0.02);
    ctx.quadraticCurveTo(cx - R * 0.055, y + R * 0.06, cx, y);
    ctx.quadraticCurveTo(cx + R * 0.055, y + R * 0.06, cx + R * 0.11, y - R * 0.02);
    ctx.stroke();
    ctx.globalAlpha = alphaValue;
    return;
  }

  // smile：默认
  ctx.beginPath();
  ctx.moveTo(cx - R * 0.09, y - R * 0.02);
  ctx.quadraticCurveTo(cx, y + R * 0.07, cx + R * 0.09, y - R * 0.02);
  ctx.stroke();
  ctx.globalAlpha = alphaValue;
}

function starPath(ctx, cx, cy, size) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx + size * 0.18, cy - size * 0.18, cx + size, cy);
  ctx.quadraticCurveTo(cx + size * 0.18, cy + size * 0.18, cx, cy + size);
  ctx.quadraticCurveTo(cx - size * 0.18, cy + size * 0.18, cx - size, cy);
  ctx.quadraticCurveTo(cx - size * 0.18, cy - size * 0.18, cx, cy - size);
  ctx.closePath();
}

/** 配饰：铃铛/围巾/眼镜/小花/泪滴/蝴蝶结/星星/叶子/项圈/耳机/小皇冠 */
function drawCatAccessory(ctx, cx, cy, R, type, accColor, ink, hasDetail) {
  var deep = mix(accColor, ink, 0.22);

  if (type === 'bell') {
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.30, cy + R * 0.78);
    ctx.lineTo(cx + R * 0.30, cy + R * 0.78);
    ctx.strokeStyle = accColor;
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.lineCap = 'round';
    ctx.stroke();

    var by = cy + R * 0.95;
    var br = R * 0.105;
    ctx.beginPath();
    ctx.arc(cx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = themeBase.color.coinFace;
    ctx.fill();
    ctx.strokeStyle = themeBase.color.coinDeep;
    ctx.lineWidth = Math.max(0.7, R * 0.04);
    ctx.stroke();
    if (hasDetail) {
      ctx.beginPath();
      ctx.moveTo(cx, by - R * 0.035);
      ctx.lineTo(cx, by + R * 0.035);
      ctx.strokeStyle = themeBase.color.coinDeep;
      ctx.lineWidth = Math.max(0.6, R * 0.025);
      ctx.stroke();
    }
    return;
  }

  if (type === 'scarf') {
    var w = R * 1.04;
    var h = R * 0.20;
    var x = cx - w / 2;
    var y = cy + R * 0.83;
    roundRectPath(ctx, x, y, w, h, h * 0.5);
    ctx.fillStyle = accColor;
    ctx.fill();
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.7, R * 0.03);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx + R * 0.34, y + h / 2, R * 0.075, 0, Math.PI * 2);
    ctx.fillStyle = deep;
    ctx.fill();

    // 一小截围巾尾巴，避免看起来像项圈/奶嘴
    ctx.beginPath();
    ctx.moveTo(cx + R * 0.28, y + h * 0.72);
    ctx.lineTo(cx + R * 0.42, y + h * 0.72);
    ctx.lineTo(cx + R * 0.35, y + h + R * 0.16);
    ctx.closePath();
    ctx.fillStyle = accColor;
    ctx.fill();
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.6, R * 0.025);
    ctx.stroke();
    return;
  }

  if (type === 'glasses') {
    var gdx = R * 0.36;
    var gy = cy - R * 0.02;
    var gr = R * 0.235;
    ctx.strokeStyle = accColor;
    ctx.lineWidth = Math.max(0.8, R * 0.04);
    ctx.fillStyle = alpha(themeBase.color.card, 0.16);
    ctx.beginPath();
    ctx.arc(cx - gdx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + gdx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - gdx + gr, gy);
    ctx.lineTo(cx + gdx - gr, gy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - gdx - gr, gy);
    ctx.lineTo(cx - R * 0.94, gy - R * 0.02);
    ctx.moveTo(cx + gdx + gr, gy);
    ctx.lineTo(cx + R * 0.94, gy - R * 0.02);
    ctx.stroke();
    return;
  }

  if (type === 'flower') {
    var fx = cx - R * 0.56;
    var fy = cy - R * 0.52;
    var pr = R * 0.10;
    var spread = R * 0.085;
    ctx.fillStyle = accColor;
    for (var i = 0; i < 5; i++) {
      var a = -Math.PI / 2 + (Math.PI * 2 / 5) * i;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * spread, fy + Math.sin(a) * spread, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(fx, fy, pr * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = themeBase.color.coinFace;
    ctx.fill();
    return;
  }

  if (type === 'tear') {
    var tx = cx + R * 0.58;
    var ty = cy + R * 0.12;
    ctx.beginPath();
    ctx.moveTo(tx, ty - R * 0.15);
    ctx.quadraticCurveTo(tx + R * 0.12, ty + R * 0.02, tx, ty + R * 0.08);
    ctx.quadraticCurveTo(tx - R * 0.12, ty + R * 0.02, tx, ty - R * 0.15);
    ctx.closePath();
    ctx.fillStyle = accColor;
    ctx.fill();
    if (hasDetail) {
      ctx.beginPath();
      ctx.arc(tx - R * 0.03, ty - R * 0.02, R * 0.028, 0, Math.PI * 2);
      ctx.fillStyle = themeBase.color.card;
      ctx.fill();
    }
    return;
  }

  if (type === 'bow') {
    var bx = cx - R * 0.58;
    var byy = cy - R * 0.56;
    var lw2 = Math.max(0.7, R * 0.03);
    ctx.fillStyle = accColor;
    ctx.strokeStyle = deep;
    ctx.lineWidth = lw2;
    ctx.beginPath();
    ctx.moveTo(bx, byy);
    ctx.quadraticCurveTo(bx - R * 0.17, byy - R * 0.11, bx - R * 0.19, byy + R * 0.02);
    ctx.quadraticCurveTo(bx - R * 0.15, byy + R * 0.10, bx, byy + R * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, byy);
    ctx.quadraticCurveTo(bx + R * 0.17, byy - R * 0.11, bx + R * 0.19, byy + R * 0.02);
    ctx.quadraticCurveTo(bx + R * 0.15, byy + R * 0.10, bx, byy + R * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx, byy + R * 0.01, R * 0.045, 0, Math.PI * 2);
    ctx.fillStyle = themeBase.color.coinFace;
    ctx.fill();
    return;
  }

  if (type === 'star') {
    var sx = cx - R * 0.56;
    var sy = cy - R * 0.54;
    starPath(ctx, sx, sy, R * 0.14);
    ctx.fillStyle = accColor;
    ctx.fill();
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.6, R * 0.025);
    ctx.stroke();
    return;
  }

  if (type === 'leaf') {
    var lx = cx - R * 0.58;
    var ly = cy - R * 0.50;
    var leafColor = mix(accColor, ink, 0.18);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(-0.55);
    ellipseFill(ctx, -R * 0.045, 0, R * 0.055, R * 0.12, leafColor);
    ellipseFill(ctx, R * 0.055, R * 0.04, R * 0.045, R * 0.10, leafColor);
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.5, R * 0.02);
    ctx.beginPath();
    ctx.moveTo(-R * 0.045, -R * 0.10);
    ctx.lineTo(-R * 0.045, R * 0.10);
    ctx.moveTo(R * 0.055, -R * 0.05);
    ctx.lineTo(R * 0.055, R * 0.13);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(lx - R * 0.03, ly + R * 0.08);
    ctx.lineTo(lx + R * 0.02, ly + R * 0.18);
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.6, R * 0.025);
    ctx.stroke();
    return;
  }

  if (type === 'collar') {
    var cw = R * 0.84;
    var ch = R * 0.10;
    roundRectPath(ctx, cx - cw / 2, cy + R * 0.82, cw, ch, ch * 0.5);
    ctx.fillStyle = accColor;
    ctx.fill();
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.6, R * 0.025);
    ctx.stroke();

    var ty2 = cy + R * 0.98;
    ctx.beginPath();
    ctx.moveTo(cx, ty2 - R * 0.07);
    ctx.lineTo(cx + R * 0.07, ty2);
    ctx.lineTo(cx, ty2 + R * 0.07);
    ctx.lineTo(cx - R * 0.07, ty2);
    ctx.closePath();
    ctx.fillStyle = themeBase.color.coinFace;
    ctx.fill();
    ctx.strokeStyle = themeBase.color.coinDeep;
    ctx.lineWidth = Math.max(0.6, R * 0.025);
    ctx.stroke();
    return;
  }

  if (type === 'headphones') {
    var hw = R * 0.84;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy - R * 0.06);
    ctx.quadraticCurveTo(cx, cy - R * 1.28, cx + hw, cy - R * 0.06);
    ctx.strokeStyle = accColor;
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.lineCap = 'round';
    ctx.stroke();

    var cupW = R * 0.20;
    var cupH = R * 0.32;
    var cupY = cy - R * 0.22;
    roundRectPath(ctx, cx - hw - cupW * 0.5, cupY, cupW, cupH, R * 0.07);
    ctx.fillStyle = accColor;
    ctx.fill();
    ctx.strokeStyle = deep;
    ctx.lineWidth = Math.max(0.7, R * 0.03);
    ctx.stroke();
    roundRectPath(ctx, cx + hw - cupW * 0.5, cupY, cupW, cupH, R * 0.07);
    ctx.fillStyle = accColor;
    ctx.fill();
    ctx.stroke();
    if (hasDetail) {
      roundRectPath(ctx, cx - hw - cupW * 0.3, cupY + cupH * 0.18, cupW * 0.6, cupH * 0.62, R * 0.04);
      ctx.fillStyle = alpha(themeBase.color.card, 0.45);
      ctx.fill();
      roundRectPath(ctx, cx + hw - cupW * 0.3, cupY + cupH * 0.18, cupW * 0.6, cupH * 0.62, R * 0.04);
      ctx.fill();
    }
    return;
  }

  if (type === 'crown') {
    var cy2 = cy - R * 0.86;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.23, cy2);
    ctx.lineTo(cx - R * 0.18, cy2 - R * 0.25);
    ctx.lineTo(cx - R * 0.06, cy2 - R * 0.10);
    ctx.lineTo(cx, cy2 - R * 0.30);
    ctx.lineTo(cx + R * 0.06, cy2 - R * 0.10);
    ctx.lineTo(cx + R * 0.18, cy2 - R * 0.25);
    ctx.lineTo(cx + R * 0.23, cy2);
    ctx.closePath();
    ctx.fillStyle = themeBase.color.coinFace;
    ctx.fill();
    ctx.strokeStyle = themeBase.color.coinDeep;
    ctx.lineWidth = Math.max(0.7, R * 0.03);
    ctx.stroke();
    if (hasDetail) {
      ctx.beginPath();
      ctx.arc(cx, cy2 - R * 0.06, R * 0.03, 0, Math.PI * 2);
      ctx.fillStyle = themeBase.color.catNose;
      ctx.fill();
    }
    return;
  }
}

/**
 * 软萌日系贴纸猫头。size 为外接框宽度，头部略大、占满框。
 * 参数：cat.ear / eyes / mouth / pattern / accessory / acc；
 * 浅色猫用暖棕细线，深色猫自动换浅色轮廓；大图用一次渐变做柔光，
 * 棋盘小图用平涂，避免大量猫头每帧创建渐变对象。
 * opts.expression: normal / happy / surprised / sleepy。
 * 优先绘制 assets/cats/<id>.png 运行时贴图；图片未就绪或加载失败时回退参数化猫头。
 * 贴图为静态表情，expression/ink 只影响程序化回退；opts.alpha 对两者都生效。
 */
function catFace(r, cx, cy, size, cat, opts) {
  var ctx = r.ctx;
  var R = size * 0.37;
  var ink = (opts && opts.ink) || themeBase.color.catInk;
  var base = cat.base;
  var dark = luminance(base) < 0.45;
  // 统一暖棕细线；深色脸改用暖白轮廓保证可读性
  var line = dark ? mix(base, themeBase.color.card, 0.62) : themeBase.color.catLine;
  var detailInk = dark ? ink : themeBase.color.catLine;
  var lw = Math.max(1, R * 0.065);
  var alphaValue = (opts && opts.alpha != null) ? opts.alpha : 1;
  var img = (cat && cat.id) ? catArt.get(cat.id) : null;

  // 贴图已按 384 画布归一化（内容宽度约 76%），与程序化猫头宽度对齐；
  // 图片是静态表情，expression/ink 只对程序化回退生效。图片未就绪或失败时走下面的原绘制。
  if (img) {
    ctx.save();
    ctx.globalAlpha = alphaValue;
    ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();
    return;
  }

  var expr = pick(opts && opts.expression, CAT_EXPRESSIONS, 'normal');
  var ear = pick(cat.ear, CAT_EARS, 'point');
  var eyeStyle = pick(cat.eyes, CAT_EYES, 'dot');
  var mouthStyle = pick(cat.mouth, CAT_MOUTHS, 'smile');
  var pattern = pick(cat.pattern, CAT_PATTERNS, 'plain');
  var accessory = pick(cat.accessory, CAT_ACCESSORIES, '');
  var accColor = token(cat.acc, themeBase.color.cta);
  var patch = cat.patch || themeBase.color.card;
  var patch2 = cat.patch2 || patch;
  var inner = cat.inner || themeBase.color.catInner;
  var hasDetail = R > 8;

  ctx.save();
  ctx.globalAlpha = alphaValue;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  drawCatEar(ctx, cx, cy, R, -1, ear, base, inner, line, lw);
  drawCatEar(ctx, cx, cy, R, 1, ear, base, inner, line, lw);

  headPath(ctx, cx, cy, R);
  ctx.fillStyle = base;
  ctx.fill();

  // 底色 + 左上柔光 + 下半脸浅暗面；斑纹压在光影之上。
  // 大图用一次渐变做柔光，棋盘小图用平涂，避免每只猫都创建渐变对象。
  ctx.save();
  headPath(ctx, cx, cy, R);
  ctx.clip();
  ctx.globalAlpha = alphaValue;
  if (size > 64) {
    var hx = cx - R * 0.28;
    var hy = cy - R * 0.44;
    var hg = ctx.createRadialGradient(hx, hy, R * 0.06, hx, hy, R * 0.92);
    hg.addColorStop(0, alpha(themeBase.color.card, 0.17));
    hg.addColorStop(0.58, alpha(themeBase.color.card, 0.055));
    hg.addColorStop(1, alpha(themeBase.color.card, 0));
    ctx.fillStyle = hg;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    var shade = mix(base, ink, 0.10);
    var sg = ctx.createLinearGradient(0, cy - R * 0.12, 0, cy + R * 1.02);
    sg.addColorStop(0, alpha(shade, 0));
    sg.addColorStop(0.62, alpha(shade, 0.13));
    sg.addColorStop(1, alpha(shade, 0.24));
    ctx.fillStyle = sg;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  } else {
    ctx.globalAlpha = alphaValue * 0.10;
    ellipseFill(ctx, cx - R * 0.28, cy - R * 0.42, R * 0.62, R * 0.36, themeBase.color.card);
    ctx.globalAlpha = alphaValue * 0.22;
    ellipseFill(ctx, cx, cy + R * 0.66, R * 0.82, R * 0.32, mix(base, ink, 0.10));
  }
  ctx.globalAlpha = alphaValue;
  drawCatPattern(ctx, cx, cy, R, pattern, patch, patch2, ink, base);
  ctx.restore();

  drawCatEyes(ctx, cx, cy, R, eyeStyle, expr, ink, base, hasDetail);

  // 鼻子
  ctx.beginPath();
  ctx.moveTo(cx - R * 0.07, cy + R * 0.21);
  ctx.lineTo(cx + R * 0.07, cy + R * 0.21);
  ctx.lineTo(cx, cy + R * 0.28);
  ctx.closePath();
  ctx.fillStyle = themeBase.color.catNose;
  ctx.fill();

  drawCatMouth(ctx, cx, cy, R, mouthStyle, expr, detailInk, lw, alphaValue, hasDetail);

  // 腮红
  if (hasDetail) {
    ctx.fillStyle = themeBase.color.catBlush;
    ctx.globalAlpha = alphaValue * (dark ? 0.68 : 0.42);
    ctx.beginPath(); ctx.arc(cx - R * 0.62, cy + R * 0.27, R * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + R * 0.62, cy + R * 0.27, R * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = alphaValue;
  }

  // 胡须（只在大尺寸显示，避免小图变乱）
  if (size > 48) {
    ctx.strokeStyle = line;
    ctx.lineWidth = Math.max(0.7, R * 0.04);
    ctx.globalAlpha = alphaValue * (dark ? 0.45 : 0.28);
    for (var i = 0; i < 2; i++) {
      var wy = cy + R * (0.12 + i * 0.14);
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.80, wy);
      ctx.lineTo(cx - R * 1.14, wy - R * 0.06);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + R * 0.80, wy);
      ctx.lineTo(cx + R * 1.14, wy - R * 0.06);
      ctx.stroke();
    }
    ctx.globalAlpha = alphaValue;
  }

  // 轮廓（最后描，压住斑纹边缘）
  headPath(ctx, cx, cy, R);
  ctx.strokeStyle = line;
  ctx.lineWidth = lw;
  ctx.stroke();

  if (accessory) drawCatAccessory(ctx, cx, cy, R, accessory, accColor, detailInk, hasDetail);

  ctx.restore();
}

/* ---------------- 猫咪庆祝贴纸 ---------------- */

/** 圆润爱心：与贴纸猫头同一套圆角、白边与暖棕细线 */
function heartPath(ctx, cx, cy, s) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.92);
  ctx.bezierCurveTo(cx - s * 0.18, cy + s * 0.62, cx - s * 1.02, cy + s * 0.18,
    cx - s * 0.92, cy - s * 0.30);
  ctx.bezierCurveTo(cx - s * 0.84, cy - s * 0.82, cx - s * 0.16, cy - s * 0.86,
    cx, cy - s * 0.40);
  ctx.bezierCurveTo(cx + s * 0.16, cy - s * 0.86, cx + s * 0.84, cy - s * 0.82,
    cx + s * 0.92, cy - s * 0.30);
  ctx.bezierCurveTo(cx + s * 1.02, cy + s * 0.18, cx + s * 0.18, cy + s * 0.62,
    cx, cy + s * 0.92);
  ctx.closePath();
}

/**
 * 庆祝贴纸的固定排布：只环绕猫头外侧，不覆盖五官。
 * 半径/偏移都以猫头外接框 size 为单位，绘制层不再另写绝对坐标。
 */
var CAT_JOY = [
  { shape: 'star', x: -0.49, y: -0.44, r: 0.088, rot: -0.22, color: 'coinFace', phase: 0.0 },
  { shape: 'heart', x: 0.47, y: -0.43, r: 0.080, rot: 0.18, color: 'catBlush', phase: 1.7 },
  { shape: 'star', x: 0.56, y: 0.03, r: 0.055, rot: 0.40, color: 'brand', phase: 3.1 },
  { shape: 'dot', x: -0.56, y: 0.08, r: 0.034, rot: 0, color: 'success', phase: 4.4 },
  { shape: 'star', x: -0.33, y: -0.59, r: 0.042, rot: 0.55, color: 'coinFace', phase: 5.2 },
  { shape: 'heart', x: 0.50, y: 0.27, r: 0.045, rot: -0.26, color: 'catBlush', phase: 2.3 }
];

function joySticker(ctx, shape, size, color, alphaValue) {
  ctx.beginPath();
  if (shape === 'heart') heartPath(ctx, 0, 0, size);
  else if (shape === 'dot') ctx.arc(0, 0, size, 0, Math.PI * 2);
  else starPath(ctx, 0, 0, size);
  ctx.closePath();

  // 先描一圈白，再填色，最后内描暖棕：模拟猫咪贴图自带的白贴纸边。
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, size * 0.34);
  ctx.strokeStyle = themeBase.color.card;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(0.6, size * 0.075);
  ctx.strokeStyle = themeBase.color.catLine;
  ctx.stroke();

  // 左上柔光高光，和猫头的大图柔光方向一致；小贴纸不画，避免糊成一团。
  if (size > 4.5) {
    ctx.save();
    ctx.globalAlpha = alphaValue * 0.55;
    ellipseFill(ctx, -size * 0.28, -size * 0.34, size * 0.18, size * 0.10,
      themeBase.color.card);
    ctx.restore();
  }
}

/**
 * 猫咪庆祝层：把星星/爱心/小圆点画在猫头后面，不改变贴图表情。
 * opts.t 控制轻微浮动，opts.motion=false（降低动效）时保持静止；
 * opts.scale 供入场弹入使用，opts.alpha 与调用方 globalAlpha 相乘。
 */
function catJoy(r, cx, cy, size, opts) {
  var ctx = r.ctx;
  var alphaValue = (opts && opts.alpha != null) ? opts.alpha : 1;
  var inherited = ctx.globalAlpha == null ? 1 : ctx.globalAlpha;
  var t = (opts && opts.t) || 0;
  var motion = !(opts && opts.motion === false);
  var scale = (opts && opts.scale != null) ? opts.scale : 1;

  ctx.save();
  for (var i = 0; i < CAT_JOY.length; i++) {
    var it = CAT_JOY[i];
    var fx = motion ? Math.cos(t * 1.3 + it.phase) * size * 0.004 : 0;
    var fy = motion ? Math.sin(t * 1.9 + it.phase) * size * 0.008 : 0;
    var pulse = motion ? 1 + Math.sin(t * 2.2 + it.phase) * 0.035 : 1;
    var turn = it.rot + (motion ? Math.sin(t * 1.5 + it.phase) * 0.03 : 0);
    var a = inherited * alphaValue;

    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(cx + it.x * size + fx, cy + it.y * size + fy);
    ctx.rotate(turn);
    joySticker(ctx, it.shape, it.r * size * scale * pulse,
      token(it.color, themeBase.color.cta), a);
    ctx.restore();
  }
  ctx.restore();
}

/* ---------------- X 标记 ---------------- */

/** X 的几何与两笔进度，供通用 X 与棋盘 X 共用 */
function xShape(size, progress) {
  var p = progress == null ? 1 : Math.max(0, Math.min(1, progress));
  return {
    half: size * 0.26,
    p1: Math.min(1, p * 2),
    p2: Math.max(0, p * 2 - 1),
    lw: Math.max(2, size * 0.17)
  };
}

function strokeX(ctx, cx, cy, g, dx, dy, stroke, width, alphaValue) {
  if (!g.p1 && !g.p2) return;
  ctx.save();
  ctx.globalAlpha = alphaValue;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (g.p1 > 0) {
    ctx.moveTo(cx - g.half + dx, cy - g.half + dy);
    ctx.lineTo(cx - g.half + dx + g.half * 2 * g.p1, cy - g.half + dy + g.half * 2 * g.p1);
  }
  if (g.p2 > 0) {
    ctx.moveTo(cx + g.half + dx, cy - g.half + dy);
    ctx.lineTo(cx + g.half + dx - g.half * 2 * g.p2, cy - g.half + dy + g.half * 2 * g.p2);
  }
  ctx.stroke();
  ctx.restore();
}

function xMark(r, cx, cy, size, color) {
  drawX(r, cx, cy, size, color, 1);
}

/** 逐笔显现的 X：p1/p2 分别为两笔的进度，1 为完整 */
function drawX(r, cx, cy, size, color, progress) {
  var ctx = r.ctx;
  var g = xShape(size, progress);
  var shadow = size >= 18 ? Math.max(0.8, size * 0.025) : 0;

  // 轻投影：让 X 从色块上“浮”起来，小图（规则示意）不画
  if (shadow) strokeX(ctx, cx, cy, g, 0, shadow, themeBase.color.ink, g.lw, 0.14);
  strokeX(ctx, cx, cy, g, 0, 0, color, g.lw, 1);
}

function xMarkPartial(r, cx, cy, size, color, progress) {
  drawX(r, cx, cy, size, color, progress);
}

/**
 * 棋盘格与操作示例里的 X：统一白色主笔 + 深棕细描边。
 * 与通用 xMark 分开，避免影响关闭按钮、规则小图里的同款细笔画。
 */
function xMarkTile(r, cx, cy, size) {
  xMarkTilePartial(r, cx, cy, size, 1);
}

function xMarkTilePartial(r, cx, cy, size, progress) {
  var ctx = r.ctx;
  var g = xShape(size, progress);
  var edge = Math.max(1, size * 0.035);
  strokeX(ctx, cx, cy, g, 0, 0, themeBase.color.xDark, g.lw + edge * 2, 1);
  strokeX(ctx, cx, cy, g, 0, 0, themeBase.color.xLight, g.lw, 1);
}

/* ---------------- 图标 ---------------- */

/**
 * 无描边圆形图标按钮：白底 + 居中图标。
 * 各页顶栏统一走这里，避免每个页面各画一套“白圆 + 描边”。
 */
function iconCircle(r, cx, cy, radius, fill, icon, size, color) {
  r.circle(cx, cy, radius, fill);
  if (icon) icon(r, cx, cy, size || radius * 0.9, color || themeBase.color.text);
}

function iconBack(r, cx, cy, size, color) {
  var L = size * 0.30;
  r.line(cx + L * 0.45, cy - L, cx - L * 0.42, cy, color, Math.max(2, size * 0.13));
  r.line(cx - L * 0.42, cy, cx + L * 0.45, cy + L, color, Math.max(2, size * 0.13));
}

function iconGear(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var body = size * 0.21;
  var toothW = size * 0.15;
  var toothH = size * 0.14;
  var toothR = size * 0.31;

  // 齿块：围绕中心环均匀排布，比放射线更像齿轮
  ctx.save();
  ctx.fillStyle = color;
  for (var i = 0; i < 8; i++) {
    var a = (Math.PI * 2 / 8) * i;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * toothR, cy + Math.sin(a) * toothR);
    ctx.rotate(a);
    ctx.fillRect(-toothW / 2, -toothH / 2, toothW, toothH);
    ctx.restore();
  }
  ctx.restore();

  r.strokeCircle(cx, cy, body, color, Math.max(1.5, size * 0.14));
}

function iconUndo(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var rad = size * 0.28;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.8, size * 0.10);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, rad, Math.PI * 0.72, Math.PI * 2.25, false);
  ctx.stroke();

  var ax = cx + Math.cos(Math.PI * 0.72) * rad;
  var ay = cy + Math.sin(Math.PI * 0.72) * rad;
  ctx.beginPath();
  ctx.moveTo(ax + size * 0.10, ay - size * 0.10);
  ctx.lineTo(ax, ay + size * 0.05);
  ctx.lineTo(ax - size * 0.13, ay - size * 0.04);
  ctx.stroke();
  ctx.restore();
}

/** 重开：上下两段带箭头的圆弧，和撤销的开口弧区分开 */
function iconRestart(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var rad = size * 0.27;
  var len = size * 0.13;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.7, size * 0.095);
  ctx.lineCap = 'round';

  function arcArrow(a0, a1) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, a0, a1, false);
    ctx.stroke();

    var tx = cx + Math.cos(a1) * rad;
    var ty = cy + Math.sin(a1) * rad;
    var dir = a1 + Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(tx + Math.cos(dir + 2.4) * len, ty + Math.sin(dir + 2.4) * len);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx + Math.cos(dir - 2.4) * len, ty + Math.sin(dir - 2.4) * len);
    ctx.stroke();
  }

  arcArrow(Math.PI * 1.10, Math.PI * 1.85);
  arcArrow(Math.PI * 0.10, Math.PI * 0.85);
  ctx.restore();
}

function iconEraser(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.52;
  var h = size * 0.34;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.55);
  r.roundPath(-w / 2, -h / 2, w, h, h * 0.35);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.6, size * 0.09);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-w * 0.05, -h / 2);
  ctx.lineTo(-w * 0.05, h / 2);
  ctx.stroke();
  ctx.restore();
}

function iconBulb(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var rad = size * 0.19;
  r.strokeCircle(cx, cy - size * 0.06, rad, color, Math.max(1.6, size * 0.09));
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.6, size * 0.09);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - rad * 0.55, cy + size * 0.17);
  ctx.lineTo(cx + rad * 0.55, cy + size * 0.17);
  ctx.moveTo(cx - rad * 0.45, cy + size * 0.26);
  ctx.lineTo(cx + rad * 0.45, cy + size * 0.26);
  ctx.stroke();
}

/** 排除：四格棋盘，两格打叉，表示一次批量标空 */
function iconExclude(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var d = size * 0.66;
  var half = d / 2;
  var lw = Math.max(1.4, size * 0.07);
  r.strokeRoundRect(cx - half, cy - half, d, d, size * 0.08, color, lw);
  r.line(cx, cy - half, cx, cy + half, color, lw);
  r.line(cx - half, cy, cx + half, cy, color, lw);

  var arm = d * 0.16;
  var xw = Math.max(1.6, size * 0.075);
  function miniX(x0, y0) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = xw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0 - arm, y0 - arm);
    ctx.lineTo(x0 + arm, y0 + arm);
    ctx.moveTo(x0 + arm, y0 - arm);
    ctx.lineTo(x0 - arm, y0 + arm);
    ctx.stroke();
    ctx.restore();
  }
  miniX(cx - d * 0.25, cy - d * 0.25);
  miniX(cx + d * 0.25, cy + d * 0.25);
}

/** 音效：小喇叭 + 两道柔和声波 */
function iconSound(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var u = size * 0.5;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.42, cy - u * 0.15);
  ctx.lineTo(cx - u * 0.14, cy - u * 0.15);
  ctx.lineTo(cx + u * 0.06, cy - u * 0.40);
  ctx.lineTo(cx + u * 0.06, cy + u * 0.40);
  ctx.lineTo(cx - u * 0.14, cy + u * 0.15);
  ctx.lineTo(cx - u * 0.42, cy + u * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.075);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx + u * 0.06, cy, u * 0.24, -0.72, 0.72);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + u * 0.06, cy, u * 0.45, -0.68, 0.68);
  ctx.stroke();
  ctx.restore();
}

/** 降低动效：三条速度线 + 一颗安静的小圆点 */
function iconMotion(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var u = size * 0.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.6, size * 0.085);
  ctx.lineCap = 'round';
  for (var i = 0; i < 3; i++) {
    var y = cy - u * 0.26 + i * u * 0.26;
    var len = u * (0.62 - i * 0.10);
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.42, y);
    ctx.lineTo(cx - u * 0.42 + len, y);
    ctx.stroke();
  }
  r.circle(cx + u * 0.30, cy, u * 0.13, color);
  ctx.restore();
}

/** 左手工具栏：一排按钮 + 左上箭头，表示整体镜像 */
function iconLeftHand(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var u = size * 0.5;
  r.strokeRoundRect(cx - u * 0.42, cy - u * 0.30, u * 0.84, u * 0.34,
    u * 0.11, color, Math.max(1.5, size * 0.075));
  for (var i = 0; i < 3; i++) {
    r.circle(cx - u * 0.24 + i * u * 0.24, cy - u * 0.13, u * 0.035, color);
  }
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.075);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.22, cy + u * 0.30);
  ctx.lineTo(cx - u * 0.20, cy + u * 0.30);
  ctx.moveTo(cx - u * 0.20, cy + u * 0.30);
  ctx.lineTo(cx - u * 0.08, cy + u * 0.19);
  ctx.moveTo(cx - u * 0.20, cy + u * 0.30);
  ctx.lineTo(cx - u * 0.08, cy + u * 0.41);
  ctx.stroke();
  ctx.restore();
}

function iconPaw(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var u = size * 0.5;
  ellipseFill(ctx, cx, cy + u * 0.22, u * 0.34, u * 0.28, color);
  var toes = [
    { x: -0.42, y: -0.16, rx: 0.13, ry: 0.16 },
    { x: -0.15, y: -0.34, rx: 0.13, ry: 0.16 },
    { x: 0.15, y: -0.34, rx: 0.13, ry: 0.16 },
    { x: 0.42, y: -0.16, rx: 0.13, ry: 0.16 }
  ];
  for (var i = 0; i < toes.length; i++) {
    var t = toes[i];
    ellipseFill(ctx, cx + u * t.x, cy + u * t.y, u * t.rx, u * t.ry, color);
  }
}

function iconCoin(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var rad = size * 0.40;
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.fillStyle = color || themeBase.color.coinFace;
  ctx.fill();
  r.strokeCircle(cx, cy, rad * 0.72, themeBase.color.coinDeep, Math.max(1, size * 0.07));
  ellipseFill(ctx, cx, cy, rad * 0.16, rad * 0.20, themeBase.color.coinDeep);
}

function iconLock(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.46;
  var h = size * 0.36;
  r.roundRect(cx - w / 2, cy - h * 0.05, w, h, size * 0.09, color);
  ctx.beginPath();
  ctx.arc(cx, cy - h * 0.08, w * 0.27, Math.PI, 0, false);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.6, size * 0.08);
  ctx.stroke();
}

/** 隐私：盾牌 + 对勾 */
function iconShield(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.42;
  var h = size * 0.50;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.08);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.55);
  ctx.quadraticCurveTo(cx + w * 0.38, cy - h * 0.40, cx + w * 0.50, cy - h * 0.34);
  ctx.lineTo(cx + w * 0.50, cy + h * 0.02);
  ctx.quadraticCurveTo(cx + w * 0.48, cy + h * 0.30, cx, cy + h * 0.55);
  ctx.quadraticCurveTo(cx - w * 0.48, cy + h * 0.30, cx - w * 0.50, cy + h * 0.02);
  ctx.lineTo(cx - w * 0.50, cy - h * 0.34);
  ctx.quadraticCurveTo(cx - w * 0.38, cy - h * 0.40, cx, cy - h * 0.55);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.18, cy);
  ctx.lineTo(cx - w * 0.04, cy + h * 0.15);
  ctx.lineTo(cx + w * 0.22, cy - h * 0.14);
  ctx.stroke();
  ctx.restore();
}

function iconCheck(r, cx, cy, size, color) {
  var ctx = r.ctx;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.22, cy + size * 0.02);
  ctx.lineTo(cx - size * 0.05, cy + size * 0.19);
  ctx.lineTo(cx + size * 0.24, cy - size * 0.18);
  ctx.stroke();
}

function iconCalendar(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.52;
  var h = size * 0.48;
  var x = cx - w / 2;
  var y = cy - h / 2 + size * 0.04;
  r.strokeRoundRect(x, y, w, h, size * 0.08, color, Math.max(1.4, size * 0.075));
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.4, size * 0.075);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.28);
  ctx.lineTo(x + w, y + h * 0.28);
  ctx.moveTo(x + w * 0.28, y - size * 0.06);
  ctx.lineTo(x + w * 0.28, y + size * 0.04);
  ctx.moveTo(x + w * 0.72, y - size * 0.06);
  ctx.lineTo(x + w * 0.72, y + size * 0.04);
  ctx.stroke();
  r.circle(cx - w * 0.18, y + h * 0.62, size * 0.045, color);
  r.circle(cx + w * 0.18, y + h * 0.62, size * 0.045, color);
}

/** 签到入口：日历页 + 橙色对勾印章 */
function iconCheckin(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.52;
  var h = size * 0.46;
  var x = cx - w / 2;
  var y = cy - h / 2 + size * 0.03;
  var lw = Math.max(1.5, size * 0.08);

  r.strokeRoundRect(x, y, w, h, size * 0.11, color, lw);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + lw * 0.3, y + h * 0.32);
  ctx.lineTo(x + w - lw * 0.3, y + h * 0.32);
  ctx.moveTo(x + w * 0.30, y - size * 0.055);
  ctx.lineTo(x + w * 0.30, y + size * 0.035);
  ctx.moveTo(x + w * 0.70, y - size * 0.055);
  ctx.lineTo(x + w * 0.70, y + size * 0.035);
  ctx.stroke();
  ctx.restore();

  // 右下角小印章：橙色圆底 + 白色对勾，成为签到的识别点
  var sr = size * 0.14;
  var sx = x + w * 0.70;
  var sy = y + h * 0.70;
  r.circle(sx, sy, sr, themeBase.color.cta);
  ctx.save();
  ctx.strokeStyle = themeBase.color.textOnColor;
  ctx.lineWidth = Math.max(1.3, size * 0.075);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(sx - sr * 0.48, sy + sr * 0.03);
  ctx.lineTo(sx - sr * 0.12, sy + sr * 0.33);
  ctx.lineTo(sx + sr * 0.50, sy - sr * 0.30);
  ctx.stroke();
  ctx.restore();
}

/** 游戏圈入口：带尾巴的对话气泡 + 三个点，区别于签到日历与设置齿轮 */
function iconGameClub(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.60;
  var h = size * 0.46;
  var x = cx - w / 2;
  var y = cy - h / 2 - size * 0.03;
  var lw = Math.max(1.4, size * 0.075);

  r.strokeRoundRect(x, y, w, h, size * 0.14, color, lw);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.28, y + h);
  ctx.lineTo(x + w * 0.24, y + h + size * 0.13);
  ctx.lineTo(x + w * 0.48, y + h);
  ctx.stroke();
  ctx.restore();

  var dotR = size * 0.045;
  var dotY = y + h * 0.50;
  for (var i = 0; i < 3; i++) {
    r.circle(x + w * (0.30 + i * 0.20), dotY, dotR, color);
  }
}

/** 分享入口：托盘 + 向上箭头 */
function iconShare(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.62;
  var h = size * 0.34;
  var x = cx - w / 2;
  var y = cy + h * 0.20;
  var lw = Math.max(1.5, size * 0.10);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 托盘：上沿开口，底部圆角
  ctx.beginPath();
  ctx.moveTo(x, cy + size * 0.06);
  ctx.lineTo(x, y + h * 0.50);
  ctx.quadraticCurveTo(x, y + h, x + w * 0.20, y + h);
  ctx.lineTo(x + w * 0.80, y + h);
  ctx.quadraticCurveTo(x + w, y + h, x + w, y + h * 0.50);
  ctx.lineTo(x + w, cy + size * 0.06);
  ctx.stroke();

  // 向上箭头
  ctx.beginPath();
  ctx.moveTo(cx, cy + size * 0.18);
  ctx.lineTo(cx, cy - size * 0.40);
  ctx.moveTo(cx - size * 0.20, cy - size * 0.20);
  ctx.lineTo(cx, cy - size * 0.42);
  ctx.lineTo(cx + size * 0.20, cy - size * 0.20);
  ctx.stroke();
  ctx.restore();
}

/** 海报入口：相框 + 小爪印，与分享托盘区分 */
function iconPoster(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.62;
  var h = size * 0.54;
  var x = cx - w / 2;
  var y = cy - h / 2 + size * 0.02;
  var lw = Math.max(1.4, size * 0.075);

  r.strokeRoundRect(x, y, w, h, size * 0.10, color, lw);

  r.circle(x + w * 0.26, y + h * 0.28, size * 0.055, color);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.12, y + h * 0.78);
  ctx.lineTo(x + w * 0.38, y + h * 0.50);
  ctx.lineTo(x + w * 0.56, y + h * 0.68);
  ctx.lineTo(x + w * 0.72, y + h * 0.54);
  ctx.lineTo(x + w * 0.90, y + h * 0.78);
  ctx.stroke();
  ctx.restore();

  iconPaw(r, cx, y + h * 0.80, size * 0.24, color);
}

function iconClock(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var rad = size * 0.38;
  r.strokeCircle(cx, cy, rad, color, Math.max(1.2, size * 0.085));
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, size * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - rad * 0.52);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx + rad * 0.40, cy + rad * 0.18);
  ctx.stroke();
}

function iconTicket(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.56;
  var h = size * 0.36;
  var x = cx - w / 2;
  var y = cy - h / 2;
  r.strokeRoundRect(x, y, w, h, size * 0.06, color, Math.max(1.4, size * 0.075));
  // 票根分隔：用两个小圆点代替虚线，兼容性更好
  r.line(cx + w * 0.12, y + h * 0.22, cx + w * 0.12, y + h * 0.78, color, Math.max(1.2, size * 0.06), 'round');
  r.circle(cx + w * 0.12, y + h * 0.12, size * 0.03, color);
  r.circle(cx + w * 0.12, y + h * 0.88, size * 0.03, color);
  r.line(cx - w * 0.28, cy, cx - w * 0.04, cy, color, Math.max(1.4, size * 0.075), 'round');
}

/** 好友排行入口：奖杯，杯身 + 双侧把手 + 底座 */
function iconTrophy(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.36;
  var top = cy - size * 0.40;
  var bowlH = size * 0.34;
  var lw = Math.max(1.5, size * 0.085);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 杯身：上宽下收
  ctx.beginPath();
  ctx.moveTo(cx - w, top);
  ctx.lineTo(cx + w, top);
  ctx.quadraticCurveTo(cx + w, top + bowlH, cx, top + bowlH);
  ctx.quadraticCurveTo(cx - w, top + bowlH, cx - w, top);
  ctx.stroke();

  // 双侧把手
  ctx.beginPath();
  ctx.arc(cx - w - size * 0.03, top + bowlH * 0.34, size * 0.14,
    Math.PI * 0.52, Math.PI * 1.48, false);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + w + size * 0.03, top + bowlH * 0.34, size * 0.14,
    Math.PI * -0.48, Math.PI * 0.48, false);
  ctx.stroke();

  // 杯脚与底座
  ctx.beginPath();
  ctx.moveTo(cx, top + bowlH);
  ctx.lineTo(cx, top + bowlH + size * 0.12);
  ctx.moveTo(cx - size * 0.16, top + bowlH + size * 0.12);
  ctx.lineTo(cx + size * 0.16, top + bowlH + size * 0.12);
  ctx.moveTo(cx - size * 0.22, top + bowlH + size * 0.20);
  ctx.lineTo(cx + size * 0.22, top + bowlH + size * 0.20);
  ctx.stroke();
  ctx.restore();
}

function iconFlame(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.38;
  var h = size * 0.54;
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.55);
  ctx.bezierCurveTo(cx + w * 0.8, cy - h * 0.12, cx + w * 0.55, cy + h * 0.30, cx, cy + h * 0.48);
  ctx.bezierCurveTo(cx - w * 0.55, cy + h * 0.30, cx - w * 0.8, cy - h * 0.12, cx, cy - h * 0.55);
  ctx.fillStyle = color;
  ctx.fill();
}

function iconStar(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var R = size * 0.46;
  ctx.beginPath();
  for (var i = 0; i < 10; i++) {
    var a = -Math.PI / 2 + i * Math.PI / 5;
    var rad = i % 2 === 0 ? R : R * 0.46;
    var px = cx + Math.cos(a) * rad;
    var py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function iconBag(r, cx, cy, size, color) {
  var ctx = r.ctx;
  var w = size * 0.50;
  var h = size * 0.42;
  var x = cx - w / 2;
  var y = cy - h * 0.20;
  r.roundRect(x, y, w, h, size * 0.10, color);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.4, size * 0.08);
  ctx.beginPath();
  ctx.arc(cx, y, w * 0.24, Math.PI, 0, false);
  ctx.stroke();
}

/* ---------------- 规则卡小示意图 ---------------- */

/**
 * kind: 1 每区一猫 / 2 行列各一 / 3 猫不相邻
 */
function ruleIcon(r, kind, cx, cy, size, accent, ink) {
  var ctx = r.ctx;
  var cell = size / 3;
  var x0 = cx - size / 2;
  var y0 = cy - size / 2;
  var inner = Math.max(1.5, cell - 2);
  var i;

  // 网格
  ctx.save();
  ctx.strokeStyle = alpha(ink || themeBase.color.text, 0.16);
  ctx.lineWidth = 1;
  for (i = 1; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(x0 + cell * i, y0);
    ctx.lineTo(x0 + cell * i, y0 + size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0, y0 + cell * i);
    ctx.lineTo(x0 + size, y0 + cell * i);
    ctx.stroke();
  }
  ctx.restore();

  function dot(cr, cc, color) {
    r.roundRect(x0 + cc * cell + 1, y0 + cr * cell + 1, inner, inner, 3, color);
  }
  function cross(cr, cc, color) {
    var px = x0 + cc * cell + cell / 2;
    var py = y0 + cr * cell + cell / 2;
    xMark(r, px, py, cell * 0.86, color);
  }

  if (kind === 1) {
    dot(1, 1, accent);
  } else if (kind === 2) {
    dot(1, 1, accent);
    cross(0, 1, alpha(themeBase.color.text, 0.35));
    cross(2, 1, alpha(themeBase.color.text, 0.35));
  } else {
    dot(0, 0, accent);
    cross(0, 1, alpha(themeBase.color.text, 0.35));
    cross(1, 0, alpha(themeBase.color.text, 0.35));
  }
}

/* ---------------- 底部色带 ---------------- */

function waveBand(r, x, y, w, h, color, color2) {
  var ctx = r.ctx;
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.20);
  ctx.bezierCurveTo(x + w * 0.26, y - h * 0.10, x + w * 0.56, y + h * 0.08, x + w, y + h * 0.16);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();

  if (color2) {
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.36);
    ctx.bezierCurveTo(x + w * 0.32, y + h * 0.16, x + w * 0.62, y + h * 0.30, x + w, y + h * 0.40);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = color2;
    ctx.fill();
  }
}

module.exports = {
  hexToRgb: hexToRgb,
  luminance: luminance,
  xColorFor: xColorFor,
  alpha: alpha,
  mix: mix,
  ellipseFill: ellipseFill,
  softShadow: softShadow,
  stickerBadge: stickerBadge,
  catFace: catFace,
  catJoy: catJoy,
  xMark: xMark,
  xMarkPartial: xMarkPartial,
  xMarkTile: xMarkTile,
  xMarkTilePartial: xMarkTilePartial,
  iconCircle: iconCircle,
  iconBack: iconBack,
  iconGear: iconGear,
  iconUndo: iconUndo,
  iconRestart: iconRestart,
  iconEraser: iconEraser,
  iconBulb: iconBulb,
  iconExclude: iconExclude,
  iconSound: iconSound,
  iconMotion: iconMotion,
  iconLeftHand: iconLeftHand,
  iconCalendar: iconCalendar,
  iconCheckin: iconCheckin,
  iconGameClub: iconGameClub,
  iconShare: iconShare,
  iconPoster: iconPoster,
  iconClock: iconClock,
  iconTicket: iconTicket,
  iconTrophy: iconTrophy,
  iconFlame: iconFlame,
  iconStar: iconStar,
  iconBag: iconBag,
  iconPaw: iconPaw,
  iconCoin: iconCoin,
  iconLock: iconLock,
  iconShield: iconShield,
  iconCheck: iconCheck,
  ruleIcon: ruleIcon,
  waveBand: waveBand
};
