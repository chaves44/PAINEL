"use strict";
// Telas do app PAINEL. Cada tela busca os dados direto na fonte (proto.js).

const $ = id => document.getElementById(id);
const nf = (v, d = 0) => (v == null || isNaN(v)) ? "--" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const neg = s => String(s).replace(/^-/, "−");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const COR = { texto: "#f2f4f6", fraco: "#7d8894", cinza: "#aab4bf", linha: "#2c3540", sol: "#ffc83d", verde: "#2fd16b", azul: "#3aa0ff", lar: "#ff9f1a", roxo: "#c792ea", cartao2: "#212932" };
const CORES_CASAS = [COR.azul, COR.sol, COR.roxo];
const SOL_KWP = 15 * 0.55, SOL_MAX_KW = 8;
const VALOR_GERADO = 0.70;   // R$ por kWh gerado: parte e gasta na hora e a maior parte vira credito (igual ao painel)
const NUVEM_DESDE = "2026-11-29";   // a nuvem do SmartClient so tem dados a partir deste dia
// energia que o SITIO jogou na rede (contas da Enel, HFP INJ), no mes do periodo; usada antes da nuvem existir
const CONTA_SITIO = { "2025-10": 929, "2025-11": 642, "2025-12": 872, "2026-01": 626, "2026-02": 837, "2026-03": 597, "2026-04": 810, "2026-05": 597, "2026-06": 791, "2026-07": 648, "2026-08": 783, "2026-09": 1150, "2026-10": 774 };
const D = { clima: null, solSol: null, sol: null, curvaHoje: null, curvaOntem: null, casa: null, robo: null };

// ---------- navegacao ----------
const pilha = ["casa"];
function ir(t) { pilha.push(t); mostrar(t); }
window.voltar = () => { if (pilha.length <= 1) return false; pilha.pop(); mostrar(pilha[pilha.length - 1]); return true; };
function mostrar(t) {
  document.querySelectorAll(".tela").forEach(s => s.classList.toggle("ativa", s.id === "t-" + t));
  window.scrollTo(0, 0);
  ({ casa: desenharCasa, robo: abrirRobo, limpeza: desenharLimpeza, agenda: () => { desenharAgenda(); atualizarCasa().then(() => pilha.at(-1) === "agenda" && desenharAgenda()); }, editor: desenharEditor, caixas: desenharCaixas, solar: abrirSolar, hist: () => abrirHist(), consumo: desenharConsumo, compara: desenharCompara, ajustes: desenharAjustes })[t]?.();
}

// ---------- graficos ----------
function tela(c) {   // ajusta o canvas a densidade da tela; devolve contexto e tamanho em px de CSS
  const r = window.devicePixelRatio || 1, w = c.clientWidth, h = Math.max(80, c.clientHeight || +c.getAttribute("height") || 150);
  c.width = w * r; c.height = h * r;
  const g = c.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); g.font = "600 12px system-ui"; return { g, w, h };
}
function escala(mx) {   // passo redondo com no maximo ~4 divisoes, topo logo acima do maior valor (igual ao painel)
  mx = Math.max(mx, 0.1);
  for (let k = Math.floor(Math.log10(mx)) - 2; k < 9; k++) for (const q of [1, 2, 2.5, 5]) { const p = q * 10 ** k; if (mx / p <= 4.2) return { passo: p, topo: Math.ceil(mx / p - 1e-9) * p }; }
  return { passo: mx, topo: mx };
}
function eixoY(g, x0, x1, yb, h, esc, uni) {
  g.strokeStyle = COR.linha; g.fillStyle = COR.fraco; g.lineWidth = 1; g.setLineDash([3, 4]); g.textAlign = "right"; g.textBaseline = "middle";
  for (let v = 0; v <= esc.topo + 1e-9; v += esc.passo) { const y = yb - v / esc.topo * h; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.fillText(nf(v, esc.passo >= 1 ? 0 : Math.abs(esc.passo * 10 - Math.round(esc.passo * 10)) > 1e-6 ? 2 : 1), x0 - 6, y); }
  g.setLineDash([]); g.textAlign = "left"; g.textBaseline = "bottom"; g.fillText(uni, 0, yb - h - 6);
}

