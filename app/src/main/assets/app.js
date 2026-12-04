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
const D = { clima: null, solSol: null, sol: null, curvaHoje: null, curvaOntem: null, casa: null, robo: null };

// ---------- navegacao ----------
const pilha = ["casa"];
function ir(t) { pilha.push(t); mostrar(t); }
window.voltar = () => { if (pilha.length <= 1) return false; pilha.pop(); mostrar(pilha[pilha.length - 1]); return true; };
function mostrar(t) {
  document.querySelectorAll(".tela").forEach(s => s.classList.toggle("ativa", s.id === "t-" + t));
  window.scrollTo(0, 0);
  ({ casa: desenharCasa, ceu: desenharCeu, robo: abrirRobo, limpeza: desenharLimpeza, agenda: () => { desenharAgenda(); atualizarCasa().then(() => pilha.at(-1) === "agenda" && desenharAgenda()); }, editor: desenharEditor, histrobo: () => { desenharHistRobo(); atualizarCasa().then(() => pilha.at(-1) === "histrobo" && desenharHistRobo()); }, caixas: desenharCaixas, solar: abrirSolar, hist: () => abrirHist(), consumo: desenharConsumo, compara: desenharCompara, pago: desenharPago, ajustes: desenharAjustes })[t]?.();
}

// ---------- graficos ----------
function tela(c) {   // ajusta o canvas a densidade da tela; devolve contexto e tamanho em px de CSS
  const r = window.devicePixelRatio || 1, w = c.clientWidth;
  if (c.dataset.prop) c.style.height = Math.round(w * c.dataset.prop) + "px";   // proporcao fixa, como no painel (alto demais exagera o serrilhado)
  const h = Math.max(80, c.clientHeight || +c.getAttribute("height") || 150);
  c.width = w * r; c.height = h * r;
  const g = c.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); g.font = "600 12px system-ui"; return { g, w, h };
}
function escala(mx) {   // passo redondo com no maximo ~4 divisoes, topo logo acima do maior valor (igual ao painel)
  mx = Math.max(mx, 0.1);
  for (let k = Math.floor(Math.log10(mx)) - 2; k < 9; k++) for (const q of [1, 2, 2.5, 5]) { const p = q * 10 ** k; if (mx / p <= 4.2) return { passo: p, topo: Math.ceil(mx / p - 1e-9) * p }; }
  return { passo: mx, topo: mx };
}
function eixoY(g, x0, x1, yb, h, esc, uni) {   // como no painel: base cheia, grade tracejada fraca, numeros com as casas certas (2,5 e nao 3)
  const dec = Math.abs(esc.passo - Math.round(esc.passo)) < 1e-6 ? 0 : Math.abs(esc.passo * 10 - Math.round(esc.passo * 10)) < 1e-6 ? 1 : 2;
  g.lineWidth = 1; g.fillStyle = COR.fraco; g.textAlign = "right"; g.textBaseline = "middle";
  for (let v = 0; v <= esc.topo + 1e-9; v += esc.passo) { const y = Math.round(yb - v / esc.topo * h) + 0.5;
    g.strokeStyle = v === 0 ? COR.linha : "#1e252d"; g.setLineDash(v === 0 ? [] : [4, 4]); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    g.fillText(nf(v, dec), x0 - 6, y); }
  g.setLineDash([]); g.textAlign = "left"; g.textBaseline = "bottom"; g.fillStyle = COR.cinza; g.fillText(uni, x0 + 4, yb - h - 6);
}
// barras no estilo do painel: cantos arredondados, so a escolhida acesa
function barra(g, x, y, w, h, cor, acesa) { g.globalAlpha = acesa ? 1 : 0.55; g.fillStyle = cor; g.beginPath(); (g.roundRect ? g.roundRect(x, y, w, h, [Math.min(3, w / 2), Math.min(3, w / 2), 0, 0]) : g.rect(x, y, w, h)); g.fill(); g.globalAlpha = 1; }

// ---------- sol: posicao no ceu e curva de ceu limpo do SITIO ----------
const SITIO_LAT = -3.56, SITIO_LON = -41.09;
function posSol(ms, lat = SITIO_LAT, lon = SITIO_LON) {   // altura e azimute do sol em graus (formulas do NOAA, erro de minutos); azimute: 0 norte, 90 leste, 270 oeste
  const r = Math.PI / 180, n = ms / 86400000 - 10957.5;
  const L = (280.46 + 0.9856474 * n) % 360, gm = (357.528 + 0.9856003 * n) * r;
  const lam = (L + 1.915 * Math.sin(gm) + 0.02 * Math.sin(2 * gm)) * r, eps = (23.439 - 4e-7 * n) * r;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam)), ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / r;
  const gmst = (280.46061837 + 360.98564736629 * n) % 360, ha = (gmst + lon - ra) * r, la = lat * r;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = (Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) / r + 180) % 360;
  return { alt: alt / r, az };
}
const alturaSol = (ms) => posSol(ms).alt;
// luz de ceu limpo no plano das placas (W/m2): direta pelo angulo com a placa + difusa do ceu
function luzPlaca(p, cfg) {
  const r = Math.PI / 180, cz = Math.sin(p.alt * r); if (cz <= 0.02) return 0;
  const ghi = 1098 * cz * Math.exp(-0.057 / cz), dhi = 0.15 * ghi, dni = (ghi - dhi) / cz, t = cfg.tilt * r;
  const ci = cz * Math.cos(t) + Math.cos(p.alt * r) * Math.sin(t) * Math.cos((p.az - cfg.az) * r);
  return dni * Math.max(0, ci) + dhi * (1 + Math.cos(t)) / 2;
}
// posicoes possiveis das placas: o app descobre qual e pelas curvas dos dias de sol
const CFG_PLACAS = [{ nome: "quase deitadas", tilt: 0, az: 0 }, { nome: "viradas para o leste", tilt: 15, az: 90 }, { nome: "viradas para o oeste", tilt: 15, az: 270 },
  { nome: "bem viradas para o leste", tilt: 25, az: 90 }, { nome: "bem viradas para o oeste", tilt: 25, az: 270 }];   // norte e sul quase nao mudam o formato da curva aqui perto do equador: nao da para separar de "deitadas"
function cfgPlacas() {   // so troca de "deitadas" quando outra posicao encaixa bem melhor
  const e = ler("solErros", null); if (!e || e.length !== CFG_PLACAS.length) return CFG_PLACAS[0];
  let m = 0; e.forEach((v, i) => { if (v < e[m]) m = i; }); return e[m] < 0.7 * e[0] ? CFG_PLACAS[m] : CFG_PLACAS[0]; }
function luzDia(iso, cfg) { const ini = new Date(iso + "T00:00:00-03:00").getTime(), out = [];
  for (let i = 0; i < 288; i++) out.push(luzPlaca(posSol(ini + (i * 5 + 2.5) * 60000), cfg)); return out; }
