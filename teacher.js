import { World, temper, TEMPER_COLOR, TEMPER_NAME } from '/world.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LET = ['A', 'B', 'C', 'D'];
const SHAPE = ['▲', '◆', '●', '■'];
const OCOL = ['#e21b3c', '#1368ce', '#d89e00', '#26890c'];
const DICH = [['E', 'I', '외향', '내향'], ['S', 'N', '감각', '직관'], ['T', 'F', '사고', '감정'], ['J', 'P', '판단', '인식']];
const LNAME = { E: '외향', I: '내향', S: '감각', N: '직관', T: '사고', F: '감정', J: '판단', P: '인식' };

const key = new URLSearchParams(location.search).get('key') || localStorage.getItem('mbtiTeacherKey') || '';
if (key) localStorage.setItem('mbtiTeacherKey', key);

let Q = [];            // 문제 목록
let S = null;          // 서버 상태
let urls = [];
let faces = {};        // num -> {png,bg}
let chosenUrl = localStorage.getItem('mbtiChosenUrl') || '';
let insightsOpen = false;
let recTab = 'rounds';
let lastPhase = null, lastRoundId = null;

const world = new World($('#stage'), $('#labels'));
window.__world = world; // 디버그용
world.onResize =() => { if (S && S.phase === 'reveal') requestAnimationFrame(arrangeReveal); };

const socket = io({ auth: { role: 'teacher', key } });
socket.on('denied', () => $('#denied').classList.add('show'));
let downTimer = null;
socket.on('connect', () => { clearTimeout(downTimer); $('#serverDown').classList.remove('show'); $('#countChip .dot').classList.add('on'); });
socket.on('disconnect', () => {
  $('#countChip .dot').classList.remove('on');
  downTimer = setTimeout(() => $('#serverDown').classList.add('show'), 2500);
});
socket.on('connect_error', () => { clearTimeout(downTimer); downTimer = setTimeout(() => $('#serverDown').classList.add('show'), 1500); });
// 서버가 다시 켜지면(새 수업) 이전 화면 흔적을 모두 지움
socket.on('init', () => { faces = {}; world.clear(); lastPhase = null; lastRoundId = null; insightsOpen = false; });

socket.on('init', d => {
  Q = d.questions; urls = d.urls; faces = d.faces || {};
  Object.entries(faces).forEach(([n, f]) => world.setFace(+n, f.png, f.bg));
  renderUrls();
});
socket.on('face', f => {
  faces[f.num] = { png: f.png, bg: f.bg };
  world.setFace(f.num, f.png, f.bg);
  const s = S && S.students.find(x => x.num === f.num);
  if (s) toast(`🎨 ${s.num}번 ${s.name} 캐릭터 완성!`, f.num);
});
socket.on('joined', ({ num, isNew }) => {
  setTimeout(() => {
    const s = S && S.students.find(x => x.num === num);
    if (s && isNew) toast(`🎉 ${s.num}번 ${s.name} (${s.mbti}) 입장!`, num);
  }, 50);
});
socket.on('removed', num => { delete faces[num]; world.remove(num); });
socket.on('reset', () => { faces = {}; world.clear(); });
socket.on('sync', d => {
  S = d;
  syncWorld();
  render();
});

