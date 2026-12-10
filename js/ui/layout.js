/**
 * 布局计算。界面代码不得出现绝对坐标，全部从这里取。
 * 设计基准 375×812，逻辑像素。
 */
var BASE_W = 375;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function Layout(env) {
  this.w = env.width;
  this.h = env.height;
  this.dpr = env.dpr;
  this.safeTop = env.safeTop;
  this.safeBottom = env.safeBottom;
  this.menu = env.menu || null;
  this.s = clamp(env.width / BASE_W, 0.9, 1.15);
  // 由 app.applySettings() 同步；只影响工具排列，不改其它坐标。
  this.leftHand = false;
}

Layout.prototype.sp = function (v) { return v * this.s; };

/**
 * 顶部内容的起点。
 *
 * 微信右上角胶囊由系统绘制，永远压在画布最上层。游戏自绘的返回键、金币、
 * 帮助/签到等按钮如果放在安全区顶部就会和胶囊重叠（截图里的问题）。
 * 有胶囊信息时，整条自定义顶栏让到胶囊下方；没有胶囊信息时维持原来
 * 的“安全区 + 8”行为，老版本基础库也不会被顶开。
 */
Layout.prototype.topInset = function () {
  var base = this.safeTop + 8 * this.s;
  if (!this.menu) return base;
  return Math.max(base, this.menu.bottom + 10 * this.s);
};

/* ---------------- 棋盘几何 ---------------- */

Layout.prototype.boardGeom = function (n, size) {
  var s = this.s;
  var collapsed = n >= 8;
  var pad = (collapsed ? 6 : 8) * s;
  var gap = (collapsed ? 4 : 6) * s;
  var tile = (size - 2 * pad - (n - 1) * gap) / n;
  var radius = (collapsed ? 8 : 12) * s;
  return { n: n, size: size, pad: pad, gap: gap, tile: tile, radius: radius };
};

/** 格子相对棋盘左上角的矩形 */
Layout.prototype.cellRect = function (geom, r, c) {
  var x = geom.pad + c * (geom.tile + geom.gap);
  var y = geom.pad + r * (geom.tile + geom.gap);
  return { x: x, y: y, size: geom.tile };
};

/* ---------------- 游戏界面 ---------------- */

Layout.prototype.game = function (n) {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var collapsed = n >= 8;

  // 矮屏（如 320×568 / 375×667）压缩页头、HUD、图例与规则条，
  // 把高度还给棋盘，否则胶囊让位后 9×9 格子会掉到 24–28px 的可读阈值以下。
  var short = h < 700;
  var topY = this.topInset();
  var topH = (short ? 46 : 52) * s;

  // 标题下两枚 HUD 胶囊：进度 / 用时与失误
  var hudGap = 8 * s;
  var hudH = (short ? 26 : 30) * s;
  var hudY = topY + topH + 3 * s;
  var hudW = (w - 2 * margin - hudGap) / 2;

  // 低对比区域图例：小尺寸、无底色强调，只作为色区进度辅助行
  var legendGap = 6 * s;
  var legendItem = Math.min((short ? 16 : 18) * s,
    (w - 2 * margin - (n - 1) * legendGap) / n);
  if (legendItem < 14 * s) legendItem = 14 * s;
  var legendY = hudY + hudH + 3 * s;
  var legendH = legendItem + 2 * s;

  // 规则条：始终三块等宽文字卡；8×9 路使用更矮的紧凑版
  var rulesY = legendY + legendH + 4 * s;
  var rulesH = collapsed ? (short ? 30 : 32) * s : (short ? 44 : 48) * s;
  var cardGap = 8 * s;
  var cardW = (w - 2 * margin - 2 * cardGap) / 3;

  var bandH = 116 * s;
  var bandY = h - this.safeBottom - bandH;

  var availTop = rulesY + rulesH + 6 * s;
  var availBottom = bandY - 10 * s;
  var byW = w - 2 * margin;
  var byH = Math.max(120 * s, availBottom - availTop);
  var size = Math.min(byW, byH, h * 0.46);
  size = Math.max(160 * s, size);

  var boardY = availTop + Math.max(0, (availBottom - availTop - size) / 2);
  var boardX = (w - size) / 2;

  // 底部工具胶囊：四等分排开；左手模式整体左右镜像。
  // 保留 cx/cy/r 以兼容基于圆心的旧测试。
  var toolGap = 7 * s;
  var toolW = (w - 2 * margin - toolGap * 3) / 4;
  var toolH = (short ? 38 : 42) * s;
  var toolY = bandY + (short ? 28 : 30) * s;
  var toolKeys = this.leftHand ?
    ['hint', 'exclude', 'restart', 'undo'] :
    ['undo', 'restart', 'exclude', 'hint'];
  var tools = [];
  for (var ti = 0; ti < toolKeys.length; ti++) {
    var tx = margin + ti * (toolW + toolGap);
    tools.push({
      key: toolKeys[ti],
      x: tx, y: toolY, w: toolW, h: toolH,
      capsule: { x: tx, y: toolY, w: toolW, h: toolH },
      cx: tx + toolW / 2, cy: toolY + toolH / 2, r: toolH / 2
    });
  }

  return {
    n: n,
    s: s,
    margin: margin,
    collapsed: collapsed,
    topBar: { x: margin, y: topY, w: w - 2 * margin, h: topH },
    back: { cx: margin + 22 * s, cy: topY + topH / 2, r: 22 * s },
    help: { cx: w - margin - 22 * s, cy: topY + topH / 2, r: 22 * s },
    gear: { cx: w - margin - 68 * s, cy: topY + topH / 2, r: 18 * s },
    hud: {
      y: hudY, h: hudH, gap: hudGap,
      progress: { x: margin, y: hudY, w: hudW, h: hudH },
      time: { x: margin + hudW + hudGap, y: hudY, w: hudW, h: hudH }
    },
    legend: { x: margin, y: legendY, w: w - 2 * margin, h: legendH, item: legendItem, gap: legendGap },
    rules: { x: margin, y: rulesY, w: w - 2 * margin, h: rulesH, cardW: cardW, gap: cardGap },
    board: { x: boardX, y: boardY, size: size, inset: 3 * s },
    geom: this.boardGeom(n, size),
    band: { y: bandY, h: bandH + this.safeBottom },
    tools: tools,
    bandPaws: [
      { cx: w * 0.08, cy: bandY + 24 * s, size: 16 * s },
      { cx: w * 0.92, cy: bandY + 58 * s, size: 14 * s },
      { cx: w * 0.16, cy: bandY + 76 * s, size: 11 * s }
    ],
    taglineY: bandY + (short ? 82 : 88) * s
  };
};

