const cfg = window.APP_CONFIG || {};
const SUPABASE_KEY = cfg.SUPABASE_PUBLISHABLE_KEY || cfg.SUPABASE_ANON_KEY;
const isConfigured = Boolean(
  cfg.SUPABASE_URL && SUPABASE_KEY &&
  !String(cfg.SUPABASE_URL).includes('YOUR_') &&
  !String(SUPABASE_KEY).includes('YOUR_')
);
const sb = isConfigured ? supabase.createClient(cfg.SUPABASE_URL, SUPABASE_KEY) : null;

const DOTT_SUPABASE_KEY = cfg.DOTT_SUPABASE_PUBLISHABLE_KEY || cfg.DOTT_SUPABASE_ANON_KEY;
const dottConfigured = Boolean(
  cfg.DOTT_SUPABASE_URL && DOTT_SUPABASE_KEY &&
  !String(cfg.DOTT_SUPABASE_URL).includes('YOUR_') &&
  !String(DOTT_SUPABASE_KEY).includes('YOUR_')
);
const dottSb = dottConfigured
  ? supabase.createClient(cfg.DOTT_SUPABASE_URL, DOTT_SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })
  : null;

const ADMIN_AUTH_EMAIL = 'dopamin.admin@example.com';
const ADMIN_PASSWORD_PREFIX = 'Dopamin!';
const DEFAULT_QUESTIONS = [
  { award_name: '천사 그 잡채상 😇', title: '가장 친절한 사람은?', sort_order: 1, is_active: true },
  { award_name: '웃음버튼상 😂', title: '가장 웃긴 사람은?', sort_order: 2, is_active: true },
  { award_name: '올해의 인간 비타민상 ✨', title: '올해 가장 기억에 남는 사람은?', sort_order: 3, is_active: true }
];

const $ = (id) => document.getElementById(id);
const els = {
  voteView: $('voteView'), adminLoginView: $('adminLoginView'), adminView: $('adminView'), ceremonyView: $('ceremonyView'),
  voteForm: $('voteForm'), voterName: $('voterName'), submitBtn: $('submitBtn'), repeatRuleNotice: $('repeatRuleNotice'),
  adminEntry: $('adminEntry'), adminPin: $('adminPin'), loginBtn: $('loginBtn'), backToVoteBtn: $('backToVoteBtn'),
  goVoteBtn: $('goVoteBtn'), logoutBtn: $('logoutBtn'), ceremonyBtn: $('ceremonyBtn'),
  newAwardName: $('newAwardName'), newQuestion: $('newQuestion'), addQuestionBtn: $('addQuestionBtn'), questionList: $('questionList'),
  syncMembersBtn: $('syncMembersBtn'), memberSyncStatus: $('memberSyncStatus'),
  memberPreviewList: $('memberPreviewList'), memberCountBadge: $('memberCountBadge'), memberCountText: $('memberCountText'),
  resultsList: $('resultsList'), toast: $('toast'), closedNotice: $('closedNotice'), voteContent: $('voteContent'),
  voteCountBadge: $('voteCountBadge'), toggleVotingBtn: $('toggleVotingBtn'), toggleRepeatBtn: $('toggleRepeatBtn'),
  resetVotesBtn: $('resetVotesBtn'), resetAllBtn: $('resetAllBtn'),
  ceremonyBackBtn: $('ceremonyBackBtn'), ceremonyProgress: $('ceremonyProgress'), ceremonyIntro: $('ceremonyIntro'),
  startCeremonyBtn: $('startCeremonyBtn'), ceremonyAwardContent: $('ceremonyAwardContent'), ceremonyNav: $('ceremonyNav'),
  ceremonyAwardName: $('ceremonyAwardName'), ceremonyQuestion: $('ceremonyQuestion'), winnerBox: $('winnerBox'),
  ceremonyWinner: $('ceremonyWinner'), ceremonyVotes: $('ceremonyVotes'), revealWinnerBtn: $('revealWinnerBtn'),
  prevAwardBtn: $('prevAwardBtn'), nextAwardBtn: $('nextAwardBtn')
};

let publicQuestions = [];
let publicMembers = [];
let settings = { voting_open: true, allow_repeat_nominee: true };
let adminQuestions = [];
let adminMembers = [];
let adminSubmissions = [];
let adminAnswers = [];
let ceremonyIndex = 0;
let ceremonyRevealed = false;
let ceremonyIntroMode = true;
let routeToken = 0;
let memberAutoSyncDone = false;
let specialAwards = [];
let winnerOverrides = [];
let ceremonyDataReady = false;
let editingSpecialId = null;
let ceremonySaving = false;

function escapeHtml(str = '') {
  return String(str).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}
function normalizeName(str = '') {
  return String(str).trim().toLocaleLowerCase('ko-KR').replace(/\s+/g, '');
}
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.remove('show'), 2400);
}
function showOnly(view) {
  [els.voteView, els.adminLoginView, els.adminView, els.ceremonyView].forEach(v => v.classList.add('hidden'));
  view.classList.remove('hidden');
  window.scrollTo(0, 0);
}
function goTo(section = '') {
  const hash = section ? `#${section}` : '';
  if (location.hash !== hash) location.hash = hash;
  else route();
}
function setBusy(button, busy, busyText, normalText) {
  button.disabled = busy;
  if (busyText && normalText) button.textContent = busy ? busyText : normalText;
}
function requireConfigured() {
  if (sb) return true;
  showToast('Supabase 연결이 아직 안 되어 있어요. config.js를 확인해주세요.');
  return false;
}
function memberMapFrom(list) {
  const map = new Map();
  list.forEach(member => map.set(normalizeName(member.name), member.name));
  return map;
}
function canonicalMemberName(input, list) {
  return memberMapFrom(list).get(normalizeName(input)) || '';
}
function closeAutocompleteMenus(except = null) {
  document.querySelectorAll('.autocomplete-menu').forEach(menu => {
    if (menu !== except) menu.classList.add('hidden');
  });
}

function ensureAutocompleteMenu(input) {
  const wrap = input.closest('.autocomplete-wrap') || input.parentElement;
  let menu = wrap.querySelector('.autocomplete-menu');
  if (!menu) {
    menu = document.createElement('div');
    menu.className = 'autocomplete-menu hidden';
    wrap.appendChild(menu);
  }
  return menu;
}

