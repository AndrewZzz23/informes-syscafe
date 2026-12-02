// Lector de CSV por partes (sirve para archivos de cientos de MB).
// Soporta campos entre comillas, comillas dobles escapadas (""), separador
// coma, punto y coma o tabulador (se detecta en la primera línea) y el
// tabulador de más con el que Syscafé termina cada línea.
import fs from "node:fs";

export function detectarSeparador(linea) {
  const cuenta = (c) => linea.split(c).length - 1;
  const candidatos = [",", ";", "\t"].map((c) => [c, cuenta(c)]);
  candidatos.sort((a, b) => b[1] - a[1]);
  return candidatos[0][1] > 0 ? candidatos[0][0] : ",";
}

export class ParserCsv {
  constructor(alFila) {
    this.alFila = alFila; // (campos: string[]) => boolean | void. false = detener
    this.sep = null;
    this.inicio = "";
    this.campo = "";
    this.campos = [];
    this.enComillas = false;
    this.comillaPendiente = false;
    this.detenido = false;
  }

  push(texto) {
    if (this.detenido) return;
    if (this.sep === null) {
      this.inicio += texto;
      const nl = this.inicio.indexOf("\n");
      if (nl < 0) return;
      this.sep = detectarSeparador(this.inicio.slice(0, nl));
      texto = this.inicio;
      this.inicio = "";
    }
    const sep = this.sep;
    let campo = this.campo;
    let i = 0;
    const n = texto.length;
    while (i < n) {
      if (this.enComillas) {
        if (this.comillaPendiente) {
          this.comillaPendiente = false;
          if (texto[i] === '"') { campo += '"'; i++; continue; }
          this.enComillas = false; // la comilla anterior cerraba el campo
        } else {
          const j = texto.indexOf('"', i);
          if (j < 0) { campo += texto.slice(i); i = n; continue; }
          campo += texto.slice(i, j);
          this.comillaPendiente = true;
          i = j + 1;
          continue;
        }
      }
      const c = texto[i];
      if (c === '"' && campo.trim() === "") {
        this.enComillas = true; campo = ""; i++;
      } else if (c === sep) {
        this.campos.push(campo.trim()); campo = ""; i++;
      } else if (c === "\n") {
        this.campos.push(campo.trim()); campo = ""; i++;
        if (!this.emitir()) { this.detenido = true; return; }
      } else if (c !== "\r") {
        campo += c; i++;
      } else {
        i++;
      }
    }
    this.campo = campo;
  }

  fin() {
    if (this.detenido) return;
    if (this.sep === null && this.inicio) { this.sep = detectarSeparador(this.inicio); const t = this.inicio; this.inicio = ""; this.push(t); }
    if (this.campo !== "" || this.campos.length) { this.campos.push(this.campo.trim()); this.campo = ""; this.emitir(); }
  }

  emitir() {
    const campos = this.campos;
    this.campos = [];
    if (campos.length === 1 && campos[0] === "") return true; // línea vacía
    return this.alFila(campos) !== false;
  }
}

async function leerConCodificacion(ruta, codificacion, alFila) {
  const decoder = new TextDecoder(codificacion, { fatal: codificacion === "utf-8" });
  const parser = new ParserCsv(alFila);
  const stream = fs.createReadStream(ruta, { highWaterMark: 1 << 20 });
  try {
    for await (const trozo of stream) {
      parser.push(decoder.decode(trozo, { stream: true }));
      if (parser.detenido) break;
    }
    if (!parser.detenido) { parser.push(decoder.decode()); parser.fin(); }
  } finally {
    stream.destroy();
  }
}

// Lee el archivo y llama alFila por cada línea (la primera es el encabezado).
// Intenta UTF-8; si el archivo no lo es (Syscafé/VFP suele escribir en
// Windows-1252), llama alReiniciar() y vuelve a leer con Windows-1252.
export async function leerCsv(ruta, alFila, alReiniciar = () => {}) {
  try {
    await leerConCodificacion(ruta, "utf-8", alFila);
  } catch (e) {
    if (!(e instanceof TypeError) || e.code !== "ERR_ENCODING_INVALID_ENCODED_DATA") throw e;
    alReiniciar();
    await leerConCodificacion(ruta, "windows-1252", alFila);
  }
}