/* ---------------- 首页 ---------------- */

Layout.prototype.home = function (opts) {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var endlessOn = !!(opts && opts.endless);

  var topY = this.topInset();
  var topH = 44 * s;

  // 标题 → 副标题胶囊 → 猫咪舞台 → 主按钮 → 三宫格，纵向依次排开。
  // 矮屏（h < 700）缩小猫咪并按顺序下推主按钮，避免与胶囊或标题互相挤压。
  var titleY = topY + 72 * s;
  var pillH = 26 * s;
  var pillY = titleY + 22 * s;

  var catSize = (h < 700 ? 104 : 132) * s;
  var stageR = catSize * 0.74;
  var catCY = Math.max(h * 0.40, pillY + pillH + 12 * s + stageR);

  var tagH = 26 * s;
  var tagW = Math.min(184 * s, w - 2 * margin);
  var catTagY = catCY + catSize * 0.62 + 8 * s - tagH / 2;

  var ctaY = Math.max(h * 0.60, catTagY + tagH + 18 * s);
  var ctaH = 54 * s;

  // 无尽横幅只在第 2 章 20/20 后出现，插在主按钮与三宫格之间。
  // 矮屏同步缩小横幅与功能卡高度，避免把三宫格推到页脚外。
  var endlessH = (h < 700 ? 44 : 48) * s;
  var endlessY = ctaY + ctaH + 12 * s;
  var cardsY = endlessOn ?
    endlessY + endlessH + (h < 700 ? 8 : 12) * s :
    ctaY + ctaH + 18 * s;
  var cardH = (endlessOn && h < 700 ? 74 : 82) * s;
  var gap = 10 * s;
  var cardW = (w - 2 * margin - 2 * gap) / 3;

  // 右侧从上到下：设置 → 签到 → 游戏圈，共用一个竖列锚点。
  // 游戏圈放在最后一枚，能力缺失时只少这一枚，上面的按钮不移动。
  var colX = w - margin - 18 * s;
  var colTop = topY + 16 * s;
  var colGap = 66 * s;
  var entryHitW = 46 * s;
  var entryHitH = 54 * s;
  function homeEntry(cx, cy, r) {
    return {
      cx: cx,
      cy: cy,
      r: r,
      // 文字中心放在图标下方；命中区覆盖图标与文字，文字也能点。
      labelY: cy + 27 * s,
      hit: {
        x: cx - entryHitW / 2,
        y: cy - 20 * s,
        w: entryHitW,
        h: entryHitH
      }
    };
  }

  return {
    s: s,
    margin: margin,
    topBar: { y: topY, h: topH },
    coin: { x: margin, y: topY, w: 92 * s, h: 32 * s },
    // 好友排行入口竖放在金币胶囊下方，与金币图标同一竖列；
    // 左列单独成列，不占右侧设置/签到/游戏圈的位置。
    rank: homeEntry(margin + 18 * s, topY + 62 * s, 18 * s),
    gear: homeEntry(colX, colTop, 18 * s),
    checkin: homeEntry(colX, colTop + colGap, 18 * s),
    gameClub: homeEntry(colX, colTop + colGap * 2, 18 * s),
    titleY: titleY,
    kicker: { x: w / 2 - 60 * s, y: pillY, w: 120 * s, h: pillH },
    cat: { cx: w / 2, cy: catCY, size: catSize },
    catTag: { x: (w - tagW) / 2, y: catTagY, w: tagW, h: tagH },
    cta: { x: 24 * s, y: ctaY, w: w - 48 * s, h: ctaH },
    endless: endlessOn ? {
      x: margin,
      y: endlessY,
      w: w - 2 * margin,
      h: endlessH
    } : null,
    cards: [
      { key: 'daily', x: margin, y: cardsY, w: cardW, h: cardH },
      { key: 'album', x: margin + cardW + gap, y: cardsY, w: cardW, h: cardH },
      { key: 'shop', x: margin + (cardW + gap) * 2, y: cardsY, w: cardW, h: cardH }
    ],
    // 背景装饰只取相对位置，渲染层不写绝对坐标
    deco: {
      blobA: { cx: w * 0.90, cy: titleY - 44 * s, r: 96 * s },
      blobB: { cx: w * 0.06, cy: catCY + 118 * s, r: 72 * s },
      pawL: { cx: margin + 4 * s, cy: titleY + 20 * s, size: 22 * s },
      pawR: { cx: w - margin - 2 * s, cy: catCY - 58 * s, size: 16 * s },
      starL: { cx: margin + 26 * s, cy: catCY - 84 * s, size: 12 * s },
      starR: { cx: w - margin - 22 * s, cy: catCY + 46 * s, size: 10 * s },
      stage: { cx: w / 2, cy: catCY, r: stageR, innerR: catSize * 0.60 },
      // 触摸视差的最大位移；舞台按 0.45 倍跟随，背景装饰按 0.8–1.05 倍分层跟随
      parallax: { x: 5 * s, y: 4 * s, stage: 0.45, bg: 0.8 }
    },
    footerY: h - this.safeBottom - 22 * s
  };
};

/* ---------------- 玩法说明 ---------------- */

