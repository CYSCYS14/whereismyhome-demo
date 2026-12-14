/* whereismyhome app */
(() => {
  'use strict';

  const SIDO_SHORT = {
    '서울특별시': '서울', '부산광역시': '부산', '대구광역시': '대구', '인천광역시': '인천',
    '광주광역시': '광주', '대전광역시': '대전', '울산광역시': '울산', '세종특별자치시': '세종',
    '경기도': '경기', '강원특별자치도': '강원', '충청북도': '충북', '충청남도': '충남',
    '전북특별자치도': '전북', '전라남도': '전남', '전남광주통합특별시': '전남광주',
    '경상북도': '경북', '경상남도': '경남', '제주특별자치도': '제주'
  };
  const DEPOSIT_MIN = { '서울특별시': 300, '부산광역시': 300 };
  const METRO = ['대구광역시', '인천광역시', '광주광역시', '대전광역시', '울산광역시'];

  const state = {
    notices: [], regions: null, byId: {},
    profile: null, filters: { cheap: false, cat: 'all', budget: false, past: true, all: false },
    sort: 'dday', view: 'list', current: null, map: null, markers: []
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const fmt = n => (n === null || n === undefined || isNaN(n)) ? '—' : Number(n).toLocaleString('ko-KR');
  const eok = manwon => {
    if (manwon === null || manwon === undefined || isNaN(manwon)) return '—';
    const e = manwon / 10000;
    return e >= 1 ? `${e.toFixed(e >= 10 ? 1 : 2)}억` : `${fmt(Math.round(manwon))}만`;
  };
  const pct = v => (v === null || v === undefined) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  // 기준 금액(한도·소득·주택가액)은 '2억'처럼 짧게 쓴다
  const eokShort = manwon => {
    if (manwon === null || manwon === undefined || isNaN(manwon)) return '—';
    const e = manwon / 10000;
    if (e >= 1) return `${Number(e.toFixed(e >= 10 ? 1 : 2))}억`;
    return `${fmt(Math.round(manwon))}만`;
  };
  const shortSido = s => SIDO_SHORT[s] || (s || '').replace(/(특별시|광역시|특별자치시|특별자치도|도)$/, '');
  const todayStr = () => new Date().toISOString().slice(0, 10);
  // 갱신 시각 표기 — 데이터는 KST 기준(오프셋 없는 ISO)으로 저장된다.
  // 오프셋이 붙어 오면 KST로 환산하고, 없으면 이미 KST로 보고 그대로 MM-DD HH:MM만 보여 준다.
  const pad2 = n => String(n).padStart(2, '0');
  function kstStamp(s) {
    if (!s) return '';
    const t = String(s).trim();
    if (/(?:Z|[+-]\d{2}:?\d{2})$/.test(t)) {
      const d = new Date(t);
      if (!isNaN(d)) {
        const k = new Date(d.getTime() + 9 * 3600 * 1000);
        return `${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())} ${pad2(k.getUTCHours())}:${pad2(k.getUTCMinutes())}`;
      }
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(t);
    return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : t;
  }
  function paintUpdated(s) {
    const stamp = kstStamp(s);
    const hero = $('#factUpdated'); if (hero) hero.textContent = stamp || '—';
    const line = $('#syncTime'); if (line) line.textContent = stamp || '—';
    const box = $('#syncBox');
    if (box) {
      box.classList.toggle('unknown', !stamp);
      if (stamp) box.title = `청약홈 공고를 ${stamp}에 자동 갱신했습니다 (KST)`;
    }
  }
  const parseDate = s => s ? new Date(s + 'T00:00:00+09:00') : null;
  function dday(dateStr) {
    const d = parseDate(dateStr); if (!d) return null;
    const t = new Date(todayStr() + 'T00:00:00+09:00');
    return Math.round((d - t) / 86400000);
  }
  const toast = function (msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2200);
  };

  /* ---------------- 조건 저장/공유 ---------------- */
  // 처음 접속한 방문자에게는 아무 조건도 채우지 않는다.
  // 숫자 입력은 null(빈칸), 선택형은 가장 단순한 중립 상태(지역 미선택·무주택·미혼·자녀 없음)로 둔다.
  const DEFAULT_PROFILE = {
    residence: '', sgg: '', want: [], houses: 0, marriage: 'single', children: 0, birth: false,
    income: null, accountYears: null, deposit: null, cash: null, debtMonthly: null,
    contractRate: 0.1, rate: 4.5, dispose: true,
    head: 'owner', firstTime: false, dualIncome: 'single', householdSize: '',
    pastWin: 'none', residenceYears: ''
  };

  // 빈 문자열·null·NaN 은 모두 '미입력(null)'으로 본다 — 계산에서 0으로 둔갑하지 않게.
  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  }

  const PROFILE_ENUMS = {
    marriage: ['single', 'newly', 'married'],
    head: ['owner', 'member'],
    dualIncome: ['single', 'dual'],
    pastWin: ['none', 'special', 'recent5'],
    residenceYears: ['', 'lt1', '1', '2'],
    householdSize: ['', '1', '2', '3', '4']
  };
  // 저장값·공유 링크·옛 기본값이 섞여 들어와도 앱이 아는 상태로만 맞춘다.
  function normalizeProfile(raw) {
    const p = Object.assign({}, DEFAULT_PROFILE, raw || {});
    p.residence = typeof p.residence === 'string' ? p.residence : '';
    p.sgg = typeof p.sgg === 'string' ? p.sgg : '';
    p.want = Array.isArray(p.want) ? p.want.filter(x => typeof x === 'string') : [];
    const houses = numOrNull(p.houses);
    p.houses = houses === 0 || houses === 1 || houses === 2 ? houses : 0;
    const children = numOrNull(p.children);
    p.children = children === null ? 0 : Math.max(0, Math.min(2, Math.round(children)));
    p.birth = !!p.birth;
    p.firstTime = !!p.firstTime;
    p.dispose = p.dispose === null || p.dispose === undefined ? true : !!p.dispose;
    for (const k of ['income', 'accountYears', 'deposit', 'cash', 'debtMonthly']) p[k] = numOrNull(p[k]);
    for (const [k, list] of Object.entries(PROFILE_ENUMS)) {
      const v = p[k] === null || p[k] === undefined ? '' : String(p[k]);
      p[k] = list.includes(v) ? v : DEFAULT_PROFILE[k];
    }
    const rate = numOrNull(p.rate);
    p.rate = rate === null ? DEFAULT_PROFILE.rate : rate;
    const cRate = numOrNull(p.contractRate);
    p.contractRate = cRate === 0.2 ? 0.2 : DEFAULT_PROFILE.contractRate;
    return p;
  }

  // 세대주·거주기간 표기
  const RES_LABEL = { lt1: '1년 미만', '1': '1년 이상', '2': '2년 이상' };

  // 2026년 공고에 적용되는 전년도 도시근로자 가구당 월평균소득 100% (만원/월, 세전)
  // 3인 이하 753.4 / 4인 880.2 / 5인 932.7 — 공공분양 특별공급 안내 기준표
  const INCOME_BASE = { 1: 753.4, 2: 753.4, 3: 753.4, 4: 880.2, 5: 932.7 };
  function abcIncomeRatio(p) {
    const n = Math.min(Math.max(Number(p.householdSize) || 3, 1), 5);
    const base = INCOME_BASE[n] || 753.4;
    const monthly = (Number(p.income) || 0) / 12; // 연 소득(만원, 세대 합산) → 월
    return monthly / base * 100;
  }

  // Demo profile stays in memory and is never embedded in a URL.
  function loadProfile() { return normalizeProfile(null); }
  function saveProfile() {
    const el = $('#saveState');
    if (el) el.textContent = '이 화면에만 적용됨';
  }
  /* ---------------- 공고 구분 / 자격 판정 ---------------- */
  function sidoOf(n) { return n.sido || ''; }

  // 카드·상세·필터에서 쓰는 공고 구분
  function categoryOf(n) {
    if (n.specialSupply) return '임대';
    if (n.householdType === '임의공급') return '임의공급';
    if (n.kind === '무순위' || n.householdType === '무순위(사후)') return '무순위';
    return '일반분양';
  }
  const CAT_LABEL = { '일반분양': '아파트 일반분양', '무순위': '무순위', '임의공급': '임의공급', '임대': '임대' };
  const CAT_CLASS = { '일반분양': 'cat', '무순위': 'cat-rem', '임의공급': 'cat-any', '임대': 'cat-lease' };
  const METRO_SIDO = ['서울특별시', '경기도', '인천광역시'];
  const RES_LABEL_BADGE = { '해당지역': '해당지역', '기타지역': '기타지역 접수', '해당지역만': '해당지역만', '확인': '접수지역 확인' };
  const RES_CLASS = { '해당지역': 'home', '기타지역': 'other', '해당지역만': 'only', '확인': 'chk' };

  /* ---------------- 공고문 거주지역 범위 판정 ---------------- */
  const METRO_ALL = ['서울특별시', '경기도', '인천광역시'];
  // 2026 인천 행정구역 개편 전후 이름 — 공고문이 옛 이름을 쓰면 '확인 필요'로 둔다
  const SGG_ALIAS = { '검단구': ['서구'], '서해구': ['서구'], '제물포구': ['중구', '동구'], '영종구': ['중구'] };
  const normArea = s => String(s || '').replace(/\s+/g, ' ').trim();
  function myArea(p) { return normArea(`${p.residence || ''} ${p.sgg || ''}`); }
  // 공고문에 적힌 거주지역 한 줄이 내 거주지와 맞는지(true/false/null)
  function areaAllows(area, p) {
    const a = normArea(area);
    if (!a) return null;
    if (/전국/.test(a)) return true;
    if (/수도권/.test(a)) return METRO_ALL.includes(p.residence);
    if (!p.residence) return null;
    const short = shortSido(p.residence);
    const mine = [normArea(p.residence), normArea(short)];
    for (const s of mine) {
      if (a === s) return true;                                   // 시·도 전체
      if (a === normArea(`${s} ${p.sgg || ''}`)) return true;      // 시·도 + 시·군·구
    }
    if (p.sgg && (a === p.sgg || a === normArea(`${shortSido(p.sgg)} ${p.sgg}`))) return true;
    // '경기도 시흥시' 처럼 다른 시·군이면 불가, 내 시·도만 걸치면 판단 보류
    if (a.startsWith(normArea(p.residence) + ' ') || a.startsWith(normArea(short) + ' ')) {
      const tail = a.split(' ').slice(1).join(' ');
      if (p.sgg && (SGG_ALIAS[p.sgg] || []).includes(tail)) return null;   // 옛 이름
      return false;
    }
    if (mine.some(s => a.includes(s))) return null;
    return false;
  }
  function scopeMatch(n, p) {
    const scope = n.regionScope || null;
    const areas = Array.isArray(n.allowedAreas) ? n.allowedAreas.filter(Boolean) : [];
    // 거주지를 넣지 않았으면 '내 거주지 포함'을 단정하지 않는다.
    if (!p.residence && (scope === 'nationwide' || areas.some(a => /전국/.test(a)))) return 'unknown';
    if (scope === 'nationwide' || areas.some(a => /전국/.test(a))) return 'all';
    if (areas.length) {
      const res = areas.map(a => areaAllows(a, p));
      if (res.includes(true)) return 'yes';
      if (res.includes(null)) return 'unknown';
      return 'no';
    }
    if (/수도권|광역/.test(scope || '')) return METRO_ALL.includes(p.residence) ? 'yes' : 'no';
    if (scope === 'sido') return p.residence && p.residence === n.sido ? 'yes' : 'no';
    if (scope === 'sigungu') return (p.residence && p.residence === n.sido && p.sgg && p.sgg === n.sgg) ? 'yes' : 'no';
    return 'unknown';
  }
  function scopeText(n) {
    const a = (n.allowedAreas || []).filter(Boolean);
    if (n.regionScope === 'nationwide') return '전국';
    if (a.length) {
      const seen = new Set();
      const out = [];
      for (const x of a) {
        const label = shortSido(x.split(' ')[0]) + (x.split(' ')[1] ? ' ' + x.split(' ')[1] : '');
        if (seen.has(label)) continue;
        seen.add(label); out.push(label);
      }
      return out.slice(0, 4).join('·');
    }
    if (n.regionScope === 'sido') return shortSido(n.sido) + ' 거주';
    if (n.regionScope === 'sigungu') return shortSido(n.sido) + ' ' + (n.sgg || '') + ' 거주';
    if (n.regionScope === 'metro') return '수도권 거주';
    return '';
  }

  function evaluate(n, p) {
    const out = { level: 'ok', label: '', reasons: [], tags: [] };
    const sido = sidoOf(n);
    const cat = categoryOf(n);
    out.cat = cat;
    const inWant = !p.want || p.want.length === 0 || p.want.includes(sido);
    if (!inWant) { out.level = 'no'; out.label = '희망 지역 아님'; out.res = '확인'; out.reasons.push(`${shortSido(sido)}${josa(shortSido(sido), '은', '는')} 희망 지역에 없습니다.`); return out; }

    const sameSido = p.residence && p.residence === sido;
    const sameSgg = sameSido && p.sgg && n.sgg && p.sgg === n.sgg;
    const hasOther = !!(n.schedule && n.schedule.first_other);
    const metroNotice = METRO_SIDO.includes(sido);
    const scope = scopeMatch(n, p);
    const scopeLine = scopeText(n);
    // 공고문에서 읽은 거주지역 범위
    if (scopeLine) {
      out.scopeText = scopeLine;
      out.tags.push(`공고문 거주지역 ${scopeLine}`);
      if (cat === '무순위' || cat === '임의공급') {
        if (scope === 'no') out.reasons.push(`공고문 기준 거주지역은 <b>${scopeLine}</b>입니다 — 지금 거주지(${myArea(p) || '미선택'})는 범위 밖입니다.`);
        else if (!p.residence) out.reasons.push(`공고문 기준 거주지역: <b>${scopeLine}</b> — 거주 지역을 선택하면 내 거주지 포함 여부를 판정합니다.`);
        else if (scope === 'yes' || scope === 'all') out.reasons.push(`공고문 기준 거주지역: <b>${scopeLine}</b> — 내 거주지가 포함됩니다.`);
        else out.reasons.push(`공고문 기준 거주지역: <b>${scopeLine}</b> — 내 거주지 포함 여부를 시·군·구까지 확인하세요.`);
      } else {
        out.reasons.push(`공고문의 거주지역 표기: <b>${scopeLine}</b> (해당지역·기타지역 접수 기준은 아래 1순위 판정을 보세요).`);
      }
    }
    // 무순위·임의공급은 일반분양 1순위 일정(first_other)이 없고, 접수 지역을 사업주체가 정한다.
    if (cat === '무순위' || cat === '임의공급') {
      out.res = '확인';
      if (scope === 'no') {
        out.level = 'no';
        out.label = `${cat} · 거주지역 불가`;
      } else if (scope === 'yes' || scope === 'all') {
        out.level = 'ok';
        out.label = `${cat} · 내 거주지 가능`;
      } else {
        out.reasons.push(sameSido
          ? `${cat} 공고는 ${shortSido(sido)} 거주자를 대상으로 하되 해당 시·군 거주 요건을 두는 경우가 있습니다 — 공고문 확인.`
          : `${cat} 공고는 사업주체가 접수 지역을 정합니다 — ${shortSido(sido)} 거주 요건 또는 전국 접수 여부를 공고문에서 확인하세요.`);
        if (!sameSido) out.level = 'check';
      }
    } else if (sameSgg) {
      out.res = '해당지역';
      out.reasons.push('거주 시·군·구까지 같아 <b>해당지역 1순위</b> 대상입니다.');
    } else if (sameSido) {
      out.res = '해당지역';
      out.reasons.push('거주 시·도와 같아 <b>해당지역 1순위</b> 대상입니다.');
      if (p.sgg && n.sgg && p.sgg !== n.sgg) out.reasons.push(`공고 단지는 <b>${shortSido(sido)} ${n.sgg}</b> 소재입니다 — 대규모 택지지구·규제지역은 시·군·구 거주요건을 따로 봅니다.`);
    } else if (!p.residence) {
      // 거주지를 고르지 않은 첫 방문 — 해당지역·기타지역을 단정하지 않는다.
      out.res = '확인';
      out.reasons.push('거주 지역을 선택하면 이 공고의 <b>해당지역·기타지역 1순위</b> 여부를 판정합니다.');
    } else if (hasOther) {
      out.res = '기타지역';
      out.reasons.push(`거주지(${shortSido(p.residence) || '미선택'})와 달라 <b>기타지역</b> 접수입니다.`);
      if (metroNotice) out.reasons.push('수도권 공고의 기타지역 접수는 보통 <b>수도권(서울·경기·인천) 거주자</b> 기준입니다 — 비수도권 거주자는 1순위가 아닐 수 있으니 공고문을 확인하세요.');
      if (n.sgg) out.reasons.push(`이 공고의 해당지역은 <b>${shortSido(sido)} ${n.sgg}</b>입니다 — 같은 시·도 다른 시·군·구는 기타지역 접수입니다.`);
    } else {
      out.res = '해당지역만';
      out.level = 'no';
      out.reasons.push('이 공고는 <b>해당지역만</b> 접수합니다(기타지역 접수 없음).');
    }


    if (n.specialSupply) {
      out.level = 'check'; out.label = '임대주택';
      out.reasons.push('임대·토지임대부 공급이라 분양가 비교에서 제외했습니다. 자격은 공고문을 보세요.');
      return out;
    }

    if (n.householdType === '임의공급') {
      out.level = out.level === 'no' ? 'no' : 'ok';
      out.label = '임의공급 · 1주택자 가능';
      out.reasons.push('임의공급은 <b>사업주체 자율 공급</b>이라 청약통장·무주택 요건이 없습니다(공고문 확인).');
      return out;
    }
    if (n.kind === '무순위' || n.householdType === '무순위(사후)') {
      if (p.houses > 0) { out.level = 'no'; out.label = '무순위 · 1주택자 불가'; out.reasons.push('무순위(사후)는 <b>무주택세대구성원</b>만 신청할 수 있습니다(주택공급규칙 §26⑤).'); }
      else { out.label = '무순위 · 무주택 가능'; out.reasons.push('무순위는 무주택세대구성원 대상이고, 경쟁이 있으면 추첨입니다.'); }
      return out;
    }

    // 민영 분양
    const regulated = n.regulated && n.regulated.is;
    const inRegulated = !!regulated;
    // 현재 거주지 계속 거주기간 — 규제지역(투기과열·청약과열) 해당지역 1순위는 2년 이상
    if ((sameSido || sameSgg) && inRegulated) {
      if ((p.residenceYears || '') !== '2') {
        if (out.level !== 'no') out.level = 'check';
        out.reasons.push(`규제지역 해당지역 1순위는 <b>현재 거주지 2년 이상</b> 요건입니다(현재 ${RES_LABEL[p.residenceYears] || '미입력'}).`);
      } else {
        out.reasons.push('규제지역 해당지역 1순위 거주 2년 이상 요건을 채웁니다.');
      }
    }
    // 세대주 여부 — 규제지역 1순위·노부모부양 특공 요건
    if (p.head === 'member') {
      if (inRegulated && sameSido && out.level !== 'no') out.level = 'check';
      out.reasons.push('세대원입니다. 규제지역 1순위는 <b>세대주</b> 요건이 있고, 노부모부양 특공은 <b>세대주 5년 이상</b>이어야 하므로 세대원은 신청이 제한됩니다.');
      out.tags.push('세대주 요건');
    }
    if (p.houses >= 2) {
      if (regulated) { out.level = 'no'; out.label = '2주택 이상 · 규제지역 불가'; out.reasons.push('규제지역은 2주택 이상 세대가 1순위가 될 수 없습니다.'); }
      else { out.level = 'check'; out.label = '2주택 이상 · 확인 필요'; out.reasons.push('비규제지역은 2주택도 1순위가 가능하지만, 수도권 공공택지 등 예외가 있어 공고문 확인이 필요합니다.'); }
    } else if (p.houses === 1) {
      out.label = '1주택자 · 추첨제 가능';
      out.reasons.push(regulated
        ? '규제지역은 1주택자 가점제가 막혀 <b>추첨제로만</b> 넣을 수 있습니다. 추첨 물량의 75%는 무주택자에게 먼저 갑니다.'
        : '1주택자도 1순위로 넣을 수 있습니다. 가점제 물량은 무주택기간 0점으로 신청되고, 떨어지면 추첨에도 함께 들어갑니다(85㎡ 초과는 추첨 100%).');
      out.tags.push('추첨제');
    } else {
      out.label = '무주택 · 1순위 가능';
      out.reasons.push(regulated ? '규제지역 1순위: 통장 2년·세대주·5년 내 당첨 없음 요건을 봅니다.' : '비규제지역 1순위: 통장 가입기간과 예치금만 맞추면 됩니다.');
    }

    // 통장 요건 — 미입력값은 0으로 비교하지 않고 '입력 시 판정'으로 남긴다
    const needYears = regulated ? 2 : 1;
    const years = numOrNull(p.accountYears);
    const deposit = numOrNull(p.deposit);
    if (years !== null && years < needYears) { out.level = 'check'; out.reasons.push(`청약통장 가입 ${needYears}년 요건이 부족합니다(현재 ${years}년).`); }
    const needDep = DEPOSIT_MIN[sido] || (METRO.includes(sido) ? 250 : 200);
    if (deposit !== null && deposit < needDep) { out.level = 'check'; out.reasons.push(`예치금 기준 ${fmt(needDep)}만원보다 적습니다(현재 ${fmt(deposit)}만원).`); }
    const incomeMissing = numOrNull(p.income) === null;

    // 특별공급 후보 + 소득기준(맞벌이·가구원 수) 판정 — 소득이 기준을 넘어도 일반분양 1순위는 신청할 수 있다
    if (n.specialUnits > 0 && p.houses === 0) {
      if (p.marriage === 'newly') out.tags.push('신혼부부 특공');
      if (p.children >= 2) out.tags.push('다자녀 특공');
      if (p.birth) out.tags.push('신생아 특공');
      if (p.firstTime) out.tags.push('생애최초 특공');
      const dual = p.dualIncome === 'dual';
      const r = abcIncomeRatio(p);
      const limits = [];
      if (p.marriage === 'newly') limits.push(['신혼부부', dual ? 160 : 140]);
      if (p.firstTime) limits.push(['생애최초', dual ? 140 : 130]);
      if (p.birth) limits.push(['신생아', dual ? 150 : 140]);
      if (p.children >= 2) limits.push(['다자녀', dual ? 130 : 120]);
      if (limits.length && incomeMissing) {
        // 소득을 아직 넣지 않았으면 0%로 '기준 이내'라고 단정하지 않는다
        out.reasons.push(`부부합산 소득을 입력하면 특별공급 소득기준(${limits.map(([nm, lim]) => `${nm} ${lim}%`).join(' · ')}) 대비 비율과 추첨제 여부를 판정합니다.`);
      } else if (limits.length) {
        const over = limits.filter(([, lim]) => r > lim);
        const within = limits.filter(([, lim]) => r <= lim);
        const basis = `${p.householdSize >= 4 ? '4인이상' : '3인이하'} 기준`;
        const overTxt = over.map(([nm, lim]) => `${nm} ${lim}%`).join(' · ');
        if (over.length) out.tags.push('소득 초과 · 일반분양 가능');
        if (over.length && !within.length) {
          out.reasons.push(`부부합산 소득이 특별공급 기준(${overTxt}, ${basis})의 약 <b>${r.toFixed(0)}%</b>로 넘습니다. 특공은 소득 초과 시 <b>추첨제 물량</b>으로만 넣거나 제한되지만, <b>일반분양 1순위는 소득 요건이 따로 없어 그대로 신청할 수 있습니다</b>.`);
        } else if (over.length) {
          out.reasons.push(`부부합산 소득이 ${overTxt} 기준을 넘습니다(약 <b>${r.toFixed(0)}%</b>). 소득이 우선공급 기준(외벌이 100%·맞벌이 120%)을 넘으면 신혼·생애최초 특공은 <b>추첨제</b>로 신청하고, <b>일반분양 1순위</b>로도 넣을 수 있습니다. ${within.map(([nm, lim]) => `${nm} ${lim}%`).join(' · ')} 이내라 해당 특공은 신청 가능 구간입니다.`);
        } else {
          out.reasons.push(`특별공급 소득기준(${limits.map(([nm, lim]) => `${nm} ${lim}%`).join(' · ')}, ${basis}) 대비 약 <b>${r.toFixed(0)}%</b> — 기준 이내입니다. 소득이 우선공급 기준(외벌이 100%·맞벌이 120%)을 넘으면 특공은 <b>추첨제</b>로 신청하고, <b>일반분양 1순위</b>로도 넣을 수 있습니다.`);
        }
      }
    }
    if (p.birth && p.houses > 0) out.tags.push('출산특례 1회');

    // 과거 당첨 이력 — 특공 평생 1회(출산특례 포함), 최근 5년 내 재당첨 제한
    if (p.pastWin === 'special') {
      out.tags = out.tags.filter(t => !/특공|특례/.test(t));
      out.reasons.push('특별공급 당첨 이력이 있어 <b>평생 1회 제한</b>(출산특례 포함) 대상입니다 — 특별공급은 신청할 수 없고 일반공급으로만 넣을 수 있습니다.');
      if (out.level !== 'no') out.level = 'check';
    } else if (p.pastWin === 'recent5') {
      out.reasons.push('<b>최근 5년 내 당첨</b> 이력이 있어 재당첨 제한 기간이 남아 있을 수 있습니다 — 공고문의 재당첨 제한 표(제한 단지·기간)를 확인하세요.');
      if (out.level !== 'no') out.level = 'check';
      out.tags.push('재당첨 제한');
    }

    // 미입력 항목 — 판정을 '불가'로 만들지 않고 '입력 시 판정'으로 남긴다
    const missing = [];
    if (incomeMissing) missing.push('연소득');
    if (years === null) missing.push('청약통장 가입기간');
    if (deposit === null) missing.push('예치금');
    if (missing.length) {
      if (out.level !== 'no') { out.level = 'check'; out.label = '조건 입력 필요'; }
      out.reasons.push(`${missing.join('·')}${josa(missing[missing.length - 1], '을', '를')} 입력하면 1순위·소득 요건을 함께 판정합니다.`);
    }

    if (out.level !== 'no' && !out.label) out.label = '확인 필요';
    if (out.level === 'ok' && out.reasons.some(r => r.includes('기타지역'))) out.level = 'check';
    return out;
  }

  /* ---------------- 자금 계산 ---------------- */
  function acquisitionTax(price, m2) {
    let rate = price <= 60000 ? 1 : price <= 90000 ? (price * 2 / 30000 - 3) : 3;
    if (!(rate >= 1 && rate <= 3)) rate = 3;
    let tax = price * rate / 100;              // 취득세
    tax += price * 0.1 / 100;                  // 지방교육세
    if (m2 > 85) tax += price * 0.2 / 100;     // 농특세(85㎡ 초과)
    return { rate, total: Math.round(tax) };
  }

  function dsrLimit(annualIncome, monthlyDebt, annualRate, years = 30) {
    const cap = annualIncome * 0.4 / 12;         // 월 상환 한도(40%)
    const avail = Math.max(0, cap - monthlyDebt);
    const r = annualRate / 100 / 12, n = years * 12;
    if (avail <= 0 || r <= 0) return 0;
    return Math.round(avail * (Math.pow(1 + r, n) - 1) / (r * Math.pow(1 + r, n)));
  }

  function ltvRate(p, regulated) {
    if (p.houses === 0) return p.firstTime ? 0.8 : (regulated ? 0.5 : 0.7);
    if (p.houses === 1) return p.dispose ? 0.5 : (regulated ? 0 : 0.3);
    return regulated ? 0 : 0.3;
  }

  function calcMoney(n, unit, p) {
    const P = unit.priceManwon || 0;
    const contractRate = p.contractRate;
    const midRate = 0.6;
    const balRate = 1 - contractRate - midRate;
    const contract = Math.round(P * contractRate);
    const mid = Math.round(P * midRate);
    const balance = Math.round(P * balRate);
    const tax = acquisitionTax(P, unit.exclusiveM2 || 0);

    const midLoan = Math.round(mid * 0.8);                        // 중도금 집단대출 통상 80%
    const midInterest = Math.round(midLoan * (p.rate / 100) * 1.0); // 이자후불제 가정(약 1년분)
    const ltv = ltvRate(p, n.regulated && n.regulated.is);
    const ltvCap = Math.round(P * ltv - (p.debtMonthly > 0 ? p.debtMonthly * 12 : 0));
    const incomeKnown = numOrNull(p.income) !== null;
    // 연소득을 아직 넣지 않았으면 DSR 한도를 0으로 보아 대출 없이(보수적) 계산한다.
    const dsrCap = incomeKnown ? dsrLimit(p.income, p.debtMonthly, p.rate) : 0;
    // 입주 시 총 담보대출 한도에서 중도금대출을 갈아타고 남은 금액이 잔금에 쓰인다
    const mortgageCap = Math.max(0, Math.min(ltvCap, dsrCap));
    const balLoan = Math.max(0, Math.min(mortgageCap - midLoan, balance));
    const equity = contract + mid - midLoan + balance + tax.total + midInterest - balLoan;

    return {
      P, contract, mid, balance, tax, midLoan, midInterest, ltv, ltvCap, dsrCap, mortgageCap, balLoan,
      contractRate, midRate, balRate, incomeKnown,
      cashNow: contract,
      cashMoveIn: Math.max(0, balance + tax.total - balLoan),
      equity: Math.max(0, equity),
      midMonths: [1, 2, 3, 4, 5, 6].map(i => ({ i, amount: Math.round(mid / 6) }))
    };
  }

  /* ---------------- 정부 정책대출 판정 ---------------- */
  // 2026년 기준 주택도시기금(기금e든든)·한국주택금융공사 공고값을 옮긴 1차 판정.
  // 금액 단위는 만원. 실제 승인은 순자산·기존 대출·신용도·담보 감정을 은행·기금이 따로 본다.
  function policyLoans(priceManwon, p) {
    const price = Math.max(0, Number(priceManwon) || 0);
    const incomeKnown = numOrNull(p.income) !== null;
    const income = incomeKnown ? Math.max(0, Number(p.income)) : 0;
    const dual = p.dualIncome === 'dual';
    const first = !!p.firstTime;
    const kids = Number(p.children) || 0;
    const houses = Number(p.houses) || 0;
    const owner = (p.head || 'owner') === 'owner';
    const newly = p.marriage === 'newly';
    const birth = !!p.birth;
    const dispose = !!p.dispose;
    const out = [];

    function card(o) {
      const fails = o.checks.filter(c => c.pass === false);
      const pending = o.checks.filter(c => c.pass === null || c.pass === undefined);
      const conds = fails.length ? [] : (o.conds || []).filter(c => c.when);
      const status = fails.length ? 'no' : (pending.length || conds.length) ? 'cond' : 'ok';
      const amount = Math.max(0, Math.min(o.limit, Math.round(price * o.ltv)));
      const reasons = fails.map(c => c.why).concat(pending.map(c => c.why)).concat(conds.map(c => c.why));
      if (!fails.length && amount < price) {
        reasons.push(`한도·LTV 기준으로는 최대 ${eok(amount)}까지 대출되고, 나머지는 자기자금(약 ${eok(price - amount)})입니다.`);
      }
      out.push({
        id: o.id, name: o.name, note: o.note, status,
        label: status === 'ok' ? '가능' : status === 'cond' ? '조건부' : '불가',
        limit: o.limit, ltv: o.ltv, ltvText: o.ltvText, amount,
        checks: o.checks, reasons
      });
    }

    // 1) 신생아 특례 디딤돌 — 무주택 구입 또는 1주택 대환, 최근 2년 내 출산
    {
      const incCap = dual ? 20000 : 13000;
      card({
        id: 'newborn', name: '신생아 특례 디딤돌',
        note: '무주택 구입 또는 1주택 대환 · 최근 2년 내 출산 · 분양가 9억 이하',
        limit: 50000, ltv: first ? 0.8 : 0.7, ltvText: first ? 'LTV 80% (생애최초)' : 'LTV 70%',
        checks: [
          { label: '보유주택', value: houses === 0 ? '무주택' : `${houses}주택`, pass: houses === 0 ? true : houses === 1 ? null : false,
            why: '2주택 이상은 신생아 특례 대상이 아닙니다(무주택 구입·1주택 대환만).' },
          { label: '출산', value: birth ? '최근 2년 내 출산' : '해당 없음', pass: birth,
            why: '최근 2년 내 출산(2024-06-19 이후 출생 자녀) 요건이 필요합니다.' },
          { label: '부부합산 소득', value: incomeKnown ? `${fmt(income)}만 / ${eokShort(incCap)} 이하 (${dual ? '맞벌이' : '외벌이'})` : `미입력 / ${eokShort(incCap)} 이하 (${dual ? '맞벌이' : '외벌이'})`, pass: incomeKnown ? income <= incCap : null,
            why: incomeKnown ? `부부합산 소득 ${fmt(income)}만원이 ${dual ? '맞벌이' : '외벌이'} 기준 ${eokShort(incCap)}를 넘습니다.` : '부부합산 소득을 입력하면 이 기준으로 판정합니다.' },
          { label: '분양가', value: `${eokShort(price)} / 9억 이하`, pass: price <= 90000,
            why: `분양가 ${eokShort(price)}가 9억을 넘습니다.` }
        ],
        conds: [{ when: houses === 1, why: '1주택자는 <b>기존 주택 담보대출 대환</b> 목적으로만 쓸 수 있습니다 — 이 주택 신규 구입에는 쓸 수 없습니다.' }]
      });
    }

    // 2) 신혼부부 전용 디딤돌 — 무주택 세대주, 혼인 7년 이내
    {
      card({
        id: 'newly', name: '신혼부부 전용 디딤돌',
        note: '무주택 세대주 · 혼인 7년 이내 · 분양가 6억 이하 · 한도 4억',
        limit: 40000, ltv: 0.7, ltvText: 'LTV 70%',
        checks: [
          { label: '보유주택', value: houses === 0 ? '무주택' : `${houses}주택`, pass: houses === 0,
            why: '무주택 세대주만 신청할 수 있습니다.' },
          { label: '세대주', value: owner ? '세대주' : '세대원', pass: owner,
            why: '세대주 요건이 있습니다(세대원 불가).' },
          { label: '혼인', value: newly ? '혼인 7년 이내' : (p.marriage === 'single' ? '미혼' : '혼인 7년 초과'), pass: newly,
            why: '혼인 7년 이내(결혼 예정 포함) 요건이 필요합니다.' },
          { label: '부부합산 소득', value: incomeKnown ? `${fmt(income)}만 / 8,500만 이하` : '미입력 / 8,500만 이하', pass: incomeKnown ? income <= 8500 : null,
            why: incomeKnown ? `부부합산 소득 ${fmt(income)}만원이 8,500만을 넘습니다.` : '부부합산 소득을 입력하면 이 기준으로 판정합니다.' },
          { label: '분양가', value: `${eokShort(price)} / 6억 이하`, pass: price <= 60000,
            why: `분양가 ${eokShort(price)}가 6억을 넘습니다.` }
        ]
      });
    }

    // 3) 일반 / 생애최초 디딤돌 — 무주택 세대주
    {
      const incCap = first ? 7000 : 6000;
      const priceCap = first ? 60000 : 50000;
      const limit = first ? 30000 : 25000;
      card({
        id: 'basic', name: first ? '생애최초 디딤돌' : '일반 디딤돌',
        note: first
          ? '무주택 세대주 · 생애최초 완화기준 · 한도 3억'
          : '무주택 세대주 · 한도 2.5억 (생애최초는 소득 7,000만·분양가 6억·한도 3억)',
        limit, ltv: first ? 0.8 : 0.7, ltvText: first ? 'LTV 80% (생애최초)' : 'LTV 70%',
        checks: [
          { label: '보유주택', value: houses === 0 ? '무주택' : `${houses}주택`, pass: houses === 0,
            why: '무주택 세대주만 신청할 수 있습니다.' },
          { label: '세대주', value: owner ? '세대주' : '세대원', pass: owner,
            why: '세대주 요건이 있습니다(세대원 불가).' },
          { label: '부부합산 소득', value: incomeKnown ? `${fmt(income)}만 / ${fmt(incCap)}만 이하` : `미입력 / ${fmt(incCap)}만 이하`, pass: incomeKnown ? income <= incCap : null,
            why: incomeKnown ? `부부합산 소득 ${fmt(income)}만원이 기준 ${fmt(incCap)}만원을 넘습니다.` : '부부합산 소득을 입력하면 이 기준으로 판정합니다.' },
          { label: '분양가', value: `${eokShort(price)} / ${eokShort(priceCap)} 이하`, pass: price <= priceCap,
            why: `분양가 ${eokShort(price)}가 기준 ${eokShort(priceCap)}를 넘습니다.` }
        ]
      });
    }

    // 4) 보금자리론 — 무주택 또는 1주택 처분조건
    {
      let incCap = 7000, incNote = '7,000만 이하';
      if (newly) { incCap = 8500; incNote = '신혼 8,500만 이하'; }
      const kidCap = kids >= 3 ? 10000 : kids === 2 ? 9000 : kids === 1 ? 8000 : 0;
      if (kidCap > incCap) { incCap = kidCap; incNote = `${kids >= 3 ? '3자녀 이상' : kids + '자녀'} ${fmt(kidCap)}만 이하`; }
      const limit = first ? 42000 : 36000;
      card({
        id: 'bojeum', name: '보금자리론',
        note: `무주택 또는 1주택 처분조건 · 분양가 6억 이하 · 한도 ${eokShort(limit)}${first ? ' (생애최초)' : ''}`,
        limit, ltv: first ? 0.8 : 0.7, ltvText: first ? 'LTV 80% (생애최초)' : 'LTV 70%',
        checks: [
          { label: '보유주택', value: houses === 0 ? '무주택' : houses === 1 ? (dispose ? '1주택 · 처분조건' : '1주택 · 처분 안 함') : `${houses}주택`,
            pass: houses === 0 ? true : (houses === 1 && dispose) ? true : false,
            why: houses === 1 ? '1주택자는 <b>기존 주택 처분 조건</b>을 걸어야 합니다(지금 설정은 “처분 안 함”).' : '2주택 이상은 보금자리론 대상이 아닙니다.' },
          { label: '부부합산 소득', value: incomeKnown ? `${fmt(income)}만 / ${incNote}` : `미입력 / ${incNote}`, pass: incomeKnown ? income <= incCap : null,
            why: incomeKnown ? `부부합산 소득 ${fmt(income)}만원이 기준 ${fmt(incCap)}만원을 넘습니다.` : '부부합산 소득을 입력하면 이 기준으로 판정합니다.' },
          { label: '분양가', value: `${eokShort(price)} / 6억 이하`, pass: price <= 60000,
            why: `분양가 ${eokShort(price)}가 6억을 넘습니다.` }
        ],
        conds: [{ when: houses === 1 && dispose, why: '1주택 처분조건 이행(입주 전·6개월 내 처분 등)이 조건입니다 — 처분 전에는 한도가 줄거나 제한될 수 있습니다.' }]
      });
    }

    return out;
  }

  /* ---------------- 렌더: 조건 UI ---------------- */
  function buildSetup() {
    const p = state.profile;
    const sel = $('#fResidence');
    sel.innerHTML = '<option value="">거주 시·도 선택</option>' + state.regions.sidos.map(s => `<option value="${s}">${s}</option>`).join('');
    sel.value = p.residence || '';

    // 시·군·구 드롭다운 — 무순위·임의공급의 거주지역 판정에 쓴다
    const sggSel = $('#fSgg');
    if (sggSel) {
      const list = (state.regions.sigungu || {})[p.residence] || [];
      sggSel.innerHTML = `<option value="">${p.residence ? '시·군·구' : '시·도 먼저'}</option>`
        + list.map(g => `<option value="${g}">${g}</option>`).join('');
      sggSel.value = list.includes(p.sgg) ? p.sgg : '';
      sggSel.disabled = !p.residence;
      if (p.sgg && !list.includes(p.sgg)) p.sgg = '';
      const sh = $('#sggHint');
      if (sh) sh.textContent = p.residence && !p.sgg ? '무순위·임의공급 정확도를 위해 시·군·구를 골라 두세요.' : '';
    }

    const want = $('#fWant');
    want.innerHTML = state.regions.sidos.map(s => `<button class="chip small${p.want.includes(s) ? ' on' : ''}" data-s="${s}">${shortSido(s)}</button>`).join('')
      + `<button class="chip small${p.want.length === 0 ? ' on' : ''}" data-s="__all">전국</button>`;
    want.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const s = b.dataset.s;
      if (s === '__all') { p.want = []; }
      else {
        const i = p.want.indexOf(s);
        if (i >= 0) p.want.splice(i, 1); else p.want.push(s);
      }
      buildSetup(); saveProfile(); render();
    };

    setSeg('#fHouses', String(p.houses));
    setSeg('#fHead', p.head || 'owner');
    setSeg('#fDual', p.dualIncome || 'single');
    setSeg('#fFirst', p.firstTime ? '1' : '0');
    const noHouse = p.houses === 0;
    $$('#fFirst button').forEach(b => {
      b.disabled = !noHouse;
      b.classList.toggle('off', !noHouse);
    });
    $('#hFirst').innerHTML = noHouse
      ? '생애최초 특공 자격과 <b>LTV 80% 우대</b> 참고에 씁니다.'
      : '무주택일 때만 선택됩니다. 주택을 보유하면 생애최초 대상이 아닙니다.';
    $('#fHousehold').value = p.householdSize ? String(p.householdSize) : '';
    $('#fPastWin').value = p.pastWin || 'none';
    $('#fResYears').value = p.residenceYears || '';
    $('#fMarriage').value = p.marriage;
    $$('#fChildren .chip').forEach(c => c.classList.toggle('on', Number(c.dataset.v) === p.children));
    $('#fBirthChk').checked = !!p.birth;
    $('#fBirth').classList.toggle('on', !!p.birth);
    $('#fIncome').value = p.income === null ? '' : p.income;
    $('#fAccountYears').value = p.accountYears === null ? '' : p.accountYears;
    $('#fDeposit').value = p.deposit === null ? '' : p.deposit;
    if ($('#fCash')) $('#fCash').value = p.cash === null ? '' : p.cash;
    if ($('#fDebt')) $('#fDebt').value = p.debtMonthly === null ? '' : p.debtMonthly;
  }
  function setSeg(sel, v) {
    $$(sel + ' button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  }
  function bindSetup() {
    $('#fResidence').onchange = e => {
      state.profile.residence = e.target.value;
      state.profile.sgg = '';
      buildSetup(); saveProfile(); render();
    };
    if ($('#fSgg')) $('#fSgg').onchange = e => { state.profile.sgg = e.target.value; buildSetup(); saveProfile(); render(); };
    $('#fHouses').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      state.profile.houses = Number(b.dataset.v);
      if (state.profile.houses > 0) state.profile.firstTime = false;
      setSeg('#fHouses', b.dataset.v); buildSetup(); saveProfile(); render();
    };
    $('#fHead').onclick = e => { const b = e.target.closest('button'); if (!b) return; state.profile.head = b.dataset.v; setSeg('#fHead', b.dataset.v); saveProfile(); render(); };
    $('#fDual').onclick = e => { const b = e.target.closest('button'); if (!b) return; state.profile.dualIncome = b.dataset.v; setSeg('#fDual', b.dataset.v); saveProfile(); render(); };
    $('#fFirst').onclick = e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      state.profile.firstTime = b.dataset.v === '1'; setSeg('#fFirst', b.dataset.v); saveProfile(); render();
    };
    $('#fHousehold').onchange = e => { state.profile.householdSize = e.target.value || ''; saveProfile(); render(); };
    $('#fPastWin').onchange = e => { state.profile.pastWin = e.target.value; saveProfile(); render(); };
    $('#fResYears').onchange = e => { state.profile.residenceYears = e.target.value; saveProfile(); render(); };
    $('#fMarriage').onchange = e => { state.profile.marriage = e.target.value; saveProfile(); render(); };
    $('#fChildren').onclick = e => {
      const b = e.target.closest('.chip'); if (!b) return;
      state.profile.children = Number(b.dataset.v);
      $$('#fChildren .chip').forEach(c => c.classList.toggle('on', c === b));
      saveProfile(); render();
    };
    $('#fBirthChk').onchange = e => { state.profile.birth = e.target.checked; $('#fBirth').classList.toggle('on', e.target.checked); saveProfile(); render(); };
    ['fIncome', 'fAccountYears', 'fDeposit', 'fCash', 'fDebt'].forEach(id => {
      const el = $('#' + id); if (!el) return;
      el.onchange = () => {
        const v = numOrNull(el.value);   // 지우면 0이 아니라 '미입력(null)'
        if (id === 'fIncome') state.profile.income = v;
        if (id === 'fAccountYears') state.profile.accountYears = v;
        if (id === 'fDeposit') state.profile.deposit = v;
        if (id === 'fCash') state.profile.cash = v;
        if (id === 'fDebt') state.profile.debtMonthly = v;
        saveProfile(); render();
      };
    });
  }

  function updateCatCounts() {
    const sel = $('#fCat'); if (!sel) return;
    const c = { all: state.notices.length, general: 0, rem: 0, lease: 0 };
    state.notices.forEach(n => {
      const cat = categoryOf(n);
      if (cat === '일반분양') c.general++;
      else if (cat === '임대') c.lease++;
      else c.rem++;
    });
    const label = { all: '모든 구분', general: '일반분양만', rem: '무순위·임의공급', lease: '임대만' };
    Array.from(sel.options).forEach(o => { o.textContent = `${label[o.value]} (${c[o.value] ?? 0})`; });
  }

  /* ---------------- 렌더: 결과 ---------------- */
  function filtered() {
    const p = state.profile;
    let rows = state.notices.map(n => ({ n, ev: evaluate(n, p) }));
    if (!state.filters.all) rows = rows.filter(r => r.ev.level !== 'no');
    if (!state.filters.past) rows = rows.filter(r => {
      const d = dday(r.n.schedule?.first_home) ?? dday((r.n.applyPeriod || '').split('~')[1]?.trim());
      return d === null || d >= 0;
    });    if (state.filters.cat === 'general') rows = rows.filter(r => r.ev.cat === '일반분양');
    else if (state.filters.cat === 'rem') rows = rows.filter(r => r.ev.cat === '무순위' || r.ev.cat === '임의공급');
    else if (state.filters.cat === 'lease') rows = rows.filter(r => r.ev.cat === '임대');
    if (state.filters.cheap) rows = rows.filter(r => isCheapNotice(r.n));
    if (state.filters.budget) rows = rows.filter(r => {
      const u = repUnit(r.n); if (!u) return false;
      const cash = numOrNull(p.cash);
      if (cash === null) return true;   // 현금 미입력 — 필터를 적용하지 않는다
      return calcMoney(r.n, u, p).cashNow <= cash;
    });
    rows.sort((a, b) => {
      // 진행 중·예정을 먼저, 마감된 공고는 뒤로
      const pa = (dday(a.n.schedule?.first_home) ?? 999) < 0 ? 1 : 0;
      const pb = (dday(b.n.schedule?.first_home) ?? 999) < 0 ? 1 : 0;
      if (pa !== pb) return pa - pb;
      if (state.sort === 'cheap') return (marketDelta(b.n)?.pct ?? -999) - (marketDelta(a.n)?.pct ?? -999);
      if (state.sort === 'price') return (a.n.minPriceManwon ?? 1e9) - (b.n.minPriceManwon ?? 1e9);
      if (state.sort === 'new') return (b.n.noticeDate || '').localeCompare(a.n.noticeDate || '');
      const da = dday(a.n.schedule?.first_home) ?? 999, db = dday(b.n.schedule?.first_home) ?? 999;
      return da - db;
    });
    return rows;
  }
  function repUnit(n) {
    if (!n.units || !n.units.length) return null;
    const withPrice = n.units.filter(u => u.priceManwon);
    const pool = withPrice.length ? withPrice : n.units;
    return pool.slice().sort((a, b) => (b.total || 0) - (a.total || 0))[0];
  }

  /* 카드에 보이는 분양가·전용면적과 '같은 주택형'의 시세 차이만 쓴다.
     (예전에는 카드 가격은 대표 주택형, 시세 %는 전체 주택형 중위값이라 서로 어긋났다:
      한 타입만 싸면 5.5억짜리 비싼 타입 옆에 '시세 +17%'가 붙었다.) */
  function displayUnit(n) {
    const priced = (n.units || []).filter(u => u.priceManwon);
    const withCmp = priced.filter(u => u.compare && typeof u.compare.discountPct === 'number');
    const pool = withCmp.length ? withCmp : (priced.length ? priced : (n.units || []));
    return pool.slice().sort((a, b) => (b.total || 0) - (a.total || 0))[0] || null;
  }

  // 양수 = 분양가가 주변 시세보다 쌈, 음수 = 비쌈. 카드·필터('시세보다 싼 곳만')·정렬·건수가 모두 이 값 하나를 쓴다.
  function marketDelta(n) {
    const u = displayUnit(n);
    const c = u && u.compare;
    if (!c || typeof c.discountPct !== 'number') return null;
    return { pct: c.discountPct, samples: c.samples || 0, unit: u };
  }

  function isCheapNotice(n) {
    const d = marketDelta(n);
    return !!d && d.pct > 0 && d.samples >= 10 && Math.abs(d.pct) <= 60;
  }

  const MIN_SAMPLES = 3;   // 비교 가상 거래가 3건 미만이면 %를 보여 주지 않는다
  // 시세 비교 표기 — 표본이 적으면 숫자를 숨기고, 100%를 넘는 격차는 '시세의 2.6배'처럼 읽히게 쓴다.
  function discLabel(discountPct, samples) {
    if (discountPct === null || discountPct === undefined) {
      return { cls: 'zero', text: '시세 자료 없음', trusted: false, shown: null, note: '' };
    }
    const s = samples || 0;
    const shown = -discountPct;              // 분양가 기준: 음수면 시세보다 쌈
    if (s < MIN_SAMPLES) {
      return { cls: 'zero', text: '비교 자료 부족', trusted: false, shown, note: `비교 가상 거래 ${s}건` };
    }
    const trusted = s >= 10 && Math.abs(discountPct) <= 60;
    const ratio = 1 - discountPct / 100;     // 분양가 ÷ 주변 시세
    const text = ratio >= 2 ? `시세의 ${ratio.toFixed(1)}배`
      : ratio <= 0.5 ? '시세 대비 절반 이하'
      : `시세 ${pct(shown)}`;
    return {
      cls: shown < 0 ? 'down' : shown > 0 ? 'up' : 'zero',
      text: text + (trusted ? '' : ' (참고)'),
      trusted, shown, ratio, note: `비교 가상 거래 ${s}건`
    };
  }

  function discMeta(n) {
    const d = marketDelta(n);
    const m = discLabel(d ? d.pct : null, d ? d.samples : 0);
    const u = d && d.unit;
    m.title = d
      ? [`전용 ${u.exclusiveM2}㎡ 분양가 기준`, m.note, m.trusted ? '' : '표본이 적거나 편차가 커 참고용입니다'].filter(Boolean).join(' · ')
      : '주변 가상 거래와 비교할 자료가 없습니다';
    return m;
  }

  function josa(word, withBatchim, without) {
    const w = (word || '').trim();
    if (!w) return without;
    const c = w.charCodeAt(w.length - 1);
    if (c < 0xac00 || c > 0xd7a3) return without;
    return ((c - 0xac00) % 28) ? withBatchim : without;
  }

  function cardHTML(n, ev) {
    const d = dday(n.schedule?.first_home);
    const dm = discMeta(n);
    const unit = displayUnit(n);
    const price = (unit && unit.priceManwon) || n.repPriceManwon || n.minPriceManwon;
    const cat = ev.cat || categoryOf(n);
    const badges = [];
    badges.push(`<span class="badge ${CAT_CLASS[cat]}">${CAT_LABEL[cat]}</span>`);
    if (ev.res) badges.push(`<span class="badge res-${RES_CLASS[ev.res]}">${RES_LABEL_BADGE[ev.res]}</span>`);
    if (n.specialUnits > 0) badges.push(`<span class="badge special">특별공급 ${fmt(n.specialUnits)}</span>`);
    badges.push(`<span class="badge ${ev.level}">${ev.label || (ev.level === 'ok' ? '가능' : ev.level === 'check' ? '확인 필요' : '불가')}</span>`);

    const past = d !== null && d < 0;
    return `<article class="ncard${past ? ' past' : ''}" data-id="${n.id}">
      <div class="row1">
        <h3>${n.houseNm}</h3>
        <span class="dday ${d !== null && d >= 0 && d <= 3 ? 'soon' : ''}">${d === null ? '' : d >= 0 ? `D-${d}` : '마감'}</span>
      </div>
      <div class="badges">${badges.join('')}</div>
      <div class="meta">
        <span>${shortSido(n.sido)} ${n.sgg || ''} ${n.dong || ''}</span>
        <span><b>${fmt(n.totalUnits)}</b>세대</span>
        ${n.moveInMonth ? `<span>입주 <b>${n.moveInMonth}</b></span>` : ''}
        ${n.competition && n.competition.maxRate ? `<span>경쟁 <b>${n.competition.maxRate.toFixed(1)}:1</b></span>` : ''}
        ${n.schedule?.first_home ? `<span>1순위 <b>${n.schedule.first_home.slice(5)}</b></span>` : (n.applyPeriod ? `<span>접수 <b>${n.applyPeriod}</b></span>` : '')}
      </div>
      <div class="price-row">
        <div class="price">${eok(price)}<small>${unit ? `전용 ${unit.exclusiveM2}㎡` : '분양가 미공개'}</small></div>
        <span class="disc ${dm.cls}" title="${dm.title}"${dm.trusted || dm.cls === 'zero' ? '' : ' style="opacity:.75"'}>${dm.text}</span>
      </div>
      <div class="why">${ev.reasons.slice(0, 2).join(' ')}</div>
    </article>`;
  }

  function render() {
    const rows = filtered();
    const p = state.profile;
    const warns = [];
    if (p.pastWin === 'special') warns.push('특별공급 평생 1회 제한 — 특공 당첨 이력이 있어 일반공급만 신청할 수 있습니다.');
    if (p.pastWin === 'recent5') warns.push('최근 5년 내 당첨 — 재당첨 제한 단지·기간을 공고문에서 확인하세요.');
    if (p.head === 'member') warns.push('세대원 — 규제지역 1순위·노부모부양 특공은 세대주 요건이 있습니다.');
    if (p.houses === 0 && p.firstTime) warns.push('생애최초 — 특공 자격과 LTV 80% 우대를 반영했습니다.');
    const cw = $('#condWarn');
    if (cw) {
      cw.classList.toggle('hidden', warns.length === 0);
      cw.innerHTML = warns.map(w => `<span>${w}</span>`).join('');
    }
    const cheapCount = state.notices.filter(isCheapNotice).length;
    $('#countMatch').textContent = rows.length;
    $('#countCheap').textContent = `시세보다 싼 곳 ${cheapCount}건`;
    $('#emptyBox').classList.toggle('hidden', rows.length > 0);
      $('#list').innerHTML = rows.map(r => cardHTML(r.n, r.ev)).join('');
      $('#list').onclick = e => { const c = e.target.closest('.ncard'); if (c) openDetail(c.dataset.id); };
    document.querySelectorAll('.toggle').forEach(t => {
      const cb = t.querySelector('input');
      t.classList.toggle('on', cb.checked);
    });
  }
  /* ---------------- 상세 ---------------- */
  function openDetail(id) {
    const n = state.byId[id]; if (!n) return;
    state.current = n;
    const ev = evaluate(n, state.profile);
    $('#mTitle').textContent = n.houseNm;
    const cat = ev.cat || categoryOf(n);
    $('#mBadges').innerHTML = [
      `<span class="badge ${CAT_CLASS[cat]}">${CAT_LABEL[cat]}</span>`,
      ev.res ? `<span class="badge res-${RES_CLASS[ev.res]}">${RES_LABEL_BADGE[ev.res]}</span>` : '',
      ev.scopeText ? `<span class="badge ${ev.level === 'no' ? 'no' : 'check'}">거주지역 ${ev.scopeText}</span>` : '',
      n.specialUnits > 0 ? `<span class="badge special">특별공급 ${fmt(n.specialUnits)}</span>` : '',
      `<span class="badge ${ev.level}">${ev.label || (ev.level === 'ok' ? '가능' : ev.level === 'check' ? '확인 필요' : '불가')}</span>`
    ].join('');
    renderTab('info');
    $('#sheet').classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeDetail() {
    $('#sheet').classList.remove('open');
    document.body.style.overflow = '';
  }

  function renderTab(tab) {
    const n = state.current, p = state.profile; if (!n) return;
    $$('#mTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    ['info', 'price', 'money'].forEach(t => $('#tab-' + t).classList.toggle('hidden', t !== tab));
    const ev = evaluate(n, p);
    if (tab === 'info') {
      const d = dday(n.schedule?.first_home);
      $('#tab-info').innerHTML = `
        <dl class="kv">
          <dt>지역</dt><dd>${n.sido} ${n.sgg} ${n.dong}</dd>
          <dt>공급위치</dt><dd>${n.supplyAddr || '—'}</dd>
          <dt>공급규모</dt><dd>${n.supplyScale || '—'}</dd>
          <dt>모집공고</dt><dd>${n.noticeDate || '—'}</dd>
          <dt>청약접수</dt><dd>${n.schedule?.first_home ? `1순위 ${n.schedule.first_home}${n.schedule.second_home ? ` · 2순위 ${n.schedule.second_home}` : ''}` : (n.applyPeriod || '—')} ${d !== null ? `(D-${d})` : ''}</dd>
          <dt>당첨발표</dt><dd>${n.winnerDate || '—'}</dd>
          <dt>계약</dt><dd>${n.contractPeriod || '—'}</dd>
          <dt>입주예정</dt><dd>${n.moveInMonth || '—'}</dd>
        </dl>
        <h3 style="font-size:14px;margin:16px 0 8px">내 조건 판정</h3>
        <div class="why" style="font-size:13px">
          <p style="margin:0 0 6px"><b class="badge ${ev.level}">${ev.label}</b></p>
          ${ev.reasons.map(r => `<p style="margin:4px 0">· ${r}</p>`).join('')}
          ${ev.tags.length ? `<p style="margin:8px 0 0">${ev.tags.map(t => `<span class="badge special">${t}</span>`).join(' ')}</p>` : ''}
          <p style="margin:8px 0 0; color:var(--ink3); font-size:11.5px">규제지역 여부: ${n.regulated?.is === true ? '규제지역 (2026-06-30 기준)' : n.regulated?.is === false ? '비규제 추정' : '미확인'} — 공고문 1쪽에서 반드시 확인하세요.</p>
        </div>
        ${n.regionSummary ? `<div class="note" style="margin-top:8px"><b>공고문 거주지역</b> · ${n.regionSummary}${n.regionScope ? ` <span style="color:var(--ink3)">(${{sigungu:'시·군·구',sido:'시·도',metro:'수도권',nationwide:'전국',unknown:'미확인'}[n.regionScope] || n.regionScope})</span>` : ''}</div>` : ''}
        <p class="note">가상 공고와 예시 조건의 계산 결과입니다. 실제 청약에 사용할 수 없습니다.</p>`;
    }
    if (tab === 'price') {
      const rows = n.units.filter(u => u.exclusiveM2 >= 20);
      const body = rows.map(u => {
        const c = u.compare;
        return `<tr data-type="${u.type}">
          <td><b>${u.type}</b><br><span style="font-size:11px;color:var(--ink3)">전용 ${u.exclusiveM2}㎡${u.supplyM2 ? ` / 공급 ${u.supplyM2}㎡` : ''}</span></td>
          <td>${u.general ?? '—'}/${u.special ?? '—'}<br><span style="font-size:11px;color:var(--ink3)">${u.total ?? '—'}세대</span></td>
          <td><b>${eok(u.priceManwon)}</b></td>
          <td>${c ? eok(c.estMarketManwon) : '—'}</td>
          <td>${c ? (() => { const m = discLabel(c.discountPct, c.samples); return `<span class="disc ${m.cls}" title="${m.note}">${m.text}</span>`; })() : '—'}</td>
        </tr>`;
      }).join('');
      const m = n.market;
      $('#tab-price').innerHTML = `
        <table class="types">
          <thead><tr><th>주택형</th><th>일반/특별</th><th>분양가</th><th>주변 시세</th><th>시세 대비</th></tr></thead>
          <tbody>${body || '<tr><td colspan="5" style="text-align:center;color:var(--ink3);padding:20px">공급금액이 공고 주요정보에 없습니다(원문 공고문 확인).</td></tr>'}</tbody>
        </table>
        <div class="note" style="margin-top:12px">
          시세 기준: <b>${m.key || '—'}</b>${m.level === 'dong' ? ' (동 단위)' : m.level === 'region' ? ' (시군구 단위)' : ''}
          · 가상 거래 <b>${fmt(n.units.find(u => u.compare)?.compare.samples || m.samples)}</b>건의 전용면적 구간별 ㎡당 중위값
          · ${n.market.medM2 ? `지역 전체 중위 ${fmt(m.medM2)}만원/㎡` : '자료 없음'}<br>
          분양가는 전용면적 기준으로 환산해 비교했습니다. <b>−31%</b>는 분양가가 주변 시세보다 31% 낮다는 뜻이고, 양수(+)는 시세보다 비싸다는 뜻입니다. 격차가 100%를 넘으면 <b>시세의 2.6배</b>·<b>시세 대비 절반 이하</b>로 적습니다. 비교 표본이 3건 미만이면 숫자 대신 <b>비교 자료 부족</b>으로 표시합니다. 신축 프리미엄·입지 차이는 반영되지 않는 <b>추정</b>입니다.
        </div>
        <div class="actions"><button class="btn primary" data-goto-tab="money">이 주택형으로 자금 계산 →</button></div>`;
    }
    if (tab === 'money') renderMoney(n, p);
  }
  function renderMoney(n, p) {
    const units = n.units.filter(u => u.priceManwon && u.exclusiveM2 >= 20);
    const rep = repUnit(n);
    const selType = (state.moneyType && units.find(u => u.type === state.moneyType)) ? state.moneyType : (rep && rep.priceManwon ? rep.type : units[0]?.type);
    const unit = units.find(u => u.type === selType) || units[0];
    if (!unit) { $('#tab-money').innerHTML = '<p class="note">공급금액이 없어 계산할 수 없습니다.</p>'; return; }
    const c = calcMoney(n, unit, p);
    const loans = policyLoans(unit.priceManwon || 0, p);
    const loanCount = { ok: 0, cond: 0, no: 0 };
    loans.forEach(L => loanCount[L.status]++);
    const loanCards = loans.map(L => `
      <div class="loan ${L.status}">
        <div class="lh"><b>${L.name}</b><span class="lst ${L.status}">${L.label}</span></div>
        <div class="lsub">${L.note}</div>
        <div class="lamt">${L.status === 'no' ? '이 조건으로는 대출 불가' : `최대 <b>${eok(L.amount)}</b> <small>한도 ${eokShort(L.limit)} · ${L.ltvText}</small>`}</div>
        <ul class="lreq">
          ${L.checks.map(ch => `<li class="${ch.pass === true ? 'y' : ch.pass === false ? 'n' : 'q'}"><span>${ch.label}</span><em>${ch.value}</em></li>`).join('')}
        </ul>
        ${L.reasons.length ? `<div class="lwhy">${L.reasons.map(t => `<p>· ${t}</p>`).join('')}</div>` : ''}
      </div>`).join('');
    const opts = units.map(u => `<option value="${u.type}" ${u.type === selType ? 'selected' : ''}>${u.type} · 전용 ${u.exclusiveM2}㎡ · ${eok(u.priceManwon)}</option>`).join('');
    const midDate = n.moveInMonth ? `입주 ${n.moveInMonth} 전 6개월` : '입주 6개월 전부터';

    $('#tab-money').innerHTML = `
      <div class="calc">
        <div class="inputs">
          <div class="field"><label>주택형</label><select id="mType">${opts}</select></div>
          <div class="field"><label>계약금 비율</label><select id="mContract">
            <option value="0.1" ${p.contractRate === 0.1 ? 'selected' : ''}>10%</option>
            <option value="0.2" ${p.contractRate === 0.2 ? 'selected' : ''}>20%</option></select></div>
          <div class="field"><label>대출 금리</label><select id="mRate">
            ${[3.5, 4.0, 4.5, 5.0, 5.5, 6.0].map(r => `<option value="${r}" ${Number(p.rate) === r ? 'selected' : ''}>${r.toFixed(1)}%</option>`).join('')}</select></div>
          <div class="field"><label>기존 대출 월 상환액(만원)</label><input type="number" id="mDebt" value="${p.debtMonthly === null ? '' : p.debtMonthly}" placeholder="0" step="5" min="0"></div>
          <div class="field"><label>지금 쓸 수 있는 현금(만원)</label><input type="number" id="mCash" value="${p.cash === null ? '' : p.cash}" placeholder="예: 10000" step="100" min="0"></div>
          <div class="field"><label>1주택 보유 시</label><select id="mDispose">
            <option value="1" ${p.dispose ? 'selected' : ''}>기존 집 처분 조건</option>
            <option value="0" ${!p.dispose ? 'selected' : ''}>처분 안 함(유지)</option></select></div>
        </div>

        <div class="cash">
          <div class="box hot"><div class="l">계약할 때 필요한 현금</div><div class="v">${eok(c.cashNow)}</div><div class="s">분양가의 ${(c.contractRate * 100).toFixed(0)}% · 계약금</div></div>
          <div class="box"><div class="l">입주(잔금) 때 추가로 필요한 현금</div><div class="v">${eok(c.cashMoveIn)}</div><div class="s">잔금 + 취득세 ${eok(c.tax.total)} − 잔금대출 ${eok(c.balLoan)}</div></div>
        </div>
        <div class="cash" style="grid-template-columns:1fr">
          <div class="box hot"><div class="l">입주까지 필요한 최소 자기자금 (총)</div><div class="v">${eok(c.equity)}</div>
          <div class="s">분양가 ${eok(c.P)} + 취득세·중도금이자 - 중도금대출 ${eok(c.midLoan)} - 잔금대출 ${eok(c.balLoan)}<br>
          내 현금 ${eok(p.cash)} 기준 <b style="color:${p.cash === null ? 'var(--ink3)' : p.cash >= c.cashNow ? 'var(--ok)' : 'var(--no)'}">${p.cash === null ? '현금을 입력하면 계약 가능 여부를 표시합니다' : p.cash >= c.cashNow ? '계약 가능' : `${eok(c.cashNow - p.cash)} 부족`}</b></div></div>
        </div>

        <h3 style="font-size:14px;margin:6px 0 2px">납입 일정</h3>
        <div class="timeline">
          <div class="tl"><div class="t">계약 (${n.contractPeriod || '공고 확인'})</div><div class="n">계약금 ${eok(c.contract)}</div><div class="a">분양가의 ${(c.contractRate * 100).toFixed(0)}% · 계약 즉시</div></div>
          <div class="tl"><div class="t">중도금 (${midDate}, 6회 분납)</div><div class="n">중도금 ${eok(c.mid)}</div><div class="a">회당 ${eok(c.mid / 6)} · 무이자 또는 이자후불제(공고 확인) · 대출 ${eok(c.midLoan)} 사용 시 이자 약 ${eok(c.midInterest)}</div></div>
          <div class="tl"><div class="t">입주 (${n.moveInMonth || '공고 확인'})</div><div class="n">잔금 ${eok(c.balance)}</div><div class="a">분양가의 ${(c.balRate * 100).toFixed(0)}% · 취득세 ${eok(c.tax.total)} (세율 ${c.tax.rate.toFixed(1)}%)</div></div>
        </div>

        <h3 style="font-size:14px;margin:8px 0 2px">대출 가능액 (추정)</h3>
        <dl class="kv" style="margin-bottom:8px">
          <dt>중도금 대출</dt><dd>${eok(c.midLoan)} <span style="color:var(--ink3);font-size:12px">(중도금의 80% 가정)</span></dd>
          <dt>잔금 주담대</dt><dd>${eok(c.balLoan)} <span style="color:var(--ink3);font-size:12px">총 담보한도 ${eok(c.mortgageCap)} − 중도금대출 ${eok(c.midLoan)} · LTV ${(c.ltv * 100).toFixed(0)}% (${eok(c.ltvCap)}) / DSR 40% (${c.incomeKnown ? eok(c.dsrCap) : '연소득 미입력'})</span></dd>
          <dt>총 대출</dt><dd><b>${eok(c.midLoan + c.balLoan)}</b></dd>
        </dl>
        <p class="note">LTV·DSR은 ${n.regulated?.is ? '규제지역' : '비규제지역(추정)'} · ${p.houses === 0 ? '무주택' : p.houses === 1 ? (p.dispose ? '1주택 처분 조건' : '1주택 유지') : '2주택 이상'}${p.houses === 0 && p.firstTime ? ' · 생애최초 LTV 80% 우대(규제지역·은행 심사에 따라 70%)' : ''} · 연소득 ${c.incomeKnown ? fmt(p.income) + '만원' : '미입력'} · 금리 ${p.rate}% · 30년 원리금균등 가정입니다.
        ${c.incomeKnown ? '' : '<b>연소득을 입력하면 DSR 40% 기준 한도까지 반영합니다.</b> 지금은 DSR 대출 없이(0원) 보수적으로 계산했습니다.'}<br>
        실제 한도는 은행 심사·스트레스 DSR·기존 대출·신용도에 따라 달라집니다. 중도금 이자후불제 여부와 입주 시점은 공고문을 확인하세요.</p>

        <h3 style="font-size:14px;margin:16px 0 2px">정부 정책대출 가능 여부</h3>
        <div class="loan-sum">
          <span class="ok">가능 ${loanCount.ok}</span>
          <span class="cond">조건부 ${loanCount.cond}</span>
          <span class="no">불가 ${loanCount.no}</span>
          <em>분양가 ${eok(unit.priceManwon || 0)} · 부부합산 소득 ${c.incomeKnown ? fmt(p.income) + '만원' : '미입력'} 기준</em>
        </div>
        <div class="loans">${loanCards}</div>
        <p class="note" style="margin:8px 0 0">정책대출은 소득·주택가액 외에 <b>순자산 요건</b>(디딤돌 4.69억 / 신혼·생애최초 4.88억 이하 등)과 기존 대출·신용도·담보 심사를 별도로 봅니다. 여기 “가능”도 최종 승인을 뜻하지 않으며, 금리·한도는 <a href="https://www.hf.go.kr" target="_blank" rel="noopener">기금e든든</a>·주택금융공사 공고와 은행 심사에서 확정됩니다.</p>
      </div>`;

    $('#mType').onchange = e => { state.moneyType = e.target.value; renderMoney(n, p); };
    $('#mContract').onchange = e => { state.profile.contractRate = Number(e.target.value); saveProfile(); renderMoney(n, p); };
    $('#mRate').onchange = e => { state.profile.rate = Number(e.target.value); saveProfile(); renderMoney(n, p); };
    $('#mDebt').onchange = e => { state.profile.debtMonthly = numOrNull(e.target.value); saveProfile(); renderMoney(n, p); };
    $('#mCash').onchange = e => { state.profile.cash = numOrNull(e.target.value); saveProfile(); renderMoney(n, p); };
    $('#mDispose').onchange = e => { state.profile.dispose = e.target.value === '1'; saveProfile(); renderMoney(n, p); };
  }

  /* ---------------- 이벤트 ---------------- */
  function bindUI() {
    $$('#mTabs button').forEach(b => b.onclick = () => renderTab(b.dataset.tab));
    $('#tab-price').onclick = e => { if (e.target.closest('[data-goto-tab="money"]')) renderTab('money'); };
    $$('[data-close]').forEach(el => el.onclick = closeDetail);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDetail(); });
    $('#fCheap').onchange = e => { state.filters.cheap = e.target.checked; render(); };
    if ($('#fCat')) $('#fCat').onchange = e => { state.filters.cat = e.target.value; render(); };
    $('#fBudget').onchange = e => { state.filters.budget = e.target.checked; render(); };
    if ($('#fPast')) { $('#fPast').checked = !state.filters.past; $('#fPast').onchange = e => { state.filters.past = !e.target.checked; render(); }; }
    if ($('#fAll')) $('#fAll').onchange = e => { state.filters.all = e.target.checked; render(); };
    $('#fSort').onchange = e => { state.sort = e.target.value; render(); };
    $('#btnApply').onclick = () => { saveProfile(); render(); document.getElementById('results').scrollIntoView({ behavior: 'smooth' }); };
    $('#btnReset').onclick = () => { state.profile = loadProfile(); buildSetup(); saveProfile(); render(); };
    $$('.top-nav [data-goto]').forEach(b => b.onclick = () => { document.getElementById(b.dataset.goto)?.scrollIntoView({behavior:'smooth'}); });
  }

  function boot() {
    state.profile = loadProfile();
    const {notices, regions} = globalThis.WMH_DEMO;
    state.notices = notices;
    state.regions = regions;
    state.byId = Object.fromEntries(notices.map(n => [n.id, n]));
    $('#factNotices').textContent = notices.length + '건';
    buildSetup(); bindSetup(); bindUI(); updateCatCounts(); render();
  }
  // 테스트·디버그용 노출 (node 단위테스트가 이 객체를 읽는다)
  if (typeof globalThis !== 'undefined') globalThis.WMH = { policyLoans, evaluate, calcMoney, DEFAULT_PROFILE, normalizeProfile, numOrNull, displayUnit, marketDelta, discMeta, discLabel, isCheapNotice };
  document.addEventListener('DOMContentLoaded', boot);
})();
