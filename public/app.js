"use strict";

// ---------- Utilidades ----------
const $ = (s) => document.querySelector(s);
const form = $("#filtros");
const NS = "http://www.w3.org/2000/svg";

const pesos = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const entero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const compactoFmt = new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 });
const moneda = (v) => pesos.format(v);
const compacto = (v) => (v < 0 ? "-$ " : "$ ") + compactoFmt.format(Math.abs(v));
const porcentaje = (v) => `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: v < 0.1 ? 1 : 0 }).format(v * 100)} %`;
const fechaCorta = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short" });
const fechaLarga = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fechaEje = (iso) => `${Number(iso.slice(8))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

// Crea elementos con texto seguro (los nombres vienen de los datos).
function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") Object.assign(el.style, v);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const hijo of hijos.flat()) if (hijo !== null && hijo !== undefined && hijo !== false) el.append(hijo instanceof Node ? hijo : String(hijo));
  return el;
}
function s(tag, attrs = {}) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}
function sumarDias(fecha, dias) {
  const d = new Date(fecha + "T00:00:00");
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const diasEntre = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000);

async function pedir(url) {
  const r = await fetch(url);
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

function parametros(sobre = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of new FormData(form)) if (v) p.set(k, v);
  for (const [k, v] of Object.entries(sobre)) v ? p.set(k, v) : p.delete(k);
  return p;
}

function descargarCsv(nombreArchivo, columnas, filas) {
  const celda = (v) => {
    if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
    const t = String(v ?? "");
    return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lineas = [columnas.map((c) => celda(c[1])).join(";"), ...filas.map((f) => columnas.map((c) => celda(f[c[0]])).join(";"))];
  const a = h("a", { href: URL.createObjectURL(new Blob(["﻿" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" })), download: nombreArchivo });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Tooltip ----------
const tip = $("#tooltip");
function mostrarTip(evento, valor, lineas) {
  tip.replaceChildren(h("div", { class: "t-valor" }, valor), ...lineas.map((l) => h("div", { class: "t-linea" }, l)));
  tip.hidden = false;
  const r = evento.currentTarget?.getBoundingClientRect?.() ?? { left: evento.clientX, top: evento.clientY, width: 0 };
  const x = evento.clientX ?? r.left + r.width / 2;
  const y = evento.clientY ?? r.top;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(8, x - width / 2), innerWidth - width - 8)}px`;
  tip.style.top = `${y - height - 12 < 8 ? y + 16 : y - height - 12}px`;
}
const ocultarTip = () => { tip.hidden = true; };
addEventListener("scroll", ocultarTip, { passive: true });

// ---------- Estado ----------
let estado = null;
let datos = null; // { informe, previo, facturas, rangoPrevio }

// ---------- Gráfico de columnas (SVG) ----------
function ticksBonitos(max) {
  const bruto = max / 4;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= bruto);
  const ticks = [];
  for (let t = 0; t < max + paso * 0.999; t += paso) ticks.push(t);
  return ticks;
}

