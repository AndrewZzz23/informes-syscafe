// Lee los CSV de la carpeta de exportación de Syscafé y los deja en memoria.
// No hay base de datos: cada consulta revisa la carpeta y solo vuelve a leer
// los archivos que cambiaron (por fecha de modificación y tamaño).
import fs from "node:fs";
import path from "node:path";
import { leerCsv } from "./csv.mjs";

const GRUPOS = {
  EFECTIVO: "Efectivo",
  BANCO: "Bancos y electrónicos",
  CREDITO: "Crédito",
  ANTICIPO: "Anticipos",
  SIN_CLASIFICAR: "Sin clasificar",
};
export const GRUPOS_INGRESO = new Set([GRUPOS.EFECTIVO, GRUPOS.BANCO]);
export { GRUPOS };

const esVerdadero = (v) => /^(t|\.t\.|verdadero|true|si|sí|s|1)$/i.test(String(v ?? "").trim());
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const normalizarCodigo = (c) => String(c ?? "").trim().toUpperCase();
const pad3 = (c) => (/^\d+$/.test(c) ? c.padStart(3, "0") : c);

function indices(encabezado) {
  const mapa = new Map();
  encabezado.forEach((nombre, i) => mapa.set(nombre.trim().toLowerCase(), i));
  return mapa;
}

// Clasifica una forma de pago con las banderas de la tabla de Syscafé.
function grupoDeForma(f) {
  if (f.escaja) return GRUPOS.EFECTIVO;
  if (f.esbanco) return GRUPOS.BANCO;
  if (f.escxc) return GRUPOS.CREDITO;
  if (f.tipo === "4" || f.tipo === "5" || f.esanticipo) return GRUPOS.ANTICIPO;
  return GRUPOS.SIN_CLASIFICAR;
}

// Reutiliza la misma cadena para valores repetidos (vendedores, artículos…):
// con cientos de miles de filas ahorra bastante memoria.
class Internador {
  constructor() { this.mapa = new Map(); }
  get(s) {
    const v = this.mapa.get(s);
    if (v !== undefined) return v;
    this.mapa.set(s, s);
    return s;
  }
}

