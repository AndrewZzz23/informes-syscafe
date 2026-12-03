"use strict";

const $ = (s) => document.querySelector(s);
const form = $("#filtros");
const pesos = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const entero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const compacto = new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let estado = null;
let ultimoInforme = null;

// ---------- Configuración de tablas ----------
const moneda = (v) => pesos.format(v);
const cantidad = (v) => entero.format(v);
const conDecimales = (v) => decimal.format(v);
const TABLAS = {
  porGrupoPago: { titulo: "Ingresos por grupo de pago", columnas: [["grupo", "Grupo"], ["facturas", "Facturas", cantidad], ["total", "Total", moneda]] },
  porFormaPago: { titulo: "Por forma de pago (caja / medio)", columnas: [["codigo", "Código"], ["nombre", "Forma de pago"], ["grupo", "Grupo"], ["facturas", "Facturas", cantidad], ["total", "Total", moneda]] },
  porTipo: { titulo: "Por tipo de documento", columnas: [["tipo", "Tipo"], ["facturas", "Facturas", cantidad], ["total", "Total", moneda]] },
  porBodega: { titulo: "Por bodega / punto de venta", columnas: [["codigo", "Código"], ["nombre", "Bodega"], ["facturas", "Facturas", cantidad], ["total", "Total", moneda]] },
  porVendedor: { titulo: "Por vendedor", columnas: [["nombre", "Vendedor"], ["facturas", "Facturas", cantidad], ["total", "Total", moneda]] },
  porLinea: { titulo: "Por línea de artículo", columnas: [["nombre", "Línea"], ["cantidad", "Cantidad", conDecimales], ["total", "Total", moneda]] },
  articulos: { titulo: "Artículos más vendidos", columnas: [["referencia", "Ref."], ["nombre", "Artículo"], ["cantidad", "Cantidad", conDecimales], ["total", "Total", moneda]] },
  clientes: { titulo: "Clientes que más compran", columnas: [["nombre", "Cliente"], ["nit", "NIT/CC"], ["facturas", "Facturas", cantidad], ["total", "Total", moneda]] },
};

// ---------- Utilidades ----------
function parametros() {
  const p = new URLSearchParams();
  for (const [k, v] of new FormData(form)) if (v) p.set(k, v);
  return p;
}

