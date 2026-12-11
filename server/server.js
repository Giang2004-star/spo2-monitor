/* =====================================================================
 *  SpO2 Monitor – server trung gian (Node.js)
 *   - ESP32 nối vào   ws://<IP laptop>:3000/esp   (WebSocket client)
 *   - Trình duyệt mở  http://<IP laptop>:3000     (giao diện trong ../web)
 *   - Server chuyển tiếp dữ liệu ESP32 -> mọi trình duyệt, lệnh web -> ESP32
 *   - Ghi số liệu mỗi giây vào logs/spo2_YYYY-MM-DD.csv
 *  Chạy:  npm install   rồi   npm start
 * ===================================================================== */
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { WebSocketServer, WebSocket } = require('ws');
const dgram = require('dgram');

const PORT = parseInt(process.env.PORT || '3000', 10);
const WEB_DIR = path.join(__dirname, '..', 'web');
const LOG_DIR = path.join(__dirname, 'logs');
const DATA_DIR = path.join(__dirname, 'data');
const CAL_FILE = path.join(DATA_DIR, 'calibration.json');   // dữ liệu hiệu chuẩn (không cần SQL)
fs.mkdirSync(LOG_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const app = express();
const server = http.createServer(app);
const wssEsp = new WebSocketServer({ noServer: true });
const wssUi = new WebSocketServer({ noServer: true });

let espSock = null;          // ESP32 đang nối (chỉ giữ 1)
let espInfo = null;          // gói "hello" của ESP32
let lastCfg = null;
let lastMeasure = null;
const history = [];          // 1 giờ gần nhất (3600 mẫu, 1 mẫu/s)

// ------------------------------------------------------------- HTTP
app.use(express.static(WEB_DIR));
app.use(express.json({ limit: '2mb' }));
app.get('/api/info', (req, res) => {
  res.json({ type: 'node', ws: '/ui', esp: !!espSock, dev: espInfo && espInfo.dev, calStore: true });
});

// ------------------------------------------------------------- dữ liệu hiệu chuẩn SpO2
// Lưu trong file JSON server/data/calibration.json – mỗi điểm:
// { id, time, R, spo2Ref, spo2Dev, prRef, prDev, note, use }
function loadCal() {
  try { return JSON.parse(fs.readFileSync(CAL_FILE, 'utf8')); } catch (e) { return { points: [] }; }
}
function saveCal(db) {
  const tmp = CAL_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, CAL_FILE);              // ghi an toàn, không hỏng file khi tắt ngang
}
function cleanPoint(p) {
  const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    id: String(p.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
    time: p.time || new Date().toISOString(),
    R: num(p.R), spo2Ref: num(p.spo2Ref), spo2Dev: num(p.spo2Dev),
    prRef: num(p.prRef), prDev: num(p.prDev),
    note: String(p.note || '').slice(0, 200),
    use: p.use !== false,
  };
}
app.get('/api/cal', (req, res) => res.json(loadCal()));
app.post('/api/cal', (req, res) => {                 // thêm 1 điểm
  const p = cleanPoint(req.body || {});
  if (!(p.R > 0) || !(p.spo2Ref > 0)) return res.status(400).json({ error: 'Thiếu R hoặc SpO2 chuẩn' });
  const db = loadCal();
  db.points.push(p);
  saveCal(db);
  res.json(p);
});
app.put('/api/cal', (req, res) => {                  // thay toàn bộ (nhập CSV)
  const pts = Array.isArray(req.body && req.body.points) ? req.body.points.map(cleanPoint) : [];
  saveCal({ points: pts });
  res.json({ points: pts });
});
app.patch('/api/cal/:id', (req, res) => {            // bật/tắt dùng điểm, sửa ghi chú
  const db = loadCal();
  const p = db.points.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Không có điểm này' });
  if (typeof req.body.use === 'boolean') p.use = req.body.use;
  if (typeof req.body.note === 'string') p.note = req.body.note.slice(0, 200);
  saveCal(db);
  res.json(p);
});
app.delete('/api/cal/:id', (req, res) => {
  const db = loadCal();
  db.points = db.points.filter((x) => x.id !== req.params.id);
  saveCal(db);
  res.json({ ok: true });
});
app.delete('/api/cal', (req, res) => { saveCal({ points: [] }); res.json({ ok: true }); });

