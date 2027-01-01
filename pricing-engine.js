// 이 모듈은 브라우저와 Node에서 동일하게 동작한다. 모든 단가는 원 단위, VAT 별도.
export const WASTE_TYPES = {
  mixed:    { name: '혼합 건설폐기물',            '2.5t': 700000, '1t': 400000, small: 250000 },
  concrete: { name: '폐콘크리트 · 폐벽돌',        '2.5t': 350000, '1t': 230000, small: 180000 },
  wood:     { name: '폐목재 · MDF',               '2.5t': 300000, '1t': 220000, small: 160000 },
  tile:     { name: '타일 · 대리석 · 기타',       '2.5t': 450000, '1t': 280000, small: 200000 },
  interior: { name: '인테리어 · 하자보수 철거 혼합', '2.5t': 720000, '1t': 400000, small: 260000 },
};

export const VEHICLES = { small: '소량(0.5톤 미만)', '1t': '1톤', '2.5t': '2.5톤' };

export const REGIONS = {
  gangseo_west: { name: '강서·서울 서부권', areas: '강서·양천·구로·영등포·마포·은평·김포·부천·고양', fee: 0 },
  seoul_incheon: { name: '서울 기타·인천', areas: '그 외 서울 및 인천 검단·계양·부평·연수 등', fee: 30000 },
  gyeonggi_mid: { name: '경기 중부·영종도', areas: '파주·영종도·시흥·안산·수원·용인·화성·성남·의정부', fee: 50000 },
  outer_nationwide: { name: '경기 외곽·전국', areas: '오산·평택·천안·아산·충청 및 그 외 전국', fee: 100000 },
};

export const EQUIPMENT = {
  none: { name: '장비 없음', fee: 0 },
  forklift_2h: { name: '지게차 2시간', fee: 160000 },
  bobcat: { name: '바브켓', fee: 400000 },
};

export const FEES = {
  workers: 180000, shuttle1t: 360000, nightOrWeekend: 50000, allbaro: 200000,
  woodReported: 680000, freeFrom: 5,
};
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_TEXT = 1500;
export const DEFAULT_INPUT = Object.freeze({
  wasteType: 'mixed', region: 'gangseo_west', vehicle: '2.5t', quantity: 1,
  workers: 0, equipment: 'none', shuttle1t: false, nightOrWeekend: false, allbaro: false,
});

const won = new Intl.NumberFormat('ko-KR');
export const formatWon = value => won.format(value) + '원';
const dateKST = date => new Date(Date.parse(date) + 9 * 3600000).toISOString().slice(0, 10);

export function parseContactNumber(value) {
  if (typeof value !== 'string' || value.length > 24) return null;
  const digits = value.trim().replace(/[- ()]/g, '').replace(/^\+82/, '0');
  return /^(?:(?:010|070)\d{8}|(?:02|0[3-6]\d|01[16789])\d{7,8})$/.test(digits) ? digits : null;
}

export function normalizeInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('견적 조건을 확인해 주세요.');
  const clean = { ...DEFAULT_INPUT };
  for (const key of Object.keys(clean)) {
    if (Object.hasOwn(input, key)) clean[key] = input[key];
  }
  for (const [key, choices] of Object.entries({
    wasteType: WASTE_TYPES, vehicle: VEHICLES, region: REGIONS, equipment: EQUIPMENT,
  })) {
    if (typeof clean[key] !== 'string' || !Object.hasOwn(choices, clean[key])) {
      throw new RangeError('품목, 차량, 지역 또는 장비를 다시 선택해 주세요.');
    }
  }
  for (const key of ['shuttle1t', 'nightOrWeekend', 'allbaro']) {
    if (typeof clean[key] !== 'boolean') throw new TypeError('현장 옵션을 확인해 주세요.');
  }
  if (!Number.isInteger(clean.quantity) || clean.quantity < 1 || clean.quantity > 99) {
    throw new RangeError('수량은 1~99 사이의 정수로 입력해 주세요.');
  }
  if (!Number.isInteger(clean.workers) || clean.workers < 0 || clean.workers > 10) {
    throw new RangeError('상차 인력은 0~10명까지 선택할 수 있습니다.');
  }
  return clean;
}

