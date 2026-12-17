// MBTI 진로 밸런스 게임 - 교실용 실시간 서버
// 실행: node server.js  (또는 start.bat 더블클릭)
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { exec } = require('child_process');
const QUESTIONS = require('./questions');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ARCHIVE_DIR = path.join(DATA_DIR, 'archive');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const KEY_FILE = path.join(DATA_DIR, 'teacher-key.txt');
fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

// ---------- 교사 키 (학생이 교사 화면을 조작하지 못하도록) ----------
// 인터넷 배포(Render 등)일 때: 공개 주소와 교사 비밀번호를 환경변수에서 읽음
const CLOUD_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/?$/, '/').replace(/^\/$/, '');
const IS_CLOUD = !!CLOUD_URL;
let TEACHER_KEY = (process.env.TEACHER_KEY || '').trim();
if (!TEACHER_KEY) try { TEACHER_KEY = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch (_) {}
if (!TEACHER_KEY) {
  TEACHER_KEY = crypto.randomBytes(3).toString('hex');
  fs.writeFileSync(KEY_FILE, TEACHER_KEY);
}

// ---------- 상태 ----------
function newState() {
  return {
    sessionId: crypto.randomBytes(4).toString('hex'),
    startedAt: new Date().toISOString(),
    expected: 24,
    phase: 'lobby', // lobby | question | reveal | records
    currentRoundId: null,
    insightsShown: false,
    publicUrl: CLOUD_URL,
    students: {}, // num -> {num,name,mbti,face,faceBg,joinedAt,online}
    rounds: [] // {id,qid,q,startedAt,revealedAt,answers:{num:idx}}
  };
}

// 서버를 켤 때마다 항상 새 수업(처음 화면)으로 시작합니다.
// 이전 기록이 있으면 data/archive 폴더에 보관합니다.
let state = newState();
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (saved && (Object.keys(saved.students || {}).length || (saved.rounds || []).length)) {
    const stamp = String(saved.startedAt || new Date().toISOString()).replace(/[:.]/g, '-').slice(0, 19);
    fs.writeFileSync(path.join(ARCHIVE_DIR, `수업기록-${stamp}.json`), JSON.stringify(saved, null, 1));
    console.log('  ↻ 지난 수업 기록은 data/archive 폴더에 보관했습니다. 새 수업으로 시작합니다.');
  }
  if (saved && saved.expected) state.expected = saved.expected;
} catch (_) {}
fs.writeFileSync(STATE_FILE, JSON.stringify(state));

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(STATE_FILE, JSON.stringify(state)); } catch (e) { console.error('저장 실패', e.message); }
  }, 400);
}

const currentRound = () => state.rounds.find(r => r.id === state.currentRoundId) || null;
const getQuestion = qid => QUESTIONS.find(q => q.id === qid);

// ---------- 네트워크 주소 ----------
function lanUrls() {
  const list = [];
  const nets = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(nets)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const virtual = /vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback|Tailscale|ZeroTier|vpn/i.test(name);
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      list.push({ name, url: `http://${a.address}:${PORT}/`, score: (priv ? 2 : 0) + (virtual ? -3 : 0) + (/wi-?fi|무선|wlan/i.test(name) ? 1 : 0) });
    }
  }
  return list.sort((a, b) => b.score - a.score).map(({ name, url }) => ({ name, url }));
}

// ---------- HTTP ----------
const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6, pingTimeout: 30000 });

app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three')));
// 화면 파일은 public 폴더에 있거나, (폴더 없이 올린 경우) server.js 옆에 있어도 됨
const PUBLIC_DIR = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname;
const WEB_FILES = ['index.html', 'teacher.html', 'teacher.js', 'teacher.css', 'world.js'];
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/teacher', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'teacher.html')));
app.get('/:file', (req, res, next) => (WEB_FILES.includes(req.params.file) ? res.sendFile(path.join(PUBLIC_DIR, req.params.file)) : next()));
app.get('/qr.svg', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 300);
  if (!text) return res.status(400).end();
  const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  res.type('image/svg+xml').send(svg);
});

