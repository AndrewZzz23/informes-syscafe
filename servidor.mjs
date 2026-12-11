// Informes Syscafé: lee los CSV que exporta Syscafé y muestra los informes en
// el navegador. Sin base de datos ni dependencias: solo Node.js.
//
// Uso:  node servidor.mjs [--carpeta RUTA] [--puerto 5000] [--token SECRETO]
// También se puede usar config.json (ver config.ejemplo.json).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { Almacen } from "./lib/datos.mjs";
import { Receptor, parsearJsonGestion4 } from "./lib/receptor.mjs";
import { calcularInforme, listarFacturas, estado } from "./lib/informe.mjs";

const raiz = path.dirname(fileURLToPath(import.meta.url));

function leerConfig() {
  let config = {};
  const archivo = path.join(raiz, "config.json");
  if (fs.existsSync(archivo)) config = JSON.parse(fs.readFileSync(archivo, "utf8"));
  // Rutas relativas: las de config.json, contra la carpeta del programa; las de
  // la línea de comandos o CARPETA, contra la carpeta desde donde se ejecuta.
  let carpeta = config.carpeta ? path.resolve(raiz, config.carpeta) : path.join(raiz, "datos");
  if (process.env.CARPETA) carpeta = path.resolve(process.env.CARPETA);
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const clave = args[i].replace(/^--/, "");
    if (args[i + 1] === undefined) continue;
    if (clave === "carpeta") carpeta = path.resolve(args[i + 1]);
    else config[clave] = args[i + 1];
  }
  return {
    carpeta,
    puerto: Number(config.puerto || process.env.PORT || 5000),
    token: String(config.token || process.env.TOKEN || ""),
  };
}

const config = leerConfig();
const receptor = new Receptor(config.carpeta);
const almacen = new Almacen(config.carpeta, receptor);

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png" };

function enviarJson(res, datos, codigo = 200) {
  res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(datos));
}

// CSV para Excel en español: separador ";" y coma decimal, con BOM para las tildes.
function aCsvExcel(columnas, filas) {
  const celda = (v) => {
    if (typeof v === "number") return String(Math.round(v * 100) / 100).replace(".", ",");
    const s = String(v ?? "");
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [columnas.map(([, titulo]) => celda(titulo)).join(";")];
  for (const f of filas) lineas.push(columnas.map(([campo]) => celda(f[campo])).join(";"));
  return "﻿" + lineas.join("\r\n");
}

// ---------- Recepción desde el scheduler de Gestion4 ----------
// Rutas: {m.url}/SendDocument, /SendArticulos, /SendStock, /SendCliente (PUT, array JSON).
// Siempre responde 200 a lo que entiende: otro código hace que Gestion4 aborte la rutina.
const MAX_CUERPO = 50 * 1024 * 1024;
let cabecerasRegistradas = false;
let avisoReparado = false;

function tokenDe(req) {
  const auth = String(req.headers.authorization ?? "").trim();
  if (auth) return auth.replace(/^(bearer|jwt|token)\s+/i, "");
  for (const h of ["jwtoken", "jwt", "token", "x-token", "x-api-key"]) if (req.headers[h]) return String(req.headers[h]).trim();
  return "";
}

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    const partes = [];
    let tamano = 0;
    req.on("data", (p) => {
      tamano += p.length;
      if (tamano > MAX_CUERPO) { rechazar(new Error("Petición demasiado grande")); req.destroy(); return; }
      partes.push(p);
    });
    req.on("end", () => resolver(Buffer.concat(partes)));
    req.on("error", rechazar);
  });
}