function columnas(cont, puntos, { titulo, destacarMax = true, rotuloCada } = {}) {
  cont.replaceChildren();
  const max = Math.max(0, ...puntos.map((p) => p.valor));
  if (!max) { cont.append(h("p", { class: "vacio" }, "Sin ventas en este rango.")); return; }
  const ancho = Math.max(280, cont.clientWidth);
  const alto = 220;
  const m = { t: 24, r: 8, b: 26, l: 52 };
  const ticks = ticksBonitos(max);
  const tope = ticks.at(-1);
  const altoUtil = alto - m.t - m.b;
  const yDe = (v) => m.t + (1 - Math.max(0, v) / tope) * altoUtil;
  const svg = s("svg", { viewBox: `0 0 ${ancho} ${alto}`, role: "img", "aria-label": titulo });

  for (const t of ticks) {
    const y = yDe(t);
    svg.append(s("line", { x1: m.l, x2: ancho - m.r, y1: y, y2: y, class: t === 0 ? "linea-base" : "rejilla" }));
    const txt = s("text", { x: m.l - 8, y: y + 4, "text-anchor": "end", class: "tick" });
    txt.textContent = t === 0 ? "0" : compacto(t);
    svg.append(txt);
  }

  const banda = (ancho - m.l - m.r) / puntos.length;
  const bw = Math.max(2, Math.min(24, banda * 0.72));
  const cada = rotuloCada ?? Math.max(1, Math.ceil(puntos.length / Math.floor((ancho - m.l - m.r) / 52)));
  const iMax = puntos.reduce((im, p, i) => (p.valor > puntos[im].valor ? i : im), 0);
  const base = yDe(0);

  puntos.forEach((p, i) => {
    const x = m.l + i * banda + (banda - bw) / 2;
    const y = yDe(p.valor);
    const alt = base - y;
    const r = Math.min(4, alt / 2, bw / 2);
    // Esquinas redondeadas solo arriba; cuadrada sobre la línea base.
    const camino = alt > 0
      ? `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${base} Z`
      : `M${x},${base} h${bw}`;
    const zona = s("rect", { x: m.l + i * banda, y: m.t, width: banda, height: altoUtil, class: "zona", tabindex: 0, "aria-label": `${p.titulo}: ${moneda(p.valor)}` });
    const barra = s("path", { d: camino, class: "barra" + (p.tenue ? " tenue" : "") });
    const enfocar = (e) => { barra.classList.add("activa"); mostrarTip(e, moneda(p.valor), p.lineas ?? [p.titulo]); };
    const salir = () => { barra.classList.remove("activa"); ocultarTip(); };
    zona.addEventListener("pointermove", enfocar);
    zona.addEventListener("pointerleave", salir);
    zona.addEventListener("focus", (e) => { const r2 = zona.getBoundingClientRect(); enfocar({ currentTarget: zona, clientX: r2.left + r2.width / 2, clientY: r2.top + 40 }); });
    zona.addEventListener("blur", salir);
    svg.append(barra, zona);
    if (i % cada === 0) {
      const t = s("text", { x: m.l + i * banda + banda / 2, y: alto - 6, "text-anchor": "middle", class: "tick" });
      t.textContent = p.rotulo;
      svg.append(t);
    }
  });

  if (destacarMax) {
    const p = puntos[iMax];
    const t = s("text", { x: Math.min(ancho - m.r, Math.max(m.l, m.l + iMax * banda + banda / 2)), y: yDe(p.valor) - 8, "text-anchor": "middle", class: "rotulo-valor" });
    t.textContent = compacto(p.valor);
    svg.append(t);
  }
  cont.append(svg);
}

// ---------- Secciones ----------
function textoRango(desde, hasta) {
  if (!desde) return "Todo el periodo";
  if (desde === hasta) return fechaLarga(desde);
  return `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)} de ${hasta.slice(0, 4)}`;
}

function pintarRango() {
  const p = parametros();
  const partes = [textoRango(p.get("desde"), p.get("hasta"))];
  const hd = p.get("horaDesde") || "00:00";
  const hh = p.get("horaHasta") || "23:59";
  partes.push(hd === "00:00" && hh === "23:59" ? "todo el día" : `de ${hd} a ${hh}`);
  for (const [campo, nombre] of [["bodega", "punto"], ["vendedor", "vendedor"], ["grupo", "pago"], ["fpago", "forma de pago"], ["linea", "línea"]]) {
    const sel = form.elements[campo];
    if (sel.value) partes.push(`${nombre}: ${sel.selectedOptions[0].textContent}`);
  }
  $("#rango-texto").textContent = partes.join(" · ");
}

function nodoDelta(actual, antes, subirEsBueno, etiqueta) {
  if (antes === null || antes === undefined || !datos.rangoPrevio || datos.previoVacio) return null;
  if (!antes) return h("span", {}, `sin ventas en ${etiqueta}`);
  const cambio = (actual - antes) / Math.abs(antes);
  const sube = cambio >= 0;
  const bueno = sube === subirEsBueno;
  const p = h("span", { class: "delta " + (Math.abs(cambio) < 0.005 ? "" : bueno ? "bueno" : "malo") },
    h("span", { class: "flecha", "aria-hidden": "true" }, Math.abs(cambio) < 0.005 ? "＝" : sube ? "▲" : "▼"),
    h("span", { class: "flecha" }, porcentaje(Math.abs(cambio))),
    h("span", {}, `vs. ${etiqueta}`));
  return p;
}

function pintarHero(r, previo) {
  $("#hero-valor").textContent = moneda(r.totalFacturado);
  $("#hero-desglose").textContent = r.devoluciones
    ? `Ventas ${moneda(r.totalFacturado + r.devoluciones)} − devoluciones ${moneda(r.devoluciones)}`
    : "Sin devoluciones en este rango";
  const d = $("#hero-delta");
  d.replaceChildren();
  const etiqueta = datos.rangoPrevio ? textoRango(datos.rangoPrevio.desde, datos.rangoPrevio.hasta).replace(/^Del /, "").toLowerCase() : "";
  const n = previo ? nodoDelta(r.totalFacturado, previo.totalFacturado, true, etiqueta) : null;
  if (n) {
    d.className = n.className;
    d.replaceChildren(...n.childNodes);
  } else {
    d.className = "delta";
    d.textContent = `${entero.format(r.facturas)} facturas de venta`;
  }
}