// o que as placas dariam com o ceu todo limpo, a cada 5 min (kW)
function ceuLimpo(iso) { const k = ler("solK", SOL_KWP * 0.9 / 1000); return luzDia(iso, cfgPlacas()).map(v => k * v); }
function aprenderCeu(iso, curva) {   // em dia de sol, o teto da curva mostra quanto as placas rendem e para onde estao viradas
  if (!curva) return;
  const feitos = ler("solDias", []); const novoDia = !feitos.includes(iso);
  let erros = ler("solErros", null); if (!erros || erros.length !== CFG_PLACAS.length) erros = CFG_PLACAS.map(() => 0);
  let melhorK = null;
  CFG_PLACAS.forEach((cfg, c) => {
    const luz = luzDia(iso, cfg), rs = [];
    curva.forEach((v, i) => { if (v > 0 && luz[i] > 400) rs.push(v / luz[i]); });
    if (rs.length < 24) return; rs.sort((a, b) => a - b); const k = rs[Math.floor(rs.length * 0.75)];   // tira os picos de borda de nuvem
    if (c === CFG_PLACAS.indexOf(cfgPlacas())) melhorK = k;
    // teto de cada hora (o 2o maior valor) contra o modelo: a posicao certa encaixa de manha e de tarde
    let err = 0, n = 0;
    for (let h = 6; h < 18; h++) { const vs = curva.slice(h * 12, h * 12 + 12).filter(v => v != null).sort((a, b) => b - a); if (vs.length < 6) continue;
      const teto = vs[1], mod = k * luz[h * 12 + 6]; if (mod < 0.3 || teto < 0.85 * mod) continue;   // hora nublada nao conta
      err += ((teto - mod) / (k * 1000)) ** 2; n++; }
    if (novoDia && n >= 4) erros[c] += err / n;
  });
  if (novoDia && curva.filter(v => v != null).length > 200) { feitos.push(iso); guardar("solDias", feitos.slice(-60)); guardar("solErros", erros); }
  const atual = ler("solK", SOL_KWP * 0.9 / 1000); if (melhorK && melhorK > atual * 1.01 && melhorK < SOL_KWP * 1.1 / 1000) guardar("solK", melhorK);
}
function horaSol(iso) {   // nascer, sol a pino e por do sol (minutos do dia)
  const ini = new Date(iso + "T00:00:00-03:00").getTime(); let nasce = null, poe = null, pino = 0, mx = -90;
  for (let m = 240; m <= 1200; m++) { const a = alturaSol(ini + m * 60000); if (a > 0 && nasce == null) nasce = m; if (a > 0) poe = m; if (a > mx) { mx = a; pino = m; } }
  return { nasce, pino, poe, altura: mx };
}
const hm = m => Math.floor(m / 60) + ":" + String(Math.round(m % 60)).padStart(2, "0");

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
// ---------- tela inicial: centro da casa (dados de /inicio na ponte, iguais aos do painel) ----------
const MESES_CURTO = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIAS_LONGO = ["domingo", "segunda feira", "terça feira", "quarta feira", "quinta feira", "sexta feira", "sábado"];
async function atualizarInicio() {
  try { const r = await fetch(PONTE + "/inicio?k=" + (Casa.chave() || "paineldecasa000000000000"), { cache: "no-store" }); if (r.ok) { D.inicio = await r.json(); guardar("inicio", D.inicio); } }
  catch (e) { log("[inicio]", e.message); }
  if (!D.inicio) D.inicio = ler("inicio", null);
  desenharCasa(); if (pilha.at(-1) === "ceu") desenharCeu();
}
const grau = v => v == null ? "--" : neg(Math.round(v));
const dataCurta = q => { const [a, m, d] = q.slice(0, 10).split("-").map(Number); return d + "/" + m + (a !== new Date().getFullYear() ? "/" + String(a).slice(2) : ""); };
const quandoCeu = e => (e.hoje ? "hoje" : dataCurta(e.q)) + (e.q.length > 10 ? " · " + e.q.slice(11, 16) : "");
function desenharCasa() {
  const agora = new Date(), I = D.inicio;
  $("hora").textContent = agora.toTimeString().slice(0, 5);
  $("diaSemana").textContent = DIAS_LONGO[agora.getDay()];
  $("data").textContent = agora.getDate() + " de " + MESES_LONGO[agora.getMonth()] + " de " + agora.getFullYear();
  const cl = I && I.clima;
  const cidade = (nome, c) => !c ? `<div><div class="rot">${nome}</div><div class="fraco">sem dados</div></div>` :
    `<div style="display:flex;flex-direction:column;gap:3px"><div class="rot">${nome}</div><div class="lin" style="gap:8px">${iconeTempo(c.cod, agora.getHours() >= 5 && agora.getHours() < 18, 38)}<span class="num" style="font-size:32px;line-height:1">${grau(c.t)}<span class="uni">°C</span></span></div>
     <div class="num" style="font-size:13px"><span class="lar">▲ ${grau(c.max)} °C</span>  <span class="azul">▼ ${grau(c.min)} °C</span></div><div class="num azul" style="font-size:13px">chuva ${c.chuva ?? "--"} %</div></div>`;
  $("climaDuplo").innerHTML = cidade("Tianguá", cl && cl.tiangua) + `<div style="border-left:1px solid var(--linha);padding-left:14px">${cidade("Viçosa do Ceará", cl && cl.vicosa)}</div>`;
  const c = D.clima;   // alerta de chuva nas proximas 6 h (Tianguá)
  if (c && c.hourly) { const h0 = agora.getHours(), pp = c.hourly.precipitation_probability.slice(h0, h0 + 6), k = pp.findIndex(v => v >= 60);
    $("alertaChuva").innerHTML = k >= 0 ? `<div class="cartao lin" style="background:#1e78d6"><b>Chuva prevista às ${(h0 + k) % 24}h</b><span style="margin-left:auto" class="num">${pp[k]} %</span></div>` : ""; }
  // curiosidades: historia, biblia e ceu (tocar abre a explicacao completa)
  const sec = (k, cor, ico, rot, txt) => `<div class="toque" onclick="abrirCuriosidade('${k}')" style="display:flex;flex-direction:column;gap:3px"><div class="lin" style="gap:6px"><span style="color:${cor}">${ico}</span><span class="rot" style="color:${cor}">${rot}</span><span class="fraco" style="margin-left:auto;font-size:13px">ler mais ›</span></div><div style="font-size:14px;line-height:1.35">${txt}</div></div>`;
  const div = `<div style="height:1px;background:var(--linha)"></div>`;
  const cp = I && I.ceu && I.ceu.proximo, bib = I && (typeof I.biblia === "string" ? { txt: I.biblia } : I.biblia);
  $("curiosidades").innerHTML = !I ? `<span class="fraco">buscando as curiosidades do dia...</span>` :
    sec("historia", "var(--sol)", "◷", "Hoje na história", I.historia ? `${I.historia.ano}: ${I.historia.texto}` : "sem conexão com a Wikipédia agora") + div +
    sec("biblia", "#c9a7ff", "✝", "Na Bíblia", bib ? bib.txt : "") + div +
    sec("ceu", "var(--azul)", "★", cp ? (cp.hoje ? "Hoje no céu" + (cp.q.length > 10 ? " · " + cp.q.slice(11, 16) : "") : "No céu · " + dataCurta(cp.q)) : "No céu", cp ? cp.txt : "");
  // futebol
  const f = I && I.futebol;
  if (f) { const p = f.proximo, t = f.tabela, dt = p ? new Date(p.data + "T12:00") : null;
    const corz = z => z === "s" ? "var(--verde)" : z === "p" ? "var(--azul)" : z === "c" ? "var(--verm)" : "var(--cinza)";
    $("futebol").innerHTML = (p ? `<div class="rot">Próximo jogo do Ceará</div><div style="background:var(--cartao2);border-radius:12px;padding:8px 12px">
      <div style="font-size:18px;font-weight:700">${p.casa} <span class="fraco" style="font-weight:400">x</span> ${p.fora}</div>
      <div class="num sol" style="font-size:14px">${DIAS[dt.getDay()]} ${dataCurta(p.data)} · ${p.dias === 0 ? "hoje" : p.dias === 1 ? "amanhã" : "em " + p.dias + " dias"}</div>
      <div class="cinza" style="font-size:13px">${p.comp} · ${p.local}</div></div>` : "") +
      (t.pre && t.grupos ? `<div class="rot" style="margin-top:4px">${t.titulo}</div>` + t.grupos.map(g => `<div style="font-size:14px;line-height:1.4"><span class="cinza">${g[0]}:</span> ${g[1].map(n => /Ceará/.test(n) ? `<b class="sol">${n}</b>` : n).join(", ")}</div>`).join("") :
      `<div class="rot" style="margin-top:4px">${t.titulo}</div><div class="num" style="display:grid;grid-template-columns:28px 1fr 36px 40px;font-size:14px;row-gap:2px">` +
      t.linhas.map(l => { const dest = /Ceará|Fortaleza/.test(l[1]); const bg = dest ? "background:var(--cartao2);" : "";
        return `<span style="${bg}color:${corz(l[4])}">${l[0]}</span><span style="${bg}font-family:system-ui;${dest ? "font-weight:700;color:var(--sol)" : ""}">${l[1]}</span><span style="${bg}text-align:right">${l[2]}</span><span class="cinza" style="${bg}text-align:right">${neg(l[3])}</span>`; }).join("") + `</div>`); }
  // atalhos
  const r = D.robo;
  $("roboResumo").innerHTML = !Xiaomi.logado() ? `<span class="fraco">entrar (Ajustes)</span>` : !r ? `<span class="fraco">buscando...</span>` :
    `<span class="${trabalhando(r.estado) ? "sol" : "verde"}">${trabalhando(r.estado) && comodoAtivo() ? COMODOS[comodoAtivo().k].nome + " · " + estadoTxt(r.estado) : estadoTxt(r.estado)}</span><br><span class="num cinza">bateria ${r.bateria} %</span>`;
  const s = D.sol;
  $("solarResumo").innerHTML = !Solar.logado() ? `<span class="fraco">entrar (Ajustes)</span>` : !s ? `<span class="fraco">buscando...</span>` :
    `<span class="num sol">${nf(s.potKW, 1)} kW agora</span><br><span class="num cinza">${nf(s.hoje, 1)} kWh hoje</span>`;
  $("caixasResumo").innerHTML = !Casa.chave() ? `<span class="fraco">falta a chave (Ajustes)</span>` :
    `<span class="num azul">${[0, 1].map(i => { const x = caixa(i); return x.ok ? nf(x.nivel) + " %" : "--"; }).join(" · ")}</span>`;
}
function abrirCuriosidade(k) {
  const I = D.inicio; if (!I) return;
  let cor, rot, titulo, corpo, extra = "";
  if (k === "historia") { const h = I.historia || {}; cor = "var(--sol)"; rot = "Hoje na história";
    titulo = h.ano ? h.ano + ": " + h.texto : "Sem conexão"; corpo = h.mais || "A Wikipédia não trouxe mais detalhes sobre este fato.";
    if (h.titulo) extra = `<div class="fraco" style="font-size:13px">Fonte: Wikipédia, artigo "${h.titulo}"</div>`; }
  else if (k === "biblia") { const b = typeof I.biblia === "string" ? { txt: I.biblia } : I.biblia; cor = "#c9a7ff"; rot = "Na Bíblia"; titulo = b.txt; corpo = b.mais || "";
    if (b.fonte) extra = `<div class="fraco" style="font-size:13px">Segundo parágrafo: Wikipédia, artigo "${b.fonte}"</div>`; }
  else { const c = I.ceu.proximo || {}; cor = "var(--azul)"; rot = c.hoje ? "Hoje no céu" : "No céu · " + dataCurta(c.q || I.hoje);
    titulo = c.txt || ""; corpo = c.mais || "";
    extra = (c.fonte ? `<div class="fraco" style="font-size:13px">Segundo parágrafo: Wikipédia, artigo "${c.fonte}"</div>` : "") ; }
  corpo = corpo.split(/\n\n+/).map(p => `<p style="margin:0 0 10px">${p}</p>`).join("");
  $("modalCaixa").innerHTML = `<div class="lin"><span class="rot" style="color:${cor}">${rot}</span><span class="toque fraco" style="margin-left:auto;font-size:22px;padding:0 4px" onclick="fecharModal()">✕</span></div>
    <div style="font-size:17px;font-weight:700;line-height:1.35">${titulo}</div><div style="font-size:15.5px;line-height:1.6;color:#d6dbe0">${corpo}</div>${extra}`;
  $("modal").classList.add("aberto");
}
function abrirEventoCeu(i) {
  const e = (D.ceuLista || [])[i]; if (!e) return;
  $("modalCaixa").innerHTML = `<div class="lin"><span class="rot" style="color:var(--azul)">${e.hoje ? "Hoje" : dataCurta(e.q)}${e.q.length > 10 ? " · " + e.q.slice(11, 16) : ""}</span><span class="toque fraco" style="margin-left:auto;font-size:22px;padding:0 4px" onclick="fecharModal()">✕</span></div>
    <div style="font-size:17px;font-weight:700;line-height:1.35">${e.txt}</div><div style="font-size:15px;line-height:1.55;color:var(--cinza)">${e.mais || ""}</div>`;
  $("modal").classList.add("aberto");
}
function fecharModal() { $("modal").classList.remove("aberto"); }
function desenharCeu() {
  const I = D.inicio, agora = new Date(); if (!I) return;
  const cl = I.clima || {};
  $("ceuData").textContent = DIAS[agora.getDay()] + ", " + agora.getDate() + "/" + (agora.getMonth() + 1) + " · Tianguá, 780 m de altitude";
  const q = (r, v, cor = "") => `<div class="cartao" style="padding:8px 10px"><div class="rot">${r}</div><div class="num" style="font-size:15px;${cor}">${v}</div></div>`;
  const uvTxt = u => u >= 11 ? "extremo" : u >= 8 ? "muito alto" : u >= 6 ? "alto" : u >= 3 ? "moderado" : "baixo";
  $("ceuAgora").innerHTML = q("Sensação", grau(cl.sens) + " °C") + q("Umidade", (cl.umid ?? "--") + " %") + q("Vento", (cl.vento != null ? Math.round(cl.vento) : "--") + " km/h") +
    q("UV máx", (cl.uv != null ? Math.round(cl.uv) : "--") + ` <span style="font-size:11px">${cl.uv != null ? uvTxt(cl.uv) : ""}</span>`, "color:var(--laranja)");
  const luz = cl.luzSeg ? Math.floor(cl.luzSeg / 3600) + " h " + Math.round(cl.luzSeg % 3600 / 60) + " min de sol" + (cl.luzDif ? " · " + (cl.luzDif > 0 ? "+" : "−") + Math.abs(cl.luzDif) + " s que ontem" : "") : "";
  const L = I.lua;
  const luaSvg = (() => { const k = 1 - 2 * L.ilum / 100, dir = L.crescendo ? 0 : 1;   // parte clara do lado certo (hemisferio sul: crescente clara a esquerda)
    return `<svg width="48" height="48" viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" fill="#2c3540"/><path d="M22 3a19 19 0 0 ${dir} 0 38a${Math.abs(k) * 19} 19 0 0 ${k > 0 ? 1 - dir : dir} 0-38z" fill="#e8e2c8"/></svg>`; })();
  $("ceuSolLua").innerHTML = `<div class="cartao" style="display:flex;flex-direction:column;gap:4px"><div class="rot">Sol</div>
     <div class="num" style="display:flex;justify-content:space-between;font-size:14px"><span>↑ ${cl.nasce || "--"}</span><span>↓ ${cl.poe || "--"}</span></div><div class="cinza" style="font-size:13px">${luz}</div></div>
    <div class="cartao" style="display:flex;flex-direction:column;gap:4px"><div class="rot">Lua</div><div class="lin" style="gap:10px">${luaSvg}<div><b>${L.nome}</b><div class="num cinza" style="font-size:13px">${L.ilum} % iluminada</div></div></div>
     <div class="num cinza" style="font-size:13px">nova ${dataCurta(L.nova)} · cheia ${dataCurta(L.cheia)}</div></div>`;
  const cores = ["var(--cinza)", "var(--cinza)", "var(--azul)", "var(--sol)", "var(--laranja)"];
  D.ceuLista = I.ceu.lista || [];
  $("ceuLista").innerHTML = (I.ceu.lista || []).map((e, i) => `<div class="lin toque" onclick="abrirEventoCeu(${i})" style="gap:10px;align-items:center"><div style="width:62px;flex:none;text-align:center;background:var(--cartao2);border-radius:8px;padding:3px 0">
      <div class="num" style="font-size:14px;color:var(--sol)">${e.hoje ? "hoje" : dataCurta(e.q)}</div><div class="cinza" style="font-size:11px">${e.q.length > 10 ? e.q.slice(11, 16) : "noite"}</div></div><div style="font-size:14px;line-height:1.35">${e.txt}</div></div>`).join("");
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
      if (limpando(antes) || antes === 3) { const seg = Math.round((Date.now() - at.inicio - (at.pausado || 0)) / 1000); const t = ler("roboTempos", {}); if (seg > 60) { t[at.k] = t[at.k] ? Math.round((t[at.k] * 2 + seg) / 3) : seg; guardar("roboTempos", t); }
        if (at.daApp && seg > 20) histApp({ q: Math.floor(at.inicio / 1000), k: at.k, o: 3, r: seg >= tempoComodo(at.k) * 0.6 ? 0 : 2, s: seg, a: Math.max(0, D.robo.area || 0) }); }
      guardar("roboAtivo", null);
    }
  } catch (e) { log("[robo]", e.message); D.roboErro = e.message; }
  if (ler("histPendente", []).length) enviarHistPendente();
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
    if (ok) { guardar("roboAtivo", { k: i, inicio: Date.now(), pausado: 0, daApp: 1 }); $("roboAviso").innerHTML = ""; ir("limpeza"); }
    else { $("roboAviso").innerHTML = `<div class="aviso erro">O robô não confirmou.</div>`; histApp({ q: Math.floor(Date.now() / 1000), k: i, o: 3, r: 1, s: 0, a: 0 }); }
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
function hhmm(seg) { const d = new Date(seg * 1000); return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
function desenharSync() {   // mostra se o painel ja pegou a agenda e se ele esta vivo
  const r = RP(), agora = Date.now() / 1000;
  let h = "";
  if (!r.painelEm) h = `<div class="aviso">O painel ainda não confirmou nada pela internet. Ele precisa estar com a versão nova gravada.</div>`;
  else if (agora - r.painelEm > 40 * 60) h = `<div class="aviso erro">O painel não aparece há ${Math.round((agora - r.painelEm) / 60)} min: está desligado ou sem internet? Sem ele, a agenda não dispara.</div>`;
  else if (r.agendaEm && r.painelEm < r.agendaEm) h = `<div class="aviso">Agenda enviada. Esperando o painel buscar (até 3 min).</div>`;
  else h = `<div class="dica verde">✓ O painel está com esta agenda (conferiu às ${hhmm(r.painelEm).slice(6)}).</div>`;
  $("agSync").innerHTML = h;
}
// historico comum com o painel: o app grava as limpezas que ele mandou (origem 3) na mesma lista da ponte
function mesclarHistLista(base, novos) {
  const hs = (base || []).slice();
  for (const x of novos) {
    if (hs.some(h => h.o === 3 && Math.abs(h.q - x.q) < 120)) continue;
    const fora = hs.findIndex(h => h.o === 2 && Math.abs(h.q - x.q) < 1200);   // o painel viu a mesma limpeza "de fora"
    if (fora >= 0) hs[fora] = x; else hs.push(x);
  }
  return hs.sort((a, b) => b.q - a.q).slice(0, 20);
}
async function histApp(rec) {
  const pend = ler("histPendente", []); pend.push(rec); guardar("histPendente", pend);
  await enviarHistPendente();
}
async function enviarHistPendente() {
  const pend = ler("histPendente", []); if (!pend.length || !Casa.chave()) return;
  let atual = null; try { atual = (await Casa.tudo()).robo || {}; } catch (e) {}
  if (!atual) return;   // sem internet: fica guardado e vai na proxima vez
  // so sai da fila o que ja aparece na lista da ponte (se o painel gravou por cima antes de mesclar, manda de novo)
  const falta = pend.filter(x => !(atual.hist || []).some(h => h.o === 3 && Math.abs(h.q - x.q) < 120));
  guardar("histPendente", falta.slice(-20));
  D.casa = D.casa || {};
  if (!falta.length) { D.casa.robo = atual; return; }
  const novo = { ...atual, hist: mesclarHistLista(atual.hist, falta) };
  if (await Casa.set("robo", novo)) { D.casa.robo = novo; if (pilha.at(-1) === "histrobo") desenharHistRobo(); }
}
function desenharHistRobo() {
  enviarHistPendente();
  const hs = mesclarHistLista(RP().hist, ler("histPendente", []));
  if (!hs.length) { $("hrLista").innerHTML = `<div class="fraco" style="text-align:center;margin-top:30px">Nenhuma limpeza registrada ainda.</div>`; return; }
  $("hrLista").innerHTML = hs.slice(0, 9).map(r => {
    const c = COMODOS[r.k], org = r.o === 1 ? "agenda" : r.o === 0 ? "painel" : r.o === 3 ? "app" : "Mi Home ou app";
    const res = r.r === 1 ? `<span class="verm">robô não respondeu</span>` : r.r === 2 ? `<span class="lar">parou · ${Math.round(r.s / 60)} min</span>` : `<span class="verde">${Math.round(r.s / 60)} min${r.a ? " · " + r.a + " m²" : ""}</span>`;
    return `<div class="agItem" style="padding:8px 12px"><span class="num" style="font-size:14px;flex:none">${hhmm(r.q)}</span>
      ${c ? `<img src="img/m_${c.k}.png" style="width:34px;height:34px">` : `<span style="width:34px;height:34px;border-radius:50%;background:var(--cartao2);display:grid;place-items:center" class="fraco">?</span>`}
      <div style="flex:1;min-width:0"><b style="font-size:14px">${c ? c.nome : "Limpeza"}</b><div class="fraco" style="font-size:12px">${org}</div></div>
      <div class="num" style="font-size:13px;text-align:right">${res}</div></div>`; }).join("");
}
function desenharAgenda() {
  desenharSync();
  const ag = agendaAtual();
  if (!Casa.chave()) { $("agLista").innerHTML = `<div class="aviso">Falta a chave da casa: em Ajustes, pegue a chave no Wi Fi de casa.</div>`; return; }
  // so deixa mexer depois de ler a agenda que esta no painel (senao um horario novo apagaria os outros)
  if (!D.casa) { $("agLista").innerHTML = `<div class="fraco" style="text-align:center;margin-top:30px">Lendo a agenda do painel...</div>`; return; }
  $("agLista").innerHTML = ag.map((a, i) => `<div class="agItem">
      <div class="num toque" style="font-size:30px;flex:none;color:${a.on ? "#fff" : "#7d8894"}" onclick="abrirEditor(${i})">${String(a.h).padStart(2, "0")}:${String(a.m).padStart(2, "0")}</div>
      <img src="img/m_${COMODOS[a.k].k}.png" class="toque" style="width:40px;height:40px;opacity:${a.on ? 1 : .55}" onclick="abrirEditor(${i})">
      <div class="lin toque" style="gap:2px;flex:1;min-width:0" onclick="abrirEditor(${i})">${[...DIAS_AG].map((d, k) => `<span class="dia diaP${k === 0 || k === 6 ? " fds" : ""}${a.dias & (1 << k) ? " on" : ""}">${d}</span>`).join("")}</div>
      <div class="chave toque${a.on ? " on" : ""}" onclick="agAlternar(${i})"></div></div>`).join("") +
    (ag.length < 4 ? `<div class="agMais toque" onclick="abrirEditor(-1)">+</div>` : "");
}
async function gravarAgenda(ag) {   // manda a agenda nova para o painel (a mais nova ganha)
  let atual = null; try { atual = (await Casa.tudo()).robo || {}; } catch (e) {}
  if (!atual) return false;   // sem ler o que esta na ponte, nao grava (evita apagar horarios)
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
    // so zera se a hora do inversor for de um dia ANTERIOR e nao houver geracao agora de dia
    // (o datalogger as vezes manda a hora em outro fuso, adiantada: isso nao pode zerar o dia)
    const q = D.sol.quando || "", hj = hojeIso(), hr = new Date().getHours(), deDia = hr >= 5 && hr < 19;
    const velho = q && q.slice(0, 10) < hj && !(deDia && D.sol.potKW > 0);
    if (velho) { D.sol.hoje = 0; D.sol.potKW = 0; }
    if (velho && q.slice(0, 7) < hj.slice(0, 7)) D.sol.mes = 0;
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
  let atras = null; if (s.quando) atras = Math.max(0, Math.round((Date.now() - new Date(s.quando.replace(" ", "T") + "-03:00")) / 60000));
  const hr = new Date().getHours(), noite = hr >= 18 || hr < 5;
  $("solStatus").innerHTML = atras == null ? "" : noite ? `<span class="fraco">● noite</span>` : `<span style="color:${atras > 20 ? COR.lar : COR.verde}">●</span> há ${atras} min${s.temp != null ? " · inversor " + nf(s.temp) + " °C" : ""}`;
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
  $("solExc").innerHTML = (ct ? ct.casas.length : 3) + `<span class="uni">casas</span>`;
  $("solExcR").textContent = exc == null ? "contas ›" : nf(exc) + " kWh de crédito ›";
  if (D.curvaOntem) aprenderCeu(hojeIso(-1), D.curvaOntem); aprenderCeu(hojeIso(), D.curvaHoje);
  // curva do dia so para ver (a consulta com o dedo fica em "ver o dia")
  const rc = desenharCurva($("curva"), D.curvaHoje, null, "kW", COR.sol, hojeIso(), true);
  const vAgora = rc.ult >= 0 ? D.curvaHoje[rc.ult] : null, pc = vAgora != null && rc.ceu && rc.ceu[rc.ult] > 0.05 ? Math.round(vAgora / rc.ceu[rc.ult] * 100) : null;
  $("solAgora").textContent = vAgora == null ? "" : "agora " + nf(vAgora, 1) + " kW" + (pc != null ? " · " + pc + " % do céu limpo" : "");
  const hA = new Date().getHours(); desenharHoras($("solHoras"), rc, hA);
  $("solHoraTxt").textContent = rc.kwhH.length ? "das " + hA + "h: " + nf(rc.kwhH[hA - 5] || 0, 1) + " kWh · melhor " + rc.melhor + "h" : "";
  $("solCeu").innerHTML = legendaCurva(rc.sol) + (D.curvaHoje ? `<div class="num cinza" style="font-size:12px;margin-top:4px;line-height:1.45">acima de 5 kW: ${faixa5(rc)}<br>nuvens levaram <span class="lar">${perdaNuvem(rc)}</span> até agora</div>` : "");
}
// curva do dia no estilo do painel: so a leitura exata a cada 5 min, o ceu limpo e a posicao do sol
// op: { fina: grade a cada 1 kW, sel: indice do cursor (tela de consulta), pico: marca o pico no grafico }
function desenharCurva(c, curva, ant, uni, cor, iso, hoje, op = {}) {
  const { g, w, h } = tela(c); const x0 = 30, x1 = w - 8, yb = h - 22, H = h - 44;
  const ceu = iso ? ceuLimpo(iso) : null, sol = iso ? horaSol(iso) : null;
  const kAgora = hoje ? Math.floor((new Date().getHours() * 60 + new Date().getMinutes()) / 5) : 287;
  let mx = 1; for (const a of [curva, ant, ceu]) if (a) a.forEach(v => { if (v > mx) mx = v; });
  const topo = mx > 8 ? 10 : mx > 6 ? 8 : mx > 4 ? 6 : 4, esc = { passo: op.fina ? 1 : 2, topo };
  const X = i => x0 + (i / 12 - 5) / 14 * (x1 - x0), Y = v => yb - Math.min(v, topo) / topo * H;   // de 5h a 19h, igual ao painel
  if (sol && sol.nasce != null) { g.fillStyle = "#0f1317"; g.fillRect(x0, yb - H, Math.max(0, X(sol.nasce / 5) - x0), H); g.fillRect(X(sol.poe / 5), yb - H, Math.max(0, x1 - X(sol.poe / 5)), H); }
  g.strokeStyle = "#1e252d"; g.lineWidth = 1;
  for (let hh = 5; hh <= 19; hh++) { const x = Math.round(X(hh * 12)) + 0.5; g.beginPath(); g.moveTo(x, yb - H); g.lineTo(x, yb); g.stroke(); }   // uma linha por hora
  eixoY(g, x0, x1, yb, H, esc, uni);
  g.fillStyle = COR.fraco; g.textAlign = "center"; g.textBaseline = "top"; g.font = "600 11px ui-monospace,monospace";
  for (let hh = 6; hh <= 18; hh += 2) g.fillText(hh + "h", X(hh * 12), yb + 6);
  if (sol) { const xp = X(sol.pino / 5); g.strokeStyle = "rgba(255,200,61,.4)"; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(xp, yb - H + 14); g.lineTo(xp, yb); g.stroke(); g.setLineDash([]);
    g.fillStyle = COR.sol; g.beginPath(); g.arc(xp, yb - H + 6, 4.5, 0, 7); g.fill(); }
  const caminho = (a, fim) => { g.beginPath(); let ini = -1, ult = -1;
    for (let i = 60; i <= Math.min(228, fim); i++) { const v = a[i]; if (v == null) continue; const x = X(i), y = Y(Math.max(0, v)); if (ini < 0) { g.moveTo(x, y); ini = i; } else g.lineTo(x, y); ult = i; }
    return [ini, ult]; };
  if (curva) { const [ini, ult] = caminho(curva, kAgora); if (ini >= 0) { g.lineTo(X(ult), yb); g.lineTo(X(ini), yb); g.closePath(); g.fillStyle = cor + "38"; g.fill(); } }
  if (ceu) { caminho(ceu, 287); g.strokeStyle = "rgba(242,244,246,.6)"; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.stroke(); g.setLineDash([]); }
  if (ant) { let n = 0; g.beginPath(); for (let i = 60; i <= 228; i++) { if (ant[i] == null) continue; const x = X(i), y = Y(ant[i]); if (!n++) g.moveTo(x, y); else g.lineTo(x, y); } g.strokeStyle = COR.cinza; g.lineWidth = 1.5; g.setLineDash([2, 3]); g.stroke(); g.setLineDash([]); }
  const r = { X, x0, x1, kAgora, ceu, sol, ult: -1, pico: 0, kp: -1, a5: -1, b5: -1, real: 0, teto: 0, kwhH: [], melhor: -1 };
  if (!curva) return r;
  const [ini, ult] = caminho(curva, kAgora); r.ult = ult;
  if (ini >= 0) { g.strokeStyle = cor; g.lineWidth = 1.8; g.lineJoin = "round"; g.stroke(); }
  curva.forEach((v, i) => { if (v == null || i > kAgora) return; if (v > r.pico) { r.pico = v; r.kp = i; } if (v >= 5) { if (r.a5 < 0) r.a5 = i; r.b5 = i; } });
  for (let i = 0; i <= Math.min(287, kAgora); i++) { r.real += (curva[i] || 0) / 12; if (ceu) r.teto += ceu[i] / 12; }
  for (let hh = 5; hh < 19; hh++) { let e = 0; for (let i = hh * 12; i < hh * 12 + 12; i++) e += (curva[i] || 0) / 12; r.kwhH.push(e); if (r.melhor < 0 || e > r.kwhH[r.melhor - 5]) r.melhor = hh; }
  if (op.pico !== false && r.kp >= 60) { const xp = X(r.kp), yp = Y(r.pico); g.fillStyle = COR.texto; g.beginPath(); g.arc(xp, yp, 3.5, 0, 7); g.fill();
    g.font = "700 11px ui-monospace,monospace"; g.textBaseline = "bottom"; const t = "pico " + nf(r.pico, 1) + " kW às " + hm(r.kp * 5); const tw = g.measureText(t).width;
    g.textAlign = "left"; g.fillText(t, Math.min(xp + 8, x1 - tw), Math.max(yb - H + 12, yp - 4)); }
  const sel = op.sel != null ? Math.min(op.sel, ult) : hoje ? ult : -1;
  if (op.sel != null && sel >= 60) { g.strokeStyle = COR.texto; g.lineWidth = 1.2; g.beginPath(); g.moveTo(X(sel), yb - H); g.lineTo(X(sel), yb); g.stroke(); }
  if (sel >= 60 && sel <= 228) { g.fillStyle = cor; g.strokeStyle = "#0a0d10"; g.lineWidth = 2; g.beginPath(); g.arc(X(sel), Y(curva[sel] || 0), op.sel != null ? 6 : 4.5, 0, 7); g.fill(); g.stroke(); }
  r.sel = sel;
  return r;
}
// energia de cada hora (kWh), com a hora escolhida acesa
function desenharHoras(c, r, hAcesa) {
  const { g, w, h } = tela(c), x0 = 30, x1 = w - 8, X = i => x0 + (i / 12 - 5) / 14 * (x1 - x0), bw = (x1 - x0) / 14;
  const mx = Math.max(1, ...r.kwhH);
  r.kwhH.forEach((e, k) => { const hh = 5 + k; if (e <= 0) return; const bh = Math.max(2, e / mx * (h - 4)); barra(g, X(hh * 12) + 1.5, h - bh, bw - 3, bh, COR.sol, hh === hAcesa); });
}
const legendaCurva = (sol) => `<div class="lin" style="gap:6px 12px;flex-wrap:wrap;font-size:12px;margin-top:6px">
  <span class="lin cinza" style="gap:5px"><i style="width:16px;height:3px;border-radius:2px;background:${COR.sol}"></i>leitura a cada 5 min</span>
  <span class="lin cinza" style="gap:5px"><i style="width:16px;border-top:2px dashed rgba(242,244,246,.6)"></i>céu limpo</span>
  ${sol ? `<span class="lin cinza" style="gap:5px"><i style="width:8px;height:8px;border-radius:50%;background:${COR.sol}"></i>sol a pino ${hm(sol.pino)}</span>` : ""}</div>`;
const faixa5 = r => r.a5 < 0 ? "não chegou" : hm(r.a5 * 5) + " às " + hm(r.b5 * 5);
const perdaNuvem = r => { const n = Math.max(0, r.teto - r.real); return nf(n, 1) + " kWh (" + (r.teto > 0 ? Math.round(n / r.teto * 100) : 0) + " %)"; };

// ---------- historico (mes > dia > hora) ----------
const H = { nivel: "mes", ano: null, mes: null, dia: null, vsAno: false, dados: null }, HS = { sel: null };
const isoDe = (a, m, d) => a + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
const MESES_LONGO = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
// abas Ano (meses do ano), Mes (dias do mes) e Dia (curva do dia); as setas andam um ano, um mes ou um dia
function histAba(nivel) {
  const t = new Date(); if (!H.ano) H.ano = t.getFullYear(); if (!H.mes) H.mes = t.getMonth() + 1;
  if (nivel === "hora" && !H.dia) H.dia = H.ano === t.getFullYear() && H.mes === t.getMonth() + 1 ? t.getDate() : new Date(H.ano, H.mes, 0).getDate();
  if (nivel === "hora" && isoDe(H.ano, H.mes, H.dia) > hojeIso()) H.dia = t.getDate();
  pilhaHist.length = 0; Object.assign(H, { nivel, vsAno: false }); carregarHist();
}
function histPasso(d) {
  const t = new Date();
  if (H.nivel === "mes") { const a = H.ano + d; if (a > t.getFullYear() || a < +NUVEM_DESDE.slice(0, 4)) return; H.ano = a; }
  else if (H.nivel === "dia") { const x = new Date(H.ano, H.mes - 1 + d, 1), k = isoDe(x.getFullYear(), x.getMonth() + 1, 1);
    if (k > hojeIso() || k.slice(0, 7) < NUVEM_DESDE.slice(0, 7)) return; H.ano = x.getFullYear(); H.mes = x.getMonth() + 1; }
  else { const x = new Date(H.ano, H.mes - 1, H.dia + d), k = isoDe(x.getFullYear(), x.getMonth() + 1, x.getDate());
    if (k > hojeIso() || k < NUVEM_DESDE) return; Object.assign(H, { ano: x.getFullYear(), mes: x.getMonth() + 1, dia: x.getDate(), vsAno: false }); }
  carregarHist();
}
function abrirHistHoje() { const t = new Date(); Object.assign(H, { nivel: "hora", ano: t.getFullYear(), mes: t.getMonth() + 1, dia: t.getDate(), vsAno: false }); pilhaHist.length = 0; pilha.push("hist"); mostrarSo("hist"); carregarHist(); }
function mostrarSo(t) { document.querySelectorAll(".tela").forEach(s => s.classList.toggle("ativa", s.id === "t-" + t)); }
function abrirHist() { const t = new Date(); pilhaHist.length = 0; Object.assign(H, { nivel: "dia", ano: t.getFullYear(), mes: t.getMonth() + 1, dia: null }); carregarHist(); }   // o quadro MÊS abre os dias do mês
async function carregarHist() {
  const ehHora = H.nivel === "hora", t = new Date();
  $("histAbas").innerHTML = [["mes", "Ano"], ["dia", "Mês"], ["hora", "Dia"]].map(([n, r]) => `<span class="toque" onclick="histAba('${n}')" style="text-align:center;padding:9px 0;border-radius:999px;font-weight:700;font-size:14px;${H.nivel === n ? "background:var(--sol);color:#141414" : "color:var(--cinza)"}">${r}</span>`).join("");
  $("histTitulo").textContent = "Geração";
  let rot, prox;
  let ant;
  if (H.nivel === "mes") { rot = String(H.ano); prox = H.ano < t.getFullYear(); ant = H.ano > +NUVEM_DESDE.slice(0, 4); }
  else if (H.nivel === "dia") { rot = MESES_LONGO[H.mes - 1] + " de " + H.ano; prox = isoDe(H.ano, H.mes, 1).slice(0, 7) < hojeIso().slice(0, 7); ant = isoDe(H.ano, H.mes, 1).slice(0, 7) > NUVEM_DESDE.slice(0, 7); }
  else { const dt = new Date(H.ano, H.mes - 1, H.dia), iso = isoDe(H.ano, H.mes, H.dia);
    ant = iso > NUVEM_DESDE; rot = (iso === hojeIso() ? "hoje" : iso === hojeIso(-1) ? "ontem" : ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][dt.getDay()]) + ", " + H.dia + "/" + H.mes + "/" + H.ano; prox = iso < hojeIso(); }
  $("histData").textContent = rot; $("histProx").style.opacity = prox ? 1 : .3; $("histAnt").style.opacity = ant ? 1 : .3; $("histHorasBox").style.display = ehHora ? "" : "none";
  $("histLeitura").innerHTML = ""; $("histResumo").innerHTML = ""; HS.sel = null;
  $("histSub").textContent = "buscando na nuvem..."; $("histTot").textContent = ""; tela($("histCanvas"));
  try {
    if (H.nivel === "mes") { const a1 = await Solar.meses(H.ano);
      H.dados = []; for (let m = 0; m < 12; m++) { const k = H.ano + "-" + String(m + 1).padStart(2, "0"); const v = k < NUVEM_DESDE.slice(0, 7) || k > hojeIso().slice(0, 7) ? null : a1[m];
        H.dados.push({ rot: MESES[m], ano: H.ano, mes: m + 1, v }); } }
    else if (H.nivel === "dia") { const d = await Solar.dias(H.ano, H.mes); const n = new Date(H.ano, H.mes, 0).getDate(); H.dados = d.slice(0, n).map((v, i) => ({ rot: String(i + 1), dia: i + 1, v })); }
    else { const iso = H.ano + "-" + String(H.mes).padStart(2, "0") + "-" + String(H.dia).padStart(2, "0"); H.dados = await Solar.curva(iso);
      H.ant = H.vsAno ? await Solar.curva((H.ano - 1) + iso.slice(4)) : null; }
  } catch (e) { $("histSub").textContent = e.message; return; }
  desenharHist();
}
function desenharHist() {
  const c = $("histCanvas");
  c.onpointerdown = c.onpointermove = null;
  if (H.nivel === "hora") {
    const isoH = H.ano + "-" + String(H.mes).padStart(2, "0") + "-" + String(H.dia).padStart(2, "0"), hoje = isoH === hojeIso();
    if (isoH < hojeIso()) aprenderCeu(isoH, H.dados);
    const r = desenharCurva(c, H.dados, H.ant, "kW", COR.sol, isoH, hoje, { fina: true, sel: HS.sel == null ? (hoje ? 999 : null) : HS.sel, pico: false });
    // consulta com o dedo: arrastar mostra a leitura daquele horario
    const mover = ev => { const b = c.getBoundingClientRect(); const i = Math.round(((ev.clientX - b.left - r.x0) / (r.x1 - r.x0) * 14 + 5) * 12);
      HS.sel = Math.max(60, Math.min(228, i)); desenharHist(); };
    c.onpointerdown = mover; c.onpointermove = ev => { if (ev.buttons || ev.pointerType === "touch") mover(ev); };
    const sel = r.sel >= 0 ? r.sel : r.kp, v = sel >= 0 ? H.dados[sel] : null;
    let acum = 0; for (let i = 0; i <= sel; i++) acum += (H.dados[i] || 0) / 12;
    const pc = v != null && r.ceu && r.ceu[sel] > 0.05 ? Math.round(v / r.ceu[sel] * 100) : null;
    $("histLeitura").innerHTML = sel < 0 ? "" : `<div class="cartao" style="background:var(--cartao2);display:grid;grid-template-columns:1fr 1fr;gap:2px 10px">
      <div class="num" style="font-size:30px;line-height:1.1">${hm(sel * 5)}</div><div class="num sol" style="font-size:30px;line-height:1.1;text-align:right">${v == null ? "--" : nf(v, 2)}<span class="uni">kW</span></div>
      <div class="num cinza" style="font-size:13px">até aqui ${nf(acum, 1)} kWh</div><div class="num cinza" style="font-size:13px;text-align:right">${pc == null ? "" : pc + " % do céu limpo"}</div></div>`;
    $("histSub").textContent = "arraste para ver cada horário"; $("histTot").textContent = "";
    const hS = Math.floor(Math.max(sel, 60) / 12); desenharHoras($("histHoras"), r, hS);
    $("histHoraTxt").textContent = "das " + hS + "h às " + (hS + 1) + "h: " + nf(r.kwhH[hS - 5] || 0, 1) + " kWh · melhor " + r.melhor + "h";
    $("histLeg").innerHTML = legendaCurva(r.sol);
    const tile = (rot, val, cl = "") => `<div class="cartao" style="padding:10px 12px"><div class="rot" style="font-size:11px">${rot}</div><div class="num ${cl}" style="font-size:16px">${val}</div></div>`;
    $("histResumo").innerHTML = tile("Total", nf(r.real, 1) + " kWh", "sol") + tile("Pico", r.kp < 0 ? "--" : nf(r.pico, 1) + " kW às " + hm(r.kp * 5)) + tile('Acima de 5 <span style="text-transform:none">kW</span>', faixa5(r)) + tile("Nuvens levaram", perdaNuvem(r), "lar");
    const iso = isoH, totA = H.ant ? H.ant.reduce((a, x) => a + (x || 0) / 12, 0) : null;
    $("histExtra").innerHTML = (iso === NUVEM_DESDE ? `<div class="dica">A nuvem começou a gravar neste dia: curva incompleta.</div>` : "") +
      ((H.ano - 1) + iso.slice(4) < NUVEM_DESDE ? "" : `<button class="botao" onclick="H.vsAno=!H.vsAno;carregarHist()">${H.vsAno ? "Esconder" : "Comparar com"} ${H.ano - 1}</button>`) +
      (H.vsAno ? `<div class="cartao" style="margin-top:10px">${totA > 0 ? `mesmo dia de ${H.ano - 1}: <b class="num">${nf(totA, 1)} kWh</b>` : `sem dado de ${H.ano - 1} na nuvem`}</div>` : "");
    $("histDica").textContent = ""; return;
  }
  const { g, w, h } = tela(c); const x0 = 40, x1 = w - 4, yb = h - 24, HH = h - 50;
  const vs = H.dados.map(d => d.v || 0); const esc = escala(Math.max(...vs, 1)); eixoY(g, x0, x1, yb, HH, esc, "kWh");
  const bw = (x1 - x0) / H.dados.length;
  const agora = new Date(), dest = H.nivel === "mes" ? (H.ano === agora.getFullYear() ? agora.getMonth() : -1) : (H.ano === agora.getFullYear() && H.mes === agora.getMonth() + 1 ? agora.getDate() - 1 : -1);
  H.dados.forEach((d, i) => { const hh = Math.max(2, (d.v || 0) / esc.topo * HH), bx = x0 + i * bw + bw * 0.14, bww = Math.max(2, bw * 0.72);
    if (d.v > 0) barra(g, bx, yb - hh, bww, hh, COR.sol, dest < 0 || i === dest);
    if (H.nivel === "mes" && d.v > 0) { g.fillStyle = COR.cinza; g.textAlign = "center"; g.textBaseline = "bottom"; g.font = "600 11px system-ui"; g.fillText(nf(d.v), bx + bww / 2, yb - hh - 2); g.font = "600 12px system-ui"; }
    if (H.nivel === "mes" || (i + 1) % 5 === 0 || i === 0) { g.fillStyle = COR.fraco; g.textAlign = "center"; g.textBaseline = "top"; g.fillText(d.rot, x0 + i * bw + bw / 2, yb + 6); } });
  const tot = vs.reduce((a, b) => a + b, 0); $("histTot").textContent = nf(tot) + " kWh";
  const com = vs.filter(v => v > 0).length;
  $("histSub").textContent = H.nivel === "mes" ? "por mês · média " + nf(tot / Math.max(1, com), 0) + " kWh por mês" : "por dia · média " + nf(tot / Math.max(1, com), 1) + " kWh por dia" + (com < 5 ? " em " + com + (com === 1 ? " dia" : " dias") : "");
  $("histExtra").innerHTML = ""; $("histDica").textContent = H.nivel === "mes" ? "Só a geração medida pelo inversor. A nuvem do SmartClient guarda os dados desde " + NUVEM_DESDE.split("-").reverse().join("/") + (D.sol && D.sol.total ? "; no total, o inversor já gerou " + nf(D.sol.total) + " kWh." : ".") + " Toque num mês para ver os dias dele." : com ? "Toque num dia para ver as horas." : "Sem dados: a nuvem do SmartClient guarda a geração desde " + NUVEM_DESDE.split("-").reverse().join("/") + ".";
  c.onclick = ev => { const r = c.getBoundingClientRect(); const i = Math.floor((ev.clientX - r.left - x0) / bw); const d = H.dados[i]; if (!d) return;
    if (H.nivel === "mes") Object.assign(H, { nivel: "dia", ano: d.ano, mes: d.mes }); else Object.assign(H, { nivel: "hora", dia: d.dia, vsAno: false });
    pilhaHist.push(1); carregarHist(); };
}
const pilhaHist = [];
const voltarOriginal = window.voltar;
window.voltar = () => {
  if ($("modal").classList.contains("aberto")) { fecharModal(); return true; }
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
    ct.casas.forEach((c, i) => { const v = kwhMes(c, am); if (v == null) return; const hh = v / esc.topo * HH; barra(g, xb + i * bw, yb - hh, bw - 1, hh, CORES_CASAS[i], CMP.dest < 0 || CMP.dest === i); });
    g.fillStyle = k === CMP.mes ? COR.texto : COR.fraco; g.textAlign = "center"; g.textBaseline = "top"; g.fillText(MESES[am % 12], x0 + k * cw + cw / 2, yb + 5);
    if (am % 12 === 0 || k === 0) g.fillText(String(Math.floor(am / 12) % 100), x0 + k * cw + cw / 2, yb + 19); }
  cv.onclick = ev => { const r = cv.getBoundingClientRect(); const k = Math.floor((ev.clientX - r.left - x0) / cw); if (k >= 0 && k < 12) { CMP.mes = k; desenharCompara(); } };
  const am = fim - 11 + CMP.mes; const vs = ct.casas.map(c => kwhMes(c, am)); const soma = vs.reduce((a, v) => a + (v || 0), 0);
  $("compMes").innerHTML = `<div class="ent"><b>${MESES[am % 12]}/${String(Math.floor(am / 12) % 100)}</b><span class="num cinza" style="font-size:13px">total ${nf(soma)} kWh</span></div><div class="grade3" style="margin-top:8px">` +
    ct.casas.map((c, i) => `<div><div class="lin"><span style="width:8px;height:8px;border-radius:50%;background:${CORES_CASAS[i]}"></span><span class="rot">${c.nome}</span></div>${vs[i] == null ? `<div class="fraco">sem conta</div>` : `<div class="num" style="font-size:18px">${nf(vs[i])}<span class="uni">kWh</span></div><div class="num" style="font-size:12px;color:${CORES_CASAS[i]}">${nf(vs[i] / soma * 100)} % do total</div>`}</div>`).join("") + `</div>`;
}