// ---------- clima ----------
function iconeTempo(cod, dia = true, t = 40) {
  const sol = `<circle cx="20" cy="20" r="8" fill="#ffc83d"/>` + [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<line x1="${20 + 11 * Math.cos(a * Math.PI / 180)}" y1="${20 + 11 * Math.sin(a * Math.PI / 180)}" x2="${20 + 15 * Math.cos(a * Math.PI / 180)}" y2="${20 + 15 * Math.sin(a * Math.PI / 180)}" stroke="#ffc83d" stroke-width="2.5" stroke-linecap="round"/>`).join("");
  const lua = `<path d="M24 8a12 12 0 1 0 8 20A10 10 0 0 1 24 8z" fill="#d6dde6"/>`;
  const nuvem = (c = "#c9d3de") => `<path d="M12 32h18a7 7 0 0 0 0-14 9 9 0 0 0-17 2 6 6 0 0 0-1 12z" fill="${c}"/>`;
  const chuva = `<g stroke="#3aa0ff" stroke-width="2.5" stroke-linecap="round"><line x1="15" y1="35" x2="13" y2="39"/><line x1="21" y1="35" x2="19" y2="39"/><line x1="27" y1="35" x2="25" y2="39"/></g>`;
  let s = cod <= 1 ? (dia ? sol : lua) : cod <= 3 ? `<g transform="translate(-5,-6) scale(.8)">${dia ? sol : lua}</g>` + nuvem() : cod >= 51 ? nuvem("#9aa6b2") + chuva : nuvem();
  return `<svg width="${t}" height="${t}" viewBox="0 0 40 40">${s}</svg>`;
}
function faseLua() { const f = (((Date.now() / 1000 - 947182440) / 86400) % 29.530588853) / 29.530588853; return { f, ilum: Math.round((1 - Math.cos(2 * Math.PI * f)) / 2 * 100) }; }
async function atualizarClima() {
  try { D.clima = await Clima.buscar(); } catch (e) { log("[clima]", e.message); }
  try { D.solSol = await Clima.sol(); } catch (e) {}
  desenharCasa();
}

// ---------- casa (caixas e contas pela ponte) ----------
const COLUNA = [78, 70];   // profundidade da agua de cada caixa (cm)
function calib(i) {
  const c = D.casa && D.casa["calib" + (i + 1)];
  if (c && c.vazia - c.cheia >= 5) return c;
  const cheia = (c && c.cheia) || 25; return { cheia, vazia: cheia + COLUNA[i], estimada: true };
}
function caixa(i) {
  const x = D.casa && D.casa["caixa" + (i + 1)]; if (!x) return { ok: false };
  const idade = (D.casa.agora - x.em) / 60000;
  const c = calib(i); let nivel = x.nivel;
  if (x.dist > 0) nivel = Math.max(0, Math.min(100, (c.vazia - x.dist) / (c.vazia - c.cheia) * 100));
  return { ok: idade < 15 && nivel >= 0, nivel, dist: x.dist, rssi: x.rssi, idade, calib: c };
}
async function atualizarCasa() {
  if (!Casa.chave()) { await Casa.parear(); }
  if (!Casa.chave()) return;
  try { D.casa = await Casa.tudo(); } catch (e) { log("[ponte]", e.message); }
  desenharCasa(); if (pilha.at(-1) === "caixas") desenharCaixas(); if (pilha.at(-1) === "consumo") desenharConsumo();
}
function desenharTanque(p, cor, t = 1) {
  const h = Math.round(p / 100 * 54);
  return `<svg width="${54 * t}" height="${64 * t}" viewBox="0 0 54 64"><rect x="4" y="4" width="46" height="58" rx="8" fill="#0b1118" stroke="#3a4a5a" stroke-width="2"/><rect x="6" y="${60 - h}" width="42" height="${h}" rx="6" fill="${cor}"/></svg>`;
}

// ---------- tela inicial ----------
function desenharCasa() {
  const agora = new Date();
  $("hora").textContent = agora.toTimeString().slice(0, 5);
  $("data").textContent = DIAS[agora.getDay()] + " " + agora.getDate() + "/" + String(agora.getMonth() + 1).padStart(2, "0");
  const c = D.clima;
  if (c) {
    $("climaIcone").innerHTML = iconeTempo(c.current.weather_code, c.current.is_day, 46);
    $("temp").textContent = neg(Math.round(c.current.temperature_2m)) + "°";
    $("tmax").textContent = "▲" + Math.round(c.daily.temperature_2m_max[0]) + "°"; $("tmin").textContent = "▼" + Math.round(c.daily.temperature_2m_min[0]) + "°";
    $("umid").textContent = c.current.relative_humidity_2m + " %";
    const lua = faseLua();
    $("faixaSol").innerHTML = `<span class="lin"><span class="sol">☀</span><span class="num">${c.daily.sunrise[0].slice(11)}</span></span><span class="lin"><span class="lar">☀</span><span class="num">${c.daily.sunset[0].slice(11)}</span></span><span class="lin"><span>☾</span><span class="num">${lua.ilum} %</span></span>`;
    // alerta de chuva nas proximas 6 h
    const h0 = new Date().getHours(); const pp = c.hourly.precipitation_probability.slice(h0, h0 + 6);
    const k = pp.findIndex(v => v >= 60);
    $("alertaChuva").innerHTML = k >= 0 ? `<div class="cartao lin" style="background:#1e78d6"><b>Chuva prevista às ${(h0 + k) % 24}h</b><span style="margin-left:auto" class="num">${pp[k]} %</span></div>` : "";
    $("previsao").innerHTML = [1, 2, 3].map(d => { const dt = new Date(c.daily.time[d] + "T12:00");
      return `<div style="text-align:center"><div class="rot">${DIAS[dt.getDay()]}</div>${iconeTempo(c.daily.weather_code[d], true, 34)}<div class="num" style="font-size:13px"><span class="lar">${Math.round(c.daily.temperature_2m_max[d])}°</span> <span class="azul">${Math.round(c.daily.temperature_2m_min[d])}°</span></div><div class="num cinza" style="font-size:12px">${c.daily.precipitation_probability_max[d]} %</div></div>`; }).join("");
  }
  // caixas
  $("caixasResumo").innerHTML = [0, 1].map(i => { const x = caixa(i);
    if (!Casa.chave()) return `<div class="fraco" style="font-size:13px">Caixa ${i + 1}: falta a chave da casa (Ajustes)</div>`;
    if (!x.ok) return `<div class="lin">${desenharTanque(0, "#2c3540")}<div><div class="rot">Caixa ${i + 1}</div><div class="fraco">sem leitura</div></div></div>`;
    const cor = x.nivel < 25 ? COR.verm : x.nivel < 50 ? COR.sol : COR.verde;
    return `<div class="lin">${desenharTanque(x.nivel, "#3aa0ff", 1.5)}<div><div class="rot">Caixa ${i + 1}</div><div class="num grande" style="color:${cor}">${nf(x.nivel)}<span class="uni">%</span></div><div class="num cinza" style="font-size:13px">${nf(x.nivel * 10)} L</div></div></div>`; }).join("");
  // robo
  const r = D.robo;
  $("roboResumo").innerHTML = !Xiaomi.logado() ? `<span class="fraco">entrar na conta Xiaomi (Ajustes)</span>` : !r ? `<span class="fraco">buscando...</span>` :
    `<div style="font-weight:700;font-size:17px">${trabalhando(r.estado) && comodoAtivo() ? COMODOS[comodoAtivo().k].nome + " · " + estadoTxt(r.estado) : estadoTxt(r.estado)}</div><div class="num cinza" style="font-size:13px;margin-top:4px">bateria ${r.bateria} %</div>`;
  // solar
  const s = D.sol;
  $("solarResumo").innerHTML = !Solar.logado() ? `<span class="fraco">entrar no SmartClient (Ajustes)</span>` : !s ? `<span class="fraco">buscando...</span>` :
    `<div class="num medio sol">${nf(s.hoje, 1)}<span class="uni">kWh</span></div><div class="num cinza" style="font-size:13px;margin-top:4px">agora ${nf(s.potKW, 2)} kW</div>`;
}

// ---------- robo (Maradona): mesmas telas do painel ----------
const COMODOS = [
  { nome: "Sala", k: "sala", id: "923001051911", asp: 2, agua: 1, min: 24, largo: true },
  { nome: "Casal", k: "casal", id: "923001051916", asp: 3, agua: 1, min: 14, largo: true },
  { nome: "Daniel", k: "daniel", id: "923001051964", asp: 3, agua: 1, min: 9 },
  { nome: "André", k: "andre", id: "923001051954", asp: 3, agua: 1, min: 10 },
  { nome: "Computador", k: "comp", id: "923001051912", asp: 3, agua: 1, min: 11, largo: true },
];
const CORCOM = ["#6ec4b2", "#f2968c", "#b89ce6", "#80b0e8", "#f6be5c"];
function estadoTxt(e) { return ({ 1: "parado", 2: "pausado", 3: "voltando à base", 4: "carregando", 5: "limpando", 6: "limpando", 7: "limpando", 10: "na base", 13: "carregado" })[e] || (e == null ? "..." : "estado " + e); }
const limpando = e => e === 5 || e === 6 || e === 7;
const trabalhando = e => limpando(e) || e === 2 || e === 3;
const RP = () => (D.casa && D.casa.robo) || {};   // o que o painel publicou: agenda, tempos aprendidos, comodo ativo
function tempoComodo(i) { const t = RP().tempos, l = ler("roboTempos", {}); return t && t[i] > 60 ? t[i] : l[i] > 60 ? l[i] : COMODOS[i].min * 60; }
function aprendido(i) { const a = RP().aprendido; return !!(a && a[i]); }
// comodo sendo limpo: o mais recente entre o que o app mandou e o que o painel mandou
function comodoAtivo() {
  const app = ler("roboAtivo", null), pn = RP();
  const daApp = app && app.k >= 0 ? app : null, doPainel = pn.ativo >= 0 && pn.inicio ? { k: pn.ativo, inicio: pn.inicio * 1000 } : null;
  if (daApp && doPainel) return daApp.inicio >= doPainel.inicio ? daApp : doPainel;
  return daApp || doPainel;
}
async function lerRobo() {
  if (!Xiaomi.logado()) return;
  try {
    if (!Xiaomi.s.did) await Xiaomi.acharRobo();
    const p = await Xiaomi.props([[2, 1], [3, 1], [7, 22], [7, 23]]);
    const antes = D.robo && D.robo.estado;
    D.robo = { estado: p["2.1"], bateria: p["3.1"], tempo: p["7.22"], area: p["7.23"], em: Date.now() }; D.roboErro = null;
    const at = ler("roboAtivo", null);
    if (at && !trabalhando(D.robo.estado) && Date.now() - at.inicio > 30000) {   // terminou: aprende o tempo do comodo (media simples no celular)
      if (limpando(antes) || antes === 3) { const seg = Math.round((Date.now() - at.inicio - (at.pausado || 0)) / 1000); const t = ler("roboTempos", {}); if (seg > 60) { t[at.k] = t[at.k] ? Math.round((t[at.k] * 2 + seg) / 3) : seg; guardar("roboTempos", t); } }
      guardar("roboAtivo", null);
    }
  } catch (e) { log("[robo]", e.message); D.roboErro = e.message; }
  desenharCasa(); const t = pilha.at(-1); if (t === "robo") desenharRobo(); if (t === "limpeza") desenharLimpeza();
  if (t === "robo" && D.robo && trabalhando(D.robo.estado) && comodoAtivo()) { pilha.pop(); ir("limpeza"); }
}
function abrirRobo() { desenharRobo(); lerRobo(); if (!D.casa) atualizarCasa(); }
function seloEstado(e) {
  if (limpando(e)) return `<svg width="30" height="30" viewBox="0 0 30 30" class="gira"><circle cx="15" cy="15" r="13" fill="none" stroke="#ffc83d" stroke-width="2.5"/><g stroke="#ffc83d" stroke-width="3.5" stroke-linecap="round"><line x1="15" y1="15" x2="15" y2="5"/><line x1="15" y1="15" x2="23.7" y2="20"/><line x1="15" y1="15" x2="6.3" y2="20"/></g></svg>`;
  if (e === 2) return `<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13" fill="none" stroke="#ff9f1a" stroke-width="2.5"/><rect x="9.5" y="8" width="4" height="14" rx="1.5" fill="#ff9f1a"/><rect x="16.5" y="8" width="4" height="14" rx="1.5" fill="#ff9f1a"/></svg>`;
  if (e === 3) return `<svg width="30" height="30" viewBox="0 0 30 30"><path d="M15 5 L26 15 H22 V25 H8 V15 H4 Z" fill="#2fd16b"/></svg>`;
  return "";
}
function bateriaSvg(b, carregando) {
  const cor = b == null ? "#aab4bf" : b < 20 ? "#e53935" : b < 40 ? "#ff9f1a" : "#2faa5a", partes = b == null ? 0 : Math.max(0, Math.min(4, Math.floor((b + 24) / 25)));
  let s = `<svg viewBox="0 0 58 30" style="height:100%;max-height:44px"><rect x="2" y="3" width="46" height="24" rx="6" fill="#141414"/><rect x="5" y="6" width="40" height="18" rx="3" fill="#fafaf6"/><rect x="49" y="10" width="6" height="10" rx="2" fill="#141414"/>`;
  for (let i = 0; i < 4; i++) s += `<rect x="${7 + i * 10}" y="8" width="8" height="14" rx="2" fill="${i < partes ? cor : "#dcdcd6"}"${carregando && i === partes - 1 ? ' class="pisca"' : ""}/>`;
  return s + "</svg>";
}
let confirmar = null;
function desenharRobo() {
  const r = D.robo, at = comodoAtivo();
  $("roboEstado").textContent = r ? estadoTxt(r.estado) + " · " + r.bateria + " %" : "...";
  $("roboAviso").innerHTML = !Xiaomi.logado() ? `<div class="aviso">Entre na conta Xiaomi em Ajustes para comandar o robô.</div>` : D.roboErro ? `<div class="aviso erro">${D.roboErro}</div>` : "";
  const nAg = (RP().agenda || []).filter(a => a.on).length;
  $("comodos").innerHTML = COMODOS.map((c, i) => {
    const ativo = r && trabalhando(r.estado) && at && at.k === i;
    return `<div class="ladrilho toque${c.largo ? " largo" : ""}" style="background-image:url(img/${c.k}.jpg)" onclick="tocarComodo(${i})">
      ${ativo ? `<div class="limpa"></div><div class="selo">${seloEstado(r.estado)}</div>` : ""}
      <div class="tempo"><i class="${aprendido(i) ? "ok" : ""}"></i>≈ ${Math.round(tempoComodo(i) / 60)} min</div>
      ${confirmar === i ? `<div class="confirma">Toque de novo para limpar ${c.nome}</div>` : ""}</div>`; }).join("") +
    `<div class="ladrilho toque lin" style="background-image:url(img/bat.jpg);justify-content:center;gap:10px;padding:14%" onclick="acharMaradona(this)">
       ${bateriaSvg(r ? r.bateria : null, r && r.estado === 4)}<span class="num" style="font-size:26px;color:#141414;white-space:nowrap">${r ? r.bateria : "-"}<span style="font-size:14px"> %</span></span></div>
     <div class="ladrilho toque" style="background-image:url(img/agenda.jpg)" onclick="ir('agenda')">${nAg ? `<span class="num" style="position:absolute;right:12px;top:50%;transform:translateY(-50%);width:30px;height:30px;border-radius:50%;background:#141414;color:#2fd16b;display:grid;place-items:center">${nAg}</span>` : ""}</div>`;
}
async function tocarComodo(i) {
  const r = D.robo, at = comodoAtivo();
  if (r && trabalhando(r.estado) && at && at.k === i) { ir("limpeza"); return; }   // ja esta limpando: abre a limpeza
  if (confirmar !== i) { confirmar = i; desenharRobo(); setTimeout(() => { if (confirmar === i) { confirmar = null; desenharRobo(); } }, 4000); return; }
  confirmar = null; desenharRobo(); await limparComodo(i);
}
async function limparComodo(i) {
  const c = COMODOS[i];
  $("roboAviso").innerHTML = `<div class="aviso">Mandando limpar ${c.nome}...</div>`;
  try {
    await ajustarPotencia(c.asp);
    await Xiaomi.definir(7, 5, c.asp); await Xiaomi.definir(7, 6, c.agua);
    const ok = await Xiaomi.acao(2, 7, [{ piid: 10, value: c.id }]);
    if (ok) { guardar("roboAtivo", { k: i, inicio: Date.now(), pausado: 0 }); $("roboAviso").innerHTML = ""; ir("limpeza"); }
    else $("roboAviso").innerHTML = `<div class="aviso erro">O robô não confirmou.</div>`;
  } catch (e) { $("roboAviso").innerHTML = `<div class="aviso erro">${e.message}</div>`; }
  setTimeout(lerRobo, 3000);
}
// o Mi Home esta no modo personalizado: cada comodo tem a propria potencia; poe a do comodo escolhido em todos
async function ajustarPotencia(pot) {
  try {
    const m = await Xiaomi.props([[10, 2]]); const mapa = m["10.2"]; if (!mapa) return;
    const j = await Xiaomi.api("/miotspec/action", { params: { did: Xiaomi.s.did, siid: 7, aiid: 10, in: [{ piid: 33, value: mapa }] } });
    const out = (j.result && j.result.out) || []; const pref = (out.find(o => o.piid === 34) || {}).value; if (!pref) return;
    const novo = String(pref).replace(/([A-Za-z0-9]+_[A-Za-z0-9]+_[A-Za-z0-9]+_)([A-Za-z0-9]+)/g, (a, ini) => ini + pot);
    await Xiaomi.api("/miotspec/action", { params: { did: Xiaomi.s.did, siid: 7, aiid: 9, in: [{ piid: 34, value: novo }, { piid: 33, value: mapa }] } });
  } catch (e) { log("[robo] potencia", e.message); }
}
async function acharMaradona(el) {   // como no painel: o toque na bateria faz o robo avisar onde esta
  el.style.filter = "brightness(1.3)";
  try { await Xiaomi.definir(4, 1, true); } catch (e) { log(e.message); }
  setTimeout(() => el.style.filter = "", 800);
}

// ---- tela de limpeza ----
function desenharLimpeza() {
  const r = D.robo || {}, at = comodoAtivo(), i = at ? at.k : -1, c = COMODOS[i];
  $("lzTopo").style.backgroundImage = c ? `url(img/${c.k}.jpg)` : "none";
  $("lzSelo").innerHTML = seloEstado(r.estado);
  $("lzAviso").innerHTML = !c && trabalhando(r.estado) ? `<div class="aviso">Limpeza iniciada fora do painel e do app (Mi Home).</div>` : "";
  const total = c ? tempoComodo(i) : 0;
  let feito = at ? (Date.now() - at.inicio - (at.pausado || 0)) / 1000 : 0;
  if (!at && r.tempo > 0) feito = r.tempo * 60;
  if (r.estado === 2 && at && at.pausaEm) feito -= (Date.now() - at.pausaEm) / 1000;
  feito = Math.max(0, feito);
  const pct = !trabalhando(r.estado) && at ? 100 : total ? Math.min(99, Math.round(feito / total * 100)) : 0;
  const resta = Math.max(0, total - feito);
  const mmss = s => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  // anel
  const cv = $("lzAnel"), { g, w, h } = tela(cv), cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 12;
  g.lineWidth = Math.max(10, R * 0.14); g.lineCap = "round";
  g.strokeStyle = "#2c3540"; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = c ? CORCOM[i] : COR.sol; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct / 100); g.stroke();
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `700 ${Math.round(R * 0.62)}px "Roboto Mono",monospace`; g.fillText(String(pct), cx - R * 0.08, cy);
  g.font = `700 ${Math.round(R * 0.2)}px system-ui`; g.fillStyle = COR.cinza; g.fillText("%", cx + R * 0.48, cy + R * 0.12);
  const relogio = `<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="12" fill="none" stroke="#fff" stroke-width="2.8"/><path d="M15 8 V15 L20 18" stroke="#fff" stroke-width="2.8" fill="none" stroke-linecap="round"/></svg>`;
  const ampulheta = `<svg width="30" height="30" viewBox="0 0 30 30"><path d="M8 4 H22 M8 26 H22 M10 4 C10 12 20 12 20 15 C20 18 10 18 10 26 M20 4 C20 12 10 12 10 15 C10 18 20 18 20 26" stroke="#ffc83d" stroke-width="2.8" fill="none"/></svg>`;
  const area = `<svg width="30" height="30" viewBox="0 0 30 30"><path d="M5 11 V5 H11 M19 5 H25 V11 M25 19 V25 H19 M11 25 H5 V19" stroke="#3aa0ff" stroke-width="2.8" fill="none"/></svg>`;
  $("lzDados").innerHTML = `<div class="lzl">${relogio}<span>${mmss(feito)}</span></div><div class="lzl sol">${ampulheta}<span>${c ? mmss(resta) : "--:--"}</span></div>
    <div class="lzl azul">${area}<span>${r.area >= 0 && at ? r.area : 0}<span class="uni">m²</span></span></div>`;
  const barras = (n, cor) => `<svg width="26" height="20" viewBox="0 0 26 20">${[0, 1, 2, 3].map(k => `<rect x="${k * 6.5}" y="${14 - k * 4}" width="4.5" height="${6 + k * 4}" rx="1.2" fill="${k < n ? cor : "#3a4450"}"/>`).join("")}</svg>`;
  $("lzInfo").innerHTML = `<div class="cartao lin" style="justify-content:center;height:56px">${bateriaSvg(r.bateria, r.estado === 4)}<span class="num" style="white-space:nowrap">${r.bateria ?? "-"} %</span></div>
    <div class="cartao lin" style="justify-content:center;height:56px"><span style="font-size:24px">💨</span>${barras(c ? c.asp + 1 : 0, "#ff9f1a")}</div>
    <div class="cartao lin" style="justify-content:center;height:56px"><span style="font-size:22px">💧</span>${barras(c ? c.agua + 1 : 0, "#3aa0ff")}</div>`;
  const pausado = r.estado === 2;
  $("lzBotoes").innerHTML = `<button class="bigbt toque" style="background:${pausado ? "linear-gradient(#ffe08a,#e8b13a)" : "linear-gradient(#f4f6f8,#cfd6dd)"}" onclick="roboPausar()">
      <svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="none" stroke="#141414" stroke-width="5"/>${pausado ? '<path d="M26 20 L46 32 L26 44 Z" fill="#2fd16b" stroke="#141414" stroke-width="3" stroke-linejoin="round"/>' : '<rect x="22" y="20" width="7" height="24" rx="2" fill="#141414"/><rect x="35" y="20" width="7" height="24" rx="2" fill="#141414"/>'}</svg></button>
    <button class="bigbt toque" style="background:linear-gradient(#b5ec8e,#78c95a)" onclick="roboBase()">
      <svg width="64" height="64" viewBox="0 0 64 64"><path d="M32 8 L58 32 H50 V56 H14 V32 H6 Z" fill="#fff" stroke="#141414" stroke-width="4" stroke-linejoin="round"/><path d="M35 24 L26 38 H32 L29 50 L40 34 H34 Z" fill="#2faa5a" stroke="#141414" stroke-width="2.5" stroke-linejoin="round"/></svg></button>`;
}
async function roboPausar() {
  const at = ler("roboAtivo", null), pausar = !(D.robo && D.robo.estado === 2);
  try {
    let ok;
    if (pausar) ok = await Xiaomi.acao(2, 2, []);
    else if (at) ok = await Xiaomi.acao(2, 7, [{ piid: 10, value: COMODOS[at.k].id }]);   // continua: manda o mesmo comodo (nunca a casa toda)
    else ok = await Xiaomi.acao(2, 1, []);
    if (ok && at) { if (pausar) at.pausaEm = Date.now(); else if (at.pausaEm) { at.pausado = (at.pausado || 0) + Date.now() - at.pausaEm; at.pausaEm = 0; } guardar("roboAtivo", at); }
  } catch (e) { log(e.message); }
  setTimeout(lerRobo, 2000);
}
async function roboBase() { try { await Xiaomi.acao(3, 1, []); } catch (e) { log(e.message); } setTimeout(lerRobo, 2000); }

