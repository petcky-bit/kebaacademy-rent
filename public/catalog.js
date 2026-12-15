/*
 * 카탈로그 — 화면이 그리는 두 목록의 정본.
 *
 *   PICKS     [공시 원문 파일] 카드의 항목 (스텝 8)
 *   SECTIONS  종합 리포트 목차 창의 절 목록 (스텝 12)
 *
 * ── 왜 씨앗에 들어 있나 ──
 * 이 두 목록이 곧 리포트의 입력을 정한다. 무엇을 받느냐(PICKS)가 vault/raw 에 무엇이 쌓이는지를
 * 정하고, 목차(SECTIONS)가 프롬프트의 {{SECTIONS}} 로 들어간다. 프롬프트로 지으면 사람마다 항목이
 * 달라지고, 그러면 같은 학교라도 리포트가 달라진다. 그래서 짓지 않고 받는다.
 * **화면은 자유롭게 짓되 목록은 여기서만 꺼내라. 이 파일은 고치지 마라.**
 *
 * SECTIONS 의 정본은 docs/분석리포트_작업설명서{,_중,_초}.md §2 페이지 지도다.
 *
 * ── 쓰는 법 ──
 *   브라우저   <script src="catalog.js"></script>   →  window.SR.PICKS …
 *   Node       const SR = require('./public/catalog.js')
 *
 * ── 규칙 ──
 *   lv          학교급 코드의 끝자리를 이어 붙인 것. '234' 초·중·고 전부, '4' 고교만
 *   years       있으면 최근 N개년을 각각 한 줄로 편다(학교알리미가 연도마다 따로 공시한다)
 *   captcha     받는 중에 숫자 확인창을 띄워야 한다
 *   multi       첨부가 여러 개다 — 목록을 먼저 받고 하나씩 내린다
 *   체크박스 키  연도 없는 항목은 act 그대로(rule · club …), 연도별 항목은 act-연도(achieve-2025)
 *   저장 라벨    pickLabel() 그대로 meta 에 남긴다. 연도별 항목은 끝에 'NNNN년' 이 붙고,
 *               doneKeys() 가 그걸로 '저장됨' 을 되짚는다 — 파일명은 학교마다 달라 믿을 수 없다
 *   받는 경로    route(act) — captcha · list · collect · file
 */
