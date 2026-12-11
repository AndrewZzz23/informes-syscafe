# Informes Syscafé

Muestra en el navegador los informes de ventas e ingresos por rango de fechas y de horas, con
los datos de Syscafé. Los recibe de dos formas (se pueden usar juntas):

- **API (recomendado):** el scheduler de Gestion4 (Exportador Contab -> API) le envía los
  documentos por `PUT`. Trae las formas de pago reales de cada factura (`fpagos[]`, divididas
  por medio) y si está anulada.
- **CSV:** lee los archivos que deja el módulo `EXPORT` en una carpeta.

Es un solo programa en Node.js, sin base de datos ni dependencias. Los documentos del API se
guardan en `<carpeta>/api/documentos-AAAA-MM-DD.json` (uno por día); los CSV se vuelven a leer
solo cuando cambian.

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

## App del celular

En el celular, con el wifi del negocio, abre `http://<IP de este PC>:<puerto>/app` (la IP
sale al arrancar el programa). Tiene cuatro pestañas: **Hoy** (ventas, puntos, horas y lo más
importante), **Puntos** (puntos de venta y rutas, con el detalle de cada uno), **Productos** y
**Plata** (plata recibida, cómo pagaron y recaudos). Cada una se ve por día, 7 días o mes.

Para dejarla como app: en iPhone, Safari → Compartir → *Agregar a inicio*; en Android,
Chrome → menú → *Agregar a la pantalla principal*. Se actualiza sola cada 2 minutos y al
volver a abrirla. No pide clave: úsala solo dentro de la red del negocio.

## Requisitos

[Node.js](https://nodejs.org) 20 o superior (versión LTS).

## Probar con datos ficticios

```
npm run demo
```

Genera 30 días de ventas ficticias en `datos-demo/` y abre el servidor en http://localhost:5000.

## Usarlo con el API de Gestion4

1. Copia `config.ejemplo.json` como `config.json`, pon la carpeta de datos y un `token` largo.
2. Inicia el programa (`iniciar.cmd`). La consola muestra la IP del PC.
3. En el scheduler de Gestion4:

   ```
   m.url           = 'http://IP-DEL-PC:5000/gestion4'
   m.token         = 'el mismo token de config.json'
   m.senddocsdesde = 8        && días que reenvía en cada corrida (30 = mes)
   ```

   Recibe `SendDocument` (y `SendArticulos`, para el grupo de cada artículo). `SendStock` y
   `SendCliente` se responden con 200 y se ignoran, para que Gestion4 no aborte la rutina.

- Cada documento se reemplaza por `tipo` + `numero`: el reenvío de los últimos días no duplica.
- Ventas = `clasedoc` `FV`; devoluciones = `DV` (restan); pedidos (`PE`) y anulados no cuentan.
- La hora sale del campo `hora` (`HH:MM`).
- El token se acepta en `Authorization: Bearer ...` (también `Authorization: ...` solo, o en las
  cabeceras `jwtoken`, `jwt`, `token`, `x-token` o `x-api-key`). La primera petición deja en la
  consola los nombres de las cabeceras que llegaron, para confirmar cuál usa Gestion4.
- Si un documento llega por API y también está en un CSV, cuenta el del API.
- `formas-pago.csv` (ver abajo) sigue haciendo falta para clasificar los códigos de `fpagos`.
- Los nombres de bodega y la línea de cada artículo se toman de los CSV si los hay; si no, se
  muestra el código de bodega y el grupo que llegó por `SendArticulos`.

### Problemas conocidos del PRG de Gestion4 (diciembre 2026)

Visto con envíos reales. El programa los tolera, pero conviene corregirlos en el PRG:

- **JSON inválido por comentarios:** los `&& 2026-12-03:AZ:...` quedaron dentro de la plantilla
  `TEXT ... ENDTEXT` y salen en el JSON. Van fuera de la plantilla.
- **JSON inválido en `ingreso`:** sale `"ingreso": { { ... }}` (llaves dobles). Sobra el par de
  llaves de la plantilla alrededor del objeto.
- **`fechaven`** llega como `MM-DD-AAAA` (`07-13-2026`), no `MM/DD/YY` como dice la
  documentación. El programa no la usa.
- **`hora` sale de `document.fechar`** (fecha de registro). En pocos documentos ese día no es el
  de `fecha` (se registraron otro día), y la hora es la del registro.
- El `vrtotal` de la factura ya descuenta el descuento global (`ingreso.desctos`), que los ítems
  no traen: el programa lo reparte en proporción entre los ítems.

## Usarlo con el CSV de Syscafé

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
- Ingresos por forma de pago: con el API se usan los valores de `fpagos[]`, que vienen
  divididos por medio. Con el CSV cada factura trae una sola forma de pago, así que si se pagó
  con varios medios el reparto es aproximado.
- El filtro de línea no afecta los totales por forma de pago (los pagos son de la factura,
  no de cada artículo).
- Archivos en UTF-8 o Windows-1252; separador coma, punto y coma o tabulador.

## Pruebas

```
npm test
```