// ---- agenda (fica no painel; o app le e muda pela ponte) ----
const DIAS_AG = "DSTQQSS";
function agendaAtual() { return (RP().agenda || []).map(a => ({ ...a })); }
function desenharAgenda() {
  const ag = agendaAtual();
  if (!Casa.chave()) { $("agLista").innerHTML = `<div class="aviso">Falta a chave da casa: em Ajustes, pegue a chave no Wi Fi de casa.</div>`; return; }
  $("agLista").innerHTML = ag.map((a, i) => `<div class="agItem">
      <div class="num toque" style="font-size:30px;flex:none;color:${a.on ? "#fff" : "#7d8894"}" onclick="abrirEditor(${i})">${String(a.h).padStart(2, "0")}:${String(a.m).padStart(2, "0")}</div>
      <img src="img/m_${COMODOS[a.k].k}.png" class="toque" style="width:40px;height:40px;opacity:${a.on ? 1 : .55}" onclick="abrirEditor(${i})">
      <div class="lin toque" style="gap:2px;flex:1;min-width:0" onclick="abrirEditor(${i})">${[...DIAS_AG].map((d, k) => `<span class="dia diaP${k === 0 || k === 6 ? " fds" : ""}${a.dias & (1 << k) ? " on" : ""}">${d}</span>`).join("")}</div>
      <div class="chave toque${a.on ? " on" : ""}" onclick="agAlternar(${i})"></div></div>`).join("") +
    (ag.length < 4 ? `<div class="agMais toque" onclick="abrirEditor(-1)">+</div>` : "");
}
async function gravarAgenda(ag) {   // manda a agenda nova para o painel (a mais nova ganha)
  let atual = {}; try { atual = (await Casa.tudo()).robo || {}; } catch (e) {}
  const novo = { ...atual, agenda: ag.sort((a, b) => a.h * 60 + a.m - (b.h * 60 + b.m)), agendaEm: Math.floor(Date.now() / 1000) };
  const ok = await Casa.set("robo", novo);
  if (ok) { D.casa = D.casa || {}; D.casa.robo = novo; }
  return ok;
}
async function agAlternar(i) { const ag = agendaAtual(); ag[i].on = ag[i].on ? 0 : 1; await gravarAgenda(ag); desenharAgenda(); }
let ED = null;
function abrirEditor(i) { const ag = agendaAtual(); ED = { i, a: i >= 0 ? { ...ag[i] } : { h: 8, m: 0, k: 0, dias: 0b0111110, on: 1 } }; ir("editor"); }
function desenharEditor() {
  if (!ED) return; const a = ED.a;
  $("edTitulo").textContent = ED.i >= 0 ? "Editar horário" : "Novo horário";
  $("edHora").innerHTML = `<div class="lin" style="justify-content:center;gap:28px"><span class="seta toque" onclick="edMudar('h',1)">⌃</span><span class="seta toque" onclick="edMudar('m',5)">⌃</span></div>
    <div class="num" style="font-size:64px;text-align:center;line-height:1.1">${String(a.h).padStart(2, "0")}:${String(a.m).padStart(2, "0")}</div>
    <div class="lin" style="justify-content:center;gap:28px"><span class="seta toque" onclick="edMudar('h',-1)">⌄</span><span class="seta toque" onclick="edMudar('m',-5)">⌄</span></div>`;
  $("edComodos").innerHTML = COMODOS.map((c, k) => `<img src="img/m_${c.k}.png" class="mini toque${a.k === k ? " sel" : ""}" onclick="ED.a.k=${k};desenharEditor()">`).join("");
  $("edDias").innerHTML = [...DIAS_AG].map((d, k) => `<span class="dia toque${k === 0 || k === 6 ? " fds" : ""}${a.dias & (1 << k) ? " on" : ""}" onclick="ED.a.dias^=${1 << k};desenharEditor()">${d}</span>`).join("");
}
function edMudar(c, d) { const a = ED.a; if (c === "h") a.h = (a.h + d + 24) % 24; else a.m = (a.m + d + 60) % 60; desenharEditor(); }
async function edSalvar() {
  if (!ED.a.dias) { $("edDias").style.outline = "2px solid var(--verm)"; setTimeout(() => $("edDias").style.outline = "", 600); return; }
  const ag = agendaAtual(); ED.a.on = 1; if (ED.i >= 0) ag[ED.i] = ED.a; else ag.push(ED.a);
  if (await gravarAgenda(ag)) voltar(); else alert("Não consegui gravar: sem internet ou sem a chave da casa.");
}
async function edApagar() { const ag = agendaAtual(); if (ED.i >= 0) { ag.splice(ED.i, 1); await gravarAgenda(ag); } voltar(); }

