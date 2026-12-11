// App del celular: los mismos datos del informe (/api/informe y /api/estado),
// en cuatro pestañas: Hoy, Puntos, Productos y Plata.
"use strict";

const $ = (s) => document.querySelector(s);
const entero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const peso = (v) => (v < 0 ? "−$ " : "$ ") + entero.format(Math.abs(v));
// Valor corto: $ 22,5 M · $ 450 mil · $ 800
const corto = (v) => {
  const a = Math.abs(v);
  const signo = v < 0 ? "−" : "";
  if (a >= 1e6) return `${signo}$ ${(a / 1e6).toLocaleString("es-CO", { maximumFractionDigits: a >= 1e8 ? 0 : 1 })} M`;
  if (a >= 1e3) return `${signo}$ ${entero.format(Math.round(a / 1e3))} mil`;
  return `${signo}$ ${entero.format(a)}`;
};
const pct = (x) => `${Math.round(x * 100)} %`;
// "PUNTO DE VENTA LA 23" -> "La 23": nombres de bodega más cortos y sin mayúsculas sostenidas.
const MENORES = new Set(["de", "del", "la", "las", "los", "el", "y", "e"]);
const nombreCorto = (n) => nombreBonito(String(n ?? "").replace(/^(punto de venta|pto\.? de venta|pto\.? terminado|pto\.?)\s+/i, "").trim() || n);
// Nombres que llegan en MAYÚSCULAS: "CAJA LA 23" -> "Caja La 23".
const nombreBonito = (n) => {
  const s = String(n ?? "");
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().split(/\s+/).map((w, i) => (i && MENORES.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
};
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- Fechas (AAAA-MM-DD, sin zona horaria) ----------
const aFecha = (iso) => new Date(iso + "T00:00:00Z");
const aIso = (d) => d.toISOString().slice(0, 10);
const sumarDias = (iso, n) => { const d = aFecha(iso); d.setUTCDate(d.getUTCDate() + n); return aIso(d); };
const finDeMes = (iso) => { const d = aFecha(iso.slice(0, 8) + "01"); d.setUTCMonth(d.getUTCMonth() + 1, 0); return aIso(d); };
const fmtFecha = (iso, op) => aFecha(iso).toLocaleDateString("es-CO", { timeZone: "UTC", ...op });
const hoyIso = () => { const d = new Date(); return aIso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))); };