Layout.prototype.guide = function () {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var pad = 18 * s;
  var ctaH = 46 * s;

  // 弹窗：不铺满整屏，居中显示在当前场景之上；顶部同样让开胶囊
  var top = this.topInset();
  var cardW = Math.min(w - 2 * margin, 360 * s);
  var cardH = Math.min(414 * s, h - top - this.safeBottom - 24 * s);
  var x = (w - cardW) / 2;
  var y = top + Math.max(6 * s, (h - top - this.safeBottom - cardH) / 2);

  var contentX = x + pad;
  var contentW = cardW - 2 * pad;
  var ctaY = y + cardH - pad - ctaH;
  var dotsY = ctaY - 22 * s;

  var tile = 26 * s;
  var rowGap = 38 * s;
  var row0 = y + 116 * s;
  var rows = [];
  for (var i = 0; i < 3; i++) {
    rows.push({ x: contentX, y: row0 + i * rowGap, size: tile });
  }

  var dots = [];
  for (var d = 0; d < 3; d++) {
    dots.push({ cx: w / 2 + (d - 1) * 18 * s, cy: dotsY, r: 4 * s });
  }

  return {
    card: { x: x, y: y, w: cardW, h: cardH },
    close: { cx: x + cardW - pad - 14 * s, cy: y + pad + 14 * s, r: 14 * s },
    titleY: y + 36 * s,
    dividerY: y + 56 * s,
    goal: { x: contentX, y: y + 78 * s, w: contentW, h: 110 * s },
    tap: { x: contentX, y: y + 72 * s, w: contentW, h: 160 * s, rows: rows },
    tip: { x: contentX, y: y + 82 * s, w: contentW, h: 128 * s },
    dots: dots,
    cta: { x: contentX, y: ctaY, w: contentW, h: ctaH }
  };
}

/* ---------------- 首次规则卡 ---------------- */

Layout.prototype.coach = function () {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var pad = 18 * s;
  var cardW = Math.min(w - 2 * margin, 336 * s);
  var cardH = 196 * s;
  var x = (w - cardW) / 2;
  var y = Math.max(this.topInset() + 28 * s, h * 0.5 - cardH * 0.62);
  var btnH = 42 * s;

  return {
    card: { x: x, y: y, w: cardW, h: cardH },
    titleX: x + pad,
    titleY: y + 34 * s,
    bodyX: x + pad,
    bodyY: y + 66 * s,
    bodyW: cardW - 2 * pad,
    lineH: 21 * s,
    cta: { x: x + pad, y: y + cardH - pad - btnH, w: cardW - 2 * pad, h: btnH }
  };
};;

/* ---------------- 设置 ---------------- */

Layout.prototype.settings = function () {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var topY = this.topInset();
  var topH = 48 * s;
  var pad = 12 * s;

  var cardW = w - 2 * margin;
  var rowH = 58 * s;
  var headerH = 32 * s;
  var prefsH = pad * 2 + headerH + rowH * 3;
  var card = { x: margin, y: topY + topH + 2 * s, w: cardW, h: prefsH };

  var rows = [];
  var labels = ['sound', 'reduceMotion', 'leftHand'];
  for (var i = 0; i < labels.length; i++) {
    var ry = card.y + pad + headerH + i * rowH;
    rows.push({
      key: labels[i],
      x: card.x + pad,
      y: ry,
      w: cardW - pad * 2,
      h: rowH,
      icon: { cx: card.x + pad + 17 * s, cy: ry + rowH / 2, r: 17 * s },
      labelX: card.x + pad + 44 * s,
      labelY: ry + rowH * 0.36,
      subY: ry + rowH * 0.72,
      toggle: {
        x: card.x + cardW - pad - 44 * s,
        y: ry + (rowH - 24 * s) / 2,
        w: 44 * s,
        h: 24 * s
      }
    });
  }

  // 玩法说明卡需要容纳标题与说明两行；52 高在部分安卓字体下会贴边，
  // 提高到 64 并让两行作为一个整体垂直居中。
  var helpY = card.y + card.h + 10 * s;
  var helpH = 64 * s;
  var privacyY = helpY + helpH + 10 * s;
  var privacyH = 58 * s;
  var aboutY = privacyY + privacyH + 10 * s;
  var aboutH = 78 * s;

  function linkCard(y, h) {
    return {
      x: margin, y: y, w: cardW, h: h,
      icon: { cx: margin + pad + 17 * s, cy: y + h / 2, r: 17 * s },
      labelX: margin + pad + 44 * s,
      labelY: y + h / 2 - 9 * s,
      subY: y + h / 2 + 11 * s,
      chevron: { cx: margin + cardW - pad - 8 * s, cy: y + h / 2 }
    };
  }

  return {
    s: s,
    margin: margin,
    topBar: { y: topY, h: topH },
    back: { cx: margin + 18 * s, cy: topY + topH / 2, r: 18 * s },
    titleY: topY + topH / 2,
    card: card,
    pad: pad,
    headerY: card.y + pad + 16 * s,
    rows: rows,
    help: linkCard(helpY, helpH),
    privacy: linkCard(privacyY, privacyH),
    about: {
      x: margin, y: aboutY, w: cardW, h: aboutH,
      titleY: aboutY + 24 * s,
      lineY: aboutY + 48 * s,
      line2Y: aboutY + 65 * s
    },
    footerY: Math.min(h - this.safeBottom - 16 * s, aboutY + aboutH + 30 * s)
  };
};

/* ---------------- 隐私政策 ---------------- */

Layout.prototype.privacy = function () {
  var p = this.page();
  var s = p.s;
  var card = {
    x: p.margin,
    y: p.contentY,
    w: p.w - 2 * p.margin,
    h: p.bottom - p.contentY
  };
  var pad = 18 * s;
  var barW = 3 * s;
  var barGap = 8 * s;
  var view = {
    x: card.x + pad,
    y: card.y + pad,
    w: card.w - pad * 2 - barW - barGap,
    h: card.h - pad * 2
  };

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    titleY: p.topBar.y + p.topBar.h / 2,
    card: card,
    view: view,
    text: {
      x: view.x,
      w: view.w,
      lineH: 20 * s,
      sectionGap: 16 * s,
      titleGap: 4 * s,
      endPad: 14 * s
    },
    scroll: {
      x: card.x + card.w - pad - barW,
      y: view.y,
      w: barW,
      h: view.h
    }
  };
};

/* ---------------- 确认弹窗 ---------------- */