// 입력 조건만으로 결정되는 순수 계산과 발급 시각·번호 생성을 분리한다.
export function calculatePricing(values = {}) {
  const input = normalizeInput(values);
  const { wasteType, vehicle, region, quantity, equipment, workers, shuttle1t, nightOrWeekend, allbaro } = input;
  const items = [];
  const notes = [];
  function add(code, label, count, unit, unitPrice) {
    items.push({ code, label, quantity: count, unit, unitPrice, amount: count * unitPrice });
  }
  const waste = WASTE_TYPES[wasteType];
  const reportedWood = wasteType === 'wood' && vehicle === '2.5t' && allbaro;
  const unit = vehicle === 'small' ? '건' : '대';
  add('base', waste.name + ' · ' + VEHICLES[vehicle], quantity, unit, reportedWood ? FEES.woodReported : waste[vehicle]);
  if (reportedWood) notes.push('2.5톤 폐목재는 올바로 신고 시 혼합 처리 기준으로 대당 ' + formatWon(FEES.woodReported) + '을 적용합니다.');
  add('transport', REGIONS[region].name + ' 추가 운반비', quantity, unit, REGIONS[region].fee);
  if (region === 'outer_nationwide') notes.push('장거리 운반비는 현장 위치와 운행 거리에 따라 별도 협의가 필요합니다.');
  if (workers) add('workers', '상차 인력 지원', workers, '명', FEES.workers);
  if (equipment !== 'none') add('equipment', EQUIPMENT[equipment].name, 1, '식', EQUIPMENT[equipment].fee);
  if (shuttle1t) add('shuttle1t', '1톤 소운반 병행', quantity, '대', FEES.shuttle1t);
  if (nightOrWeekend) add('nightOrWeekend', '야간·주말 작업', quantity, unit, FEES.nightOrWeekend);
  if (allbaro) {
    const free = quantity >= FEES.freeFrom;
    add('allbaro', '올바로 신고·준공 서류', 1, '식', free ? 0 : FEES.allbaro);
    if (free) notes.push('5대 이상으로 올바로 신고·준공 서류 공무비를 무상 지원합니다.');
  }
  const supply = items.reduce((sum, item) => sum + item.amount, 0);
  const vat = Math.round(supply / 10);
  const total = supply + vat;
  const range = { min: Math.round(total * 0.9), max: Math.round(total * 1.1) };
  return { input, items, supply, vat, total, range, notes, tip: siteTip(input) };
}

export function calculateQuote(values = {}) {
  const pricing = calculatePricing(values);
  const issuedAt = new Date().toISOString();
  const validUntil = new Date(Date.parse(issuedAt) + 7 * 86400000).toISOString();
  const serial = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').toUpperCase();
  return {
    quoteNo: `H-${dateKST(issuedAt).replaceAll('-', '')}-${serial}`,
    issuedAt, validUntil, ...pricing,
    supplyTotal: pricing.supply, grandTotal: pricing.total, rangeMin: pricing.range.min,
    rangeMax: pricing.range.max, summaryNotes: pricing.notes, appliedParams: pricing.input,
  };
}

export function formatQuoteText(quote, customer = {}) {
  const singleLine = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const name = singleLine(customer?.name ?? customer?.customerName);
  const address = singleLine(customer?.address ?? customer?.siteAddress);
  const { quoteNo, issuedAt, validUntil, items, supplyTotal, vat, grandTotal, rangeMin, rangeMax, summaryNotes } = quote;
  return [
    '[에이치산업개발 AI 가견적서] ' + quoteNo,
    ...(name ? [name + ' 님'] : []),
    ...(address ? ['현장 ' + address] : []),
    `발행 ${dateKST(issuedAt)} · ${dateKST(validUntil)}까지 유효`,
    '',
    ...items.map(item => `• ${item.label} ${item.quantity}${item.unit} × ${formatWon(item.unitPrice)} = ${formatWon(item.amount)}`),
    '',
    `공급가액 ${formatWon(supplyTotal)} · 부가세 ${formatWon(vat)}`,
    `합계 ${formatWon(grandTotal)} (부가세 포함)`,
    `예상 범위(±10%) ${formatWon(rangeMin)} ~ ${formatWon(rangeMax)}`,
    ...summaryNotes.map(note => '※ ' + note),
  ].join('\n');
}

