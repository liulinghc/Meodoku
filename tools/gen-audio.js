/*
 * 生成游戏内置音效（WAV，本地资源，无版权依赖）。
 * 风格：马卡龙色的木质小音块 / 八音盒，短、轻、有尾巴，避免尖锐噪声。
 *
 *   node tools/gen-audio.js            # 重新生成 assets/audio/*.wav
 *   node tools/gen-audio.js --check    # 只校验文件存在与格式
 */
var fs = require('fs');
var path = require('path');

var ROOT = path.resolve(__dirname, '..');
var OUT = path.join(ROOT, 'assets', 'audio');
var SR = 22050;

var F = {
  A3: 220.00,
  B3: 246.94,
  C4: 261.63,
  E4: 329.63,
  G4: 392.00,
  A4: 440.00,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.00,
  C6: 1046.50,
  D6: 1174.66,
  E6: 1318.51,
  G6: 1567.98,
  C7: 2093.00
};

// 每个音色：基频 + 两枚柔和泛音；decay 越大尾巴越短。
function addNote(buf, start, dur, freq, amp, decay, opt) {
  opt = opt || {};
  var attack = opt.attack || 0.008;
  var release = opt.release || 0.07;
  var h2 = typeof opt.h2 === 'number' ? opt.h2 : 0.16;
  var h3 = typeof opt.h3 === 'number' ? opt.h3 : 0.045;
  var vibrato = opt.vibrato || 0;
  var startI = Math.max(0, Math.floor(start * SR));
  var total = Math.floor((dur + release) * SR);
  for (var i = 0; i < total; i++) {
    var t = i / SR;
    if (startI + i >= buf.length) break;
    var env = Math.min(1, t / attack) * Math.exp(-decay * t);
    if (t > dur) env *= Math.max(0, 1 - (t - dur) / release);
    if (vibrato) env *= 1 + 0.0015 * Math.sin(Math.PI * 2 * 5 * t);
    var phase = Math.PI * 2 * freq * t;
    var v = Math.sin(phase) + h2 * Math.sin(phase * 2.002) +
      h3 * Math.sin(phase * 3.006);
    buf[startI + i] += v * amp * env;
  }
}

function finish(buf, peak) {
  var max = 0;
  for (var i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]));
  var k = max > 0 ? peak / max : 1;
  // 一阶低通，削掉八音盒高频毛刺，听感更软。
  var alpha = 1 - Math.exp(-Math.PI * 2 * 5200 / SR);
  var y = 0;
  for (var j = 0; j < buf.length; j++) {
    y += alpha * (buf[j] * k - y);
    buf[j] = y;
  }
  var tail = Math.floor(0.018 * SR);
  for (var t = 0; t < tail && t < buf.length; t++) {
    buf[buf.length - 1 - t] *= t / tail;
  }
  return buf;
}

function blank(seconds) {
  return new Float32Array(Math.ceil(seconds * SR));
}

