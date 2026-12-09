#!/usr/bin/env node
/**
 * 正式关卡包生成器 v5（600 关，两个包）。
 *
 * 内容结构：
 *   1–30   沿用 tools/lib/easy-30.json（4×4 10 + 5×5 10 + 6×6 10）
 *   31–40  6×6 过渡后的正式关
 *   41–600 章节化 6×6 / 7×7 / 8×8 / 9×9
 *
 * 尺寸总量：
 *   4×4 10 / 5×5 10 / 6×6 130 / 7×7 230 / 8×8 130 / 9×9 90 = 600
 *
 * 去重标准：
 *   - 区域布局在 8 对称 + 区域重编号下唯一；
 *   - 同尺寸区域 Hamming 距离不低于阈值（6×6 6、7×7 12、8×8 20、9×9 24）；
 *   - 同尺寸解法骨架有全局上限（6×6 10、7×7 5、8×8 4、9×9 4）；
 *   - 6×6/7×7 同章同骨架最多 2 关且间隔至少 10 关；
 *     8×8/9×9 同章同骨架最多 1 关；
 *   - 与新手 30 关、每日挑战池不与主包做布局重复（每日只查精确签名）。
 *
 * 正式包：
 *   levels/pack-001.json / .js  第 1–300 关
 *   levels/pack-002.json / .js  第 301–600 关
 *
 * 用法：
 *   node tools/gen-pack.js           重新生成并复验
 *   node tools/gen-pack.js --check   只复验现有两个包
 */
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var gen = require('./lib/generate');
var diff = require('../js/domain/difficulty');
var hash = require('../js/core/hash');

var ROOT = path.resolve(__dirname, '..');
var EASY_FILE = path.join(__dirname, 'lib', 'easy-30.json');
var DAILY_FILE = path.join(ROOT, 'levels', 'daily-365.json');
var PACK1_JSON = path.join(ROOT, 'levels', 'pack-001.json');
var PACK1_JS = path.join(ROOT, 'levels', 'pack-001.js');
var PACK2_JSON = path.join(ROOT, 'levels', 'pack-002.json');
var PACK2_JS = path.join(ROOT, 'levels', 'pack-002.js');

var TOTAL = 600;
var CHAPTER_SIZE = 20;
var EASY_COUNT = 30;
var SIZES = { 4: 10, 5: 10, 6: 130, 7: 230, 8: 130, 9: 90 };

var THRESHOLD = { 6: 6, 7: 12, 8: 20, 9: 24 };
var SKELETON_CAP = { 6: 10, 7: 5, 8: 4, 9: 4 };
var CHAPTER_SKELETON_CAP = { 6: 2, 7: 2, 8: 1, 9: 1 };
var CHAPTER_SKELETON_GAP = { 6: 10, 7: 10, 8: 20, 9: 20 };

var CHAPTER_SPECS = [];
(function buildSpecs() {
  var ch;
  for (ch = 3; ch <= 5; ch++) CHAPTER_SPECS.push({ ch: ch, six: 20 });
  for (ch = 6; ch <= 10; ch++) CHAPTER_SPECS.push({ ch: ch, six: 10, seven: 10 });
  for (ch = 11; ch <= 18; ch++) CHAPTER_SPECS.push({ ch: ch, seven: 20 });
  for (ch = 19; ch <= 22; ch++) {
    CHAPTER_SPECS.push({ ch: ch, seven: 5, eight: 10, nine: 5 });
  }
  for (ch = 23; ch <= 26; ch++) CHAPTER_SPECS.push({ ch: ch, eight: 11, nine: 9 });
  for (ch = 27; ch <= 28; ch++) CHAPTER_SPECS.push({ ch: ch, eight: 12, nine: 8 });
  for (ch = 29; ch <= 30; ch++) CHAPTER_SPECS.push({ ch: ch, eight: 11, nine: 9 });
})();

function pad3(n) {
  var s = String(n);
  while (s.length < 3) s = '0' + s;
  return s;
}

