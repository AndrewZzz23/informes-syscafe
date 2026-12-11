// Cálculo de informes sobre las filas en memoria.
import { GRUPOS, GRUPOS_INGRESO } from "./datos.mjs";

const aMinutos = (hhmm, defecto) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : defecto;
};

// Filtros: desde/hasta (AAAA-MM-DD), horaDesde/horaHasta (HH:MM, se aplican a
// cada día; si horaDesde > horaHasta el rango cruza la medianoche), vendedor,
// bodega, fpago, grupo (de forma de pago) y linea.
// Sirve para filas de artículos y para pagos. En una fila de artículo, fpago y
// grupo se cumplen si alguna de las formas de pago de su factura coincide. Los
// pagos no tienen línea: ese filtro no los afecta.
export function crearFiltro(params, almacen) {
  const desde = params.desde || "0000-00-00";
  const hasta = params.hasta || "9999-99-99";
  const hd = aMinutos(params.horaDesde, 0);
  const hh = aMinutos(params.horaHasta, 23 * 60 + 59);
  const conHora = hd !== 0 || hh !== 23 * 60 + 59;
  const enHora = hd <= hh ? (m) => m >= hd && m <= hh : (m) => m >= hd || m <= hh;
  const { vendedor, bodega, fpago, grupo, linea } = params;

  return (f) => {
    if (f.fecha < desde || f.fecha > hasta) return false;
    if (conHora && (f.minuto < 0 || !enHora(f.minuto))) return false;
    if (vendedor && f.vendedor !== vendedor) return false;
    if (bodega && f.bodega !== bodega) return false;
    const codigos = f.fpagos ?? [f.fpago];
    if (fpago && !codigos.includes(fpago)) return false;
    if (linea && f.linea !== undefined && f.linea !== linea) return false;
    if (grupo && !codigos.some((c) => almacen.formaDePago(c).grupo === grupo)) return false;
    return true;
  };
}

class Acumulado {
  constructor(datos = {}) {
    Object.assign(this, datos);
    this.total = 0;
    this.neto = 0;
    this.cantidad = 0;
    this.costo = 0; // costo de las filas que traen costo
    this.netoConCosto = 0; // venta neta de esas mismas filas
    this.docs = new Set();
  }
  sumar(f) {
    this.total += f.neto + f.impuestos;
    this.neto += f.neto;
    this.cantidad += f.cantidad;
    if (f.costo) { this.costo += f.costo; this.netoConCosto += f.neto; }
    if (f.signo > 0) this.docs.add(f.clave);
  }
  json() {
    const { docs, ...resto } = this;
    // Margen aproximado: solo sobre lo vendido que tiene costo.
    const margen = this.netoConCosto > 0 ? (this.netoConCosto - this.costo) / this.netoConCosto : null;
    return { ...resto, facturas: docs.size, margen };
  }
}

function agrupar(mapa, clave, datos) {
  let a = mapa.get(clave);
  if (!a) { a = new Acumulado(datos()); mapa.set(clave, a); }
  return a;
}

const ordenarPorTotal = (mapa, limite) =>
  [...mapa.values()].map((a) => a.json()).sort((a, b) => b.total - a.total).slice(0, limite);