// ------------------------------------------------------------- đánh giá sai số (so với máy tham chiếu)
// Lưu trong file JSON server/data/validation.json – mỗi lần đo:
// { id, time, name, prDev, prRef, spo2Dev, spo2Ref, R, a, b, note, use }
const VAL_FILE = path.join(DATA_DIR, 'validation.json');
function loadVal() {
  try { return JSON.parse(fs.readFileSync(VAL_FILE, 'utf8')); } catch (e) { return { points: [] }; }
}
function saveVal(db) {
  fs.writeFileSync(VAL_FILE + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(VAL_FILE + '.tmp', VAL_FILE);
}
function cleanVal(p) {
  const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    id: String(p.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
    time: p.time || new Date().toISOString(),
    name: String(p.name || '').slice(0, 60),
    prDev: num(p.prDev), prRef: num(p.prRef), spo2Dev: num(p.spo2Dev), spo2Ref: num(p.spo2Ref),
    R: num(p.R), a: num(p.a), b: num(p.b),
    note: String(p.note || '').slice(0, 200),
    use: p.use !== false,
  };
}
app.get('/api/val', (req, res) => res.json(loadVal()));
app.post('/api/val', (req, res) => {
  const p = cleanVal(req.body || {});
  if (!((p.prDev > 0 && p.prRef > 0) || (p.spo2Dev > 0 && p.spo2Ref > 0))) return res.status(400).json({ error: 'Thiếu cặp số đo' });
  const db = loadVal();
  db.points.push(p);
  saveVal(db);
  res.json(p);
});
app.put('/api/val', (req, res) => {
  const pts = Array.isArray(req.body && req.body.points) ? req.body.points.map(cleanVal) : [];
  saveVal({ points: pts });
  res.json({ points: pts });
});
app.patch('/api/val/:id', (req, res) => {
  const db = loadVal();
  const p = db.points.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Không có lần đo này' });
  if (typeof req.body.use === 'boolean') p.use = req.body.use;
  if (typeof req.body.note === 'string') p.note = req.body.note.slice(0, 200);
  saveVal(db);
  res.json(p);
});
app.delete('/api/val/:id', (req, res) => {
  const db = loadVal();
  db.points = db.points.filter((x) => x.id !== req.params.id);
  saveVal(db);
  res.json({ ok: true });
});

// ------------------------------------------------------------- phiếu kết quả
// Lưu trong file JSON server/data/reports.json (không cần SQL)
const REP_FILE = path.join(DATA_DIR, 'reports.json');
function loadReports() {
  try { return JSON.parse(fs.readFileSync(REP_FILE, 'utf8')); } catch (e) { return { items: [] }; }
}
function saveReports(db) {
  fs.writeFileSync(REP_FILE + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(REP_FILE + '.tmp', REP_FILE);
}
app.get('/api/reports', (req, res) => res.json(loadReports()));
app.post('/api/reports', (req, res) => {           // thêm mới hoặc cập nhật theo id
  const r = req.body || {};
  if (!r.id || !r.code) return res.status(400).json({ error: 'Thiếu id/code' });
  const db = loadReports();
  const i = db.items.findIndex((x) => x.id === r.id);
  if (i >= 0) db.items[i] = r; else db.items.unshift(r);
  saveReports(db);
  res.json({ ok: true });
});
app.delete('/api/reports/:id', (req, res) => {
  const db = loadReports();
  db.items = db.items.filter((x) => x.id !== req.params.id);
  saveReports(db);
  res.json({ ok: true });
});
app.get('/api/data', (req, res) => res.json(lastMeasure || {}));
app.get('/api/history', (req, res) => {
  const n = Math.min(parseInt(req.query.n || '300', 10) || 300, history.length);
  res.json(history.slice(-n));
});
app.get('/api/logs', (req, res) => {
  res.json(fs.readdirSync(LOG_DIR).filter((f) => f.endsWith('.csv')).sort());
});
app.get('/api/logs/:file', (req, res) => {
  const f = path.basename(req.params.file);
  const p = path.join(LOG_DIR, f);
  if (!f.endsWith('.csv') || !fs.existsSync(p)) return res.status(404).send('Không có file');
  res.download(p);
});

// ------------------------------------------------------------- WebSocket
server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/esp') wssEsp.handleUpgrade(req, socket, head, (ws) => wssEsp.emit('connection', ws, req));
  else if (pathname === '/ui') wssUi.handleUpgrade(req, socket, head, (ws) => wssUi.emit('connection', ws, req));
  else socket.destroy();
});

function toUi(text) {
  for (const c of wssUi.clients) if (c.readyState === WebSocket.OPEN) c.send(text);
}
function srvStatus() {
  return JSON.stringify({ t: 'srv', esp: !!espSock, dev: espInfo ? `${espInfo.dev} · ${espInfo.sta ? espInfo.ip : 'AP'}` : '' });
}