Layout.prototype.confirm = function () {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 32 * s;
  var pad = 20 * s;
  var cardW = Math.min(w - 2 * margin, 326 * s);
  var cardH = 218 * s;
  var x = (w - cardW) / 2;
  var y = Math.max(this.topInset() + 16 * s,
    h * 0.5 - cardH * 0.56);
  var btnH = 44 * s;
  var gap = 10 * s;
  var contentW = cardW - 2 * pad;
  var btnW = (contentW - gap) / 2;
  var btnY = y + cardH - pad - btnH;

  return {
    card: { x: x, y: y, w: cardW, h: cardH },
    titleY: y + 36 * s,
    body: {
      x: x + pad,
      y: y + 66 * s,
      w: contentW,
      lineH: 22 * s
    },
    cancel: { x: x + pad, y: btnY, w: btnW, h: btnH },
    ok: { x: x + pad + btnW + gap, y: btnY, w: btnW, h: btnH }
  };
};

/* ---------------- 结算界面 ---------------- */

Layout.prototype.result = function (withAd) {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 24 * s;

  var topY = this.topInset();
  var ctaH = 54 * s;
  var mapH = 44 * s;
  var gap = 12 * s;
  // 底部留白从 10×s 提到 30×s：主按钮与“返回地图”整体上移，
  // 不再贴着屏幕底边，也不影响信息卡与主 CTA 的间距守卫。
  var bottomPad = 30 * s;
  var ctaY = h - this.safeBottom - bottomPad - mapH - gap - ctaH;

  var contentTop = topY;
  var contentH = Math.max(300 * s, ctaY - 16 * s - contentTop);

  var pawsSize = 34 * s;
  var pawsGap = 18 * s;
  var statsH = 86 * s;
  var statsW = w - 2 * margin;
  var statsTop = contentTop + contentH * 0.60;
  var ratingY = contentTop + contentH * 0.53;
  var ribbonW = 62 * s;
  var ribbonH = 20 * s;

  // 有广告时把奖励信息与入口并排成一行：奖励在左，广告大按钮在右。
  // 整行紧跟信息卡下方，既放大按钮，也和主 CTA 拉开距离。
  var rowH = 46 * s;
  var rowGap = 8 * s;
  var rowW = w - 2 * margin;
  var rewardW = Math.round(rowW * 0.45);
  var statsBottom = statsTop + statsH;
  // 在信息卡与主 CTA 之间略微偏上放置，既有呼吸感，也不贴近“下一关”。
  // 矮屏 + 微信胶囊会把信息卡下推，空间不足时优先保证与主 CTA 的 24×s 间距。
  var rowY = statsBottom +
    Math.max(12 * s, (ctaY - statsBottom - rowH) * 0.38);
  if (ctaY - (rowY + rowH) < 24 * s) rowY = ctaY - rowH - 24 * s;
  rowY = Math.max(statsBottom + 8 * s, rowY);
  var reward = withAd
    ? {
      cy: rowY + rowH / 2,
      box: { x: margin, y: rowY, w: rewardW, h: rowH }
    }
    : { cy: statsTop + statsH + 30 * s };

  return {
    s: s,
    margin: margin,
    cat: { cx: w / 2, cy: contentTop + contentH * 0.14, r: 54 * s, size: 92 * s },
    titleY: contentTop + contentH * 0.30,
    subY: contentTop + contentH * 0.30 + 34 * s,
    paws: { cy: contentTop + contentH * 0.47, size: pawsSize, gap: pawsGap },
    ratingY: ratingY,
    // 新解锁摘要贴在评级下方；矮屏向上收，但不压住信息卡
    unlockY: Math.min(ratingY + 15 * s, statsTop - 7 * s),
    stats: {
      x: margin, y: statsTop, w: statsW, h: statsH,
      // 最佳成绩角标压在信息卡右上边缘，避免另占一行
      ribbon: {
        x: margin + statsW - ribbonW - 10 * s,
        y: statsTop - ribbonH * 0.5,
        w: ribbonW,
        h: ribbonH
      }
    },
    reward: reward,
    // 激励视频大按钮：与奖励块同高并排，高 46px，远离主 CTA
    ad: {
      x: margin + rewardW + rowGap,
      y: rowY,
      w: rowW - rewardW - rowGap,
      h: rowH
    },
    // 右上角分享圆钮：与首页圆钮同尺寸，已在微信胶囊下方
    share: { cx: w - margin - 18 * s, cy: topY + 18 * s, r: 18 * s },
    cta: { x: margin, y: ctaY, w: w - 2 * margin, h: ctaH },
    ctaDepth: 4 * s,
    map: { x: margin, y: ctaY + ctaH + gap, w: w - 2 * margin, h: mapH }
  };
};

/* ---------------- 广告奖励弹窗 ---------------- */

/** 激励视频完成后的领取反馈：奖励金额是主角，按钮只负责收下。 */
Layout.prototype.adGain = function () {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var cardW = Math.min(w - 48 * s, 312 * s);
  var cardH = 248 * s;
  var x = (w - cardW) / 2;
  var y = Math.max(this.topInset() + 12 * s, h / 2 - cardH / 2);
  var pad = 22 * s;
  var btnH = 44 * s;

  return {
    s: s,
    card: { x: x, y: y, w: cardW, h: cardH },
    // 四类广告奖励共用同一图标槽：金币 / 提示券 / 补签卡
    icon: { cx: w / 2, cy: y + 58 * s, r: 25 * s },
    titleY: y + 106 * s,
    amountY: y + 144 * s,
    noteY: y + 174 * s,
    ok: {
      x: x + pad, y: y + cardH - 18 * s - btnH,
      w: cardW - 2 * pad, h: btnH
    }
  };
};

/* ---------------- 分享面板 ---------------- */

/**
 * 底部分享面板。rowCount 只允许 1–2 行：
 * 好友卡片始终存在；海报不可用时只显示一行，不留空按钮。
 */
