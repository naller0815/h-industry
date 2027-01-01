import {
  calculateQuote, formatQuoteText, normalizeInput, parseContactNumber, parseNaturalLanguageInquiry, resolveInquiry, DEFAULT_INPUT,
  REGIONS, EQUIPMENT, FEES, formatWon, MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_TYPES, MAX_TEXT,
} from './pricing-engine.js';

const $ = id => document.getElementById(id);
const quick = $('quick-form');
const ai = $('ai-form');
const inquiry = $('inquiry-form');
const recipient = $('recipient-form');
const customer = { name: '', address: '' };
const fields = quick.elements;
const edited = new Set();
const photos = [];
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });
const draftKey = 'h-industry-inquiry-v1';
let estimate;
let identity;
let summary = '';
let pendingAnalysis;
let readingPhotos = false;
let toastTimer;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function notify(text) {
  clearTimeout(toastTimer);
  const target = $('inquiry').open ? $('receipt-status') : $('toast');
  target.textContent = text;
  toastTimer = setTimeout(() => { target.textContent = ''; }, 3400);
}

const money = formatWon;
const priceText = item => item.amount ? money(item.amount) : item.code === 'allbaro' ? '무상 지원' : '기본 포함';
const rangeText = quote => money(quote.range.min) + ' ~ ' + money(quote.range.max);
const optionPrice = amount => '+' + money(amount);

for (const [id, region] of Object.entries(REGIONS)) {
  fields.region.add(new Option(region.areas + (region.fee ? ' (+' + money(region.fee) + ')' : ''), id));
}
for (const [id, equipment] of Object.entries(EQUIPMENT)) {
  fields.equipment.add(new Option(equipment.name + (equipment.fee ? ' (+' + money(equipment.fee) + ')' : ''), id));
}
$('staff-fee').textContent = money(FEES.workers) + '/명';
$('shuttle-fee').textContent = optionPrice(FEES.shuttle1t) + '/대';
$('night-fee').textContent = optionPrice(FEES.nightOrWeekend) + '/대';

function fillQuick(input) {
  for (const key of Object.keys(DEFAULT_INPUT)) {
    if (typeof input[key] === 'boolean') fields[key].checked = input[key];
    else fields[key].value = input[key];
  }
}

function readQuick() {
  const input = {};
  for (const [key, value] of Object.entries(DEFAULT_INPUT)) {
    const field = fields[key];
    if (typeof value === 'number') {
      const parsed = Math.round(field.valueAsNumber);
      input[key] = Number.isFinite(parsed) ? Math.max(+field.min, Math.min(+field.max, parsed)) : value;
    } else {
      input[key] = typeof value === 'boolean' ? field.checked : field.value;
    }
  }
  return input;
}

function updateHints(input) {
  const small = input.vehicle === 'small';
  $('small-note').hidden = !small;
  $('quantity-label').textContent = small ? '수거 건수' : '차량 대수';
  $('unit').textContent = small ? '건' : '대';
  $('report-fee').textContent = input.quantity >= FEES.freeFrom ? '5대 이상 무상' : optionPrice(FEES.allbaro) + '/식';
  for (const counter of quick.querySelectorAll('.counter')) {
    const key = counter.dataset.field;
    counter.querySelector('[data-step="-1"]').disabled = input[key] <= Number(fields[key].min);
    counter.querySelector('[data-step="1"]').disabled = input[key] >= Number(fields[key].max);
  }
  const region = REGIONS[input.region];
  $('region-text').textContent = region.areas;
  $('region-short').textContent = input.region === 'gangseo_west' ? '서울 서부·김포·부천·고양' : region.name;
  $('region-fee').textContent = region.fee ? '운반비 ' + optionPrice(region.fee) + '/대' : '추가 운반비 없음';
}

const warning = element('div', '', 'ai-warning');
warning.setAttribute('role', 'alert');
$('estimate').prepend(warning);