const PAGOS = {"CASA":{"2025-11":{"t":78.29,"atraso":2.68,"iluminacao":18.06,"energia":206.33,"creditos":-148.78},"2025-12":{"t":80.29,"iluminacao":16.99,"energia":226.88,"creditos":-163.58},"2026-01":{"t":108.21,"enelx":21.1,"iluminacao":16.21,"energia":215.96,"creditos":-145.06},"2026-02":{"t":105.65,"enelx":21.1,"iluminacao":16.21,"energia":208.18,"creditos":-139.84},"2026-03":{"t":90.04,"enelx":21.1,"iluminacao":11.56,"energia":174.72,"creditos":-117.34},"2026-04":{"t":110.49,"enelx":21.1,"iluminacao":16.21,"energia":222.89,"creditos":-149.71},"2026-05":{"t":111.45,"enelx":21.1,"iluminacao":17.9,"energia":231.73,"creditos":-159.28},"2026-06":{"t":101.81,"enelx":21.1,"iluminacao":17.9,"energia":201.13,"creditos":-138.32},"2026-07":{"t":111.66,"enelx":21.1,"iluminacao":17.9,"energia":232.66,"creditos":-160.0},"2026-08":{"t":95.26,"enelx":22.0,"acertos":-14.54,"iluminacao":17.9,"energia":223.9,"creditos":-154.0,"ac":[["Bônus de Itaipu (desconto do governo)",-14.54]]},"2026-09":{"t":109.72,"enelx":22.0,"iluminacao":16.8,"energia":222.96,"creditos":-152.04},"2026-10":{"t":104.51,"enelx":22.0,"iluminacao":16.02,"energia":199.25,"creditos":-132.76},"2026-11":{"t":131.61,"enelx":22.0,"iluminacao":31.22,"energia":235.18,"creditos":-156.79}},"SITIO":{"2025-11":{"t":0.0,"acertos":-156.18,"iluminacao":31.33,"bandeira":3.14,"minimo":49.78,"energia":257.84,"creditos":-185.91,"ac":[["Sobra desse desconto, guardada para as próximas contas",888.07],["Multa que a Enel pagou por atrasar o orçamento da ligação",-1044.25]],"kmin":52.0},"2025-12":{"t":0.0,"acertos":-167.97,"iluminacao":36.84,"bandeira":2.07,"minimo":37.26,"energia":329.18,"creditos":-237.38,"ac":[["Sobra desse desconto, guardada para as próximas contas",623.2],["Multa que a Enel pagou por atrasar o orçamento da ligação",-791.17]],"kmin":39.0},"2026-01":{"t":0.0,"acertos":-148.61,"iluminacao":30.46,"bandeira":0.5,"minimo":24.6,"energia":283.55,"creditos":-190.5,"ac":[["Sobra desse desconto, guardada para as próximas contas",350.87],["Multa que a Enel pagou por atrasar o orçamento da ligação",-499.48]],"kmin":26.0},"2026-02":{"t":0.0,"acertos":-134.19,"iluminacao":21.09,"minimo":40.63,"energia":220.79,"creditos":-148.32,"ac":[["Sobra desse desconto, guardada para as próximas contas",138.39],["Compensação por falta de luz acima do limite",-14.3],["Multa que a Enel pagou por atrasar o orçamento da ligação",-258.28]],"kmin":42.0},"2026-03":{"t":0.0,"acertos":-148.8,"iluminacao":30.46,"minimo":24.43,"energia":286.11,"creditos":-192.2,"ac":[["Sobra desse desconto, guardada para as próximas contas",126.9],["Multa que a Enel pagou por atrasar o orçamento da ligação",-66.3],["Uso da sobra guardada de contas anteriores",-209.4]],"kmin":25.0},"2026-04":{"t":0.0,"acertos":-123.07,"iluminacao":17.57,"minimo":57.76,"energia":145.43,"creditos":-97.69,"ac":[["Sobra desse desconto, guardada para as próximas contas",73.68],["Compensação por falta de luz acima do limite",-39.55],["Uso da sobra guardada de contas anteriores",-157.2]],"kmin":61.0},"2026-05":{"t":0.0,"acertos":-152.73,"iluminacao":31.05,"bandeira":0.26,"minimo":36.96,"energia":270.24,"creditos":-185.78,"ac":[["Sobra desse desconto, guardada para as próximas contas",179.05],["Uso da sobra guardada de contas anteriores",-331.78]],"kmin":37.0},"2026-06":{"t":0.0,"acertos":-133.09,"iluminacao":19.41,"bandeira":1.61,"minimo":64.07,"energia":153.75,"creditos":-105.75,"ac":[["Sobra desse desconto, guardada para as próximas contas",45.96],["Uso da sobra guardada de contas anteriores",-179.05]],"kmin":65.0},"2026-08":{"t":146.95,"acertos":-9.72,"iluminacao":31.05,"bandeira":1.0,"minimo":39.64,"energia":272.25,"creditos":-187.27,"ac":[["Bônus de Itaipu (desconto do governo)",-9.72]],"kmin":39.0},"2026-09":{"t":142.88,"iluminacao":24.29,"bandeira":1.06,"minimo":41.94,"energia":235.19,"creditos":-159.6,"kmin":43.0},"2026-10":{"t":156.84,"iluminacao":34.74,"bandeira":0.37,"minimo":18.84,"energia":308.65,"creditos":-205.76,"kmin":20.0},"2026-11":{"t":140.05,"iluminacao":27.79,"minimo":30.95,"energia":243.89,"creditos":-162.58,"kmin":34.0}},"SOLANGE":{"2025-11":{"t":59.03,"acertos":-88.38,"iluminacao":23.93,"bandeira":6.18,"semcredito":98.21,"energia":68.35,"creditos":-49.26,"ac":[["Uso da sobra guardada de contas anteriores",-49.45],["Devolução de um pagamento feito em dobro",-38.93]],"kmin":103.0},"2025-12":{"t":160.15,"iluminacao":22.52,"bandeira":4.14,"semcredito":124.87,"energia":30.81,"creditos":-22.19,"kmin":131.0},"2026-01":{"t":78.89,"iluminacao":21.48,"energia":174.98,"creditos":-117.57},"2026-02":{"t":78.02,"iluminacao":21.48,"energia":172.06,"creditos":-115.52},"2026-03":{"t":75.43,"iluminacao":21.48,"energia":164.27,"creditos":-110.32},"2026-04":{"t":74.44,"iluminacao":22.68,"energia":165.08,"creditos":-113.32},"2026-05":{"t":78.5,"iluminacao":23.72,"energia":175.47,"creditos":-120.69},"2026-06":{"t":77.6,"iluminacao":23.72,"energia":172.67,"creditos":-118.79},"2026-07":{"t":78.21,"iluminacao":23.72,"energia":174.48,"creditos":-119.99},"2026-08":{"t":74.91,"acertos":-11.2,"iluminacao":23.72,"energia":199.9,"creditos":-137.51,"ac":[["Bônus de Itaipu (desconto do governo)",-11.2]]},"2026-09":{"t":82.79,"iluminacao":22.26,"energia":181.46,"creditos":-120.93},"2026-10":{"t":143.07,"iluminacao":50.17,"energia":278.58,"creditos":-185.68},"2026-11":{"t":44.27,"iluminacao":11.58,"minimo":12.02,"energia":61.83,"creditos":-41.16,"kmin":13.0}}};
// o que cada parte da conta quer dizer (linguagem simples)
const PG_CAT = [
  ["energia", "Energia consumida", "O que a casa gastou da rede no mês (kWh vezes a tarifa)."],
  ["minimo", "Taxa mínima da ligação", "Energia cobrada sem desconto para completar o mínimo da ligação (100 kWh no SÍTIO, que é trifásico; 30 kWh nas monofásicas). Pela Lei 14.300, quem tem placas paga o maior entre esse mínimo e a parte do fio que o crédito não abate."],
  ["semcredito", "Energia sem crédito", "Energia cobrada inteira porque ainda não havia crédito solar suficiente para essa casa."],
  ["creditos", "Desconto dos créditos solares", "Energia das placas do SÍTIO abatendo a conta. Não abate tudo: a parte do fio (Fio B) e o ICMS continuam sendo cobrados."],
  ["bandeira", "Bandeira tarifária", "Taxa extra quando a energia no país está cara (amarela ou vermelha), já descontados os créditos."],
  ["iluminacao", "Iluminação pública", "Taxa da prefeitura cobrada junto com a conta de luz."],
  ["enelx", "Enel X Resolve", "Assinatura de serviço de reparos. É opcional: dá para cancelar no 0800 600 0560."],
  ["atraso", "Multa e juros", "Cobrança por pagar a conta depois do vencimento."],
  ["acertos", "Acertos da Enel", "Descontos e devoluções da própria Enel."],
];
const PG = { mes: 11, casa: 0, aberto: null };
const PG_CASAS = ["CASA", "SITIO", "SOLANGE"], PG_NOMES = ["CASA", "SÍTIO", "SOLANGE"];
function pgMeses() { const ks = new Set(); PG_CASAS.forEach(c => Object.keys(PAGOS[c] || {}).forEach(k => ks.add(k))); return [...ks].sort().slice(-12); }
function desenharPago() {
  const ms = pgMeses(); if (PG.mes >= ms.length) PG.mes = ms.length - 1;
  $("pgLeg").innerHTML = PG_CASAS.map((c, i) => `<span class="pill toque" style="justify-content:center;${PG.casa === i ? "outline:2px solid " + CORES_CASAS[i] : ""}" onclick="PG.casa=${i};PG.aberto=null;desenharPago()"><span style="width:10px;height:10px;border-radius:50%;background:${CORES_CASAS[i]}"></span>${PG_NOMES[i]}</span>`).join("");
  const cv = $("pgCanvas"); const { g, w, h } = tela(cv); const x0 = 44, x1 = w - 4, yb = h - 34, HH = h - 60;
  let mx = 1; ms.forEach(m => PG_CASAS.forEach(c => { const v = PAGOS[c][m]; if (v && v.t > mx) mx = v.t; }));
  const esc = escala(mx); const cw = (x1 - x0) / ms.length, bw = Math.max(3, (cw - 6) / 3);
  g.fillStyle = COR.cartao2; g.fillRect(x0 + PG.mes * cw, yb - HH - 4, cw, HH + 4); eixoY(g, x0, x1, yb, HH, esc, "R$");
  ms.forEach((m, k) => { const xb = x0 + k * cw + (cw - bw * 3) / 2;
    PG_CASAS.forEach((c, i) => { const v = PAGOS[c][m]; if (!v) return; const hh = Math.max(v.t > 0 ? 2 : 1, v.t / esc.topo * HH); barra(g, xb + i * bw, yb - hh, bw - 1, hh, CORES_CASAS[i], PG.casa === i); });
    const [a, mm] = m.split("-").map(Number); g.fillStyle = k === PG.mes ? COR.texto : COR.fraco; g.textAlign = "center"; g.textBaseline = "top"; g.fillText(MESES[mm - 1], x0 + k * cw + cw / 2, yb + 5);
    if (mm === 1 || k === 0) g.fillText(String(a % 100), x0 + k * cw + cw / 2, yb + 19); });
  cv.onclick = ev => { const r = cv.getBoundingClientRect(); const k = Math.floor((ev.clientX - r.left - x0) / cw); if (k >= 0 && k < ms.length) { PG.mes = k; PG.aberto = null; desenharPago(); } };
  // detalhe do mes escolhido, da casa escolhida
  const m = ms[PG.mes], [a, mm] = m.split("-").map(Number), c = PG_CASAS[PG.casa], v = PAGOS[c][m];
  const tot3 = PG_CASAS.reduce((s, cc) => s + ((PAGOS[cc][m] || {}).t || 0), 0);
  let html = `<div class="ent"><b>${PG_NOMES[PG.casa]} · conta de ${MESES[mm - 1]}/${a % 100}</b><span class="num cinza" style="font-size:13px">3 casas: R$ ${nf(tot3, 2)}</span></div>`;
  if (!v) html += `<div class="fraco" style="margin-top:8px">A Enel não entregou essa conta no site.</div>`;
  else {
    html += `<div class="num" style="font-size:30px;margin:4px 0 6px;color:${CORES_CASAS[PG.casa]}">R$ ${nf(v.t, 2)}</div>`;
    PG_CAT.forEach(([k, nome, exp]) => { if (v[k] == null) return; const val = v[k], ab = PG.aberto === k;
      html += `<div class="toque" style="border-top:1px solid var(--linha);padding:6px 0" onclick="PG.aberto=PG.aberto==='${k}'?null:'${k}';desenharPago()">
        <div class="ent"><span style="font-size:14px">${nome} <span class="fraco">${ab ? "▴" : "▾"}</span></span><span class="num ${val < 0 ? "verde" : ""}" style="font-size:15px">${val < 0 ? "−" : ""}R$ ${nf(Math.abs(val), 2)}</span></div>
        ${ab ? `<div class="dica" style="margin-top:3px">${exp}${k === "acertos" && v.ac ? "<br>" + v.ac.map(([d, x]) => `${d}: ${x < 0 ? "−" : ""}R$ ${nf(Math.abs(x), 2)}`).join("<br>") : ""}</div>` : ""}</div>`; });
  }
  $("pgMes").innerHTML = html;
}

