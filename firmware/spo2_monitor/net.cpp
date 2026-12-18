#include "net.h"
#include "config.h"
#include "app_state.h"
#include "alarm.h"
#include <WiFi.h>
#include <WiFiUdp.h>
#include <Preferences.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <esp_wifi.h>
#include <ESPmDNS.h>
#include <WebSocketsServer.h>   // thư viện "WebSockets" (Markus Sattler)
#if SERVER_ENABLE
#include <WebSocketsClient.h>
#endif
#include <ArduinoJson.h>
#include <cmath>
#include "web_page.h"           // giao diện web (tạo bằng tools/embed_web.py)

// ---------------------------------------------------------------------
// WebServer gốc của ESP32 chỉ phục vụ 1 kết nối một lúc và chờ tới 5 s nếu kết nối đó chưa gửi gì.
// Chrome / Edge trên máy tính hay mở sẵn vài kết nối "chờ" (preconnect) -> trang và API bị treo vài giây,
// điện thoại ít gặp hơn. Bản sửa: nếu kết nối hiện tại im lặng mà đã có kết nối khác đang chờ thì bỏ nó ngay.
class FastWebServer : public WebServer {
 public:
  using WebServer::WebServer;
  void handleClient() override {
    if (_currentStatus == HC_NONE) {
      _currentClient = _server.available();
      if (!_currentClient) return;
      _currentStatus = HC_WAIT_READ;
      _statusChange = millis();
    }
    bool keep = false;
    if (_currentClient.connected() && _currentStatus == HC_WAIT_READ) {
      if (_currentClient.available()) {
        if (_parseRequest(_currentClient)) {
          _currentClient.setTimeout(HTTP_MAX_SEND_WAIT / 1000);
          _contentLength = CONTENT_LENGTH_NOT_SET;
          _handleRequest();
        }
      } else {
        uint32_t idle = millis() - _statusChange;
        keep = idle <= 1500 && !(idle > 50 && _server.hasClient());
      }
    }
    if (!keep) {
      _currentClient = WiFiClient();
      _currentStatus = HC_NONE;
      _currentUpload.reset();
      _currentRaw.reset();
    }
  }
};
static FastWebServer http(80);

// Lưu dữ liệu web (hiệu chuẩn, đánh giá sai số, phiếu) ngay trong flash ESP32 (LittleFS)
// -> mở web từ điện thoại hay máy tính đều thấy cùng dữ liệu, không phụ thuộc trình duyệt.
static bool fsOk = false;
static const size_t STORE_MAX = 96 * 1024;
static const char* storePath(const String& k) {
  if (k == "cal") return "/cal.json";
  if (k == "val") return "/val.json";
  if (k == "rep") return "/rep.json";
  return nullptr;
}
static WebSocketsServer wsSrv(81);
#if SERVER_ENABLE
static WebSocketsClient wsCli;
static bool cliStarted = false;
// Tự tìm server: server Node.js phát UDP broadcast "SPO2-SERVER <port>" mỗi 2 s.
// ESP32 nghe được thì tự nối tới IP của laptop -> đổi IP laptop không cần nạp lại code.
static const uint16_t DISCOVERY_PORT = 41234;
static WiFiUDP disc;
static char srvHost[40] = SERVER_HOST;
static uint16_t srvPort = SERVER_PORT;
static uint32_t srvLostMs = 0;
#endif
static volatile bool srvConn = false;
static QueueHandle_t waveQ = nullptr;

// ---------------------------------------------------------------------
void net_pushWave(int16_t v) {
  if (waveQ) xQueueSend(waveQ, &v, 0);   // đầy thì bỏ mẫu, không chặn
}

static void sendAll(char* buf, size_t len) {
  if (wsSrv.connectedClients() > 0) wsSrv.broadcastTXT(buf, len);
#if SERVER_ENABLE
  if (srvConn) wsCli.sendTXT(buf, len);
#endif
}

static size_t clampLen(int r, size_t n) { return r < 0 ? 0 : ((size_t)r >= n ? n - 1 : (size_t)r); }

static size_t buildMeasure(char* b, size_t n) {
  int r = snprintf(b, n,
    "{\"t\":\"m\",\"bpm\":%d,\"spo2\":%d,\"finger\":%d,\"sensor\":%d,\"R\":%.3f,"
    "\"vbat\":%.2f,\"batp\":%d,\"alarm\":%u,\"mute\":%d,\"up\":%lu}",
    (int)g.bpm, (int)g.spo2, g.finger ? 1 : 0, g.sensorOk ? 1 : 0, (double)g.ratioR,
    (double)g.vbat, (int)g.batPct, (unsigned)g.alarmFlags, g.mute ? 1 : 0,
    (unsigned long)(millis() / 1000));
  return clampLen(r, n);
}