function bindMemberAutocomplete(input, getMembers = () => publicMembers) {
  if (!input || input.dataset.autocompleteBound === '1') return;
  input.dataset.autocompleteBound = '1';
  const menu = ensureAutocompleteMenu(input);

  const renderMatches = () => {
    const q = normalizeName(input.value);
    if (!q) {
      menu.innerHTML = '';
      menu.classList.add('hidden');
      return;
    }
    const matches = getMembers()
      .filter(member => normalizeName(member.name).includes(q))
      .slice(0, 6);

    if (!matches.length) {
      menu.innerHTML = '<div class="autocomplete-empty">일치하는 회원이 없어요.</div>';
      menu.classList.remove('hidden');
      return;
    }

    menu.innerHTML = matches.map(member => `<button type="button" class="autocomplete-option" data-name="${escapeHtml(member.name)}">${escapeHtml(member.name)}</button>`).join('');
    menu.classList.remove('hidden');
    menu.querySelectorAll('.autocomplete-option').forEach(btn => {
      btn.addEventListener('mousedown', e => {
        e.preventDefault();
        input.value = btn.dataset.name;
        menu.classList.add('hidden');
      });
      btn.addEventListener('click', () => { input.value = btn.dataset.name; menu.classList.add('hidden'); });
    });
  };

  input.addEventListener('input', renderMatches);
  input.addEventListener('focus', () => {
    closeAutocompleteMenus(menu);
    if (input.value.trim()) renderMatches();
  });
  input.addEventListener('blur', () => setTimeout(() => menu.classList.add('hidden'), 120));
}

function bindAllMemberAutocompletes() {
  bindMemberAutocomplete(els.voterName);
  document.querySelectorAll('.answer-input').forEach(bindMemberAutocomplete);
}


async function loadPublicData() {
  if (!requireConfigured()) {
    publicQuestions = [];
    publicMembers = [];
    renderVote();
    return false;
  }
  const [settingsRes, questionsRes, membersRes] = await Promise.all([
    sb.from('awards_settings').select('voting_open,allow_repeat_nominee').eq('id', 1).single(),
    sb.from('awards_questions').select('id,award_name,title,sort_order,is_active,answer_mode').eq('is_active', true).order('sort_order', { ascending: true }),
    sb.from('awards_members').select('id,name,sort_order,is_active').eq('is_active', true).order('sort_order', { ascending: true }).order('name', { ascending: true })
  ]);
  if (settingsRes.error || questionsRes.error || membersRes.error) {
    console.error(settingsRes.error || questionsRes.error || membersRes.error);
    showToast('투표 정보를 불러오지 못했어요.');
    return false;
  }
  settings = settingsRes.data || settings;
  publicQuestions = questionsRes.data || [];
  publicMembers = membersRes.data || [];
  renderVote();
  return true;
}

function renderVote() {
  els.closedNotice.classList.toggle('hidden', settings.voting_open);
  els.voteContent.classList.toggle('hidden', !settings.voting_open);
  els.repeatRuleNotice.classList.toggle('hidden', settings.allow_repeat_nominee);
  els.voteForm.innerHTML = '';

  if (!publicQuestions.length) {
    els.voteForm.innerHTML = '<div class="card empty">등록된 질문이 아직 없어요.</div>';
    els.submitBtn.disabled = true;
    return;
  }
  if (!publicMembers.length) {
    els.voteForm.innerHTML = '<div class="card empty">DOTT 회원 명단이 아직 동기화되지 않았어요. 관리자 페이지에서 DOTT 명단을 새로고침해주세요.</div>';
    els.submitBtn.disabled = true;
    return;
  }

  els.submitBtn.disabled = false;
  publicQuestions.forEach((q, i) => {
    const block = document.createElement('section');
    block.className = 'card question-card';
    const answerFields = q.answer_mode === 'pair'
      ? `
        <div class="pair-answer-grid">
          <div>
            <div class="pair-answer-label">첫 번째 사람</div>
            <div class="autocomplete-wrap"><input class="input answer-input" data-question-id="${q.id}" data-answer-slot="1" type="text" maxlength="30" placeholder="첫 번째 이름 검색" autocomplete="off" spellcheck="false" /><div class="autocomplete-menu hidden"></div></div>
          </div>
          <div>
            <div class="pair-answer-label">두 번째 사람</div>
            <div class="autocomplete-wrap"><input class="input answer-input" data-question-id="${q.id}" data-answer-slot="2" type="text" maxlength="30" placeholder="두 번째 이름 검색" autocomplete="off" spellcheck="false" /><div class="autocomplete-menu hidden"></div></div>
          </div>
        </div>
        <p class="pair-answer-hint">두 사람을 각각 검색해서 선택해주세요.</p>`
      : `<div class="autocomplete-wrap"><input class="input answer-input" data-question-id="${q.id}" type="text" maxlength="30" placeholder="이름을 입력하세요. (예: 홍길동 / 성을 포함한 전체 이름)" autocomplete="off" spellcheck="false" /><div class="autocomplete-menu hidden"></div></div>`;

    block.innerHTML = `
      <div class="question-topline">
        <div class="q-number">${i + 1}</div>
        <div class="award-chip">${escapeHtml(q.award_name)}</div>
      </div>
      <h3>${escapeHtml(q.title)}</h3>
      ${answerFields}`;
    els.voteForm.appendChild(block);
  });
  bindAllMemberAutocompletes();
}