// ---------- Estado ----------
const st = {
  estado: null,
  informe: null,
  error: null,
  tab: localStorageGet("tab") || "hoy",
  periodo: "dia", // dia | semana | mes
  ancla: null, // último día del periodo que se ve
  seguir: true, // la ancla sigue al último día con datos cuando llegan nuevos
  verMas: new Set(),
  prodVista: 0,
};
function localStorageGet(k) { try { return localStorage.getItem("app-" + k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem("app-" + k, v); } catch { /* sin almacenamiento */ } }

function rango() {
  const a = st.ancla;
  if (st.periodo === "semana") return { desde: sumarDias(a, -6), hasta: a };
  if (st.periodo === "mes") return { desde: a.slice(0, 8) + "01", hasta: a };
  return { desde: a, hasta: a };
}

function moverPeriodo(dir) {
  const max = st.estado.rango.hasta;
  const a = st.ancla;
  let nueva;
  if (st.periodo === "dia") nueva = sumarDias(a, dir);
  else if (st.periodo === "semana") nueva = sumarDias(a, 7 * dir);
  else nueva = dir < 0 ? sumarDias(a.slice(0, 8) + "01", -1) : finDeMes(sumarDias(finDeMes(a), 1));
  st.ancla = nueva > max ? max : nueva;
  st.seguir = st.ancla === max;
  cargarInforme();
}

function etiquetaPeriodo() {
  const { desde, hasta } = rango();
  if (st.periodo === "dia") return fmtFecha(hasta, { weekday: "long", day: "numeric", month: "long" });
  if (st.periodo === "mes") return fmtFecha(hasta, { month: "long", year: "numeric" }) + (hasta !== finDeMes(hasta) ? ` (hasta el ${Number(hasta.slice(8))})` : "");
  const mismoMes = desde.slice(0, 7) === hasta.slice(0, 7);
  return `${fmtFecha(desde, mismoMes ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${fmtFecha(hasta, { day: "numeric", month: "long" })}`;
}
const periodoCorto = () => (st.periodo === "dia" ? fmtFecha(st.ancla, { weekday: "short", day: "numeric", month: "short" }) : etiquetaPeriodo());

// ---------- Datos ----------
async function pedir(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
  return r.json();
}

async function cargarEstado() {
  const anterior = st.estado?.rango?.hasta;
  st.estado = await pedir("/api/estado");
  const max = st.estado.rango?.hasta;
  if (!max) return;
  if (!st.ancla || (st.seguir && max !== anterior)) st.ancla = max;
}

let consulta = 0;
async function cargarInforme() {
  const yo = ++consulta;
  $("#cuerpo").classList.add("cargando");
  pintar(); // muestra el periodo nuevo mientras llega
  try {
    const { desde, hasta } = rango();
    const informe = await pedir(`/api/informe?desde=${desde}&hasta=${hasta}`);
    if (yo !== consulta) return;
    st.informe = informe;
    st.error = null;
  } catch (e) {
    if (yo !== consulta) return;
    st.error = e;
  }
  $("#cuerpo").classList.remove("cargando");
  pintar();
}

async function iniciar() {
  try {
    await cargarEstado();
    st.error = null;
  } catch (e) {
    st.error = e;
    pintar();
    return;
  }
  if (!st.ancla) { pintar(); return; }
  await cargarInforme();
}

async function refrescar() {
  if (document.hidden || $("#hoja").classList.contains("abierta")) return;
  try {
    const antes = st.ancla;
    await cargarEstado();
    if (st.ancla && (st.ancla !== antes || !st.informe || st.seguir)) await cargarInforme();
  } catch { /* se reintenta en el siguiente ciclo */ }
}

// ---------- Piezas ----------
const ICONOS = {
  hoy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="16" rx="3"/><path d="M3.5 9.5h17M8 2.5v4M16 2.5v4"/></svg>',
  puntos: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.5s-7-6.3-7-11.5a7 7 0 0 1 14 0c0 5.2-7 11.5-7 11.5z"/><circle cx="12" cy="10" r="2.6"/></svg>',
  productos: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/></svg>',
  plata: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="3"/><circle cx="12" cy="12" r="2.8"/></svg>',
};
const TABS = [["hoy", "Hoy"], ["puntos", "Puntos"], ["productos", "Productos"], ["plata", "Plata"]];
const COLOR_GRUPO = { "Efectivo": "--azul", "Bancos y electrónicos": "--nar", "Crédito": "--verde", "Anticipos": "--ama" };
const colorGrupo = (g) => COLOR_GRUPO[g] || "--gris";

const segc = (ops, sel, accion) =>
  `<div class="segc" role="group">${ops.map(([v, n]) => `<button data-${accion}="${v}" aria-pressed="${v === sel}">${n}</button>`).join("")}</div>`;

function selectorPeriodo() {
  const { desde } = rango();
  const r = st.estado.rango;
  return `${segc([["dia", "Día"], ["semana", "7 días"], ["mes", "Mes"]], st.periodo, "periodo")}
  <div class="diasel">
    <button class="chev" data-mover="-1" aria-label="Periodo anterior" ${desde <= r.desde ? "disabled" : ""}>‹</button>
    <strong>${esc(etiquetaPeriodo())}</strong>
    <button class="chev" data-mover="1" aria-label="Periodo siguiente" ${st.ancla >= r.hasta ? "disabled" : ""}>›</button>
  </div>`;
}

function barras(valores, ejes) {
  const max = Math.max(1, ...valores);
  return `<div class="barras" role="img" aria-label="Gráfica de barras">${valores.map((v) => `<span class="${v < 0 ? "neg" : ""}" style="height:${(Math.max(0, v) / max) * 100}%"></span>`).join("")}</div>
  <div class="ejes">${ejes.map((e) => `<span>${esc(e)}</span>`).join("")}</div>`;
}
const barrasHora = (horas) => barras(horas, ["0 h", "6 h", "12 h", "18 h", "23 h"]);

function sparkline(horas) {
  const max = Math.max(1, ...horas), W = 200, H = 40;
  const pts = horas.map((v, i) => `${((i / 23) * W).toFixed(1)},${(H - 3 - (Math.max(0, v) / max) * (H - 6)).toFixed(1)}`);
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.join(" ")}" fill="none" stroke="var(--azul)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// Lista agrupada con barra de proporción. filas: [{nombre, total, sub, clave}]
function lista(id, filas, { tocar = false, limite = 8 } = {}) {
  if (!filas.length) return `<div class="grupo"><div class="it"><span class="et">Sin datos en este periodo</span></div></div>`;
  const max = Math.max(1, ...filas.map((f) => Math.abs(f.total)));
  const visibles = st.verMas.has(id) ? filas : filas.slice(0, limite);
  const etiqueta = tocar ? "button" : "div";
  const items = visibles.map((f) => `<${etiqueta} class="it"${tocar ? ` data-detalle="${esc(f.clave)}"` : ""}>
      <span class="n">${esc(f.nombre)}${f.sub ? `<span class="s">${esc(f.sub)}</span>` : ""}</span>
      <span class="v">${esc(f.valor ?? corto(f.total))}</span>${tocar ? '<span class="fl" aria-hidden="true">›</span>' : ""}
      <span class="p"><i style="width:${(Math.abs(f.total) / max) * 100}%"></i></span></${etiqueta}>`).join("");
  const mas = filas.length > limite ? `<button class="mas" data-vermas="${id}">${st.verMas.has(id) ? "Ver menos" : `Ver los ${filas.length}`}</button>` : "";
  return `<div class="grupo">${items}${mas}</div>`;
}

const facturasTxt = (n) => `${entero.format(n)} ${n === 1 ? "factura" : "facturas"}`;
const subPunto = (p) => (p.facturas ? facturasTxt(p.facturas) : p.total < 0 ? "Solo devoluciones" : "Sin facturas");

// ---------- Conclusiones (reglas fijas, sin IA) ----------
function claves(inf) {
  const r = inf.resumen;
  const out = [];
  const totalHoras = inf.porHora.reduce((a, x) => a + Math.max(0, x.total), 0);
  const pico = inf.porHora.reduce((a, x) => (x.total > a.total ? x : a), inf.porHora[0]);
  if (pico && pico.total > 0) out.push(`La hora más fuerte es de <b>${pico.hora}:00 a ${pico.hora}:59</b>, con el ${pct(pico.total / totalHoras)} de lo vendido.`);
  const dias = inf.porDia.filter((d) => d.total > 0);
  if (dias.length > 1) {
    const mejor = dias.reduce((a, d) => (d.total > a.total ? d : a));
    out.push(`El mejor día fue el <b>${esc(fmtFecha(mejor.fecha, { weekday: "long", day: "numeric" }))}</b>, con ${corto(mejor.total)}.`);
  }
  const punto = inf.porPunto[0];
  if (punto && inf.porPunto.length > 1 && r.totalFacturado > 0) out.push(`<b>${esc(nombreCorto(punto.nombre))}</b> vendió el ${pct(punto.total / r.totalFacturado)} del total.`);
  const pagado = r.ingresosVentas + r.credito + r.anticipos + r.sinClasificar;
  if (pagado > 0) out.push(`<b>${pct(r.ingresosVentas / pagado)}</b> se recibió de una vez y ${pct(r.credito / pagado)} quedó a crédito.`);
  const art = inf.articulos[0];
  if (art) out.push(`El producto que más vende es <b>${esc(nombreBonito(art.nombre))}</b> (${corto(art.total)}).`);
  if (r.devoluciones > 0) out.push(`Las devoluciones son el ${pct(r.devoluciones / (r.totalFacturado + r.devoluciones))} de lo facturado.`);
  if (r.recaudos?.cartera > 0) out.push(`Entraron <b>${corto(r.recaudos.cartera)}</b> por abonos a cartera.`);
  return out;
}

// ---------- Vistas ----------
function vistaHoy(inf) {
  const r = inf.resumen;
  const esHoy = st.periodo === "dia" && st.ancla === hoyIso();
  const titulo = esHoy ? "Hoy" : "Ventas";
  const puntos = [...inf.porPunto, ...inf.porRuta].filter((p) => p.total > 0);
  const pico = inf.porHora.reduce((a, x) => (x.total > a.total ? x : a), inf.porHora[0]);
  const lineas = claves(inf);
  let porDia = "";
  if (st.periodo !== "dia") {
    const { desde, hasta } = rango();
    const mapa = new Map(inf.porDia.map((d) => [d.fecha, d.total]));
    const valores = [];
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) valores.push(mapa.get(f) ?? 0);
    const ejes = valores.length > 7
      ? [Number(desde.slice(8)), Number(sumarDias(desde, Math.floor(valores.length / 2)).slice(8)), Number(hasta.slice(8))].map(String)
      : Array.from({ length: valores.length }, (_, i) => fmtFecha(sumarDias(desde, i), { weekday: "narrow" }));
    porDia = `<div class="cab"><h3>Por día</h3></div><div class="card">${barras(valores, ejes)}</div>`;
  }
  return `<h1 class="titg">${titulo}</h1>${selectorPeriodo()}
  <div class="card">
    <div class="et">Ventas netas</div>
    <div class="num">${peso(r.totalFacturado)}</div>
    ${r.devoluciones > 0 ? `<div class="et">Ventas ${corto(r.totalFacturado + r.devoluciones)} − devoluciones ${corto(r.devoluciones)}</div>` : ""}
    <div class="fila3">
      <div><span class="et">Facturas</span><b>${entero.format(r.facturas)}</b></div>
      <div><span class="et">Ticket</span><b>${peso(Math.round(r.ticketPromedio))}</b></div>
      <div><span class="et">Recibido</span><b>${corto(r.ingresos)}</b></div>
    </div>
  </div>
  ${puntos.length ? `<div class="cab"><h3>Puntos</h3><span>Desliza y toca</span></div>
  <div class="carr">${puntos.map((p) => `<button class="tarj" data-detalle="${esc(p.codigo)}">
    <div class="et">${esc(nombreCorto(p.nombre))}</div><div class="v">${corto(p.total)}</div><div class="et">${subPunto(p)}</div>${sparkline(p.horas)}</button>`).join("")}</div>` : ""}
  ${porDia}
  <div class="cab"><h3>Por hora</h3>${pico?.total > 0 ? `<span>Pico ${pico.hora} h</span>` : ""}</div>
  <div class="card">${barrasHora(inf.porHora.map((h) => h.total))}</div>
  ${lineas.length ? `<div class="cab"><h3>Lo más importante</h3></div><div class="card"><ul class="claves">${lineas.map((l) => `<li>${l}</li>`).join("")}</ul></div>` : ""}`;
}