static size_t buildCfg(char* b, size_t n) {
  int r = snprintf(b, n,
    "{\"t\":\"cfg\",\"bpmLo\":%d,\"bpmHi\":%d,\"spo2Lo\":%d,\"beep\":%s,"
    "\"a\":%.4f,\"b\":%.4f,\"aDef\":%.4f,\"bDef\":%.4f,\"linear\":%d}",
    gCfg.bpmLo, gCfg.bpmHi, gCfg.spo2Lo, gCfg.beatBeep ? "true" : "false",
    (double)gCfg.spo2A, (double)gCfg.spo2B, (double)SPO2_A, (double)SPO2_B, SPO2_USE_LINEAR);
  return clampLen(r, n);
}

static size_t buildInfo(char* b, size_t n, const char* type) {
  int r = snprintf(b, n,
    "{\"t\":\"%s\",\"type\":\"esp32\",\"dev\":\"%s\",\"wsPort\":81,\"sta\":%s,\"ip\":\"%s\",\"ap\":\"%s\",\"store\":%s}",
    type, g.apSsid, g.wifiSta ? "true" : "false", g.ip, g.apIp, fsOk ? "true" : "false");
  return clampLen(r, n);
}

static void broadcastCfg() {
  char b[256];
  size_t n = buildCfg(b, sizeof b);
  sendAll(b, n);
}

static void broadcastMeasure() {
  char b[256];
  size_t n = buildMeasure(b, sizeof b);
  sendAll(b, n);
}

// ---------------------------------------------------------------------
// Lệnh từ web: {"cmd":"cfg","bpmLo":50,"bpmHi":120,"spo2Lo":92,"beep":true}
//              {"cmd":"mute","v":true}   {"cmd":"get"}
static bool jBool(JsonVariantConst v, bool def) {
  if (v.is<bool>()) return v.as<bool>();
  if (v.is<int>())  return v.as<int>() != 0;
  return def;
}

static void handleCmd(const uint8_t* payload, size_t len) {
  JsonDocument doc;
  if (deserializeJson(doc, (const char*)payload, len)) return;
  const char* cmd = doc["cmd"] | "";

  if (!strcmp(cmd, "cfg")) {
    if (doc["bpmLo"].is<int>())  gCfg.bpmLo  = constrain(doc["bpmLo"].as<int>(), 20, 200);
    if (doc["bpmHi"].is<int>())  gCfg.bpmHi  = constrain(doc["bpmHi"].as<int>(), 40, 250);
    if (doc["spo2Lo"].is<int>()) gCfg.spo2Lo = constrain(doc["spo2Lo"].as<int>(), 70, 100);
    if (!doc["beep"].isNull())   gCfg.beatBeep = jBool(doc["beep"], gCfg.beatBeep);
    if (gCfg.bpmHi <= gCfg.bpmLo) gCfg.bpmHi = gCfg.bpmLo + 10;
    alarm_saveCfg();
    Serial.printf("# Nguong moi: BPM %d-%d, SpO2 >= %d, beep %d\n",
                  gCfg.bpmLo, gCfg.bpmHi, gCfg.spo2Lo, gCfg.beatBeep);
    broadcastCfg();
  } else if (!strcmp(cmd, "cal")) {
    // {"cmd":"cal","a":110.5,"b":-24.8}  hoặc  {"cmd":"cal","reset":true}
    if (jBool(doc["reset"], false)) {
      gCfg.spo2A = SPO2_A;
      gCfg.spo2B = SPO2_B;
    } else if (doc["a"].is<float>() && doc["b"].is<float>()) {
      float a = doc["a"].as<float>(), b = doc["b"].as<float>();
      if (std::isfinite(a) && std::isfinite(b) && a > 0 && a < 200 && b > -100 && b < 100) {
        gCfg.spo2A = a;
        gCfg.spo2B = b;
      }
    }
    alarm_saveCfg();
    Serial.printf("# Hieu chuan SpO2 = %.3f + (%.3f)*R\n", (double)gCfg.spo2A, (double)gCfg.spo2B);
    broadcastCfg();
  } else if (!strcmp(cmd, "mute")) {
    g.mute = jBool(doc["v"], true);
    broadcastMeasure();
  } else if (!strcmp(cmd, "get")) {
    broadcastCfg();
    broadcastMeasure();
  }
}