async function recibir(req, res, url) {
  const entidad = url.pathname.split("/").filter(Boolean).pop()?.toLowerCase();
  if (!cabecerasRegistradas) {
    // Para confirmar en qué cabecera llega el token (sin mostrar valores).
    console.log(`Primera petición de Gestion4 a ${url.pathname}. Cabeceras: ${Object.keys(req.headers).join(", ")}`);
    cabecerasRegistradas = true;
  }
  if (config.token && tokenDe(req) !== config.token) {
    console.warn(`Rechazada ${url.pathname} desde ${req.socket.remoteAddress}: token inválido`);
    return enviarJson(res, { error: "Token inválido" }, 401);
  }
  let lote;
  try {
    const { datos, reparado } = parsearJsonGestion4((await leerCuerpo(req)).toString("utf8"));
    lote = datos;
    if (reparado && !avisoReparado) {
      console.warn("AVISO: Gestion4 está mandando JSON inválido (comentarios && o llaves dobles en \"ingreso\"). Se repara al recibir, pero conviene corregir el PRG.");
      avisoReparado = true;
    }
  } catch (e) {
    console.warn(`JSON inválido en ${url.pathname}: ${e.message}`);
    return enviarJson(res, { error: `JSON inválido: ${e.message}` }, 400);
  }
  if (!Array.isArray(lote)) lote = [lote];

  let resultado = { aceptados: 0, errores: [] };
  if (entidad === "senddocument") resultado = await receptor.recibirDocumentos(lote);
  else if (entidad === "sendarticulos") resultado = await receptor.recibirArticulos(lote);
  else if (entidad === "sendrecaudos") resultado = await receptor.recibirRecaudos(lote);
  else resultado.ignorados = lote.length; // stock y clientes: no se usan en los informes

  const hora = new Date().toLocaleTimeString("es-CO");
  console.log(`${hora} ${url.pathname}: ${lote.length} recibidos, ${resultado.aceptados} guardados${resultado.errores.length ? `, ${resultado.errores.length} con error: ${resultado.errores.slice(0, 3).join(" | ")}` : ""}`);
  return enviarJson(res, { ok: true, recibidos: lote.length, ...resultado });
}

async function api(url, res) {
  await almacen.actualizar();
  const params = Object.fromEntries(url.searchParams);
  switch (url.pathname) {
    case "/api/estado":
      return enviarJson(res, estado(almacen));
    case "/api/informe":
      return enviarJson(res, calcularInforme(almacen, params));
    case "/api/facturas": {
      const facturas = listarFacturas(almacen, params);
      if (params.formato === "csv") {
        const columnas = [["tipo", "Tipo"], ["numero", "Número"], ["movimiento", "Movimiento"], ["fecha", "Fecha"], ["hora", "Hora"], ["cliente", "Cliente"], ["nit", "NIT/CC"], ["vendedor", "Vendedor"], ["bodega", "Bodega"], ["formaPago", "Forma de pago"], ["grupoPago", "Grupo de pago"], ["items", "Ítems"], ["neto", "Venta neta"], ["impuestos", "Impuestos"], ["total", "Total"]];
        res.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="facturas_${params.desde || ""}_${params.hasta || ""}.csv"`,
        });
        return res.end(aCsvExcel(columnas, facturas));
      }
      const limite = Number(params.limite) || 300;
      return enviarJson(res, { total: facturas.length, facturas: facturas.slice(0, limite) });
    }
    default:
      return enviarJson(res, { error: "No existe" }, 404);
  }
}

function estatico(url, res) {
  let relativo = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  // Carpeta (termina en "/" o no tiene extensión): su index.html. Así /app abre la app del celular.
  if (relativo && !relativo.endsWith("/") && !path.extname(relativo)) {
    // Sin la barra final, las rutas relativas de la página (app.css, app.js) apuntarían a la raíz.
    res.writeHead(301, { Location: url.pathname + "/" + url.search });
    return res.end();
  }
  if (!relativo || relativo.endsWith("/")) relativo = path.join(relativo, "index.html");
  const archivo = path.join(raiz, "public", relativo);
  if (!archivo.startsWith(path.join(raiz, "public") + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(archivo, (err, contenido) => {
    if (err) { res.writeHead(404); return res.end("No encontrado"); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(archivo)] ?? "application/octet-stream" });
    res.end(contenido);
  });
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "PUT" || req.method === "POST") await recibir(req, res, url);
    else if (url.pathname.startsWith("/api/")) await api(url, res);
    else estatico(url, res);
  } catch (e) {
    console.error(e);
    enviarJson(res, { error: e.message }, 500);
  }
});

servidor.listen(config.puerto, "0.0.0.0", async () => {
  console.log(`Informes Syscafé`);
  console.log(`Carpeta de datos: ${config.carpeta}`);
  console.log(`Abrir en este PC:  http://localhost:${config.puerto}`);
  for (const red of Object.values(os.networkInterfaces()).flat()) {
    if (red && red.family === "IPv4" && !red.internal) console.log(`Abrir en la red:   http://${red.address}:${config.puerto}`);
  }
  console.log(`Gestion4 -> m.url = http://<IP de este PC>:${config.puerto}/gestion4`);
  if (!config.token) console.warn("AVISO: sin token configurado, se acepta cualquier envío. Pon \"token\" en config.json.");
  try {
    await receptor.cargar();
    const t = Date.now();
    await almacen.actualizar();
    console.log(`Leídas ${almacen.filas.length.toLocaleString("es-CO")} filas de ventas en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.error(e.message);
  }
});