wssEsp.on('connection', (ws, req) => {
  if (espSock && espSock !== ws) espSock.terminate();
  espSock = ws;
  ws.isAlive = true;
  console.log(`[ESP32] đã kết nối từ ${req.socket.remoteAddress}`);
  toUi(srvStatus());

  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', (data) => {
    const text = data.toString();
    let m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (m.t === 'hello') { espInfo = m; console.log(`[ESP32] ${m.dev}  IP ${m.ip || '-'}`); toUi(srvStatus()); }
    else if (m.t === 'cfg') lastCfg = text;
    else if (m.t === 'm') { lastMeasure = m; saveMeasure(m); }
    toUi(text);
  });
  ws.on('close', () => {
    if (espSock === ws) { espSock = null; console.log('[ESP32] mất kết nối'); toUi(srvStatus()); }
  });
});

wssUi.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.send(srvStatus());
  if (espInfo) ws.send(JSON.stringify(espInfo));
  if (lastCfg) ws.send(lastCfg);
  if (lastMeasure) ws.send(JSON.stringify(lastMeasure));
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data.toString()); } catch (e) { return; }
    if (!m.cmd) return;
    if (espSock && espSock.readyState === WebSocket.OPEN) espSock.send(JSON.stringify(m));
    else if (m.cmd === 'get') { if (lastCfg) ws.send(lastCfg); }
  });
});

// phát hiện kết nối chết (ESP32 mất điện...)
setInterval(() => {
  for (const wss of [wssEsp, wssUi]) {
    for (const c of wss.clients) {
      if (!c.isAlive) { c.terminate(); continue; }
      c.isAlive = false;
      try { c.ping(); } catch (e) {}
    }
  }
}, 10000);

// ------------------------------------------------------------- ghi CSV
function saveMeasure(m) {
  const now = new Date();
  history.push({ t: now.getTime(), ...m });
  if (history.length > 3600) history.shift();
  const day = now.toISOString().slice(0, 10);
  const file = path.join(LOG_DIR, `spo2_${day}.csv`);
  const line = [now.toISOString(), m.bpm, m.spo2, m.finger, m.R, m.vbat, m.batp, m.alarm].join(',') + '\n';
  if (!fs.existsSync(file)) fs.writeFileSync(file, 'time,bpm,spo2,finger,R,vbat,bat_percent,alarm_flags\n');
  fs.appendFile(file, line, () => {});
}

// ------------------------------------------------------------- tự tìm server (UDP broadcast)
// Mỗi 2 s phát "SPO2-SERVER <port>" ra mạng LAN -> ESP32 tự biết IP laptop,
// đổi IP laptop không cần sửa config.h / nạp lại code.
const DISCOVERY_PORT = 41234;
const VIRTUAL = /vmware|virtualbox|vbox|vethernet|hyper-v|wsl|docker|loopback|tailscale|zerotier|hamachi/i;

function lanAddrs() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      const bcast = ip.map((v, i) => (v | (~mask[i] & 255))).join('.');
      out.push({ name, address: a.address, bcast, virtual: VIRTUAL.test(name) });
    }
  }
  return out;
}

const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
udp.on('error', (e) => console.log('[UDP] lỗi:', e.message));
udp.bind(() => {
  udp.setBroadcast(true);
  const msg = Buffer.from(`SPO2-SERVER ${PORT}`);
  const beacon = () => {
    for (const a of lanAddrs()) if (!a.virtual) udp.send(msg, DISCOVERY_PORT, a.bcast, () => {});
  };
  beacon();
  setInterval(beacon, 2000);
});

// ------------------------------------------------------------- khởi động
server.listen(PORT, '0.0.0.0', () => {
  console.log('==============================================');
  console.log(' SpO2 Monitor server đang chạy');
  console.log(`  Giao diện: http://localhost:${PORT}`);
  const real = lanAddrs().filter((a) => !a.virtual);
  for (const a of real) console.log(`  Điện thoại / máy khác (${a.name}): http://${a.address}:${PORT}`);
  if (!real.length) console.log('  ⚠ Laptop chưa nối mạng LAN/WiFi nào!');
  console.log('  ESP32 tự tìm server qua WiFi (không cần sửa IP trong config.h).');
  console.log('  Thử không cần phần cứng: mở cửa sổ khác, chạy "npm run sim"');
  console.log('  Tắt server: bấm Ctrl + C');
  console.log('==============================================');
});
