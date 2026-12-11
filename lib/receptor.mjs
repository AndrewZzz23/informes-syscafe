// Recibe los PUT del scheduler de Gestion4 (Exportador Contab -> API) y guarda
// los documentos en archivos JSON, uno por día: <carpeta>/api/documentos-AAAA-MM-DD.json.
// No hay base de datos: todo queda en memoria y en esos archivos.
//
// El scheduler reenvía los últimos N días en cada corrida; cada documento se
// reemplaza por tipo + numero, así que no se duplica nada.
import fs from "node:fs";
import path from "node:path";

const texto = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v) => {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const nombrePersona = (p) => {
  if (!p) return "";
  const compuesto = [p.nom1, p.nom2, p.ape1, p.ape2].map(texto).filter(Boolean).join(" ");
  return texto(p.nombrec) || compuesto;
};

// Gestion4 arma el JSON con plantillas de texto de FoxPro y a veces lo manda
// dañado: comentarios "&& ..." dentro de la plantilla y el bloque "ingreso"
// con llaves dobles ({ { ... }}). Si el JSON no se puede leer tal cual, se
// limpia eso y se vuelve a intentar. Devuelve { datos, reparado }.
export function parsearJsonGestion4(texto) {
  texto = texto.replace(/^\uFEFF/, "");
  try {
    return { datos: JSON.parse(texto), reparado: false };
  } catch (errorOriginal) {
    let limpio = "";
    let enTexto = false;
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (enTexto) {
        limpio += c;
        if (c === "\\") limpio += texto[++i] ?? "";
        else if (c === '"') enTexto = false;
      } else if (c === '"') {
        enTexto = true;
        limpio += c;
      } else if (c === "&" && texto[i + 1] === "&") {
        while (i < texto.length && texto[i] !== "\n") i++; // comentario de FoxPro hasta fin de línea
        limpio += "\n";
      } else {
        limpio += c;
      }
    }
    limpio = limpio.replace(/"ingreso"\s*:\s*\{\s*(\{[^{}]*\}|null)\s*\}/g, '"ingreso": $1');
    try {
      return { datos: JSON.parse(limpio), reparado: true };
    } catch {
      throw errorOriginal;
    }
  }
}

const normalizarPagos = (lista) => (Array.isArray(lista) ? lista : [])
  .map((p) => ({ codigo: texto(p?.codigo).toUpperCase(), valor: num(p?.valor) }))
  .filter((p) => p.codigo || p.valor);

function encabezado(d) {
  const tipo = texto(d.tipo);
  const numero = texto(d.numero);
  if (!tipo || !numero) throw new Error("Documento sin tipo o número");
  const fecha = texto(d.fecha).slice(0, 10) || texto(d.fechahora).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error(`Fecha inválida en ${tipo}-${numero}: ${d.fecha}`);
  const hora = /^\d{1,2}:\d{2}/.test(texto(d.hora)) ? texto(d.hora).slice(0, 5) : texto(d.fechahora).slice(11, 16);
  return { clave: `${tipo}-${numero}`, tipo, numero, fecha, hora };
}

// Recibo de caja (RC). Del lado crédito de sus líneas sale qué se pagó:
// cartera (abono a facturas a crédito), anticipo, u otra cosa.
export function normalizarRecaudo(d) {
  const lineas = Array.isArray(d.lineas) ? d.lineas : [];
  const credito = (cond) => lineas.filter(cond).reduce((s, l) => s + num(l?.credito) - num(l?.debito), 0);
  const vrtotal = num(d.vrtotal);
  const cartera = credito((l) => l?.escxc === true);
  const anticipo = credito((l) => l?.esanticipo === true);
  return {
    ...encabezado(d),
    clasedoc: "RC",
    anulado: d.anulado === true,
    vrtotal,
    detalle: texto(d.detalle),
    cliente: { nit: texto(d.cliente?.nit), nombre: nombrePersona(d.cliente) },
    cobrador: { nit: texto(d.vendedor?.nit), nombre: nombrePersona(d.vendedor) },
    fpagos: normalizarPagos(d.fpagos),
    cartera,
    anticipo,
    otros: vrtotal - cartera - anticipo,
    facturas: [...new Set(lineas.map((l) => texto(l?.docrela)).filter(Boolean))],
    recibido: new Date().toISOString(),
  };
}