function pintarKpis(r, previo) {
  const etiqueta = "periodo anterior";
  const kpi = (titulo, valor, nota, actual, antes, subirEsBueno = true) =>
    h("div", { class: "kpi" },
      h("span", { class: "etiqueta" }, titulo),
      h("span", { class: "kpi-valor" }, valor),
      nodoDelta(actual, antes, subirEsBueno, etiqueta) ?? h("span", { class: "kpi-nota" }, nota));
  const recibido = r.recaudos.total
    ? `Contado ${compacto(r.ingresosVentas)} + recaudos ${compacto(r.recaudos.efectivo + r.recaudos.bancos)}`
    : "Efectivo + bancos, menos lo devuelto";
  $("#kpis").replaceChildren(
    kpi("Plata recibida", moneda(r.ingresos), recibido, r.ingresos, previo?.ingresos),
    kpi("Vendido a crédito", moneda(r.credito), "Por cobrar", r.credito, previo?.credito),
    kpi("Facturas", entero.format(r.facturas), "Sin contar devoluciones", r.facturas, previo?.facturas),
    kpi("Ticket promedio", moneda(r.ticketPromedio), "Venta promedio por factura", r.ticketPromedio, previo?.ticketPromedio),
    kpi("Devoluciones", moneda(r.devoluciones), `${entero.format(r.documentosDevolucion)} documentos`, r.devoluciones, previo?.devoluciones, false),
    // El margen solo se puede calcular sobre lo vendido que trae costo.
    r.margen !== null && r.ventaNeta > 0
      ? kpi("Margen aproximado", porcentaje(r.margen), `Sobre el ${porcentaje(r.ventasConCosto / r.ventaNeta)} de las ventas (las que tienen costo)`)
      : null,
  );
}

const COLOR_GRUPO = {
  "Efectivo": ["var(--serie-1)", false],
  "Bancos y electrónicos": ["var(--serie-2)", false],
  "Crédito": ["var(--serie-3)", false],
  "Anticipos": ["var(--serie-4)", true],
  "Sin clasificar": ["var(--neutro-dato)", true],
};
const ORDEN_GRUPOS = Object.keys(COLOR_GRUPO);

// Barra partida en bloques con su leyenda. partes: [{ nombre, total, color, oscuro, tip: [], pie }]
function barraSegmentada(cont, partes) {
  const total = partes.reduce((a, x) => a + x.total, 0);
  const barra = h("div", { class: "segmentos", role: "img", "aria-label": partes.map((x) => `${x.nombre} ${porcentaje(x.total / total)}`).join(", ") });
  const leyenda = h("ul", { class: "leyenda-pagos" });
  for (const x of partes) {
    const parte = x.total / total;
    const seg = h("div", { class: "segmento" + (x.oscuro ? " oscuro-texto" : ""), style: { flexGrow: String(parte), flexBasis: "0", background: x.color } });
    // El porcentaje solo se escribe si cabe en el bloque.
    requestAnimationFrame(() => { if (seg.clientWidth > 52) seg.textContent = porcentaje(parte); });
    seg.addEventListener("pointermove", (e) => mostrarTip(e, moneda(x.total), [`${x.nombre} · ${porcentaje(parte)}`, ...x.tip]));
    seg.addEventListener("pointerleave", ocultarTip);
    barra.append(seg);
    leyenda.append(h("li", {},
      h("span", { class: "muestra", style: { background: x.color } }),
      h("span", {}, x.nombre),
      h("span", { class: "monto" }, moneda(x.total)),
      h("span", { class: "pie" }, [porcentaje(parte), x.pie].filter(Boolean).join(" · "))));
  }
  cont.append(barra, leyenda);
}

