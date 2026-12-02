import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Almacen } from "../lib/datos.mjs";
import { calcularInforme, listarFacturas } from "../lib/informe.mjs";

const ENC = "empresanit,vtasdevol,tipo,numero,ano,mes,dia,hora,fpago,nitcc,razonsocial,nombrecomercial,nombrevendedor,referencia,detalle,cant,vrtotal,vriva,vripocon,bodegacodigo,bodeganombre,articulolinea";
const fila = (dev, num, dia, hora, fpago, cant, total, iva = 0) =>
  `1,"${dev}","AFE","${num}","2026","07",${dia}.00,"${hora}","${fpago}","1","CLIENTE","","VEND","R1","PAN",${cant}.00,${total}.00,${iva}.00,0.00,"B1","BODEGA ÚNICA","PT"\t`;

function carpetaCon(archivos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "informes-"));
  for (const [nombre, contenido, codificacion = "utf8"] of archivos) fs.writeFileSync(path.join(dir, nombre), contenido, codificacion);
  return dir;
}

const FORMAS = "codigo\tdetalle\ttipo\tescaja\tesbanco\tescxc\n001\tCAJA\t1\tVERDADERO\tFALSO\tFALSO\n020\tNEQUI\t1\tFALSO\tVERDADERO\tFALSO\n006\tCXC\t2\tFALSO\tFALSO\tVERDADERO\n";

test("totales, grupos de pago, devoluciones y filtro de horas", async () => {
  const dir = carpetaCon([
    ["vtas.csv", [ENC, fila("VENTA", "1", 14, "08:10", "001", 2, 1000, 190), fila("VENTA", "1", 14, "08:10", "001", 1, 500),
      fila("VENTA", "2", 14, "15:30", "020", 1, 2000), fila("VENTA", "3", 14, "16:00", "006", 1, 3000),
      fila("DEVOLUCION", "4", 14, "17:00", "001", 1, 500)].join("\r\n"), "latin1"],
    ["formas-pago.csv", FORMAS],
  ]);
  const a = new Almacen(dir);
  await a.actualizar();
  const r = calcularInforme(a, { desde: "2026-07-14", hasta: "2026-07-14" }).resumen;
  assert.equal(r.ventaNeta, 1000 + 500 + 2000 + 3000 - 500);
  assert.equal(r.impuestos, 190);
  assert.equal(r.facturas, 3);
  assert.equal(r.efectivo, 1190 + 500 - 500);
  assert.equal(r.bancos, 2000);
  assert.equal(r.credito, 3000);
  assert.equal(r.devoluciones, 500);
  assert.equal(r.ingresos, 1190 + 2000);

  const manana = calcularInforme(a, { horaDesde: "06:00", horaHasta: "12:00" }).resumen;
  assert.equal(manana.totalFacturado, 1690);
  assert.equal(listarFacturas(a, {}).length, 4);
  assert.equal(a.filas[0].bodegaNombre, "BODEGA ÚNICA"); // leído como Windows-1252
});

test("una factura repetida en dos archivos cuenta una sola vez (gana el más reciente)", async () => {
  const dir = carpetaCon([
    ["viejo.csv", [ENC, fila("VENTA", "1", 14, "08:00", "001", 1, 1000)].join("\n")],
    ["nuevo.csv", [ENC, fila("VENTA", "1", 14, "08:00", "001", 1, 1200)].join("\n")],
  ]);
  const antes = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(dir, "viejo.csv"), antes, antes);
  const a = new Almacen(dir);
  await a.actualizar();
  assert.equal(calcularInforme(a, {}).resumen.ventaNeta, 1200);
});
