# Informes Syscafé

Lee los CSV de ventas que exporta Syscafé (módulo `EXPORT`) y muestra en el navegador
los informes de ventas e ingresos por rango de fechas y de horas.

Es un solo programa en Node.js, sin base de datos ni dependencias: cada consulta revisa
la carpeta de exportación y vuelve a leer solo los archivos que cambiaron.

## Informes

- **Ingresos** (efectivo + bancos y electrónicos), **ventas a crédito**, total facturado,
  venta neta, facturas, ticket promedio y devoluciones.
- Ventas **por hora** del día y **por día**.
- Por grupo de pago, por forma de pago (cada caja y cada medio), por bodega o punto de venta,
  por vendedor, por línea, artículos más vendidos y clientes que más compran.
- Lista de facturas.
- Cada tabla se exporta a Excel (CSV con `;` y coma decimal).

Filtros: fechas, rango de horas (se aplica a cada día; si la hora inicial es mayor que la
final, cruza la medianoche), bodega, vendedor, grupo de pago, forma de pago y línea.

## Requisitos

[Node.js](https://nodejs.org) 20 o superior (versión LTS).

## Probar con datos ficticios

```
npm run demo
```

Genera 30 días de ventas ficticias en `datos-demo/` y abre el servidor en http://localhost:5000.

## Usarlo con Syscafé

1. **Configura el export** para que deje los archivos en una carpeta local:

   ```
   m.ruta     = 'C:\Syscafe\export\'
   m.filenames = 'D'                   && agrega la fecha al nombre del archivo
   m.desde    = DATE()                 && solo hoy
   m.hasta    = DATE()
   m.ventas   = .T.                    && los demás en .F.
   ```

   Prográmalo en el programador de tareas cada 15–30 minutos. Para el día anterior completo
   (por si se anula o corrige algo después), agrega una tarea nocturna con `DATE()-1`.

2. **Formas de pago.** Exporta de Syscafé la tabla de formas de pago y guárdala como
   `formas-pago.csv` en la misma carpeta. Se usan las columnas `codigo`, `detalle`, `tipo`,
   `escaja`, `esbanco` y `escxc` para clasificar cada código en Efectivo, Bancos y
   electrónicos, Crédito o Anticipos. Los códigos que falten aparecen como "Sin clasificar".

3. **Configura la carpeta**: copia `config.ejemplo.json` como `config.json` y pon la ruta.

4. **Inicia** con doble clic en `iniciar.cmd` (o `npm start`). La consola muestra la
   dirección para abrir desde ese PC y desde otros equipos de la misma red.

## Cómo interpreta los datos

- Cada fila del CSV es una línea de factura. El documento es `tipo` + `numero`.
- Fecha = `ano`/`mes`/`dia`; hora = `hora` (HH:MM).
- `vtasdevol` distinto de `VENTA` es devolución y siempre resta.
- Venta neta = `vrtotal`. Total = `vrtotal` + `vriva` + `vripocon`.
- Si una factura aparece en varios archivos, cuenta la del archivo modificado más reciente.
- Ingresos se calculan con la forma de pago de cada factura. Si en Syscafé una factura
  se paga con varios medios, el export trae uno solo, así que el reparto por medio de pago es
  aproximado. Para cuadrar caja exacta haría falta el export de recaudos o el contable.
- Archivos en UTF-8 o Windows-1252; separador coma, punto y coma o tabulador.

## Pruebas

```
npm test
```