function pintarPagos(informe) {
  const cont = $("#pagos");
  cont.replaceChildren();
  const grupos = ORDEN_GRUPOS.map((g) => informe.porGrupoPago.find((x) => x.grupo === g)).filter((g) => g && g.total > 0);
  if (!grupos.length) { cont.append(h("p", { class: "vacio" }, "Sin pagos en este rango.")); return; }
  barraSegmentada(cont, grupos.map((g) => {
    const principales = informe.porFormaPago.filter((f) => f.grupo === g.grupo).slice(0, 3).map((f) => `${f.nombre} ${compacto(f.total)}`);
    const [color, oscuro] = COLOR_GRUPO[g.grupo];
    return { nombre: g.grupo, total: g.total, color, oscuro, tip: [`${entero.format(g.facturas)} facturas`, ...principales], pie: principales.join(" · ") };
  }));
}

function pintarRecaudos(informe) {
  const cont = $("#recaudos");
  cont.replaceChildren();
  const r = informe.resumen.recaudos;
  if (!r.total) {
    cont.append(h("p", { class: "vacio" }, estado.api && !estado.api.recaudos
      ? "Gestion4 todavía no manda recaudos (en el scheduler: m.sendrecaudos = .t.)."
      : "Sin recaudos en este rango."));
    return;
  }
  const medios = [["efectivo", r.efectivo], ["bancos", r.bancos], ["otros medios", r.otrosMedios]].filter(([, v]) => v);
  cont.append(h("p", { class: "resumen-recaudos" },
    h("strong", {}, moneda(r.total)),
    ` en ${entero.format(r.documentos)} ${r.documentos === 1 ? "recibo" : "recibos"} · `,
    medios.map(([n, v]) => `${n} ${compacto(v)}`).join(" · ")));
  const formas = informe.porFormaRecaudo.slice(0, 3).map((f) => `${f.nombre} ${compacto(f.total)}`);
  barraSegmentada(cont, [
    { nombre: "Abonos a cartera", total: r.cartera, color: "var(--serie-1)", tip: ["Pagos de facturas a crédito"] },
    { nombre: "Anticipos", total: r.anticipo, color: "var(--serie-4)", oscuro: true, tip: ["Plata recibida antes de facturar"] },
    { nombre: "Otros conceptos", total: r.otros, color: "var(--neutro-dato)", oscuro: true, tip: [] },
  ].filter((x) => x.total > 0).map((x) => ({ ...x, tip: [...x.tip, ...formas] })));
}

function pintarGraficos(informe) {
  columnas($("#grafico-hora"), informe.porHora.map((x) => ({
    valor: x.total,
    rotulo: `${x.hora}h`,
    titulo: `${String(x.hora).padStart(2, "0")}:00 a ${String(x.hora).padStart(2, "0")}:59`,
    lineas: [`${String(x.hora).padStart(2, "0")}:00 a ${String(x.hora).padStart(2, "0")}:59`, `${entero.format(x.facturas)} facturas`],
  })), { titulo: "Ventas por hora", rotuloCada: innerWidth < 600 ? 3 : 1 });

  // Días: se completan los días sin ventas para que el eje no mienta.
  const porFecha = new Map(informe.porDia.map((d) => [d.fecha, d]));
  const p = parametros();
  const desde = p.get("desde") || informe.porDia[0]?.fecha;
  const hasta = p.get("hasta") || informe.porDia.at(-1)?.fecha;
  const dias = [];
  if (desde && hasta && diasEntre(desde, hasta) <= 400) for (let f = desde; f <= hasta; f = sumarDias(f, 1)) dias.push(porFecha.get(f) ?? { fecha: f, total: 0, facturas: 0 });
  columnas($("#grafico-dia"), dias.map((d) => ({
    valor: d.total,
    rotulo: fechaEje(d.fecha),
    titulo: fechaLarga(d.fecha),
    lineas: [fechaLarga(d.fecha), `${entero.format(d.facturas)} facturas`],
  })), { titulo: "Ventas por día" });

  // Día de la semana: promedio por día (contando también los días en cero).
  const semana = [1, 2, 3, 4, 5, 6, 0].map((n) => ({ n, total: 0, dias: 0 }));
  for (const d of dias) {
    const w = semana.find((x) => x.n === new Date(d.fecha + "T00:00:00").getDay());
    w.total += d.total;
    w.dias++;
  }
  const contSemana = $("#grafico-semana");
  if (dias.length < 7) {
    contSemana.replaceChildren(h("p", { class: "vacio" }, "Elige al menos 7 días para comparar los días de la semana."));
  } else {
    columnas(contSemana, semana.map((w) => ({
      valor: w.dias ? w.total / w.dias : 0,
      rotulo: DIAS[w.n].slice(0, 3),
      titulo: DIAS[w.n],
      lineas: [`${DIAS[w.n]}: promedio por día`, `${w.dias} ${w.dias === 1 ? "día" : "días"} en el rango`],
    })), { titulo: "Promedio por día de la semana" });
  }
  return { dias, semana };
}