async function leerArchivo(ruta, internar) {
  let tipo = "desconocido";
  let idx = null;
  let filas = [];
  let formas = [];
  let descartadas = 0;

  const alFila = (campos) => {
    if (!idx) {
      idx = indices(campos);
      if (idx.has("vtasdevol") && idx.has("vrtotal")) tipo = "ventas";
      else if (idx.has("codigo") && idx.has("escaja")) tipo = "formasPago";
      else return false; // otro export (artículos, terceros…): no se usa
      return;
    }
    const g = (nombre) => {
      const i = idx.get(nombre);
      return i === undefined ? "" : campos[i] ?? "";
    };

    if (tipo === "formasPago") {
      const f = {
        codigo: normalizarCodigo(g("codigo")),
        nombre: g("detalle"),
        tipo: g("tipo").trim(),
        escaja: esVerdadero(g("escaja")),
        esbanco: esVerdadero(g("esbanco")),
        escxc: esVerdadero(g("escxc")),
        esanticipo: esVerdadero(g("esanticip")) || esVerdadero(g("esanticic")),
      };
      if (f.codigo) formas.push({ codigo: f.codigo, nombre: f.nombre, grupo: grupoDeForma(f) });
      return;
    }

    const ano = g("ano").trim();
    const mes = g("mes").trim();
    const dia = Math.trunc(num(g("dia")));
    if (!/^\d{4}$/.test(ano) || !mes || !dia) { descartadas++; return; }
    const fecha = `${ano}-${mes.padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    const hm = /^(\d{1,2}):(\d{2})/.exec(g("hora").trim());
    const minuto = hm ? Number(hm[1]) * 60 + Number(hm[2]) : -1;
    const esVenta = g("vtasdevol").trim().toUpperCase() === "VENTA";
    const signo = esVenta ? 1 : -1;
    // En devoluciones se resta siempre, venga el valor positivo o negativo.
    const valor = (v) => (esVenta ? num(v) : -Math.abs(num(v)));
    const tipoDoc = internar.get(g("tipo").trim());
    const numero = g("numero").trim();

    filas.push({
      clave: `${tipoDoc}-${numero}`,
      tipoDoc,
      numero,
      fecha: internar.get(fecha),
      minuto,
      signo,
      fpago: internar.get(normalizarCodigo(g("fpago"))),
      origen: "csv",
      nit: internar.get(g("nitcc").trim()),
      cliente: internar.get((g("nombrecomercial").trim() || g("razonsocial").trim())),
      vendedor: internar.get(g("nombrevendedor").trim() || g("codvendedor").trim() || "(sin vendedor)"),
      bodega: internar.get(g("bodegacodigo").trim()),
      bodegaNombre: internar.get(g("bodeganombre").trim()),
      referencia: internar.get(g("referencia").trim() || g("servicio").trim()),
      articulo: internar.get(g("detalle").trim()),
      linea: internar.get(g("articulolinea").trim() || "(sin línea)"),
      grupoArt: internar.get(g("articulogrupo").trim() || "(sin grupo)"),
      motivo: esVenta ? "" : internar.get(g("motivodevol").trim()),
      // Costo: el de la línea si viene; si no, el del artículo. 0 = sin costo.
      costo: valor(num(g("cant")) * (num(g("costounitario")) || num(g("articulocosto")))),
      cantidad: valor(g("cant")),
      neto: valor(g("vrtotal")),
      impuestos: valor(g("vriva")) + valor(g("vripocon")),
    });
  };

  await leerCsv(ruta, alFila, () => { idx = null; filas = []; formas = []; descartadas = 0; });
  return { tipo, filas, formas, descartadas };
}

export class Almacen {
  constructor(carpeta, receptor = null) {
    this.carpeta = carpeta;
    this.receptor = receptor;
    this.versionReceptor = -1;
    this.pagos = [];
    this.recaudos = []; // una entrada por forma de pago de cada recibo de caja
    this.listasPago = new Map(); // "001" -> ["001"] (una sola lista por código)
    this.cache = new Map(); // ruta -> { mtimeMs, size, resultado }
    this.internar = new Internador();
    this.filas = [];
    this.formas = new Map();
    this.archivos = [];
    this.ultimaLectura = null;
    this.enCurso = null;
  }

  // Varias consultas a la vez comparten la misma lectura.
  actualizar() {
    if (!this.enCurso) this.enCurso = this.#actualizar().finally(() => { this.enCurso = null; });
    return this.enCurso;
  }

  async #actualizar() {
    let nombres;
    try {
      nombres = await fs.promises.readdir(this.carpeta);
    } catch {
      throw new Error(`No se encontró la carpeta de datos: ${this.carpeta}`);
    }
    if (this.receptor) this.versionReceptor = this.receptor.version;
    const rutas = nombres.filter((n) => n.toLowerCase().endsWith(".csv")).map((n) => path.join(this.carpeta, n));
    let cambio = rutas.length !== this.cache.size || rutas.some((r) => !this.cache.has(r)) || this.versionCombinada !== this.versionReceptor;

    const vigentes = new Map();
    for (const ruta of rutas) {
      let st;
      try { st = await fs.promises.stat(ruta); } catch { continue; }
      const previo = this.cache.get(ruta);
      if (previo && previo.mtimeMs === st.mtimeMs && previo.size === st.size) {
        vigentes.set(ruta, previo);
        continue;
      }
      try {
        const resultado = await leerArchivo(ruta, this.internar);
        vigentes.set(ruta, { mtimeMs: st.mtimeMs, size: st.size, resultado });
      } catch (e) {
        // Puede estar a medio escribir por Syscafé: se intenta en la próxima consulta.
        vigentes.set(ruta, { mtimeMs: 0, size: -1, resultado: { tipo: "error", filas: [], formas: [], descartadas: 0, error: e.message } });
      }
      cambio = true;
    }
    this.cache = vigentes;
    this.ultimaLectura = new Date();
    if (cambio) this.#combinar();
  }

  // Si una misma factura aparece en varios archivos (por ejemplo, el día se
  // reexportó en otro archivo), gana el archivo modificado más recientemente.
  // Si además llegó por el API de Gestion4, gana el API: trae las formas de
  // pago reales (fpagos[]) y si está anulada.
  #combinar() {
    this.versionCombinada = this.versionReceptor;
    const entradas = [...this.cache.entries()].sort((a, b) => a[1].mtimeMs - b[1].mtimeMs);
    const docsApi = this.receptor?.docs ?? new Map();
    const dueno = new Map();
    const formas = new Map();
    for (const [ruta, { resultado }] of entradas) {
      if (resultado.tipo === "ventas") for (const f of resultado.filas) dueno.set(f.clave, ruta);
      if (resultado.tipo === "formasPago") for (const f of resultado.formas) formas.set(f.codigo, f);
    }

    const filas = [];
    const pagosCsv = new Map();
    const bodegas = new Map();
    const lineas = new Map();
    for (const d of docsApi.values()) for (const i of d.items) if (i.bodega && i.bodegaNombre) bodegas.set(i.bodega, i.bodegaNombre);
    for (const [ruta, { resultado }] of entradas) {
      if (resultado.tipo !== "ventas") continue;
      for (const f of resultado.filas) {
        if (f.bodega && f.bodegaNombre) bodegas.set(f.bodega, f.bodegaNombre);
        if (f.referencia && f.linea !== "(sin línea)") lineas.set(f.referencia, f.linea);
        if (dueno.get(f.clave) !== ruta || docsApi.has(f.clave)) continue;
        f.fpagos = this.#lista(f.fpago);
        filas.push(f);
        let p = pagosCsv.get(f.clave);
        if (!p) {
          p = { clave: f.clave, fecha: f.fecha, minuto: f.minuto, signo: f.signo, fpago: f.fpago, valor: 0, vendedor: f.vendedor, bodega: f.bodega };
          pagosCsv.set(f.clave, p);
        }
        p.valor += f.neto + f.impuestos;
      }
    }
    const pagos = [...pagosCsv.values()];

    const internar = (s) => this.internar.get(s);
    const articulosApi = this.receptor?.articulos ?? new Map();
    for (const d of docsApi.values()) {
      if (d.anulado || d.clasedoc === "PE") continue; // pedidos no son ventas
      const signo = d.clasedoc === "DV" ? -1 : 1;
      const valor = (v) => signo * Math.abs(v);
      const hm = /^(\d{1,2}):(\d{2})/.exec(d.hora);
      const minuto = hm ? Number(hm[1]) * 60 + Number(hm[2]) : -1;
      const fecha = internar(d.fecha);
      const vendedor = internar(d.vendedor.nombre || d.vendedor.nit || "(sin vendedor)");
      const codigos = d.fpagos.length ? d.fpagos.map((p) => p.codigo) : [""];
      const fpagos = codigos.length === 1 ? this.#lista(codigos[0]) : codigos.map(internar);
      const bodegaDoc = internar(d.items.find((i) => i.bodega)?.bodega ?? "");
      // Los ítems no traen el descuento global de la factura (ingreso.desctos):
      // se reparte en proporción para que la suma de ítems dé el vrtotal.
      const sumaItems = d.items.reduce((s, i) => s + i.vrtotal + i.vriva + i.vrico, 0);
      const factor = d.vrtotal > 0 && sumaItems > 0 ? d.vrtotal / sumaItems : 1;
      for (const i of d.items) {
        const bodega = internar(i.bodega);
        filas.push({
          clave: d.clave, tipoDoc: internar(d.tipo), numero: d.numero, fecha, minuto, signo,
          fpago: fpagos[0], fpagos, origen: "api",
          nit: internar(d.cliente.nit), cliente: internar(d.cliente.nombre || d.cliente.nit || "(sin cliente: venta de mostrador)"),
          vendedor, bodega, bodegaNombre: internar(bodegas.get(i.bodega) ?? (i.bodega || "(sin bodega)")),
          referencia: internar(i.referencia), articulo: internar(i.detalle),
          linea: internar(i.linea || lineas.get(i.referencia) || "(sin línea)"),
          grupoArt: internar(i.grupo || articulosApi.get(i.referencia)?.grupo || "(sin grupo)"),
          motivo: signo < 0 ? internar(d.motivo || "") : "",
          costo: valor((i.costo ?? 0) * i.cant),
          cantidad: valor(i.cant), neto: valor(i.vrtotal * factor), impuestos: valor((i.vriva + i.vrico) * factor),
        });
      }
      const listaPagos = d.fpagos.length ? d.fpagos : [{ codigo: "", valor: d.vrtotal || sumaItems }];
      for (const p of listaPagos) {
        pagos.push({ clave: d.clave, fecha, minuto, signo, fpago: internar(p.codigo), valor: valor(p.valor), vendedor, bodega: bodegaDoc });
      }
    }

    // Recibos de caja: plata que entra por abonos a cartera, anticipos, etc.
    // Una entrada por forma de pago; lo pagado (cartera/anticipo/otros) se reparte en proporción.
    const recaudos = [];
    for (const r of this.receptor?.recaudos?.values() ?? []) {
      if (r.anulado) continue;
      const hm = /^(\d{1,2}):(\d{2})/.exec(r.hora);
      const minuto = hm ? Number(hm[1]) * 60 + Number(hm[2]) : -1;
      const lista = r.fpagos.length ? r.fpagos : [{ codigo: "", valor: r.vrtotal }];
      const total = lista.reduce((s, p) => s + p.valor, 0) || 1;
      for (const p of lista) {
        const parte = p.valor / total;
        const fpago = internar(p.codigo);
        recaudos.push({
          clave: r.clave, tipoDoc: internar(r.tipo), numero: r.numero, fecha: internar(r.fecha), minuto, signo: 1,
          fpago, fpagos: this.#lista(fpago), bodega: "",
          vendedor: internar(r.cobrador.nombre || r.cobrador.nit || "(sin vendedor)"),
          nit: internar(r.cliente.nit), cliente: internar(r.cliente.nombre || r.cliente.nit), detalle: r.detalle,
          valor: p.valor, cartera: r.cartera * parte, anticipo: r.anticipo * parte, otros: r.otros * parte,
        });
      }
    }

    this.filas = filas;
    this.pagos = pagos;
    this.recaudos = recaudos;
    this.formas = formas;
    this.archivos = entradas.map(([ruta, { mtimeMs, size, resultado }]) => ({
      nombre: path.basename(ruta),
      tipo: resultado.tipo,
      filas: resultado.tipo === "ventas" ? resultado.filas.length : resultado.formas.length,
      descartadas: resultado.descartadas,
      tamano: size,
      modificado: mtimeMs ? new Date(mtimeMs).toISOString() : null,
      error: resultado.error ?? null,
    }));
  }

  #lista(codigo) {
    let l = this.listasPago.get(codigo);
    if (!l) { l = [codigo]; this.listasPago.set(codigo, l); }
    return l;
  }

  formaDePago(codigo) {
    return this.formas.get(codigo) ?? this.formas.get(pad3(codigo)) ?? this.formas.get(codigo.replace(/^0+(?=\d)/, "")) ?? {
      codigo,
      nombre: `Forma de pago ${codigo || "(vacía)"}`,
      grupo: GRUPOS.SIN_CLASIFICAR,
    };
  }
}
