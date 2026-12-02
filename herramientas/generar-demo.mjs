// Genera datos FICTICIOS con el mismo formato del export de ventas de Syscafé
// (CSV1) y una tabla de formas de pago, para probar sin datos reales.
//
// Uso: node herramientas/generar-demo.mjs [carpeta] [dias] [filasPorDia]
import fs from "node:fs";
import path from "node:path";

const carpeta = path.resolve(process.argv[2] || "datos-demo");
const dias = Number(process.argv[3] || 30);
const filasPorDia = Number(process.argv[4] || 1500);
fs.mkdirSync(carpeta, { recursive: true });

const ENCABEZADO = "empresanit,vtasdevol,tipo,numero,ano,mes,dia,hora,plazo,fechaven,listaprecio,fpago,nitcc,codcliente,razonsocial,nombrecomercial,codigosubcliente,nombresubcliente,ccvendedor,codvendedor,nombrevendedor,nroexterno,detallegeneral,observaciones,referencia,servicio,detalle,descripcion,cant,vrunit,vrtotal,sugerido,tariva,piva,vriva,vripocon,costounitario,costototal,vrdescto,pdto,pdtoe,bodegacodigo,bodeganombre,tallaid,tallacod,lote,ref1,ref2,ref3,ref4,ccosto,sccosto,latitud,longitud,ciudad,dpto,zona,direccion,telefono1,telefono2,telefono3,telefonomovil,email,clientecodigo,clienteregimen,clientedeclara,clientertefte,clienteautrte,clienterteica,clientegrupo,clientesubgrupo,motivodevol,nitmandante,nitagente,nittransporta,afectadoc,articuloref2,articulorefprove,articulocodigo,articuloundmed,articuloundmedcod,articulomedida,articuloundembalaje,articulopeso,articuloserial,articulocosto,articulolinea,articulogrupo,articulosubgrupo,articulogrupro,articulomarca,articuloclase,vrretfte,vrcargos,vrdesctos,agente,nomagente,vribua,vricui".split(",");
const NUMERICOS = new Set("empresanit dia plazo cant vrunit vrtotal sugerido piva vriva vripocon costounitario costototal vrdescto pdto pdtoe latitud longitud articulomedida articuloundembalaje articulopeso articulocosto vrretfte vrcargos vrdesctos vribua vricui".split(" "));
const LOGICOS = new Set("clientedeclara clientertefte clienteautrte clienterteica".split(" "));

// Semilla fija: los mismos datos en cada corrida.
let semilla = 42;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
const elegir = (lista) => lista[Math.floor(azar() * lista.length)];
const pesado = (lista) => { // [valor, peso]
  const total = lista.reduce((s, [, p]) => s + p, 0);
  let r = azar() * total;
  for (const [v, p] of lista) if ((r -= p) <= 0) return v;
  return lista[0][0];
};

const ARTICULOS = [
  ["10001", "PAN TAJADO GRANDE", 7200, "PRODUCTO TERMINADO", "PANADERIA", 0],
  ["10002", "PAN HAMBURGUESA X6", 6300, "PRODUCTO TERMINADO", "INDUSTRIAL", 0],
  ["10003", "PAN PERRO X6", 6800, "PRODUCTO TERMINADO", "INDUSTRIAL", 0],
  ["10004", "PAN BRIOCHE", 7500, "PRODUCTO TERMINADO", "PANADERIA", 0],
  ["10005", "CROISSANT", 3500, "PRODUCTO TERMINADO", "PANADERIA", 0],
  ["10006", "PAN DE BONO", 2500, "PRODUCTO TERMINADO", "PANADERIA", 0],
  ["10007", "ALMOJABANA", 2500, "PRODUCTO TERMINADO", "PANADERIA", 0],
  ["10008", "TORTA DE CHOCOLATE PORCION", 6500, "PRODUCTO TERMINADO", "PASTELERIA", 0],
  ["10009", "TORTA DE ZANAHORIA PORCION", 6000, "PRODUCTO TERMINADO", "PASTELERIA", 0],
  ["10010", "PASABOCAS SURTIDOS", 9000, "PRODUCTO TERMINADO", "PASTELERIA", 0],
  ["20001", "CAFE TINTO", 2000, "BEBIDAS", "CAFETERIA", 0],
  ["20002", "CAFE CON LECHE", 3500, "BEBIDAS", "CAFETERIA", 0],
  ["20003", "CHOCOLATE CALIENTE", 4000, "BEBIDAS", "CAFETERIA", 0],
  ["20004", "JUGO NATURAL", 5500, "BEBIDAS", "CAFETERIA", 0],
  ["20005", "GASEOSA 400ML", 3800, "BEBIDAS", "REVENTA", 19],
  ["20006", "AGUA 600ML", 2800, "BEBIDAS", "REVENTA", 19],
];
const PUNTOS = [ // bodega, nombre, caja (fpago efectivo), vendedores, peso
  ["P01", "PUNTO CENTRO", "002", ["CAJERO CENTRO MAÑANA", "CAJERO CENTRO TARDE"], 4],
  ["P02", "PUNTO NORTE", "008", ["CAJERO NORTE MAÑANA", "CAJERO NORTE TARDE"], 3],
  ["P03", "PUNTO SUR", "009", ["CAJERO SUR"], 2],
  ["IB1", "RUTA INDUSTRIAL 1", "014", ["VENDEDOR RUTA 1"], 2],
];
const MEDIOS = [["015", 18], ["016", 4], ["017", 5], ["018", 6], ["020", 14]];
const CLIENTES_RUTA = Array.from({ length: 40 }, (_, i) => [String(900000000 + i * 7919), `CLIENTE FICTICIO ${i + 1} SAS`, `NEGOCIO DEMO ${i + 1}`]);