function loadJson(file, label) {
  if (!fs.existsSync(file)) throw new Error('缺少 ' + label + ' ' + path.relative(ROOT, file));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

var SYM = [
  function (r, c, n) { return [r, c]; },
  function (r, c, n) { return [c, n - 1 - r]; },
  function (r, c, n) { return [n - 1 - r, n - 1 - c]; },
  function (r, c, n) { return [n - 1 - c, r]; },
  function (r, c, n) { return [r, n - 1 - c]; },
  function (r, c, n) { return [n - 1 - r, c]; },
  function (r, c, n) { return [c, r]; },
  function (r, c, n) { return [n - 1 - c, n - 1 - r]; }
];

function relabelGrid(n, grid) {
  var map = {};
  var next = 0;
  var out = '';
  for (var i = 0; i < n * n; i++) {
    if (!(grid[i] in map)) map[grid[i]] = next++;
    out += String.fromCharCode(48 + map[grid[i]]);
  }
  return out;
}

function variants(n, region) {
  var out = [];
  for (var t = 0; t < SYM.length; t++) {
    var moved = new Array(n * n);
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        var p = SYM[t](r, c, n);
        moved[r * n + c] = region[p[0] * n + p[1]];
      }
    }
    out.push(relabelGrid(n, moved));
  }
  return out;
}

function nearDistance(a, b) {
  var min = 999;
  if (a[0].length !== b[0].length) return min;
  for (var i = 0; i < a.length; i++) {
    for (var j = 0; j < b.length; j++) {
      var d = 0;
      for (var k = 0; k < a[i].length; k++) {
        if (a[i].charCodeAt(k) !== b[j].charCodeAt(k)) d++;
      }
      if (d < min) min = d;
    }
  }
  return min;
}

function canonicalSolution(n, solution) {
  var best = null;
  for (var t = 0; t < SYM.length; t++) {
    var out = new Array(n);
    for (var r = 0; r < n; r++) {
      var c = solution[r];
      var p = SYM[t](r, c, n);
      out[p[0]] = p[1];
    }
    var s = out.join('');
    if (best === null || s < best) best = s;
  }
  return n + ':' + best;
}

function decodeLevelRegion(lv) {
  return gen.decodeRegionString(lv.r, lv.n);
}

function easySignatures(easy) {
  var exact = {};
  var near = { 6: [], 7: [], 8: [], 9: [] };
  for (var i = 0; i < easy.levels.length; i++) {
    var lv = easy.levels[i];
    var region = decodeLevelRegion(lv);
    exact[diff.canonicalSignature(lv.n, region)] = lv.id;
    if (near[lv.n]) near[lv.n].push(variants(lv.n, region));
  }
  return { exact: exact, near: near };
}

function dailySignatures() {
  var exact = {};
  if (!fs.existsSync(DAILY_FILE)) return exact;
  var pack = JSON.parse(fs.readFileSync(DAILY_FILE, 'utf8'));
  var pools = [pack.t3 || [], pack.t4 || []];
  for (var p = 0; p < pools.length; p++) {
    for (var i = 0; i < pools[p].length; i++) {
      var lv = pools[p][i];
      var region = gen.decodeRegionString(lv.r, lv.n);
      exact[diff.canonicalSignature(lv.n, region)] = 'daily:' + lv.id;
    }
  }
  return exact;
}

function makeCandidate(lv) {
  var region = gen.decodeRegionString(lv.regionString, lv.n);
  return {
    n: lv.n,
    seed: lv.seed,
    r: lv.regionString,
    s: lv.solutionString,
    solution: lv.solution,
    region: region,
    sig: diff.canonicalSignature(lv.n, region),
    variants: variants(lv.n, region),
    skeleton: canonicalSolution(lv.n, lv.solution),
    tier: lv.tier,
    score: lv.difficulty,
    branch: lv.branch
  };
}

/**
 * 生成同尺寸候选池。
 * 生成是确定性的；达到 target 数量或 maxTries 后停止。
 */