Layout.prototype.shareSheet = function (rowCount) {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var rows = rowCount === 1 ? 1 : 2;
  var rowH = 56 * s;
  var rowGap = 8 * s;
  var cancelH = 42 * s;
  var titleBlock = 58 * s;
  var cardW = w - 2 * margin;
  var cardH = titleBlock + rows * rowH + (rows - 1) * rowGap +
    10 * s + cancelH + 12 * s;
  var x = margin;
  var y = Math.max(this.topInset() + 8 * s,
    h - this.safeBottom - 12 * s - cardH);

  var rowX = x + 12 * s;
  var rowW = cardW - 24 * s;
  var rowsY = y + titleBlock;
  var list = [];
  for (var i = 0; i < rows; i++) {
    var ry = rowsY + i * (rowH + rowGap);
    list.push({
      x: rowX, y: ry, w: rowW, h: rowH,
      icon: { cx: rowX + 26 * s, cy: ry + rowH / 2, r: 16 * s },
      titleY: ry + 21 * s,
      subY: ry + 38 * s,
      textX: rowX + 52 * s
    });
  }
  var cancelY = rowsY + rows * rowH + (rows - 1) * rowGap + 10 * s;

  return {
    s: s,
    sheet: { x: x, y: y, w: cardW, h: cardH, r: 22 * s },
    titleY: y + 26 * s,
    subY: y + 44 * s,
    rows: list,
    cancel: { x: rowX, y: cancelY, w: rowW, h: cancelH }
  };
};

/* ---------------- 好友排行 ---------------- */

/**
 * 好友排行页。
 * - 开启前：说明卡 + 授权按钮；
 * - 开启后：两枚标签 + 白卡列表（sharedCanvas 在其中）+ 底部排行设置。
 * 列表行高/内边距也在这里产出，主域原样下发给开放数据域，避免两边各算一套。
 */
Layout.prototype.leaderboard = function () {
  var p = this.page();
  var s = p.s;
  var margin = p.margin;
  var w = p.w - 2 * margin;

  var tabsH = 36 * s;
  var tabsY = p.contentY;
  var tabGap = 5 * s;
  var tabW = (w - tabGap * 3) / 4;
  var tabX = function (i) { return margin + i * (tabW + tabGap); };
  var tabs = {
    x: margin, y: tabsY, w: w, h: tabsH, gap: tabGap, tabW: tabW,
    daily: { x: tabX(0), y: tabsY, w: tabW, h: tabsH },
    main: { x: tabX(1), y: tabsY, w: tabW, h: tabsH },
    endlessTimed: { x: tabX(2), y: tabsY, w: tabW, h: tabsH },
    endlessCasual: { x: tabX(3), y: tabsY, w: tabW, h: tabsH }
  };

  var bottomH = 32 * s;
  var bottomY = p.bottom - bottomH;
  var cardY = tabsY + tabsH + 12 * s;
  var cardH = Math.max(120 * s, bottomY - 10 * s - cardY);
  var card = { x: margin, y: cardY, w: w, h: cardH };
  var pad = 8 * s;
  var rowH = 50 * s;
  var list = {
    x: card.x + pad,
    y: card.y + pad,
    w: card.w - pad * 2,
    h: card.h - pad * 2
  };

  var settingsW = 92 * s;
  var settingsH = 28 * s;

  var introH = Math.min(382 * s, p.bottom - p.contentY);
  var introY = p.contentY + Math.max(0, (p.bottom - p.contentY - introH) / 2);
  var intro = {
    x: margin, y: introY, w: w, h: introH,
    icon: { cx: p.w / 2, cy: introY + 52 * s, r: 30 * s },
    titleY: introY + 100 * s,
    lineX: margin + 22 * s,
    lineW: w - 44 * s,
    lineY: introY + 128 * s,
    lineH: 21 * s,
    noteY: introY + introH - 100 * s,
    cta: {
      x: margin + 22 * s,
      y: introY + introH - 74 * s,
      w: w - 44 * s,
      h: 46 * s
    },
    link: {
      x: margin + 22 * s,
      y: introY + introH - 24 * s,
      w: w - 44 * s,
      h: 24 * s
    }
  };

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: margin,
    topBar: p.topBar,
    back: p.back,
    titleY: p.topBar.y + p.topBar.h / 2,
    refresh: { cx: p.w - margin - 22 * s, cy: p.topBar.y + p.topBar.h / 2, r: 22 * s },
    tabs: tabs,
    card: card,
    list: list,
    // 开放数据域列表参数：主域设置 sharedCanvas 尺寸后原样下发
    row: {
      rowH: rowH,
      pad: pad,
      topPad: pad,
      gap: 10 * s,
      rankW: 34 * s,
      rankCX: 17 * s,
      rankR: 11 * s,
      avatarSize: 30 * s,
      rowRadius: 12 * s,
      selfGap: 18 * s
    },
    bottom: {
      y: bottomY,
      h: bottomH,
      noteX: margin,
      noteY: bottomY + bottomH / 2,
      settings: {
        x: p.w - margin - settingsW,
        y: bottomY + (bottomH - settingsH) / 2,
        w: settingsW,
        h: settingsH
      }
    },
    intro: intro
  };
};

/** 排行设置底部面板：两行 + 完成按钮 */
Layout.prototype.rankSheet = function () {
  var s = this.s;
  var w = this.w;
  var h = this.h;
  var margin = 16 * s;
  var pad = 12 * s;
  var titleBlock = 58 * s;
  var rowH = 60 * s;
  var rowGap = 8 * s;
  var doneH = 42 * s;
  var cardW = w - 2 * margin;
  var cardH = titleBlock + rowH * 2 + rowGap + 10 * s + doneH + 12 * s;
  var x = margin;
  var y = Math.max(this.topInset() + 8 * s,
    h - this.safeBottom - 12 * s - cardH);

  function row(i, key, label, sub) {
    var ry = y + titleBlock + i * (rowH + rowGap);
    return {
      key: key,
      x: x + pad,
      y: ry,
      w: cardW - pad * 2,
      h: rowH,
      labelX: x + pad + 12 * s,
      labelY: ry + 22 * s,
      subY: ry + 41 * s,
      label: label,
      sub: sub,
      toggle: {
        x: x + cardW - pad - 12 * s - 44 * s,
        y: ry + (rowH - 24 * s) / 2,
        w: 44 * s,
        h: 24 * s
      }
    };
  }

  return {
    s: s,
    sheet: { x: x, y: y, w: cardW, h: cardH, r: 22 * s },
    titleY: y + 26 * s,
    subY: y + 44 * s,
    rows: [row(0, 'toggle'), row(1, 'delete')],
    done: {
      x: x + pad,
      y: y + cardH - pad - doneH,
      w: cardW - pad * 2,
      h: doneH
    }
  };
};