function render(input, comment = '', alertText = '') {
  warning.textContent = alertText;
  const quote = calculateQuote(input);
  if (!identity || JSON.stringify(quote.input) !== JSON.stringify(estimate.input) || comment !== summary) {
    identity = { number: quote.quoteNo, date: dateFormat.format(new Date(quote.issuedAt)) };
  } else {
    quote.quoteNo = estimate.quoteNo;
    quote.issuedAt = estimate.issuedAt;
    quote.validUntil = estimate.validUntil;
  }
  estimate = quote;
  summary = comment;
  updateHints(quote.input);
  $('quote-no').textContent = identity.number;
  $('issue-date').dateTime = identity.date;
  $('issue-date').textContent = identity.date.replaceAll('-', '.');
  $('print-valid').textContent = dateFormat.format(new Date(estimate.validUntil)).replaceAll('-', '.');
  $('items').replaceChildren(...quote.items.map(item => {
    const row = element('tr');
    const heading = element('th', item.label);
    heading.scope = 'row';
    row.append(heading, element('td', item.quantity + item.unit), element('td', money(item.unitPrice), 'print-only'),
      element('td', priceText(item), item.amount === 0 ? 'included' : ''));
    return row;
  }));
  $('supply').textContent = money(quote.supply);
  $('vat').textContent = money(quote.vat);
  $('total').textContent = $('mobile-total').textContent = money(quote.total);
  $('range').textContent = rangeText(quote);
  const lines = [...quote.notes, ...(comment || quote.tip).split('\n')];
  $('tips').replaceChildren(...lines.filter(Boolean).map(line => element('p', line)));
}

function syncQuick(key) {
  cancelAnalysis();
  if (key) edited.add(key);
  $('carry-note').hidden = !edited.size;
  $('analysis-state').textContent = '';
  render(readQuick());
}

quick.addEventListener('input', event => syncQuick(event.target.name));
quick.addEventListener('change', event => {
  if (event.target.type === 'number') event.target.value = readQuick()[event.target.name];
});
quick.addEventListener('submit', event => event.preventDefault());
quick.addEventListener('reset', event => {
  event.preventDefault();
  edited.clear();
  $('carry-quick').checked = true;
  fillQuick(DEFAULT_INPUT);
  syncQuick();
  notify('기본 견적 조건으로 초기화했습니다.');
});
quick.addEventListener('click', event => {
  const button = event.target.closest('[data-step]');
  if (!button) return;
  const key = button.closest('.counter').dataset.field;
  fields[key].value = readQuick()[key] + Number(button.dataset.step);
  syncQuick(key);
});

const tabs = [$('tab-quick'), $('tab-ai')];
function changeMode(tab, focus = false) {
  if (tab === tabs[0] && pendingAnalysis) cancelAnalysis();
  for (const button of tabs) {
    const active = button === tab;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    $(button.getAttribute('aria-controls')).hidden = !active;
  }
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => changeMode(tab));
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    changeMode(tabs[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index], true);
  });
});
$('edit-conditions').addEventListener('click', () => changeMode(tabs[0], true));