function siteTip(input) {
  if (input.shuttle1t) return '지하 진입 높이와 상차 지점까지의 이동 거리를 알려주시면 소운반 대수를 확인해 드립니다.';
  if (input.nightOrWeekend) return '야간·주말 작업은 관리사무소의 반출 가능 시간과 차량 출입 조건을 먼저 확인해 주세요.';
  if (input.vehicle === 'small') return '마대 수와 적재 사진을 알려주시면 소량 수거가 가능한지 더 정확히 확인할 수 있습니다.';
  if (input.wasteType === 'concrete' || input.wasteType === 'tile') return '무거운 자재는 부피보다 중량이 중요합니다. 마대 수와 쌓인 높이를 함께 알려주세요.';
  if (input.wasteType === 'wood') return '목재에 붙은 철물과 석고보드 등 다른 자재의 혼입 여부를 확인해 주세요.';
  if (input.wasteType === 'interior') return '엘리베이터 사용 가능 시간과 철거 자재를 옮길 동선을 알려주시면 상차 계획을 세울 수 있습니다.';
  return '목재와 콘크리트를 분리해 배출하면 혼합 처리 비용을 줄일 수 있습니다.';
}

export function photoNotice(count) {
  return count > 0 ? `첨부 사진 ${count}장 확인됨 — 전화/문자 전달 시 확정 견적 가능` : '';
}

