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

// Deja solo lo que usan los informes (los archivos quedan más livianos).
export function normalizarDocumento(d) {
  const tipo = texto(d.tipo);
  const numero = texto(d.numero);
  if (!tipo || !numero) throw new Error("Documento sin tipo o número");
  const fecha = texto(d.fecha).slice(0, 10) || texto(d.fechahora).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error(`Fecha inválida en ${tipo}-${numero}: ${d.fecha}`);
  const hora = /^\d{1,2}:\d{2}/.test(texto(d.hora)) ? texto(d.hora).slice(0, 5) : texto(d.fechahora).slice(11, 16);
  return {
    clave: `${tipo}-${numero}`,
    clasedoc: texto(d.clasedoc).toUpperCase(),
    tipo,
    numero,
    fecha,
    hora,
    anulado: d.anulado === true,
    vrtotal: num(d.vrtotal), // ya descuenta los descuentos globales (ingreso.desctos)
    cliente: { nit: texto(d.cliente?.nit), nombre: nombrePersona(d.cliente) },
    vendedor: { nit: texto(d.vendedor?.nit), nombre: nombrePersona(d.vendedor) },
    fpagos: (Array.isArray(d.fpagos) ? d.fpagos : [])
      .map((p) => ({ codigo: texto(p?.codigo).toUpperCase(), valor: num(p?.valor) }))
      .filter((p) => p.codigo || p.valor),
    items: (Array.isArray(d.items) ? d.items : []).map((i) => ({
      referencia: texto(i?.referencia) || texto(i?.servicio),
      detalle: texto(i?.detalle),
      cant: num(i?.cant),
      vrtotal: num(i?.vrtotal),
      vriva: num(i?.vriva),
      vrico: num(i?.vrico),
      bodega: texto(i?.bodega),
    })),
    recibido: new Date().toISOString(),
  };
}

export class Receptor {
  constructor(carpetaDatos) {
    this.carpeta = path.join(carpetaDatos, "api");
    this.docs = new Map(); // clave -> documento normalizado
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
        if (/^documentos-\d{4}-\d{2}-\d{2}\.json$/.test(nombre)) {
          for (const d of JSON.parse(await fs.promises.readFile(ruta, "utf8"))) this.docs.set(d.clave, d);
        } else if (nombre === "articulos.json") {
          for (const a of JSON.parse(await fs.promises.readFile(ruta, "utf8"))) this.articulos.set(a.referencia, a);
        }
      } catch (e) {
        console.error(`No se pudo leer ${ruta}: ${e.message}`);
      }
    }
    this.version++;
  }

  async recibirDocumentos(lote) {
    const fechas = new Set();
    const errores = [];
    let aceptados = 0;
    for (const crudo of lote) {
      try {
        const d = normalizarDocumento(crudo);
        const previo = this.docs.get(d.clave);
        if (previo) fechas.add(previo.fecha); // por si cambió de fecha
        this.docs.set(d.clave, d);
        fechas.add(d.fecha);
        aceptados++;
      } catch (e) {
        errores.push(e.message);
      }
    }
    // Si un documento cambió de fecha, sale del archivo del día anterior.
    await Promise.all([...fechas].map((f) => this.#guardarDia(f)));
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

  async #guardarDia(fecha) {
    const docs = [...this.docs.values()].filter((d) => d.fecha === fecha);
    await this.#escribir(path.join(this.carpeta, `documentos-${fecha}.json`), docs);
  }

  // Escribe en un temporal y renombra: si el PC se apaga a mitad, no queda un archivo dañado.
  async #escribir(ruta, datos) {
    const temporal = `${ruta}.${process.pid}.${++this.escrituras}.tmp`;
    await fs.promises.writeFile(temporal, JSON.stringify(datos));
    await fs.promises.rename(temporal, ruta);
  }
}
