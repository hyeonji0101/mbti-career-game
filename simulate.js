// 가상 학생 시뮬레이터 (수업 전 리허설용)
// 사용법: 서버를 켠 상태에서  node tools/simulate.js [인원수=24] [주소=http://localhost:3000]
const { io } = require('socket.io-client');
const zlib = require('zlib');

const N = parseInt(process.argv[2], 10) || 24;
const URL = process.argv[3] || 'http://localhost:3000';
const NAMES = ['김민준', '이서연', '박도윤', '최하은', '정시우', '강지유', '조하준', '윤서아', '장주원', '임지아', '한도현', '오수아', '서예준', '신하린', '권은우', '황채원', '안지호', '송다은', '류건우', '전예린', '홍유준', '고소율', '문시윤', '양나은', '손태윤', '배아린', '백지훈', '허윤아', '유준서', '노하율'];
const MB = () => ['EI', 'SN', 'TF', 'JP'].map(p => p[Math.random() < 0.5 ? 0 : 1]).join('');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function facePng(seed) {
  const S = 128, px = Buffer.alloc(S * (S * 4 + 1));
  const rnd = (i => () => ((i = (i * 9301 + 49297) % 233280) / 233280))(seed * 77 + 13);
  const bg = [[255, 227, 200], [246, 201, 160], [217, 160, 102], [189, 231, 255], [200, 247, 197], [255, 209, 232]][seed % 6];
  const eyeY = 52 + rnd() * 8, eyeDx = 20 + rnd() * 8, eyeR = 6 + rnd() * 6, smile = rnd() < 0.7, cheek = rnd() < 0.5;
  for (let y = 0; y < S; y++) {
    px[y * (S * 4 + 1)] = 0;
    for (let x = 0; x < S; x++) {
      const o = y * (S * 4 + 1) + 1 + x * 4;
      const dx = x - 64, dy = y - 64;
      if (dx * dx + dy * dy > 63 * 63) { px[o + 3] = 0; continue; }
      let c = bg;
      const e1 = (x - (64 - eyeDx)) ** 2 + (y - eyeY) ** 2, e2 = (x - (64 + eyeDx)) ** 2 + (y - eyeY) ** 2;
      if (e1 < eyeR * eyeR || e2 < eyeR * eyeR) c = [34, 34, 34];
      const md = Math.hypot(x - 64, y - 70);
      if (smile ? (md > 22 && md < 27 && y > 78) : (Math.abs(y - 92) < 3 && Math.abs(x - 64) < 16)) c = [200, 40, 60];
      if (cheek && ((x - 34) ** 2 + (y - 80) ** 2 < 60 || (x - 94) ** 2 + (y - 80) ** 2 < 60)) c = [255, 140, 160];
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
  return { png: 'data:image/png;base64,' + png.toString('base64'), bg: '#' + bg.map(v => v.toString(16).padStart(2, '0')).join('') };
}

for (let i = 0; i < N; i++) {
  setTimeout(() => {
    const num = i + 1, name = NAMES[i % NAMES.length], mbti = MB();
    const s = io(URL, { auth: { role: 'student' } });
    let answered = null;
    s.on('hello', () => {
      s.emit('student:join', { num, name, mbti }, res => {
        if (!res.ok) return console.log('join fail', num, res.msg);
        if (!res.hasFace) setTimeout(() => s.emit('student:face', facePng(num), () => {}), 1500 + Math.random() * 5000);
      });
    });
    s.on('state', v => {
      if (v.phase === 'question' && v.round && v.myAnswer === null && answered !== v.round.id) {
        answered = v.round.id;
        setTimeout(() => s.emit('student:answer', { roundId: v.round.id, choice: Math.floor(Math.random() * v.round.options.length) }, () => {}), 1000 + Math.random() * 7000);
      }
    });
  }, i * 350);
}
console.log(`가상 학생 ${N}명을 ${URL} 에 접속시키는 중… (Ctrl+C로 종료)`);
