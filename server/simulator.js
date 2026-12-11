/* =====================================================================
 *  Giả lập ESP32 – để thử web/server khi CHƯA có phần cứng
 *  Chạy:  npm run sim            (nối tới ws://localhost:3000/esp)
 *         node simulator.js ws://192.168.1.10:3000/esp
 *  Cứ mỗi 60 s sẽ giả lập 15 s SpO2 tụt xuống 89% để thử cảnh báo.
 * ===================================================================== */
const { WebSocket } = require('ws');

const URL = process.argv[2] || 'ws://localhost:3000/esp';
const cfg = { t: 'cfg', bpmLo: 50, bpmHi: 120, spo2Lo: 92, beep: true, a: 110, b: -25, aDef: 110, bDef: -25, linear: 1 };
let mute = false;
let ws;

function ppg(phase) {
  // đỉnh tâm thu + sóng dội (dicrotic)
  const g = (x, m, s) => Math.exp(-(((x - m) / s) ** 2));
  return 650 * g(phase, 0.15, 0.07) + 220 * g(phase, 0.45, 0.09) - 180;
}

function start() {
  ws = new WebSocket(URL);
  let timer = null;
  ws.on('open', () => {
    console.log('[SIM] đã nối', URL);
    ws.send(JSON.stringify({ t: 'hello', type: 'esp32', dev: 'SPO2MON-SIM', wsPort: 81, sta: true, ip: '127.0.0.1', ap: '192.168.4.1' }));
    ws.send(JSON.stringify(cfg));

    let t = 0, phase = 0, sec = 0, bpm = 75;
    timer = setInterval(() => {
      const v = [];
      for (let i = 0; i < 10; i++) {
        t += 0.01;
        phase += bpm / 60 / 100;
        if (phase >= 1) { phase -= 1; ws.send('{"t":"b"}'); }
        const drift = 60 * Math.sin(t * 0.3);
        v.push(Math.round(ppg(phase) + drift + (Math.random() - 0.5) * 20));
      }
      ws.send(JSON.stringify({ t: 'w', v }));

      if (Math.round(t * 100) % 100 === 0) {        // mỗi giây (gửi số đo mỗi 5 s như ESP32 thật)
        sec++;
        bpm = 72 + 6 * Math.sin(sec / 15) + (Math.random() - 0.5) * 3;
        const low = sec % 60 >= 40 && sec % 60 < 55;
        const spo2 = low ? 89 : 97 + Math.round(Math.random());
        const B = Math.round(bpm);
        let alarm = 0;
        if (B < cfg.bpmLo) alarm |= 1;
        if (B > cfg.bpmHi) alarm |= 2;
        if (spo2 < cfg.spo2Lo) alarm |= 4;
        if (!alarm) mute = false;
        if (sec % 5 === 0) ws.send(JSON.stringify({
          t: 'm', bpm: B, spo2, finger: 1, sensor: 1,
          R: +(0.5 + (100 - spo2) * 0.04).toFixed(3),
          vbat: +(7.9 - sec * 0.0005).toFixed(2), batp: 80, alarm, mute: mute ? 1 : 0, up: sec,
        }));
      }
    }, 100);
  });
  ws.on('message', (d) => {
    let m;
    try { m = JSON.parse(d.toString()); } catch (e) { return; }
    console.log('[SIM] lệnh:', m);
    if (m.cmd === 'cfg') { Object.assign(cfg, { bpmLo: m.bpmLo, bpmHi: m.bpmHi, spo2Lo: m.spo2Lo, beep: m.beep }); ws.send(JSON.stringify(cfg)); }
    if (m.cmd === 'mute') mute = !!m.v;
    if (m.cmd === 'cal') {
      if (m.reset) { cfg.a = cfg.aDef; cfg.b = cfg.bDef; } else if (typeof m.a === 'number') { cfg.a = m.a; cfg.b = m.b; }
      ws.send(JSON.stringify(cfg));
    }
    if (m.cmd === 'get') ws.send(JSON.stringify(cfg));
  });
  ws.on('close', () => { clearInterval(timer); console.log('[SIM] mất kết nối, thử lại sau 3 s'); setTimeout(start, 3000); });
  ws.on('error', (e) => console.log('[SIM] lỗi:', e.message));
}
start();