static void onSrvEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t len) {
  switch (type) {
    case WStype_CONNECTED: {
      char b[256];
      size_t n = buildInfo(b, sizeof b, "hello");
      wsSrv.sendTXT(num, b, n);
      n = buildCfg(b, sizeof b);
      wsSrv.sendTXT(num, b, n);
      n = buildMeasure(b, sizeof b);
      wsSrv.sendTXT(num, b, n);
      break;
    }
    case WStype_TEXT:
      handleCmd(payload, len);
      break;
    default:
      break;
  }
}

#if SERVER_ENABLE
static void onCliEvent(WStype_t type, uint8_t* payload, size_t len) {
  switch (type) {
    case WStype_CONNECTED: {
      srvConn = true;
      srvLostMs = 0;
      Serial.printf("# Da noi server %s:%u%s\n", srvHost, srvPort, SERVER_PATH);
      char b[256];
      size_t n = buildInfo(b, sizeof b, "hello");
      wsCli.sendTXT(b, n);
      n = buildCfg(b, sizeof b);
      wsCli.sendTXT(b, n);
      break;
    }
    case WStype_DISCONNECTED:
      if (srvConn) Serial.println("# Mat ket noi server");
      if (srvConn || srvLostMs == 0) srvLostMs = millis();
      srvConn = false;
      break;
    case WStype_TEXT:
      handleCmd(payload, len);
      break;
    default:
      break;
  }
}
#endif

// ---------------------------------------------------------------------
// Trạng thái thử nối WiFi nhà: nếu không thấy mạng nhà sau 20 s thì ngừng dò (để AP phát ổn định,
// không bị nhảy kênh), cứ 60 s thử lại 1 lần khi không có điện thoại nào đang nối vào AP.
static uint32_t staFailSince = 0, staRetryMs = 0;
static bool staGaveUp = false;
static const uint32_t STA_GIVEUP_MS = 20000, STA_RETRY_MS = 60000;

static void startAP() {
  if (!(WiFi.getMode() & WIFI_MODE_AP)) WiFi.mode(WIFI_AP_STA);
  if (WiFi.softAPIP() == IPAddress(0, 0, 0, 0) || WiFi.softAPgetStationNum() == 0) {
    WiFi.softAP(g.apSsid, AP_PASS, 1);     // kênh 1 cố định
    esp_wifi_set_bandwidth(WIFI_IF_AP, WIFI_BW_HT20);   // 20 MHz: tương thích tốt hơn với card WiFi laptop
  }
  strlcpy(g.apIp, WiFi.softAPIP().toString().c_str(), sizeof g.apIp);
}

static bool staEver = false;             // đã từng vào được WiFi nhà kể từ lúc bật máy
static void staWatch(bool sta) {
  if (sta) { staEver = true; return; }
  // Đang ở nhà mà router chập chờn -> cứ để ESP32 tự nối lại liên tục, không bỏ cuộc.
  // Chỉ ngừng dò khi từ lúc bật máy chưa lần nào thấy WiFi nhà (mang lên lớp).
  if (staEver || strlen(WIFI_SSID) == 0) return;
  uint32_t now = millis();
  if (!staGaveUp && now - staFailSince > STA_GIVEUP_MS) {
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false, false);          // giữ AP, chỉ dừng STA
    staGaveUp = true;
    staRetryMs = now;
    Serial.printf("# Khong thay WiFi \"%s\" -> chi phat AP %s (pass %s)\n", WIFI_SSID, g.apSsid, AP_PASS);
  }
  if (staGaveUp && now - staRetryMs > STA_RETRY_MS && WiFi.softAPgetStationNum() == 0) {
    staRetryMs = now;
    staFailSince = now;
    staGaveUp = false;
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
}

