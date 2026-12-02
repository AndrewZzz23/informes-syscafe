import { test } from "node:test";
import assert from "node:assert/strict";
import { ParserCsv } from "../lib/csv.mjs";

function parsear(texto, trozos = 1) {
  const filas = [];
  const p = new ParserCsv((f) => { filas.push(f); });
  const tam = Math.ceil(texto.length / trozos);
  for (let i = 0; i < texto.length; i += tam) p.push(texto.slice(i, i + tam));
  p.fin();
  return filas;
}

test("lee comillas, comas internas, comillas escapadas y el tabulador final", () => {
  const texto = 'a,b,c,d\t\r\n901,"VENTA","X, \"\"Y\"\"",6.00\t\r\n902,"",-  -,T\t\r\n';
  const esperado = [["a", "b", "c", "d"], ["901", "VENTA", 'X, "Y"', "6.00"], ["902", "", "-  -", "T"]];
  assert.deepEqual(parsear(texto), esperado);
  // Partido en trozos que cortan comillas y líneas a la mitad, da lo mismo.
  for (const n of [2, 3, 7, 13, texto.length]) assert.deepEqual(parsear(texto, n), esperado);
});

test("detecta tabulador como separador", () => {
  assert.deepEqual(parsear("codigo\tdetalle\n001\tCAJA\n"), [["codigo", "detalle"], ["001", "CAJA"]]);
});

test("sin salto de línea al final", () => {
  assert.deepEqual(parsear("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
});