async function submitVote() {
  if (!requireConfigured()) return;
  if (!settings.voting_open) return showToast('현재 투표가 마감되어 있어요.');
  if (!publicMembers.length) return showToast('DOTT 회원 명단이 아직 동기화되지 않았어요. 관리자에게 명단 새로고침을 요청해주세요.');

  const voterInput = els.voterName.value.trim();
  if (!voterInput) return showToast('먼저 내 이름을 입력해주세요.');
  const voter = canonicalMemberName(voterInput, publicMembers);
  if (!voter) return showToast('내 이름은 등록된 회원 이름으로 정확히 입력해주세요.');

  const inputs = [...document.querySelectorAll('.answer-input')];
  if (!inputs.length || !publicQuestions.length) return showToast('등록된 질문이 없어요.');

  const answers = [];
  const nomineeNames = [];

  for (const q of publicQuestions) {
    if (q.answer_mode === 'pair') {
      const firstInput = document.querySelector(`.answer-input[data-question-id="${q.id}"][data-answer-slot="1"]`);
      const secondInput = document.querySelector(`.answer-input[data-question-id="${q.id}"][data-answer-slot="2"]`);
      const firstRaw = firstInput?.value.trim() || '';
      const secondRaw = secondInput?.value.trim() || '';

      if (!firstRaw || !secondRaw) return showToast('브로맨스상은 두 사람을 모두 입력해주세요.');

      const first = canonicalMemberName(firstRaw, publicMembers);
      const second = canonicalMemberName(secondRaw, publicMembers);
      if (!first || !second) return showToast('후보 이름은 등록된 회원 이름으로만 입력할 수 있어요.');
      if (normalizeName(first) === normalizeName(second)) return showToast('브로맨스상은 서로 다른 두 사람을 선택해주세요.');

      const pair = [first, second].sort((a, b) => a.localeCompare(b, 'ko'));
      answers.push({ question_id: q.id, answer_names: pair });
      nomineeNames.push(...pair.map(normalizeName));
      continue;
    }

    const input = document.querySelector(`.answer-input[data-question-id="${q.id}"]:not([data-answer-slot])`);
    const raw = input?.value.trim() || '';
    if (!raw) return showToast('모든 질문에 이름을 입력해주세요.');
    const canonical = canonicalMemberName(raw, publicMembers);
    if (!canonical) return showToast('후보 이름은 등록된 회원 이름으로만 입력할 수 있어요.');
    answers.push({ question_id: q.id, answer_name: canonical });
    nomineeNames.push(normalizeName(canonical));
  }

  if (!settings.allow_repeat_nominee) {
    if (new Set(nomineeNames).size !== nomineeNames.length) return showToast('이번 투표는 같은 사람에게 여러 상을 줄 수 없어요.');
  }

  setBusy(els.submitBtn, true, '제출 중...', '투표 제출하기');
  const { error } = await sb.rpc('submit_awards_vote', { p_voter_name: voter, p_answers: answers });
  setBusy(els.submitBtn, false, '제출 중...', '투표 제출하기');
  if (error) {
    console.error(error);
    const m = String(error.message || '');
    if (m.includes('DUPLICATE_VOTER')) return showToast('이미 투표한 이름이에요.');
    if (m.includes('VOTING_CLOSED')) { await loadPublicData(); return showToast('투표가 마감되었어요.'); }
    if (m.includes('REPEAT_NOMINEE_NOT_ALLOWED')) return showToast('같은 사람에게 여러 상을 줄 수 없어요.');
    if (m.includes('PAIR_REQUIRES_TWO_MEMBERS')) return showToast('브로맨스상은 두 사람을 모두 선택해주세요.');
    if (m.includes('PAIR_SAME_MEMBER')) return showToast('브로맨스상은 서로 다른 두 사람을 선택해주세요.');
    if (m.includes('INVALID_VOTER_NAME') || m.includes('INVALID_ANSWER_NAME') || m.includes('UNKNOWN_MEMBER')) return showToast('등록된 회원 이름만 사용할 수 있어요.');
    if (m.includes('ANSWER_COUNT_MISMATCH') || m.includes('INVALID_QUESTION')) { await loadPublicData(); return showToast('질문이 변경됐어요. 다시 확인해서 제출해주세요.'); }
    return showToast('제출 중 오류가 발생했어요.');
  }
  els.voterName.value = '';
  inputs.forEach(i => i.value = '');
  showToast('투표 완료! 신년회에서 결과 공개 🎉');
}

async function getAdminSession() {
  if (!sb) return false;
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return false;
  const { data, error } = await sb.from('awards_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (error || !data) {
    await sb.auth.signOut();
    return false;
  }
  return true;
}

async function login() {
  if (!requireConfigured()) return;
  const pin = els.adminPin.value.replace(/\D/g, '').slice(0, 4);
  els.adminPin.value = pin;
  if (pin.length !== 4) return showToast('4자리 숫자를 입력해주세요.');
  setBusy(els.loginBtn, true, '확인 중...', '관리자 로그인');
  const { error } = await sb.auth.signInWithPassword({
    email: ADMIN_AUTH_EMAIL,
    password: `${ADMIN_PASSWORD_PREFIX}${pin}`
  });
  if (error) {
    setBusy(els.loginBtn, false, '확인 중...', '관리자 로그인');
    els.adminPin.value = '';
    els.adminPin.focus();
    return showToast('관리자 비밀번호가 맞지 않아요.');
  }
  const ok = await getAdminSession();
  setBusy(els.loginBtn, false, '확인 중...', '관리자 로그인');
  if (!ok) return showToast('관리자 권한이 등록되지 않았어요.');
  els.adminPin.value = '';
  goTo('admin');
}

async function fetchDottActiveMembers() {
  if (!dottSb) throw new Error('DOTT_NOT_CONFIGURED');
  const { data, error } = await dottSb.rpc('dott_awards_active_members');
  if (error) throw error;
  const unique = [];
  const seen = new Set();
  (data || []).forEach(row => {
    const name = String(row?.name || '').trim().replace(/\s+/g, '');
    const key = normalizeName(name);
    if (!name || seen.has(key)) return;
    seen.add(key);
    unique.push(name);
  });
  return unique.sort((a, b) => a.localeCompare(b, 'ko'));
}