export function calcularInforme(almacen, params) {
  const pasa = crearFiltro(params, almacen);
  const general = new Acumulado();
  const devol = new Acumulado();
  const porGrupo = new Map();
  const porForma = new Map();
  const porHora = Array.from({ length: 24 }, (_, h) => new Acumulado({ hora: h }));
  const porDia = new Map();
  const porBodega = new Map();
  const porTipo = new Map();
  const porVendedor = new Map();
  const porLinea = new Map();
  const porGrupoArt = new Map();
  const porMotivo = new Map();
  const porArticulo = new Map();
  const porCliente = new Map();
  let filas = 0;

  for (const f of almacen.filas) {
    if (!pasa(f)) continue;
    filas++;
    general.sumar(f);
    if (f.signo < 0) { devol.sumar(f); devol.docs.add(f.clave); }
    if (f.minuto >= 0) porHora[Math.floor(f.minuto / 60)].sumar(f);
    agrupar(porDia, f.fecha, () => ({ fecha: f.fecha })).sumar(f);
    agrupar(porTipo, f.tipoDoc, () => ({ tipo: f.tipoDoc })).sumar(f);
    const bodega = agrupar(porBodega, f.bodega, () => {
      const nombre = f.bodegaNombre || f.bodega || "(sin bodega)";
      return { codigo: f.bodega, nombre, tipo: /\bruta\b/i.test(nombre) ? "ruta" : "punto", horas: Array(24).fill(0) };
    });
    bodega.sumar(f);
    if (f.minuto >= 0) bodega.horas[Math.floor(f.minuto / 60)] += f.neto + f.impuestos;
    agrupar(porVendedor, f.vendedor, () => ({ nombre: f.vendedor })).sumar(f);
    agrupar(porLinea, f.linea, () => ({ nombre: f.linea })).sumar(f);
    agrupar(porGrupoArt, f.grupoArt, () => ({ nombre: f.grupoArt })).sumar(f);
    if (f.signo < 0) agrupar(porMotivo, f.motivo || "(sin motivo)", () => ({ nombre: f.motivo || "(sin motivo)" })).sumar(f);
    agrupar(porArticulo, f.referencia + "|" + f.articulo, () => ({ referencia: f.referencia, nombre: f.articulo })).sumar(f);
    agrupar(porCliente, f.nit + "|" + f.cliente, () => ({ nit: f.nit, nombre: f.cliente || f.nit })).sumar(f);
  }

  // Ingresos por forma de pago: salen de los pagos de cada factura (del API
  // de Gestion4 vienen divididos por medio; del CSV, uno por factura).
  for (const p of almacen.pagos) {
    if (!pasa(p)) continue;
    const forma = almacen.formaDePago(p.fpago);
    const pago = { neto: p.valor, impuestos: 0, cantidad: 0, signo: p.signo, clave: p.clave };
    agrupar(porGrupo, forma.grupo, () => ({ grupo: forma.grupo })).sumar(pago);
    agrupar(porForma, forma.codigo, () => ({ codigo: forma.codigo, nombre: forma.nombre, grupo: forma.grupo })).sumar(pago);
  }

  // Recaudos (recibos de caja): plata que entra por abonos a cartera y anticipos.
  const rec = { total: 0, efectivo: 0, bancos: 0, otrosMedios: 0, cartera: 0, anticipo: 0, otros: 0, docs: new Set() };
  const porFormaRecaudo = new Map();
  for (const r of almacen.recaudos ?? []) {
    if (!pasa(r)) continue;
    const forma = almacen.formaDePago(r.fpago);
    rec.total += r.valor;
    if (forma.grupo === GRUPOS.EFECTIVO) rec.efectivo += r.valor;
    else if (forma.grupo === GRUPOS.BANCO) rec.bancos += r.valor;
    else rec.otrosMedios += r.valor;
    rec.cartera += r.cartera;
    rec.anticipo += r.anticipo;
    rec.otros += r.otros;
    rec.docs.add(r.clave);
    agrupar(porFormaRecaudo, forma.codigo, () => ({ codigo: forma.codigo, nombre: forma.nombre, grupo: forma.grupo }))
      .sumar({ neto: r.valor, impuestos: 0, cantidad: 0, signo: 1, clave: r.clave });
  }
  const { docs: docsRecaudo, ...recaudos } = rec;

  const totalGrupo = (g) => porGrupo.get(g)?.total ?? 0;
  const ingresosVentas = [...GRUPOS_INGRESO].reduce((s, g) => s + totalGrupo(g), 0);
  const margen = general.json();
  const facturas = general.docs.size;
  const ventasBrutas = general.total - devol.total; // devol.total es negativo

  return {
    filas,
    resumen: {
      ventaNeta: general.neto,
      impuestos: general.total - general.neto,
      totalFacturado: general.total,
      facturas,
      ticketPromedio: facturas ? ventasBrutas / facturas : 0,
      devoluciones: -devol.total,
      documentosDevolucion: devol.docs.size,
      // Plata recibida: ventas de contado (efectivo + bancos) + recaudos en efectivo o bancos.
      ingresos: ingresosVentas + recaudos.efectivo + recaudos.bancos,
      ingresosVentas,
      recaudos: { ...recaudos, documentos: docsRecaudo.size },
      costo: margen.costo,
      ventasConCosto: margen.netoConCosto,
      margen: margen.margen,
      efectivo: totalGrupo(GRUPOS.EFECTIVO),
      bancos: totalGrupo(GRUPOS.BANCO),
      credito: totalGrupo(GRUPOS.CREDITO),
      anticipos: totalGrupo(GRUPOS.ANTICIPO),
      sinClasificar: totalGrupo(GRUPOS.SIN_CLASIFICAR),
    },
    porGrupoPago: ordenarPorTotal(porGrupo),
    porFormaPago: ordenarPorTotal(porForma),
    porHora: porHora.map((a) => a.json()),
    porDia: [...porDia.values()].map((a) => a.json()).sort((a, b) => a.fecha.localeCompare(b.fecha)),
    porBodega: ordenarPorTotal(porBodega),
    porPunto: ordenarPorTotal(porBodega).filter((b) => b.tipo === "punto"),
    porRuta: ordenarPorTotal(porBodega).filter((b) => b.tipo === "ruta"),
    porGrupoArt: ordenarPorTotal(porGrupoArt),
    porMotivo: ordenarPorTotal(porMotivo).sort((a, b) => a.total - b.total), // el más negativo primero
    porFormaRecaudo: ordenarPorTotal(porFormaRecaudo),
    porTipo: ordenarPorTotal(porTipo),
    porVendedor: ordenarPorTotal(porVendedor),
    porLinea: ordenarPorTotal(porLinea),
    articulos: ordenarPorTotal(porArticulo, 100),
    clientes: ordenarPorTotal(porCliente, 100),
  };
}