// ---------- diagnostico: o que o proprio robo guarda (agenda do Mi Home e limpezas na nuvem Xiaomi) ----------
async function diagRobo() {
  const box = $("diagRobo"); box.style.display = ""; const out = [];
  const mostra = () => { box.textContent = out.join("\n\n"); };
  if (!Xiaomi.logado()) { out.push("Entre na conta Xiaomi primeiro."); return mostra(); }
  out.push("modelo: " + (Xiaomi.s.modelo || "?")); mostra();
  try { const j = await Xiaomi.api("/miotspec/action", { params: { did: Xiaomi.s.did, siid: 8, aiid: 3, in: [] } }); out.push("AGENDA (8.3): " + JSON.stringify(j.result || j)); } catch (e) { out.push("AGENDA erro: " + e.message); }
  mostra();
  try { const p = await Xiaomi.props([[8, 15], [8, 18], [12, 1], [12, 2], [12, 4]]); out.push("PROPS: " + JSON.stringify(p)); } catch (e) { out.push("PROPS erro: " + e.message); }
  mostra();
  const agora = Math.floor(Date.now() / 1000);
  for (const key of ["7.1", "7.10", "7.2"]) {
    try { const j = await Xiaomi.api("/user/get_user_device_data", { did: Xiaomi.s.did, key, type: "event", time_start: agora - 30 * 86400, time_end: agora, limit: 5 });
      out.push("LIMPEZAS " + key + ": " + JSON.stringify(j.result || j).slice(0, 1500)); } catch (e) { out.push("LIMPEZAS " + key + " erro: " + e.message); }
    mostra(); }
}

