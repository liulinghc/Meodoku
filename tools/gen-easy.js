#!/usr/bin/env node
/**
 * 新手 30 关曲线生成器（v3）。
 *
 * 第 1–20 关保留已验收的 4×4 / 5×5 教学题面，来源为
 * tools/lib/easy-20.json（由旧版正式包提取，不改题面）。
 * 第 21–30 关改为 6×6 过渡教学：
 *   21–23：预放 3/2/1 只猫，21 关高亮第一处必然格；
 *   24–26：预放 1 只猫；
 *   27–30：不预放，仍要求零假设。
 * 全部 30 关都必须唯一解、布局不重复、零假设、难度不倒挂。
 *
 * 产物：tools/lib/easy-30.json，供 tools/gen-pack.js 装入正式包。
 *
 * 用法：
 *   node tools/gen-easy.js           重新生成并写入
 *   node tools/gen-easy.js --check   只复验现有文件
 */
var fs = require('fs');
var path = require('path');
var gen = require('./lib/generate');
var diff = require('../js/domain/difficulty');
var hash = require('../js/core/hash');

var ROOT = path.resolve(__dirname, '..');
var OUT = path.join(__dirname, 'lib', 'easy-30.json');
var BASE20 = path.join(__dirname, 'lib', 'easy-20.json');
var COUNT = 30;
var N6 = 6;
var TUTORIAL6_START = 21;
var GIVEN_COUNTS = { 21: 3, 22: 2, 23: 1, 24: 1, 25: 1, 26: 1 };
var NEAR_MIN = 10;

function pad3(n) {
  var s = String(n);
  while (s.length < 3) s = '0' + s;
  return s;
}