function sameMemberNames(currentRows, nextNames) {
  const a = currentRows.map(x => normalizeName(x.name)).sort();
  const b = nextNames.map(normalizeName).sort();
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function syncMembersFromDott({ silent = false, reload = true } = {}) {
  if (!dottSb) {
    if (els.memberSyncStatus) {
      els.memberSyncStatus.textContent = 'DOTT 연결 설정을 확인해주세요.';
      els.memberSyncStatus.className = 'member-sync-status error';
    }
    if (!silent) showToast('DOTT 회원명단 연결 설정을 확인해주세요.');
    return false;
  }

  if (els.syncMembersBtn) setBusy(els.syncMembersBtn, true, '동기화 중...', 'DOTT 명단 새로고침');
  try {
    const names = await fetchDottActiveMembers();
    if (!names.length) throw new Error('DOTT_EMPTY_MEMBERS');

    if (!sameMemberNames(adminMembers, names)) {
      const currentByKey = new Map(adminMembers.map(row => [normalizeName(row.name), row]));
      const nextKeySet = new Set(names.map(normalizeName));

      const toInsert = names
        .filter(name => !currentByKey.has(normalizeName(name)))
        .map((name, index) => ({ name, sort_order: adminMembers.length + index + 1, is_active: true }));

      if (toInsert.length) {
        const { error } = await sb.from('awards_members').insert(toInsert);
        if (error) throw error;
      }

      const staleIds = adminMembers
        .filter(row => !nextKeySet.has(normalizeName(row.name)))
        .map(row => row.id);

      if (staleIds.length) {
        const { error } = await sb.from('awards_members').delete().in('id', staleIds);
        if (error) throw error;
      }
    }

    const { data, error } = await sb.from('awards_members').select('*').order('name', { ascending: true });
    if (error) throw error;
    adminMembers = data || [];

    if (reload) renderAdmin();

    if (els.memberSyncStatus) {
      els.memberSyncStatus.textContent = `DOTT 출석관리와 동기화됨 · 활동중 ${adminMembers.length}명`;
      els.memberSyncStatus.className = 'member-sync-status ok';
    }
    if (!silent) showToast(`DOTT 회원 ${adminMembers.length}명을 동기화했어요.`);
    return true;
  } catch (error) {
    console.error(error);
    if (els.memberSyncStatus) {
      els.memberSyncStatus.textContent = 'DOTT 회원 명단을 불러오거나 반영하지 못했어요.';
      els.memberSyncStatus.className = 'member-sync-status error';
    }
    if (!silent) showToast('DOTT 회원명단 동기화에 실패했어요.');
    return false;
  } finally {
    if (els.syncMembersBtn) setBusy(els.syncMembersBtn, false, '동기화 중...', 'DOTT 명단 새로고침');
  }
}

async function loadAdminData() {
  if (!requireConfigured()) return false;
  const [qRes, sRes, memberRes, subRes, aRes] = await Promise.all([
    sb.from('awards_questions').select('*').order('sort_order', { ascending: true }),
    sb.from('awards_settings').select('voting_open,allow_repeat_nominee').eq('id', 1).single(),
    sb.from('awards_members').select('*').order('sort_order', { ascending: true }).order('name', { ascending: true }),
    sb.from('awards_submissions').select('id,voter_name,created_at').order('created_at', { ascending: true }),
    sb.from('awards_answers').select('submission_id,question_id,answer_name,created_at')
  ]);
  const err = qRes.error || sRes.error || memberRes.error || subRes.error || aRes.error;
  if (err) {
    console.error(err);
    showToast('관리자 데이터를 불러오지 못했어요.');
    return false;
  }
  adminQuestions = qRes.data || [];
  settings = sRes.data || settings;
  adminMembers = memberRes.data || [];
  adminSubmissions = subRes.data || [];
  adminAnswers = aRes.data || [];
  const [specialRes, overrideRes] = await Promise.all([
    sb.from('awards_special_awards').select('*').order('sort_order').order('created_at').order('id'),
    sb.from('awards_winner_overrides').select('question_id,winner_name,excluded_name')
  ]);
  ceremonyDataReady = !specialRes.error && !overrideRes.error;
  specialAwards = ceremonyDataReady ? (specialRes.data || []) : [];
  winnerOverrides = ceremonyDataReady ? (overrideRes.data || []) : [];
  if (!ceremonyDataReady) console.error(specialRes.error || overrideRes.error);

  if (!memberAutoSyncDone) {
    memberAutoSyncDone = true;
    await syncMembersFromDott({ silent: true, reload: false });
  }

  renderAdmin();
  return true;
}

function renderAdmin() {
  els.voteCountBadge.textContent = adminSubmissions.length;
  els.memberCountBadge.textContent = adminMembers.length;
  els.memberCountText.textContent = `${adminMembers.length}명`;
  els.toggleVotingBtn.textContent = settings.voting_open ? '투표 마감하기' : '투표 다시 열기';
  els.toggleVotingBtn.className = settings.voting_open ? 'danger small' : 'primary small';
  els.toggleRepeatBtn.textContent = settings.allow_repeat_nominee ? '현재: 허용' : '현재: 금지';
  els.toggleRepeatBtn.className = settings.allow_repeat_nominee ? 'ghost small' : 'primary small';
  renderQuestionList();
  renderMemberPreview();
  renderResults();
  renderSpecialAwards();
}

function renderQuestionList() {
  els.questionList.innerHTML = '';
  if (!adminQuestions.length) {
    els.questionList.innerHTML = '<div class="empty">질문이 없어요. 위에서 하나 추가해보세요.</div>';
    return;
  }
  adminQuestions.forEach((q, index) => {
    const row = document.createElement('div');
    row.className = `admin-item ${q.is_active ? '' : 'inactive'}`;
    row.innerHTML = `
      <div class="order-controls">
        <button class="icon-btn" data-action="up" title="위로" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button class="icon-btn" data-action="down" title="아래로" ${index === adminQuestions.length - 1 ? 'disabled' : ''}>↓</button>
      </div>
      <div class="question-edit stacked-edit">
        <input class="input award-name-input" data-role="awardName" value="${escapeHtml(q.award_name)}" maxlength="40" aria-label="상 이름" />
        <input class="input" data-role="title" value="${escapeHtml(q.title)}" maxlength="100" aria-label="질문" />
        <span class="status-pill ${q.is_active ? 'on' : 'off'}">${q.is_active ? '노출중' : '숨김'}${q.answer_mode === 'pair' ? ' · 2명 선택' : ''}</span>
      </div>
      <div class="item-actions">
        <button class="ghost" data-action="save">저장</button>
        <button class="ghost" data-action="toggle">${q.is_active ? '숨기기' : '노출'}</button>
        <button class="danger" data-action="delete">삭제</button>
      </div>`;

    row.querySelector('[data-action="save"]').onclick = async () => {
      const award_name = row.querySelector('[data-role="awardName"]').value.trim();
      const title = row.querySelector('[data-role="title"]').value.trim();
      if (!award_name || !title) return showToast('상 이름과 질문을 모두 입력해주세요.');
      const { error } = await sb.from('awards_questions').update({ award_name, title, updated_at: new Date().toISOString() }).eq('id', q.id);
      if (error) { console.error(error); return showToast('저장하지 못했어요.'); }
      await loadAdminData();
      showToast('시상 항목을 저장했어요.');
    };
    row.querySelector('[data-action="toggle"]').onclick = async () => {
      const { error } = await sb.from('awards_questions').update({ is_active: !q.is_active, updated_at: new Date().toISOString() }).eq('id', q.id);
      if (error) { console.error(error); return showToast('변경하지 못했어요.'); }
      await loadAdminData();
      showToast(q.is_active ? '질문을 숨겼어요.' : '질문을 노출했어요.');
    };
    row.querySelector('[data-action="delete"]').onclick = async () => {
      if (!confirm('이 시상 항목을 삭제할까요? 해당 질문의 기존 응답도 함께 삭제됩니다.')) return;
      const { error } = await sb.from('awards_questions').delete().eq('id', q.id);
      if (error) { console.error(error); return showToast('삭제하지 못했어요.'); }
      await loadAdminData();
      showToast('시상 항목을 삭제했어요.');
    };
    row.querySelector('[data-action="up"]').onclick = () => moveQuestion(q.id, -1);
    row.querySelector('[data-action="down"]').onclick = () => moveQuestion(q.id, 1);
    els.questionList.appendChild(row);
  });
}

function renderMemberPreview() {
  els.memberPreviewList.innerHTML = '';
  if (!adminMembers.length) {
    els.memberPreviewList.innerHTML = '<div class="member-empty">아직 등록된 회원이 없어요.</div>';
    return;
  }
  adminMembers.forEach(member => {
    const chip = document.createElement('span');
    chip.className = 'member-chip';
    chip.textContent = member.name;
    els.memberPreviewList.appendChild(chip);
  });
}

async function moveQuestion(id, dir) {
  const index = adminQuestions.findIndex(q => q.id === id);
  const next = index + dir;
  if (index < 0 || next < 0 || next >= adminQuestions.length) return;
  const a = adminQuestions[index];
  const b = adminQuestions[next];
  const aOrder = a.sort_order;
  const bOrder = b.sort_order;
  const r1 = await sb.from('awards_questions').update({ sort_order: bOrder, updated_at: new Date().toISOString() }).eq('id', a.id);
  const r2 = await sb.from('awards_questions').update({ sort_order: aOrder, updated_at: new Date().toISOString() }).eq('id', b.id);
  if (r1.error || r2.error) { console.error(r1.error || r2.error); return showToast('순서를 바꾸지 못했어요.'); }
  await loadAdminData();
}

async function addQuestion() {
  const award_name = els.newAwardName.value.trim();
  const title = els.newQuestion.value.trim();
  if (!award_name || !title) return showToast('상 이름과 질문을 모두 입력해주세요.');
  const maxOrder = adminQuestions.length ? Math.max(...adminQuestions.map(q => Number(q.sort_order) || 0)) : 0;
  const { error } = await sb.from('awards_questions').insert({ award_name, title, sort_order: maxOrder + 1, is_active: true });
  if (error) { console.error(error); return showToast('새 상을 추가하지 못했어요.'); }
  els.newAwardName.value = '';
  els.newQuestion.value = '';
  await loadAdminData();
  showToast('새 상을 추가했어요.');
}

function questionResponses(questionId) {
  const voters = new Map(adminSubmissions.map(s => [s.id, s]));
  return adminAnswers
    .filter(a => a.question_id === questionId)
    .map(a => ({ voter: voters.get(a.submission_id)?.voter_name || '알 수 없음', answer: a.answer_name.trim(), createdAt: a.created_at }));
}
function rankedResponses(responses) {
  const grouped = new Map();
  responses.forEach(r => {
    const key = normalizeName(r.answer);
    if (!grouped.has(key)) grouped.set(key, { name: r.answer, count: 0 });
    grouped.get(key).count += 1;
  });
  return [...grouped.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

function ceremonyItems() {
  const items = adminQuestions.filter(q => q.is_active).map(q => ({...q, kind:'vote'}));
  let last = -1;
  const specials = specialAwards.filter(q => q.is_active).slice().sort((a,b) =>
    a.sort_order-b.sort_order || String(a.created_at).localeCompare(String(b.created_at)) || a.id.localeCompare(b.id));
  for (const s of specials) {
    const index = Math.min(items.length, Math.max(last+1, s.sort_order-1, 0));
    items.splice(index,0,{...s,kind:'special'});
    last=index;
  }
  return items;
}
function topCandidates(ranked) {
  return ranked.filter(item => item.count > 0 && item.count === ranked[0]?.count);
}
function supportsRunnerUp(q) {
  return ['분위기 하드캐리상','쫄보 대장상'].some(name=>String(q.award_name || '').startsWith(name));
}
function runnerUpCandidates(q, ranked, excludedName) {
  if (!supportsRunnerUp(q) || !excludedName || !topCandidates(ranked).some(x=>normalizeName(x.name)===normalizeName(excludedName))) return [];
  return topCandidates(ranked.filter(x=>normalizeName(x.name)!==normalizeName(excludedName)));
}
function ceremonyWinners(q, ranked) {
  if (q.kind==='special') return q.winners.map(name=>({name,count:null}));
  const tops=topCandidates(ranked);
  const saved=winnerOverrides.find(x=>x.question_id===q.id);
  if (!settings.voting_open && saved) {
    const eligible=saved.excluded_name ? runnerUpCandidates(q,ranked,saved.excluded_name) : (tops.length>1 ? tops : []);
    const chosen=eligible.find(x=>normalizeName(x.name)===normalizeName(saved.winner_name));
    if(chosen)return [chosen];
  }
  return tops;
}
function resetSpecialForm() {
  editingSpecialId=null;
  $('specialForm').reset();
  $('specialOrder').value=ceremonyItems().length+1;
  $('specialFormTitle').textContent='지정상 추가';
  $('cancelSpecialBtn').classList.add('hidden');
}
function editSpecial(s) {
  editingSpecialId=s.id;
  $('specialName').value=s.award_name;
  $('specialTitle').value=s.title;
  $('specialWinner1').value=s.winners[0] || '';
  $('specialWinner2').value=s.winners[1] || '';
  $('specialOrder').value=s.sort_order;
  $('specialFormTitle').textContent='지정상 수정';
  $('cancelSpecialBtn').classList.remove('hidden');
  $('specialFormTitle').scrollIntoView({block:'start'});
}
function renderSpecialAwards() {
  const list=$('specialList');
  const form=$('specialForm');
  form.querySelectorAll('input,button').forEach(x=>x.disabled=!ceremonyDataReady);
  list.replaceChildren();
  if (!ceremonyDataReady) {list.textContent='지정상 데이터를 불러오지 못했어요. 새로고침 후 다시 확인해주세요.';return;}
  if (!editingSpecialId && !$('specialOrder').value) $('specialOrder').value=ceremonyItems().length+1;
  const active=ceremonyItems();
  const items=[...active,...specialAwards.filter(x=>!x.is_active).map(x=>({...x,kind:'special'}))];
  for(const [i,q] of items.entries()){
    const row=document.createElement('div');
    row.className='special-list-row';
    const desc=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=(q.is_active ? (i+1)+'. ' : '숨김 · ')+q.award_name;
    const sub=document.createElement('p');
    sub.textContent=q.kind==='special' ? '지정상 · '+q.winners.join(' · ') : '투표상';
    desc.append(name,sub); row.append(desc);
    if(q.kind==='special'){
      const actions=document.createElement('div'); actions.className='item-actions';
      for(const [label,cls,fn] of [
        ['수정','ghost',()=>editSpecial(q)],
        [q.is_active?'숨기기':'표시','ghost',()=>changeSpecial(q,{is_active:!q.is_active})],
        ['삭제','danger',()=>{if(confirm('이 지정상만 삭제할까요? 기존 투표는 유지됩니다.'))changeSpecial(q,null);}]
      ]){
        const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;b.onclick=fn;actions.append(b);
      }row.append(actions);
    }
    list.append(row);
  }
}
async function changeSpecial(q, patch) {
  if(ceremonySaving || !ceremonyDataReady) return;
  ceremonySaving=true;
  try{
    const result=patch ? await sb.from('awards_special_awards').update({...patch,updated_at:new Date().toISOString()}).eq('id',q.id).select('id').single()
      : await sb.from('awards_special_awards').delete().eq('id',q.id).select('id').single();
    if(result.error)throw result.error;
    if(editingSpecialId===q.id)resetSpecialForm();
    await loadAdminData();showToast('지정상을 반영했어요.');
  }catch(e){console.error(e);showToast('지정상을 변경하지 못했어요.');}finally{ceremonySaving=false;}
}
async function saveSpecial(e) {
  e.preventDefault();
  if(!ceremonyDataReady || ceremonySaving)return;
  const award_name=$('specialName').value.trim(),title=$('specialTitle').value.trim();
  const sort_order=Number($('specialOrder').value);
  const raw=[$('specialWinner1').value.trim(),$('specialWinner2').value.trim()].filter(Boolean);
  const members=adminMembers.filter(x=>x.is_active);
  const winners=raw.map(x=>canonicalMemberName(x,members));
  if(!award_name || !title || !winners.length || winners.some(x=>!x))return showToast('상 이름, 설명, 등록된 회원 수상자를 입력해주세요.');
  if(new Set(winners.map(normalizeName)).size!==winners.length)return showToast('공동수상자는 서로 다른 사람을 선택해주세요.');
  if(!Number.isInteger(sort_order)||sort_order<1||sort_order>10000)return showToast('시상식 순서를 확인해주세요.');
  ceremonySaving=true;setBusy($('saveSpecialBtn'),true,'저장 중...','지정상 저장');
  try{
    const payload={award_name,title,winners,sort_order,updated_at:new Date().toISOString()};
    const result=editingSpecialId ? await sb.from('awards_special_awards').update(payload).eq('id',editingSpecialId).select('id').single()
      : await sb.from('awards_special_awards').insert(payload).select('id').single();
    if(result.error)throw result.error;
    resetSpecialForm();await loadAdminData();$('specialOrder').value=ceremonyItems().length+1;showToast('지정상을 저장했어요.');
  }catch(e){console.error(e);showToast('지정상을 저장하지 못했어요.');}finally{ceremonySaving=false;setBusy($('saveSpecialBtn'),false,'저장 중...','지정상 저장');}
}

function addRunnerUpControls(block,q,ranked) {
  const tops=topCandidates(ranked);
  const saved=winnerOverrides.find(x=>x.question_id===q.id);
  const panel=document.createElement('div');panel.className='tie-controls';
  const title=document.createElement('label');title.textContent='수상자 지정 (시상식용)';
  const excludeLabel=document.createElement('label');excludeLabel.textContent='수상 제외 후보 (운영진 등)';
  const exclude=document.createElement('select');exclude.className='input';exclude.setAttribute('aria-label',excludeLabel.textContent);exclude.style.gridColumn='1/-1';
  exclude.add(new Option('제외 없음',''));
  tops.forEach(t=>exclude.add(new Option(t.name+' · '+t.count+'표',t.name)));
  if(saved?.excluded_name){const t=tops.find(x=>normalizeName(x.name)===normalizeName(saved.excluded_name));if(t)exclude.value=t.name;}
  const winnerLabel=document.createElement('label');winnerLabel.textContent='시상식 수상자';
  const select=document.createElement('select');select.className='input';select.setAttribute('aria-label',winnerLabel.textContent);
  const button=document.createElement('button');button.type='button';button.className='primary small';button.textContent='저장';
  const help=document.createElement('p');help.className='sub-hint';
  function refresh(restore=false){
    const eligible=exclude.value?runnerUpCandidates(q,ranked,exclude.value):tops;
    select.replaceChildren();
    if(!exclude.value)select.add(new Option(tops.length>1?'공동 수상 (기본)':'득표 1위 (기본)',''));
    if(exclude.value||tops.length>1)eligible.forEach(t=>select.add(new Option(t.name+' · '+t.count+'표',t.name)));
    if(restore&&saved){const m=eligible.find(t=>normalizeName(t.name)===normalizeName(saved.winner_name));if(m&&Array.from(select.options).some(o=>o.value===m.name))select.value=m.name;}
    button.disabled=!select.options.length;
    help.textContent=exclude.value?'제외한 후보의 득표수는 그대로 보존됩니다. 나머지 후보 중 최다 득표자를 수상자로 지정할 수 있어요.':'실제 득표수와 순위는 유지됩니다. 제외 없음을 저장하면 원래 결과로 돌아갑니다.';
  }
  exclude.onchange=()=>refresh();
  refresh(true);
  button.onclick=async()=>{
    if(ceremonySaving)return;
    const excluded_name=exclude.value||null,winner_name=select.value;
    const eligible=excluded_name?runnerUpCandidates(q,ranked,excluded_name):tops;
    if(excluded_name&&!winner_name)return;
    if(winner_name&&!eligible.some(t=>t.name===winner_name))return;
    ceremonySaving=true;button.disabled=true;
    try{
      const r=winner_name?await sb.from('awards_winner_overrides').upsert({question_id:q.id,winner_name,excluded_name,updated_at:new Date().toISOString()},{onConflict:'question_id'}).select('question_id').single()
        :await sb.from('awards_winner_overrides').delete().eq('question_id',q.id);
      if(r.error)throw r.error;
      await loadAdminData();showToast(winner_name?'시상식 수상자를 지정했어요.':'원래 투표 결과로 되돌렸어요.');
    }catch(e){console.error(e);showToast('수상자 지정을 저장하지 못했어요.');}finally{ceremonySaving=false;button.disabled=false;}
  };
  panel.append(title,excludeLabel,exclude,winnerLabel,select,button,help);
  block.append(panel);
}

function addTieControls(block,q,ranked) {
  const tops=topCandidates(ranked);
  if(!ceremonyDataReady || settings.voting_open)return;
  if(supportsRunnerUp(q) && ranked.length>1){addRunnerUpControls(block,q,ranked);return;}
  if(tops.length<2)return;
  const panel=document.createElement('div');panel.className='tie-controls';
  const label=document.createElement('label');label.textContent='동률 수상자 지정 (시상식용)';
  const select=document.createElement('select');select.className='input';select.setAttribute('aria-label',label.textContent);
  select.add(new Option('공동 수상 (기본)',''));
  for(const t of tops)select.add(new Option(t.name+' · '+t.count+'표',t.name));
  const saved=winnerOverrides.find(x=>x.question_id===q.id);
  const match=saved && tops.find(t=>normalizeName(t.name)===normalizeName(saved.winner_name));
  select.value=match ? match.name : '';
  const button=document.createElement('button');button.type='button';button.className='primary small';button.textContent='저장';
  const help=document.createElement('p');help.className='sub-hint';help.textContent='실제 득표수는 유지됩니다. 저장하면 시상식에서 선택한 수상자만 공개합니다.';
  button.onclick=async()=>{
    if(ceremonySaving)return;
    const winner_name=select.value;
    if(winner_name && !tops.some(t=>t.name===winner_name))return;
    ceremonySaving=true;button.disabled=true;
    try{
      const r=winner_name ? await sb.from('awards_winner_overrides').upsert({question_id:q.id,winner_name,excluded_name:null,updated_at:new Date().toISOString()},{onConflict:'question_id'}).select('question_id').single()
        : await sb.from('awards_winner_overrides').delete().eq('question_id',q.id);
      if(r.error)throw r.error;
      await loadAdminData();showToast(winner_name?'시상식 수상자를 지정했어요.':'공동 수상으로 되돌렸어요.');
    }catch(e){console.error(e);showToast('수상자 지정을 저장하지 못했어요.');}finally{ceremonySaving=false;button.disabled=false;}
  };
  panel.append(label,select,button,help);block.append(panel);
}

function renderResults() {
  els.resultsList.innerHTML = '';
  if (!adminQuestions.length) {
    els.resultsList.innerHTML = '<div class="empty">등록된 질문이 없어요.</div>';
    return;
  }
  adminQuestions.forEach(q => {
    const responses = questionResponses(q.id);
    const sorted = rankedResponses(responses);
    const topCount = sorted[0]?.count || 0;
    const block = document.createElement('div');
    block.className = 'result-block';
    block.innerHTML = `
      <div class="result-title-row">
        <div><div class="result-award-name">${escapeHtml(q.award_name)}</div><h3>${escapeHtml(q.title)}</h3></div>
        <span>${responses.length}명 응답</span>
      </div>
      <div class="result-table">${sorted.length ? sorted.map(item => `<div class="result-row ${item.count === topCount ? 'winner' : ''}"><div class="result-name">${item.count === topCount ? '🏆 ' : ''}${escapeHtml(item.name)}</div><div class="result-count">${item.count}표</div></div>`).join('') : '<div class="empty">아직 응답이 없어요.</div>'}</div>
      ${responses.length ? `<details class="responses"><summary>개별 응답 보기</summary>${responses.map(r => `<div class="response-row"><span>${escapeHtml(r.voter)}</span><strong>${escapeHtml(r.answer)}</strong></div>`).join('')}</details>` : ''}`;
    addTieControls(block,q,sorted);
    els.resultsList.appendChild(block);
  });
}

function switchTab(tabId) {
  document.querySelectorAll('.tab').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabId));
  document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.toggle('hidden', panel.id !== tabId));
}