// ---------- caixas ----------
let calConf = null;
function desenharCaixas() {
  const nomes = ["Caixa 1 (Bakof)", "Caixa 2 (Dagua)"];
  $("caixasDet").innerHTML = [0, 1].map(i => { const x = caixa(i), c = calib(i);
    const st = !D.casa || !D.casa["caixa" + (i + 1)] ? "sem leitura ainda" : x.idade > 15 ? `última leitura há ${nf(x.idade)} min` : `medida ${nf(x.dist, 1)} cm · sinal ${neg(x.rssi)} dBm`;
    return `<div class="cartao cresce meio"><div class="ent"><span style="font-weight:700">${nomes[i]}</span><span class="num cinza" style="font-size:13px">${st}</span></div>
     <div class="lin" style="margin:10px 0">${desenharTanque(x.ok ? x.nivel : 0, "#3aa0ff", 1.4)}<div><div class="num grande">${x.ok ? nf(x.nivel) : "--"}<span class="uni">%</span></div><div class="num cinza">${x.ok ? nf(x.nivel * 10) + " L" : ""}</div></div></div>
     <div class="num fraco" style="font-size:12px;margin-bottom:8px">cheia ${nf(c.cheia, 1)} cm · vazia ${nf(c.vazia, 1)} cm${c.estimada ? " (estimada)" : ""}</div>
     <div class="grade2"><button class="botao" onclick="calibrar(${i},'cheia')">${calConf === i + "cheia" ? "Confirmar CHEIA" : "CHEIA"}</button><button class="botao" onclick="calibrar(${i},'vazia')">${calConf === i + "vazia" ? "Confirmar VAZIA" : "VAZIA"}</button></div></div>`; }).join("");
}
async function calibrar(i, tipo) {
  const x = caixa(i); if (!x.ok || !(x.dist > 0)) { log("sem medida para calibrar"); return; }
  if (calConf !== i + tipo) { calConf = i + tipo; desenharCaixas(); setTimeout(() => { if (calConf === i + tipo) { calConf = null; desenharCaixas(); } }, 4000); return; }
  calConf = null; const c = Object.assign({}, calib(i));
  if (tipo === "cheia") { c.cheia = x.dist; if (!c.vaziaMarcada) c.vazia = x.dist + COLUNA[i]; } else { c.vazia = x.dist; c.vaziaMarcada = true; }
  c.quando = Math.floor(Date.now() / 1000); delete c.estimada;
  await Casa.set("calib" + (i + 1), c); await atualizarCasa();
}

