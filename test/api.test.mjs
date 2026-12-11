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

test("repara el JSON tal como lo manda Gestion4 (comentarios && y llaves dobles en ingreso)", async () => {
  const { parsearJsonGestion4 } = await import("../lib/receptor.mjs");
  const crudo = '[\t{\r\n\t\t"clasedoc":"FV",\t\t&&2026-12-03:AZ:FIX comentario con "comillas" y {llaves}\r\n' +
    '\t\t"detalle":"PAN && QUESO",\r\n\t\t"hora":"10:09",\t&&2026-12-03:AZ:hora\r\n' +
    '\t    "ingreso": {\t\t{\r\n\t\t\t"vrretef":0,\r\n\t\t\t"desctos":9305\r\n\t\t}},\r\n\t    "fpagos": [\t\t{\r\n\t\t\t"codigo":"006","valor":10\r\n\t\t}]\r\n\t}]';
  const { datos, reparado } = parsearJsonGestion4(crudo);
  assert.equal(reparado, true);
  assert.equal(datos[0].detalle, "PAN && QUESO"); // dentro de texto no es comentario
  assert.equal(datos[0].ingreso.desctos, 9305);
  assert.equal(datos[0].fpagos[0].codigo, "006");
  assert.deepEqual(parsearJsonGestion4('[{"a":1}]'), { datos: [{ a: 1 }], reparado: false });
});

test("el descuento global de la factura se reparte en los ítems", async () => {
  const { receptor, almacen } = await preparar();
  const d = doc("FV", "FEA", "764", "07:37", [{ codigo: "001", valor: 176795 }], [["A", 1, 100000], ["B", 1, 86100]]);
  d.vrtotal = 176795;
  await receptor.recibirDocumentos([d]);
  await almacen.actualizar();
  const res = calcularInforme(almacen, {});
  assert.ok(Math.abs(res.resumen.totalFacturado - 176795) < 0.01);
  assert.equal(res.resumen.efectivo, 176795);
  assert.equal(res.porTipo[0].tipo, "FEA");
});

test("campos nuevos del PRG: bodega real con nombre, línea, grupo, costo, motivo y recaudos", async () => {
  const { dir, receptor, almacen } = await preparar();
  const item = (extra) => ({ referencia: "A", servicio: null, detalle: "PAN", cant: 2, vrtotal: 1000, vriva: 0, vrico: 0, bodega: "", ...extra });
  await receptor.recibirDocumentos([
    doc("FV", "FV5", "1", "10:00", [{ codigo: "001", valor: 1000 }], [], {
      items: [item({ bodegamov: "005", bodeganom: "PUNTO SALADO", linea: "PRODUCTO TERMINADO", grupo: "PANADERIA", costoart: 300 })],
    }),
    doc("FV", "FV9", "1", "11:00", [{ codigo: "006", valor: 1000 }], [], {
      items: [item({ bodegamov: "IB1", bodeganom: "RUTA IBAGUE 1", linea: "PRODUCTO TERMINADO", grupo: "PANADERIA", costoart: 0 })],
    }),
    doc("DV", "DZ1", "1", "12:00", [{ codigo: "001", valor: 500 }], [], {
      motivodevol: "PRODUCTO VENCIDO",
      items: [item({ cant: 1, vrtotal: 500, bodegamov: "005", bodeganom: "PUNTO SALADO", linea: "PRODUCTO TERMINADO", grupo: "PANADERIA", costoart: 300 })],
    }),
  ]);
  const r = await receptor.recibirRecaudos([{
    clasedoc: "RC", tipo: "RC1", numero: "7", fecha: "2026-09-08", hora: "15:00", anulado: false, vrtotal: 800,
    cliente: { nit: "9", nom1: "TIENDA" }, vendedor: null, fpagos: [{ codigo: "020", valor: 800 }],
    lineas: [
      { codpuc: "130505", credito: 600, debito: 0, docrela: "FV90000000001", escxc: true },
      { codpuc: "280505", credito: 200, debito: 0, esanticipo: true },
      { codpuc: "112005", credito: 0, debito: 800, esbanco: true },
    ],
  }]);
  assert.equal(r.aceptados, 1);
  assert.ok(fs.existsSync(path.join(dir, "api", "recaudos-2026-09-08.json")));
  await almacen.actualizar();
  const inf = calcularInforme(almacen, {});
  assert.deepEqual(inf.porPunto.map((b) => [b.codigo, b.nombre, b.total]), [["005", "PUNTO SALADO", 500]]);
  assert.deepEqual(inf.porRuta.map((b) => b.codigo), ["IB1"]);
  // Horas por punto (para la hoja de detalle de la app): venta a las 10 y devolución a las 12.
  const salado = inf.porPunto[0];
  assert.equal(salado.horas.length, 24);
  assert.deepEqual([salado.horas[10], salado.horas[12]], [1000, -500]);
  assert.equal(salado.horas.reduce((a, b) => a + b, 0), salado.total);
  assert.equal(inf.porLinea[0].nombre, "PRODUCTO TERMINADO");
  assert.equal(inf.porGrupoArt[0].nombre, "PANADERIA");
  assert.deepEqual(inf.porMotivo.map((m) => [m.nombre, m.total]), [["PRODUCTO VENCIDO", -500]]);
  // Margen solo sobre lo que trae costo: ventas 1000 - 500 con costo 600 - 300.
  assert.equal(inf.resumen.ventasConCosto, 500);
  assert.equal(inf.resumen.costo, 300);
  assert.equal(inf.resumen.margen, 0.4);
  // Recaudo: 800 por banco, 600 a cartera y 200 de anticipo; suma a la plata recibida.
  assert.deepEqual([inf.resumen.recaudos.total, inf.resumen.recaudos.bancos, inf.resumen.recaudos.cartera, inf.resumen.recaudos.anticipo], [800, 800, 600, 200]);
  assert.equal(inf.resumen.ingresosVentas, 1000 - 500);
  assert.equal(inf.resumen.ingresos, 500 + 800);
  // Con filtro de punto los recaudos no aplican (no tienen bodega).
  assert.equal(calcularInforme(almacen, { bodega: "005" }).resumen.recaudos.total, 0);
  // Se recargan desde disco.
  const otro = new Receptor(dir);
  await otro.cargar();
  assert.equal(otro.recaudos.size, 1);
});