// Deja solo lo que usan los informes (los archivos quedan más livianos).
export function normalizarDocumento(d) {
  const { clave, tipo, numero, fecha, hora } = encabezado(d);
  return {
    clave,
    clasedoc: texto(d.clasedoc).toUpperCase(),
    tipo,
    numero,
    fecha,
    hora,
    anulado: d.anulado === true,
    vrtotal: num(d.vrtotal), // ya descuenta los descuentos globales (ingreso.desctos)
    cliente: { nit: texto(d.cliente?.nit), nombre: nombrePersona(d.cliente) },
    vendedor: { nit: texto(d.vendedor?.nit), nombre: nombrePersona(d.vendedor) },
    motivo: texto(d.motivodevol),
    afecta: texto(d.afecta),
    fpagos: normalizarPagos(d.fpagos),
    items: (Array.isArray(d.items) ? d.items : []).map((i) => ({
      referencia: texto(i?.referencia) || texto(i?.servicio),
      detalle: texto(i?.detalle),
      cant: num(i?.cant),
      vrtotal: num(i?.vrtotal),
      vriva: num(i?.vriva),
      vrico: num(i?.vrico),
      // bodegamov es la bodega real (del ítem o del encabezado, como el EXPORT);
      // los envíos viejos solo traen bodega.
      bodega: texto(i?.bodegamov) || texto(i?.bodega),
      bodegaNombre: texto(i?.bodeganom),
      linea: texto(i?.linea),
      grupo: texto(i?.grupo),
      costo: num(i?.costoart), // costo unitario del artículo (0 = sin costo)
    })),
    recibido: new Date().toISOString(),
  };
}

export class Receptor {
  constructor(carpetaDatos) {
    this.carpeta = path.join(carpetaDatos, "api");
    this.docs = new Map(); // clave -> documento normalizado
    this.recaudos = new Map(); // clave -> recibo de caja normalizado
    this.articulos = new Map(); // referencia -> { detalle, grupo, subgrupo, marca }
    this.version = 0;
    this.ultimaRecepcion = null;
    this.recibidos = 0;
    this.escrituras = 0;
  }

  async cargar() {
    await fs.promises.mkdir(this.carpeta, { recursive: true });
    for (const nombre of await fs.promises.readdir(this.carpeta)) {
      const ruta = path.join(this.carpeta, nombre);
      try {
        const dia = /^(documentos|recaudos)-\d{4}-\d{2}-\d{2}\.json$/.exec(nombre);
        if (dia) {
          const destino = dia[1] === "documentos" ? this.docs : this.recaudos;
          for (const d of JSON.parse(await fs.promises.readFile(ruta, "utf8"))) destino.set(d.clave, d);
        } else if (nombre === "articulos.json") {
          for (const a of JSON.parse(await fs.promises.readFile(ruta, "utf8"))) this.articulos.set(a.referencia, a);
        }
      } catch (e) {
        console.error(`No se pudo leer ${ruta}: ${e.message}`);
      }
    }
    this.version++;
  }

  recibirDocumentos(lote) {
    return this.#recibir(lote, normalizarDocumento, this.docs, "documentos");
  }

  recibirRecaudos(lote) {
    return this.#recibir(lote, normalizarRecaudo, this.recaudos, "recaudos");
  }

  async #recibir(lote, normalizar, mapa, prefijo) {
    const fechas = new Set();
    const errores = [];
    let aceptados = 0;
    for (const crudo of lote) {
      try {
        const d = normalizar(crudo);
        const previo = mapa.get(d.clave);
        if (previo) fechas.add(previo.fecha); // por si cambió de fecha
        mapa.set(d.clave, d);
        fechas.add(d.fecha);
        aceptados++;
      } catch (e) {
        errores.push(e.message);
      }
    }
    // Si un documento cambió de fecha, sale del archivo del día anterior.
    await Promise.all([...fechas].map((f) => this.#guardarDia(mapa, prefijo, f)));
    this.#registrar(aceptados);
    return { aceptados, errores };
  }

  async recibirArticulos(lote) {
    for (const a of lote) {
      const referencia = texto(a?.referencia);
      if (!referencia) continue;
      this.articulos.set(referencia, {
        referencia,
        detalle: texto(a.detalle),
        grupo: texto(a.grupo?.nombre),
        subgrupo: texto(a.subgrupo?.nombre),
        marca: texto(a.marca?.nombre),
      });
    }
    await this.#escribir(path.join(this.carpeta, "articulos.json"), [...this.articulos.values()]);
    this.#registrar(lote.length);
    return { aceptados: lote.length, errores: [] };
  }

  #registrar(n) {
    this.version++;
    this.recibidos += n;
    this.ultimaRecepcion = new Date();
  }

  async #guardarDia(mapa, prefijo, fecha) {
    const docs = [...mapa.values()].filter((d) => d.fecha === fecha);
    await this.#escribir(path.join(this.carpeta, `${prefijo}-${fecha}.json`), docs);
  }

  // Escribe en un temporal y renombra: si el PC se apaga a mitad, no queda un archivo dañado.
  async #escribir(ruta, datos) {
    const temporal = `${ruta}.${process.pid}.${++this.escrituras}.tmp`;
    await fs.promises.writeFile(temporal, JSON.stringify(datos));
    await fs.promises.rename(temporal, ruta);
  }
}
