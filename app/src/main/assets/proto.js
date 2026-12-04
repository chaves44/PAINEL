// Protocolos do app PAINEL: ponte com o Android, nuvem do solar (ShineMonitor/SmartClient),
// nuvem da Xiaomi (robo), ponte da casa na Cloudflare e clima (Open-Meteo).
// Nada de senha fica guardado aqui: o app guarda so o hash da senha do solar e os tokens que as nuvens devolvem.
"use strict";

// ---------- utilidades ----------
const B64 = {
  enc(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
  dec(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; },
};
const utf8 = s => new TextEncoder().encode(s);
const deUtf8 = u => new TextDecoder().decode(u);
const hex = u => Array.from(u, b => b.toString(16).padStart(2, "0")).join("");
const juntar = (...arrs) => { const n = arrs.reduce((a, x) => a + x.length, 0); const o = new Uint8Array(n); let p = 0; for (const x of arrs) { o.set(x, p); p += x.length; } return o; };
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
const letras = n => Array.from(aleatorio(n), b => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"[b % 52]).join("");
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const LOG = [];
function log(...a) { const t = new Date().toTimeString().slice(0, 8) + " " + a.join(" "); LOG.push(t); if (LOG.length > 200) LOG.shift(); console.log(t); }

// hash pelo Android (alg: "MD5", "SHA-1", "SHA-256")
function hashBytes(alg, u8) {
  if (window.Android && Android.hash) return B64.dec(Android.hash(alg, B64.enc(u8)));
  if (window.__hashNode) return window.__hashNode(alg, u8);   // testes fora do celular
  throw new Error("sem hash");
}

// RC4 da Xiaomi: descarta os primeiros 1024 bytes do fluxo
function rc4(chave, dados) {
  const S = new Uint8Array(256); for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + S[i] + chave[i % chave.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
  let i = 0, j = 0;
  const passo = () => { i = (i + 1) & 255; j = (j + S[i]) & 255; [S[i], S[j]] = [S[j], S[i]]; return S[(S[i] + S[j]) & 255]; };
  for (let k = 0; k < 1024; k++) passo();
  const o = new Uint8Array(dados.length); for (let k = 0; k < dados.length; k++) o[k] = dados[k] ^ passo();
  return o;
}

// ---------- HTTP pelo Android (sem bloqueio de origem) ----------
const pendentes = {}; let seq = 0;
window.__resp = (id, r) => { const f = pendentes[id]; delete pendentes[id]; if (f) f(r); };
function http(p) {   // p: {method, url, headers, body, redirect, timeout}
  if (window.Android && Android.http) return new Promise(ok => { const id = "h" + (++seq); pendentes[id] = ok; Android.http(id, JSON.stringify(p)); });
  return fetch(p.url, { method: p.method || "GET", headers: p.headers, body: p.body, redirect: p.redirect === false ? "manual" : "follow" })
    .then(async r => ({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() })).catch(e => ({ status: 0, erro: String(e) }));
}
async function httpJson(p) { const r = await http(p); if (r.status !== 200) throw new Error("http " + r.status + (r.erro ? " " + r.erro : "")); return JSON.parse(r.body); }
function acharPainel() {
  if (!(window.Android && Android.acharPainel)) return Promise.resolve("");
  return new Promise(ok => { const id = "u" + (++seq); pendentes[id] = r => ok(r.ip || ""); Android.acharPainel(id); });
}

// ---------- ponte da casa (Cloudflare) ----------
const PONTE = "https://painel-ponte.andre2087.workers.dev";
const Casa = {
  chave() { return ler("casaChave", ""); },
  async tudo() { return httpJson({ url: PONTE + "/d/tudo?k=" + Casa.chave(), timeout: 10000 }); },
  async set(chave, valor) {
    const r = await http({ method: "POST", url: PONTE + "/d/set?chave=" + chave + "&k=" + Casa.chave(), headers: { "Content-Type": "application/json" }, body: JSON.stringify(valor) });
    return r.status === 200;
  },
  // no Wi Fi de casa o painel entrega a chave da casa
  async parear() {
    let ip = ler("painelIp", "");
    const tentar = async a => { try { const j = await httpJson({ url: "http://" + a + "/info", timeout: 2500 }); if (j.chave && j.chave.length >= 24) { guardar("casaChave", j.chave); guardar("painelIp", a); return true; } } catch (e) {} return false; };
    if (ip && await tentar(ip)) return true;
    ip = await acharPainel();
    if (ip && await tentar(ip)) return true;
    // a procura pela rede falhou (o painel ocupado com a internet pode nao responder a tempo):
    // tenta o endereco de sempre e depois pergunta a rede de casa inteira, 32 enderecos por vez
    if (await tentar("192.168.0.12")) return true;
    for (let i = 2; i < 255; i += 32) {
      const lote = []; for (let j = i; j < Math.min(i + 32, 255); j++) lote.push("192.168.0." + j);
      const r = await Promise.all(lote.map(a => tentar(a).then(ok => ok ? a : "")));
      if (r.some(Boolean)) return true;
    }
    return false;
  },
};

// ---------- clima (Open-Meteo) ----------
const TIANGUA = { lat: -3.73, lon: -40.99 }, VICOSA = { lat: -3.56, lon: -41.09 };
const Clima = {
  async buscar() {
    const u = "https://api.open-meteo.com/v1/forecast?latitude=" + TIANGUA.lat + "&longitude=" + TIANGUA.lon +
      "&current=temperature_2m,relative_humidity_2m,weather_code,is_day&hourly=precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset" +
      "&timezone=America%2FFortaleza&forecast_days=4";
    return httpJson({ url: u });
  },
  async sol() {
    const u = "https://api.open-meteo.com/v1/forecast?latitude=" + VICOSA.lat + "&longitude=" + VICOSA.lon +
      "&daily=shortwave_radiation_sum,cloud_cover_mean&timezone=America%2FFortaleza&forecast_days=2";
    return httpJson({ url: u });
  },
};

// ---------- solar (ShineMonitor, a mesma nuvem do app SmartClient) ----------
const SOLBASE = "https://ios.shinemonitor.com/public/";
const sha1hex = s => hex(hashBytes("SHA-1", utf8(s)));
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, "+");
const Solar = {
  s: ler("solar", {}),   // {usr, pwdSha1, token, secret, ate, pid, pn, sn, devcode, devaddr}
  logado() { return !!(this.s.usr && this.s.pwdSha1); },
  async definir(usr, senha) { this.s = { usr, pwdSha1: sha1hex(senha) }; guardar("solar", this.s); return this.entrar(); },
  sair() { this.s = {}; guardar("solar", {}); },
  async pedir(acao, login) {
    const salt = String(Date.now());
    const assina = (!login && this.s.token) ? sha1hex(salt + this.s.secret + this.s.token + acao) : sha1hex(salt + this.s.pwdSha1 + acao);
    let url = SOLBASE + "?sign=" + assina + "&salt=" + salt; if (!login && this.s.token) url += "&token=" + this.s.token;
    return httpJson({ url: url + acao });
  },
  async entrar() {
    const a = "&action=auth&usr=" + enc(this.s.usr) + "&company-key=bnrl_frRFjEz8Mkn&source=0&_app_client_=web&_app_id_=painel-casa&_app_version_=1.0";
    const r = await this.pedir(a, true);
    if (r.err !== 0) { log("[solar] login falhou", r.err, r.desc || ""); throw new Error(r.desc || "login do solar recusado"); }
    Object.assign(this.s, { token: r.dat.token, secret: r.dat.secret, ate: Date.now() + Math.min((r.dat.expire || 3600) - 120, 86400) * 1000 });
    guardar("solar", this.s); log("[solar] entrou"); return true;
  },
  async json(acao) {
    if (!this.s.token || Date.now() > (this.s.ate || 0)) await this.entrar();
    for (let t = 0; t < 2; t++) {
      const r = await this.pedir(acao);
      if (r.err === 0) return r;
      if (r.err === 10 || r.err === 11 || r.err === 12) return null;   // sem registro
      log("[solar] erro", r.err, acao.slice(0, 40)); await this.entrar();
    }
    return null;
  },
  async descobrir() {
    if (this.s.pid && this.s.pn) return true;
    const p = await this.json("&action=queryPlants&pagesize=50"); if (!p) return false;
    this.s.pid = p.dat.plant[0].pid;
    const c = await this.json("&action=webQueryCollectorsEs&pid=" + this.s.pid + "&page=0&pagesize=50"); if (!c) return false;
    this.s.pn = c.dat.collector[0].pn;
    const v = await this.json("&action=queryCollectorDevices&pn=" + enc(this.s.pn)); if (!v) return false;
    const d = v.dat.dev[0]; Object.assign(this.s, { devcode: d.devcode, devaddr: d.devaddr || 1, sn: d.sn });
    guardar("solar", this.s); return true;
  },
  async agora() {
    await this.descobrir();
    const o = {};
    const d = await this.json("&action=queryPlantCurrentData&plantid=" + this.s.pid + "&par=" + enc("ENERGY_TODAY,ENERGY_MONTH,ENERGY_YEAR,ENERGY_TOTAL,CURRENT_POWER"));
    if (d) for (const x of d.dat) { const v = parseFloat(x.val) || 0;
      ({ ENERGY_TODAY: () => o.hoje = v, ENERGY_MONTH: () => o.mes = v, ENERGY_YEAR: () => o.ano = v, ENERGY_TOTAL: () => o.total = v, CURRENT_POWER: () => o.potKW = v })[x.key]?.(); }
    const v = await this.json("&action=queryDeviceLastData&pn=" + enc(this.s.pn) + "&devcode=" + this.s.devcode + "&devaddr=" + this.s.devaddr + "&sn=" + enc(this.s.sn) + "&i18n=en");
    if (v) for (const x of v.dat) { if (x.title === "inverter temperature") o.temp = parseFloat(x.val); if (x.title === "Timestamp") o.quando = x.val; }
    o.ok = d != null; return o;
  },
  async curva(data) {   // 288 pontos de 5 min (kW); null onde nao tem
    await this.descobrir();
    const c = new Array(288).fill(null);
    const d = await this.json("&action=queryPlantActiveOuputPowerOneDay&plantid=" + this.s.pid + "&date=" + data);
    if (!d) return c;
    // a nuvem devolve o dia inteiro, com 0 nas horas que ainda nao chegaram: no dia de hoje, corta no agora
    const ag = new Date(), hoje = ag.getFullYear() + "-" + String(ag.getMonth() + 1).padStart(2, "0") + "-" + String(ag.getDate()).padStart(2, "0");
    const kMax = data === hoje ? Math.floor((ag.getHours() * 60 + ag.getMinutes()) / 5) : 287;
    for (const x of d.dat.outputPower || []) { const ts = x.ts || ""; const k = Math.floor((parseInt(ts.slice(11, 13)) * 60 + parseInt(ts.slice(14, 16))) / 5); if (k >= 0 && k < 288 && k <= kMax) c[k] = parseFloat(x.val) || 0; }
    return c;
  },
  async meses(ano) {
    await this.descobrir(); const m = new Array(12).fill(null);
    const d = await this.json("&action=queryPlantEnergyYearPerMonth&plantid=" + this.s.pid + "&date=" + ano);
    if (d) for (const x of d.dat.permonth || []) { const i = parseInt((x.ts || "").slice(5, 7)) - 1; if (i >= 0) m[i] = parseFloat(x.val) || 0; }
    return m;
  },
  async dias(ano, mes) {   // mes 1..12
    await this.descobrir(); const m = new Array(31).fill(null);
    const d = await this.json("&action=queryPlantEnergyMonthPerDay&plantid=" + this.s.pid + "&date=" + ano + "-" + String(mes).padStart(2, "0"));
    if (d) for (const x of d.dat.perday || []) { const i = parseInt((x.ts || "").slice(8, 10)) - 1; if (i >= 0) m[i] = parseFloat(x.val) || 0; }
    return m;
  },
};

// ---------- robo (nuvem da Xiaomi, a mesma do app Mi Home) ----------
const REGIOES = ["sg", "us", "de", "cn", "i2", "ru", "tw"];
const Xiaomi = {
  s: ler("xiaomi", {}),   // {userId, ssecurity, serviceToken, regiao, did, deviceId, ua}
  logado() { return !!(this.s.serviceToken && this.s.ssecurity); },
  sair() { this.s = {}; guardar("xiaomi", {}); },
  ua() {
    if (!this.s.ua) { this.s.ua = "Android-7.1.1-1.0.0-ONEPLUS A3010-136-" + letras(13) + " APP/xiaomi.smarthome APPV/62830"; this.s.deviceId = letras(16); }
    return this.s.ua;
  },
  // devolve {ok:true} ou {verificar:url} quando a Xiaomi pede confirmacao (codigo por SMS ou email)
  async entrar(usuario, senha) {
    const ua = this.ua(), dev = this.s.deviceId;
    const r1 = await http({ url: "https://account.xiaomi.com/pass/serviceLogin?sid=xiaomiio&_json=true", headers: { "User-Agent": ua, Cookie: "userId=" + usuario + "; sdkVersion=accountsdk-18.8.15; deviceId=" + dev } });
    const j1 = JSON.parse(r1.body.replace("&&&START&&&", ""));
    const corpo = new URLSearchParams({ sid: "xiaomiio", hash: hex(hashBytes("MD5", utf8(senha))).toUpperCase(), callback: "https://sts.api.io.mi.com/sts",
      qs: "%3Fsid%3Dxiaomiio%26_json%3Dtrue", user: usuario, _sign: j1._sign || "", _json: "true" }).toString();
    const r2 = await http({ method: "POST", url: "https://account.xiaomi.com/pass/serviceLoginAuth2", body: corpo,
      headers: { "User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded", Cookie: "sdkVersion=accountsdk-18.8.15; deviceId=" + dev } });
    const j2 = JSON.parse(r2.body.replace("&&&START&&&", ""));
    if (j2.notificationUrl) return { verificar: j2.notificationUrl };
    if (!j2.ssecurity || !j2.location) { log("[xiaomi] login recusado", j2.code, j2.desc || ""); throw new Error(j2.desc || "login da Xiaomi recusado"); }
    const r3 = await http({ url: j2.location, redirect: false, headers: { "User-Agent": ua } });
    const ck = (r3.headers["set-cookie"] || "").match(/serviceToken=([^;]+)/);
    if (!ck) throw new Error("a Xiaomi nao devolveu o token");
    Object.assign(this.s, { userId: String(j2.userId), ssecurity: j2.ssecurity, serviceToken: ck[1] });
    guardar("xiaomi", this.s); log("[xiaomi] entrou");
    await this.acharRobo();
    return { ok: true };
  },
  // login na tela da propria Xiaomi dentro do app (senha e codigo de confirmacao digitados la)
  async entrarWeb() {
    const ua = this.ua(), dev = this.s.deviceId;
    const r0 = await new Promise(ok => { const id = "x" + (++seq); pendentes[id] = ok; Android.xiaomiLogin(id, dev); });
    if (r0.cancelado) throw new Error("login cancelado");
    const ck = r0.cookies || "";
    if (!/passToken=/.test(ck)) { log("[xiaomi] sem passToken; cookies:", ck.split(";").map(c => c.split("=")[0].trim()).join(",")); throw new Error("a Xiaomi não liberou o acesso; tente de novo"); }
    const r1 = await http({ url: "https://account.xiaomi.com/pass/serviceLogin?sid=xiaomiio&_json=true", headers: { "User-Agent": ua, Cookie: ck + "; sdkVersion=accountsdk-18.8.15; deviceId=" + dev } });
    const j = JSON.parse(r1.body.replace("&&&START&&&", ""));
    if (!j.ssecurity || !j.location) { log("[xiaomi] serviceLogin", j.code, j.desc || ""); throw new Error(j.desc || "a Xiaomi não devolveu o acesso"); }
    const r3 = await http({ url: j.location, redirect: false, headers: { "User-Agent": ua } });
    const tk = (r3.headers["set-cookie"] || "").match(/serviceToken=([^;]+)/);
    if (!tk) throw new Error("a Xiaomi não devolveu o token");
    Object.assign(this.s, { userId: String(j.userId || (ck.match(/userId=(\d+)/) || [])[1] || ""), ssecurity: j.ssecurity, serviceToken: tk[1] });
    guardar("xiaomi", this.s); log("[xiaomi] entrou pela tela da Xiaomi");
    await this.acharRobo();
    return { ok: true };
  },
  assinar(caminho, nonceAss, params) {
    const partes = ["POST", caminho]; for (const [k, v] of Object.entries(params)) partes.push(k + "=" + v); partes.push(nonceAss);
    return B64.enc(hashBytes("SHA-1", utf8(partes.join("&"))));
  },
  async api(caminho, dados, regiao) {
    regiao = regiao || this.s.regiao || "sg";
    const url = "https://" + (regiao === "cn" ? "" : regiao + ".") + "api.io.mi.com/app" + caminho;
    const minuto = Math.floor(Date.now() / 60000);
    const nonce = B64.enc(juntar(aleatorio(8), new Uint8Array([minuto >>> 24 & 255, minuto >>> 16 & 255, minuto >>> 8 & 255, minuto & 255])));
    const nonceAss = B64.enc(hashBytes("SHA-256", juntar(B64.dec(this.s.ssecurity), B64.dec(nonce))));
    const chave = B64.dec(nonceAss);
    const p = { data: JSON.stringify(dados) };
    p.rc4_hash__ = this.assinar(caminho, nonceAss, p);
    for (const k of Object.keys(p)) p[k] = B64.enc(rc4(chave, utf8(p[k])));
    p.signature = this.assinar(caminho, nonceAss, p);
    p.ssecurity = this.s.ssecurity; p._nonce = nonce;
    const r = await http({ method: "POST", url: url + "?" + new URLSearchParams(p).toString(), body: "", headers: {
      "User-Agent": this.ua(), "Content-Type": "application/x-www-form-urlencoded", "Accept-Encoding": "identity",
      "x-xiaomi-protocal-flag-cli": "PROTOCAL-HTTP2", "MIOT-ENCRYPT-ALGORITHM": "ENCRYPT-RC4",
      Cookie: "userId=" + this.s.userId + "; yetAnotherServiceToken=" + this.s.serviceToken + "; serviceToken=" + this.s.serviceToken +
        "; locale=pt_BR; timezone=GMT-03:00; is_daylight=0; dst_offset=0; channel=MI_APP_STORE" } });
    if (r.status === 401) { this.s.serviceToken = ""; guardar("xiaomi", this.s); throw new Error("login da Xiaomi venceu"); }
    if (r.status !== 200) throw new Error("xiaomi http " + r.status);
    try { return JSON.parse(deUtf8(rc4(chave, B64.dec(r.body.trim())))); } catch (e) { return JSON.parse(r.body); }
  },
  async acharRobo() {
    for (const reg of [this.s.regiao, ...REGIOES].filter(Boolean)) {
      try {
        const j = await this.api("/home/device_list", { getVirtualModel: true, getHuamiDevices: 1, get_split_device: false, support_smart_home: true }, reg);
        const lista = (j.result && j.result.list) || [];
        const robo = lista.find(d => /vacuum|robot/i.test(d.model || ""));
        log("[xiaomi] regiao", reg, lista.length, "aparelhos");
        if (robo) { Object.assign(this.s, { regiao: reg, did: String(robo.did), modelo: robo.model, nome: robo.name, ip: robo.localip || this.s.ip || "" }); guardar("xiaomi", this.s); return robo; }
      } catch (e) { log("[xiaomi] regiao", reg, e.message); }
    }
    throw new Error("robo nao encontrado na conta Xiaomi");
  },
  async props(lista) {   // lista de [siid, piid]
    const j = await this.api("/miotspec/prop/get", { params: lista.map(([siid, piid]) => ({ did: this.s.did, siid, piid })) });
    const o = {}; for (const x of j.result || []) o[x.siid + "." + x.piid] = x.value; return o;
  },
  async definir(siid, piid, value) { return this.api("/miotspec/prop/set", { params: [{ did: this.s.did, siid, piid, value }] }); },
  async acao(siid, aiid, entrada) {
    let j = await this.api("/miotspec/action", { params: { did: this.s.did, siid, aiid, in: entrada } });
    if (j.result && j.result.code !== 0 && entrada.length && typeof entrada[0] === "object") {   // alguns robos querem so os valores
      j = await this.api("/miotspec/action", { params: { did: this.s.did, siid, aiid, in: entrada.map(x => x.value) } });
    }
    return j.result && (j.result.code === 0 || j.result.code === undefined);
  },
};
