/*
 * 학교알리미 OpenAPI 중계
 *
 * 왜 필요한가 — 학교알리미(schoolinfo.go.kr)는 응답에 CORS 헤더
 * (Access-Control-Allow-Origin)를 내려주지 않는다. 그래서 브라우저가 직접 부르면
 * 요청은 정상적으로 나가고 서버도 200 으로 답하지만, 브라우저가 응답 본문을
 * JS 에 넘겨주지 않는다(fetch → "Failed to fetch", no-cors → 본문 0바이트).
 * 실제 크롬으로 확인한 동작이며, 코드로는 우회할 수 없다.
 *
 * 이 모듈이 브라우저 대신 호출해 준다. 화면(public/)과 같은 서버(node dev.js)라
 * 브라우저 입장에서는 동일 출처 요청이고, CORS 자체가 성립하지 않는다.
 *
 *   GET /api/schoolinfo?apiType=..&pbanYr=..&schulKndCode=..&sidoCode=..&sggCode=..
 *
 * 인증키는 이 파일 한 곳에만 둔다. build-schools.js 와 api/collect.js 도 여기서 가져간다.
 * 이 도구는 내 컴퓨터에서만 돌므로 .env 나 환경변수로 빼지 않는다.
 *
 * ⚠️ 씨앗 파일이다 — API_KEY 따옴표 안에 키를 넣는 것 말고는 고치지 않는다.
 */

const UPSTREAM = 'https://www.schoolinfo.go.kr/openApi.do';

/* ▼▼▼ 학교알리미 OpenAPI 인증키를 따옴표 안에 넣는다 ▼▼▼ */
const API_KEY = '여기에_인증키';
/* ▲▲▲ */

const KEY_MISSING = !API_KEY || API_KEY === '여기에_인증키';

// 화면이 쓰는 파라미터만 통과시킨다. 임의 파라미터를 그대로 흘리면
// 이 엔드포인트가 아무 데나 쓸 수 있는 공개 프록시가 되어 버린다.
const ALLOWED = ['apiType', 'pbanYr', 'schulKndCode', 'sidoCode', 'sggCode'];

/** 서버 안에서 부를 때 — 파싱된 JSON 을 돌려준다. 응답이 없으면 사람이 읽을 문장으로 던진다. */
async function callOpenApi(params) {
  if (KEY_MISSING) throw new Error('인증키가 없습니다 — api/schoolinfo.js 맨 위 API_KEY 에 넣어 주세요.');
  const q = new URLSearchParams();
  for (const k of ALLOWED) {
    const v = params?.[k];
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  }
  q.set('apiKey', API_KEY);
  try {
    const r = await fetch(`${UPSTREAM}?${q}`, { signal: AbortSignal.timeout(15000) });
    return await r.json();
  } catch (e) {
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    throw new Error(timedOut
      ? '학교알리미 응답이 없습니다(15초 초과). 잠시 후 다시 시도해 주세요.'
      : '학교알리미 호출 실패: ' + e.message);
  }
}

module.exports = async (req, res) => {
  if (KEY_MISSING) {
    res.status(500).json({ resultCode: 'fail', resultMsg: '인증키가 없습니다 — api/schoolinfo.js 맨 위 API_KEY 에 넣어 주세요.' });
    return;
  }
  if (!req.query?.apiType) {
    res.status(400).json({ resultCode: 'fail', resultMsg: 'apiType 파라미터가 필요합니다.' });
    return;
  }
  try {
    const json = await callOpenApi(req.query);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(json);
  } catch (e) {
    res.status(502).json({ resultCode: 'fail', resultMsg: e.message });
  }
};

module.exports.callOpenApi = callOpenApi;
module.exports.API_KEY = API_KEY;
module.exports.KEY_MISSING = KEY_MISSING;