function pintarClaves(informe, { dias, semana }) {
  const r = informe.resumen;
  const lista = $("#claves");
  lista.replaceChildren();
  const item = (...partes) => lista.append(h("li", {}, h("span", {}, ...partes)));
  if (!r.facturas && !r.devoluciones) { item("No hay ventas con estos filtros."); return; }
  const totalHoras = informe.porHora.reduce((a, x) => a + Math.max(0, x.total), 0);
  const pico = informe.porHora.reduce((a, x) => (x.total > a.total ? x : a), informe.porHora[0]);
  if (pico.total > 0) item("La hora más fuerte es de ", h("strong", {}, `${pico.hora}:00 a ${pico.hora}:59`), `, con el ${porcentaje(pico.total / totalHoras)} de lo vendido.`);
  const conVenta = dias.filter((d) => d.total > 0);
  if (conVenta.length > 1) {
    const mejor = conVenta.reduce((a, d) => (d.total > a.total ? d : a));
    item("El mejor día fue el ", h("strong", {}, fechaLarga(mejor.fecha)), ` con ${compacto(mejor.total)}.`);
  }
  if (dias.length >= 14) {
    const w = semana.filter((x) => x.dias).reduce((a, x) => (x.total / x.dias > a.total / a.dias ? x : a));
    item("En promedio se vende más los ", h("strong", {}, DIAS[w.n].toLowerCase() + (w.n === 6 || w.n === 0 ? "s" : "")), ".");
  }
  const pagado = r.ingresos + r.credito + r.anticipos + r.sinClasificar;
  if (pagado > 0) item(h("strong", {}, porcentaje(r.ingresos / pagado)), " se recibió de una vez (efectivo o bancos) y ", h("strong", {}, porcentaje(r.credito / pagado)), " quedó a crédito.");
  const v = informe.porVendedor[0];
  if (v && informe.porVendedor.length > 1) item(h("strong", {}, v.nombre), ` es quien más vende: ${porcentaje(v.total / r.totalFacturado)} del total.`);
  const a = informe.articulos[0];
  if (a) item("El producto que más vende es ", h("strong", {}, a.nombre), ` (${compacto(a.total)}).`);
  const punto = informe.porPunto[0];
  if (punto && informe.porPunto.length > 1) item("El punto que más vende es ", h("strong", {}, punto.nombre), ` (${porcentaje(punto.total / r.totalFacturado)} del total).`);
  if (r.devoluciones > 0) item(`Las devoluciones son el ${porcentaje(r.devoluciones / (r.totalFacturado + r.devoluciones))} de lo facturado.`);
  if (r.recaudos.cartera > 0) item("Entraron ", h("strong", {}, compacto(r.recaudos.cartera)), " por abonos a cartera.");
}

const conMargen = (texto, f) => (f.margen === null || f.margen === undefined ? texto : `${texto} · margen ${porcentaje(f.margen)}`);
// Tarjetas que se ocultan cuando no dicen nada con los datos que hay.
const OCULTAR = {
  porLinea: (filas) => filas.every((f) => f.nombre === "(sin línea)"),
  porGrupoArt: (filas) => filas.every((f) => f.nombre === "(sin grupo)"),
  porRuta: (filas) => !filas.length,
  porMotivo: (filas) => !filas.length,
};