function wavBuffer(samples) {
  var dataBytes = samples.length * 2;
  var buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (var i = 0; i < samples.length; i++) {
    var v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

function build(name) {
  var b;
  if (name === 'tap') {
    b = blank(0.12);
    addNote(b, 0, 0.075, F.E6, 0.20, 30, { h2: 0.10, h3: 0.02 });
    return finish(b, 0.42);
  }
  if (name === 'mark') {
    b = blank(0.17);
    addNote(b, 0, 0.13, F.G5, 0.34, 20, { h2: 0.22 });
    addNote(b, 0.035, 0.08, F.C6, 0.10, 28);
    return finish(b, 0.52);
  }
  if (name === 'place') {
    b = blank(0.38);
    addNote(b, 0.00, 0.26, F.C5, 0.34, 12);
    addNote(b, 0.055, 0.26, F.E5, 0.28, 12);
    addNote(b, 0.11, 0.30, F.G5, 0.24, 10);
    return finish(b, 0.56);
  }
  if (name === 'clear') {
    b = blank(0.30);
    addNote(b, 0.00, 0.17, F.E5, 0.28, 16);
    addNote(b, 0.09, 0.20, F.C5, 0.24, 14);
    return finish(b, 0.50);
  }
  if (name === 'exclude') {
    b = blank(0.28);
    addNote(b, 0.00, 0.12, F.A4, 0.24, 20, { h2: 0.12 });
    addNote(b, 0.055, 0.16, F.C5, 0.20, 16, { h2: 0.12 });
    return finish(b, 0.46);
  }
  if (name === 'conflict') {
    b = blank(0.44);
    addNote(b, 0.00, 0.20, F.B3, 0.30, 8, { h2: 0.08, h3: 0.02 });
    addNote(b, 0.13, 0.24, F.A3, 0.28, 7, { h2: 0.08, h3: 0.02 });
    return finish(b, 0.48);
  }
  if (name === 'hint') {
    b = blank(0.60);
    addNote(b, 0.00, 0.30, F.C6, 0.26, 9);
    addNote(b, 0.075, 0.32, F.E6, 0.22, 8.5);
    addNote(b, 0.15, 0.38, F.G6, 0.18, 7.5);
    return finish(b, 0.48);
  }
  if (name === 'reward') {
    b = blank(0.72);
    addNote(b, 0.00, 0.26, F.C6, 0.26, 9);
    addNote(b, 0.055, 0.28, F.E6, 0.22, 8.5);
    addNote(b, 0.11, 0.34, F.G6, 0.20, 8);
    addNote(b, 0.17, 0.42, F.C7, 0.10, 6, { h2: 0.20 });
    return finish(b, 0.50);
  }
  if (name === 'win') {
    b = blank(1.85);
    addNote(b, 0.00, 0.26, F.C5, 0.26, 8);
    addNote(b, 0.13, 0.26, F.E5, 0.24, 8);
    addNote(b, 0.26, 0.26, F.G5, 0.22, 8);
    addNote(b, 0.39, 0.55, F.C6, 0.22, 5);
    addNote(b, 0.39, 0.55, F.E5, 0.12, 5);
    addNote(b, 0.39, 0.55, F.G5, 0.10, 5);
    addNote(b, 0.66, 0.60, F.E6, 0.10, 4.2);
    addNote(b, 0.82, 0.70, F.G6, 0.08, 3.6);
    return finish(b, 0.54);
  }
  throw new Error('unknown sound: ' + name);
}

var NAMES = ['tap', 'mark', 'place', 'clear', 'exclude', 'conflict',
  'hint', 'reward', 'win'];

function check() {
  var ok = true;
  var total = 0;
  NAMES.forEach(function (name) {
    var file = path.join(OUT, name + '.wav');
    if (!fs.existsSync(file)) {
      console.log('缺少 ' + path.relative(ROOT, file));
      ok = false;
      return;
    }
    var buf = fs.readFileSync(file);
    total += buf.length;
    var riff = buf.toString('ascii', 0, 4) === 'RIFF';
    var wave = buf.toString('ascii', 8, 12) === 'WAVE';
    var fmt = buf.readUInt16LE(20) === 1 && buf.readUInt16LE(22) === 1;
    var rate = buf.readUInt32LE(24);
    var bits = buf.readUInt16LE(34);
    if (!riff || !wave || !fmt || rate !== SR || bits !== 16) {
      console.log('格式错误 ' + name + '.wav');
      ok = false;
    }
  });
  if (ok) {
    console.log('audio ok: ' + NAMES.length + ' files, ' +
      (total / 1024).toFixed(1) + ' KB');
  }
  return ok;
}

if (process.argv.indexOf('--check') !== -1) {
  process.exit(check() ? 0 : 1);
}

if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
NAMES.forEach(function (name) {
  var buf = wavBuffer(build(name));
  fs.writeFileSync(path.join(OUT, name + '.wav'), buf);
});
console.log('audio generated: ' + NAMES.join(', '));
console.log('output: ' + path.relative(ROOT, OUT));