/* ---------------- 关卡地图 ---------------- */

Layout.prototype.levelmap = function () {
  var s = this.s;
  var margin = 16 * s;
  var topY = this.topInset();
  var topH = 52 * s;

  // 章节横幅：通栏白卡，左右各一枚翻页圆钮，中间两行（标题 / 进度条）
  var chapterY = topY + topH + 8 * s;
  var chapterH = 56 * s;
  var arrowR = 15 * s;
  var arrowX = 24 * s;
  var contentPad = 58 * s;
  var chapter = {
    x: margin, y: chapterY, w: this.w - 2 * margin, h: chapterH,
    prev: { cx: margin + arrowX, cy: chapterY + chapterH / 2, r: arrowR },
    next: { cx: this.w - margin - arrowX, cy: chapterY + chapterH / 2, r: arrowR },
    title: { x: margin + contentPad, y: chapterY + 21 * s },
    progress: { x: this.w - margin - contentPad, y: chapterY + 21 * s },
    bar: {
      x: margin + contentPad, y: chapterY + 38 * s,
      w: this.w - 2 * margin - contentPad * 2, h: 8 * s,
      paw: 10 * s
    }
  };

  var listY = chapterY + chapterH + 10 * s;
  var listH = this.h - this.safeBottom - 12 * s - listY;
  var nodeR = 24 * s;

  return {
    s: s,
    margin: margin,
    topBar: { x: margin, y: topY, w: this.w - 2 * margin, h: topH },
    back: { cx: margin + 22 * s, cy: topY + topH / 2, r: 22 * s },
    chapter: chapter,
    list: { x: 0, y: listY, w: this.w, h: Math.max(120 * s, listH) },
    nodeR: nodeR,
    nodeGap: 88 * s,
    nodeGapMax: 104 * s,
    nodePadTop: 30 * s,
    nodePadBottom: 40 * s,
    // 当前关的出战猫探头：白底徽章压在节点右上角，和已通关的印章区分
    pin: { offset: 0.86, r: 13 * s, catSize: 23 * s },
    // 锁定节点右上角的小锁；节点中心仍显示淡色关卡号
    lockBadge: { offset: 0.72, r: 8 * s, size: 10 * s },
    // 通关评分：节点下方三枚爪印，尺寸/间距统一由布局产出
    paws: { size: 20 * s, gap: 13 * s, offset: 11 * s, emptyAlpha: 0.30 },
    // 节点间的虚线路径：手工分段绘制，不依赖 Canvas 的 setLineDash
    path: {
      dash: 6 * s, gap: 5 * s, width: 3 * s, endPad: nodeR + 3 * s,
      // 已通关路径上的猫爪足迹：尺寸、间距与左右错位统一由布局产出
      paw: { size: 10 * s, spacing: 28 * s, side: 7 * s, tilt: 0.18 }
    }
  };
};


/* ---------------- 公共页头 ---------------- */

/** 子页面统一页头：返回按钮 + 居中标题 */
Layout.prototype.page = function () {
  var s = this.s;
  var margin = 16 * s;
  var topY = this.topInset();
  var topH = 52 * s;
  return {
    s: s,
    w: this.w,
    h: this.h,
    margin: margin,
    topBar: { x: margin, y: topY, w: this.w - 2 * margin, h: topH },
    back: { cx: margin + 22 * s, cy: topY + topH / 2, r: 22 * s },
    contentY: topY + topH + 12 * s,
    bottom: this.h - this.safeBottom - 12 * s
  };
};

/* ---------------- 无尽模式 ---------------- */

/** 无尽大厅：模式卡 + 规则说明 + 开始按钮 */
Layout.prototype.endless = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;
  var gap = 12 * s;
  var ctaH = 54 * s;
  var ctaY = p.bottom - ctaH;

  var heroH = 120 * s;
  var modesH = 96 * s;
  var rulesH = 108 * s;
  var clusterH = heroH + gap + modesH + gap + rulesH;
  var top = p.contentY + Math.max(0, (ctaY - 16 * s - p.contentY - clusterH) / 2);

  var heroY = top;
  var modesY = heroY + heroH + gap;
  var rulesY = modesY + modesH + gap;
  var modeGap = 10 * s;
  var modeW = (w - modeGap) / 2;

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    titleY: p.topBar.y + p.topBar.h / 2,
    rank: { cx: p.w - p.margin - 22 * s, cy: p.topBar.y + p.topBar.h / 2, r: 22 * s },
    hero: {
      x: p.margin, y: heroY, w: w, h: heroH,
      icon: { cx: p.margin + 42 * s, cy: heroY + 44 * s, r: 24 * s },
      titleX: p.margin + 80 * s,
      titleY: heroY + 36 * s,
      subX: p.margin + 80 * s,
      subY: heroY + 60 * s,
      bestLabelX: p.margin + 18 * s,
      bestValueX: p.margin + 18 * s,
      bestLabelY: heroY + 88 * s,
      bestValueY: heroY + 106 * s,
      todayLabelX: p.margin + w - 18 * s,
      todayLabelY: heroY + 88 * s,
      todayValueY: heroY + 106 * s
    },
    modes: {
      timed: { x: p.margin, y: modesY, w: modeW, h: modesH },
      casual: { x: p.margin + modeW + modeGap, y: modesY, w: modeW, h: modesH }
    },
    rules: {
      x: p.margin, y: rulesY, w: w, h: rulesH,
      lineX: p.margin + 18 * s,
      lineY: rulesY + 26 * s,
      lineH: 22 * s,
      lineW: w - 36 * s
    },
    cta: { x: 24 * s, y: ctaY, w: p.w - 48 * s, h: ctaH }
  };
};