// Una fila por factura (o devolución) con su total.
export function listarFacturas(almacen, params) {
  const pasa = crearFiltro(params, almacen);
  const docs = new Map();
  for (const f of almacen.filas) {
    if (!pasa(f)) continue;
    let d = docs.get(f.clave);
    if (!d) {
      const formas = f.fpagos.map((c) => almacen.formaDePago(c));
      d = {
        tipo: f.tipoDoc,
        numero: f.numero,
        movimiento: f.signo > 0 ? "Venta" : "Devolución",
        fecha: f.fecha,
        hora: f.minuto >= 0 ? `${String(Math.floor(f.minuto / 60)).padStart(2, "0")}:${String(f.minuto % 60).padStart(2, "0")}` : "",
        cliente: f.cliente,
        nit: f.nit,
        vendedor: f.vendedor,
        bodega: f.bodegaNombre || f.bodega,
        formaPago: formas.map((x) => x.nombre).join(" + "),
        grupoPago: [...new Set(formas.map((x) => x.grupo))].join(" + "),
        origen: f.origen,
        items: 0,
        neto: 0,
        impuestos: 0,
        total: 0,
      };
      docs.set(f.clave, d);
    }
    d.items++;
    d.neto += f.neto;
    d.impuestos += f.impuestos;
    d.total += f.neto + f.impuestos;
  }
  return [...docs.values()].sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
}

export function estado(almacen) {
  let min = null;
  let max = null;
  const vendedores = new Set();
  const bodegas = new Map();
  const lineas = new Set();
  const codigosUsados = new Set();
  for (const f of almacen.filas) {
    if (!min || f.fecha < min) min = f.fecha;
    if (!max || f.fecha > max) max = f.fecha;
    vendedores.add(f.vendedor);
    if (f.bodega) bodegas.set(f.bodega, f.bodegaNombre || f.bodega);
    lineas.add(f.linea);
  }
  for (const p of almacen.pagos) codigosUsados.add(p.fpago);
  const formas = [...codigosUsados].map((c) => almacen.formaDePago(c));
  const orden = (a, b) => a.localeCompare(b, "es");
  return {
    ultimaLectura: almacen.ultimaLectura,
    carpeta: almacen.carpeta,
    archivos: almacen.archivos,
    filas: almacen.filas.length,
    rango: { desde: min, hasta: max },
    tieneFormasPago: almacen.formas.size > 0,
    api: almacen.receptor
      ? { documentos: almacen.receptor.docs.size, recaudos: almacen.receptor.recaudos.size, recibidos: almacen.receptor.recibidos, ultimaRecepcion: almacen.receptor.ultimaRecepcion }
      : null,
    vendedores: [...vendedores].sort(orden),
    bodegas: [...bodegas].map(([codigo, nombre]) => ({ codigo, nombre })).sort((a, b) => orden(a.nombre, b.nombre)),
    lineas: [...lineas].sort(orden),
    formasPago: formas.sort((a, b) => orden(a.nombre, b.nombre)),
    grupos: Object.values(GRUPOS),
    sinClasificar: formas.filter((f) => f.grupo === GRUPOS.SIN_CLASIFICAR).map((f) => f.codigo),
  };
}