async function updateSetting(field, value, message) {
  const payload = { [field]: value, updated_at: new Date().toISOString() };
  const { error } = await sb.from('awards_settings').update(payload).eq('id', 1);
  if (error) { console.error(error); return showToast('설정을 변경하지 못했어요.'); }
  await loadAdminData();
  showToast(message);
}

async function resetVotes() {
  if (!confirm('지금까지의 투표 내역을 전부 삭제할까요? 이 작업은 되돌릴 수 없어요.')) return;
  const { error } = await sb.from('awards_submissions').delete().gte('created_at', '1970-01-01T00:00:00Z');
  if (error) { console.error(error); return showToast('투표 내역을 삭제하지 못했어요.'); }
  await loadAdminData();
  showToast('투표 내역을 모두 삭제했어요.');
}

async function resetAll() {
  if (!confirm('질문, 설정, 투표를 모두 기본 상태로 되돌릴까요? 회원 명단은 유지됩니다. 이 작업은 되돌릴 수 없어요.')) return;
  const subDel = await sb.from('awards_submissions').delete().gte('created_at', '1970-01-01T00:00:00Z');
  if (subDel.error) { console.error(subDel.error); return showToast('초기화 중 오류가 발생했어요.'); }
  const qDel = await sb.from('awards_questions').delete().gte('created_at', '1970-01-01T00:00:00Z');
  if (qDel.error) { console.error(qDel.error); return showToast('초기화 중 오류가 발생했어요.'); }
  const qIns = await sb.from('awards_questions').insert(DEFAULT_QUESTIONS);
  if (qIns.error) { console.error(qIns.error); return showToast('기본 질문을 복원하지 못했어요.'); }
  const sUpd = await sb.from('awards_settings').update({ voting_open: true, allow_repeat_nominee: true, updated_at: new Date().toISOString() }).eq('id', 1);
  if (sUpd.error) { console.error(sUpd.error); return showToast('설정 초기화에 실패했어요.'); }
  await loadAdminData();
  showToast('질문, 설정, 투표를 기본 상태로 초기화했어요.');
}

