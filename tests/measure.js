// Veriso 탐지 정확도 측정 스크립트
// 사용법: node measure.js <Veriso.html> [testset.json] [이전 버전 html]
// HTML 안의 /* ENGINE:START */ ~ /* ENGINE:END */ 구간을 그대로 읽어 실행하므로, 화면에서 쓰는 규칙과 같은 규칙을 측정한다.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const htmlPath = process.argv[2];
const setPath = process.argv[3] || path.join(__dirname, 'testset.json');
const oldPath = process.argv[4];
if(!htmlPath){ console.error('usage: node measure.js <Veriso.html> [testset.json] [old.html]'); process.exit(1); }

function loadEngine(file){
  const html = fs.readFileSync(file, 'utf8');
  const a = html.indexOf('/* ENGINE:START');
  const b = html.indexOf('/* ENGINE:END */');
  if(a < 0 || b < 0) throw new Error('ENGINE 구간을 찾지 못했습니다: ' + file);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + '\nthis.detectSentence = detectSentence; this.detectMissing = detectMissing; this.splitSentences = splitSentences;', ctx);
  return s => ctx.detectSentence(s, 'both');
}

// v1.2에는 ENGINE 구간이 없으므로 규칙 정의만 잘라 당시 방식(정규식에 하나라도 걸리면 주장)으로 실행한다.
function loadLegacy(file){
  const html = fs.readFileSync(file, 'utf8');
  const a = html.indexOf('const TYPES = [');
  const b = html.indexOf('const SAMPLES = {');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + '\nthis.TYPES = TYPES; this.EU_RULES = EU_RULES;', ctx);
  return s => ({
    types: ctx.TYPES.filter(t => t.re.test(s)).map(t => t.n),
    eu: ctx.EU_RULES.filter(r => r.re.test(s)).map(r => r.id)
  });
}

function score(detect, rows){
  let tp = 0, fp = 0, fn = 0, tn = 0, ttp = 0, tfp = 0, tfn = 0;
  const errors = [];
  rows.forEach(r => {
    const d = detect(r.s);
    const pred = (d.types.length + d.eu.length) > 0 ? 1 : 0;
    if(pred && r.claim) tp++; else if(pred && !r.claim){ fp++; errors.push('오탐 ' + r.id + ' [' + d.types.concat(d.eu).join(',') + '] ' + r.s); }
    else if(!pred && r.claim){ fn++; errors.push('미탐 ' + r.id + ' ' + r.s); } else tn++;
    const exp = new Set(r.types);
    d.types.forEach(n => { if(exp.has(n)) ttp++; else tfp++; });
    r.types.forEach(n => { if(!d.types.includes(n)) tfn++; });
  });
  const pr = (a, b) => (a + b) ? a / (a + b) : 0;
  const f = (p, r) => (p + r) ? 2 * p * r / (p + r) : 0;
  const P = pr(tp, fp), R = pr(tp, fn), TP = pr(ttp, tfp), TR = pr(ttp, tfn);
  return {n: rows.length, tp, fp, fn, tn, precision: P, recall: R, f1: f(P, R), typePrecision: TP, typeRecall: TR, typeF1: f(TP, TR), errors};
}

const pct = x => (x * 100).toFixed(1) + '%';
const rows = JSON.parse(fs.readFileSync(setPath, 'utf8'));
const engines = [];
if(oldPath) engines.push(['이전', loadLegacy(oldPath)]);
engines.push(['현재', loadEngine(htmlPath)]);
const groups = [['전체', r => true]];
[...new Set(rows.map(r => r.set).filter(Boolean))].forEach(k => groups.push([k, r => r.set === k]));
[...new Set(rows.map(r => r.lang).filter(Boolean))].forEach(k => groups.push([k, r => r.lang === k]));

const out = [];
engines.forEach(([name, det]) => {
  groups.forEach(([g, fn]) => {
    const sc = score(det, rows.filter(fn));
    out.push({engine: name, group: g, n: sc.n, tp: sc.tp, fp: sc.fp, fn: sc.fn, tn: sc.tn,
      precision: pct(sc.precision), recall: pct(sc.recall), f1: pct(sc.f1),
      typePrecision: pct(sc.typePrecision), typeRecall: pct(sc.typeRecall), typeF1: pct(sc.typeF1)});
    if(g === '전체' && process.env.SHOW_ERRORS){ console.log('--- ' + name + ' 오류 목록'); sc.errors.forEach(e => console.log(e)); }
  });
});
console.table(out);
if(process.env.OUT_JSON) fs.writeFileSync(process.env.OUT_JSON, JSON.stringify(out, null, 2));
