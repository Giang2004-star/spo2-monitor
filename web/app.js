'use strict';
/* =====================================================================
 *  SpO2 Monitor – giao diện web
 *  Chạy được ở 3 nơi (tự nhận biết):
 *   1) Do ESP32 phục vụ:   http://192.168.4.1  hoặc  http://<IP ESP32>
 *   2) Do server Node.js:  http://localhost:3000
 *   3) Mở file trực tiếp:  web/index.html  (nhập địa chỉ ws:// ở ô Kết nối)
 *  Giao thức: xem README.md, mục "Giao thức WebSocket".
 * ===================================================================== */
(() => {
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  // ---- Kho dữ liệu khi mở web thẳng từ ESP32: lưu trong flash ESP32 (/api/store), localStorage chỉ là bản sao
  // -> điện thoại và máy tính thấy cùng dữ liệu; đổi IP / trình duyệt không mất dữ liệu.
  const devStore = {
    ok() { return !serverMode && !!(hostInfo && hostInfo.type === 'esp32' && hostInfo.store); },
    async get(k) {
      const r = await fetch('/api/store?k=' + k, { cache: 'no-store' });
      if (r.status === 404) return null;                       // ESP32 chưa có dữ liệu cho mục này
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    },
    async put(k, arr) {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 8000);
      try {
        const r = await fetch('/api/store?k=' + k, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(arr), signal: ctrl.signal });
        if (!r.ok) throw new Error((await r.text()) || 'HTTP ' + r.status);
      } finally { clearTimeout(to); }
    },
  };
  function syncWarn(t) {
    const el = $('syncWarn');
    if (!el) return;
    el.textContent = t || '';
    el.classList.toggle('hidden', !t);
  }
  // known: id các mục đã đồng bộ với ESP32 ở lần gần nhất (lưu cả trong trình duyệt).
  // Mục có trong trình duyệt mà chưa từng đồng bộ = dữ liệu cũ / lần trước gửi lỗi -> đẩy lên ESP32.
  // Mục đã từng đồng bộ mà nay ESP32 không còn = máy khác đã xoá -> bỏ đi.
  const known = {};
  const idsOf = (list) => new Set(list.map((p) => p.id));
  function getKnown(k, localKey) {
    if (!known[k]) {
      try { known[k] = new Set(JSON.parse(store.get(localKey + '.known') || '[]')); } catch (e) { known[k] = new Set(); }
    }
    return known[k];
  }
  function setKnown(k, localKey, list) {
    known[k] = idsOf(list);
    store.set(localKey + '.known', JSON.stringify([...known[k]]));
  }
  // Gộp danh sách của mình với bản trên ESP32 (sửa `list` tại chỗ). Trả về true nếu có mục của mình chưa có trên ESP32.
  function mergeRemote(k, localKey, list, remote, sortFn) {
    const seen = getKnown(k, localKey), there = idsOf(remote), mine = idsOf(list);
    for (let i = list.length - 1; i >= 0; i--) if (seen.has(list[i].id) && !there.has(list[i].id)) list.splice(i, 1);
    const extra = remote.filter((p) => !mine.has(p.id) && !seen.has(p.id));   // của máy khác vừa thêm
    if (extra.length) list.push(...extra);
    if (sortFn) list.sort(sortFn);
    return list.some((p) => !there.has(p.id));
  }
  async function syncLoad(k, localKey, sortFn) {
    let list = [];
    try { list = JSON.parse(store.get(localKey) || '[]'); } catch (e) { list = []; }
    if (!devStore.ok()) return list;
    let remote;
    try { remote = await devStore.get(k); } catch (e) { syncWarn('Không đọc được dữ liệu trên ESP32 – đang dùng bản trong trình duyệt'); return list; }
    const needPush = mergeRemote(k, localKey, list, remote || [], sortFn);
    if (needPush || remote === null) await syncSave(k, localKey, list, 0, sortFn, true);
    else { store.set(localKey, JSON.stringify(list)); setKnown(k, localKey, list); }
    return list;
  }
  // Ghi: đọc lại bản trên ESP32, gộp thay đổi của máy khác, rồi ghi cả danh sách.
  async function syncSave(k, localKey, list, limit, sortFn, merged) {
    if (devStore.ok() && !merged) {
      try { const remote = await devStore.get(k); if (remote) mergeRemote(k, localKey, list, remote, sortFn); }
      catch (e) { /* đọc lỗi -> vẫn thử ghi bên dưới */ }
    }
    store.set(localKey, JSON.stringify(list));
    if (!devStore.ok()) return;
    try {
      const out = limit ? list.slice(0, limit) : list;
      await devStore.put(k, out);
      setKnown(k, localKey, out);
      syncWarn('');
    } catch (e) {
      syncWarn('Chưa lưu được vào ESP32 (' + e.message + ') – dữ liệu vẫn giữ trong trình duyệt này và sẽ tự gửi lại lần sau');
    }
  }
  const byTime = (a, b) => String(a.time || '').localeCompare(String(b.time || ''));

  const AL = { BPM_LOW: 1, BPM_HIGH: 2, SPO2_LOW: 4, SENSOR: 8, BAT_LOW: 16 };
  const WAVE_N = 600;                 // 6 s ở 100 mẫu/s
  const wave = new Float32Array(WAVE_N);
  let wHead = 0, wCount = 0;
  const trend = [];                   // {t, bpm, spo2} – tối đa 300 điểm (5 phút)
  const records = [];                 // toàn bộ phiên đo để xuất CSV

  let ws = null, wsUrl = '', retryTimer = null, manualClose = false;
  let paused = false, sampleCnt = 0, cfg = null, last = null;
  let espOnline = true, serverMode = false;
  let audioCtx = null;

  // ------------------------------------------------------------------ kết nối
  function setConn(state, text) {
    const d = $('connDot');
    d.className = 'dot' + (state === 'ok' ? ' ok' : state === 'wait' ? ' wait' : '');
    $('connText').textContent = text;
  }

  let hostInfo = null;     // {type:'esp32'|'node', ...} lấy từ /api/info

  async function detectHost() {
    if (!location.protocol.startsWith('http')) return null;
    try {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch('/api/info', { cache: 'no-store', signal: ctrl.signal });
      hostInfo = await r.json();
    } catch (e) { hostInfo = null; }
    serverMode = !!(hostInfo && hostInfo.type === 'node');
    return hostInfo;
  }

  async function resolveUrl() {
    const saved = store.get('spo2mon.wsUrl');
    if (saved) return saved;
    if (hostInfo && hostInfo.type === 'node')
      return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + (hostInfo.ws || '/ui');
    if (hostInfo && hostInfo.type === 'esp32') return `ws://${location.hostname}:${hostInfo.wsPort || 81}/`;
    if (location.protocol.startsWith('http')) return `ws://${location.hostname}:81/`;
    return 'ws://192.168.4.1:81/';
  }

  // Kết nối "treo" (WiFi chập chờn, không có onclose): 6 s không nhận gì thì đóng và nối lại
  let lastMsgAt = Date.now();
  setInterval(() => {
    if (ws && ws.readyState === 1 && Date.now() - lastMsgAt > 6000) {
      lastMsgAt = Date.now();
      setConn('bad', 'Mất tín hiệu – đang nối lại…');
      connect(wsUrl);
    }
  }, 2000);

  function connect(url) {
    clearTimeout(retryTimer);
    if (ws) { manualClose = true; try { ws.close(); } catch (e) {} }
    manualClose = false;
    wsUrl = url;
    $('wsUrl').value = url;
    setConn('wait', 'Đang kết nối…');
    let sock;
    try { sock = new WebSocket(url); } catch (e) { setConn('bad', 'Địa chỉ sai'); return; }
    ws = sock;
    sock.onopen = () => {
      lastMsgAt = Date.now();
      setConn('ok', serverMode ? 'Đã nối server' : 'Đã nối ESP32');
      send({ cmd: 'get' });
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      setConn('bad', 'Mất kết nối – thử lại…');
      if (!manualClose) retryTimer = setTimeout(() => connect(wsUrl), 2000);
    };
    sock.onerror = () => {};
    sock.onmessage = (ev) => {
      lastMsgAt = Date.now();
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      handle(m);
    };
  }

  function send(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(obj)); return true; }
    return false;
  }

  // ------------------------------------------------------------------ xử lý tin
  function handle(m) {
    switch (m.t) {
      case 'w':
        sampleCnt += m.v.length;
        if (paused) return;
        for (const v of m.v) { wave[wHead] = v; wHead = (wHead + 1) % WAVE_N; if (wCount < WAVE_N) wCount++; }
        break;
      case 'b': beat(); break;
      case 'm': onMeasure(m); break;
      case 'cfg': onCfg(m); break;
      case 'hello':
      case 'info':
        $('devText').textContent = `${m.dev || 'ESP32'} · ${m.sta ? m.ip : 'AP ' + (m.ap || '')}`;
        break;
      case 'srv':                         // chỉ có khi đi qua server Node.js
        espOnline = !!m.esp;
        setConn(espOnline ? 'ok' : 'wait', espOnline ? 'Server + ESP32 online' : 'Server OK · ESP32 offline');
        if (m.dev) $('devText').textContent = m.dev;
        break;
    }
  }

  function beat() {
    const h = $('heart');
    h.classList.add('on');
    setTimeout(() => h.classList.remove('on'), 140);
  }

  function alarmTexts(f) {
    const a = [];
    if (f & AL.SPO2_LOW) a.push('SpO2 THẤP');
    if (f & AL.BPM_LOW) a.push('NHỊP MẠCH CHẬM');
    if (f & AL.BPM_HIGH) a.push('NHỊP MẠCH NHANH');
    if (f & AL.SENSOR) a.push('LỖI CẢM BIẾN');
    return a;
  }

  function onMeasure(m) {
    last = m;
    const f = m.alarm | 0;
    $('bpm').textContent = m.bpm > 0 ? m.bpm : '--';
    $('spo2').textContent = m.spo2 > 0 ? m.spo2 : '--';
    $('rText').textContent = 'R = ' + (m.R > 0 ? m.R.toFixed(3) : '--');
    $('tileBpm').classList.toggle('alert', !!(f & (AL.BPM_LOW | AL.BPM_HIGH)));
    $('tileSpo2').classList.toggle('alert', !!(f & AL.SPO2_LOW));

    let st;
    if (!m.sensor) st = '⚠ Không thấy MAX30102';
    else if (!m.finger) st = '☝ Đặt ngón tay lên cảm biến';
    else if (!(m.bpm > 0 && m.spo2 > 0)) st = '⏳ Đang đo, giữ yên tay…';
    else if (f & (AL.BPM_LOW | AL.BPM_HIGH | AL.SPO2_LOW)) st = '❗ Bất thường';
    else st = '✔ Bình thường';
    $('stateText').textContent = st;

    // pin
    if (m.batp >= 0) {
      $('batPct').textContent = m.batp + '%';
      $('batFill').style.width = m.batp + '%';
      $('batFill').style.background = m.batp <= 15 ? 'var(--bad)' : m.batp < 40 ? 'var(--warn)' : 'var(--ok)';
    } else {
      $('batPct').textContent = 'Nguồn';
      $('batFill').style.width = '0';
    }
    $('vbat').textContent = (m.vbat || 0).toFixed(2) + ' V' + (f & AL.BAT_LOW ? ' · PIN YẾU' : '');

    // cảnh báo
    const vital = alarmTexts(f & (AL.BPM_LOW | AL.BPM_HIGH | AL.SPO2_LOW | AL.SENSOR));
    $('alarmBanner').classList.toggle('hidden', vital.length === 0);
    if (vital.length) {
      $('alarmText').textContent = '⚠ ' + vital.join(' · ') + (m.mute ? ' (đã tắt còi)' : '');
      $('btnMute').classList.toggle('hidden', !!m.mute || !(f & 7));
      if ((f & 7) && !m.mute && $('webSound').checked) alarmSound();
    }

    // lưu xu hướng + bản ghi
    const now = new Date();
    trend.push({ t: now.getTime(), bpm: m.bpm > 0 ? m.bpm : null, spo2: m.spo2 > 0 ? m.spo2 : null });
    while (trend.length > 300) trend.shift();
    records.push([now.toISOString(), m.bpm, m.spo2, m.finger, m.R, m.vbat, m.batp, f]);
    $('countText').textContent = records.length + ' bản ghi';
    drawTrend();
    calOnMeasure(m);
    valOnMeasure();
    repOnMeasure(m);
  }

  function onCfg(c) {
    cfg = c;
    const act = document.activeElement;
    for (const k of ['bpmLo', 'bpmHi', 'spo2Lo']) if (act !== $(k)) $(k).value = c[k];
    $('beep').checked = !!c.beep;
    $('bpmRange').textContent = `Ngưỡng ${c.bpmLo}–${c.bpmHi} BPM`;
    if (typeof c.a === 'number' && typeof c.b === 'number') {
      espCal = { a: c.a, b: c.b, aDef: c.aDef, bDef: c.bDef };
      $('calEsp').textContent = `ESP32 đang dùng: SpO2 = ${c.a.toFixed(3)} ${c.b < 0 ? '−' : '+'} ${Math.abs(c.b).toFixed(3)}·R`
        + (c.linear === 0 ? '  (đang tắt SPO2_USE_LINEAR trong config.h!)' : '');
      drawCalPlot();
    }
  }

  // ------------------------------------------------------------------ âm thanh
  function alarmSound() {
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime;
    for (const dt of [0, 0.25]) {
      const o = audioCtx.createOscillator(), gn = audioCtx.createGain();
      o.frequency.value = 1800;
      gn.gain.setValueAtTime(0.15, t0 + dt);
      gn.gain.setValueAtTime(0, t0 + dt + 0.15);
      o.connect(gn).connect(audioCtx.destination);
      o.start(t0 + dt);
      o.stop(t0 + dt + 0.16);
    }
  }

  // ------------------------------------------------------------------ vẽ
  function fitCanvas(c) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return dpr;
  }

  function drawWave() {
    const c = $('wave'), ctx = c.getContext('2d');
    const dpr = fitCanvas(c), W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#13233d';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += W / 12) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += H / 6) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    if (wCount < 2) {
      ctx.fillStyle = '#5b6b88';
      ctx.font = `${14 * dpr}px sans-serif`;
      ctx.fillText('Chưa có dữ liệu sóng…', 12 * dpr, 24 * dpr);
    } else {
      let mn = Infinity, mx = -Infinity;
      const start = (wHead - wCount + WAVE_N) % WAVE_N;
      for (let i = 0; i < wCount; i++) {
        const v = wave[(start + i) % WAVE_N];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      if (mx - mn < 40) { const cMid = (mx + mn) / 2; mn = cMid - 20; mx = cMid + 20; }
      const pad = 0.1 * (mx - mn);
      mn -= pad; mx += pad;
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--wave') || '#3ee08f';
      ctx.lineWidth = 2 * dpr;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const off = WAVE_N - wCount;   // dữ liệu mới nhất ở mép phải
      for (let i = 0; i < wCount; i++) {
        const v = wave[(start + i) % WAVE_N];
        const x = ((off + i) / (WAVE_N - 1)) * W;
        const y = H - ((v - mn) / (mx - mn)) * H;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    if (paused) {
      ctx.fillStyle = '#f5b041';
      ctx.font = `${14 * dpr}px sans-serif`;
      ctx.fillText('TẠM DỪNG', W - 100 * dpr, 22 * dpr);
    }
    requestAnimationFrame(drawWave);
  }

  function drawTrend() {
    const c = $('trend'), ctx = c.getContext('2d');
    const dpr = fitCanvas(c), W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const L = 34 * dpr, R = 34 * dpr, T = 10 * dpr, B = 18 * dpr;
    const pw = W - L - R, ph = H - T - B;
    let bMin = 40, bMax = 160;
    for (const p of trend) if (p.bpm) { bMin = Math.min(bMin, p.bpm - 5); bMax = Math.max(bMax, p.bpm + 5); }
    const sMin = 80, sMax = 100;

    ctx.font = `${11 * dpr}px sans-serif`;
    ctx.strokeStyle = '#13233d';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = T + (ph * i) / 4;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke();
      ctx.fillStyle = '#ff5a7a';
      ctx.fillText(Math.round(bMax - ((bMax - bMin) * i) / 4), 4 * dpr, y + 4 * dpr);
      ctx.fillStyle = '#36c5f0';
      ctx.fillText(Math.round(sMax - ((sMax - sMin) * i) / 4), L + pw + 6 * dpr, y + 4 * dpr);
    }
    ctx.fillStyle = '#5b6b88';
    ctx.fillText('-5 phút', L, H - 4 * dpr);
    ctx.fillText('bây giờ', L + pw - 40 * dpr, H - 4 * dpr);

    const now = Date.now(), span = 300000;
    const line = (key, lo, hi, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      let pen = false;
      for (const p of trend) {
        const v = p[key];
        if (v == null) { pen = false; continue; }
        const x = L + pw * (1 - (now - p.t) / span);
        const y = T + ph * (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo));
        pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        pen = true;
      }
      ctx.stroke();
    };
    line('bpm', bMin, bMax, '#ff5a7a');
    line('spo2', sMin, sMax, '#36c5f0');
  }

  // ------------------------------------------------------------------ nút bấm
  $('cfgForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = {
      cmd: 'cfg',
      bpmLo: parseInt($('bpmLo').value, 10),
      bpmHi: parseInt($('bpmHi').value, 10),
      spo2Lo: parseInt($('spo2Lo').value, 10),
      beep: $('beep').checked,
    };
    if ([c.bpmLo, c.bpmHi, c.spo2Lo].some(Number.isNaN)) { $('cfgMsg').textContent = 'Nhập đủ số'; return; }
    if (c.bpmHi <= c.bpmLo) { $('cfgMsg').textContent = 'Ngưỡng cao phải lớn hơn ngưỡng thấp'; return; }
    $('cfgMsg').textContent = send(c) ? 'Đã gửi ✔' : 'Chưa kết nối!';
    setTimeout(() => ($('cfgMsg').textContent = ''), 2500);
  });

  $('btnMute').onclick = () => send({ cmd: 'mute', v: true });
  $('btnPause').onclick = () => {
    paused = !paused;
    $('btnPause').textContent = paused ? 'Chạy tiếp' : 'Tạm dừng';
  };
  $('btnConnect').onclick = () => {
    const u = $('wsUrl').value.trim();
    if (!u) return;
    store.set('spo2mon.wsUrl', u);
    connect(u);
  };
  $('btnAuto').onclick = async () => {
    store.del('spo2mon.wsUrl');
    connect(await resolveUrl());
  };
  $('webSound').onchange = (e) => {
    if (e.target.checked && !audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    store.set('spo2mon.sound', e.target.checked ? '1' : '0');
  };
  $('btnCsv').onclick = () => {
    const head = 'time,bpm,spo2,finger,R,vbat,bat_percent,alarm_flags\n';
    const body = records.map((r) => r.join(',')).join('\n');
    const blob = new Blob([head + body + '\n'], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'spo2_measure_' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('btnClear').onclick = () => {
    records.length = 0;
    trend.length = 0;
    $('countText').textContent = '0 bản ghi';
    drawTrend();
  };

  // tốc độ mẫu
  setInterval(() => {
    $('rate').textContent = sampleCnt ? `· ${sampleCnt} mẫu/s` : '';
    sampleCnt = 0;
  }, 1000);
  window.addEventListener('resize', drawTrend);


  // ================================================================== HIỆU CHUẨN SpO2
  // Dữ liệu điểm đo được lưu KHÔNG cần SQL:
  //  - mở qua server Node.js  -> file server/data/calibration.json (dùng chung mọi máy)
  //  - mở thẳng từ ESP32/file -> localStorage của trình duyệt (xuất CSV để mang sang máy khác)
  const rBuf = [];               // số đo gần đây {t, R, spo2, bpm, finger}
  let calPts = [];               // {id, time, R, spo2Ref, spo2Dev, prRef, prDev, note, use}
  let espCal = null;             // A, B đang dùng trong ESP32
  let reg = null;                // kết quả hồi quy

  const calWindowMs = () => (serverMode ? 30000 : 15000);   // qua server số đo 5 s/lần
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const calStore = {
    get remote() { return serverMode; },
    async load() {
      if (this.remote) {
        const r = await fetch('/api/cal', { cache: 'no-store' });
        return (await r.json()).points || [];
      }
      return syncLoad('cal', 'spo2mon.cal', byTime);
    },
    saveLocal() { return syncSave('cal', 'spo2mon.cal', calPts, 0, byTime); },
    async add(p) {
      if (this.remote) {
        const r = await fetch('/api/cal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
        if (!r.ok) throw new Error((await r.json()).error || 'Lỗi server');
        calPts.push(await r.json());
      } else { calPts.push(p); await this.saveLocal(); }
    },
    async patch(id, patch) {
      const p = calPts.find((x) => x.id === id);
      if (p) Object.assign(p, patch);
      if (this.remote) await fetch('/api/cal/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      else await this.saveLocal();
    },
    async remove(id) {
      calPts = calPts.filter((x) => x.id !== id);
      if (this.remote) await fetch('/api/cal/' + encodeURIComponent(id), { method: 'DELETE' });
      else await this.saveLocal();
    },
    async replace(pts) {
      if (this.remote) {
        const r = await fetch('/api/cal', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: pts }) });
        calPts = (await r.json()).points;
      } else { calPts = pts; await this.saveLocal(); }
    },
  };

  async function calInit() {
    $('calWinText').textContent = calWindowMs() / 1000;
    $('calStoreText').textContent = calStore.remote
      ? '· lưu trên server (server/data/calibration.json)'
      : devStore.ok() ? '· lưu trong bộ nhớ ESP32 (xem được từ mọi máy)' : '· lưu trong trình duyệt này (nhớ Xuất CSV để giữ lại)';
    try { calPts = await calStore.load(); } catch (e) { calPts = []; }
    renderCal();
  }

  function calOnMeasure(m) {
    const now = Date.now();
    rBuf.push({ t: now, R: m.R, spo2: m.spo2, bpm: m.bpm, finger: m.finger });
    while (rBuf.length && now - rBuf[0].t > 120000) rBuf.shift();
    $('calRnow').textContent = m.R > 0 && m.finger ? m.R.toFixed(3) : '--';
    $('calSdev').textContent = m.spo2 > 0 ? m.spo2 + ' %' : '--';
    $('calPdev').textContent = m.bpm > 0 ? m.bpm : '--';
    const st = calStats();
    if (st) {
      $('calRavg').textContent = st.R.toFixed(3);
      $('calRinfo').textContent = `${st.n} mẫu · dao động ±${(st.cv * 100).toFixed(1)}%`;
    } else {
      $('calRavg').textContent = '--';
      $('calRinfo').textContent = 'chưa đủ mẫu (cần đặt ngón tay)';
    }
  }

  function calStats() {
    const now = Date.now();
    const v = rBuf.filter((x) => now - x.t <= calWindowMs() && x.finger && x.R > 0);
    if (v.length < 2) return null;
    const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    const R = mean(v.map((x) => x.R));
    const sd = Math.sqrt(mean(v.map((x) => (x.R - R) ** 2)));
    const sp = v.filter((x) => x.spo2 > 0).map((x) => x.spo2);
    const pr = v.filter((x) => x.bpm > 0).map((x) => x.bpm);
    return { n: v.length, R, cv: sd / R, spo2: sp.length ? mean(sp) : null, bpm: pr.length ? mean(pr) : null };
  }

  function linreg(pts) {
    const n = pts.length;
    if (n < 2) return null;
    const mx = pts.reduce((s, p) => s + p.R, 0) / n;
    const my = pts.reduce((s, p) => s + p.spo2Ref, 0) / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of pts) {
      const dx = p.R - mx, dy = p.spo2Ref - my;
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
    }
    if (sxx < 1e-12) return null;
    const b = sxy / sxx, a = my - b * mx;
    let sse = 0;
    for (const p of pts) sse += (p.spo2Ref - (a + b * p.R)) ** 2;
    return { a, b, n, r2: syy > 0 ? 1 - sse / syy : 1, rmse: Math.sqrt(sse / n) };
  }

  const fmt = (v, d = 1) => (v == null || Number.isNaN(v) ? '' : Number(v).toFixed(d));

  function renderCal() {
    const used = calPts.filter((p) => p.use && p.R > 0 && p.spo2Ref > 0);
    reg = linreg(used);
    $('regN').textContent = used.length;
    $('regA').textContent = reg ? reg.a.toFixed(3) : '--';
    $('regB').textContent = reg ? reg.b.toFixed(3) : '--';
    $('regR2').textContent = reg ? reg.r2.toFixed(3) : '--';
    $('regRmse').textContent = reg ? reg.rmse.toFixed(2) + ' %' : '--';
    const prs = used.filter((p) => p.prRef > 0 && p.prDev > 0);
    $('regPr').textContent = prs.length
      ? (prs.reduce((s, p) => s + (p.prDev - p.prRef), 0) / prs.length).toFixed(1) + ' BPM' : '--';

    const warn = [];
    if (used.length > 0 && used.length < 8) warn.push(`Mới có ${used.length} điểm, nên có từ 8–10 điểm trở lên.`);
    if (used.length >= 2) {
      const ys = used.map((p) => p.spo2Ref);
      const span = Math.max(...ys) - Math.min(...ys);
      if (span < 5) warn.push(`SpO2 chuẩn chỉ trải ${Math.min(...ys)}–${Math.max(...ys)} %: dải quá hẹp, hệ số B kém tin cậy.`);
    }
    if (used.length >= 2 && !reg) warn.push('Các điểm có R gần như bằng nhau nên chưa tính được hồi quy. Cần đo ở nhiều mức SpO2 khác nhau.');
    if (reg && reg.b > 0) warn.push('B đang dương: bất thường (SpO2 phải giảm khi R tăng). Kiểm tra lại các điểm lệch.');
    $('regWarn').innerHTML = warn.join('<br>');
    $('regWarn').classList.toggle('hidden', warn.length === 0);

    const tb = $('calTable').querySelector('tbody');
    tb.innerHTML = '';
    calPts.forEach((p, i) => {
      const tr = document.createElement('tr');
      if (!p.use) tr.className = 'off';
      const pred = reg && p.R > 0 ? reg.a + reg.b * p.R - p.spo2Ref : null;
      const cells = [
        `<input type="checkbox" data-use="${p.id}" ${p.use ? 'checked' : ''}>`,
        i + 1,
        new Date(p.time).toLocaleString('vi-VN'),
        fmt(p.R, 3), fmt(p.spo2Ref, 0), fmt(p.spo2Dev, 0),
        pred == null ? '' : (pred > 0 ? '+' : '') + pred.toFixed(1),
        fmt(p.prRef, 0), fmt(p.prDev, 0),
      ];
      tr.innerHTML = cells.map((c) => `<td>${c}</td>`).join('');
      const note = document.createElement('td');
      note.className = 'note';
      note.textContent = p.note || '';
      tr.appendChild(note);
      const del = document.createElement('td');
      del.innerHTML = `<button class="del" data-del="${p.id}" title="Xoá">✕</button>`;
      tr.appendChild(del);
      tb.appendChild(tr);
    });
    drawCalPlot();
  }

  function drawCalPlot() {
    const c = $('calPlot');
    if (!c.clientWidth) return;               // tab đang ẩn
    const ctx = c.getContext('2d');
    const dpr = fitCanvas(c), W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const pts = calPts.filter((p) => p.R > 0 && p.spo2Ref > 0);
    let x0 = 0.3, x1 = 1.3, y0 = 80, y1 = 100;
    if (pts.length) {
      x0 = Math.min(x0, Math.min(...pts.map((p) => p.R)) - 0.05);
      x1 = Math.max(x1, Math.max(...pts.map((p) => p.R)) + 0.05);
      y0 = Math.min(y0, Math.min(...pts.map((p) => p.spo2Ref)) - 2);
    }
    const L = 38 * dpr, Rm = 10 * dpr, T = 24 * dpr, B = 28 * dpr, pw = W - L - Rm, ph = H - T - B;
    const X = (v) => L + ((v - x0) / (x1 - x0)) * pw;
    const Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * ph;
    ctx.font = `${11 * dpr}px sans-serif`;
    ctx.strokeStyle = '#13233d';
    ctx.fillStyle = '#5b6b88';
    for (let i = 0; i <= 5; i++) {
      const yv = y0 + ((y1 - y0) * i) / 5, xv = x0 + ((x1 - x0) * i) / 5;
      ctx.beginPath(); ctx.moveTo(L, Y(yv)); ctx.lineTo(L + pw, Y(yv)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(xv), T); ctx.lineTo(X(xv), T + ph); ctx.stroke();
      ctx.fillText(yv.toFixed(0), 4 * dpr, Y(yv) + 4 * dpr);
      ctx.fillText(xv.toFixed(2), X(xv) - 12 * dpr, H - 12 * dpr);
    }
    ctx.fillText('R', L + pw - 8 * dpr, H - 2 * dpr);
    ctx.fillText('SpO2 chuẩn (%)', 4 * dpr, 14 * dpr);

    const line = (a, b, color, dash) => {
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = 2 * dpr; ctx.setLineDash(dash.map((d) => d * dpr));
      ctx.beginPath(); ctx.moveTo(X(x0), Y(a + b * x0)); ctx.lineTo(X(x1), Y(a + b * x1)); ctx.stroke();
      ctx.restore();
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(L, T, pw, ph); ctx.clip();
    if (espCal) line(espCal.a, espCal.b, '#5b6b88', [6, 5]);     // công thức ESP32 đang dùng
    if (reg) line(reg.a, reg.b, '#f5b041', []);                  // đường hồi quy mới
    for (const p of pts) {
      ctx.fillStyle = p.use ? '#36c5f0' : '#3a4a66';
      ctx.beginPath(); ctx.arc(X(p.R), Y(p.spo2Ref), 4.5 * dpr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#f5b041'; ctx.fillText('— hồi quy mới', L + pw - 190 * dpr, 14 * dpr);
    ctx.fillStyle = '#8a9bb8'; ctx.fillText('- - ESP32 đang dùng', L + pw - 105 * dpr, 14 * dpr);
  }

  // ---- lưu điểm
  $('calForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = (t) => { $('calMsg').textContent = t; setTimeout(() => ($('calMsg').textContent = ''), 4000); };
    const sRef = parseFloat($('calSref').value);
    const pRef = parseFloat($('calPref').value);
    if (!(sRef >= 50 && sRef <= 100)) return msg('Nhập SpO2 máy chuẩn (50–100)');
    const st = calStats();
    if (!st || st.n < (serverMode ? 2 : 3)) return msg('Chưa đủ số đo R – đặt ngón tay lên cảm biến và chờ thêm');
    if (st.cv > 0.1 && !confirm(`R đang dao động ±${(st.cv * 100).toFixed(0)}% (tay chưa yên). Vẫn lưu?`)) return;
    const p = {
      id: newId(), time: new Date().toISOString(), R: +st.R.toFixed(4),
      spo2Ref: sRef, spo2Dev: st.spo2 == null ? null : +st.spo2.toFixed(1),
      prRef: Number.isNaN(pRef) ? null : pRef, prDev: st.bpm == null ? null : +st.bpm.toFixed(1),
      note: $('calNote').value.trim(), use: true,
    };
    try {
      await calStore.add(p);
      msg(`Đã lưu điểm #${calPts.length} (R = ${p.R})`);
      $('calSref').value = ''; $('calPref').value = '';
      renderCal();
    } catch (err) { msg('Lỗi: ' + err.message); }
  });

  // ---- bảng: bật/tắt, xoá
  $('calTable').addEventListener('change', async (e) => {
    const id = e.target.dataset.use;
    if (id) { await calStore.patch(id, { use: e.target.checked }); renderCal(); }
  });
  $('calTable').addEventListener('click', async (e) => {
    const id = e.target.dataset.del;
    if (id && confirm('Xoá điểm này?')) { await calStore.remove(id); renderCal(); }
  });

  // ---- gửi xuống ESP32
  $('btnCalSend').onclick = () => {
    if (!reg) return alert('Cần ít nhất 2 điểm (R khác nhau) để tính hồi quy.');
    if (reg.b >= 0 && !confirm('B ≥ 0 là bất thường. Vẫn gửi?')) return;
    const a = +reg.a.toFixed(4), b = +reg.b.toFixed(4);
    if (!confirm(`Gửi công thức SpO2 = ${a} ${b < 0 ? '−' : '+'} ${Math.abs(b)}·R xuống ESP32?`)) return;
    if (!send({ cmd: 'cal', a, b })) alert('Chưa kết nối tới ESP32!');
  };
  $('btnCalReset').onclick = () => {
    if (confirm('Đưa ESP32 về A, B mặc định trong config.h?') && !send({ cmd: 'cal', reset: true })) alert('Chưa kết nối tới ESP32!');
  };

  // ---- CSV
  const CAL_COLS = ['id', 'time', 'R', 'spo2Ref', 'spo2Dev', 'prRef', 'prDev', 'note', 'use'];
  $('btnCalCsv').onclick = () => {
    const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
    const body = calPts.map((p) => CAL_COLS.map((k) => q(p[k])).join(',')).join('\n');
    const blob = new Blob(['﻿' + CAL_COLS.join(',') + '\n' + body + '\n'], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'spo2_calibration_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  function parseCsv(text) {
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',' || ch === ';') { row.push(cur); cur = ''; }
      else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
  }

  $('calFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const rows = parseCsv((await f.text()).replace(/^﻿/, ''));
    e.target.value = '';
    if (rows.length < 2) return alert('File không có dữ liệu');
    const head = rows[0].map((h) => h.trim());
    const idx = (k) => head.indexOf(k);
    if (idx('R') < 0 || idx('spo2Ref') < 0) return alert('File cần có cột "R" và "spo2Ref" (xuất từ tab này)');
    const num = (v) => (v == null || v.trim() === '' || Number.isNaN(+v) ? null : +v);
    const pts = rows.slice(1).map((r) => ({
      id: (idx('id') >= 0 && r[idx('id')]) || newId(),
      time: (idx('time') >= 0 && r[idx('time')]) || new Date().toISOString(),
      R: num(r[idx('R')]), spo2Ref: num(r[idx('spo2Ref')]),
      spo2Dev: idx('spo2Dev') >= 0 ? num(r[idx('spo2Dev')]) : null,
      prRef: idx('prRef') >= 0 ? num(r[idx('prRef')]) : null,
      prDev: idx('prDev') >= 0 ? num(r[idx('prDev')]) : null,
      note: idx('note') >= 0 ? r[idx('note')] || '' : '',
      use: idx('use') >= 0 ? !/^(false|0)$/i.test((r[idx('use')] || '').trim()) : true,
    })).filter((p) => p.R > 0 && p.spo2Ref > 0);
    const mode = calPts.length && confirm(`Đọc được ${pts.length} điểm.\nOK = GỘP vào dữ liệu hiện có, Cancel = THAY THẾ toàn bộ`);
    const ids = new Set(calPts.map((p) => p.id));
    await calStore.replace(mode ? calPts.concat(pts.filter((p) => !ids.has(p.id))) : pts);
    renderCal();
  };

  $('btnCalClear').onclick = async () => {
    if (calPts.length && confirm(`Xoá toàn bộ ${calPts.length} điểm? (nên Xuất CSV trước)`)) {
      await calStore.replace([]);
      renderCal();
    }
  };


  // ================================================================== ĐÁNH GIÁ SAI SỐ
  // So sánh thiết bị với máy tham chiếu SAU khi hiệu chuẩn (bộ dữ liệu riêng, không dùng lại điểm hiệu chuẩn).
  // Lưu: qua server -> server/data/validation.json ; mở thẳng ESP32 -> localStorage
  let valPts = [];
  const escV = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  const valStore = {
    get remote() { return serverMode; },
    async load() {
      if (this.remote) return (await (await fetch('/api/val', { cache: 'no-store' })).json()).points || [];
      return syncLoad('val', 'spo2mon.val', byTime);
    },
    saveLocal() { return syncSave('val', 'spo2mon.val', valPts, 0, byTime); },
    async add(p) {
      if (this.remote) {
        const r = await fetch('/api/val', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
        if (!r.ok) throw new Error((await r.json()).error || 'Lỗi server');
        valPts.push(await r.json());
      } else { valPts.push(p); await this.saveLocal(); }
    },
    async patch(id, patch) {
      const p = valPts.find((x) => x.id === id);
      if (p) Object.assign(p, patch);
      if (this.remote) await fetch('/api/val/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      else await this.saveLocal();
    },
    async remove(id) {
      valPts = valPts.filter((x) => x.id !== id);
      if (this.remote) await fetch('/api/val/' + encodeURIComponent(id), { method: 'DELETE' });
      else await this.saveLocal();
    },
    async replace(pts) {
      if (this.remote) {
        const r = await fetch('/api/val', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: pts }) });
        valPts = (await r.json()).points;
      } else { valPts = pts; await this.saveLocal(); }
    },
  };

  async function valInit() {
    $('valWinText').textContent = calWindowMs() / 1000;
    $('valStoreText').textContent = valStore.remote
      ? '· lưu trên server (server/data/validation.json)'
      : devStore.ok() ? '· lưu trong bộ nhớ ESP32 (xem được từ mọi máy)' : '· lưu trong trình duyệt này (nhớ Xuất CSV để giữ lại)';
    try { valPts = await valStore.load(); } catch (e) { valPts = []; }
    renderVal();
  }

  function valOnMeasure() {
    const st = calStats();
    $('valPdev').textContent = st && st.bpm != null ? st.bpm.toFixed(0) : '--';
    $('valSdev').textContent = st && st.spo2 != null ? st.spo2.toFixed(0) + ' %' : '--';
    $('valInfo').textContent = st ? `${st.n} mẫu trong ${calWindowMs() / 1000} s` : 'đặt ngón tay lên cảm biến';
    $('valModel').textContent = espCal ? `A = ${(+espCal.a).toFixed(2)}, B = ${(+espCal.b).toFixed(2)}` : '';
  }

  // Thống kê sai số cho 1 cặp cột (dev − ref)
  function errStats(pts, devK, refK, tol) {
    const e = pts.filter((p) => p[devK] > 0 && p[refK] > 0).map((p) => ({ d: p[devK] - p[refK], m: (p[devK] + p[refK]) / 2 }));
    const n = e.length;
    if (!n) return { n: 0, e };
    const mean = e.reduce((s, x) => s + x.d, 0) / n;
    const sd = n > 1 ? Math.sqrt(e.reduce((s, x) => s + (x.d - mean) ** 2, 0) / (n - 1)) : 0;
    const mae = e.reduce((s, x) => s + Math.abs(x.d), 0) / n;
    const rmse = Math.sqrt(e.reduce((s, x) => s + x.d * x.d, 0) / n);
    const max = Math.max(...e.map((x) => Math.abs(x.d)));
    const within = e.filter((x) => Math.abs(x.d) <= tol + 1e-9).length / n;
    return { n, e, mean, sd, mae, rmse, max, within, tol, pass: rmse <= tol };
  }

  function renderVal() {
    const used = valPts.filter((p) => p.use);
    const tolPr = parseFloat($('valTolPr').value) || 3, tolSp = parseFloat($('valTolSp').value) || 2;
    const sPr = errStats(used, 'prDev', 'prRef', tolPr);
    const sSp = errStats(used, 'spo2Dev', 'spo2Ref', tolSp);
    const sgn = (v, d) => (v > 0 ? '+' : '') + v.toFixed(d);
    const row = (name, s, unit, d) => s.n
      ? `<tr><td>${name}</td><td>${s.n}</td><td>${sgn(s.mean, d)}</td><td>${s.sd.toFixed(d)}</td><td>${s.mae.toFixed(d)}</td>` +
        `<td>${s.rmse.toFixed(d)}</td><td>${s.max.toFixed(d)}</td><td>${(s.within * 100).toFixed(0)} %</td>` +
        `<td class="${s.pass ? 'pass' : 'fail'}">${s.pass ? 'Đạt' : 'Chưa đạt'} (±${s.tol} ${unit})</td></tr>`
      : `<tr><td>${name}</td><td>0</td><td colspan="7" class="muted">chưa có dữ liệu</td></tr>`;
    $('valSum').querySelector('tbody').innerHTML = row('Nhịp mạch (BPM)', sPr, 'BPM', 1) + row('SpO2 (%)', sSp, '%', 1);

    const tb = $('valTable').querySelector('tbody');
    tb.innerHTML = '';
    valPts.forEach((p, i) => {
      const tr = document.createElement('tr');
      if (!p.use) tr.className = 'off';
      const err = (a, b) => (a > 0 && b > 0 ? (a - b > 0 ? '+' : '') + (a - b).toFixed(0) : '');
      const cells = [
        `<input type="checkbox" data-vuse="${p.id}" ${p.use ? 'checked' : ''}>`,
        i + 1, new Date(p.time).toLocaleString('vi-VN'), escV(p.name),
        fmt(p.prDev, 0), fmt(p.prRef, 0), err(p.prDev, p.prRef),
        fmt(p.spo2Dev, 0), fmt(p.spo2Ref, 0), err(p.spo2Dev, p.spo2Ref),
      ];
      tr.innerHTML = cells.map((c) => `<td>${c}</td>`).join('');
      const note = document.createElement('td');
      note.className = 'note';
      note.textContent = p.note || '';
      tr.appendChild(note);
      const del = document.createElement('td');
      del.innerHTML = `<button class="del" data-vdel="${p.id}" title="Xoá">✕</button>`;
      tr.appendChild(del);
      tb.appendChild(tr);
    });
    drawBA($('valBaPr'), sPr, 'PR (BPM)');
    drawBA($('valBaSp'), sSp, 'SpO2 (%)');
  }

  // Biểu đồ Bland–Altman
  function drawBA(c, s, title) {
    if (!c.clientWidth) return;               // tab đang ẩn
    const ctx = c.getContext('2d');
    const dpr = fitCanvas(c), W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.font = `${11 * dpr}px sans-serif`;
    ctx.fillStyle = '#8a9bb8';
    ctx.fillText(title + ': thiết bị − tham chiếu', 4 * dpr, 13 * dpr);
    if (!s.n) { ctx.fillText('chưa có dữ liệu', W / 2 - 40 * dpr, H / 2); return; }
    const ms = s.e.map((x) => x.m), ds = s.e.map((x) => x.d);
    const lo = s.mean - 1.96 * s.sd, hi = s.mean + 1.96 * s.sd;
    let x0 = Math.min(...ms), x1 = Math.max(...ms);
    if (x1 - x0 < 4) { const cx = (x0 + x1) / 2; x0 = cx - 2; x1 = cx + 2; }
    const padX = (x1 - x0) * 0.1; x0 -= padX; x1 += padX;
    let y0 = Math.min(lo, -s.tol, ...ds), y1 = Math.max(hi, s.tol, ...ds);
    const padY = (y1 - y0) * 0.12 || 1; y0 -= padY; y1 += padY;
    const L = 34 * dpr, Rm = 16 * dpr, T = 22 * dpr, B = 22 * dpr, pw = W - L - Rm, ph = H - T - B;
    const X = (v) => L + ((v - x0) / (x1 - x0)) * pw;
    const Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * ph;
    ctx.strokeStyle = '#13233d'; ctx.fillStyle = '#5b6b88';
    for (let i = 0; i <= 4; i++) {
      const yv = y0 + ((y1 - y0) * i) / 4, xv = x0 + ((x1 - x0) * i) / 4;
      ctx.beginPath(); ctx.moveTo(L, Y(yv)); ctx.lineTo(L + pw, Y(yv)); ctx.stroke();
      ctx.fillText(yv.toFixed(1), 2 * dpr, Y(yv) + 4 * dpr);
      ctx.fillText(xv.toFixed(0), X(xv) - 8 * dpr, H - 6 * dpr);
    }
    const hline = (v, color, dash, label) => {
      ctx.save();
      ctx.strokeStyle = color; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash(dash.map((d) => d * dpr));
      ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(L + pw, Y(v)); ctx.stroke();
      ctx.restore();
      if (label) { ctx.fillStyle = color; ctx.fillText(label, L + pw - ctx.measureText(label).width - 2 * dpr, Y(v) - 3 * dpr); }
    };
    hline(0, '#3a4a66', [], '');
    hline(s.tol, '#2e6b46', [2, 3], '+' + s.tol);
    hline(-s.tol, '#2e6b46', [2, 3], '−' + s.tol);
    hline(s.mean, '#f5b041', [], 'TB ' + (s.mean > 0 ? '+' : '') + s.mean.toFixed(1));
    if (s.n > 1) {
      hline(hi, '#ff7a7a', [6, 4], '+1,96SD ' + hi.toFixed(1));
      hline(lo, '#ff7a7a', [6, 4], '−1,96SD ' + lo.toFixed(1));
    }
    ctx.fillStyle = '#36c5f0';
    for (const x of s.e) { ctx.beginPath(); ctx.arc(X(x.m), Y(x.d), 4 * dpr, 0, Math.PI * 2); ctx.fill(); }
  }

  $('valForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = (t) => { $('valMsg').textContent = t; setTimeout(() => ($('valMsg').textContent = ''), 4000); };
    const sRef = parseFloat($('valSref').value), pRef = parseFloat($('valPref').value);
    const hasS = sRef >= 50 && sRef <= 100, hasP = pRef >= 30 && pRef <= 250;
    if (!hasS && !hasP) return msg('Nhập SpO2 hoặc PR của máy tham chiếu');
    const st = calStats();
    if (!st || st.n < (serverMode ? 2 : 3)) return msg('Chưa đủ số đo của thiết bị – đặt ngón tay và chờ thêm');
    if ((hasS && st.spo2 == null) || (hasP && st.bpm == null)) return msg('Thiết bị chưa ra số đo ổn định – chờ thêm');
    const p = {
      id: newId(), time: new Date().toISOString(), name: $('valName').value.trim(),
      spo2Dev: hasS ? Math.round(st.spo2) : null, spo2Ref: hasS ? sRef : null,     // làm tròn như số hiển thị trên máy
      prDev: hasP ? Math.round(st.bpm) : null, prRef: hasP ? pRef : null,
      R: +st.R.toFixed(4), a: espCal ? +espCal.a : null, b: espCal ? +espCal.b : null,
      note: $('valNote').value.trim(), use: true,
    };
    try {
      await valStore.add(p);
      msg(`Đã lưu lần đo #${valPts.length}`);
      $('valSref').value = ''; $('valPref').value = '';
      renderVal();
    } catch (err) { msg('Lỗi: ' + err.message); }
  });

  $('valTable').addEventListener('change', async (e) => {
    const id = e.target.dataset.vuse;
    if (id) { await valStore.patch(id, { use: e.target.checked }); renderVal(); }
  });
  $('valTable').addEventListener('click', async (e) => {
    const id = e.target.dataset.vdel;
    if (id && confirm('Xoá lần đo này?')) { await valStore.remove(id); renderVal(); }
  });
  $('valTolPr').oninput = renderVal;
  $('valTolSp').oninput = renderVal;

  const VAL_COLS = ['id', 'time', 'name', 'prDev', 'prRef', 'spo2Dev', 'spo2Ref', 'R', 'a', 'b', 'note', 'use'];
  $('btnValCsv').onclick = () => {
    const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
    const body = valPts.map((p) => VAL_COLS.map((k) => q(p[k])).join(',')).join('\n');
    const blob = new Blob(['﻿' + VAL_COLS.join(',') + '\n' + body + '\n'], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'spo2_validation_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('valFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const rows = parseCsv((await f.text()).replace(/^﻿/, ''));
    e.target.value = '';
    if (rows.length < 2) return alert('File không có dữ liệu');
    const head = rows[0].map((h) => h.trim());
    const idx = (k) => head.indexOf(k);
    if (idx('prRef') < 0 && idx('spo2Ref') < 0) return alert('File cần có cột "prRef" hoặc "spo2Ref" (xuất từ tab này)');
    const num = (v) => (v == null || v.trim() === '' || Number.isNaN(+v) ? null : +v);
    const get = (r, k) => (idx(k) >= 0 ? r[idx(k)] : undefined);
    const pts = rows.slice(1).map((r) => ({
      id: get(r, 'id') || newId(), time: get(r, 'time') || new Date().toISOString(), name: get(r, 'name') || '',
      prDev: num(get(r, 'prDev')), prRef: num(get(r, 'prRef')),
      spo2Dev: num(get(r, 'spo2Dev')), spo2Ref: num(get(r, 'spo2Ref')),
      R: num(get(r, 'R')), a: num(get(r, 'a')), b: num(get(r, 'b')),
      note: get(r, 'note') || '', use: !/^(false|0)$/i.test((get(r, 'use') || '').trim()),
    })).filter((p) => (p.prDev > 0 && p.prRef > 0) || (p.spo2Dev > 0 && p.spo2Ref > 0));
    const mode = valPts.length && confirm(`Đọc được ${pts.length} lần đo.\nOK = GỘP vào dữ liệu hiện có, Cancel = THAY THẾ toàn bộ`);
    const ids = new Set(valPts.map((p) => p.id));
    await valStore.replace(mode ? valPts.concat(pts.filter((p) => !ids.has(p.id))) : pts);
    renderVal();
  };
  $('btnValClear').onclick = async () => {
    if (valPts.length && confirm(`Xoá toàn bộ ${valPts.length} lần đo? (nên Xuất CSV trước)`)) {
      await valStore.replace([]);
      renderVal();
    }
  };


  // ================================================================== PHIẾU KẾT QUẢ
  // SpO2 trên phiếu tính lại từ R theo công thức hồi quy tuyến tính SpO2 = A + B·R
  // Phiếu lưu: qua server -> server/data/reports.json ; mở thẳng ESP32 -> localStorage
  const PLACE = 'Hà Nội';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let rpCur = null;            // phiếu đang hiển thị
  let rpList = [];
  let rpRun = null;            // phiên đo đang chạy {t0, dur, samples:[]}

  const repSort = (a, b) => String(b.created || '').localeCompare(String(a.created || ''));
  const REP_DEV_MAX = 25;     // flash ESP32 giữ tối đa 25 phiếu mới nhất (trình duyệt vẫn giữ đủ)
  const repStore = {
    get remote() { return serverMode; },
    async list() {
      if (this.remote) return (await (await fetch('/api/reports', { cache: 'no-store' })).json()).items || [];
      return syncLoad('rep', 'spo2mon.reports', repSort);
    },
    async save(r) {
      if (this.remote) {
        const res = await fetch('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) });
        if (!res.ok) throw new Error('Lỗi server');
      }
      const i = rpList.findIndex((x) => x.id === r.id);
      if (i >= 0) rpList[i] = r; else rpList.unshift(r);
      if (!this.remote) await syncSave('rep', 'spo2mon.reports', rpList, REP_DEV_MAX, repSort);
    },
    async remove(id) {
      if (this.remote) await fetch('/api/reports/' + encodeURIComponent(id), { method: 'DELETE' });
      rpList = rpList.filter((x) => x.id !== id);
      if (!this.remote) await syncSave('rep', 'spo2mon.reports', rpList, REP_DEV_MAX, repSort);
    },
  };

  // Công thức đang chọn để tính SpO2 cho phiếu
  function currentModel() {
    if ($('rpModel').value === 'reg' && reg) {
      return { src: 'reg', a: reg.a, b: reg.b, n: reg.n, r2: reg.r2, rmse: reg.rmse };
    }
    if (espCal) return { src: 'esp', a: espCal.a, b: espCal.b };
    return null;
  }
  function updateModelText() {
    const m = currentModel();
    const f = (x) => `SpO2 = ${x.a.toFixed(3)} ${x.b < 0 ? '−' : '+'} ${Math.abs(x.b).toFixed(3)}·R`;
    if (!m) $('rpModelText').textContent = 'Chưa có công thức (chưa nối ESP32 và chưa có dữ liệu hiệu chuẩn).';
    else if (m.src === 'reg') $('rpModelText').textContent = `${f(m)}  ·  n = ${m.n}, R² = ${m.r2.toFixed(3)}`;
    else $('rpModelText').textContent = f(m) + ($('rpModel').value === 'reg' ? '  (chưa đủ dữ liệu hiệu chuẩn → dùng công thức ESP32)' : '');
  }
  $('rpModel').onchange = updateModelText;

  // Đánh giá theo khoảng tham chiếu thông dụng (chỉ mang tính tham khảo)
  function evalSpo2(v) {
    if (v == null) return ['—', ''];
    if (v >= 95) return ['Bình thường', 'flag-ok'];
    if (v >= 92) return ['Thấp hơn bình thường', 'flag-warn'];
    return ['Thấp', 'flag-bad'];
  }
  function evalPr(v) {
    if (v == null) return ['—', ''];
    if (v < 60) return ['Chậm', 'flag-warn'];
    if (v > 100) return ['Nhanh', 'flag-warn'];
    return ['Bình thường', 'flag-ok'];
  }
  function conclusion(r) {
    if (!r.res) return '';
    const s = r.res.spo2.mean, p = r.res.pr.mean;
    const parts = [];
    if (s != null) {
      if (s >= 95) parts.push(`Độ bão hòa oxy máu (SpO₂ ${s}%) trong giới hạn bình thường.`);
      else if (s >= 92) parts.push(`SpO₂ ${s}% thấp hơn mức bình thường, nên nghỉ ngơi và đo lại; nếu vẫn thấp hoặc có khó thở cần đi khám.`);
      else parts.push(`SpO₂ ${s}% ở mức thấp, cần được nhân viên y tế đánh giá sớm.`);
    }
    if (p != null) {
      if (p < 60) parts.push(`Nhịp mạch ${p} lần/phút chậm hơn khoảng tham chiếu (có thể gặp ở người luyện tập thể thao).`);
      else if (p > 100) parts.push(`Nhịp mạch ${p} lần/phút nhanh hơn khoảng tham chiếu, nên nghỉ ngơi 5–10 phút rồi đo lại.`);
      else parts.push(`Nhịp mạch ${p} lần/phút trong giới hạn bình thường.`);
    }
    if (r.res.quality === 'Kém') parts.push('Tín hiệu đo dao động nhiều, kết quả có thể chưa chính xác.');
    return parts.join(' ');
  }

  function readForm() {
    return {
      name: $('rpName').value.trim(), year: $('rpYear').value.trim(), sex: $('rpSex').value,
      addr: $('rpAddr').value.trim(), reason: $('rpReason').value.trim(),
      operator: $('rpOperator').value.trim(), note: $('rpNote').value.trim(),
    };
  }
  function fillForm(r) {
    $('rpName').value = r.name || ''; $('rpYear').value = r.year || ''; $('rpSex').value = r.sex || '';
    $('rpAddr').value = r.addr || ''; $('rpReason').value = r.reason || '';
    $('rpOperator').value = r.operator || ''; $('rpNote').value = r.note || '';
  }
  function newReport() {
    const d = new Date();
    const p2 = (x) => String(x).padStart(2, '0');
    const code = `RPT-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    return { id: newId(), code, created: d.toISOString(), res: null, saved: false };
  }

  // ---- đo
  function repOnMeasure(m) {
    if (!rpRun) return;
    const el = (Date.now() - rpRun.t0) / 1000;
    if (m.finger && m.R > 0) rpRun.samples.push({ R: m.R, pr: m.bpm > 0 ? m.bpm : null });
    else rpRun.lost++;
    $('rpBar').style.width = Math.min(100, (el / rpRun.dur) * 100) + '%';
    $('rpStatus').textContent = m.finger
      ? `Đang đo… ${Math.floor(el)}/${rpRun.dur} s · ${rpRun.samples.length} mẫu`
      : `⚠ Không thấy ngón tay! Đặt lại ngón tay (${Math.floor(el)}/${rpRun.dur} s)`;
    if (el >= rpRun.dur) finishMeasure();
  }

  function finishMeasure() {
    const run = rpRun;
    rpRun = null;
    $('btnRpStart').textContent = 'Bắt đầu đo';
    const model = run.model;
    const minN = serverMode ? 3 : 5;
    if (run.samples.length < minN) {
      $('rpStatus').textContent = `Không đủ dữ liệu (${run.samples.length} mẫu hợp lệ). Giữ ngón tay yên trên cảm biến và đo lại.`;
      $('rpBar').style.width = '0';
      return;
    }
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const Rs = run.samples.map((x) => x.R);
    const sp = Rs.map((R) => Math.min(100, model.a + model.b * R));
    const prs = run.samples.map((x) => x.pr).filter((x) => x != null);
    const Rm = mean(Rs);
    const cv = Math.sqrt(mean(Rs.map((x) => (x - Rm) ** 2))) / Rm;
    // ảnh sóng PPG 6 s cuối (giảm còn 300 điểm)
    const wv = [];
    const start = (wHead - wCount + WAVE_N) % WAVE_N;
    for (let i = 0; i < wCount; i += 2) wv.push(Math.round(wave[(start + i) % WAVE_N]));
    rpCur.res = {
      time: new Date(run.t0).toISOString(), dur: run.dur, n: run.samples.length,
      spo2: { mean: Math.round(mean(sp)), min: Math.round(Math.min(...sp)), max: Math.round(Math.max(...sp)) },
      pr: prs.length ? { mean: Math.round(mean(prs)), min: Math.round(Math.min(...prs)), max: Math.round(Math.max(...prs)) } : { mean: null, min: null, max: null },
      R: +Rm.toFixed(4), cv: +cv.toFixed(4),
      quality: cv < 0.05 ? 'Tốt' : cv < 0.1 ? 'Trung bình' : 'Kém',
      model, wave: wv,
    };
    rpCur.saved = false;
    $('rpBar').style.width = '100%';
    $('rpStatus').textContent = `Xong: ${run.samples.length} mẫu. Kiểm tra phiếu rồi bấm Lưu phiếu / In.`;
    renderSlip();
  }

  $('btnRpStart').onclick = () => {
    if (rpRun) {                                        // đang đo -> dừng
      rpRun = null;
      $('btnRpStart').textContent = 'Bắt đầu đo';
      $('rpStatus').textContent = 'Đã dừng.';
      $('rpBar').style.width = '0';
      return;
    }
    const model = currentModel();
    if (!model) return alert('Chưa có công thức SpO2: cần nối ESP32 hoặc có dữ liệu hiệu chuẩn.');
    if (!ws || ws.readyState !== WebSocket.OPEN) return alert('Chưa kết nối tới thiết bị!');
    if (rpCur.res && !rpCur.saved && !confirm('Phiếu hiện tại chưa lưu, đo lại sẽ ghi đè kết quả. Tiếp tục?')) return;
    rpRun = { t0: Date.now(), dur: +$('rpDur').value, samples: [], lost: 0, model };
    $('btnRpStart').textContent = 'Dừng';
    $('rpBar').style.width = '0';
    $('rpStatus').textContent = 'Đang đo… giữ yên ngón tay';
  };

  $('btnRpSave').onclick = async () => {
    if (!rpCur.res) return alert('Chưa có kết quả đo.');
    Object.assign(rpCur, readForm(), { conclusion: conclusion(rpCur) });
    if (!rpCur.name && !confirm('Chưa nhập họ tên. Vẫn lưu?')) return;
    try {
      rpCur.saved = true;
      await repStore.save(JSON.parse(JSON.stringify(rpCur)));
      $('rpStatus').textContent = `Đã lưu phiếu ${rpCur.code}.`;
      renderRpList();
    } catch (e) { rpCur.saved = false; alert('Không lưu được: ' + e.message); }
  };
  $('btnRpPrint').onclick = () => {
    Object.assign(rpCur, readForm());
    renderSlip();
    setTimeout(() => window.print(), 100);
  };
  $('btnRpNew').onclick = () => {
    if (rpCur.res && !rpCur.saved && !confirm('Phiếu hiện tại chưa lưu. Tạo phiếu mới?')) return;
    rpCur = newReport();
    fillForm({ operator: $('rpOperator').value, reason: $('rpReason').value });
    $('rpBar').style.width = '0';
    $('rpStatus').textContent = 'Phiếu mới. Nhập thông tin rồi bấm Bắt đầu đo.';
    renderSlip();
    renderRpList();
  };
  ['rpName', 'rpYear', 'rpSex', 'rpAddr', 'rpReason', 'rpOperator', 'rpNote'].forEach((id) =>
    $(id).addEventListener('input', () => { Object.assign(rpCur, readForm()); rpCur.saved = false; renderSlip(); }));

  // ---- danh sách phiếu
  function renderRpList() {
    const box = $('rpList');
    if (!rpList.length) { box.innerHTML = '<div class="muted">Chưa có phiếu nào.</div>'; return; }
    box.innerHTML = rpList.map((r) => `
      <div class="rpitem${rpCur && r.id === rpCur.id ? ' active' : ''}">
        <div class="info"><b>${esc(r.name || '(chưa có tên)')}</b>
          <span class="muted">${esc(r.code)} · SpO₂ ${r.res?.spo2?.mean ?? '--'}% · PR ${r.res?.pr?.mean ?? '--'}</span></div>
        <button data-open="${esc(r.id)}">Xem</button>
        <button data-rdel="${esc(r.id)}" title="Xoá">✕</button>
      </div>`).join('');
  }
  $('rpList').addEventListener('click', async (e) => {
    const o = e.target.dataset.open, d = e.target.dataset.rdel;
    if (o) {
      const r = rpList.find((x) => x.id === o);
      if (!r) return;
      rpCur = JSON.parse(JSON.stringify(r));
      fillForm(rpCur);
      $('rpStatus').textContent = `Đang xem phiếu ${rpCur.code}.`;
      renderSlip(); renderRpList();
    }
    if (d && confirm('Xoá phiếu này?')) {
      await repStore.remove(d);
      if (rpCur.id === d) rpCur.saved = false;
      renderRpList();
    }
  });

  async function repReload() {
    try { rpList = await repStore.list(); } catch (e) { return; }
    rpList.sort(repSort);
    renderRpList();
  }

  async function repInit() {
    rpCur = newReport();
    $('rpStoreText').textContent = repStore.remote ? '· lưu trên server' : devStore.ok() ? '· lưu trong bộ nhớ ESP32 (25 phiếu mới nhất)' : '· lưu trong trình duyệt này';
    try { rpList = await repStore.list(); } catch (e) { rpList = []; }
    rpList.sort((a, b) => (b.created || '').localeCompare(a.created || ''));
    renderRpList();
    updateModelText();
    renderSlip();
  }

  // ---- vẽ phiếu
  function renderSlip() {
    const r = rpCur;
    if (!r) return;
    const f = Object.assign({}, r, rpCur.saved ? {} : readForm());
    const res = r.res;
    const now = res ? new Date(res.time) : new Date();
    const p2 = (x) => String(x).padStart(2, '0');
    const age = f.year && +f.year > 1900 ? now.getFullYear() - +f.year : null;
    const dots = (v, w = 160) => (v ? `<span class="dots">${esc(v)}</span>` : `<span class="dots" style="min-width:${w}px">&nbsp;</span>`);
    const [sEv, sCls] = evalSpo2(res?.spo2.mean);
    const [pEv, pCls] = evalPr(res?.pr.mean);
    const val = (v, unit = '') => (v == null ? '<span class="empty">—</span>' : esc(v) + unit);
    const range = (o) => (o && o.min != null ? `${o.min} – ${o.max}` : '<span class="empty">—</span>');
    const m = res?.model;
    const formula = m
      ? `SpO₂ = ${m.a.toFixed(3)} ${m.b < 0 ? '−' : '+'} ${Math.abs(m.b).toFixed(3)} × R`
      : 'SpO₂ = A + B × R';
    const method = !m ? 'Công thức sẽ được ghi khi có kết quả đo.'
      : m.src === 'reg'
        ? `Hệ số A, B xác định bằng hồi quy tuyến tính (bình phương tối thiểu) từ ${m.n} điểm đo đối chiếu với máy đo SpO₂ thương mại; R² = ${m.r2.toFixed(3)}, sai số RMSE = ${m.rmse.toFixed(2)} %.${m.n < 8 ? ' (Hiệu chuẩn sơ bộ, số điểm còn ít.)' : ''}`
        : 'Hệ số A, B là công thức đang lưu trong thiết bị (ESP32).';
    const concl = res ? conclusion(Object.assign({}, r, f)) : '';

    $('slip').innerHTML = `
      <div class="sh">
        <div class="l">TRƯỜNG ĐẠI HỌC GIAO THÔNG VẬN TẢI<small>Ngành Kỹ thuật điện tử - viễn thông</small><small>Đồ án Điện tử y sinh</small></div>
        <div class="r">Số phiếu: <b>${esc(r.code)}</b><br>Mã thiết bị: ${esc(($('devText').textContent || '').split('·')[0].trim() || 'ESP32-MAX30102')}</div>
      </div>
      <h2>PHIẾU KẾT QUẢ ĐO SpO₂ VÀ NHỊP MẠCH</h2>
      <div class="sub">(Pulse Oximetry Report)</div>

      <h3>I. Thông tin người được đo</h3>
      <div class="info">
        <div class="full">Họ và tên: ${f.name ? `<b>${esc(f.name.toUpperCase())}</b>` : dots('', 300)}</div>
        <div>Năm sinh: ${dots(f.year, 80)}${age != null ? ` (${age} tuổi)` : ''}</div>
        <div>Giới tính: ${dots(f.sex, 80)}</div>
        <div class="full">Địa chỉ / Lớp: ${dots(f.addr, 300)}</div>
        <div class="full">Lý do đo: ${dots(f.reason, 300)}</div>
      </div>

      <h3>II. Kết quả đo</h3>
      <div>Thời điểm đo: ${res ? `${p2(now.getHours())}:${p2(now.getMinutes())} ngày ${p2(now.getDate())}/${p2(now.getMonth() + 1)}/${now.getFullYear()}` : dots('', 160)}
        &nbsp;·&nbsp; Thời gian đo: ${res ? res.dur + ' giây' : '—'} &nbsp;·&nbsp; Số mẫu: ${res ? res.n : '—'}</div>
      <table>
        <thead><tr><th style="width:34px">STT</th><th>Chỉ số</th><th style="width:72px">Kết quả</th><th style="width:66px">Đơn vị</th><th style="width:92px">Khoảng tham chiếu</th><th style="width:112px">Đánh giá</th></tr></thead>
        <tbody>
          <tr><td class="c">1</td><td>Độ bão hòa oxy máu SpO₂ (trung bình)</td><td class="c"><b>${val(res?.spo2.mean)}</b></td><td class="c">%</td><td class="c">95 – 100</td><td class="c ${sCls}">${sEv}</td></tr>
          <tr><td class="c">2</td><td>SpO₂ thấp nhất – cao nhất</td><td class="c">${range(res?.spo2)}</td><td class="c">%</td><td></td><td></td></tr>
          <tr><td class="c">3</td><td>Nhịp mạch PR (trung bình)</td><td class="c"><b>${val(res?.pr.mean)}</b></td><td class="c">lần/phút</td><td class="c">60 – 100</td><td class="c ${pCls}">${pEv}</td></tr>
          <tr><td class="c">4</td><td>Nhịp mạch thấp nhất – cao nhất</td><td class="c">${range(res?.pr)}</td><td class="c">lần/phút</td><td></td><td></td></tr>
          <tr><td class="c">5</td><td>Tỉ số R = (AC/DC)<sub>đỏ</sub> / (AC/DC)<sub>hồng ngoại</sub></td><td class="c">${val(res?.R)}</td><td class="c">–</td><td></td><td></td></tr>
          <tr><td class="c">6</td><td>Chất lượng tín hiệu (độ dao động của R)</td><td class="c">${res ? '±' + (res.cv * 100).toFixed(1) + ' %' : val(null)}</td><td class="c">–</td><td class="c">&lt; 5 %</td><td class="c ${res ? (res.quality === 'Tốt' ? 'flag-ok' : res.quality === 'Kém' ? 'flag-bad' : 'flag-warn') : ''}">${res ? res.quality : '—'}</td></tr>
        </tbody>
      </table>
      <div style="margin-top:8px">Dạng sóng PPG (kênh hồng ngoại, khoảng 6 giây cuối phiên đo):</div>
      <canvas id="slipWave"></canvas>

      <h3>III. Phương pháp tính SpO₂</h3>
      <div class="formula"><b>${formula}</b></div>
      <div style="font-size:13.5px">${method}</div>

      <h3>IV. Kết luận</h3>
      <div class="concl">${concl ? esc(concl) : '<span class="empty">(Tự động điền sau khi đo)</span>'}${f.note ? `<br><i>Nhận xét: ${esc(f.note)}</i>` : ''}</div>

      <div class="sign">
        <div class="date">${PLACE}, ngày ${p2(now.getDate())} tháng ${p2(now.getMonth() + 1)} năm ${now.getFullYear()}</div>
        <div><div class="who">NGƯỜI ĐƯỢC ĐO</div><i>(Ký, ghi rõ họ tên)</i><div class="space"></div>${esc(f.name)}</div>
        <div><div class="who">NGƯỜI ĐO</div><i>(Ký, ghi rõ họ tên)</i><div class="space"></div>${esc(f.operator)}</div>
      </div>
      <div class="foot">Thiết bị: ESP32 DevKit V1 + cảm biến MAX30102, đo phản xạ tại đầu ngón tay. Khoảng tham chiếu áp dụng cho người trưởng thành khi nghỉ ngơi.
        Kết quả chỉ có giá trị tham khảo trong phạm vi đồ án học tập, không thay thế chẩn đoán của bác sĩ.</div>`;
    drawSlipWave(res?.wave);
  }

  function drawSlipWave(data) {
    const c = $('slipWave');
    if (!c || !c.clientWidth) return;
    const ctx = c.getContext('2d');
    const dpr = fitCanvas(c), W = c.width, H = c.height;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#f0c8c8'; ctx.lineWidth = 1;          // lưới kiểu giấy monitor
    for (let x = 0; x < W; x += 20 * dpr) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 20 * dpr) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    if (!data || data.length < 2) {
      ctx.fillStyle = '#999'; ctx.font = `${12 * dpr}px serif`;
      ctx.fillText('(chưa có dữ liệu)', 10 * dpr, 20 * dpr);
      return;
    }
    let mn = Math.min(...data), mx = Math.max(...data);
    if (mx - mn < 40) { const c0 = (mx + mn) / 2; mn = c0 - 20; mx = c0 + 20; }
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * W;
      const y = H - 6 * dpr - ((v - mn) / (mx - mn)) * (H - 12 * dpr);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
  window.addEventListener('resize', () => { if (!$('tab-report').classList.contains('hidden')) drawSlipWave(rpCur?.res?.wave); });
  window.addEventListener('beforeprint', () => drawSlipWave(rpCur?.res?.wave));

  // ---- chuyển tab
  document.querySelectorAll('.tab').forEach((t) => {
    t.onclick = () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      $('tab-monitor').classList.toggle('hidden', t.dataset.tab !== 'monitor');
      $('tab-cal').classList.toggle('hidden', t.dataset.tab !== 'cal');
      $('tab-val').classList.toggle('hidden', t.dataset.tab !== 'val');
      $('tab-report').classList.toggle('hidden', t.dataset.tab !== 'report');
      if (t.dataset.tab === 'cal') { drawCalPlot(); if (devStore.ok()) calInit(); }        // lấy dữ liệu mới nhất (máy khác có thể vừa thêm)
      else if (t.dataset.tab === 'val') { renderVal(); if (devStore.ok()) valInit(); }
      else if (t.dataset.tab === 'report') { updateModelText(); renderSlip(); if (devStore.ok()) repReload(); }
      else drawTrend();
    };
  });
  window.addEventListener('resize', drawCalPlot);
  window.addEventListener('resize', () => { if (!$('tab-val').classList.contains('hidden')) renderVal(); });

  // ------------------------------------------------------------------ khởi động
  requestAnimationFrame(drawWave);
  drawTrend();
  detectHost().then(() => { calInit(); valInit(); repInit(); return resolveUrl(); }).then(connect);
})();