const RANKINGS = {
  porVendedor: { titulo: "Vendedores", detalle: (f) => `${entero.format(f.facturas)} fact.`, columnas: [["nombre", "Vendedor"], ["facturas", "Facturas"], ["total", "Total"]] },
  articulos: { titulo: "Productos que más se venden", detalle: (f) => conMargen(`${decimal.format(f.cantidad)} und.`, f), columnas: [["referencia", "Ref."], ["nombre", "Artículo"], ["cantidad", "Cantidad"], ["total", "Total"], ["margen", "Margen aprox."]] },
  clientes: { titulo: "Clientes que más compran", detalle: (f) => `${entero.format(f.facturas)} fact.`, columnas: [["nombre", "Cliente"], ["nit", "NIT/CC"], ["facturas", "Facturas"], ["total", "Total"]] },
  porTipo: { titulo: "Por tipo de documento", nombre: (f) => f.tipo, detalle: (f) => (f.total < 0 && !f.facturas ? "devoluciones" : `${entero.format(f.facturas)} fact.`), columnas: [["tipo", "Tipo"], ["facturas", "Facturas"], ["total", "Total"]] },
  porPunto: { titulo: "Puntos de venta", detalle: (f) => `${entero.format(f.facturas)} fact.`, columnas: [["codigo", "Código"], ["nombre", "Punto"], ["facturas", "Facturas"], ["total", "Total"]] },
  porRuta: { titulo: "Rutas", detalle: (f) => `${entero.format(f.facturas)} fact.`, columnas: [["codigo", "Código"], ["nombre", "Ruta"], ["facturas", "Facturas"], ["total", "Total"]] },
  porGrupoArt: { titulo: "Por grupo de producto", detalle: (f) => conMargen(`${decimal.format(f.cantidad)} und.`, f), columnas: [["nombre", "Grupo"], ["cantidad", "Cantidad"], ["total", "Total"], ["margen", "Margen aprox."]] },
  porMotivo: { titulo: "Motivos de devolución", detalle: (f) => `${decimal.format(Math.abs(f.cantidad))} und.`, columnas: [["nombre", "Motivo"], ["cantidad", "Cantidad"], ["total", "Total"]] },
  porFormaPago: { titulo: "Por forma de pago", nombre: (f) => `${f.nombre}`, detalle: (f) => f.grupo, columnas: [["codigo", "Código"], ["nombre", "Forma de pago"], ["grupo", "Grupo"], ["facturas", "Facturas"], ["total", "Total"]] },
  porLinea: { titulo: "Por línea de producto", detalle: (f) => conMargen(`${decimal.format(f.cantidad)} und.`, f), columnas: [["nombre", "Línea"], ["cantidad", "Cantidad"], ["total", "Total"], ["margen", "Margen aprox."]] },
};
const expandidos = new Set();

function pintarRanking(seccion, clave, filas) {
  const def = RANKINGS[clave];
  const visibles = expandidos.has(clave) ? filas : filas.slice(0, 8);
  const max = Math.max(1, ...filas.map((f) => Math.abs(f.total)));
  const lista = h("ol", { class: "ranking" });
  for (const f of visibles) {
    const nombre = def.nombre ? def.nombre(f) : f.nombre || "(sin nombre)";
    lista.append(h("li", {},
      h("span", { class: "nombre", title: nombre }, nombre, h("span", { class: "detalle" }, def.detalle(f))),
      h("span", { class: "valor" }, compacto(f.total)),
      h("span", { class: "pista" + (f.total < 0 ? " negativa" : ""), "aria-hidden": "true" }, h("span", { style: { width: `${(Math.abs(f.total) / max) * 100}%` } }))));
  }
  seccion.replaceChildren(
    h("div", { class: "tarjeta-cabeza" }, h("h2", {}, def.titulo), h("span", { class: "secundario" }, filas.length ? `${filas.length}${filas.length >= 100 ? "+" : ""} en total` : "")),
    filas.length ? lista : h("p", { class: "vacio" }, "Sin datos en este rango."),
    filas.length ? h("div", { class: "pie-ranking" },
      filas.length > 8 ? h("button", { type: "button", class: "boton-texto", onclick: () => { expandidos.has(clave) ? expandidos.delete(clave) : expandidos.add(clave); pintarRanking(seccion, clave, filas); } }, expandidos.has(clave) ? "Ver menos" : `Ver los ${filas.length}`) : h("span"),
      h("button", { type: "button", class: "boton-texto", onclick: () => descargarCsv(`${clave}_${parametros().get("desde") ?? ""}_${parametros().get("hasta") ?? ""}.csv`, def.columnas, filas) }, "Exportar a Excel")) : null,
  );
}

function pintarFacturas({ total, facturas }) {
  $("#conteo-facturas").textContent = total > facturas.length ? `(${entero.format(total)}; se ven las ${entero.format(facturas.length)} más recientes)` : `(${entero.format(total)})`;
  const tabla = $("#tabla-facturas");
  const cab = ["Documento", "Fecha", "Hora", "Cliente", "Vendedor", "Forma de pago", "Total"];
  tabla.replaceChildren(
    h("thead", {}, h("tr", {}, cab.map((c, i) => h("th", { class: i === cab.length - 1 ? "num" : "" }, c)))),
    h("tbody", {}, facturas.length
      ? facturas.map((f) => h("tr", {},
        h("td", {}, `${f.tipo} ${f.numero}${f.movimiento === "Devolución" ? " (devolución)" : ""}`),
        h("td", {}, f.fecha), h("td", {}, f.hora), h("td", {}, f.cliente), h("td", {}, f.vendedor), h("td", {}, f.formaPago),
        h("td", { class: "num" + (f.total < 0 ? " negativo" : "") }, moneda(f.total))))
      : h("tr", {}, h("td", { colspan: cab.length, class: "vacio" }, "Sin facturas en este rango."))));
  $("#exportar-facturas").href = `/api/facturas?${parametros({ formato: "csv" })}`;
}