function vistaPuntos(inf) {
  const fila = (p) => ({ nombre: nombreCorto(p.nombre), total: p.total, sub: subPunto(p), clave: p.codigo });
  return `<h1 class="titg">Puntos</h1>${selectorPeriodo()}
  <div class="cab"><h3>Puntos de venta</h3><span>${inf.porPunto.length}</span></div>
  ${lista("puntos", inf.porPunto.map(fila), { tocar: true, limite: 20 })}
  ${inf.porRuta.length ? `<div class="cab"><h3>Rutas</h3><span>${inf.porRuta.length}</span></div>${lista("rutas", inf.porRuta.map(fila), { tocar: true, limite: 20 })}` : ""}`;
}

function vistaProductos(inf) {
  const conGrupo = inf.porGrupoArt.some((g) => g.nombre !== "(sin grupo)");
  const vista = conGrupo ? st.prodVista : 0;
  const unidades = (n) => `${entero.format(n)} ${Math.abs(n) === 1 ? "unidad" : "unidades"}`;
  const cuerpo = vista === 0
    ? lista("articulos", inf.articulos.map((a) => ({ nombre: nombreBonito(a.nombre), total: a.total, sub: unidades(a.cantidad) })), { limite: 15 })
    : lista("gruposArt", inf.porGrupoArt.map((g) => ({ nombre: nombreBonito(g.nombre), total: g.total, sub: unidades(g.cantidad) })), { limite: 15 });
  return `<h1 class="titg">Productos</h1>${selectorPeriodo()}
  ${conGrupo ? segc([["0", "Más vendidos"], ["1", "Por grupo"]], String(vista), "prod") : `<div class="cab"><h3>Más vendidos</h3></div>`}
  ${cuerpo}`;
}