async function pedir(url) {
  const r = await fetch(url);
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

function sumarDias(fecha, dias) {
  const d = new Date(fecha + "T00:00:00");
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

function llenarSelect(nombre, opciones) {
  const sel = form.elements[nombre];
  const actual = sel.value;
  sel.length = 1;
  for (const [valor, texto] of opciones) sel.add(new Option(texto, valor));
  sel.value = actual;
}

// CSV para Excel en español (";" y coma decimal), generado en el navegador.
function descargarCsv(nombreArchivo, columnas, filas) {
  const celda = (v) => {
    if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
    const s = String(v ?? "");
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [columnas.map((c) => celda(c[1])).join(";")];
  for (const f of filas) lineas.push(columnas.map((c) => celda(f[c[0]])).join(";"));
  const blob = new Blob(["﻿" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombreArchivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function sufijoRango() {
  const p = parametros();
  return `${p.get("desde") || ""}_${p.get("hasta") || ""}`;
}

// ---------- Pintado ----------
function pintarTarjetas(r) {
  const tarjetas = [
    ["Ingresos (efectivo + bancos)", moneda(r.ingresos), `Efectivo ${moneda(r.efectivo)} · Bancos ${moneda(r.bancos)}`, true],
    ["Ventas a crédito", moneda(r.credito), r.anticipos ? `Anticipos ${moneda(r.anticipos)}` : "No es dinero recibido aún"],
    ["Total facturado", moneda(r.totalFacturado), `Incluye impuestos ${moneda(r.impuestos)}`],
    ["Venta neta", moneda(r.ventaNeta), "Sin impuestos, menos devoluciones"],
    ["Facturas", entero.format(r.facturas), `Ticket promedio ${moneda(r.ticketPromedio)}`],
    ["Devoluciones", moneda(r.devoluciones), `${entero.format(r.documentosDevolucion)} documentos`],
  ];
  if (r.sinClasificar) tarjetas.push(["Sin clasificar", moneda(r.sinClasificar), "Formas de pago que no están en formas-pago.csv"]);
  $("#tarjetas").innerHTML = tarjetas
    .map(([etiqueta, valor, detalle, destacada]) => `
      <div class="tarjeta${destacada ? " destacada" : ""}">
        <div class="etiqueta">${esc(etiqueta)}</div>
        <div class="valor">${esc(valor)}</div>
        <div class="detalle">${esc(detalle)}</div>
      </div>`)
    .join("");
}

function pintarGrafico(contenedor, puntos) {
  if (!puntos.length || puntos.every((p) => !p.valor)) {
    contenedor.innerHTML = `<div class="vacio">Sin ventas en el rango.</div>`;
    return;
  }
  const max = Math.max(...puntos.map((p) => p.valor), 1);
  contenedor.innerHTML = puntos
    .map((p) => {
      const alto = Math.max(0, (p.valor / max) * 100);
      return `<div class="columna${p.valor ? "" : " vacia"}" title="${esc(p.titulo)}">
        <div class="valor-barra" style="height:${alto}%"></div>
        <span class="rotulo">${esc(p.rotulo)}</span>
      </div>`;
    })
    .join("");
}

function pintarTabla(seccion, clave, filas) {
  const def = TABLAS[clave];
  const columnas = def.columnas;
  const maxTotal = Math.max(...filas.map((f) => Math.abs(f.total)), 1);
  const cuerpo = filas.length
    ? filas
        .map((f) => `<tr>${columnas
          .map(([campo, , formato], i) => {
            const v = f[campo];
            const esNum = typeof v === "number";
            const barra = campo === "total" ? `<span class="proporcion"><span style="width:${(Math.abs(v) / maxTotal) * 100}%"></span></span>` : "";
            return `<td class="${esNum ? "num" : ""}${esNum && v < 0 ? " negativo" : ""}">${esc(formato ? formato(v) : v)}${barra}</td>`;
          })
          .join("")}</tr>`)
        .join("")
    : `<tr><td colspan="${columnas.length}" class="vacio">Sin datos en el rango.</td></tr>`;
  seccion.innerHTML = `
    <div class="panel-cabeza"><h2>${esc(def.titulo)}</h2><button type="button" data-exportar="${clave}">Exportar a Excel</button></div>
    <div class="tabla-contenedor"><table>
      <thead><tr>${columnas.map(([campo, titulo, formato]) => `<th class="${formato ? "num" : ""}">${esc(titulo)}</th>`).join("")}</tr></thead>
      <tbody>${cuerpo}</tbody>
    </table></div>`;
}

function pintarFacturas({ total, facturas }) {
  $("#conteo-facturas").textContent = total > facturas.length ? `(mostrando ${entero.format(facturas.length)} de ${entero.format(total)})` : `(${entero.format(total)})`;
  const filas = facturas
    .map((f) => `<tr>
      <td>${esc(f.tipo)} ${esc(f.numero)}</td><td>${esc(f.movimiento)}</td><td>${esc(f.fecha)}</td><td>${esc(f.hora)}</td>
      <td>${esc(f.cliente)}</td><td>${esc(f.vendedor)}</td><td>${esc(f.bodega)}</td><td>${esc(f.formaPago)}</td>
      <td class="num">${entero.format(f.items)}</td><td class="num${f.total < 0 ? " negativo" : ""}">${esc(moneda(f.total))}</td>
    </tr>`)
    .join("");
  $("#tabla-facturas").innerHTML = `
    <thead><tr><th>Documento</th><th>Movimiento</th><th>Fecha</th><th>Hora</th><th>Cliente</th><th>Vendedor</th><th>Bodega</th><th>Forma de pago</th><th class="num">Ítems</th><th class="num">Total</th></tr></thead>
    <tbody>${filas || `<tr><td colspan="10" class="vacio">Sin facturas en el rango.</td></tr>`}</tbody>`;
  const p = parametros();
  p.set("formato", "csv");
  $("#exportar-facturas").href = `/api/facturas?${p}`;
}

function pintarArchivos(archivos) {
  const tipos = { ventas: "Ventas", formasPago: "Formas de pago", desconocido: "No se usa", error: "Error al leer" };
  $("#tabla-archivos").innerHTML = `
    <thead><tr><th>Archivo</th><th>Tipo</th><th class="num">Filas</th><th class="num">Tamaño</th><th>Modificado</th></tr></thead>
    <tbody>${archivos
      .map((a) => `<tr><td>${esc(a.nombre)}</td><td>${esc(tipos[a.tipo] ?? a.tipo)}${a.error ? ` — ${esc(a.error)}` : ""}</td>
        <td class="num">${a.tipo === "desconocido" ? "" : entero.format(a.filas)}</td>
        <td class="num">${a.tamano >= 0 ? compacto.format(a.tamano) + "B" : ""}</td>
        <td>${a.modificado ? esc(new Date(a.modificado).toLocaleString("es-CO")) : ""}</td></tr>`)
      .join("")}</tbody>`;
}

function mostrarAviso(texto) {
  const aviso = $("#aviso");
  aviso.hidden = !texto;
  aviso.textContent = texto || "";
}

// ---------- Flujo ----------
async function cargarEstado() {
  estado = await pedir("/api/estado");
  llenarSelect("bodega", estado.bodegas.map((b) => [b.codigo, `${b.codigo} · ${b.nombre}`]));
  llenarSelect("vendedor", estado.vendedores.map((v) => [v, v]));
  llenarSelect("grupo", estado.grupos.map((g) => [g, g]));
  llenarSelect("fpago", estado.formasPago.map((f) => [f.codigo, `${f.codigo} · ${f.nombre}`]));
  llenarSelect("linea", estado.lineas.map((l) => [l, l]));
  pintarArchivos(estado.archivos);

  const { desde, hasta } = estado.rango;
  $("#estado-datos").textContent = estado.filas
    ? `${entero.format(estado.filas)} filas · datos del ${desde} al ${hasta} · leído ${new Date(estado.ultimaLectura).toLocaleTimeString("es-CO")}`
    : "Sin datos";
  if (estado.api?.documentos) {
    const ultima = estado.api.ultimaRecepcion ? ` · último envío ${new Date(estado.api.ultimaRecepcion).toLocaleString("es-CO")}` : "";
    $("#estado-datos").textContent += ` · Gestion4: ${entero.format(estado.api.documentos)} documentos${ultima}`;
  }

  const avisos = [];
  if (!estado.filas) avisos.push(`Sin datos: no hay archivos de ventas en ${estado.carpeta} ni documentos recibidos de Gestion4.`);
  if (estado.filas && !estado.tieneFormasPago) avisos.push("Falta formas-pago.csv en la carpeta: las formas de pago no se pueden clasificar en efectivo, bancos o crédito.");
  else if (estado.sinClasificar.length) avisos.push(`Formas de pago sin clasificar: ${estado.sinClasificar.join(", ")}. Agrégalas en formas-pago.csv.`);
  mostrarAviso(avisos.join(" "));
}

async function consultar() {
  const main = $("#contenido");
  main.classList.add("cargando");
  try {
    const p = parametros();
    const [informe, facturas] = await Promise.all([pedir(`/api/informe?${p}`), pedir(`/api/facturas?${p}`)]);
    ultimoInforme = informe;
    pintarTarjetas(informe.resumen);
    pintarGrafico($("#grafico-hora"), informe.porHora.map((h) => ({
      valor: h.total,
      rotulo: `${h.hora}h`,
      titulo: `${String(h.hora).padStart(2, "0")}:00–${String(h.hora).padStart(2, "0")}:59 · ${moneda(h.total)} · ${entero.format(h.facturas)} facturas`,
    })));
    pintarGrafico($("#grafico-dia"), informe.porDia.map((d) => ({
      valor: d.total,
      rotulo: d.fecha.slice(5),
      titulo: `${d.fecha} · ${moneda(d.total)} · ${entero.format(d.facturas)} facturas`,
    })));
    for (const seccion of document.querySelectorAll("[data-tabla]")) pintarTabla(seccion, seccion.dataset.tabla, informe[seccion.dataset.tabla]);
    pintarFacturas(facturas);
  } catch (e) {
    mostrarAviso(e.message);
  } finally {
    main.classList.remove("cargando");
  }
}

function aplicarAtajo(atajo) {
  const { desde, hasta } = estado?.rango ?? {};
  if (!hasta) return;
  const f = form.elements;
  if (atajo === "ultimo") { f.desde.value = hasta; f.hasta.value = hasta; }
  if (atajo === "7") { f.desde.value = sumarDias(hasta, -6); f.hasta.value = hasta; }
  if (atajo === "mes") { f.desde.value = hasta.slice(0, 8) + "01"; f.hasta.value = hasta; }
  if (atajo === "todo") { f.desde.value = desde; f.hasta.value = hasta; }
  consultar();
}

form.addEventListener("submit", (e) => { e.preventDefault(); cargarEstado().then(consultar).catch((err) => mostrarAviso(err.message)); });
form.addEventListener("click", (e) => { const b = e.target.closest("[data-atajo]"); if (b) aplicarAtajo(b.dataset.atajo); });
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-exportar]");
  if (!b || !ultimoInforme) return;
  const clave = b.dataset.exportar;
  descargarCsv(`${clave}_${sufijoRango()}.csv`, TABLAS[clave].columnas, ultimoInforme[clave]);
});

(async () => {
  try {
    await cargarEstado();
    if (estado.rango.hasta) {
      form.elements.desde.value = estado.rango.hasta;
      form.elements.hasta.value = estado.rango.hasta;
    }
    await consultar();
  } catch (e) {
    mostrarAviso(e.message);
  }
})();
