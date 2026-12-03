import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Almacen } from "../lib/datos.mjs";
import { Receptor } from "../lib/receptor.mjs";
import { calcularInforme, listarFacturas } from "../lib/informe.mjs";

const FORMAS = "codigo\tdetalle\ttipo\tescaja\tesbanco\tescxc\n001\tCAJA\t1\tVERDADERO\tFALSO\tFALSO\n020\tNEQUI\t1\tFALSO\tVERDADERO\tFALSO\n006\tCXC\t2\tFALSO\tFALSO\tVERDADERO\n";

const doc = (clasedoc, tipo, numero, hora, fpagos, items, extra = {}) => ({
  clasedoc, tipo, numero, noext: "", fecha: "2026-09-08", fechahora: `2026-09-08 ${hora}:00`, hora, fechaven: "09/08/26",
  anulado: false, vrtotal: 0, detalle: "", obs: "",
  cliente: { nit: "1", nom1: "CLIENTE", nombrec: "" }, vendedor: { nit: "2", nom1: "ANA", ape1: "PEREZ" },
  ingreso: null, fpagos, items: items.map(([ref, cant, vrtotal, vriva = 0]) => ({ referencia: ref, servicio: null, detalle: "ART " + ref, cant, vrtotal, vriva, vrico: 0, bodega: "001" })),
  ...extra,
});

async function preparar(csv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "informes-api-"));
  fs.writeFileSync(path.join(dir, "formas-pago.csv"), FORMAS);
  if (csv) fs.writeFileSync(path.join(dir, "vtas.csv"), csv);
  const receptor = new Receptor(dir);
  await receptor.cargar();
  return { dir, receptor, almacen: new Almacen(dir, receptor) };
}

test("pagos divididos, anulados, pedidos y devoluciones", async () => {
  const { receptor, almacen } = await preparar();
  const r = await receptor.recibirDocumentos([
    doc("FV", "FV1", "1", "08:15", [{ codigo: "001", valor: 600 }, { codigo: "020", valor: 590 }], [["A", 2, 1000, 190]]),
    doc("FV", "FV1", "2", "15:00", [{ codigo: "006", valor: 3000 }], [["B", 1, 3000]]),
    doc("FV", "FV1", "3", "16:00", [{ codigo: "001", valor: 999 }], [["A", 1, 999]], { anulado: true }),
    doc("PE", "PED", "1", "09:00", [{ codigo: "001", valor: 5000 }], [["A", 5, 5000]]),
    doc("DV", "DV1", "1", "17:00", [{ codigo: "001", valor: 500 }], [["A", 1, 500]]),
  ]);
  assert.equal(r.aceptados, 5);
  await almacen.actualizar();
  const res = calcularInforme(almacen, {}).resumen;
  assert.equal(res.ventaNeta, 1000 + 3000 - 500);
  assert.equal(res.facturas, 2);
  assert.equal(res.efectivo, 600 - 500);
  assert.equal(res.bancos, 590);
  assert.equal(res.credito, 3000);
  assert.equal(res.devoluciones, 500);
  // Filtro por hora sobre el campo hora del API.
  assert.equal(calcularInforme(almacen, { horaDesde: "08:00", horaHasta: "09:00" }).resumen.ingresos, 1190);
  const f = listarFacturas(almacen, {}).find((x) => x.numero === "1" && x.tipo === "FV1");
  assert.equal(f.formaPago, "CAJA + NEQUI");
  assert.equal(calcularInforme(almacen, {}).porVendedor[0].nombre, "ANA PEREZ");
});

test("se reemplaza por tipo + numero, persiste en disco y gana sobre el CSV", async () => {
  const csv = 'empresanit,vtasdevol,tipo,numero,ano,mes,dia,hora,fpago,nombrevendedor,referencia,detalle,cant,vrtotal,vriva,vripocon,bodegacodigo,bodeganombre,articulolinea\n' +
    '1,"VENTA","FV1","1","2026","09",8.00,"08:15","001","ANA","A","ART A",1.00,700.00,0.00,0.00,"001","PUNTO UNO","PAN"\n' +
    '1,"VENTA","FV1","9","2026","09",8.00,"10:00","001","ANA","A","ART A",1.00,100.00,0.00,0.00,"001","PUNTO UNO","PAN"\n';
  const { dir, receptor, almacen } = await preparar(csv);
  await receptor.recibirDocumentos([doc("FV", "FV1", "1", "08:15", [{ codigo: "001", valor: 1000 }], [["A", 1, 1000]])]);
  await receptor.recibirDocumentos([doc("FV", "FV1", "1", "08:15", [{ codigo: "001", valor: 1200 }], [["A", 1, 1200]])]);
  await almacen.actualizar();
  let res = calcularInforme(almacen, {});
  assert.equal(res.resumen.ventaNeta, 1200 + 100); // FV1-1 del API (reemplazado), FV1-9 del CSV
  assert.equal(res.porBodega[0].nombre, "PUNTO UNO"); // nombre de bodega aprendido del CSV
  assert.equal(res.porLinea[0].nombre, "PAN");

  // Al reiniciar el programa, los documentos se leen de los archivos JSON.
  const otro = new Receptor(dir);
  await otro.cargar();
  assert.equal(otro.docs.size, 1);
  assert.ok(fs.existsSync(path.join(dir, "api", "documentos-2026-09-08.json")));
});