static void onStaChange(bool sta) {
  g.wifiSta = sta;
  if (sta) {
    strlcpy(g.ip, WiFi.localIP().toString().c_str(), sizeof g.ip);
    Serial.printf("# WiFi OK: %s  ->  http://%s  (hoac http://%s.local)\n", WIFI_SSID, g.ip, MDNS_NAME);
#if !AP_ALWAYS_ON
    WiFi.softAPdisconnect(true);
    WiFi.mode(WIFI_STA);
#endif
#if SERVER_ENABLE
    disc.begin(DISCOVERY_PORT);
    if (!cliStarted) {
      Serial.printf("# Noi server %s:%u (se tu tim lai neu IP laptop doi)\n", srvHost, srvPort);
#if SERVER_USE_SSL
      wsCli.beginSSL(srvHost, srvPort, SERVER_PATH);
#else
      wsCli.begin(srvHost, srvPort, SERVER_PATH);
#endif
      wsCli.onEvent(onCliEvent);
      wsCli.setReconnectInterval(3000);
      wsCli.enableHeartbeat(15000, 3000, 2);
      cliStarted = true;
    }
#endif
  } else {
    g.ip[0] = 0;
    staFailSince = millis();
    staGaveUp = false;
    Serial.println("# WiFi nha: chua ket noi / mat ket noi");
#if !AP_ALWAYS_ON
    startAP();
    Serial.printf("# AP: %s / %s  ->  http://%s\n", g.apSsid, AP_PASS, g.apIp);
#endif
  }
}

static void flushWave(const int16_t* v, int n) {
  char b[160];
  int p = snprintf(b, sizeof b, "{\"t\":\"w\",\"v\":[");
  for (int i = 0; i < n && p < (int)sizeof(b) - 12; i++)
    p += snprintf(b + p, sizeof(b) - p, i ? ",%d" : "%d", v[i]);
  p += snprintf(b + p, sizeof(b) - p, "]}");
  sendAll(b, clampLen(p, sizeof b));
}

#if SERVER_ENABLE
static void checkDiscovery() {
  if (!g.wifiSta) return;
  int n = disc.parsePacket();
  if (n <= 0) return;
  char buf[48];
  int l = disc.read(buf, sizeof(buf) - 1);
  if (l <= 0) return;
  buf[l] = 0;
  if (strncmp(buf, "SPO2-SERVER", 11) != 0) return;
  int port = atoi(buf + 11);
  if (port <= 0 || port > 65535) port = SERVER_PORT;
  String ip = disc.remoteIP().toString();
  bool same = (strcmp(ip.c_str(), srvHost) == 0) && (port == srvPort);
  // chỉ đổi khi đang KHÔNG nối được server (> 4 s) và địa chỉ mới khác địa chỉ cũ
  if (srvConn || same || SERVER_USE_SSL || (srvLostMs && millis() - srvLostMs < 4000)) return;
  strlcpy(srvHost, ip.c_str(), sizeof srvHost);
  srvPort = (uint16_t)port;
  Preferences p;
  p.begin("spo2net", false);
  p.putString("host", srvHost);
  p.putUShort("port", srvPort);
  p.end();
  Serial.printf("# Tim thay server moi: %s:%u -> noi lai\n", srvHost, srvPort);
  wsCli.disconnect();
  wsCli.begin(srvHost, srvPort, SERVER_PATH);
  srvLostMs = millis();
}
#endif

static void netTask(void*) {
  int16_t buf[10];
  int n = 0;
  uint32_t tMeas = 0, tSrv = 0;
  (void)tSrv;
  uint32_t lastBeat = g.beatCount;
  bool staWas = false;
  char beatMsg[] = "{\"t\":\"b\"}";

  for (;;) {
    http.handleClient();
    wsSrv.loop();
#if SERVER_ENABLE
    if (cliStarted) wsCli.loop();
    if (cliStarted) checkDiscovery();
#endif

    bool sta = WiFi.status() == WL_CONNECTED;
    if (sta != staWas) { staWas = sta; onStaChange(sta); }
    staWatch(sta);

    int16_t v;
    while (xQueueReceive(waveQ, &v, 0) == pdTRUE) {
      buf[n++] = v;
      if (n >= 10) { flushWave(buf, n); n = 0; }
    }

    if (g.beatCount != lastBeat) {
      lastBeat = g.beatCount;
      sendAll(beatMsg, strlen(beatMsg));
    }

    // số đo: trình duyệt nối thẳng ESP32 -> mỗi 1 s; server -> mỗi NET_SEND_INTERVAL_MS (5 s)
    if (millis() - tMeas >= 1000) {
      tMeas = millis();
      char b[256];
      size_t len = buildMeasure(b, sizeof b);
      if (wsSrv.connectedClients() > 0) wsSrv.broadcastTXT(b, len);
#if SERVER_ENABLE
      if (srvConn && millis() - tSrv >= NET_SEND_INTERVAL_MS) {
        tSrv = millis();
        wsCli.sendTXT(b, len);
      }
#endif
    }

    g.wsClients = wsSrv.connectedClients();
    g.serverConn = srvConn;
    vTaskDelay(pdMS_TO_TICKS(4));
  }
}