// ---------- 데이터 뷰 ----------
function studentMeta(s) {
  return { num: s.num, name: s.name, mbti: s.mbti, online: s.online, hasFace: !!s.face, faceBg: s.faceBg, joinedAt: s.joinedAt };
}
function teacherSync() {
  return {
    sessionId: state.sessionId,
    startedAt: state.startedAt,
    expected: state.expected,
    phase: state.phase,
    currentRoundId: state.currentRoundId,
    insightsShown: state.insightsShown,
    publicUrl: state.publicUrl,
    students: Object.values(state.students).map(studentMeta),
    rounds: state.rounds
  };
}
function studentView(num) {
  const s = state.students[num];
  const r = currentRound();
  const view = { sessionId: state.sessionId, phase: state.phase, me: s ? studentMeta(s) : null };
  if (r && (state.phase === 'question' || state.phase === 'reveal')) {
    view.round = {
      id: r.id,
      no: state.rounds.indexOf(r) + 1,
      emoji: r.q.emoji, role: r.q.role, title: r.q.title,
      options: r.q.options.map(o => ({ emoji: o.emoji, text: o.text }))
    };
    view.myAnswer = r.answers[num] ?? null;
    if (state.phase === 'reveal' && state.insightsShown && view.myAnswer !== null) {
      const o = r.q.options[view.myAnswer];
      view.insight = { trait: o.trait, jobs: o.jobs, tags: o.tags };
    }
  }
  if (state.phase === 'records' && s) {
    view.history = state.rounds
      .filter(r2 => r2.answers[num] !== undefined)
      .map(r2 => ({ emoji: r2.q.emoji, title: r2.q.title, choice: r2.q.options[r2.answers[num]].text, jobs: r2.q.options[r2.answers[num]].jobs }));
  }
  return view;
}

function pushTeacher() { io.to('teacher').emit('sync', teacherSync()); }
function pushStudents() {
  for (const [, sock] of io.of('/').sockets) {
    if (sock.data.role === 'student' && sock.data.num) sock.emit('state', studentView(sock.data.num));
  }
}
function pushAll() { pushTeacher(); pushStudents(); save(); }

// ---------- 소켓 ----------
io.on('connection', socket => {
  const auth = socket.handshake.auth || {};
  if (auth.role === 'teacher') {
    if (auth.key !== TEACHER_KEY) { socket.emit('denied'); socket.disconnect(true); return; }
    socket.data.role = 'teacher';
    socket.join('teacher');
    socket.emit('init', {
      questions: QUESTIONS,
      urls: lanUrls(),
      faces: Object.fromEntries(Object.values(state.students).filter(s => s.face).map(s => [s.num, { png: s.face, bg: s.faceBg }]))
    });
    socket.emit('sync', teacherSync());
    registerTeacher(socket);
    return;
  }

  socket.data.role = 'student';
  socket.emit('hello', { sessionId: state.sessionId, phase: state.phase });

  socket.on('student:join', (p, ack = () => {}) => {
    const num = parseInt(p && p.num, 10);
    const name = String((p && p.name) || '').trim().slice(0, 10);
    const mbti = String((p && p.mbti) || '').toUpperCase();
    if (!(num >= 1 && num <= 99)) return ack({ ok: false, msg: '번호를 확인해 주세요.' });
    if (!name) return ack({ ok: false, msg: '이름을 입력해 주세요.' });
    if (!/^[EI][SN][TF][JP]$/.test(mbti)) return ack({ ok: false, msg: 'MBTI 4글자를 모두 골라 주세요.' });
    const prev = state.students[num];
    // 같은 번호로 다른 기기가 접속 중이면 이전 기기 연결을 끊음
    for (const [, sock] of io.of('/').sockets) {
      if (sock !== socket && sock.data.role === 'student' && sock.data.num === num) {
        sock.emit('kicked', { reason: '다른 기기에서 같은 번호로 접속했어요.' });
        sock.data.num = null;
      }
    }
    state.students[num] = Object.assign(prev || { face: null, faceBg: '#ffe3c8', joinedAt: new Date().toISOString() }, { num, name, mbti, online: true });
    socket.data.num = num;
    ack({ ok: true, hasFace: !!state.students[num].face, face: state.students[num].face, sessionId: state.sessionId });
    socket.emit('state', studentView(num));
    io.to('teacher').emit('joined', { num, isNew: !prev });
    pushTeacher(); save();
  });

  socket.on('student:face', (p, ack = () => {}) => {
    const s = state.students[socket.data.num];
    if (!s || !p || typeof p.png !== 'string' || !p.png.startsWith('data:image/png')) return ack({ ok: false });
    if (p.png.length > 1.5e6) return ack({ ok: false, msg: '그림이 너무 커요.' });
    s.face = p.png;
    s.faceBg = /^#[0-9a-f]{6}$/i.test(p.bg || '') ? p.bg : '#ffe3c8';
    io.to('teacher').emit('face', { num: s.num, png: s.face, bg: s.faceBg });
    ack({ ok: true });
    socket.emit('state', studentView(s.num));
    pushTeacher(); save();
  });

  socket.on('student:answer', (p, ack = () => {}) => {
    const num = socket.data.num;
    const r = currentRound();
    if (!num || !state.students[num] || state.phase !== 'question' || !r || r.id !== p.roundId) return ack({ ok: false });
    const idx = parseInt(p.choice, 10);
    if (!(idx >= 0 && idx < r.q.options.length)) return ack({ ok: false });
    r.answers[num] = idx;
    ack({ ok: true });
    socket.emit('state', studentView(num));
    pushTeacher(); save();
  });

  socket.on('disconnect', () => {
    const num = socket.data.num;
    if (!num || !state.students[num]) return;
    const stillOn = [...io.of('/').sockets.values()].some(s => s !== socket && s.data.num === num);
    if (!stillOn) { state.students[num].online = false; pushTeacher(); save(); }
  });
});