// Insert a presentation-only transition; keep configured award order and counts.
function ceremonySlides(items = ceremonyItems()) {
  const slides = [];
  const hasVote = items.some(q => q.kind === 'vote');
  let inserted = false;
  items.forEach((q, awardIndex) => {
    if (hasVote && q.kind === 'special' && !inserted) {
      slides.push({ kind: 'specialIntro' });
      inserted = true;
    }
    slides.push({ kind: 'award', award: q, awardIndex });
  });
  return slides;
}
// Keep the winner slot the same size before and after reveal.
function fitCeremonyWinner() {
  const slot = els.ceremonyWinner;
  const name = $('ceremonyWinnerText');
  if (!name || !slot.clientWidth || !slot.clientHeight) return;
  name.style.fontSize = '';
  const max = Math.floor(parseFloat(getComputedStyle(slot).fontSize));
  if (!Number.isFinite(max)) return;
  const fits = () => name.scrollHeight <= slot.clientHeight && name.scrollWidth <= slot.clientWidth && slot.scrollHeight <= slot.clientHeight && slot.scrollWidth <= slot.clientWidth;
  if (fits()) return;
  let low = 12, high = Math.max(12, max), best = 12;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    name.style.fontSize = mid + 'px';
    if (fits()) {best = mid;low = mid + 1;}
    else high = mid - 1;
  }
  name.style.fontSize = best + 'px';
}
function setCeremonyWinner(value) {
  $('ceremonyWinnerText').textContent = value;
  fitCeremonyWinner();
}
function renderCeremony() {
  $('ceremonySpecialIntro').classList.add('hidden');
  els.nextAwardBtn.classList.remove('hidden');
  if (ceremonyIntroMode) {
    els.ceremonyIntro.classList.remove('hidden');
    els.ceremonyAwardContent.classList.add('hidden');
    els.ceremonyNav.classList.add('hidden');
    els.ceremonyProgress.textContent = '';
    return;
  }

  els.ceremonyIntro.classList.add('hidden');
  els.ceremonyAwardContent.classList.remove('hidden');
  els.ceremonyNav.classList.remove('hidden');

  const questions = ceremonyItems();
  const slides = ceremonySlides(questions);
  if (!slides.length) {
    els.ceremonyProgress.textContent = '0 / 0';
    els.ceremonyAwardName.textContent = '등록된 상이 없어요';
    els.ceremonyQuestion.textContent = '관리자 페이지에서 시상 항목을 추가해주세요.';
    setCeremonyWinner('—');
    els.ceremonyVotes.textContent = '';
    els.revealWinnerBtn.disabled = true;
    els.prevAwardBtn.disabled = true;
    els.nextAwardBtn.disabled = true;
    return;
  }
  ceremonyIndex = Math.max(0, Math.min(ceremonyIndex, slides.length - 1));
  const slide = slides[ceremonyIndex];
  if (slide.kind === 'specialIntro') {
    els.ceremonyAwardContent.classList.add('hidden');
    $('ceremonySpecialIntro').classList.remove('hidden');
    els.ceremonyProgress.textContent = '특별상';
    els.prevAwardBtn.disabled = ceremonyIndex === 0;
    els.nextAwardBtn.classList.add('hidden');
    els.revealWinnerBtn.disabled = true;
    return;
  }
  const q = slide.award;
  const ranked = q.kind==='special' ? [] : rankedResponses(questionResponses(q.id));
  const topCount = ranked[0]?.count || 0;
  const winners = ceremonyWinners(q,ranked);

  els.ceremonyProgress.textContent = `${slide.awardIndex + 1} / ${questions.length}`;
  els.ceremonyAwardName.textContent = q.award_name;
  els.ceremonyQuestion.textContent = q.title;
  els.prevAwardBtn.disabled = ceremonyIndex === 0;
  els.nextAwardBtn.disabled = ceremonyIndex === slides.length - 1;
  els.revealWinnerBtn.disabled = false;

  if (!ceremonyRevealed) {
    els.winnerBox.classList.add('locked');
    setCeremonyWinner('?');
    els.ceremonyVotes.textContent = '결과를 공개해주세요';
    els.revealWinnerBtn.textContent = '✨ 수상자 공개';
    return;
  }
  els.winnerBox.classList.remove('locked');
  if (!winners.length) {
    setCeremonyWinner('아직 투표 없음');
    els.ceremonyVotes.textContent = '응답이 들어오면 여기서 공개돼요';
  } else {
    setCeremonyWinner(winners.map(w => w.name).join(' · '));
    els.ceremonyVotes.textContent = q.kind==='special' ? (winners.length>1?'특별상 · 공동 수상':'특별상') : (winners.length > 1 ? `공동 수상 · ${winners[0].count}표` : `${winners[0].count}표`);
  }
  els.revealWinnerBtn.textContent = '🎉 공개 완료';
}
function moveCeremony(dir) {
  const slides = ceremonySlides();
  ceremonyIndex = Math.max(0, Math.min(ceremonyIndex + dir, slides.length - 1));
  ceremonyRevealed = false;
  renderCeremony();
}