function vistaPlata(inf) {
  const r = inf.resumen;
  const grupos = inf.porGrupoPago.filter((g) => g.total > 0);
  const totalG = grupos.reduce((a, g) => a + g.total, 0);
  const rec = r.recaudos;
  return `<h1 class="titg">Plata</h1>${selectorPeriodo()}
  <div class="card">
    <div class="et">Plata recibida</div>
    <div class="num">${peso(r.ingresos)}</div>
    <div class="et">Contado ${corto(r.ingresosVentas)} + recaudos ${corto(rec.efectivo + rec.bancos)}</div>
    ${totalG > 0 ? `<div class="seg" role="img" aria-label="Reparto por forma de pago">${grupos.map((g) => `<i style="flex:${g.total / totalG};background:var(${colorGrupo(g.grupo)})"></i>`).join("")}</div>` : ""}
  </div>
  <div class="cab"><h3>Cómo pagaron</h3></div>
  <div class="grupo">${grupos.length ? grupos.map((g) => `<div class="it"><span class="punto"><i style="background:var(${colorGrupo(g.grupo)})"></i>${esc(g.grupo)}</span><span class="v">${corto(g.total)} · ${pct(g.total / totalG)}</span></div>`).join("") : `<div class="it"><span class="et">Sin pagos en este periodo</span></div>`}</div>
  ${rec.documentos ? `<div class="cab"><h3>Recaudos</h3><span>${entero.format(rec.documentos)} ${rec.documentos === 1 ? "recibo" : "recibos"}</span></div>
  <div class="grupo">
    ${rec.cartera ? `<div class="it"><span>Abonos a cartera</span><span class="v">${corto(rec.cartera)}</span></div>` : ""}
    ${rec.anticipo ? `<div class="it"><span>Anticipos</span><span class="v">${corto(rec.anticipo)}</span></div>` : ""}
    ${rec.otros ? `<div class="it"><span>Otros</span><span class="v">${corto(rec.otros)}</span></div>` : ""}
    <div class="it"><b>Total recaudado</b><span class="v">${corto(rec.total)}</span></div>
  </div>` : ""}
  <div class="cab"><h3>Formas de pago</h3></div>
  ${lista("formas", inf.porFormaPago.filter((f) => f.total !== 0).map((f) => ({ nombre: nombreBonito(f.nombre), total: f.total, sub: f.grupo })))}`;
}