// 더 구체적인 지명이 광역시보다 우선한다. 예: 서울 강서구, 인천 영종도.
const AREA_PATTERNS = [
  ['outer_nationwide', /부산|대구광역|(?:^|\s)대구(?=시|[동서남북중]구|\s|$)|대전|광주광역|울산|세종|오산|평택|천안|아산|충청|충남|충북|강원|전라|전북|전남|경상|경남|경북|제주|포항|청주|전주|춘천|원주|전국|장거리/],
  ['gyeonggi_mid', /파주|운정|영종|인천공항|시흥시|안산|수원|광교|용인|화성|동탄|성남|분당|판교|의정부/],
  ['gangseo_west', /강서|화곡|마곡|발산|등촌|가양동|방화동|염창|공항동|양천|목동|신월동|구로구|영등포|여의도|마포|홍대|합정|상암|은평|김포|부천|고양|일산|덕양/],
  ['seoul_incheon', /강남|서초|송파|관악|종로|광진|동작|용산|성동|강동|강북|금천|시흥동|노원|도봉|동대문|서대문|중랑|성북|중구|잠실|역삼|검단|계양|부평|연수구?|송도|청라|미추홀|남동구|강화도|인천(?:광역시)?\s*[동서]구/],
  // '강남구로', '부평구로'처럼 조사 '로'가 붙은 지역명을 먼저 확인한다.
  ['gangseo_west', /구로/],
  ['gyeonggi_mid', /시흥/],
  ['seoul_incheon', /서울|인천/],
  ['outer_nationwide', /수도권\s*외|지방|대구|광주|전남|경기도?\s*외곽/],
];
const MATERIALS = [
  ['concrete', /콘크리트|콘크리(?:\s|$)|폐콘|벽돌|시멘트|블럭|블록|레미콘/],
  ['wood', /목재|폐목|나무|합판|각목|원목|마루|목틀|mdf|파렛트|팔레트/],
  ['tile', /타일|대리석|도기|석재|도자기|화강석|세라믹/],
  ['interior', /석고\s*보드|장판|샷시|샤시|싱크대|벽지/],
];
const KOREAN_COUNTS = { 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
const COUNT = '(\\d+|하나|한|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)';
const QUANTITY_RE = new RegExp(COUNT + '\\s*(?:대(?!리석|형)|차(?:량)?(?!로)|트럭|건(?:\\s|$))');
// 숫자 뒤의 '분'은 소요 시간일 수 있다. '작업자 2분'은 인력 접두어로 구분한다.
const STAFF_RE = new RegExp(COUNT + '\\s*(?:명|인(?!테리어|력|천|치|분|승))');
const STAFF_HONORIFIC_RE = /(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*분(?:\s|$|이|을|만)/;
const STAFF_PREFIX_RE = new RegExp('(?:인력|인부|인원|작업자|인건비|일꾼|인원수)\\s*(?:은|는|지원)?\\s*' + COUNT);
const numberOf = token => KOREAN_COUNTS[token] ?? Number(token);

// "올바로 불필요, 야간 필요"처럼 선택 항목마다 부정 여부를 따로 읽는다.
function requested(text, pattern) {
  const result = pattern.exec(text);
  if (!result) return undefined;
  const before = text.slice(Math.max(0, result.index - 6), result.index);
  const after = text.slice(result.index + result[0].length);
  return !/(?:제외한|없는|불필요한|안\s*하는)\s*$/.test(before) &&
    !/^\s*(?:은|는|이|가|도|을|를|로)?\s*(?:(?:작업|상차|지원|병행|신고|서류|사용|필요|배차|진입)(?:은|는|이|가|도|을|를)?\s*){0,3}(?:불필요|않|없|아니|아님|말고|안\s*(?:해|함|합|하|됩|필요|쓸|돼|할|받)|제외|빼고|미신고|미사용|미포함|하지\s*않|치\s*않|no\b|x\b)/.test(after);
}

function wasteFrom(text) {
  const found = MATERIALS.filter(([, re]) => requested(text, re)).map(([key]) => key);
  if (found.length > 1) return 'mixed';
  const mixed = requested(text, /혼합|섞|뒤섞|혼재|잡폐|잡쓰레기|여러\s*종류/);
  const interior = requested(text, /인테리어|리모델링|하자\s*보수|실내\s*철거|원상\s*복[구원]/);
  if (interior && (found.length === 0 || found[0] === 'interior')) return 'interior';
  if (mixed) return 'mixed';
  if (found.length) return found[0];
  if (/기타/.test(text)) return 'tile';
  return undefined;
}

function loadWeight(text) {
  const kg = text.match(/(\d+(?:\.\d+)?)\s*(?:kg|킬로)/);
  const ton = text.match(/(\d+(?:[.,]\d+)?)\s*(?:톤|ton|t\b|t(?=\s*\d+\s*대))/);
  if (ton) return Number(ton[1].replace(',', '.'));
  if (kg) return Number(kg[1]) / 1000;
}

const MULTI_VEHICLE_NOTICE = '복수 차종이 함께 입력되었습니다. 첫 번째 규격 기준으로 계산했으니 차종별 분리 견적 또는 전화 상담을 권장합니다.';
const VEHICLE_SPEC = /소량|반\s*톤\s*(?:미만|이하)|0[.,]5\s*(?:톤|t)\s*미만|500\s*(?:kg|킬로)\s*미만|두\s*톤\s*반|이\s*점\s*오\s*톤|2\s*톤\s*반|(?<![가-힣])(?:한|일)\s*톤|(?<!\d)(?<!\d[.,])(?:2[.,]5|1(?:[.,]0)?)\s*(?:톤|ton|t)(?![a-z])/g;

function vehicleFrom(text, weight) {
  if (/소량|반\s*톤\s*(?:미만|이하)|0[.,]5\s*(?:톤|t)\s*미만|500\s*(?:kg|킬로)\s*미만/.test(text)) return 'small';
  if (/두\s*톤\s*반|이\s*점\s*오\s*톤|2\s*톤\s*반/.test(text)) return '2.5t';
  if (/(?:^|[^가-힣])(?:한|일)\s*톤/.test(text)) return '1t';
  if (!Number.isFinite(weight) || weight <= 0) return undefined;
  return weight < 0.5 ? 'small' : weight <= 1 ? '1t' : '2.5t';
}

function estimateByArea(area) {
  if (area <= 15) return ['1t', 1];
  if (area <= 25) return ['2.5t', 1];
  if (area <= 45) return ['2.5t', 2];
  return ['2.5t', 3];
}

function optionSummary(input) {
  const options = [];
  if (input.workers) options.push('상차 ' + input.workers + '명');
  if (input.shuttle1t) options.push('1톤 소운반');
  if (input.nightOrWeekend) options.push('야간·주말');
  if (input.allbaro) options.push('올바로 신고');
  if (input.equipment !== 'none') options.push(EQUIPMENT[input.equipment].name);
  return options;
}

export function parseNaturalLanguageInquiry(value, photoCount = 0) {
  const text = (typeof value === 'string' ? value : '').slice(0, MAX_TEXT).normalize('NFKC')
    .toLowerCase().replace(/,(?=\d{3}\s*(?:kg|킬로))/g, '').trim();
  const region = AREA_PATTERNS.find(([, pattern]) => pattern.test(text));
  const selected = {};
  const reasons = [];
  if (region) selected.region = region[0];
  const wasteType = wasteFrom(text);
  if (wasteType) selected.wasteType = wasteType;

  // 소운반용 1톤 표기는 주 운반 차량의 규격과 대수에서 제외.
  const mainLoad = text
    .replace(/(?:(?<!\d)(?<!\d[.,])(?:1\s*(?:톤|ton|t)|한\s*톤)\s*(?:차량|차)?\s*(?:(?:\d+|한|두|세|네)\s*대\s*)?(?:으?로\s*)?(?:소\s*운반|셔틀)|(?:소\s*운반|셔틀)(?:용)?\s*(?:1\s*(?:톤|ton|t)|한\s*톤))\s*(?:\d+\s*대)?/g, ' ')
    .replace(/(?:두\s*톤\s*반|이\s*점\s*오\s*톤|2\s*톤\s*반|(?:한|일)\s*톤|\d+(?:[.,]\d+)?\s*(?:톤|ton|t)(?:\s*미만)?|소량|반\s*톤\s*(?:미만|이하)|500\s*(?:kg|킬로)\s*미만)\s*(?:차량|차|트럭)?\s*(?:(?:\d+|한|두|세|네)\s*대)?\s*(?:는|은|가|이)?\s*(?:말고|대신|없이|아니고|아니라|제외)/g, ' ');
  const specs = new Set((mainLoad.match(VEHICLE_SPEC) || []).map(spec => vehicleFrom(spec, loadWeight(spec))));
  const multiple = specs.size > 1;
  if (multiple) reasons.push(MULTI_VEHICLE_NOTICE);
  const weight = loadWeight(mainLoad);
  const vehicle = multiple ? specs.values().next().value : vehicleFrom(mainLoad, weight);
  if (vehicle) selected.vehicle = vehicle;
  const count = mainLoad.match(QUANTITY_RE);
  if (count) {
    const n = numberOf(count[1]);
    selected.quantity = Math.max(1, Math.min(n, 99));
    if (n !== selected.quantity) reasons.push('수량은 1~99 범위로 조정했습니다.');
  }
  const area = Number(text.match(/(\d+(?:\.\d+)?)\s*평(?!택)/)?.[1]);
  const inferred = {};
  if (!count && vehicle === '2.5t' && weight > 2.5) {
    inferred.quantity = Math.min(99, Math.ceil(weight / 2.5));
    reasons.push('입력한 중량을 2.5톤 차량 기준으로 나누어 대수를 추정했습니다.');
    if (weight > 247.5) reasons.push('99대를 넘는 물량은 별도 상담이 필요합니다.');
  } else if (area > 0 && Number.isFinite(area) && (!vehicle || !count)) {
    const [v, q] = estimateByArea(area);
    if (!vehicle) inferred.vehicle = v;
    if (!count) inferred.quantity = q;
    reasons.push(`${area}평 면적을 기준으로 ${!vehicle && !count ? '차량과 수량' : !vehicle ? '차량' : '수량'}을 추정했습니다.`);
  }
  const staffText = text.replace(/(?:운전\s*기사|기사|관리인|담당자|거주자)(?:는|가)?\s*(?:\d+|한|두|세|네)\s*(?:명|분|인)/g, '');
  const staff = staffText.match(STAFF_RE) || staffText.match(STAFF_PREFIX_RE) || staffText.match(STAFF_HONORIFIC_RE);
  const needsStaff = requested(text, /(?:상차\s*)?(?:인력|인원|인부|작업자|인건비|일꾼)|상차\s*지원/);
  if (needsStaff === false || /직접\s*상차|자가\s*상차|상차(?:는|를)?\s*직접/.test(text)) selected.workers = 0;
  else if (staff) {
    const n = numberOf(staff[1]);
    selected.workers = Math.min(10, n);
    if (n > 10) reasons.push('상차 인력은 최대 10명으로 계산했습니다.');
  } else if (needsStaff) {
    inferred.workers = 1;
    reasons.push('상차 인력은 1명으로 가정했습니다.');
  }
  const timing = text.replace(/(?:야간|주말)(?:\s*(?:이나|과|하고|이랑|및|[·/,])\s*|\s+)(?:야간|주말)(?:은|는)?\s*(?:모두|전부|둘\s*다)?/g, '야간');
  const night = requested(timing, /야간|밤(?:에|중|일|늦게|\s|$)|새벽|심야/);
  const weekend = requested(timing, /주말|토요일|일요일/);
  if (night !== undefined || weekend !== undefined) selected.nightOrWeekend = Boolean(night || weekend);
  else if (/평일\s*(?:주간|낮)/.test(text)) selected.nightOrWeekend = false;
  const shuttle = requested(text, /소\s*운반|셔틀/);
  const basement = requested(text, /지하(?:\s*주차장|\s*\d+\s*층)?|\bb\d+(?:층|\b)|좁은\s*(?:진입로|골목|도로)|진입로(?:가|는)?\s*좁|골목(?:이|길이)?\s*좁|진입\s*(?:곤란|불가)/);
  const restricted = /(?:진입|출입)(?:이|은|을)?\s*(?:불가|어렵|곤란|안\s*(?:돼|되|됩|됨|될)|할\s*수\s*없)/.test(text);
  if (shuttle !== undefined || basement !== undefined || restricted) selected.shuttle1t = shuttle ?? (restricted || basement);
  const report = requested(text, /올\s*바\s*로|준공\s*서류|폐기물\s*신고|인계서|공무비/);
  if (report !== undefined) selected.allbaro = report;
  const bobcat = requested(text, /바브[켓캣]|밥[켓캣]|스키드\s*로더/);
  const forklift = requested(text, /지게차/);
  if (bobcat || forklift) selected.equipment = bobcat ? 'bobcat' : 'forklift_2h';
  else if (bobcat === false || forklift === false || requested(text, /장비/) === false) selected.equipment = 'none';

  const input = normalizeInput({ ...inferred, ...selected });
  const unit = input.vehicle === 'small' ? '건' : '대';
  const identified = [region ? region[1].exec(text)[0].trim() : '강서권(기본)', WASTE_TYPES[input.wasteType].name + (wasteType ? '' : '(기본)'),
    VEHICLES[input.vehicle] + ' ' + input.quantity + unit + (!area && ((!count && !inferred.quantity) || !vehicle) ? '(기본값 포함)' : '')];
  identified.push(...optionSummary(input));
  if (!Object.keys(selected).length && !Object.keys(inferred).length) reasons.push('기본 조건입니다. 빠른 선택에서 현장 정보를 확인해 주세요.');
  const summary = [identified.join(' · '), ...reasons, siteTip(input)];
  if (Number.isInteger(photoCount) && photoCount > 0) summary.push(photoNotice(Math.min(photoCount, MAX_PHOTOS)));
  return { ...input, aiSummary: summary.join('\n'), explicit: Object.keys(selected) };
}

// 명시한 설명 > 사용자가 직접 고른 조건 > 외부 분석 추정 > 면적 추정·기본값.
// 정적 페이지와 API가 동일한 우선순위로 조건을 보완한다.
export function resolveInquiry(parsed, { formHint = {}, analysis, photoCount = 0 } = {}) {
  const input = normalizeInput(parsed);
  const manual = normalizeInput(formHint);
  const external = normalizeInput(analysis);
  let usedHint = false;
  for (const key of Object.keys(input)) {
    if (parsed.explicit.includes(key)) continue;
    if (Object.hasOwn(formHint, key)) {
      input[key] = manual[key];
      usedHint = true;
    } else if (analysis && Object.hasOwn(analysis, key)) {
      input[key] = external[key];
    }
  }
  if (!usedHint && !analysis) return { input, aiSummary: parsed.aiSummary };
  const source = analysis ? (photoCount ? `현장 사진 ${photoCount}장 분석` : '문의 내용 분석') : '';
  const unit = input.vehicle === 'small' ? '건' : '대';
  const facts = [source, usedHint ? '빠른 선택 반영' : '', REGIONS[input.region].name, WASTE_TYPES[input.wasteType].name,
    VEHICLES[input.vehicle] + ' ' + input.quantity + unit, ...optionSummary(input)].filter(Boolean);
  const summary = [facts.join(' · '), siteTip(input)];
  if (parsed.aiSummary?.includes(MULTI_VEHICLE_NOTICE)) summary.push(MULTI_VEHICLE_NOTICE);
  if (!analysis && photoCount > 0) summary.push(photoNotice(photoCount));
  return { input, aiSummary: summary.join('\n') };
}