/** 无尽对局：沿用主线棋盘布局，只把底部工具换成撤销/结束两枚 */
Layout.prototype.endlessGame = function (n) {
  var g = this.game(n);
  var s = this.s;
  var margin = g.margin;
  var gap = 8 * s;
  var w = (this.w - 2 * margin - gap) / 2;
  var h = g.tools[0].h;
  var y = g.tools[0].y;

  function tool(key, x) {
    return {
      key: key,
      x: x, y: y, w: w, h: h,
      capsule: { x: x, y: y, w: w, h: h },
      cx: x + w / 2, cy: y + h / 2, r: h / 2
    };
  }

  g.tools = [tool('undo', margin), tool('quit', margin + w + gap)];
  g.endless = {
    undo: g.tools[0],
    quit: g.tools[1]
  };
  return g;
};

/** 无尽结算：成绩卡 + 再来一局 / 返回无尽 */
Layout.prototype.endlessResult = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;
  var primaryH = 50 * s;
  var secondaryH = 42 * s;
  var btnGap = 10 * s;
  var primaryY = p.bottom - primaryH;
  var secondaryY = primaryY - btnGap - secondaryH;

  var catY = p.contentY + 36 * s;
  var titleY = p.contentY + 86 * s;
  var subY = p.contentY + 112 * s;
  var cardY = p.contentY + 132 * s;
  var cardH = 82 * s;
  var bestY = cardY + cardH + 10 * s;
  var bestH = 48 * s;

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    titleY: p.topBar.y + p.topBar.h / 2,
    rank: { cx: p.w - p.margin - 22 * s, cy: p.topBar.y + p.topBar.h / 2, r: 22 * s },
    cat: { cx: p.w / 2, cy: catY, size: 58 * s },
    headTitleY: titleY,
    headSubY: subY,
    stats: {
      x: p.margin, y: cardY, w: w, h: cardH,
      colW: w / 3
    },
    best: { x: p.margin, y: bestY, w: w, h: bestH },
    newBest: { cx: p.w / 2, cy: bestY - 2 * s },
    primary: { x: 24 * s, y: primaryY, w: p.w - 48 * s, h: primaryH },
    secondary: { x: 24 * s, y: secondaryY, w: p.w - 48 * s, h: secondaryH }
  };
};

/* ---------------- 每日挑战 ---------------- */

Layout.prototype.daily = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;

  var ctaH = 54 * s;
  var ctaY = p.bottom - ctaH;
  var heroH = 158 * s;
  var statsH = 64 * s;
  var histLabelH = 18 * s;
  var histH = 44 * s;
  var rewardH = 62 * s;
  var gap1 = 12 * s;
  var gap2 = 18 * s;
  var gap3 = 10 * s;
  var gap4 = 18 * s;

  var clusterH = heroH + gap1 + statsH + gap2 + histLabelH + histH + gap3 + rewardH;
  var top = p.contentY + Math.max(0, (ctaY - 16 * s - p.contentY - clusterH) / 2);

  var heroY = top;
  var statsY = heroY + heroH + gap1;
  var histLabelY = statsY + statsH + gap2;
  var histY = histLabelY + histLabelH;
  var rewardY = histY + histH + gap3;

  var histGap = 6 * s;
  var histCellW = (w - histGap * 6) / 7;

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    // 每日页分享：入口固定在页头右侧，与返回键对称
    share: { cx: p.w - p.margin - 22 * s, cy: p.topBar.y + p.topBar.h / 2, r: 22 * s },
    // 好友排行入口在分享左侧，同尺寸圆钮
    rank: { cx: p.w - p.margin - 68 * s, cy: p.topBar.y + p.topBar.h / 2, r: 22 * s },
    hero: {
      x: p.margin, y: heroY, w: w, h: heroH,
      // 日期印章与猫咪各占右上、右下，互不遮挡文字区
      date: { cx: p.margin + w - 42 * s, cy: heroY + 34 * s, r: 22 * s },
      cat: { cx: p.margin + w - 50 * s, cy: heroY + 86 * s, size: 52 * s }
    },
    stats: { x: p.margin, y: statsY, w: w, h: statsH },
    historyLabelY: histLabelY + histLabelH / 2,
    history: {
      x: p.margin,
      y: histY,
      w: w,
      h: histH,
      cellW: histCellW,
      gap: histGap
    },
    reward: {
      x: p.margin, y: rewardY, w: w, h: rewardH,
      // 右侧宝箱广告入口：不另占一行，文本宽度同步收窄
      chest: {
        x: p.margin + w - 62 * s,
        y: rewardY + (rewardH - 26 * s) / 2,
        w: 52 * s,
        h: 26 * s
      },
      textW: w - 122 * s
    },
    cta: { x: 24 * s, y: ctaY, w: p.w - 48 * s, h: ctaH }
  };
};

/* ---------------- 签到 ---------------- */