function registerTeacher(socket) {
  socket.on('teacher:setExpected', n => { state.expected = Math.max(1, Math.min(60, parseInt(n, 10) || 24)); pushAll(); });
  socket.on('teacher:setPublicUrl', u => { state.publicUrl = String(u || '').slice(0, 300); pushAll(); });
  socket.on('teacher:start', qid => {
    const q = getQuestion(qid);
    if (!q) return;
    const r = { id: crypto.randomBytes(4).toString('hex'), qid, q: JSON.parse(JSON.stringify(q)), startedAt: new Date().toISOString(), revealedAt: null, answers: {} };
    state.rounds.push(r);
    state.currentRoundId = r.id;
    state.phase = 'question';
    state.insightsShown = false;
    pushAll();
  });
  socket.on('teacher:reveal', () => {
    const r = currentRound();
    if (!r) return;
    if (!r.revealedAt) r.revealedAt = new Date().toISOString();
    state.phase = 'reveal';
    state.insightsShown = false;
    pushAll();
  });
  socket.on('teacher:insights', on => { state.insightsShown = !!on; pushAll(); });
  socket.on('teacher:showRound', id => {
    const r = state.rounds.find(x => x.id === id);
    if (!r) return;
    state.currentRoundId = r.id; state.phase = 'reveal'; state.insightsShown = false;
    if (!r.revealedAt) r.revealedAt = new Date().toISOString();
    pushAll();
  });
  socket.on('teacher:cancelRound', () => {
    const r = currentRound();
    if (r && state.phase === 'question') state.rounds = state.rounds.filter(x => x !== r);
    state.currentRoundId = null; state.phase = 'lobby';
    pushAll();
  });
  socket.on('teacher:deleteRound', id => {
    state.rounds = state.rounds.filter(x => x.id !== id);
    if (state.currentRoundId === id) { state.currentRoundId = null; if (state.phase !== 'records') state.phase = 'lobby'; }
    pushAll();
  });
  socket.on('teacher:lobby', () => { state.phase = 'lobby'; state.insightsShown = false; pushAll(); });
  socket.on('teacher:records', () => { state.phase = 'records'; pushAll(); });
  socket.on('teacher:kick', num => {
    num = parseInt(num, 10);
    if (!state.students[num]) return;
    delete state.students[num];
    state.rounds.forEach(r => delete r.answers[num]);
    for (const [, sock] of io.of('/').sockets) {
      if (sock.data.role === 'student' && sock.data.num === num) { sock.emit('kicked', { reason: '선생님이 접속을 초기화했어요. 다시 입장해 주세요.' }); sock.data.num = null; }
    }
    io.to('teacher').emit('removed', num);
    pushAll();
  });
  socket.on('teacher:reset', () => {
    try {
      if (Object.keys(state.students).length || state.rounds.length) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        fs.writeFileSync(path.join(ARCHIVE_DIR, `수업기록-${stamp}.json`), JSON.stringify(state, null, 1));
      }
    } catch (e) { console.error(e); }
    const keep = { expected: state.expected, publicUrl: state.publicUrl };
    state = Object.assign(newState(), keep);
    for (const [, sock] of io.of('/').sockets) {
      if (sock.data.role === 'student') { sock.emit('kicked', { reason: '새 수업이 시작되었어요. 다시 입장해 주세요.' }); sock.data.num = null; }
    }
    io.to('teacher').emit('reset');
    pushAll();
  });
}