const menuButton = document.querySelector('.menu-button');
function toggleNav(open) {
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
  $('nav').classList.toggle('open', open);
}
menuButton.addEventListener('click', () => toggleNav(menuButton.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', event => {
  if (!menuButton.contains(event.target)) toggleNav(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('nav').classList.contains('open')) {
    toggleNav(false);
    menuButton.focus();
  }
});
function markSection() {
  const current = ['#service', '#process', '#faq'].includes(location.hash) ? location.hash : '#quote';
  for (const link of $('nav').querySelectorAll('a')) {
    if (link.hash === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', markSection);
markSection();

async function request(path, body, signal) {
  const params = { cache: 'no-store', redirect: 'error', signal };
  if (body) Object.assign(params, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const response = await fetch('./api/' + path, params);
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('API unavailable');
  const data = await response.json();
  if (!data?.ok || !response.ok) {
    const error = new Error('Request failed');
    if (response.status === 400) error.hint = data?.error;
    throw error;
  }
  return data;
}

// 스토리지와 분석 API를 사용할 수 있는지 먼저 확인한다. 정적 호스트에는 개인정보를 POST하지 않는다.
let ollamaLabel = '로컬 AI(gemma3:4b · 0원) 분석';
async function checkService() {
  try {
    const status = await request('health', null, AbortSignal.timeout(2500));
    if (status.ok !== true) return null;
    if (status.aiProvider === 'ollama') {
      if (status.ollamaModel) ollamaLabel = `로컬 AI(${status.ollamaModel} · 0원) 분석`;
      return 'ollama';
    }
    if (['gemini', 'openai', 'local'].includes(status.aiProvider)) return status.aiProvider;
  } catch { /* 정적 호스팅 또는 일시적인 연결 실패 */ }
  return null;
}
let service, retryTimer, probing = false, currentProvider;
function updateAnalyzeLabel() {
  if (!pendingAnalysis) $('analyze').querySelector('span').textContent =
    currentProvider === null ? '설명으로 가견적 계산' : 'AI 가견적서 만들기';
}
function showProvider(provider) {
  currentProvider = provider;
  updateAnalyzeLabel();
  if (!provider) {
    $('analysis-mode').textContent = '입력한 설명만으로 가견적을 계산합니다. 사진은 미리보기 전용이며 전송되지 않습니다. 상담 시 문자에 직접 첨부해 주세요.';
    return;
  }
  if (provider === 'ollama') {
    $('analysis-mode').textContent = ollamaLabel + '을 위해 설명과 사진을 서버에 전송합니다. 개인정보는 가려 주세요.';
    return;
  }
  $('analysis-mode').textContent = provider && provider !== 'local'
    ? `분석을 요청하면 설명과 사진을 ${provider === 'gemini' ? 'Google Gemini' : 'OpenAI'}에 전송합니다. 얼굴과 차량 번호 등 개인정보는 가려 주세요.`
    : '기본 분석은 설명을 바탕으로 계산합니다. 사진은 여기서 미리 보고, 확정 상담 시 문자로 따로 보내 주세요.';
}
function probeService(attempt = 0) {
  if (probing) return service;
  probing = true;
  service = checkService().then(provider => {
    probing = false;
    showProvider(provider);
    if (provider) clearTimeout(retryTimer);
    if (!provider && attempt < 4) {
      retryTimer = setTimeout(() => probeService(attempt + 1), 15000 * 2 ** attempt);
    }
    return provider;
  });
  return service;
}
probeService();
function reconnectIfStatic() {
  return currentProvider === null ? probeService(4) : service;
}
window.addEventListener('online', reconnectIfStatic);

function cancelAnalysis() {
  pendingAnalysis?.abort();
  pendingAnalysis = undefined;
  $('analyze').disabled = readingPhotos;
  updateAnalyzeLabel();
  for (const id of ['print', 'copy', 'contact', 'mobile-contact']) $(id).disabled = false;
  ai.setAttribute('aria-busy', 'false');
}

function editedDescription() {
  cancelAnalysis();
  if (summary) render(estimate.input);
  $('length').textContent = $('description').value.length.toLocaleString('ko-KR') + ' / ' + MAX_TEXT.toLocaleString('ko-KR');
  $('ai-error').textContent = '';
  $('analysis-state').textContent = $('description').value.trim() || photos.length
    ? '가견적서 만들기를 눌러 새 조건을 반영해 주세요.' : '';
}
$('description').addEventListener('input', editedDescription);
$('carry-quick').addEventListener('change', editedDescription);
$('example').addEventListener('click', () => {
  $('description').value = '강서구 화곡동 30평 상가 철거, 목재랑 타일 섞여서 2.5톤 2대 정도, 상차 인력 2명, 올바로 필요해요, 야간';
  editedDescription();
  $('description').focus();
});

async function preparePhoto(file) {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error('JPG, PNG, WebP 사진만 첨부할 수 있습니다.');
  if (file.size > MAX_PHOTO_BYTES) throw new Error('사진 한 장의 크기는 5MB 이하여야 합니다.');
  const prefix = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = Array.from(prefix, n => n.toString(16).padStart(2, '0')).join('');
  const valid = {
    'image/jpeg': signature.startsWith('ffd8ff'),
    'image/png': signature.startsWith('89504e470d0a1a0a'),
    'image/webp': /^52494646.{8}57454250/.test(signature),
  };
  if (!valid[file.type]) throw new Error('사진 형식과 파일 내용이 일치하지 않습니다.');
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    // 위치 등 원본 메타데이터를 빼고 전송용 이미지만 만든다.
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = element('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.83);
  } catch {
    throw new Error('사진을 읽을 수 없습니다. 다른 사진을 선택해 주세요.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawPhotos() {
  $('photo-count').textContent = photos.length + ' / ' + MAX_PHOTOS + '장';
  $('previews').hidden = photos.length === 0;
  $('previews').replaceChildren(...photos.map((data, index) => {
    const item = element('li');
    const image = element('img');
    image.src = data;
    image.alt = '첨부 사진 ' + (index + 1);
    const remove = element('button', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', image.alt + ' 삭제');
    remove.addEventListener('click', () => {
      photos.splice(index, 1);
      $('photo-error').textContent = '';
      editedDescription();
      drawPhotos();
      ($('previews').querySelector('button') || $('photos')).focus();
    });
    item.append(image, remove);
    return item;
  }));
}

async function addPhotos(files) {
  if (!files.length || readingPhotos) return;
  $('photo-error').textContent = '';
  if (photos.length + files.length > MAX_PHOTOS) {
    $('photo-error').textContent = '사진은 최대 3장입니다. 기존 사진을 삭제하거나 더 적게 선택해 주세요.';
    return;
  }
  readingPhotos = true;
  editedDescription();
  $('photos').disabled = true;
  const errors = new Set();
  for (const file of files) {
    try {
      photos.push(await preparePhoto(file));
    } catch (error) {
      errors.add(error.message);
    }
  }
  drawPhotos();
  editedDescription();
  $('photo-error').textContent = [...errors].join(' ');
  readingPhotos = false;
  $('photos').disabled = $('analyze').disabled = false;
}
$('photos').addEventListener('change', event => {
  addPhotos(Array.from(event.target.files));
  event.target.value = '';
});
$('dropzone').addEventListener('dragover', event => {
  event.preventDefault();
  $('dropzone').classList.add('dragging');
});
$('dropzone').addEventListener('dragleave', () => $('dropzone').classList.remove('dragging'));
$('dropzone').addEventListener('drop', event => {
  event.preventDefault();
  $('dropzone').classList.remove('dragging');
  addPhotos(Array.from(event.dataTransfer.files));
});

ai.addEventListener('submit', async event => {
  event.preventDefault();
  if (readingPhotos || pendingAnalysis) return;
  const text = $('description').value.trim();
  if (!text && (!photos.length || currentProvider === null)) {
    $('ai-error').textContent = currentProvider === null ? '현장 설명을 입력해 주세요. 사진은 상담 시 문자에 직접 첨부해 주세요.' : '현장 설명을 입력하거나 사진을 첨부해 주세요.';
    $('description').focus();
    return;
  }
  const controller = new AbortController();
  pendingAnalysis = controller;
  $('ai-error').textContent = '';
  $('analyze').disabled = true;
  $('analysis-state').textContent = '';
  for (const id of ['print', 'copy', 'contact', 'mobile-contact']) $(id).disabled = true;
  $('analyze').querySelector('span').textContent = '견적 조건 분석 중…';
  ai.setAttribute('aria-busy', 'true');
  const parsed = parseNaturalLanguageInquiry(text, photos.length);
  const formHint = $('carry-quick').checked ? Object.fromEntries([...edited].map(key => [key, estimate.input[key]])) : {};
  let { input, aiSummary: comment } = resolveInquiry(parsed, { formHint, photoCount: photos.length });
  let mode = 'local', reason = '', advice = '';
  const provider = currentProvider === null ? null : await service;
  if (controller.signal.aborted) return;
  if (provider && (provider !== 'local' || !photos.length)) {
    const timeout = setTimeout(() => controller.abort(), provider === 'ollama' ? 30000 : 13000);
    try {
      const data = await request('ai-quote', { text, photos, formHint }, controller.signal);
      if (typeof data.aiSummary === 'string' && data.quote?.input) {
        input = normalizeInput(data.quote.input);
        comment = data.aiSummary;
        mode = data.provider;
        reason = data.aiFallbackReason;
        advice = data.aiWarning;
      }
    } catch {
      reason = controller.signal.aborted ? 'AI 응답 시간 초과' : '견적 서버 요청 실패';
    }
    finally { clearTimeout(timeout); }
  }
  // 분석 중에 입력을 바꾸거나 다른 견적을 만든 경우 오래된 응답은 무시한다.
  if (pendingAnalysis !== controller) return;
  cancelAnalysis();
  if (!$('carry-quick').checked) edited.clear();
  if (mode === 'local' && photos.length) comment = '사진 내용은 자동 판독되지 않았습니다.\n' + comment;
  $('carry-note').hidden = !edited.size;
  fillQuick(input);
  const fallback = mode === 'local' && (provider !== 'local' || photos.length);
  if (fallback) {
    reason ||= !provider ? '견적 서버 연결 실패' : provider === 'local' ? 'AI 분석 비활성화' : 'AI 분석 실패';
    advice ||= !text && photos.length ? '사진을 판독하지 못한 기본 견적입니다. 금액 사용 전 현장 설명을 추가하고 다시 분석하세요.'
      : (photos.length ? '사진은 반영되지 않았습니다. ' : '') + '내장 계산 결과입니다. 견적 조건을 확인하세요.';
  }
  render(input, comment, fallback ? '주의 · ' + reason + ' — ' + advice : '');
  $('analysis-state').textContent = mode === 'local'
    ? (text ? '입력한 설명을 내장 분석기로 계산했습니다.' : '사진만으로 분석할 수 없어 기본 견적을 표시했습니다. 현장 설명을 추가해 주세요.')
    : mode === 'ollama' ? ollamaLabel : 'AI 분석을 반영했습니다. 추정한 조건을 확인해 주세요.';
  if (matchMedia('(max-width: 900px)').matches) {
    $('estimate').focus({ preventScroll: true });
    $('estimate').scrollIntoView({ block: 'start' });
  }
});

function quoteText(contact = customer) {
  return [formatQuoteText(estimate, contact), summary || estimate.tip,
    '현장 확인 후 최종 금액을 확정합니다.', '주식회사 에이치산업개발 · 010-6202-7787'].join('\n');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify('복사했습니다. 카톡이나 문자에 붙여 넣어 주세요.');
  } catch {
    const area = $('manual-copy').querySelector('textarea');
    area.value = text;
    $('manual-copy').showModal();
    area.focus();
    area.select();
  }
}

$('copy').addEventListener('click', () => copyText(quoteText()));
$('print').addEventListener('click', () => window.print());
const pageTitle = document.title;
window.addEventListener('beforeprint', () => { document.title = '에이치산업개발_가견적서_' + identity.number; });
window.addEventListener('afterprint', () => { document.title = pageTitle; });

function updateRecipient() {
  $('recipient-name').textContent = $('print-recipient').textContent = customer.name || '고객님';
  $('print-site').textContent = customer.address;
  $('print-site-row').hidden = !customer.address;
}
$('recipient-edit').addEventListener('click', () => {
  recipient.elements.name.value = customer.name;
  recipient.elements.address.value = customer.address;
  $('recipient').showModal();
  recipient.elements.name.focus();
});
recipient.addEventListener('submit', event => {
  event.preventDefault();
  customer.name = recipient.elements.name.value.trim();
  customer.address = recipient.elements.address.value.trim();
  inquiry.elements.name.value = customer.name;
  inquiry.elements.address.value = customer.address;
  inquiry.elements.name.setCustomValidity('');
  updateRecipient();
  $('recipient').close();
});

for (const button of document.querySelectorAll('[data-prompt]')) {
  button.addEventListener('click', () => {
    $('description').value = button.dataset.prompt;
    editedDescription();
    $('description').focus();
  });
}

let serverAvailable = false;
let messageToCopy = '';

function draft() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey));
    if (saved && typeof saved.text === 'string' && typeof saved.label === 'string') return saved;
  } catch { /* 탭 저장을 허용하지 않는 환경 */ }
  return null;
}

function showForm() {
  $('receipt').hidden = true;
  inquiry.hidden = false;
  $('inquiry-title').textContent = '견적 문의 접수';
  $('inquiry-total').textContent = identity.number + '  ·  ' + money(estimate.total);
  $('save-error').textContent = '';
  $('receipt-status').textContent = '';
  $('save-info').textContent = serverAvailable
    ? '성함·연락처·견적 조건과 입력하신 주소·요청 사항을 상담용으로 업체 서버에 저장합니다. 사진은 저장되지 않습니다.'
    : '온라인 접수 서버에 연결되지 않았습니다. 이 탭에 한 건만 임시 저장됩니다. 업체에 전달하려면 다음 화면에서 문자를 보내 주세요.';
  $('consent-label').textContent = serverAvailable
    ? '견적 상담을 위한 개인정보 수집·이용에 동의합니다.'
    : '문의 내용과 연락처를 이 탭에 임시 저장하는 데 동의합니다.';
  $('save').textContent = serverAvailable ? '접수하기' : '임시 저장 후 문자 문의';
  $('show-draft').hidden = serverAvailable || !draft();
}

function showReceipt(title, detail, message = '', stored = false) {
  inquiry.hidden = true;
  $('receipt').hidden = false;
  $('inquiry-title').textContent = message ? '문자 문의' : '견적 문의 접수';
  $('receipt-title').textContent = title;
  $('receipt-body').textContent = detail;
  $('copy-inquiry').hidden = $('send-sms').hidden = !message;
  $('forget').hidden = !stored;
  messageToCopy = message;
  if (message) {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    $('send-sms').href = 'sms:01062027787' + (ios ? '&' : '?') + 'body=' + encodeURIComponent(message);
  } else $('send-sms').removeAttribute('href');
  $('receipt-title').focus();
}

function showDraft(saved) {
  $('inquiry-total').textContent = saved.label;
  showReceipt('이 탭에 임시 저장됐습니다.', '아직 업체에 전달되지 않았습니다. 문자 앱에서 내용을 확인하고 전송해 주세요. 현장 사진은 직접 첨부해 주세요.', saved.text, true);
}

$('contact').addEventListener('click', async () => {
  serverAvailable = Boolean(await reconnectIfStatic());
  if ($('inquiry').open) return;
  if (!inquiry.elements.name.value) inquiry.elements.name.value = customer.name;
  if (!inquiry.elements.address.value) inquiry.elements.address.value = customer.address;
  showForm();
  $('inquiry').showModal();
  inquiry.elements.name.focus();
});
$('mobile-contact').addEventListener('click', () => $('contact').click());
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(([entry]) => {
    const active = entry.isIntersecting;
    $('mobile-contact').hidden = !active;
    $('mobile-view').hidden = active;
    $('mobile-link').href = active ? '#quote' : '#estimate';
    $('mobile-link').querySelector('span').textContent = active ? '조건 수정 · VAT 포함' : '총 합계 · VAT 포함';
  }, { rootMargin: '0px 0px -95px', threshold: 0.16 });
  observer.observe($('estimate'));
}
$('show-draft').addEventListener('click', () => {
  const saved = draft();
  if (saved) showDraft(saved);
});
$('forget').addEventListener('click', () => {
  try {
    sessionStorage.removeItem(draftKey);
    $('send-sms').removeAttribute('href');
    messageToCopy = '';
    inquiry.reset();
    showForm();
  } catch {
    $('receipt-status').textContent = '임시 저장을 지우지 못했습니다. 탭을 닫아 주세요.';
  }
});
$('copy-inquiry').addEventListener('click', () => copyText(messageToCopy));
for (const button of document.querySelectorAll('dialog .close')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
$('inquiry').addEventListener('close', () => {
  messageToCopy = '';
  $('send-sms').removeAttribute('href');
  if (inquiry.hidden) inquiry.reset();
});
$('manual-copy').addEventListener('close', () => { $('manual-copy').querySelector('textarea').value = ''; });
inquiry.elements.phone.addEventListener('input', event => event.target.setCustomValidity(''));
inquiry.elements.name.addEventListener('input', event => event.target.setCustomValidity(''));

inquiry.addEventListener('submit', async event => {
  event.preventDefault();
  if ($('save').disabled) return;
  const { name, phone, address, preferredDate, message, consent } = inquiry.elements;
  const number = parseContactNumber(phone.value);
  if (!name.value.trim()) name.setCustomValidity('성함 또는 업체명을 입력해 주세요.');
  if (!number) phone.setCustomValidity('연락처를 확인해 주세요.');
  if (!inquiry.reportValidity()) return;
  const payload = {
    name: name.value.trim(), phone: number, address: address.value.trim(),
    message: [preferredDate.value && '희망 반출일 ' + preferredDate.value, message.value.trim()].filter(Boolean).join('\n'),
    quoteNumber: identity.number, consent: consent.checked, input: estimate.input, expectedTotal: estimate.total,
  };
  const text = ['견적 상담을 요청합니다.', payload.phone, payload.message, quoteText(payload)].filter(Boolean).join('\n');
  if (!serverAvailable) {
    const saved = { text, label: $('inquiry-total').textContent };
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(saved));
      showDraft(saved);
    } catch {
      showReceipt('임시 저장이 제한된 환경입니다.', '아직 접수되지 않았습니다. 문자 앱을 열거나 내용을 복사해 직접 보내 주세요.', text);
    }
    return;
  }
  $('save').disabled = true;
  $('save').textContent = '접수 중…';
  $('save-error').textContent = '';
  try {
    const result = await request('inquiries', payload, AbortSignal.timeout(9000));
    if (!result.id || result.quoteNumber !== payload.quoteNumber) throw new Error('Invalid receipt');
    showReceipt('견적 문의가 접수됐습니다.', '접수번호 ' + result.id.slice(0, 8).toUpperCase() +
      '\n상담 매일 07:00–20:00 (문자·온라인 24시 접수)\n사진은 필요 시 문자로 보내 주세요.');
  } catch (error) {
    if (error.hint) $('save-error').textContent = error.hint;
    else showReceipt('온라인 접수를 확인하지 못했습니다.', '중복 접수를 피하려면 견적번호와 함께 전화나 문자로 접수 여부를 확인해 주세요.', text);
  } finally {
    $('save').disabled = false;
    $('save').textContent = '접수하기';
  }
});

fillQuick(DEFAULT_INPUT);
updateRecipient();
render(DEFAULT_INPUT);