const formatear = (campo, v) => {
  if (v === undefined || v === null) v = NUMERICOS.has(campo) ? 0 : LOGICOS.has(campo) ? "F" : "";
  if (NUMERICOS.has(campo)) return Number(v).toFixed(2);
  if (LOGICOS.has(campo) || campo === "fechaven") return String(v);
  return `"${String(v).replace(/"/g, '""')}"`;
};

const hoy = new Date("2026-07-31T00:00:00");
let consecutivo = 50000;
let totalFilas = 0;

for (let d = dias - 1; d >= 0; d--) {
  const fecha = new Date(hoy);
  fecha.setDate(hoy.getDate() - d);
  const iso = fecha.toISOString().slice(0, 10);
  const [ano, mes, dia] = iso.split("-");
  const finDeSemana = fecha.getDay() === 0 || fecha.getDay() === 6;
  const meta = Math.round(filasPorDia * (finDeSemana ? 1.25 : 1) * (0.85 + azar() * 0.3));
  const lineas = [ENCABEZADO.join(",") + "\t"];
  let filasDia = 0;

  while (filasDia < meta) {
    const [bodega, bodegaNombre, caja, vendedores, ] = pesado(PUNTOS.map((p) => [p, p[4]]));
    const esRuta = bodega === "IB1";
    // Horas: picos en desayuno (7-9) y tarde (16-18); la ruta trabaja de 7 a 14.
    const hora = esRuta ? 7 + Math.floor(azar() * 7) : pesado([[6, 3], [7, 8], [8, 9], [9, 6], [10, 4], [11, 4], [12, 5], [13, 4], [14, 3], [15, 4], [16, 7], [17, 8], [18, 6], [19, 4], [20, 2]]);
    const minuto = Math.floor(azar() * 60);
    const fpago = esRuta ? pesado([["006", 6], ["020", 2], [caja, 2]]) : pesado([[caja, 55], ...MEDIOS]);
    const cliente = esRuta ? elegir(CLIENTES_RUTA) : ["222222222", "CLIENTES VARIOS/CONSUMIDOR FINAL", ""];
    const esDevolucion = azar() < 0.01;
    const items = esRuta ? 2 + Math.floor(azar() * 4) : 1 + Math.floor(azar() * 3);
    const numero = String(++consecutivo).padStart(10, "0");
    const tipo = esDevolucion ? "DEV" : esRuta ? "AFE" : "POS";

    for (let k = 0; k < items; k++) {
      const [referencia, detalle, precio, linea, grupo, piva] = esRuta ? elegir(ARTICULOS.slice(0, 4)) : elegir(ARTICULOS);
      const cant = esRuta ? 5 + Math.floor(azar() * 40) : 1 + Math.floor(azar() * 4);
      const pdto = azar() < 0.05 ? 10 : 0;
      const vrunit = precio * (1 - pdto / 100);
      const vrtotal = vrunit * cant;
      const fila = {
        empresanit: 900000001, vtasdevol: esDevolucion ? "DEVOLUCION" : "VENTA", tipo, numero, ano, mes, dia: Number(dia),
        hora: `${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")}`, fechaven: iso, fpago,
        nitcc: cliente[0], razonsocial: cliente[1], nombrecomercial: cliente[2],
        nombrevendedor: elegir(vendedores), referencia, detalle, cant, vrunit, vrtotal, sugerido: precio,
        tariva: piva ? "019" : "001", piva, vriva: vrtotal * piva / 100, vrdescto: (precio - vrunit) * cant, pdto,
        bodegacodigo: bodega, bodeganombre: bodegaNombre, ciudad: "Ciudad Demo", dpto: "Departamento Demo",
        clienteregimen: "S", articulolinea: linea, articulogrupo: grupo,
      };
      lineas.push(ENCABEZADO.map((c) => formatear(c, fila[c])).join(",") + "\t");
      filasDia++;
    }
  }
  // Syscafé/VFP escribe en Windows-1252; latin1 es equivalente para estos textos.
  fs.writeFileSync(path.join(carpeta, `vtas_${ano}${mes}${dia}.csv`), lineas.join("\r\n") + "\r\n", "latin1");
  totalFilas += filasDia;
}

const FORMAS = [
  ["001", "CAJA PRINCIPAL", 1, 1, 0, 0], ["002", "CAJA PUNTO CENTRO", 1, 1, 0, 0], ["008", "CAJA PUNTO NORTE", 1, 1, 0, 0],
  ["009", "CAJA PUNTO SUR", 1, 1, 0, 0], ["014", "CAJA RUTA INDUSTRIAL", 1, 1, 0, 0],
  ["015", "BANCO TARJETA DEBITO/TRANSFERENCIA", 1, 0, 1, 0], ["016", "BANCO TARJETA CREDITO", 1, 0, 1, 0],
  ["017", "QR BANCO", 1, 0, 1, 0], ["018", "DATAFONO", 1, 0, 1, 0], ["020", "BILLETERA DIGITAL", 1, 0, 1, 0],
  ["006", "CUENTAS POR COBRAR", 2, 0, 0, 1], ["010", "ANTICIPO REDIMIDO", 4, 0, 0, 0],
];
const b = (v) => (v ? "VERDADERO" : "FALSO");
const tabla = ["codigo\tdetalle\ttipo\tescaja\tesbanco\tescxc", ...FORMAS.map(([c, d, t, caja, banco, cxc]) => [c, d, t, b(caja), b(banco), b(cxc)].join("\t"))];
fs.writeFileSync(path.join(carpeta, "formas-pago.csv"), tabla.join("\r\n") + "\r\n", "latin1");

console.log(`Generados ${dias} archivos con ${totalFilas.toLocaleString("es-CO")} filas en ${carpeta}`);