function buildPool(n, target, maxTries, attempts, reservedExact, reservedNear) {
  var out = [];
  var exact = {};
  var skeletonCount = {};
  var t0 = Date.now();
  for (var i = 0; i < maxTries && out.length < target; i++) {
    var seed = hash.fnv1a('md-pack600:v1:n' + n + ':' + i);
    var lv = gen.generateLevel(seed, n, {
      attempts: attempts,
      mode: 'balanced'
    });
    if (!lv) continue;
    var cand = makeCandidate(lv);
    if (reservedExact[cand.sig] || exact[cand.sig]) continue;
    var cap = SKELETON_CAP[n];
    if ((skeletonCount[cand.skeleton] || 0) >= cap) continue;

    var near = 999;
    for (var j = 0; j < out.length; j++) {
      var d = nearDistance(cand.variants, out[j].variants);
      if (d < near) near = d;
      if (near < THRESHOLD[n]) break;
    }
    if (near < THRESHOLD[n]) continue;
    var reserved = Array.isArray(reservedNear) ? reservedNear : (reservedNear[n] || []);
    for (var k = 0; k < reserved.length; k++) {
      var rd = nearDistance(cand.variants, reserved[k]);
      if (rd < THRESHOLD[n]) { near = rd; break; }
    }
    if (near < THRESHOLD[n]) continue;

    exact[cand.sig] = true;
    skeletonCount[cand.skeleton] = (skeletonCount[cand.skeleton] || 0) + 1;
    cand.skeletonCount = skeletonCount[cand.skeleton];
    out.push(cand);
  }
  out.sort(function (a, b) {
    if (a.score !== b.score) return a.score - b.score;
    if (a.n !== b.n) return a.n - b.n;
    return a.r < b.r ? -1 : (a.r > b.r ? 1 : 0);
  });
  console.log('  ' + n + '×' + n + ' 候选 ' + out.length + '/' + target +
    '（' + (Date.now() - t0) + 'ms）');
  return out;
}

function chapterSkeletonState(levels) {
  var state = {};
  for (var i = 0; i < levels.length; i++) {
    var key = levels[i].skeleton;
    if (!state[key]) state[key] = [];
    state[key].push(i);
  }
  return state;
}

function chooseForChapter(pool, used, count, chapterLevels, cap, gap) {
  var picked = [];
  var state = chapterSkeletonState(chapterLevels);
  for (var i = 0; i < pool.length && picked.length < count; i++) {
    var c = pool[i];
    if (used[c.sig]) continue;
    var positions = state[c.skeleton] || [];
    if (positions.length >= cap) continue;
    var pos = chapterLevels.length + picked.length;
    var ok = true;
    for (var j = 0; j < positions.length; j++) {
      if (pos - positions[j] < gap) { ok = false; break; }
    }
    if (!ok) continue;
    picked.push(c);
    if (!state[c.skeleton]) state[c.skeleton] = [];
    state[c.skeleton].push(pos);
    used[c.sig] = true;
  }
  if (picked.length !== count) {
    throw new Error('章节选关不足：需要 ' + count + '，只选到 ' + picked.length);
  }
  return picked;
}

function makeLevelFromCandidate(index, c) {
  return {
    id: 'M' + pad3(index),
    n: c.n,
    r: c.r,
    s: c.s,
    t: c.tier,
    d: c.score,
    b: c.branch,
    seed: c.seed
  };
}