// ---------- 인터넷 주소(터널): 학생 휴대폰이 어떤 네트워크(와이파이/데이터)에 있어도 접속 가능 ----------
const { spawn } = require('child_process');
function findCloudflared() {
  const c = [
    process.env.CLOUDFLARED,
    path.join(__dirname, 'cloudflared.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'cloudflared', 'cloudflared.exe'),
    path.join(process.env.ProgramFiles || '', 'cloudflared', 'cloudflared.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe')
  ].filter(Boolean);
  return c.find(p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } }) || null;
}
let tunnelProc = null, tunnelTries = 0;
function startTunnel() {
  if (process.env.NO_TUNNEL || IS_CLOUD) return;
  const exe = findCloudflared();
  if (!exe) { console.log('   ⚠️ 인터넷 주소 프로그램(cloudflared)이 없어 학교 내부망 주소만 사용합니다.'); return; }
  tunnelTries++;
  console.log('   🌐 인터넷 접속 주소를 만드는 중… (10초 정도 걸려요)');
  let found = false;
  tunnelProc = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { windowsHide: true });
  const onData = d => {
    const m = !found && String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (!m) return;
    found = true;
    const url = m[0] + '/';
    waitReachable(url).then(ok => {
      state.publicUrl = url;
      console.log(`\n   ✅ 학생 접속 주소(인터넷) : ${url}`);
      console.log(ok ? '      → 교사 화면 QR이 이 주소로 바뀌었어요. 휴대폰 데이터/와이파이 모두 접속 가능!\n'
                     : '      → 주소가 아직 준비 중일 수 있어요. 1분 정도 뒤에 QR을 찍어 주세요.\n');
      pushAll();
    });
  };
  tunnelProc.stdout.on('data', onData);
  tunnelProc.stderr.on('data', onData);
  tunnelProc.on('exit', () => {
    tunnelProc = null;
    if (state.publicUrl && /trycloudflare/.test(state.publicUrl)) { state.publicUrl = ''; pushAll(); }
    if (tunnelTries < 3) { console.log('   ⚠️ 인터넷 주소 연결이 끊겨 다시 시도합니다…'); setTimeout(startTunnel, 4000); }
    else if (tunnelTries < 99 && !found) console.log('   ⚠️ 이 네트워크에서는 인터넷 주소를 만들 수 없어요(학교망 차단). 내부망 주소로만 접속할 수 있어요.\n');
  });
}
async function waitReachable(url) {
  for (let i = 0; i < 30; i++) {
    try { const r = await fetch(url + 'health', { signal: AbortSignal.timeout(4000) }); if (r.ok) return true; } catch (_) {}
    await new Promise(r => setTimeout(r, 2000));
  }
  return false;
}
app.get('/health', (req, res) => res.send('ok'));
const killTunnel = () => { tunnelTries = 99; if (tunnelProc) try { tunnelProc.kill(); } catch (_) {} };
process.on('exit', killTunnel);
process.on('SIGINT', () => { killTunnel(); process.exit(0); });
process.on('SIGHUP', () => { killTunnel(); process.exit(0); });

server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.log('\n   ⚠️ 게임 서버가 이미 다른 검은 창에서 켜져 있어요. 그 창을 닫고 start.bat을 다시 실행해 주세요.\n');
    killTunnel(); process.exit(1);
  }
  throw e;
});
server.listen(PORT, '0.0.0.0', () => {
  startTunnel();
  const urls = lanUrls();
  const teacherUrl = `http://localhost:${PORT}/teacher?key=${TEACHER_KEY}`;
  console.log('\n  ================================================');
  console.log('   🧭 MBTI 진로 밸런스 게임 서버가 켜졌습니다!');
  console.log('  ================================================');
  console.log(`   👩‍🏫 교사 화면 : ${teacherUrl}`);
  urls.forEach(u => console.log(`   📱 학생 접속 : ${u.url}   (${u.name})`));
  console.log('\n   ※ 이 창을 닫으면 게임이 종료됩니다. 수업이 끝날 때까지 켜 두세요.\n');
  if (IS_CLOUD) console.log(`   🌍 인터넷 배포 주소 : ${CLOUD_URL}  (교사 화면: ${CLOUD_URL}teacher?key=설정한비밀번호)`);
  if (!process.env.NO_OPEN && !IS_CLOUD && process.platform === 'win32') exec(`start "" "${teacherUrl}"`);
});
