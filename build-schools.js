/*
 * 전국 학교 색인 생성기 → public/schools.json
 *
 * 화면에서 시·도 → 시·군·구 → 학교급을 고르게 하지 않고, 학교 이름만 쳐서 고르게 하려면
 * 전국 학교가 미리 한 파일에 들어 있어야 한다. 공시 목록(apiType=0)은 지역 단위로만
 * 응답하므로, 여기서 모든 (시도 × 시군구 × 학교급) 조합을 한 번씩 훑어 모아 둔다.
 *
 *   node build-schools.js            # 기본 연도(2026)
 *   node build-schools.js 2025
 *
 * 공시 데이터는 연 단위로만 바뀌므로 1년에 한 번만 돌리면 된다.
 *
 * ── 결과 모양 (화면이 이대로 읽는다) ──
 *   { year: "2026", rows: [ [학교명, 학교코드, 시도, 시군구, 학교급, 주소, 고교유형, 설립, 사이트UUID], … ] }
 *   · 학교급은 초(02) · 중(03) · 고(04) 셋만. 특수·각종학교는 리포트 대상이 아니라 넣지 않는다
 *   · 폐교는 뺀다. 학교코드가 겹치면 하나만 남기고 가나다순으로 정렬한다
 *
 * ⚠️ 씨앗 파일이다 — 고치지 않는다. 에러가 나면 코드를 고치지 말고 에러를 보고한다.
 */
const fs = require('fs');
const path = require('path');

const YEAR = process.argv[2] || '2026';
/* 인증키는 api/schoolinfo.js 맨 위 상수 한 곳에만 둔다 — 여기서 다시 적지 않는다. */
const { API_KEY: KEY, KEY_MISSING } = require('./api/schoolinfo.js');
if (KEY_MISSING) {
  console.error('인증키가 없습니다 — api/schoolinfo.js 맨 위 API_KEY 에 넣고 다시 돌리세요.');
  process.exit(1);
}
const KINDS = [['02', '초'], ['03', '중'], ['04', '고']];
const CONCURRENCY = 8;

// 시도·시군구 코드표(학교알리미 배포 코드표). 화면에서는 쓰지 않고 이 색인을 만들 때만 쓴다.
const SIDO = JSON.parse(fs.readFileSync(path.join(__dirname, 'regions.json'), 'utf8'));

// 드롭다운 오른쪽에 붙는 주소는 짧을수록 읽기 쉽다 → 시·도 이름을 줄여 쓴다.
const SHORT = {
  '서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천',
  '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종', '경기도': '경기',
  '충청북도': '충북', '충청남도': '충남', '경상북도': '경북', '경상남도': '경남',
  '제주특별자치도': '제주', '강원특별자치도': '강원', '전북특별자치도': '전북',
  '전남광주통합특별시': '전남광주',
};
const shortAddr = a => {
  const s = String(a || '').trim();
  const head = Object.keys(SHORT).find(k => s.startsWith(k));
  return head ? SHORT[head] + s.slice(head.length) : s;
};
// '특수목적고등학교' 같은 긴 이름은 뱃지로 쓰기엔 길다.
const shortKnd = v => String(v || '').replace(/고등학교$/, '고').replace(/^자율형/, '자율');

const jobs = [];
for (const sido of Object.keys(SIDO))
  for (const [sgg] of SIDO[sido].s)
    for (const [kind] of KINDS) jobs.push({ sido, sgg, kind });

let failures = 0;
async function fetchOne(j, tries = 3) {
  const qs = new URLSearchParams({
    apiType: '0', pbanYr: YEAR, schulKndCode: j.kind,
    sidoCode: j.sido, sggCode: j.sgg, apiKey: KEY,
  });
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(`https://www.schoolinfo.go.kr/openApi.do?${qs}`, { signal: AbortSignal.timeout(20000) });
      const json = await r.json();
      if (json.resultCode !== 'success') throw new Error(json.resultMsg || 'fail');
      return json.list || [];
    } catch (e) {
      if (i === tries) { failures++; console.error(`  ! ${j.sido}/${j.sgg}/${j.kind} 실패: ${e.message}`); return []; }
      await new Promise(r => setTimeout(r, 600 * i));
    }
  }
}

(async () => {
  const out = [];
  let done = 0;
  const queue = jobs.slice();
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const j = queue.shift();
      const list = await fetchOne(j);
      for (const s of list) {
        if (s.CLOSE_YN === 'Y') continue;            // 폐교는 검색에 나오면 안 된다
        out.push([
          s.SCHUL_NM,                                 // 0 학교명
          s.SCHUL_CODE,                               // 1 표준학교코드
          j.sido,                                     // 2 시도코드   (공시 항목 조회에 그대로 필요)
          j.sgg,                                      // 3 시군구코드
          j.kind,                                     // 4 학교급코드
          shortAddr(s.SCHUL_RDNMA || s.ADRES_BRKDN),  // 5 주소(드롭다운 오른쪽에 표시)
          shortKnd(s.HS_KND_SC_NM),                   // 6 고교 유형(일반고/특목고…)
          s.FOND_SC_CODE || '',                       // 7 설립(공립/사립…)
          s.SHL_IDF_CD || '',                         // 8 학교알리미 사이트 UUID (공시 원문 크롤용)
        ]);
      }
      if (++done % 40 === 0) console.log(`  ${done}/${jobs.length} … ${out.length}개교`);
    }
  }));

  // 전부 실패했으면 거의 언제나 키 문제다 — 빈 색인으로 덮어쓰지 않는다
  if (!out.length) {
    console.error(`\n한 곳도 받지 못했습니다 (${failures}건 실패). api/schoolinfo.js 의 인증키를 확인하세요.`);
    process.exit(1);
  }

  // 학교코드 중복 제거 후 가나다순
  const seen = new Set();
  const rows = out.filter(r => !seen.has(r[1]) && seen.add(r[1]))
                  .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'ko'));

  const file = path.join(__dirname, 'public', 'schools.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ year: YEAR, rows }));
  const kb = (fs.statSync(file).size / 1024).toFixed(0);
  const byKind = KINDS.map(([k, n]) => `${n} ${rows.filter(r => r[4] === k).length}`).join(' · ');
  console.log(`\n완료: ${rows.length}개교 (${byKind}) → public/schools.json (${kb}KB)`);
  if (failures) console.log(`  (지역 ${failures}곳은 세 번 시도해도 실패했습니다 — 다시 돌리면 채워집니다)`);
})();