function loadJson(file) {
  if (!fs.existsSync(file)) throw new Error('缺少 ' + path.relative(ROOT, file));
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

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

function metricsOf(a) {
  return {
    given: a.givenCount,
    play: a.playable,
    placements: a.placements,
    marks: a.marks,
    lock: a.lockSteps,
    lockMarks: a.lockMarks,
    singles: a.singles,
    branches: a.branchCount,
    hints: a.hintsNeeded,
    first: a.firstMove,
    firstRule: a.firstRule || '',
    firstLock: a.firstMoveLockSteps
  };
}

function makeLevel(slot, cand, givens, analysis) {
  var lv = {
    slot: slot,
    id: 'E' + pad3(slot),
    n: cand.n,
    r: cand.r,
    s: cand.s,
    t: analysis.tier,
    d: analysis.score,
    b: analysis.branchCount,
    seed: cand.seed,
    m: metricsOf(analysis)
  };
  if (givens && givens.length) {
    lv.g = gen.encodeGivenString(cand.n, cand.solution, givens);
  }
  if (slot === 4 || slot === TUTORIAL6_START) {
    lv.h = analysis.firstMove;
  }
  return lv;
}

function collect6() {
  var out = [];
  var byRegion = {};
  for (var i = 0; i < 600; i++) {
    var seed = hash.fnv1a('md-easy30:v6:n6:' + i);
    var lv = gen.generateLevel(seed, N6, {
      attempts: 500,
      mode: 'balanced'
    });
    if (!lv) continue;
    var region = gen.decodeRegionString(lv.regionString, N6);
    var sig = diff.canonicalSignature(N6, region);
    if (byRegion[sig]) continue;
    byRegion[sig] = true;
    out.push({
      n: N6,
      seed: seed,
      r: lv.regionString,
      s: lv.solutionString,
      solution: lv.solution,
      region: region,
      sig: sig,
      vars: variants(N6, region),
      base: lv.analysis
    });
  }
  return out;
}

function chooseGiven(cands, used, count, reserved) {
  var best = null;
  for (var i = 0; i < cands.length; i++) {
    var c = cands[i];
    if (used[c.sig]) continue;
    // 零预放候选留给 27–30，避免被“预放 1 只”的低分题抢先占用。
    if (c.base.guessFree) continue;
    var sel = gen.selectGivens(c.n, c.region, c.solution, count, {
      guessFree: true,
      maxScore: 60
    });
    if (!sel || !sel.analysis.guessFree) continue;
    var near = 999;
    for (var j = 0; j < reserved.length; j++) {
      var d = nearDistance(c.vars, reserved[j]);
      if (d < near) near = d;
    }
    if (near < NEAR_MIN) continue;
    if (!best || sel.analysis.score < best.sel.analysis.score ||
      (sel.analysis.score === best.sel.analysis.score &&
        c.base.score < best.c.base.score)) {
      best = { c: c, sel: sel, near: near };
    }
  }
  if (!best) return null;
  used[best.c.sig] = true;
  return best;
}

function pickFreeSet(cands, used, reserved, count) {
  var pool = [];
  for (var i = 0; i < cands.length; i++) {
    var c = cands[i];
    if (used[c.sig] || !c.base.guessFree) continue;
    var near = 999;
    for (var j = 0; j < reserved.length; j++) {
      var d = nearDistance(c.vars, reserved[j]);
      if (d < near) near = d;
    }
    if (near < NEAR_MIN) continue;
    pool.push({ c: c, near: near });
  }
  pool.sort(function (a, b) {
    if (a.c.base.score !== b.c.base.score) {
      return a.c.base.score - b.c.base.score;
    }
    return a.c.r < b.c.r ? -1 : (a.c.r > b.c.r ? 1 : 0);
  });
  if (pool.length < count) return null;

  // 组合搜索：优先整体分低，同时保证两两距离 >= NEAR_MIN。
  var best = null;
  (function rec(start, chosen, minNear) {
    if (chosen.length === count) {
      var maxScore = chosen[chosen.length - 1].c.base.score;
      if (!best || maxScore < best.maxScore ||
        (maxScore === best.maxScore && minNear > best.minNear)) {
        best = { list: chosen.slice(), maxScore: maxScore, minNear: minNear };
      }
      return;
    }
    for (var k = start; k < pool.length; k++) {
      var ok = true;
      var local = 999;
      for (var q = 0; q < chosen.length; q++) {
        var d = nearDistance(pool[k].c.vars, chosen[q].c.vars);
        if (d < NEAR_MIN) { ok = false; break; }
        if (d < local) local = d;
      }
      if (!ok) continue;
      chosen.push(pool[k]);
      rec(k + 1, chosen, Math.min(minNear, local));
      chosen.pop();
    }
  })(0, [], 999);
  if (!best) return null;
  for (var b = 0; b < best.list.length; b++) {
    used[best.list[b].c.sig] = true;
    reserved.push(best.list[b].c.vars);
  }
  return best.list;
}

function build() {
  var old = loadJson(BASE20);
  if (!old.levels || old.levels.length !== 20) {
    throw new Error('easy-20 数量非法');
  }
  var levels = [];
  for (var oi = 0; oi < old.levels.length; oi++) {
    var ol = old.levels[oi];
    ol.slot = oi + 1;
    ol.id = "E" + pad3(oi + 1);
    levels.push(ol);
  }
  var reserved = [];
  for (var i = 0; i < levels.length; i++) {
    var region = gen.decodeRegionString(levels[i].r, levels[i].n);
    reserved.push(variants(levels[i].n, region));
  }

  var cands = collect6();
  if (cands.length < 30) throw new Error('6×6 候选不足: ' + cands.length);
  var used = {};
  var slots = [21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
  var picked = {};

  // 先选 27–30 的零预放题，避免被 1 只预放的低分题占用候选。
  var freePicks = pickFreeSet(cands, used, reserved, 4);
  if (!freePicks) throw new Error('第 27–30 关零预放候选不足');
  freePicks.sort(function (a, b) {
    if (a.c.base.score !== b.c.base.score) {
      return a.c.base.score - b.c.base.score;
    }
    return a.c.r < b.c.r ? -1 : (a.c.r > b.c.r ? 1 : 0);
  });
  for (var f = 0; f < 4; f++) {
    picked[27 + f] = makeLevel(27 + f, freePicks[f].c, [], freePicks[f].c.base);
  }

  for (var s = 0; s < 6; s++) {
    var slot = slots[s];
    var count = GIVEN_COUNTS[slot] || 0;
    var pick = chooseGiven(cands, used, count, reserved);
    if (!pick) throw new Error('第 ' + slot + ' 关候选不足');
    picked[slot] = makeLevel(slot, pick.c, pick.sel.givens, pick.sel.analysis);
    reserved.push(pick.c.vars);
  }

  for (var q = 21; q <= 30; q++) levels.push(picked[q]);

  // 难度不倒挂：21–30 按实际档位/分数复核，不能因预放数量变化倒挂。
  var last = -1;
  for (var k = 20; k < levels.length; k++) {
    if (levels[k].d < last) {
      throw new Error('第 ' + (k + 1) + ' 关难度倒挂');
    }
    last = levels[k].d;
  }

  var pack = {
    schema: 3,
    generator: 'md-easy/3',
    note: '1–20 保留 4×4/5×5 教学；21–30 为 6×6 过渡教学（预放 3/2/1/1/1/1/0…），由 tools/gen-easy.js 生成，勿手改。',
    total: COUNT,
    levels: levels
  };
  fs.writeFileSync(OUT, JSON.stringify(pack, null, 2) + '\n', 'utf8');
  console.log('6×6 候选 ' + cands.length + ' 个；已写入 ' +
    path.relative(ROOT, OUT) + '（' + COUNT + ' 关，' +
    Math.round(fs.statSync(OUT).size / 1024) + 'KB）');
  printReport(levels);
}

function expectedGiven(slot) {
  if (slot <= 3) return 4 - slot;
  if (slot >= 21 && slot <= 23) return 24 - slot;
  if (slot >= 24 && slot <= 26) return 1;
  return 0;
}

function check() {
  if (!fs.existsSync(OUT)) {
    console.error('缺少 ' + path.relative(ROOT, OUT) + '，请先运行 node tools/gen-easy.js');
    process.exitCode = 1;
    return;
  }
  var pack = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  var bad = [];
  var seen = {};
  var seenVars = [];
  var lastScore = -1;
  if (pack.schema !== 3 || pack.total !== COUNT || !pack.levels ||
    pack.levels.length !== COUNT) {
    bad.push('文件结构非法');
  } else {
    for (var i = 0; i < pack.levels.length; i++) {
      var lv = pack.levels[i];
      var slot = i + 1;
      if (lv.slot !== slot || lv.id !== 'E' + pad3(slot)) {
        bad.push('#' + slot + ' 槽位/ID 非法');
        continue;
      }
      var wantN = slot <= 10 ? 4 : (slot <= 20 ? 5 : 6);
      if (lv.n !== wantN) bad.push('#' + slot + ' 尺寸非法');
      var v = gen.validateLevel(lv);
      if (!v.ok) {
        bad.push('#' + slot + ':' + v.errors.join('|'));
        continue;
      }
      var region = gen.decodeRegionString(lv.r, lv.n);
      var solution = gen.decodeSolutionString(lv.s);
      var givens = [];
      if (lv.g) {
        givens = gen.decodeGivenString(lv.g, lv.n, solution);
        if (givens === null) {
          bad.push('#' + slot + ' 预放编码非法');
          continue;
        }
      }
      var wantGiven = expectedGiven(slot);
      if (givens.length !== wantGiven) {
        bad.push('#' + slot + ' 预放数 ' + givens.length + '≠' + wantGiven);
      }
      var a = diff.analyzeDifficulty(lv.n, region, givens);
      if (!a) {
        bad.push('#' + slot + ' 难度分析失败');
        continue;
      }
      if (a.tier !== lv.t || a.score !== lv.d || a.branchCount !== lv.b) {
        bad.push('#' + slot + ' 档位/分数不一致');
      }
      if (!a.guessFree || a.branchCount !== 0) {
        bad.push('#' + slot + ' 需要假设');
      }
      if (a.firstMove < 0) bad.push('#' + slot + ' 无第一处突破口');
      if (slot === 21) {
        if (typeof lv.h !== 'number' || lv.h !== a.firstMove) {
          bad.push('#21 高亮格不是第一处突破口');
        }
      } else if (slot === 4) {
        if (typeof lv.h !== 'number' || lv.h !== a.firstMove) {
          bad.push('#4 高亮格不是第一处突破口');
        }
      } else if (lv.h !== undefined) {
        bad.push('#' + slot + ' 不应高亮');
      }
      if (slot === 21) lastScore = -1;
      if (lv.d < lastScore) bad.push('#' + slot + ' 难度分倒挂');
      lastScore = lv.d;
      var sig = diff.canonicalSignature(lv.n, region);
      if (seen[sig]) bad.push('#' + slot + ' 布局重复');
      seen[sig] = true;
      var vars = variants(lv.n, region);
      if (lv.n === 6) {
        for (var j = 0; j < seenVars.length; j++) {
          if (seenVars[j].n === 6 && nearDistance(vars, seenVars[j].vars) < NEAR_MIN) {
            bad.push('#' + slot + ' 与 #' + seenVars[j].slot + ' 6×6 布局过近');
          }
        }
      }
      seenVars.push({ n: lv.n, slot: slot, vars: vars });
    }
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log('前 30 关校验通过：4×4/5×5 保留，21–30 为 6×6 过渡教学，' +
    '全部零假设、唯一解、预放数正确、无重复/过近布局、难度不倒挂');
  printReport(pack.levels);
}

function tableRow(lv) {
  var m = lv.m || {};
  return [
    '#' + String(lv.slot),
    lv.n + '×' + lv.n,
    '预放' + (m.given || 0),
    'D' + lv.d + '/T' + lv.t,
    '推理' + (m.placements || 0),
    '打叉' + (m.marks || 0),
    '假设' + (m.branches || 0),
    '首选' + (m.first < 0 ? '-' : m.first) + '/' + (m.firstRule || '-')
  ].join('  ');
}

function printReport(levels) {
  for (var i = 0; i < levels.length; i++) console.log('  ' + tableRow(levels[i]));
}

if (process.argv.indexOf('--check') >= 0) check();
else build();