function build() {
  var easy = loadJson(EASY_FILE, '前 30 关');
  if (!easy.levels || easy.levels.length !== EASY_COUNT) {
    throw new Error('前 30 关数量非法');
  }
  var easySig = easySignatures(easy);
  var dailySig = dailySignatures();

  var reservedExact = {};
  var k;
  for (k in easySig.exact) if (easySig.exact.hasOwnProperty(k)) reservedExact[k] = true;
  for (k in dailySig) if (dailySig.hasOwnProperty(k)) reservedExact[k] = true;

  console.log('生成候选池…');
  var pool6 = buildPool(6, 140, 1500, 300, reservedExact, easySig.near[6]);
  var pool7 = buildPool(7, 240, 3000, 260, reservedExact, []);
  var pool8 = buildPool(8, 140, 5000, 220, reservedExact, []);
  var pool9 = buildPool(9, 100, 7000, 220, reservedExact, []);

  if (pool6.length < 130) throw new Error('6×6 候选不足');
  if (pool7.length < 230) throw new Error('7×7 候选不足');
  if (pool8.length < 130) throw new Error('8×8 候选不足');
  if (pool9.length < 90) throw new Error('9×9 候选不足');

  var used = {};
  var levels = [];
  for (var e = 0; e < easy.levels.length; e++) {
    var el = easy.levels[e];
    levels.push({
      id: el.id,
      n: el.n,
      r: el.r,
      s: el.s,
      t: el.t,
      d: el.d,
      b: el.b,
      seed: el.seed,
      g: el.g,
      h: el.h
    });
    if (el.g === undefined) delete levels[levels.length - 1].g;
    if (el.h === undefined) delete levels[levels.length - 1].h;
  }

  // 第 31–40 关：6×6 正式关，避开 21–30 的骨架/近邻。
  var ch2 = [];
  for (var t2 = 20; t2 < 30; t2++) {
    ch2.push({
      skeleton: canonicalSolution(easy.levels[t2].n, gen.decodeSolutionString(easy.levels[t2].s))
    });
  }
  var normal6 = pool6.filter(function (c) { return c.score >= 39; });
  var picked40 = chooseForChapter(normal6, used, 10, ch2, 2, 10);
  for (var p = 0; p < picked40.length; p++) {
    levels.push(makeLevelFromCandidate(31 + p, picked40[p]));
  }

  // 第 3–30 章。
  for (var s = 0; s < CHAPTER_SPECS.length; s++) {
    var spec = CHAPTER_SPECS[s];
    var start = (spec.ch - 1) * CHAPTER_SIZE;
    var chapterLevels = [];
    // chapterLevels 只用于同章骨架/间隔，位置从 0 开始。
    if (spec.six) {
      var chosen6 = chooseForChapter(pool6, used, spec.six, chapterLevels, 2, 10);
      for (var a = 0; a < chosen6.length; a++) {
        chapterLevels.push(chosen6[a]);
      }
    }
    if (spec.seven) {
      var chosen7 = chooseForChapter(pool7, used, spec.seven, chapterLevels, 2, 10);
      for (var b = 0; b < chosen7.length; b++) chapterLevels.push(chosen7[b]);
    }
    if (spec.eight) {
      var chosen8 = chooseForChapter(pool8, used, spec.eight, chapterLevels, 1, 20);
      for (var c = 0; c < chosen8.length; c++) chapterLevels.push(chosen8[c]);
    }
    if (spec.nine) {
      var chosen9 = chooseForChapter(pool9, used, spec.nine, chapterLevels, 1, 20);
      for (var d = 0; d < chosen9.length; d++) chapterLevels.push(chosen9[d]);
    }
    if (chapterLevels.length !== CHAPTER_SIZE) {
      throw new Error('第 ' + spec.ch + ' 章数量 ' + chapterLevels.length);
    }
    // 同章按尺寸从小到大、同尺寸按难度升序。
    chapterLevels.sort(function (x, y) {
      if (x.n !== y.n) return x.n - y.n;
      if (x.score !== y.score) return x.score - y.score;
      return x.r < y.r ? -1 : (x.r > y.r ? 1 : 0);
    });
    for (var q = 0; q < chapterLevels.length; q++) {
      levels.push(makeLevelFromCandidate(start + q + 1, chapterLevels[q]));
    }
  }

  if (levels.length !== TOTAL) throw new Error('总关卡数 ' + levels.length);
  if (!verifyAll(levels, easy)) return null;

  var pack1 = levels.slice(0, 300);
  var pack2 = levels.slice(300);
  writePack(1, pack1, PACK1_JSON, PACK1_JS);
  writePack(2, pack2, PACK2_JSON, PACK2_JS);
  printChapters(levels);
  return levels;
}

function packObject(packNo, levels) {
  return {
    schema: 4,
    pack: packNo,
    version: 5,
    generator: 'md-levelgen/' + gen.GENERATOR_VERSION,
    generatedAt: new Date().toISOString().slice(0, 10),
    total: levels.length,
    tierNames: diff.TIER_NAMES,
    levels: levels
  };
}