// teste: grava um horario DESLIGADO na agenda do proprio robo, le de volta e apaga (para descobrir o formato)
async function testeAgendaRobo() {
  const box = $("diagRobo"); box.style.display = ""; const out = []; const mostra = () => { box.textContent = out.join("\n\n"); };
  if (!Xiaomi.logado()) { out.push("Entre na conta Xiaomi primeiro."); return mostra(); }
  const act = async (aiid, ins) => { try { const j = await Xiaomi.api("/miotspec/action", { params: { did: Xiaomi.s.did, siid: 8, aiid, in: ins } }); return JSON.stringify(j.result || j); } catch (e) { return "erro: " + e.message; } };
  let p = {}; try { p = await Xiaomi.props([[7, 20], [7, 33], [12, 6], [8, 14]]); } catch (e) {}
  out.push("PROPS: " + JSON.stringify(p)); mostra();
  const id = Date.now(), tz = p["7.20"] ?? p["12.6"] ?? -10800, mapa = p["7.33"] || 0;
  const base = { 1: id, 2: 0, 3: 1, 4: 23, 5: 7, 6: 1, 11: mapa, 14: tz, 12: 0, 16: "" };
  const ordem1 = [1, 2, 3, 4, 5, 6, 11, 14, 12, 16];
  out.push("ADD (8.1) com piid: " + await act(1, ordem1.map(k => ({ piid: k, value: base[k] })))); mostra();
  let lido = await act(3, []); out.push("GET depois: " + lido); mostra();
  if (!lido.includes(String(id))) {
    out.push("ADD (8.1) so valores: " + await act(1, ordem1.map(k => base[k]))); mostra();
    lido = await act(3, []); out.push("GET depois: " + lido); mostra();
  }
  if (!lido.includes(String(id))) {
    const o4 = [1, 2, 3, 4, 5, 6, 11, 12, 14, 16, 17, 19], b4 = { ...base, 17: 0, 19: 1 };
    out.push("ADD-II (8.4): " + await act(4, o4.map(k => ({ piid: k, value: b4[k] })))); mostra();
    lido = await act(3, []); out.push("GET depois: " + lido); mostra();
  }
  out.push("DEL (8.2): " + await act(2, [{ piid: 1, value: id }])); mostra();
  out.push("GET final: " + await act(3, [])); mostra();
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
D.inicio = ler("inicio", null);
atualizarClima(); atualizarInicio(); atualizarCasa(); atualizarSolar(false); lerRobo();
// o painel fala com o robo direto pelo Wi Fi: se o roteador mudar o IP do robo, o app pega o novo na nuvem Xiaomi e passa pela ponte
async function ipRoboParaPainel() {
  if (!Xiaomi.logado() || !Casa.chave()) return;
  try { const r = await Xiaomi.acharRobo(); const ip = r && r.localip; if (!ip) return;
    let atual = null; try { atual = (await Casa.tudo()).roboRede; } catch (e) {}
    if (!atual || atual.ip !== ip) { await Casa.set("roboRede", { ip, em: Math.floor(Date.now() / 1000) }); log("[robo] IP na rede de casa:", ip); } } catch (e) { log("[robo] IP", e.message); }
}
setTimeout(ipRoboParaPainel, 8000); setInterval(ipRoboParaPainel, 30 * 60000);
setInterval(atualizarInicio, 20 * 60000);
setInterval(() => { if (pilha.at(-1) === "casa") desenharCasa(); }, 15000);
setInterval(atualizarCasa, 60000);
setInterval(() => atualizarSolar(pilha.at(-1) === "solar"), 5 * 60000);
setInterval(atualizarClima, 30 * 60000);
setInterval(() => { if (pilha.at(-1) === "limpeza") desenharLimpeza(); }, 1000);
setInterval(() => { if (pilha.at(-1) === "robo" || pilha.at(-1) === "limpeza" || (D.robo && (limpando(D.robo.estado) || D.robo.estado === 3))) lerRobo(); else if (Date.now() - ((D.robo && D.robo.em) || 0) > 120000) lerRobo(); }, 10000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (Date.now() - ((D.inicio && D.inicio.em) || 0) > 15 * 60000) atualizarInicio(); atualizarCasa(); atualizarSolar(pilha.at(-1) === "solar"); lerRobo(); } });