async function route() {
  const myToken = ++routeToken;
  const hash = location.hash;
  if (hash === '#admin' || hash === '#ceremony') {
    if (!requireConfigured()) {
      showOnly(els.adminLoginView);
      return;
    }
    const ok = await getAdminSession();
    if (myToken !== routeToken) return;
    if (!ok) {
      showOnly(els.adminLoginView);
      setTimeout(() => els.adminPin.focus(), 50);
      return;
    }
    const loaded = await loadAdminData();
    if (!loaded || myToken !== routeToken) return;
    if (hash === '#ceremony') {
      if (!ceremonyDataReady) {showToast('시상식 데이터를 불러오지 못했어요.');showOnly(els.adminView);return;}
      showOnly(els.ceremonyView);
      renderCeremony();
    } else {
      showOnly(els.adminView);
    }
    return;
  }
  showOnly(els.voteView);
  await loadPublicData();
}

$('specialForm').addEventListener('submit',saveSpecial);
$('cancelSpecialBtn').onclick=resetSpecialForm;
bindMemberAutocomplete($('specialWinner1'),()=>adminMembers.filter(x=>x.is_active));
bindMemberAutocomplete($('specialWinner2'),()=>adminMembers.filter(x=>x.is_active));
els.submitBtn.onclick = submitVote;
els.adminEntry.onclick = () => goTo('admin');
els.backToVoteBtn.onclick = () => goTo('');
els.goVoteBtn.onclick = () => goTo('');
els.loginBtn.onclick = login;
els.adminPin.addEventListener('input', e => e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4));
els.adminPin.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
els.logoutBtn.onclick = async () => { if (sb) await sb.auth.signOut(); goTo(''); showToast('로그아웃했어요.'); };
els.addQuestionBtn.onclick = addQuestion;
els.newQuestion.addEventListener('keydown', e => { if (e.key === 'Enter') addQuestion(); });
els.newAwardName.addEventListener('keydown', e => { if (e.key === 'Enter') els.newQuestion.focus(); });
if (els.syncMembersBtn) els.syncMembersBtn.onclick = () => syncMembersFromDott({ silent: false, reload: true });
els.toggleVotingBtn.onclick = () => updateSetting('voting_open', !settings.voting_open, settings.voting_open ? '투표를 마감했어요.' : '투표를 다시 열었어요.');
els.toggleRepeatBtn.onclick = () => updateSetting('allow_repeat_nominee', !settings.allow_repeat_nominee, settings.allow_repeat_nominee ? '한 사람 몰아주기를 금지했어요.' : '한 사람 몰아주기를 허용했어요.');
els.resetVotesBtn.onclick = resetVotes;
els.resetAllBtn.onclick = resetAll;
els.ceremonyBtn.onclick = async () => { ceremonyIndex = 0; ceremonyRevealed = false; ceremonyIntroMode = true; goTo('ceremony'); };
els.ceremonyBackBtn.onclick = () => goTo('admin');
els.startCeremonyBtn.onclick = () => { ceremonyIntroMode = false; ceremonyIndex = 0; ceremonyRevealed = false; renderCeremony(); };
$('startSpecialCeremonyBtn').onclick = () => moveCeremony(1);
els.revealWinnerBtn.onclick = () => { ceremonyRevealed = true; renderCeremony(); };
els.prevAwardBtn.onclick = () => moveCeremony(-1);
els.nextAwardBtn.onclick = () => moveCeremony(1);
document.querySelectorAll('.tab').forEach(btn => btn.onclick = () => switchTab(btn.dataset.tab));
document.addEventListener('click', e => { if (!e.target.closest('.autocomplete-wrap')) closeAutocompleteMenus(); });
window.addEventListener('resize', fitCeremonyWinner);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(fitCeremonyWinner).observe(els.ceremonyWinner);
}
if (document.fonts?.ready) document.fonts.ready.then(fitCeremonyWinner);
window.addEventListener('hashchange', route);
route();