function pintarArchivos() {
  const tipos = { ventas: "CSV de ventas", formasPago: "Formas de pago", desconocido: "No se usa", error: "Error al leer" };
  const filas = estado.archivos.map((a) => h("tr", {},
    h("td", {}, a.nombre), h("td", {}, (tipos[a.tipo] ?? a.tipo) + (a.error ? ` — ${a.error}` : "")),
    h("td", { class: "num" }, a.tipo === "desconocido" ? "" : entero.format(a.filas)),
    h("td", {}, a.modificado ? new Date(a.modificado).toLocaleString("es-CO") : "")));
  if (estado.api) {
    const cuando = estado.api.ultimaRecepcion ? new Date(estado.api.ultimaRecepcion).toLocaleString("es-CO") : "—";
    filas.unshift(
      h("tr", {}, h("td", {}, "Gestion4 (API)"), h("td", {}, "Facturas y devoluciones"), h("td", { class: "num" }, entero.format(estado.api.documentos)), h("td", {}, cuando)),
      h("tr", {}, h("td", {}, "Gestion4 (API)"), h("td", {}, "Recibos de caja"), h("td", { class: "num" }, entero.format(estado.api.recaudos ?? 0)), h("td", {}, cuando)));
  }
  $("#tabla-archivos").replaceChildren(
    h("thead", {}, h("tr", {}, h("th", {}, "Origen"), h("th", {}, "Tipo"), h("th", { class: "num" }, "Registros"), h("th", {}, "Actualizado"))),
    h("tbody", {}, filas));
}

function mostrarAviso(texto) {
  const aviso = $("#aviso");
  aviso.hidden = !texto;
  aviso.textContent = texto || "";
}

// ---------- Carga ----------
function llenarSelect(nombre, opciones) {
  const sel = form.elements[nombre];
  const actual = sel.value;
  sel.length = 1;
  for (const [valor, texto] of opciones) sel.add(new Option(texto, valor));
  sel.value = actual;
}

async function cargarEstado() {
  estado = await pedir("/api/estado");
  llenarSelect("bodega", estado.bodegas.map((b) => [b.codigo, b.nombre === b.codigo ? b.codigo : `${b.nombre} (${b.codigo})`]));
  llenarSelect("vendedor", estado.vendedores.map((v) => [v, v]));
  llenarSelect("grupo", estado.grupos.map((g) => [g, g]));
  llenarSelect("fpago", estado.formasPago.map((f) => [f.codigo, `${f.nombre} (${f.codigo})`]));
  llenarSelect("linea", estado.lineas.map((l) => [l, l]));
  const { desde, hasta } = estado.rango;
  const partes = [estado.filas ? `Datos del ${fechaCorta(desde)} al ${fechaCorta(hasta)} de ${hasta.slice(0, 4)}` : "Sin datos"];
  if (estado.api?.ultimaRecepcion) partes.push(`último envío de Gestion4: ${new Date(estado.api.ultimaRecepcion).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}`);
  $("#estado-datos").textContent = partes.join(" · ");
  const avisos = [];
  if (!estado.filas) avisos.push("Todavía no hay ventas: no llegan archivos CSV ni envíos de Gestion4.");
  if (estado.filas && !estado.tieneFormasPago) avisos.push("Falta formas-pago.csv: no se puede separar efectivo, bancos y crédito.");
  else if (estado.sinClasificar.length) avisos.push(`Hay formas de pago sin clasificar (${estado.sinClasificar.join(", ")}). Agrégalas en formas-pago.csv.`);
  mostrarAviso(avisos.join(" "));
}

// Periodo anterior del mismo largo, para comparar.
function rangoPrevio() {
  const p = parametros();
  const desde = p.get("desde");
  const hasta = p.get("hasta");
  if (!desde || !hasta) return null;
  const largo = diasEntre(desde, hasta) + 1;
  return { desde: sumarDias(desde, -largo), hasta: sumarDias(desde, -1) };
}