Layout.prototype.checkin = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;

  var claimH = 52 * s;
  var claimY = p.bottom - claimH;
  var makeupH = 40 * s;
  var makeupY = claimY - 10 * s - makeupH;

  var statsH = 62 * s;
  var weekH = 88 * s;
  var mileLabelH = 18 * s;
  var mileH = 56 * s;

  var clusterH = statsH + 16 * s + weekH + 22 * s + mileLabelH + 8 * s + mileH;
  var top = p.contentY + Math.max(0, (makeupY - 14 * s - p.contentY - clusterH) / 2);

  var statsY = top;
  var weekY = statsY + statsH + 16 * s;
  var mileLabelY = weekY + weekH + 22 * s;
  var mileY = mileLabelY + mileLabelH + 8 * s;

  var weekGap = 5 * s;
  var weekCellW = (w - weekGap * 6) / 7;
  var mileGap = 6 * s;
  var mileW = (w - mileGap * 4) / 5;

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    stats: { x: p.margin, y: statsY, w: w, h: statsH },
    week: {
      x: p.margin,
      y: weekY,
      w: w,
      h: weekH,
      cellW: weekCellW,
      cellH: weekH,
      gap: weekGap
    },
    mileLabelY: mileLabelY + mileLabelH / 2,
    miles: {
      x: p.margin,
      y: mileY,
      w: w,
      h: mileH,
      itemW: mileW,
      itemH: mileH,
      gap: mileGap,
      // 里程碑总进度条贴在标题行右侧，不额外占纵向空间
      bar: {
        x: p.margin + 96 * s,
        y: mileLabelY + mileLabelH / 2 - 2.5 * s,
        w: w - 96 * s,
        h: 5 * s
      }
    },
    makeup: {
      x: p.margin, y: makeupY, w: w, h: makeupH,
      // 无补签卡时：看视频补给 + 商店两个 26px 小按钮
      btnW: 50 * s,
      btnH: 26 * s,
      ad: {
        x: p.margin + w - 116 * s,
        y: makeupY + (makeupH - 26 * s) / 2,
        w: 50 * s,
        h: 26 * s
      },
      shop: {
        x: p.margin + w - 60 * s,
        y: makeupY + (makeupH - 26 * s) / 2,
        w: 50 * s,
        h: 26 * s
      },
      textW: w - 136 * s
    },
    claim: { x: 24 * s, y: claimY, w: p.w - 48 * s, h: claimH }
  };
};

/* ---------------- 图鉴 ---------------- */

Layout.prototype.album = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;

  var achW = 84 * s;
  var achH = 32 * s;

  var pillsY = p.contentY;
  var pillsH = 34 * s;
  var gridY = pillsY + pillsH + 14 * s;
  var gap = 8 * s;
  var cols = 4;
  var cellW = (w - gap * (cols - 1)) / cols;
  var cellH = Math.min(106 * s, Math.max(82 * s, (p.bottom - gridY - gap * 3) / 4));
  var gridH = cellH * 4 + gap * 3;
  var gridTop = gridY + Math.max(0, (p.bottom - gridY - gridH) / 2);

  var dCardX = 24 * s;
  var dCardW = p.w - 48 * s;
  var dCardY = this.topInset() + 56 * s;
  var dCardH = Math.min(520 * s, this.h - this.safeBottom - 20 * s - dCardY);

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    ach: {
      x: p.topBar.x + p.topBar.w - achW,
      y: p.topBar.y + (p.topBar.h - achH) / 2,
      w: achW,
      h: achH,
      // 可领取红点压在胶囊右上角
      badge: {
        cx: p.topBar.x + p.topBar.w - 3 * s,
        cy: p.topBar.y + (p.topBar.h - achH) / 2 + 3 * s,
        r: 5 * s
      }
    },
    pills: { x: p.margin, y: pillsY, w: w, h: pillsH, half: (w - 8 * s) / 2 },
    grid: {
      x: p.margin,
      y: gridTop,
      w: w,
      h: gridH,
      cols: cols,
      cellW: cellW,
      cellH: cellH,
      gap: gap
    },
    detail: {
      x: dCardX,
      y: dCardY,
      w: dCardW,
      h: dCardH,
      close: { cx: dCardX + dCardW - 24 * s, cy: dCardY + 24 * s, r: 16 * s },
      // 已解锁猫的分享圆钮，与右上角关闭对称，避免挡住猫头
      share: { cx: dCardX + 24 * s, cy: dCardY + 24 * s, r: 16 * s },
      cat: { cx: p.w / 2, cy: dCardY + 118 * s, size: 132 * s },
      nameY: dCardY + 202 * s,
      titleY: dCardY + 228 * s,
      rarityY: dCardY + 252 * s,
      quoteY: dCardY + 284 * s,
      condY: dCardY + dCardH - 152 * s,
      condBar: { x: dCardX + 24 * s, y: dCardY + dCardH - 128 * s, w: dCardW - 48 * s, h: 6 * s },
      fragY: dCardY + dCardH - 108 * s,
      action: { x: dCardX + 20 * s, y: dCardY + dCardH - 66 * s, w: dCardW - 40 * s, h: 46 * s }
    }
  };
};

/* ---------------- 成就 ---------------- */

Layout.prototype.achievements = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;

  var summaryY = p.contentY + 8 * s;
  var listY = p.contentY + 30 * s;
  var gap = 6 * s;
  var avail = p.bottom - listY;
  var rowH = Math.min(58 * s, Math.max(44 * s, (avail - gap * 8) / 9));

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    summaryY: summaryY,
    // 领取奖励后的飞行终点：顶栏右侧资源胶囊内的金币图标
    // 124s 宽，金币与券各留 40s 数字区，5 位数也不会压到右侧图标
    wallet: {
      x: p.topBar.x + p.topBar.w - 124 * s,
      y: p.topBar.y + (p.topBar.h - 32 * s) / 2,
      w: 124 * s,
      h: 32 * s,
      coin: { cx: p.topBar.x + p.topBar.w - 109 * s, cy: p.topBar.y + p.topBar.h / 2 },
      ticket: { cx: p.topBar.x + p.topBar.w - 43 * s, cy: p.topBar.y + p.topBar.h / 2 }
    },
    list: { x: p.margin, y: listY, w: w, rowH: rowH, gap: gap }
  };
};

/* ---------------- 商店 ---------------- */

Layout.prototype.shop = function () {
  var p = this.page();
  var s = p.s;
  var w = p.w - 2 * p.margin;

  var walletH = 66 * s;
  var listY = p.contentY + walletH + 14 * s;
  var gap = 8 * s;
  var avail = p.bottom - listY;
  var rowH = Math.min(72 * s, Math.max(58 * s, (avail - gap * 4) / 5));

  return {
    s: s,
    w: p.w,
    h: p.h,
    margin: p.margin,
    topBar: p.topBar,
    back: p.back,
    wallet: {
      x: p.margin, y: p.contentY, w: w, h: walletH,
      // 购买成功后的金币飞行终点（第一格金币图标）
      coin: { cx: p.margin + 14 * s, cy: p.contentY + 27 * s }
    },
    list: { x: p.margin, y: listY, w: w, rowH: rowH, gap: gap }
  };
};

module.exports = Layout;