function sha(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function writePack(packNo, levels, jsonOut, jsOut) {
  var pack = packObject(packNo, levels);
  var compactJson = JSON.stringify(pack);
  var levelBytes = Buffer.byteLength(JSON.stringify(pack.levels), 'utf8');
  var title = packNo === 1 ? '关卡包 001 —— 第 1–300 关' : '关卡包 002 —— 第 301–600 关';
  var js = [
    '/**',
    ' * ' + title + '（4×4–9×9，T1–T5，600 关制）。',
    ' * 由 tools/gen-pack.js 自动生成，请勿手改。',
    ' * 前 30 关：4×4 预放教学 + 5×5 零假设 + 6×6 过渡；g=预放猫，h=高亮格。',
    ' * r：n² 个区域字母；s：每行猫所在列；t：档位；d：难度分；b：假设数。',
    ' * 源数据见 ' + path.basename(jsonOut) + '；游戏只加载本 JS。',
    ' */',
    'module.exports = ' + compactJson + ';',
    ''
  ].join('\n');
  fs.writeFileSync(jsonOut, JSON.stringify(pack, null, 2) + '\n', 'utf8');
  fs.writeFileSync(jsOut, js, 'utf8');
  console.log('已写入 ' + path.relative(ROOT, jsOut) + '（' +
    Math.round(js.length / 1024) + 'KB，关卡数据 ' +
    Math.round(levelBytes / 1024) + 'KB，哈希 ' +
    sha(JSON.stringify(pack.levels)).slice(0, 16) + '）');
}

function verifyAll(levels, easy) {
  var bad = [];
  var seen = {};
  var solved = {};
  var seenVars = {};
  var skeletonCount = { 4: {}, 5: {}, 6: {}, 7: {}, 8: {}, 9: {} };
  var bySize = {};
  var byTier = {};
  var t0 = Date.now();
  var i;

  if (levels.length !== TOTAL) bad.push('总关卡数 ' + levels.length);
  for (i = 0; i < levels.length; i++) {
    var lv = levels[i];
    var region = decodeLevelRegion(lv);
    var v = gen.validateLevel(lv);
    if (!v.ok) {
      bad.push(lv.id + ':' + v.errors.join('|'));
      continue;
    }
    var givens = [];
    var solution = gen.decodeSolutionString(lv.s);
    if (lv.g) {
      givens = gen.decodeGivenString(lv.g, lv.n, solution);
      if (givens === null) { bad.push(lv.id + ':预放编码'); continue; }
    }
    var a = diff.analyzeDifficulty(lv.n, region, givens);
    if (!a) { bad.push(lv.id + ':难度失败'); continue; }
    if (a.tier !== lv.t || a.score !== lv.d || a.branchCount !== lv.b) {
      bad.push(lv.id + ':难度字段不一致');
    }
    if (i < EASY_COUNT) {
      if (lv.g !== easy.levels[i].g || lv.r !== easy.levels[i].r ||
        lv.s !== easy.levels[i].s) {
        bad.push(lv.id + ':前 30 关内容变化');
      }
    } else if (lv.g || lv.h !== undefined) {
      bad.push(lv.id + ':正式关不应带预放/高亮');
    }
    var sig = diff.canonicalSignature(lv.n, region);
    if (seen[sig]) bad.push(lv.id + ':布局重复 ' + seen[sig]);
    seen[sig] = lv.id;
    var vars = variants(lv.n, region);
    if (!seenVars[lv.n]) seenVars[lv.n] = [];
    if (THRESHOLD[lv.n]) {
      for (var j = 0; j < seenVars[lv.n].length; j++) {
        var vd = nearDistance(vars, seenVars[lv.n][j].vars);
        if (vd < THRESHOLD[lv.n]) {
          bad.push(lv.id + ':与 ' + seenVars[lv.n][j].id + ' 布局过近(' + vd + ')');
        }
      }
    }
    seenVars[lv.n].push({ id: lv.id, vars: vars });
    var skel = canonicalSolution(lv.n, solution);
    if (i >= EASY_COUNT) {
      skeletonCount[lv.n][skel] = (skeletonCount[lv.n][skel] || 0) + 1;
    }
    bySize[lv.n] = (bySize[lv.n] || 0) + 1;
    byTier[lv.t] = (byTier[lv.t] || 0) + 1;
    solved[lv.id] = true;
  }

  for (var n = 4; n <= 9; n++) {
    if ((bySize[n] || 0) !== SIZES[n]) bad.push(n + '×' + n + ' 数量 ' + (bySize[n] || 0));
    if (n >= 6) {
      for (var key in skeletonCount[n]) {
        if (skeletonCount[n][key] > SKELETON_CAP[n]) {
          bad.push(n + '×' + n + ' 骨架超限 ' + key + ' ×' + skeletonCount[n][key]);
        }
      }
    }
  }

  // 章节尺寸与同章骨架规则。
  for (var ch = 1; ch <= 30; ch++) {
    var start = (ch - 1) * 20;
    var end = Math.min(levels.length, ch * 20);
    var sizes = {};
    var states = {};
    for (i = start; i < end; i++) {
      sizes[levels[i].n] = (sizes[levels[i].n] || 0) + 1;
      if (i < EASY_COUNT) continue;
      var sk = canonicalSolution(levels[i].n, gen.decodeSolutionString(levels[i].s));
      if (!states[sk]) states[sk] = [];
      states[sk].push(i - start);
    }
    if (ch === 1) {
      if (sizes[4] !== 10 || sizes[5] !== 10) bad.push('第 1 章尺寸不符');
    } else if (ch === 2) {
      if (sizes[6] !== 20) bad.push('第 2 章尺寸不符');
    } else {
      var spec = CHAPTER_SPECS[ch - 3];
      if (spec.six && sizes[6] !== spec.six) bad.push('第 ' + ch + ' 章 6×6 数量');
      if (!spec.six && sizes[6]) bad.push('第 ' + ch + ' 章多出 6×6');
      if (spec.seven && sizes[7] !== spec.seven) bad.push('第 ' + ch + ' 章 7×7 数量');
      if (!spec.seven && sizes[7]) bad.push('第 ' + ch + ' 章多出 7×7');
      if (spec.eight && sizes[8] !== spec.eight) bad.push('第 ' + ch + ' 章 8×8 数量');
      if (spec.nine && sizes[9] !== spec.nine) bad.push('第 ' + ch + ' 章 9×9 数量');
    }
    for (var sk2 in states) {
      var arr = states[sk2];
      var skn = Number(sk2.split(':')[0]);
      var cap = CHAPTER_SKELETON_CAP[skn];
      if (arr.length > cap) bad.push('第 ' + ch + ' 章骨架过多 ' + sk2);
      for (var z = 1; z < arr.length; z++) {
        if (arr[z] - arr[z - 1] < CHAPTER_SKELETON_GAP[skn]) {
          bad.push('第 ' + ch + ' 章骨架过近 ' + sk2);
        }
      }
    }
  }

  console.log('复验 ' + levels.length + ' 关：' + (bad.length ? '失败' : '通过') +
    '（' + (Date.now() - t0) + 'ms）');
  console.log('档位分布 ' + JSON.stringify(byTier));
  console.log('尺寸分布 ' + JSON.stringify(bySize));
  if (bad.length) {
    console.error(bad.slice(0, 20).join('\n'));
    if (bad.length > 20) console.error('... 共 ' + bad.length + ' 条');
    process.exitCode = 1;
    return false;
  }
  return true;
}

function printChapters(levels) {
  console.log('章节难度分布：');
  for (var c = 1; c <= 30; c++) {
    var start = (c - 1) * 20;
    var end = Math.min(levels.length, c * 20);
    var tiers = {};
    var sizes = {};
    for (var i = start; i < end; i++) {
      tiers[levels[i].t] = (tiers[levels[i].t] || 0) + 1;
      sizes[levels[i].n] = (sizes[levels[i].n] || 0) + 1;
    }
    console.log('  第 ' + c + ' 章 ' + (start + 1) + '–' + end +
      ' 档位 ' + JSON.stringify(tiers) + ' 尺寸 ' + JSON.stringify(sizes));
  }
}

function loadPack(jsonFile, jsFile, label) {
  if (!fs.existsSync(jsonFile) || !fs.existsSync(jsFile)) {
    throw new Error('缺少 ' + label + '，请先运行 node tools/gen-pack.js');
  }
  var jsonPack = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  var jsPack = require(jsFile);
  if (JSON.stringify(jsonPack) !== JSON.stringify(jsPack)) {
    throw new Error(label + ' JSON/JS 不一致');
  }
  return jsonPack;
}

function check() {
  try {
    var easy = loadJson(EASY_FILE, '前 30 关');
    var p1 = loadPack(PACK1_JSON, PACK1_JS, '关卡包 001');
    var p2 = loadPack(PACK2_JSON, PACK2_JS, '关卡包 002');
    if (p1.total !== 300 || p2.total !== 300) throw new Error('包数量非法');
    var levels = p1.levels.concat(p2.levels);
    if (!verifyAll(levels, easy)) return;
    console.log('关卡包校验通过');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

if (process.argv.indexOf('--check') >= 0) check();
else build();