let consulta = 0;
async function consultar() {
  const yo = ++consulta;
  const main = $("#contenido");
  main.classList.add("cargando");
  marcarActivos();
  pintarRango();
  try {
    const p = parametros();
    const previo = rangoPrevio();
    const [informe, facturas, infPrevio] = await Promise.all([
      pedir(`/api/informe?${p}`),
      pedir(`/api/facturas?${p}`),
      previo ? pedir(`/api/informe?${parametros(previo)}`) : null,
    ]);
    if (yo !== consulta) return; // llegó una consulta más nueva
    datos = { informe, facturas, rangoPrevio: previo, previoVacio: !infPrevio || (infPrevio.resumen.facturas === 0 && infPrevio.resumen.devoluciones === 0) };
    const prevRes = infPrevio?.resumen ?? null;
    pintarHero(informe.resumen, prevRes);
    pintarKpis(informe.resumen, prevRes);
    pintarPagos(informe);
    pintarRecaudos(informe);
    const serie = pintarGraficos(informe);
    pintarClaves(informe, serie);
    for (const sec of document.querySelectorAll("[data-ranking]")) {
      const filas = informe[sec.dataset.ranking] ?? [];
      sec.hidden = OCULTAR[sec.dataset.ranking]?.(filas) ?? false;
      if (!sec.hidden) pintarRanking(sec, sec.dataset.ranking, filas);
    }
    pintarFacturas(facturas);
    pintarArchivos();
  } catch (e) {
    mostrarAviso(e.message);
  } finally {
    if (yo === consulta) main.classList.remove("cargando");
  }
}

// ---------- Filtros ----------
function aplicarPeriodo(periodo) {
  const { desde, hasta } = estado?.rango ?? {};
  if (!hasta) return;
  const f = form.elements;
  const rangos = {
    ultimo: [hasta, hasta],
    7: [sumarDias(hasta, -6), hasta],
    30: [sumarDias(hasta, -29), hasta],
    mes: [hasta.slice(0, 8) + "01", hasta],
    todo: [desde, hasta],
  };
  [f.desde.value, f.hasta.value] = rangos[periodo];
  consultar();
}

function marcarActivos() {
  const f = form.elements;
  const { desde, hasta } = estado?.rango ?? {};
  const actual = { ultimo: [hasta, hasta], 7: [hasta && sumarDias(hasta, -6), hasta], 30: [hasta && sumarDias(hasta, -29), hasta], mes: [hasta?.slice(0, 8) + "01", hasta], todo: [desde, hasta] };
  let marcado = false;
  for (const b of form.querySelectorAll("[data-periodo]")) {
    const [d, hh] = actual[b.dataset.periodo];
    const si = !marcado && f.desde.value === d && f.hasta.value === hh;
    if (si) marcado = true;
    b.setAttribute("aria-pressed", String(si));
  }
  for (const b of form.querySelectorAll("[data-horario]")) {
    const [d, hh] = b.dataset.horario.split("-");
    b.setAttribute("aria-pressed", String((f.horaDesde.value || "00:00") === d && (f.horaHasta.value || "23:59") === hh));
  }
}

let espera;
form.addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(consultar, 350); });
form.addEventListener("submit", (e) => { e.preventDefault(); consultar(); });
form.addEventListener("click", (e) => {
  const periodo = e.target.closest("[data-periodo]");
  if (periodo) return aplicarPeriodo(periodo.dataset.periodo);
  const horario = e.target.closest("[data-horario]");
  if (horario) {
    [form.elements.horaDesde.value, form.elements.horaHasta.value] = horario.dataset.horario.split("-");
    consultar();
  }
});
$("#mas-filtros").addEventListener("click", (e) => {
  const extra = $("#filtros-extra");
  extra.hidden = !extra.hidden;
  e.currentTarget.setAttribute("aria-expanded", String(!extra.hidden));
});
$("#limpiar").addEventListener("click", () => {
  for (const n of ["bodega", "vendedor", "grupo", "fpago", "linea"]) form.elements[n].value = "";
  consultar();
});
let anchoPrevio = innerWidth;
addEventListener("resize", () => {
  if (Math.abs(innerWidth - anchoPrevio) < 40 || !datos) return;
  anchoPrevio = innerWidth;
  pintarGraficos(datos.informe);
});

(async () => {
  try {
    await cargarEstado();
    if (estado.rango.hasta) aplicarPeriodo(diasEntre(estado.rango.desde, estado.rango.hasta) > 30 ? "30" : "todo");
    else consultar();
  } catch (e) {
    mostrarAviso(e.message);
  }
})();
