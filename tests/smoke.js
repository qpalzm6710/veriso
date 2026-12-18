// 화면 동작 스모크 테스트 (jsdom). 사용법: node smoke.js <Veriso.html>
const fs = require('fs');
const {JSDOM} = require('jsdom');
const html = fs.readFileSync(process.argv[2], 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if(cond){ pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };

function boot(seed){
  const dom = new JSDOM(html, {runScripts:'dangerously', url:'https://example.test/veriso/', pretendToBeVisual:true,
    beforeParse(w){ if(seed) Object.keys(seed).forEach(k => w.localStorage.setItem(k, seed[k])); w.print = () => {}; }});
  const w = dom.window;
  const $ = id => w.document.getElementById(id);
  const ws = () => JSON.parse(w.localStorage.getItem('veriso_workspace'));
  const active = () => { const s = ws(); return s.projects.find(p => p.id === s.activeId); };
  return {w, $, ws, active};
}

// 1. 외부 요청 없음
ok('외부 리소스 참조 없음(글꼴 포함, 저장소 링크 제외)', !/<(?:link|script|img|iframe)[^>]*(?:src|href)\s*=\s*["']https?:/i.test(html) && !/url\(\s*["']?https?:/i.test(html));

// 2. 첫 실행: 샘플 2개
let t = boot();
ok('첫 실행 시 샘플 프로젝트 2개', t.ws().projects.length === 2, t.ws().projects.length);
const kr = t.ws().projects[0], eu = t.ws().projects[1];
ok('국내 샘플: 7문장 중 6건 탐지(레몬·라임 문장 제외)', kr.claims.length === 6, kr.claims.map(c => c.sentence));
ok('EU 샘플: 7문장 중 6건 탐지(sticky residue 문장 제외)', eu.claims.length === 6, eu.claims.map(c => c.sentence));
ok('국내 샘플 1번: 함량(%) 누락을 잡음', kr.claims[0].missing.some(m => m.includes('함량')), kr.claims[0].missing);
ok('EU 샘플 1번: 함량(%) 누락을 잡음', eu.claims[0].missing.some(m => m.includes('함량')), eu.claims[0].missing);
ok('EU 샘플 2번: 인증번호 누락을 잡음', eu.claims[1].missing.some(m => m.includes('인증번호')), eu.claims[1].missing);
ok('EU 샘플 2번: 상쇄 여부 확인 문구(단정 아님)', eu.claims[1].missing.some(m => m.includes('상쇄(크레딧) 사용 여부 확인 필요')), eu.claims[1].missing);
const keysOk = (c, keys) => keys.every(k => c.types.concat(c.eu).some(x => k.startsWith(x + '-')));
ok('샘플 증빙 기록이 실제 유형에 붙어 있음', keysOk(kr.claims[0], Object.keys(kr.claims[0].ev)) && keysOk(kr.claims[1], Object.keys(kr.claims[1].ev)) && keysOk(eu.claims[1], Object.keys(eu.claims[1].ev)) && keysOk(eu.claims[2], Object.keys(eu.claims[2].ev)),
  [kr.claims[0].types, kr.claims[1].types, eu.claims[1], eu.claims[2].types]);

// 3. 대장·보고서 렌더링
t.$('goDemoKr').click();
ok('주장 대장 행 렌더링', t.w.document.querySelectorAll('#rows tr.claim').length === 6);
ok('유효기간 경보 1건 이상(샘플 날짜가 오늘 기준)', Number(t.$('kExp').textContent) >= 1, t.$('kExp').textContent);
ok('수정 참고 예시가 유형 수만큼 표시', t.w.document.querySelectorAll('#rows .info-box.rewrite p').length >= 2);
t.$('goReportBtn').click();
ok('국문 보고서 렌더링', t.$('paper').textContent.includes('실증 사전점검 보고서') && t.$('paper').textContent.includes('v1.4'));
t.$('goDemoEu').click(); t.$('goReportBtn').click(); t.$('repModePif').click();
ok('PIF 부속서 초안 렌더링, 단정 표현 없음', t.$('paper').textContent.includes('REVIEW: ANNEX I PATTERN') && !t.$('paper').textContent.includes('PROHIBITED'));

// 4. 직접 추가한 주장 유지 + 문구 수정 시 증빙 기록 이어받기
t.$('goDemoKr').click();
t.$('manualSentence').value = '직접 추가한 문구입니다';
t.$('addManualClaim').click();
ok('직접 추가 후 7건', t.active().claims.length === 7);
t.$('tab-intake').click();
t.$('adText').value = t.$('adText').value.replace('미세플라스틱 무첨가, 유해성분 불검출.', '미세플라스틱 무첨가, 중금속 5종 불검출.');
t.$('adText').dispatchEvent(new t.w.Event('input', {bubbles:true}));
t.$('scopeAck').checked = false;
t.$('runRule').click();
ok('범위 확인란 미체크 시 실행 차단', !t.$('errMsg').hidden);
t.$('scopeAck').checked = true;
t.$('runRule').click();
const after = t.active();
ok('재실행 후에도 직접 추가한 주장 유지', after.claims.some(c => c.manual && c.sentence === '직접 추가한 문구입니다'), after.claims.map(c => c.sentence));
const edited = after.claims.find(c => c.sentence.includes('중금속 5종'));
ok('고친 문구가 이전 증빙 기록을 이어받음', edited && edited.ev['2-0'] === 'have' && edited.docs['2-1'], edited);

// 5. 오탐 방지 확인(환경과 무관한 문장만 넣으면 0건)
t.$('tab-intake').click();
t.$('adText').value = 'Enjoy free shipping on orders over $50.\n고객이 가장 사랑한 베스트셀러입니다.\n500ml 대용량 용기로 넉넉하게 사용하세요.\n2026년 신제품 출시 기념 할인 행사를 진행합니다.';
t.$('adText').dispatchEvent(new t.w.Event('input', {bubbles:true}));
t.$('runRule').click();
ok('환경과 무관한 문장 4개 → 자동 탐지 0건(직접 추가분만 남음)', t.active().claims.every(c => c.manual), t.active().claims.map(c => c.sentence));

// 6. v1.2 저장 데이터 이전 + 잘못된 값 정리
const legacy = {activeId:'p1', tab:'register', projects:[{id:'p1', regime:'both', product:'이전 데이터', channel:'c', date:'2026-12-17', text:'친환경 세제.',
  claims:[{sentence:'친환경 세제.', types:[1, 99], eu:['EU-01','EU-99'], missing:[], ev:{'1-0':'have','1-1':'weird'}, docs:{'1-0':'성적서'}, exp:{'1-0':'not-a-date'}}, {sentence:'', types:[1]}, {types:[1]}]}]};
t = boot({'veriso_v1_2_workspace': JSON.stringify(legacy)});
const mig = t.ws();
ok('v1.2 저장 데이터를 새 키로 이전', mig && mig.projects[0].product === '이전 데이터' && mig.schemaVersion === 2);
const mc = mig.projects[0].claims;
ok('이전 시 잘못된 유형·값 제거, 증빙 기록 유지', mc.length === 1 && mc[0].types.join() === '1' && mc[0].eu.join() === 'EU-01' && mc[0].ev['1-0'] === 'have' && !('1-1' in mc[0].ev) && mc[0].docs['1-0'] === '성적서' && !('1-0' in mc[0].exp), mc);
ok('이전 후 화면이 오류 없이 대장 표시', t.w.document.querySelectorAll('#rows tr.claim').length === 1);
ok('이전 안내 메시지 표시', t.$('toast').textContent.includes('탐지 규칙이 바뀌었습니다'), t.$('toast').textContent);

// 7. 깨진 저장 데이터로도 부팅
t = boot({'veriso_workspace': '{"projects":"oops"}'});
ok('깨진 저장 데이터 → 샘플로 정상 부팅', t.ws().projects.length === 2);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