const VISTAS = { hoy: vistaHoy, puntos: vistaPuntos, productos: vistaProductos, plata: vistaPlata };

function vacio(titulo, texto, boton) {
  return `<div class="vacio"><b>${esc(titulo)}</b>${esc(texto)}${boton ? `<br><button data-reintentar>${esc(boton)}</button>` : ""}</div>`;
}

function pintar() {
  const cuerpo = $("#cuerpo");
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", b.dataset.tab === st.tab);
  if (st.error && !st.informe) {
    cuerpo.innerHTML = vacio("No se pudo conectar", "Revisa que el computador del programa de informes esté prendido y en la misma red.", "Reintentar");
    return;
  }
  if (!st.estado) { cuerpo.innerHTML = `<div class="titg">&nbsp;</div><div class="esqueleto"></div><div class="esqueleto"></div>`; return; }
  if (!st.ancla) { cuerpo.innerHTML = vacio("Todavía no hay ventas", "Cuando Gestion4 envíe los primeros documentos aparecen aquí."); return; }
  if (!st.informe) { cuerpo.innerHTML = `<h1 class="titg">${TABS.find((t) => t[0] === st.tab)[1]}</h1>${selectorPeriodo()}<div class="esqueleto"></div><div class="esqueleto"></div>`; return; }
  const y = window.scrollY;
  cuerpo.innerHTML = VISTAS[st.tab](st.informe);
  window.scrollTo(0, y);
}