// ---------------------------------------------------------------------
void net_begin() {
  waveQ = xQueueCreate(256, sizeof(int16_t));
  fsOk = LittleFS.begin(true);          // lần đầu tự format phân vùng (Huge APP có sẵn ~900 KB)
  Serial.printf("# LittleFS: %s\n", fsOk ? "OK" : "LOI (kiem tra Partition Scheme)");
#if SERVER_ENABLE
  {                                   // IP server đã tự tìm thấy ở lần chạy trước
    Preferences p;
    p.begin("spo2net", true);
    if (p.isKey("host")) {
      p.getString("host", srvHost, sizeof srvHost);
      srvPort = p.getUShort("port", SERVER_PORT);
    }
    p.end();
  }
#endif

  uint8_t mac[6];
  WiFi.persistent(false);
  WiFi.mode(WIFI_AP_STA);
  WiFi.macAddress(mac);
  snprintf(g.apSsid, sizeof g.apSsid, "%s-%02X%02X", AP_SSID_PREFIX, mac[4], mac[5]);
  startAP();
  WiFi.setSleep(false);
  Serial.printf("# AP: %s / %s  ->  http://%s\n", g.apSsid, AP_PASS, g.apIp);

  if (strlen(WIFI_SSID) > 0) {
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    staFailSince = millis();
  }
  if (MDNS.begin(MDNS_NAME)) MDNS.addService("http", "tcp", 80);

  http.on("/", HTTP_GET, []() {
    http.sendHeader("Content-Encoding", "gzip");
    http.send_P(200, "text/html; charset=utf-8", (const char*)WEB_PAGE_GZ, WEB_PAGE_GZ_LEN);
  });
  http.on("/api/info", HTTP_GET, []() {
    char b[256];
    buildInfo(b, sizeof b, "info");
    http.sendHeader("Access-Control-Allow-Origin", "*");
    http.send(200, "application/json", b);
  });
  http.on("/api/data", HTTP_GET, []() {
    char b[256];
    buildMeasure(b, sizeof b);
    http.sendHeader("Access-Control-Allow-Origin", "*");
    http.send(200, "application/json", b);
  });
  // ---- kho dữ liệu: GET/POST /api/store?k=cal|val|rep (POST gửi cả mảng JSON)
  http.on("/api/store", HTTP_GET, []() {
    const char* p = storePath(http.arg("k"));
    http.sendHeader("Cache-Control", "no-store");
    if (!fsOk || !p) { http.send(400, "text/plain", "bad store"); return; }
    if (!LittleFS.exists(p)) { http.send(404, "application/json", "[]"); return; }
    File f = LittleFS.open(p, "r");
    http.streamFile(f, "application/json");
    f.close();
  });
  http.on("/api/store", HTTP_POST, []() {
    const char* p = storePath(http.arg("k"));
    if (!fsOk || !p) { http.send(400, "text/plain", "bad store"); return; }
    const String& body = http.arg("plain");
    if (body.length() > STORE_MAX) { http.send(413, "text/plain", "too large"); return; }
    if (!body.startsWith("[")) { http.send(400, "text/plain", "need JSON array"); return; }
    String tmp = String(p) + ".tmp";
    File f = LittleFS.open(tmp, "w");
    if (!f) { http.send(500, "text/plain", "fs open"); return; }
    size_t w = f.print(body);
    f.close();
    if (w != body.length()) { LittleFS.remove(tmp); http.send(500, "text/plain", "fs full"); return; }
    LittleFS.remove(p);
    LittleFS.rename(tmp, p);
    http.send(200, "application/json", "{\"ok\":true}");
  });
  http.onNotFound([]() { http.send(404, "text/plain", "Not found"); });
  http.begin();

  wsSrv.begin();
  wsSrv.onEvent(onSrvEvent);
  // Ping mỗi 5 s, 2 lần không trả lời (3 s) thì ngắt: dọn kết nối "chết" (điện thoại tắt màn hình,
  // tải lại trang…) – nếu không, thư viện chỉ cho tối đa 5 kết nối và trình duyệt mới sẽ không vào được.
  wsSrv.enableHeartbeat(5000, 3000, 2);

  // core 0, ưu tiên 1 (loop() Arduino chạy core 1)
  xTaskCreatePinnedToCore(netTask, "net", SERVER_USE_SSL ? 16384 : 10240, nullptr, 1, nullptr, 0);
}
