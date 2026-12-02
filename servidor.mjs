// Informes Syscafé: lee los CSV que exporta Syscafé y muestra los informes en
// el navegador. Sin base de datos ni dependencias: solo Node.js.
//
// Uso:  node servidor.mjs [--carpeta RUTA] [--puerto 5000]
// También se puede usar config.json (ver config.ejemplo.json).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { Almacen } from "./lib/datos.mjs";
import { calcularInforme, listarFacturas, estado } from "./lib/informe.mjs";

const raiz = path.dirname(fileURLToPath(import.meta.url));

function leerConfig() {
  let config = {};
  const archivo = path.join(raiz, "config.json");
  if (fs.existsSync(archivo)) config = JSON.parse(fs.readFileSync(archivo, "utf8"));
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const clave = args[i].replace(/^--/, "");
    if (args[i + 1] !== undefined) config[clave] = args[i + 1];
  }
  return {
    carpeta: path.resolve(raiz, config.carpeta || process.env.CARPETA || "datos"),
    puerto: Number(config.puerto || process.env.PORT || 5000),
  };
}

const config = leerConfig();
const almacen = new Almacen(config.carpeta);

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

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
  const relativo = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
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
    if (url.pathname.startsWith("/api/")) await api(url, res);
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
  try {
    const t = Date.now();
    await almacen.actualizar();
    console.log(`Leídas ${almacen.filas.length.toLocaleString("es-CO")} filas de ventas en ${((Date.now() - t) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.error(e.message);
  }
});