// ---------- Hoja de detalle ----------
function abrirDetalle(codigo) {
  const inf = st.informe;
  const p = [...inf.porPunto, ...inf.porRuta].find((x) => String(x.codigo) === codigo);
  if (!p) return;
  const r = inf.resumen;
  const ticket = p.facturas ? peso(Math.round(p.total / p.facturas)) : "—";
  const delTotal = r.totalFacturado > 0 ? pct(Math.max(0, p.total) / r.totalFacturado) : "—";
  const hoja = $("#hoja");
  hoja.innerHTML = `<div class="asa"></div>
    <div class="hcab"><h4>${esc(nombreCorto(p.nombre))}</h4><button class="listo" data-cerrar>Listo</button></div>
    <div class="card">
      <div class="et">Vendió · ${esc(periodoCorto())}</div>
      <div class="num">${peso(p.total)}</div>
      <div class="fila3">
        <div><span class="et">Facturas</span><b>${entero.format(p.facturas)}</b></div>
        <div><span class="et">Ticket</span><b>${ticket}</b></div>
        <div><span class="et">Del total</span><b>${delTotal}</b></div>
      </div>
    </div>
    <div class="cab"><h3>Por hora</h3></div>
    <div class="card">${barrasHora(p.horas)}</div>`;
  hoja.hidden = false;
  hoja.scrollTop = 0;
  requestAnimationFrame(() => { hoja.classList.add("abierta"); $("#velo").classList.add("on"); });
  hoja.querySelector("[data-cerrar]").focus({ preventScroll: true });
}

function cerrarDetalle() {
  const hoja = $("#hoja");
  hoja.style.transform = "";
  hoja.classList.remove("abierta");
  $("#velo").classList.remove("on");
  setTimeout(() => { if (!hoja.classList.contains("abierta")) hoja.hidden = true; }, 450);
}

// Arrastrar la hoja hacia abajo para cerrarla.
{
  const hoja = $("#hoja");
  let inicio = null, dy = 0;
  hoja.addEventListener("touchstart", (e) => { if (hoja.scrollTop <= 0) { inicio = e.touches[0].clientY; dy = 0; } }, { passive: true });
  hoja.addEventListener("touchmove", (e) => {
    if (inicio === null) return;
    dy = Math.max(0, e.touches[0].clientY - inicio);
    if (dy > 0) { hoja.classList.add("arrastrando"); hoja.style.transform = `translateY(${dy}px)`; }
  }, { passive: true });
  hoja.addEventListener("touchend", () => {
    if (inicio === null) return;
    hoja.classList.remove("arrastrando");
    if (dy > 90) cerrarDetalle(); else hoja.style.transform = "";
    inicio = null;
  });
}

// ---------- Eventos ----------
$(".tabs").innerHTML = TABS.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${k === st.tab}">${ICONOS[k]}${n}</button>`).join("");

document.addEventListener("click", (e) => {
  const el = (s) => e.target.closest(s);
  let b;
  if ((b = el("[data-tab]"))) {
    if (b.dataset.tab === st.tab) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    st.tab = b.dataset.tab; localStorageSet("tab", st.tab);
    pintar(); window.scrollTo(0, 0); return;
  }
  if ((b = el("[data-periodo]"))) {
    if (b.dataset.periodo === st.periodo) return;
    st.periodo = b.dataset.periodo; cargarInforme(); return;
  }
  if ((b = el("[data-mover]"))) { moverPeriodo(Number(b.dataset.mover)); return; }
  if ((b = el("[data-prod]"))) { st.prodVista = Number(b.dataset.prod); pintar(); return; }
  if ((b = el("[data-vermas]"))) { const id = b.dataset.vermas; st.verMas.has(id) ? st.verMas.delete(id) : st.verMas.add(id); pintar(); return; }
  if ((b = el("[data-detalle]"))) { abrirDetalle(b.dataset.detalle); return; }
  if (el("[data-cerrar]") || e.target.id === "velo") { cerrarDetalle(); return; }
  if (el("[data-reintentar]")) { st.error = null; st.estado = null; pintar(); iniciar(); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#hoja").classList.contains("abierta")) cerrarDetalle(); });
document.addEventListener("visibilitychange", refrescar);
setInterval(refrescar, 120000);

pintar();
iniciar();