// ---------------- 공통 ----------------
function faceStyle(num) {
  const f = faces[num];
  const s = S && S.students.find(x => x.num === num);
  return f ? `background-image:url(${f.png})` : `background-color:${(s && s.faceBg) || '#ffe3c8'}`;
}
function toast(msg, num) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = (num ? `<div class="fc" style="${faceStyle(num)}"></div>` : '') + esc(msg);
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.transition = '.4s'; t.style.opacity = 0; }, 3200);
  setTimeout(() => t.remove(), 3700);
  while ($('#toasts').children.length > 5) $('#toasts').firstChild.remove();
}
function openModal(id) { $('#' + id).classList.add('open'); if (id === 'rosterModal') renderRoster(); if (id === 'settingsModal') fillSettings(); if (id === 'pickerModal') renderPicker(); }
function closeModals() { $$('.modal').forEach(m => m.classList.remove('open')); }
$$('[data-open]').forEach(b => b.onclick = () => openModal(b.dataset.open));
$$('[data-close]').forEach(b => b.onclick = closeModals);
$$('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeModals(); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModals(); });

const studentsSorted = () => (S ? [...S.students].sort((a, b) => a.num - b.num) : []);
const curRound = () => S && S.rounds.find(r => r.id === S.currentRoundId);
const stu = num => S.students.find(s => s.num === +num);

function syncWorld() {
  const nums = new Set(S.students.map(s => s.num));
  S.students.forEach(s => {
    const isNew = !world.chars.has(s.num);
    world.upsert(s);
    if (isNew && faces[s.num]) world.setFace(s.num, faces[s.num].png, faces[s.num].bg);
  });
  [...world.chars.keys()].forEach(n => { if (!nums.has(n)) world.remove(n); });
}

// ---------------- 주소 / QR ----------------
function studentUrl() {
  if (S && S.publicUrl) return S.publicUrl;
  if (location.protocol === 'https:') return location.origin + '/'; // 인터넷에 배포된 경우
  if (chosenUrl && urls.some(u => u.url === chosenUrl)) return chosenUrl;
  return urls[0] ? urls[0].url : location.origin + '/';
}
function renderUrls() {
  const sel = $('#urlSelect');
  const list = [...urls];
  if (S && S.publicUrl) list.unshift({ name: '외부 접속 주소', url: S.publicUrl });
  sel.innerHTML = list.map(u => `<option value="${esc(u.url)}">${esc(u.url)} (${esc(u.name)})</option>`).join('');
  sel.value = studentUrl();
  const u = studentUrl();
  const src = '/qr.svg?text=' + encodeURIComponent(u);
  if ($('#qrSmall').dataset.u !== u) {
    $('#qrSmall').src = src; $('#qrBig').src = src; $('#qrSmall').dataset.u = u;
  }
  $('#urlSmall').textContent = u.replace(/^https?:\/\//, '');
  $('#urlBig').textContent = u.replace(/^https?:\/\//, '');
}
$('#urlSelect').onchange = e => { chosenUrl = e.target.value; localStorage.setItem('mbtiChosenUrl', chosenUrl); renderUrls(); };
$('#qrCard').onclick = () => openModal('qrModal');

// ---------------- 렌더 ----------------
function render() {
  const ph = S.phase;
  document.body.className = ph;
  $$('.layer').forEach(l => l.classList.remove('active'));
  const map = { lobby: '#lobbyUI', question: '#questionUI', reveal: '#revealUI', records: '#recordsUI' };
  $(map[ph]).classList.add('active');
  $('#phaseChip').textContent = { lobby: '🏞️ 광장', question: '🎮 게임 중', reveal: '📊 결과', records: '📚 기록' }[ph];
  const online = S.students.filter(s => s.online).length;
  $('#countChip').innerHTML = `<span class="dot ${socket.connected ? 'on' : ''}"></span> 접속 ${online} / ${S.expected}`;
  $('#roundChip').textContent = `게임 ${S.rounds.length}회`;
  renderUrls();

  const changed = ph !== lastPhase || S.currentRoundId !== lastRoundId;
  if (ph === 'lobby' || ph === 'question' || ph === 'records') { if (world.mode !== 'roam') world.setRoam(); }
  if (ph === 'lobby') renderLobby();
  if (ph === 'question') renderQuestion(changed);
  if (ph === 'reveal') {
    if (changed) insightsOpen = S.insightsShown;
    renderReveal(changed);
  }
  if (ph === 'records') renderRecords();
  if ($('#rosterModal').classList.contains('open')) renderRoster();
  lastPhase = ph; lastRoundId = S.currentRoundId;
}

function renderLobby() {
  const n = S.students.length, on = S.students.filter(s => s.online).length;
  const drawn = S.students.filter(s => s.hasFace).length;
  $('#joinBar').style.width = Math.min(100, (n / S.expected) * 100) + '%';
  $('#joinText').innerHTML = n >= S.expected
    ? `🎉 ${S.expected}명 모두 입장 완료! (캐릭터 완성 ${drawn}명)`
    : `입장 <b>${n}</b> / ${S.expected}명 · 캐릭터 완성 ${drawn}명${on < n ? ` · 연결 끊김 ${n - on}명` : ''}`;
  $('#welcome').classList.toggle('mini', n >= 6);
}

$('#startGame').onclick = () => openModal('pickerModal');
function renderPicker() {
  const played = new Set(S.rounds.map(r => r.qid));
  const next = Q.find(q => !played.has(q.id));
  $('#picker').innerHTML = Q.map((q, i) => `
    <button class="pk ${played.has(q.id) ? 'done' : ''} ${next && next.id === q.id ? 'next' : ''}" data-q="${q.id}">
      <div class="em">${q.emoji}</div>
      <div class="rl">${i + 1}. ${esc(q.role)}</div>
      <div class="tt">${esc(q.title)}</div>
      <div class="sc">${esc(q.scenario)}</div>
    </button>`).join('');
  $$('#picker .pk').forEach(b => b.onclick = () => {
    if (b.classList.contains('done') && !confirm('이미 진행한 문제예요. 한 번 더 할까요?')) return;
    closeModals(); socket.emit('teacher:start', b.dataset.q);
  });
}

// ---------- 문제 ----------
function renderQuestion(changed) {
  const r = curRound(); if (!r) return;
  const no = S.rounds.indexOf(r) + 1;
  if (changed) {
    $('#qNo').textContent = `${r.q.emoji} ${no}번째 밸런스 게임 · ${r.q.role}`;
    $('#qTitle').textContent = r.q.title;
    $('#qScenario').textContent = r.q.scenario;
    $('#qOpts').innerHTML = r.q.options.map((o, i) => `
      <div class="q-opt o${i}" style="animation-delay:${0.1 + i * 0.1}s">
        <div class="shape">${SHAPE[i]}<small>${LET[i]}</small></div>
        <div class="em">${o.emoji}</div>
        <div class="txt">${esc(o.text)}</div>
      </div>`).join('');
  }
  const participants = studentsSorted().filter(s => s.online || r.answers[s.num] !== undefined);
  const answered = participants.filter(s => r.answers[s.num] !== undefined).length;
  $('#ansCount').textContent = answered;
  $('#ansTotal').textContent = participants.length;
  $('#ansBar').style.width = participants.length ? (answered / participants.length * 100) + '%' : '0';
  $('#ansFaces').innerHTML = studentsSorted().map(s => `
    <div class="face-chip ${r.answers[s.num] !== undefined ? 'done' : ''} ${s.online ? '' : 'offline'}" style="${faceStyle(s.num)}" title="${s.num}번 ${esc(s.name)}"><em>${s.num}</em></div>`).join('');
  $('#revealBtn').classList.toggle('pulse', participants.length > 0 && answered >= participants.length);
}
$('#revealBtn').onclick = () => socket.emit('teacher:reveal');
$('#cancelRound').onclick = () => { if (confirm('이번 문제를 취소하고 광장으로 돌아갈까요? (응답은 저장되지 않아요)')) socket.emit('teacher:cancelRound'); };

// ---------- 결과 ----------
function leanOf(nums) {
  const ms = nums.map(n => stu(n)).filter(Boolean).map(s => s.mbti);
  if (ms.length < 2) return [];
  const out = [];
  DICH.forEach(([a, b], i) => {
    const ca = ms.filter(m => m[i] === a).length, share = ca / ms.length;
    if (share >= 0.6) out.push([a, Math.round(share * 100)]);
    else if (share <= 0.4) out.push([b, Math.round((1 - share) * 100)]);
  });
  return out.sort((x, y) => y[1] - x[1]);
}
function groupsOf(r) {
  const g = r.q.options.map(() => []);
  Object.entries(r.answers).forEach(([n, i]) => { if (stu(n)) g[i].push(+n); });
  g.forEach(a => a.sort((x, y) => x - y));
  return g;
}
function renderReveal(changed) {
  const r = curRound(); if (!r) return;
  const no = S.rounds.indexOf(r) + 1;
  const groups = groupsOf(r);
  const total = groups.reduce((a, g) => a + g.length, 0) || 1;
  const max = Math.max(...groups.map(g => g.length));
  const n = r.q.options.length;
  $('#rNo').textContent = `${r.q.emoji} ${no}번째 · ${r.q.role} ·`;
  $('#rTitle').textContent = r.q.title;
  const cols = `repeat(${n}, 1fr)`;
  $('#rCols').style.gridTemplateColumns = cols;
  $('#rInsights').style.gridTemplateColumns = cols;
  $('#rCols').innerHTML = r.q.options.map((o, i) => {
    const lean = leanOf(groups[i]);
    return `<div class="r-col o${i} ${groups[i].length === max && max > 0 ? 'top1' : ''}" style="animation-delay:${i * 0.08}s">
      <div class="top"><div class="badge">${SHAPE[i]}</div><div class="t">${LET[i]}. ${o.emoji} ${esc(o.text)}</div></div>
      <div class="cnt"><b>${groups[i].length}명</b><div class="bar"><i style="width:${groups[i].length / total * 100}%"></i></div>${Math.round(groups[i].length / total * 100)}%</div>
      <div class="lean">${lean.length ? lean.slice(0, 3).map(([l, p]) => `<span>${l}(${LNAME[l]}) ${p}%</span>`).join('') : `<span>${groups[i].length ? '성향이 골고루 섞였어요' : '아무도 고르지 않았어요'}</span>`}</div>
    </div>`;
  }).join('');
  $('#rTalk').textContent = '🗣️ 함께 이야기해요 · ' + (r.q.talk || '');
  $('#rInsights').innerHTML = r.q.options.map((o, i) => {
    const g = groups[i];
    const match = g.filter(num => { const s = stu(num); return s && o.tags.every(t => s.mbti.includes(t)); }).length;
    return `<div class="ins" style="border-top-color:${OCOL[i]}">
      <h4>${LET[i]}를 고른 친구는… <span class="tags">${o.tags.map(t => `<span>${t} ${LNAME[t]}</span>`).join('')}</span></h4>
      <div class="tr">${esc(o.trait)}</div>
      <div class="jobs">💼 ${o.jobs.map(j => `<span>${esc(j)}</span>`).join('')}</div>
      <div class="match">${g.length ? `🎯 관련 지표(${o.tags.join('·')})가 MBTI와 일치한 친구: ${match} / ${g.length}명` : ''}</div>
    </div>`;
  }).join('');
  $('#rDrawer').classList.toggle('open', insightsOpen);
  $('#toggleInsight').textContent = insightsOpen ? '🙈 시사점 접기' : '💡 진로 시사점 보기';
  if (changed) setTimeout(arrangeReveal, 60); else requestAnimationFrame(arrangeReveal);
}
function arrangeReveal() {
  const r = curRound(); if (!r || S.phase !== 'reveal') return;
  const groups = groupsOf(r);
  const cols = $$('#rCols .r-col');
  if (!cols.length) return;
  const headBottom = Math.max(...cols.map(c => c.getBoundingClientRect().bottom));
  const drawer = $('#rDrawer');
  const bottomLimit = insightsOpen ? drawer.getBoundingClientRect().top - 8 : $('.r-actions').getBoundingClientRect().top - 12;
  world.arrange(groups.map((nums, i) => {
    const cr = cols[i].getBoundingClientRect();
    return { nums, rect: { left: cr.left + 30, right: cr.right - 30, top: headBottom + 80, bottom: bottomLimit - 10 } };
  }));
}
$('#toggleInsight').onclick = () => {
  insightsOpen = !insightsOpen;
  socket.emit('teacher:insights', insightsOpen);
  renderReveal(false);
};
$('#toLobby').onclick = () => socket.emit('teacher:lobby');
$('#nextQ').onclick = () => openModal('pickerModal');

// ---------- 기록 ----------
$('#toRecords').onclick = () => socket.emit('teacher:records');
$('#recClose').onclick = () => socket.emit('teacher:lobby');
$$('#recTabs .tab').forEach(t => t.onclick = () => { recTab = t.dataset.tab; $$('#recTabs .tab').forEach(x => x.classList.toggle('sel', x === t)); renderRecords(); });

function kidChip(num, tags) {
  const s = stu(num); if (!s) return '';
  const m = tags && tags.every(t => s.mbti.includes(t));
  return `<span class="kid ${m ? 'match' : ''}"><span class="fc" style="${faceStyle(num)}"></span>${s.num}. ${esc(s.name)} <span class="mb" style="background:${TEMPER_COLOR[temper(s.mbti)]}">${s.mbti}</span></span>`;
}
function fmtTime(iso) { if (!iso) return ''; const d = new Date(iso); return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }); }

function renderRecords() {
  const d = new Date(S.startedAt);
  $('#recMeta').textContent = `${d.toLocaleDateString('ko-KR')} · 참여 학생 ${S.students.length}명 · 밸런스 게임 ${S.rounds.length}회`;
  const body = $('#recBody');
  if (recTab === 'rounds') {
    if (!S.rounds.length) { body.innerHTML = '<div class="empty">아직 진행한 밸런스 게임이 없어요.</div>'; return; }
    body.innerHTML = S.rounds.map((r, idx) => {
      const groups = groupsOf(r);
      const total = groups.reduce((a, g) => a + g.length, 0);
      return `<div class="rec-round">
        <div class="rr-head">
          <div><h3>${idx + 1}. ${r.q.emoji} ${esc(r.q.title)} <small style="color:#6c4cf1;font-size:14px">${esc(r.q.role)}</small></h3>
          <p>${esc(r.q.scenario)}</p><p>⏱ ${fmtTime(r.startedAt)} · 응답 ${total}명</p></div>
          <div class="tools"><button data-show="${r.id}">🎬 3D로 다시 보기</button><button data-del="${r.id}">🗑️</button></div>
        </div>
        ${r.q.options.map((o, i) => `<div class="rr-opt">
          <div class="rr-label"><div class="lt" style="background:${OCOL[i]}">${LET[i]}</div>
            <div class="tx">${o.emoji} ${esc(o.text)}<small>${groups[i].length}명 · ${o.tags.join('·')} · ${o.jobs.slice(0, 3).map(esc).join(', ')}</small></div></div>
          <div class="kids">${groups[i].map(n => kidChip(n, o.tags)).join('') || '<span class="small">-</span>'}</div>
        </div>`).join('')}
      </div>`;
    }).join('') + '<p class="small">⭐ 노란 테두리 = 선택지의 관련 지표와 본인 MBTI가 일치한 학생</p>';
    $$('[data-show]').forEach(b => b.onclick = () => socket.emit('teacher:showRound', b.dataset.show));
    $$('[data-del]').forEach(b => b.onclick = () => { if (confirm('이 문제 기록을 삭제할까요?')) socket.emit('teacher:deleteRound', b.dataset.del); });
  } else if (recTab === 'students') {
    const ss = studentsSorted();
    if (!ss.length) { body.innerHTML = '<div class="empty">아직 접속한 학생이 없어요.</div>'; return; }
    body.innerHTML = `<div style="overflow:auto"><table class="st"><thead><tr><th>번호</th><th>캐릭터</th><th>이름</th><th>MBTI</th>
      ${S.rounds.map((r, i) => `<th title="${esc(r.q.title)}">${i + 1}. ${r.q.emoji}<br><small>${esc(r.q.role)}</small></th>`).join('')}
      <th>지표 일치</th><th>추천 직업 키워드</th></tr></thead><tbody>
      ${ss.map(s => {
        let m = 0, c = 0; const jobs = {};
        const cells = S.rounds.map(r => {
          const a = r.answers[s.num];
          if (a === undefined) return '<td>-</td>';
          const o = r.q.options[a]; c++;
          if (o.tags.every(t => s.mbti.includes(t))) m++;
          o.jobs.forEach(j => jobs[j] = (jobs[j] || 0) + 1);
          return `<td><span class="ans" style="background:${OCOL[a]}" title="${esc(o.text)}">${LET[a]}</span></td>`;
        }).join('');
        const topJobs = Object.entries(jobs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
        return `<tr><td>${s.num}</td><td><span class="fc" style="${faceStyle(s.num)}"></span></td><td class="nm">${esc(s.name)}</td>
          <td><span class="ans" style="background:${TEMPER_COLOR[temper(s.mbti)]}">${s.mbti}</span></td>${cells}
          <td>${c ? `${m}/${c}` : '-'}</td><td style="text-align:left;font-size:13px">${topJobs.map(esc).join(', ')}</td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="small">‘지표 일치’ = 고른 선택지의 관련 지표가 본인 MBTI와 같았던 횟수. 낮다고 이상한 게 아니라, 상황에 따라 다르게 행동하는 유연함일 수 있어요!</p>`;
  } else {
    const ss = studentsSorted();
    const types = [];
    ['NT', 'NF', 'SJ', 'SP'].forEach(() => {});
    const order = ['INTJ', 'INTP', 'ENTJ', 'ENTP', 'INFJ', 'INFP', 'ENFJ', 'ENFP', 'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ', 'ISTP', 'ISFP', 'ESTP', 'ESFP'];
    order.forEach(t => types.push([t, ss.filter(s => s.mbti === t)]));
    body.innerHTML = `<div class="dich">${DICH.map(([a, b, na, nb], i) => {
      const ca = ss.filter(s => s.mbti[i] === a).length, cb = ss.length - ca, tot = ss.length || 1;
      return `<div class="dbar"><div class="lb"><span>${a} ${na} ${ca}명</span><span>${cb}명 ${nb} ${b}</span></div>
        <div class="bb"><i style="width:${ca / tot * 100}%;background:#6c4cf1">${ca ? Math.round(ca / tot * 100) + '%' : ''}</i><i style="width:${cb / tot * 100}%;background:#ff7a59">${cb ? Math.round(cb / tot * 100) + '%' : ''}</i></div></div>`;
    }).join('')}</div>
    <div class="class-grid">${types.map(([t, list]) => `<div class="type-cell" style="border-top-color:${TEMPER_COLOR[temper(t)]}">
      <h4>${t}<small>${TEMPER_NAME[temper(t)]} · ${list.length}명</small></h4>
      <div class="names">${list.map(s => `${s.num}.${esc(s.name)}`).join(', ') || '<span class="small">-</span>'}</div></div>`).join('')}</div>`;
  }
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const stamp = () => { const d = new Date(S.startedAt); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
$('#expCsv').onclick = () => {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [];
  lines.push(['[학생별 기록]'].map(q).join(','));
  lines.push(['번호', '이름', 'MBTI', ...S.rounds.map((r, i) => `${i + 1}. ${r.q.title}`)].map(q).join(','));
  studentsSorted().forEach(s => lines.push([s.num, s.name, s.mbti, ...S.rounds.map(r => { const a = r.answers[s.num]; return a === undefined ? '' : `${LET[a]}. ${r.q.options[a].text}`; })].map(q).join(',')));
  lines.push('');
  lines.push(['[문제별 기록]'].map(q).join(','));
  lines.push(['순서', '역할', '문제', '상황', '선택지', '내용', '관련 지표', '어울리는 직업', '인원', '선택한 학생(MBTI)'].map(q).join(','));
  S.rounds.forEach((r, idx) => {
    const g = groupsOf(r);
    r.q.options.forEach((o, i) => lines.push([idx + 1, r.q.role, r.q.title, r.q.scenario, LET[i], o.text, o.tags.join(''), o.jobs.join(', '), g[i].length, g[i].map(n => { const s = stu(n); return `${s.num}.${s.name}(${s.mbti})`; }).join(' / ')].map(q).join(',')));
  });
  download(`MBTI진로게임_${stamp()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
};
$('#expJson').onclick = () => download(`MBTI진로게임_${stamp()}.json`, JSON.stringify({ ...S, faces: undefined }, null, 2), 'application/json');

// ---------- 명단 / 설정 ----------
function renderRoster() {
  const ss = studentsSorted();
  $('#roster').innerHTML = ss.length ? ss.map(s => `<div class="rs ${s.online ? '' : 'off'}">
      <div class="fc" style="${faceStyle(s.num)}"></div>
      <div class="nm">${s.num}. ${esc(s.name)}<small>${s.mbti} · ${s.online ? '🟢 접속 중' : '⚪ 연결 끊김'}${s.hasFace ? '' : ' · 그리는 중'}</small></div>
      <button data-kick="${s.num}">내보내기</button></div>`).join('')
    : '<div class="empty" style="grid-column:1/-1">아직 아무도 접속하지 않았어요.</div>';
  $$('[data-kick]').forEach(b => b.onclick = () => {
    const s = stu(b.dataset.kick);
    if (confirm(`${s.num}번 ${s.name} 학생을 내보낼까요? (응답 기록도 삭제돼요)`)) socket.emit('teacher:kick', s.num);
  });
}
function fillSettings() {
  $('#expectedInput').value = S.expected;
  $('#publicUrlInput').value = S.publicUrl || '';
  $('#teacherLink').textContent = `${studentUrl().replace(/\/$/, '')}/teacher?key=${key}`;
}
$('#saveSettings').onclick = () => {
  socket.emit('teacher:setExpected', $('#expectedInput').value);
  let u = $('#publicUrlInput').value.trim();
  if (u && !/^https?:\/\//.test(u)) u = 'https://' + u;
  if (u && !u.endsWith('/')) u += '/';
  socket.emit('teacher:setPublicUrl', u);
  closeModals(); toast('설정을 저장했어요.');
};
$('#restartBtn').onclick = () => {
  if (confirm('처음부터 다시 시작할까요?\n지금까지의 기록은 data/archive 폴더에 보관되고, 학생들은 QR로 다시 입장해야 해요.')) socket.emit('teacher:reset');
};
$('#resetAll').onclick = () => {
  if (confirm('새 수업을 시작할까요?\n지금까지의 기록은 data/archive 폴더에 자동 보관되고, 학생들은 다시 입장해야 해요.')) { socket.emit('teacher:reset'); closeModals(); }
};