// ---------- solar ----------
const hojeIso = (d = 0, anos = 0) => { const t = new Date(Date.now() + d * 86400000); return (t.getFullYear() - anos) + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0"); };
async function atualizarSolar(curvas) {
  if (!Solar.logado()) return;
  try { D.sol = await Solar.agora(); D.solErro = null;
    // o inversor desliga a noite: o ultimo dado (de ontem) traz o "hoje" de ontem; depois da meia noite vira 0
    const q = D.sol.quando || "", hj = hojeIso();
    if (q && q.slice(0, 10) !== hj) { D.sol.hoje = 0; D.sol.potKW = 0; }
    if (q && q.slice(0, 7) !== hj.slice(0, 7)) D.sol.mes = 0;
    else {   // a nuvem as vezes manda o "mes" igual ao dia (26 kWh quando ja eram 41 kWh): soma os dias
      try { const ag = new Date(), ds = await Solar.dias(ag.getFullYear(), ag.getMonth() + 1);
        const antes = ds.slice(0, ag.getDate() - 1).reduce((a, v) => a + (v || 0), 0);
        if ((D.sol.mes || 0) < antes + (D.sol.hoje || 0)) D.sol.mes = antes + (D.sol.hoje || 0); } catch (e) {} } } catch (e) { log("[solar]", e.message); D.solErro = e.message; }
  if (curvas) { try { D.curvaHoje = await Solar.curva(hojeIso()); if (D.diaOntem !== hojeIso(-1)) { D.curvaOntem = await Solar.curva(hojeIso(-1)); D.diaOntem = hojeIso(-1); } } catch (e) {} }
  desenharCasa(); if (pilha.at(-1) === "solar") desenharSolar();
}
function abrirSolar() { desenharSolar(); atualizarSolar(true); }
function desenharSolar() {
  const s = D.sol || {};
  $("solAviso").innerHTML = !Solar.logado() ? `<div class="aviso">Entre com o login do SmartClient em Ajustes.</div>` : D.solErro ? `<div class="aviso erro">${D.solErro}</div>` : "";
  let atras = null; if (s.quando) atras = Math.round((Date.now() - new Date(s.quando.replace(" ", "T") + "-03:00")) / 60000);
  const hr = new Date().getHours(), noite = hr >= 18 || hr < 5;
  $("solStatus").innerHTML = atras == null ? "" : noite ? `<span class="fraco">● noite</span>` : `<span style="color:${atras > 20 ? COR.lar : COR.verde}">●</span> há ${atras} min${s.temp != null ? " · " + nf(s.temp) + " °C" : ""}`;
  // medidor
  const { g, w } = tela($("gauge")); const cx = w / 2, cy = 78, r = 54, p = Math.min(1, (s.potKW || 0) / SOL_MAX_KW);
  g.lineWidth = 14; g.lineCap = "round"; g.strokeStyle = COR.linha; g.beginPath(); g.arc(cx, cy, r, Math.PI, 2 * Math.PI); g.stroke();
  g.strokeStyle = COR.sol; g.beginPath(); g.arc(cx, cy, r, Math.PI, Math.PI + Math.PI * Math.max(0.01, p)); g.stroke();
  g.fillStyle = COR.texto; g.font = "700 26px ui-monospace,monospace"; g.textAlign = "center"; g.fillText(nf(s.potKW, 2), cx, cy - 4);
  g.font = "600 12px system-ui"; g.fillStyle = COR.cinza; g.fillText("kW agora", cx, cy + 14); g.fillText(nf(p * 100) + " % de " + SOL_MAX_KW + " kW", cx, cy + 34);
  $("solHoje").innerHTML = nf(s.hoje, 1) + `<span class="uni">kWh</span>`;
  // ontem ate a mesma hora
  const k = Math.floor((new Date().getHours() * 60 + new Date().getMinutes()) / 5);
  $("solOntem").innerHTML = "";
  if (D.curvaOntem && hojeIso(-1) > NUVEM_DESDE) { const o = D.curvaOntem.slice(0, k + 1).reduce((a, v) => a + (v || 0) / 12, 0); const dif = o > 0.5 ? Math.round((s.hoje / o - 1) * 100) : null;
    $("solOntem").innerHTML = `<span class="cinza">ontem ${nf(o, 1)} kWh</span> ${dif == null ? "" : `<span class="${dif >= 0 ? "verde" : "verm"}">${dif >= 0 ? "▲" : "▼"} ${Math.abs(dif)} %</span>`}`; }
  $("solReais").textContent = s.hoje != null ? "≈ R$ " + nf(s.hoje * VALOR_GERADO) + " de economia" : "";
  $("solMes").innerHTML = nf(s.mes) + `<span class="uni">kWh</span>`;
  $("solMesTxt").textContent = hojeIso().slice(0, 7) === NUVEM_DESDE.slice(0, 7) ? "desde " + parseInt(NUVEM_DESDE.slice(8)) + " ›" : "histórico ›";
  const rad = D.solSol && D.solSol.daily.shortwave_radiation_sum[1], nuv = D.solSol && D.solSol.daily.cloud_cover_mean[1];
  $("solAmanha").innerHTML = rad ? "≈ " + nf(rad / 3.6 * SOL_KWP * 0.8) + `<span class="uni">kWh</span>` : "--";
  $("solAmanhaTxt").textContent = nuv == null ? "" : nuv < 30 ? "sol forte" : nuv < 70 ? "sol com nuvens" : "nublado";
  const ct = D.casa && D.casa.contas; const exc = ct ? ct.casas.reduce((a, c) => a + c.saldo, 0) : null;
  $("solExc").innerHTML = exc == null ? "--" : nf(exc) + `<span class="uni">kWh</span>`;
  $("solExcR").textContent = exc == null ? "" : "≈ R$ " + nf(exc * (ct.valorCredito || 0.6)) + " ›";
  desenharCurva($("curva"), D.curvaHoje, null, "kW", COR.sol);
  if (D.curvaHoje) { let mx = 0, km = 0; D.curvaHoje.forEach((v, i) => { if (v > mx) { mx = v; km = i; } }); $("solPico").textContent = mx > 0 ? "pico " + nf(mx, 1) + " kW às " + Math.floor(km / 12) + ":" + String(km % 12 * 5).padStart(2, "0") : ""; }
}
function desenharCurva(c, curva, ant, uni, cor) {
  const { g, w, h } = tela(c); const x0 = 34, x1 = w - 6, yb = h - 22, H = h - 46;
  let mx = 1; for (const a of [curva, ant]) if (a) a.forEach(v => { if (v > mx) mx = v; });
  const esc = escala(mx); eixoY(g, x0, x1, yb, H, esc, uni);
  const X = i => x0 + (i - 66) / (222 - 66) * (x1 - x0);   // de 5h30 a 18h30
  g.fillStyle = COR.fraco; g.textAlign = "center"; g.textBaseline = "top";
  for (const hh of [6, 9, 12, 15, 18]) g.fillText(hh + "h", X(hh * 12), yb + 6);
  const linha = (a, cr, preenche) => { if (!a) return; g.beginPath(); let ini = -1, ult = -1;
    a.forEach((v, i) => { if (v == null || i < 66 || i > 222) return; const x = X(i), y = yb - v / esc.topo * H; if (ini < 0) { g.moveTo(x, y); ini = i; } else g.lineTo(x, y); ult = i; });
    g.strokeStyle = cr; g.lineWidth = 2.5; g.stroke();
    if (preenche && ini >= 0) { g.lineTo(X(ult), yb); g.lineTo(X(ini), yb); g.closePath(); g.fillStyle = cr + "40"; g.fill(); } };
  linha(ant, COR.cinza, false); linha(curva, cor, true);
}

// ---------- historico (mes > dia > hora) ----------
const H = { nivel: "mes", ano: null, mes: null, dia: null, vsAno: false, dados: null };
function abrirHistHoje() { const t = new Date(); Object.assign(H, { nivel: "hora", ano: t.getFullYear(), mes: t.getMonth() + 1, dia: t.getDate(), vsAno: false }); pilha.push("hist"); mostrarSo("hist"); carregarHist(); }
function mostrarSo(t) { document.querySelectorAll(".tela").forEach(s => s.classList.toggle("ativa", s.id === "t-" + t)); }
function abrirHist() { pilhaHist.length = 0; Object.assign(H, { nivel: "mes" }); carregarHist(); }
async function carregarHist() {
  $("histTitulo").textContent = H.nivel === "mes" ? "Geração por mês" : H.nivel === "dia" ? MESES[H.mes - 1] + "/" + String(H.ano).slice(2) + " por dia" : H.dia + "/" + String(H.mes).padStart(2, "0") + "/" + H.ano;
  $("histSub").textContent = "buscando na nuvem..."; $("histTot").textContent = ""; tela($("histCanvas"));
  try {
    if (H.nivel === "mes") { const t = new Date(), A = t.getFullYear(); const a1 = await Solar.meses(A), a0 = await Solar.meses(A - 1);
      H.dados = []; for (let j = 0; j < 12; j++) { let m = t.getMonth() - 11 + j, a = A; if (m < 0) { m += 12; a--; } const k = a + "-" + String(m + 1).padStart(2, "0"); let v = k < NUVEM_DESDE.slice(0, 7) ? null : (a === A ? a1 : a0)[m], conta = false;
        if (!(v > 0) && CONTA_SITIO[k]) { v = CONTA_SITIO[k]; conta = true; }
        H.dados.push({ rot: MESES[m], ano: a, mes: m + 1, v, conta }); } }
    else if (H.nivel === "dia") { const d = await Solar.dias(H.ano, H.mes); const n = new Date(H.ano, H.mes, 0).getDate(); H.dados = d.slice(0, n).map((v, i) => ({ rot: String(i + 1), dia: i + 1, v })); }
    else { const iso = H.ano + "-" + String(H.mes).padStart(2, "0") + "-" + String(H.dia).padStart(2, "0"); H.dados = await Solar.curva(iso);
      H.ant = H.vsAno ? await Solar.curva((H.ano - 1) + iso.slice(4)) : null; }
  } catch (e) { $("histSub").textContent = e.message; return; }
  desenharHist();
}
function desenharHist() {
  const c = $("histCanvas");
  if (H.nivel === "hora") {
    desenharCurva(c, H.dados, H.ant, "kW", COR.sol);
    const tot = H.dados.reduce((a, v) => a + (v || 0) / 12, 0), totA = H.ant ? H.ant.reduce((a, v) => a + (v || 0) / 12, 0) : null;
    $("histSub").textContent = "curva a cada 5 min"; $("histTot").textContent = nf(tot, 1) + " kWh";
    const iso = H.ano + "-" + String(H.mes).padStart(2, "0") + "-" + String(H.dia).padStart(2, "0");
    $("histExtra").innerHTML = (iso === NUVEM_DESDE ? `<div class="dica">A nuvem começou a gravar neste dia: curva incompleta.</div>` : "") +
      ((H.ano - 1) + iso.slice(4) < NUVEM_DESDE ? "" : `<button class="botao" onclick="H.vsAno=!H.vsAno;carregarHist()">${H.vsAno ? "Esconder" : "Comparar com"} ${H.ano - 1}</button>`) +
      (H.vsAno ? `<div class="cartao" style="margin-top:10px">${totA > 0 ? `mesmo dia de ${H.ano - 1}: <b class="num">${nf(totA, 1)} kWh</b>` : `sem dado de ${H.ano - 1} na nuvem`}</div>` : "");
    $("histDica").textContent = ""; return;
  }
  const { g, w, h } = tela(c); const x0 = 40, x1 = w - 4, yb = h - 24, HH = h - 50;
  const vs = H.dados.map(d => d.v || 0); const esc = escala(Math.max(...vs, 1)); eixoY(g, x0, x1, yb, HH, esc, "kWh");
  const bw = (x1 - x0) / H.dados.length;
  H.dados.forEach((d, i) => { const hh = (d.v || 0) / esc.topo * HH; g.fillStyle = d.v == null ? COR.linha : d.conta ? COR.lar : COR.sol; g.fillRect(x0 + i * bw + 2, yb - hh, Math.max(2, bw - 4), Math.max(hh, 2));
    if (H.nivel === "mes" || (i + 1) % 5 === 0 || i === 0) { g.fillStyle = COR.fraco; g.textAlign = "center"; g.textBaseline = "top"; g.fillText(d.rot, x0 + i * bw + bw / 2, yb + 6); } });
  const tot = vs.reduce((a, b) => a + b, 0); $("histTot").textContent = nf(tot) + " kWh";
  const com = vs.filter(v => v > 0).length;
  $("histSub").textContent = H.nivel === "mes" ? "12 meses injetados" : "média " + nf(tot / Math.max(1, com), 1) + " kWh por dia" + (com < 5 ? " em " + com + (com === 1 ? " dia" : " dias") : "");
  $("histExtra").innerHTML = ""; $("histDica").textContent = H.nivel === "mes" ? "Laranja: injetado na rede (conta da Enel). Amarelo: nuvem. Toque num mês para ver os dias." : com ? "Toque num dia para ver as horas." : "Sem dados diários: os meses das contas da Enel só têm o total. A nuvem guarda os dias desde " + NUVEM_DESDE.split("-").reverse().join("/") + ".";
  c.onclick = ev => { const r = c.getBoundingClientRect(); const i = Math.floor((ev.clientX - r.left - x0) / bw); const d = H.dados[i]; if (!d) return;
    if (H.nivel === "mes") Object.assign(H, { nivel: "dia", ano: d.ano, mes: d.mes }); else Object.assign(H, { nivel: "hora", dia: d.dia, vsAno: false });
    pilhaHist.push(1); carregarHist(); };
}
const pilhaHist = [];
const voltarOriginal = window.voltar;
window.voltar = () => {
  if (pilha.at(-1) === "hist" && pilhaHist.length) { pilhaHist.pop(); H.nivel = H.nivel === "hora" ? "dia" : "mes"; carregarHist(); return true; }
  return voltarOriginal();
};

// ---------- consumo e mes a mes ----------
const amCasa = c => parseInt(c.ultimoMes) * 12 + parseInt(c.ultimoMes.slice(5)) - 1;
function kwhMes(c, am) { const k = 11 - (amCasa(c) - am); return k < 0 || k > 11 ? null : c.kwh[k]; }
function vencido(c) {   // o vencimento da ultima conta ja passou (a proxima ainda nao chegou)
  const dv = parseInt(c.venc), mv = parseInt(c.venc.slice(3)), mc = parseInt(c.ultimoMes.slice(5)), ano = parseInt(c.ultimoMes) + (mv < mc ? 1 : 0);
  return new Date() > new Date(ano, mv - 1, dv, 23, 59);
}
function desenharConsumo() {
  const ct = D.casa && D.casa.contas;
  if (!ct) { $("casasLista").innerHTML = `<div class="aviso">${Casa.chave() ? "As contas ainda não chegaram na ponte. O painel manda na próxima vez que ligar." : "Falta a chave da casa (Ajustes)."}</div>`; return; }
  const tot = ct.casas.map(c => c.kwh.reduce((a, b) => a + b, 0)); const exc = ct.casas.reduce((a, c) => a + c.saldo, 0);
  const fat = [...tot, exc], cores = [...CORES_CASAS, COR.verde], soma = fat.reduce((a, b) => a + b, 0);
  const c = $("pizza"), g = c.getContext("2d"); g.clearRect(0, 0, 150, 150); let ang = -Math.PI / 2;
  fat.forEach((v, i) => { const f = v / soma * 2 * Math.PI; g.beginPath(); g.moveTo(75, 75); g.arc(75, 75, 70, ang, ang + f); g.closePath(); g.fillStyle = cores[i]; g.fill(); ang += f; });
  g.beginPath(); g.arc(75, 75, 36, 0, 2 * Math.PI); g.fillStyle = "#171c22"; g.fill();
  g.fillStyle = COR.texto; g.font = "700 17px ui-monospace,monospace"; g.textAlign = "center"; g.fillText(nf(soma / 1000, 1), 75, 76); g.font = "600 11px system-ui"; g.fillStyle = COR.cinza; g.fillText("MWh", 75, 92);
  const nomes = [...ct.casas.map(c => c.nome), "EXCEDENTE"];
  $("pizzaLeg").innerHTML = fat.map((v, i) => `<div class="ent" style="margin:3px 0"><span class="lin"><span style="width:10px;height:10px;border-radius:3px;background:${cores[i]}"></span><b style="font-size:12px">${nomes[i]}</b></span><span class="num" style="font-size:12px;white-space:nowrap"><span class="cinza">${nf(v)} kWh</span> <span style="color:${cores[i]}">${nf(v / soma * 100)} %</span></span></div>`).join("");
  $("casasLista").innerHTML = ct.casas.map((c, i) => { const m = parseInt(c.ultimoMes.slice(5)) - 1, a = parseInt(c.ultimoMes) % 100;
    const dif = c.anoAnt > 0 ? Math.round((c.kwh[11] / c.anoAnt - 1) * 100) : null;
    return `<div class="cartao toque cresce meio" onclick="CMP.dest=${i};ir('compara')"><div class="ent"><span class="lin"><span style="width:10px;height:10px;border-radius:3px;background:${CORES_CASAS[i]}"></span><b>${c.nome}</b><span class="fraco">${c.cidade}</span></span><span class="num verde" style="font-size:13px">${nf(c.saldo)} kWh de crédito</span></div>
     <div class="num" style="margin-top:8px"><span class="medio">${nf(c.kwh[11])}</span><span class="uni">kWh</span> <span class="cinza" style="font-size:13px">${MESES[m]}/${a}</span> ${dif == null ? "" : `<span class="${dif > 0 ? "verm" : "verde"}" style="font-size:13px">${dif > 0 ? "▲" : "▼"} ${Math.abs(dif)} %</span>`}</div>
     <div class="num" style="margin-top:4px"><span class="${c.conta > 0.005 ? "lar" : "verde"}">R$ ${nf(c.conta, 2)}</span> <span class="${vencido(c) ? "fraco" : "cinza"}" style="font-size:13px">${vencido(c) ? "venceu" : "venc"} ${c.venc}</span></div></div>`; }).join("");
}
const CMP = { dest: -1, mes: 11 };
function desenharCompara() {
  const ct = D.casa && D.casa.contas; if (!ct) return;
  $("compLeg").innerHTML = ct.casas.map((c, i) => `<span class="pill toque" style="justify-content:center;${CMP.dest === i ? "outline:2px solid " + CORES_CASAS[i] : ""}" onclick="CMP.dest=CMP.dest===${i}?-1:${i};desenharCompara()"><span style="width:10px;height:10px;border-radius:50%;background:${CORES_CASAS[i]}"></span>${c.nome}</span>`).join("");
  const fim = Math.max(...ct.casas.map(amCasa));
  const cv = $("compCanvas"); const { g, w, h } = tela(cv); const x0 = 40, x1 = w - 4, yb = h - 34, HH = h - 60;
  let mx = 1; ct.casas.forEach(c => { for (let k = 0; k < 12; k++) { const v = kwhMes(c, fim - 11 + k); if (v > mx) mx = v; } });
  const esc = escala(mx); const cw = (x1 - x0) / 12, bw = Math.max(3, (cw - 6) / 3);
  g.fillStyle = COR.cartao2; g.fillRect(x0 + CMP.mes * cw, yb - HH - 4, cw, HH + 4); eixoY(g, x0, x1, yb, HH, esc, "kWh");
  for (let k = 0; k < 12; k++) { const am = fim - 11 + k, xb = x0 + k * cw + (cw - bw * 3) / 2;
    ct.casas.forEach((c, i) => { const v = kwhMes(c, am); if (v == null) return; const hh = v / esc.topo * HH; g.globalAlpha = CMP.dest < 0 || CMP.dest === i ? 1 : 0.3; g.fillStyle = CORES_CASAS[i]; g.fillRect(xb + i * bw, yb - hh, bw - 1, hh); g.globalAlpha = 1; });
    g.fillStyle = k === CMP.mes ? COR.texto : COR.fraco; g.textAlign = "center"; g.textBaseline = "top"; g.fillText(MESES[am % 12], x0 + k * cw + cw / 2, yb + 5);
    if (am % 12 === 0 || k === 0) g.fillText(String(Math.floor(am / 12) % 100), x0 + k * cw + cw / 2, yb + 19); }
  cv.onclick = ev => { const r = cv.getBoundingClientRect(); const k = Math.floor((ev.clientX - r.left - x0) / cw); if (k >= 0 && k < 12) { CMP.mes = k; desenharCompara(); } };
  const am = fim - 11 + CMP.mes; const vs = ct.casas.map(c => kwhMes(c, am)); const soma = vs.reduce((a, v) => a + (v || 0), 0);
  $("compMes").innerHTML = `<div class="ent"><b>${MESES[am % 12]}/${String(Math.floor(am / 12) % 100)}</b><span class="num cinza" style="font-size:13px">total ${nf(soma)} kWh</span></div><div class="grade3" style="margin-top:8px">` +
    ct.casas.map((c, i) => `<div><div class="lin"><span style="width:8px;height:8px;border-radius:50%;background:${CORES_CASAS[i]}"></span><span class="rot">${c.nome}</span></div>${vs[i] == null ? `<div class="fraco">sem conta</div>` : `<div class="num" style="font-size:18px">${nf(vs[i])}<span class="uni">kWh</span></div><div class="num" style="font-size:12px;color:${CORES_CASAS[i]}">${nf(vs[i] / soma * 100)} % do total</div>`}</div>`).join("") + `</div>`;
}

// ---------- ajustes ----------
function desenharAjustes() {
  $("chaveEstado").innerHTML = Casa.chave() ? `<span class="verde">● chave guardada</span>` : `<span class="lar">● sem chave: caixas e contas não aparecem</span>`;
  $("solLogin").innerHTML = Solar.logado() ? `<div class="ent"><span class="verde">● ${Solar.s.usr}</span><span class="azul toque" onclick="Solar.sair();desenharAjustes()">sair</span></div>` :
    `<input id="sUsr" placeholder="usuário do SmartClient" autocomplete="off"><input id="sPwd" type="password" placeholder="senha" style="margin-top:8px"><button class="botao pri" style="margin-top:8px" onclick="entrarSolar()">Entrar</button><div id="sMsg" class="dica" style="margin-top:6px">A senha não fica guardada: o app guarda só um código feito a partir dela.</div>`;
  $("xmLogin").innerHTML = Xiaomi.logado() ? `<div class="ent"><span class="verde">● ${Xiaomi.s.nome || "conta ligada"} ${Xiaomi.s.regiao ? "(" + Xiaomi.s.regiao + ")" : ""}</span><span class="azul toque" onclick="Xiaomi.sair();desenharAjustes()">sair</span></div>` :
    `<button class="botao pri" onclick="entrarXiaomi()">Entrar na conta Xiaomi</button><div id="xMsg" class="dica" style="margin-top:6px">Abre a tela de entrada da própria Xiaomi. Digite lá a senha e o código, se ela pedir. O app não vê a sua senha.</div>`;
  $("log").textContent = LOG.join("\n");
}
async function parear() { $("chaveEstado").textContent = "procurando o painel (pode levar 30 s)…"; const ok = await Casa.parear(); desenharAjustes(); if (!ok) $("chaveEstado").innerHTML = `<span class="lar">Painel não encontrado. O celular está no Wi Fi de casa?</span>`; else atualizarCasa(); }
async function entrarSolar() {
  const u = $("sUsr").value.trim(), p = $("sPwd").value; if (!u || !p) return; $("sMsg").textContent = "entrando...";
  try { await Solar.definir(u, p); $("sPwd").value = ""; desenharAjustes(); atualizarSolar(true); } catch (e) { Solar.sair(); $("sMsg").textContent = e.message; }
}
async function entrarXiaomi() {
  $("xMsg").textContent = "abrindo a tela da Xiaomi...";
  try { await Xiaomi.entrarWeb(); desenharAjustes(); lerRobo(); }
  catch (e) { $("xMsg").textContent = e.message; }
}

// ---------- ciclo ----------
// ao girar a tela, redesenha so os graficos; com o teclado aberto (campo em foco) nao mexe em nada
window.addEventListener("resize", () => {
  const t = pilha.at(-1), foco = document.activeElement && document.activeElement.tagName === "INPUT";
  if (foco || t === "ajustes") return;
  ({ solar: desenharSolar, hist: desenharHist, consumo: desenharConsumo, compara: desenharCompara })[t]?.();
});
desenharCasa();
atualizarClima(); atualizarCasa(); atualizarSolar(false); lerRobo();
setInterval(() => { if (pilha.at(-1) === "casa") desenharCasa(); }, 15000);
setInterval(atualizarCasa, 60000);
setInterval(() => atualizarSolar(pilha.at(-1) === "solar"), 5 * 60000);
setInterval(atualizarClima, 30 * 60000);
setInterval(() => { if (pilha.at(-1) === "limpeza") desenharLimpeza(); }, 1000);
setInterval(() => { if (pilha.at(-1) === "robo" || pilha.at(-1) === "limpeza" || (D.robo && (limpando(D.robo.estado) || D.robo.estado === 3))) lerRobo(); else if (Date.now() - ((D.robo && D.robo.em) || 0) > 120000) lerRobo(); }, 10000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { atualizarCasa(); atualizarSolar(pilha.at(-1) === "solar"); lerRobo(); } });