(function (root) {
  'use strict';

  /* ═════════ 공시 원문 파일 ═════════
     학교알리미는 학교급마다 다른 항목을 공시한다. 실측(2026-09-08, 대치초·휘문중·휘문고):
       · 교과별 학업성취(4-나) — 초등에는 공시항목 자체가 없다. 누르면 404 다
       · 자유학기제(2-마)      — 중학교에만 있다
       · 전·출입 표(3-나)      — 초·중은 표가 차 있는데 고교는 비어 있다.
                                  고교는 OpenAPI apiType 10 으로 같은 값을 받는다(openapi.json)
       · 졸업생 진로(KESS)     — 고등학교 행에만 진학처가 채워진다 */
  const PICKS = [
    { act:'rule',       lv:'234', t:'학업성적관리규정',
      d:'학교가 올린 첨부 원본 · .hwp / .hwpx / .pdf' },
    { act:'evalplan',   lv:'23',  t:'교과별 교수·학습 및 평가계획', multi:true,
      d:{ '02':'<b>학년별 교과평가계획</b> 전수 — 단원별 평가 시기·방법 · .hwp',
          '03':'전과목 평가운영계획 원본 · .hwp / .hwpx' } },
    { act:'curriculum', lv:'234', t:'학교교육과정 편성·운영 및 평가',
      d:{ '02':'학교교육계획 <b>책자</b> · 대개 .pdf — 시수 편제표는 이 안에 있다',
          '03':'<b>시수 편제표</b>가 든 계획서 원본 · .xlsx / .hwpx / .pdf',
          '04':'<b>학점편제표</b>가 든 계획서 원본 · .hwpx / .hwp / .pdf' } },
    { act:'achieve',    lv:'34',  t:'교과별 학업성취 사항', years:3, captcha:true,
      d:'과목별 평균 · 성취도(A~E) 분포 · .xls' },
    { act:'move',       lv:'23',  t:'전·출입 및 학업중단 학생 수', years:3,
      d:'학년별 전입·전출 + <b>구/시도/전국 비교</b> · .xls' },
    { act:'paps',       lv:'2',   t:'학생의 체력 증진 (PAPS)', years:3,
      d:'학년·성별 <b>1~5등급 분포</b> + 구/시도/전국 비교 · .xls — 초4부터' },
    { act:'paps',       lv:'3',   t:'학생의 체력 증진 (PAPS)',
      d:'학년·성별 1~5등급 분포 + 구/시도/전국 비교 · .xls' },
    { act:'enter',      lv:'23',  t:'입학생 현황',
      d:{ '02':'적령·조기입학·유예 + <b>구/시도/전국 평균 입학생수</b> · .xls',
          '03':'입학 구분별 인원 + 구/시도/전국 평균 입학생수 · .xls' } },
    { act:'roster',     lv:'23',  t:'학년별·학급별 학생수',
      d:'반별 남녀 인원 전수 · .xls' },
    { act:'hours',      lv:'23',  t:'수업일수 및 수업시수',
      d:'학년별 수업일수 · 주당 시수 + 구/시도/전국 비교 · .xls' },
    { act:'freesem',    lv:'3',   t:'자유학기제 운영',
      d:'운영학기 · 자유학기활동 영역별 시수 · .xls — 중학교만' },
    { act:'special',    lv:'23',  t:'교육운영 특색사업',
      d:'자율학교 · 수준별 수업 운영 여부 + 구/시도/전국 비율 · .xls' },
    { act:'library',    lv:'2',   t:'학교도서관 현황',
      d:'1인당 장서·대출 + 구/시도/전국 비교 · .xls' },
    { act:'counsel',    lv:'2',   t:'학생·학부모 상담',
      d:'Wee클래스 · 상담 실적 + 구/시도/전국 비교 · .xls' },
    { act:'meal',       lv:'2',   t:'급식 실시 현황',
      d:'운영방식 · 인력 + 구/시도/전국 비교 · .xls' },
    { act:'club',       lv:'234', t:'동아리 활동 현황',
      d:'창체·자율 동아리 <b>총계</b>·예산·지역 참여비율 · .xls' },
    /* 같은 공시항목(15-나)에 표와 첨부가 같이 붙어 있다. 표에는 총계만 있고 부서 전수는
       첨부에만 있다 — 이걸 안 받아서 리포트의 부서 전수 쪽이 계속 빠졌다(2026-09-11). */
    { act:'clubfile',   lv:'234', t:'동아리 부서 전수 (첨부 원본)', multi:true,
      d:'부서명·지도교사·<b>학년별 인원 전수</b> · .hwp / .hwpx / .xlsx — 표에는 없다' },
    { act:'advance',    lv:'4',   t:'졸업생 진로 · 학교 규모 추이 · 최근 3개년',
      d:'진학·<b>기타율(≈재수)</b>·학생수·교원 3개년 + 지역 평균 · .csv (KESS)' },
  ];

  const LV_NAME = { '02': '초등학교', '03': '중학교', '04': '고등학교' };
  const KIND_NM = { '02': '초', '03': '중', '04': '고' };

  /* 코드 전체를 이어 붙이면 안 된다: '0234'.includes('03') 는 false 라 조용히 어긋난다. */
  const picksFor = kind => PICKS.filter(p => p.lv.includes(String(kind || '04').slice(-1)));

  const pickName = act => (PICKS.find(p => p.act === act) || {}).t || act;
  const pickLabel = (act, year) => (year ? `${pickName(act)} ${year}년` : pickName(act));
  const pickKey = (act, year) => (year ? `${act}-${year}` : act);

  /** 이 학교급·공시연도에서 화면에 펼 행 */
  function pickRows(kind, year) {
    const k = String(kind || '04'), y = Number(year);
    const rows = [];
    for (const p of picksFor(k)) {
      const desc = typeof p.d === 'string' ? p.d : (p.d[k] || '');
      const ys = p.years ? Array.from({ length: p.years }, (_, i) => y - i) : [null];
      for (const v of ys) {
        rows.push({
          act: p.act, year: v, key: pickKey(p.act, v), label: pickLabel(p.act, v),
          title: p.t + (v === null ? '' : ` · ${v}년`), desc,
          captcha: !!p.captcha, multi: !!p.multi,
        });
      }
    }
    return rows;
  }

  /** 받는 경로
   *   captcha  achieve — /api/gongsi?act=achieve-start 로 이미지를 받고, 사람이 푼 숫자를
   *            POST /api/gongsi?act=achieve-solve 에 보낸다. 틀리면 retry 로 새 이미지가 온다
   *   list     evalplan · clubfile — 먼저 목록(JSON files[{idx,title,ext}])을 받고 &idx= 로 하나씩
   *   collect  advance — POST /api/collect?what=advance (학교알리미가 아니라 KESS 색인에서 만든다)
   *   file     그 밖 — /api/gongsi?act=..&uuid=..&name=..&year=.. 가 파일을 바로 준다 */
  const route = act => act === 'achieve' ? 'captcha'
    : (act === 'evalplan' || act === 'clubfile') ? 'list'
    : act === 'advance' ? 'collect'
    : 'file';

  /** 서버가 파일명을 안 줬을 때만 쓰는 이름. 평소에는 Content-Disposition 의 원본 이름을 쓴다. */
  const fallbackName = (act, nm, year, ext) => ({
    achieve:  `교과별학업성취사항_${nm}_${year}.xls`,
    evalplan: `평가계획_${nm}_${year}.${ext || 'hwp'}`,
    clubfile: `동아리부서전수_${nm}_${year}.${ext || 'hwp'}`,
  }[act] || `${act}_${nm}_${year}`);

  /* 평가계획 첨부 목록에는 학업성적관리규정이 섞여 온다 — rule 이 따로 받으니 건너뛴다 */
  const isRuleTitle = t => /학업\s*성적\s*관리\s*규정|성적관리규정|학업성적관리규칙/.test(String(t));

  /** 저장소 meta.files 에서 이미 받은 항목의 키를 되짚는다 (openapi · advance 도 여기 잡힌다) */
  function doneKeys(files) {
    const keys = new Set();
    for (const f of Object.values(files || {})) {
      if (!f || !f.act) continue;
      const m = String(f.label || '').match(/(\d{4})년\s*$/);
      keys.add(m ? `${f.act}-${m[1]}` : f.act);
    }
    return keys;
  }

  /* ═════════ 종합 리포트 목차 ═════════
     need  그 절을 만들려면 저장소에 있어야 하는 항목. 키는 PICKS 의 act 와 같은 축이라
           모자란 것을 그대로 [공시 원문 파일] 경로로 받아올 수 있다.
           openapi 는 PICKS 에 없다 — 학교를 고를 때 /api/collect 가 자동으로 쌓는다.
     y3    최근 3개년이 다 있어야 하는 절.
     note  자료가 있어도 안에 무엇이 들었는지는 열어 봐야 아는 것 — 경고만 띄운다. */
  const SECTIONS = {
    /* ── 고등학교 (21쪽) ── */
    '04': [
      { k:'cover', t:'표지 — 학교 기본 현황·목차',            pg:'1쪽',      need:['openapi'] },
      { k:'01',    t:'01 출결 관리 규정',                     pg:'2쪽',      need:['rule'] },
      { k:'02',    t:'02 평가 계획·수행평가 산정 기준',       pg:'3쪽',      need:['rule'] },
      { k:'03',    t:'03 성적 산출 — 분할점수·석차등급·동점자', pg:'4~5쪽',  need:['rule'] },
      { k:'04',    t:'04 결시 인정점·전입생·이의신청',        pg:'6쪽',      need:['rule'] },
      { k:'05',    t:'05 교육과정 편제 — 학점 배당표·선택군', pg:'7~8쪽',    need:['curriculum'],
        note:'첨부가 학점편제표가 아니라 계획 책자면 이 절은 빠집니다' },
      { k:'06-1',  t:'06-1 최신연도 분포 상세 (1·2·3학년)',   pg:'9~11쪽',   need:['achieve'] },
      { k:'06-2',  t:'06-2 1학년 3개년 분포',                 pg:'12~13쪽',  need:['achieve'], y3:true },
      { k:'06-3',  t:'06-3 2학년 3개년 분포',                 pg:'14~15쪽',  need:['achieve'], y3:true },
      { k:'06-4',  t:'06-4 3학년 3개년 분포',                 pg:'16~18쪽',  need:['achieve'], y3:true },
      { k:'06-5',  t:'06-5 코호트 추적',                      pg:'18쪽 하단', need:['achieve'], y3:true },
      { k:'06-6',  t:'06-6 등급컷 역산',                      pg:'18쪽 하단', need:['achieve'],
        note:'표준편차 컬럼이 있는 연도가 있어야 합니다' },
      { k:'07-1',  t:'07-1 동아리 편성 개요·분류',            pg:'19쪽',     need:['club'] },
      { k:'07-2',  t:'07-2·07-3 동아리 부서 전수',            pg:'20~21쪽',  need:['clubfile'] },
    ],
  
    /* ── 중학교 (20쪽) ── */
    '03': [
      { k:'cover', t:'표지 — 학교 기본 현황·목차',            pg:'1쪽',     need:['openapi'] },
      { k:'01',    t:'01 출결 관리 규정',                     pg:'2쪽',     need:['rule'] },
      { k:'02',    t:'02 평가 계획·수행평가 산정 기준',       pg:'3쪽',     need:['rule'] },
      { k:'03',    t:'03 성적 산출 — 5단계·3단계·자유학기',   pg:'4쪽',     need:['rule'] },
      { k:'04',    t:'04 결시 인정점·전입생·이의신청',        pg:'5쪽',     need:['rule'] },
      { k:'05-1',  t:'05-1 교과(군) 시수 배당표',             pg:'6쪽',     need:['curriculum'] },
      { k:'05-2',  t:'05-2 창체·학교자율시간 / 05-3 이수 구조', pg:'7쪽',   need:['curriculum'] },
      { k:'06',    t:'06 자유학기 운영',                      pg:'8쪽',     need:['freesem'] },
      { k:'07-1',  t:'07-1 최신학년도 분포 상세 (1·2·3학년)', pg:'9~11쪽',  need:['achieve'] },
      { k:'07-2',  t:'07-2 1학년 3개년 분포',                 pg:'12~13쪽', need:['achieve'], y3:true },
      { k:'07-3',  t:'07-3 2학년 3개년 분포',                 pg:'14~15쪽', need:['achieve'], y3:true },
      { k:'07-4',  t:'07-4 3학년 3개년 + 07-5 코호트',        pg:'16~17쪽', need:['achieve'], y3:true },
      { k:'08',    t:'08 유입과 유출 · 입학생',               pg:'18쪽',    need:['move','enter'], y3:true },
      { k:'09',    t:'09 고교 진학률 · 학교 규모 추이',       pg:'19쪽',    need:[],
        note:'KESS 색인(kess-ms.json)에서 만듭니다 — 따로 받을 자료가 없습니다' },
      { k:'10-1',  t:'10 동아리 편성 개요',                   pg:'20쪽',    need:['club'] },
      { k:'10-2',  t:'10-2·10-3 동아리 부서 전수',            pg:'21~22쪽', need:['clubfile'] },
    ],
  
    /* ── 초등학교 (20쪽) ── */
    '02': [
      { k:'cover', t:'표지 — 학교 기본 현황·목차',            pg:'1쪽',     need:['openapi'] },
      { k:'01-1',  t:'01-1 학년별 학생수·학급수 / 01-2 코호트 이동', pg:'2쪽', need:['openapi'] },
      { k:'01-3',  t:'01-3 반별 편성 전수',                   pg:'3쪽',     need:['roster'] },
      { k:'02-1',  t:'02-1 학년별 전입·전출 3개년',           pg:'4쪽',     need:['move'], y3:true },
      { k:'02-2',  t:'02-2 지역 대비 전입·전출률 / 02-3 학업중단', pg:'5쪽', need:['move'] },
      { k:'02-4',  t:'02-4 유입 타이밍 — 학년별 순전입',      pg:'6쪽',     need:['move'] },
      { k:'03',    t:'03 입학생 — 적령·조기·유예',            pg:'7쪽',     need:['enter'] },
      { k:'04-1',  t:'04-1 학업성적관리규정 골격',            pg:'8쪽',     need:['rule'] },
      { k:'04-3',  t:'04-3·04-4 학년별 교과평가계획 (1~6학년)', pg:'9~10쪽', need:['evalplan'] },
      { k:'05-1',  t:'05-1 수업일수·수업시수 / 05-2 특색사업', pg:'11쪽',   need:['hours','special'] },
      { k:'05-3',  t:'05-3 교과(군) 시수 배당',               pg:'12쪽',    need:['curriculum'],
        note:'학교교육계획 책자 안에서 편제표 쪽을 찾습니다 — 못 찾으면 이 쪽만 빠집니다' },
      { k:'06',    t:'06 체력 등급 분포 (PAPS)',              pg:'13~14쪽', need:['paps'], y3:true },
      { k:'07-1',  t:'07-1 방과후학교',                       pg:'15쪽',    need:['openapi'] },
      { k:'07-2',  t:'07-2 돌봄교실',                         pg:'16쪽',    need:['openapi'] },
      { k:'08',    t:'08 동아리 — 편성·지역비교',             pg:'17쪽',    need:['club'] },
      { k:'09',    t:'09 도서관·상담·급식',                   pg:'18쪽',    need:['library','counsel','meal'] },
      { k:'10',    t:'10 교원·시설',                          pg:'19쪽',    need:['openapi'] },
      { k:'11',    t:'11 안전·학교폭력',                      pg:'20쪽',    need:['openapi'] },
    ],
  };

  const actIsYearly = act => PICKS.some(p => p.act === act && p.years);
  const actTitle = act => act === 'openapi' ? 'OpenAPI 수집 결과' : pickName(act);

  /** 이 절에 모자란 항목 — [{act, years:[…]|null}]. have 는 doneKeys() 결과 */
  function secMissing(sec, have, year) {
    const y = Number(year);
    const out = [];
    for (const act of sec.need || []) {
      if (!actIsYearly(act)) {
        if (!have.has(act)) out.push({ act, years: null });
      } else if (sec.y3) {
        const gone = [0, 1, 2].map(i => y - i).filter(v => !have.has(`${act}-${v}`));
        if (gone.length) out.push({ act, years: gone });
      } else {
        // 3개년까지는 필요 없는 절 — 최근 세 해 중 아무 해라도 있으면 된다
        if (![0, 1, 2].some(i => have.has(`${act}-${y - i}`))) out.push({ act, years: [y] });
      }
    }
    return out;
  }

  /** 목차 창에 띄울 행. 자료가 없는 절은 on:false 로 시작한다(사람이 다시 켤 수 있다). */
  function sectionRows(kind, have, year) {
    return (SECTIONS[String(kind || '04')] || SECTIONS['04']).map(sec => {
      const missing = secMissing(sec, have, year);
      return { k: sec.k, t: sec.t, pg: sec.pg, note: sec.note || null, missing,
               ready: !missing.length, on: !missing.length };
    });
  }

  const api = {
    PICKS, SECTIONS, LV_NAME, KIND_NM,
    picksFor, pickRows, pickName, pickLabel, pickKey, route, fallbackName, isRuleTitle, doneKeys,
    actIsYearly, actTitle, secMissing, sectionRows,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SR = api;
})(typeof window !== 'undefined' ? window : globalThis);
