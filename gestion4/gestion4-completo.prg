&& PARAMETROS SETUP SCRIPT

&& -----------------------
m.url			= ''
m.token 		= ''
m.recrequest	= 100
m.sendarticulos = .f.
m.sendstock		= .f.
m.sendclientes	= .f.
m.sendpedidos	= .f.
m.sendfacturas	= .f.
m.senddevols	= .f.
m.senddocsdesde = 8
m.incluirpos	= .f.	&&2026-12-11:AZ:.t. = manda tambien POS y externos (como el EXPORT)
m.sendrecaudos	= .f.	&&2026-12-11:AZ:.t. = manda los recibos de caja (RC) a SendRecaudos
m.fechahasta	= {}	&&2026-12-11:AZ:fecha final de documentos y recaudos; vacia = hoy. Desde = fechahasta - senddocsdesde
&& -----------------------
oScheduler.SetupScript()
oScheduler.OpenDataBase()

IF EMPTY(m.token) OR EMPTY(m.url)
	oScheduler.log('Error en parámetros de conexion')
	RETURN .f.
ENDIF

m.ohttp = NEW('oHttp')
m.ohttp.pasivo = .t.

IF m.sendarticulos
	sendarticulos()
ENDIF

IF m.sendstock
	sendstock()
ENDIF

IF m.sendclientes
	sendclientes()
ENDIF

IF m.sendpedidos
	senddocuments('PE')
ENDIF

IF m.sendfacturas
	senddocuments('FV')
ENDIF

IF m.senddevols
	senddocuments('DV')
ENDIF

IF m.sendrecaudos		&&2026-12-11:AZ:recibos de caja
	sendrecaudos()
ENDIF

&& ------------------------------------------
FUNCTION enviar(verbo_, ruta_, jsonbody_, i_)
&& ------------------------------------------
IF i_ >= m.recrequest OR i_ < 0
	i_ = 0
	IF !EMPTY(jsonbody_)
		jsonbody_ = '[' + jsonbody_ + ']'
		IF !send(verbo_,ruta_,jsonbody_)
			ERROR m.ohttp.msgerror
		ENDIF
		jsonbody_ = ''
	ENDIF
ENDIF

&& -----------------------------
PROCEDURE send(verb_,rut_,body_)
&& -----------------------------
m.ohttp.reset()
m.ohttp.url 		= addslash(m.url)+rut_
m.ohttp.verbo 		= verb_
m.ohttp.jwtoken 	= m.token
m.ohttp.tipows 		= 'JSON'
m.ohttp.request 	= EVL(body_,'')
m.rpta = m.ohttp.send()
IF m.rpta != 200
	oScheduler.log('ERROR : '+m.ohttp.statustextx)
	oScheduler.log(m.ohttp.verbo+' '+m.ohttp.url)
	oScheduler.log(m.ohttp.request)
ENDIF
RETURN rpta = 200


&& -----------------------------
FUNCTION fechalog(fecha_)
&& -----------------------------
&& 2026-12-11:AZ:fecha legible para el log (AAAA-MM-DD)
RETURN TRANSFORM(DTOS(fecha_),"@R 9999-99-99")


&& ======================
PROCEDURE sendarticulos()
&& ======================
oScheduler.log('ACCION : Enviando articulos')
STORE 0 TO i,x
jsonbody = ''
USE contab!articulo IN 0 ALIAS articulo ORDER TAG referencia SHARED AGAIN
USE contab!marca IN 0 ALIAS marca ORDER TAG codigo SHARED AGAIN
USE contab!precio IN 0 ALIAS precio ORDER TAG codigo SHARED AGAIN
USE contab!artpre IN 0 ALIAS artpre ORDER TAG referencia SHARED AGAIN
USE contab!tariva IN 0 ALIAS tariva ORDER TAG codigo SHARED AGAIN
USE contab!grupo IN 0 ALIAS grupo ORDER TAG codigo SHARED AGAIN 		&&2025-11-12:DB:263502:Se agrega tabla grupo
USE contab!subgrupo IN 0 ALIAS subgrupo ORDER TAG codigo SHARED AGAIN 	&&2025-11-12:DB:263502:Se agrega tabla subgrupo
SELECT articulo
SCAN FOR EMPTY(articulo.tipo) AND articulo.ecommerce
	i = i + 1
	x = x + 1
	=SEEK(articulo.marca,'marca','codigo')
	addcoma(@jsonbody)
	_precios = ''
	IF SEEK(articulo.referencia,'artpre','referencia')
		DO WHILE articulo.referencia = artpre.referencia
			IF SEEK(artpre.precio,'precio','codigo')
				addcoma(@_precios)
				TEXT TO _precios ADDITIVE NOSHOW TEXTMERGE
			    {
					<<jsonv("referencia",artpre.referencia)>>,
					<<jsonv("precio",artpre.precio)>>,
					<<jsonv("valor",artpre.valor)>>,
					<<jsonv("valorpos",artpre.valorpos)>>
			    }
				ENDTEXT
			ENDIF
			SKIP IN artpre
		ENDDO
	ENDIF
	_precios = IIF(!EMPTY(_precios),'[' + _precios + ']','null')
	_tariva = 'null'
	IF SEEK(articulo.tariva,'tariva','codigo')
		TEXT TO _tariva NOSHOW TEXTMERGE
	    {
			<<jsonv("codigo",tariva.codigo)>>,
			<<jsonv("nombre",tariva.nombre)>>,
			<<jsonv("piva",tariva.piva)>>,
			<<jsonv("inc",tariva.inc)>>,
			<<jsonv("excluido",tariva.excluido)>>
	    }
		ENDTEXT
	ENDIF
	_marca = 'null'
	IF SEEK(articulo.marca,'marca','codigo')
		TEXT TO _marca NOSHOW TEXTMERGE
	    {
			<<jsonv("codigo",marca.codigo)>>,
			<<jsonv("nombre",marca.nombre)>>
	    }
		ENDTEXT
	ENDIF
	&&2025-11-12:DB:263502:Se agrega inicializa variable subgrupo con estructura json para grupo
	_grupo = 'null'
	IF SEEK(articulo.grupo,'grupo','codigo')
		TEXT TO _grupo NOSHOW TEXTMERGE
		{
			<<jsonv("codigo",grupo.codigo)>>,
			<<jsonv("nombre",grupo.nombre)>>
		}
		ENDTEXT
	ENDIF
	&&2025-11-12:DB:263502:Se agrega inicializa variable subgrupo con estructura json para subgrupo
	_subGrupo = 'null'
	IF SEEK(articulo.subGrupo,'subgrupo','codigo')
		TEXT TO _subGrupo NOSHOW TEXTMERGE
		{
			<<jsonv("codigo",subGrupo.codigo)>>,
			<<jsonv("nombre",subGrupo.nombre)>>
		}
		ENDTEXT
	ENDIF
	&&2025-11-12:DB:263502: Módulo GESTIO4: exportador Gestion4/Se agrega tres campos adicionales, grupo,subgrupo,embalaje al jsonbody.
	*--- 2026-01-29:JS:275319-258829:Se agrega cantembala-refprovee-undmedida ---*
	TEXT TO jsonbody NOSHOW TEXTMERGE ADDITIVE
	{
		<<jsonv("referencia",articulo.referencia)>>,
		<<jsonv("codigo",articulo.codigo)>>,
		<<jsonv("detalle",articulo.detalle)>>,
		<<jsonv("sugerido",articulo.sugerido)>>,
		<<jsonv("sugeridopos",articulo.sugeridop)>>,
        "activo": <<IIF(!articulo.inactivo,'true','false')>>,
	    "precios": <<_precios>>,
		"tariva" : <<_tariva>>,
		"marca" : <<_marca>>,
		"grupo": <<_grupo>>,
		"subgrupo": <<_subgrupo>>,
		<<jsonv("embalaje",articulo.embala)>>,
		<<jsonv("cantembala",articulo.cantembala)>>,
		<<jsonv("refprovee",articulo.refprovee)>>,
		<<jsonv("undmedida",articulo.undmedida)>>
	}
	ENDTEXT
	IF !enviar('PUT','SendArticulos',@jsonbody,@i)
		RETURN .f.
	ENDIF
ENDSCAN
IF !enviar('PUT','SendArticulos',@jsonbody,-1)
	RETURN .f.
ENDIF
usein('articulo')
usein('marca')
usein('tariva')
usein('artpre')
usein('precio')
oScheduler.log(transf(x)+' articulos exportados')


&& ======================
PROCEDURE sendstock()
&& ======================
oScheduler.log('ACCION : Enviando stock')
STORE 0 TO i,x
jsonbody = ''
m.per = STR(YEAR(DATE()),4)+cerosizq(MONTH(DATE()),2)
SELECT sartbod.artrela,;
	sartbod.bodega,;
	sartbod.cantidad ;
FROM contab!sartbod ;
	INNER JOIN contab!articulo ON articulo.referencia = sartbod.artrela ;
WHERE sartbod.ano+sartbod.mes = m.per AND EMPTY(articulo.tipo) AND articulo.ecommerce;
INTO CURSOR saldoinv
SCAN
	i = i + 1
	x = x + 1
	addcoma(@jsonbody)
	TEXT TO jsonbody NOSHOW TEXTMERGE ADDITIVE
	{
		<<jsonv("referencia",saldoinv.artrela)>>,
		<<jsonv("bodega",saldoinv.bodega)>>,
		<<jsonv("cantidad",saldoinv.cantidad)>>
	}
	ENDTEXT
	IF !enviar('PUT','SendStock',@jsonbody,@i)
		RETURN .f.
	ENDIF
ENDSCAN
IF !enviar('PUT','SendStock',@jsonbody,-1)		&& FIX: era @i; el ultimo lote parcial no se enviaba
	RETURN .f.
ENDIF
usein('saldoinv')
oScheduler.log(transf(x)+' stocks exportados')


&& ======================
PROCEDURE sendclientes()
&& ======================
oScheduler.log('ACCION : Enviando clientes')
STORE 0 TO i,x
jsonbody = ''
USE contab!tercero IN 0 ALIAS tercero ORDER TAG nit SHARED AGAIN
USE contab!grupoter IN 0 ALIAS grupoter ORDER TAG codigo SHARED AGAIN
USE contab!subgrut IN 0 ALIAS subgrut ORDER TAG codigo SHARED AGAIN
USE contab!zona IN 0 ALIAS zona ORDER TAG codigo SHARED AGAIN
USE contab!tercero IN 0 ALIAS tercero1 ORDER TAG nit SHARED AGAIN
SELECT tercero
SCAN FOR tercero.escliente
	=SEEK(tercero.grupo,'grupoter','codigo')
	=SEEK(tercero.subgrupo,'subgrut','codigo')
	i = i + 1
	x = x + 1
	addcoma(@jsonbody)
	_sucursales = '' && no hecho
	_zona = 'null'
	IF !EMPTY(tercero.zona) AND SEEK(tercero.zona,'zona','codigo')
		TEXT TO _zona NOSHOW TEXTMERGE
	    {
			<<jsonv("codigo",zona.codigo)>>,<<jsonv("nombre",zona.nombre)>>
	    }
		ENDTEXT
	ENDIF
	_vendedor = 'null'
	IF !EMPTY(tercero.vendedor) AND SEEK(tercero.vendedor,'tercero1','nit')
		TEXT TO _vendedor NOSHOW TEXTMERGE
	    {
			<<jsonv("nit",tercero1.nit)>>,<<jsonv("nombre",tercero1.nombre)>>
	    }
		ENDTEXT
	ENDIF
	_cobrador = 'null'
	IF !EMPTY(tercero.cobrador) AND SEEK(tercero.cobrador,'tercero1','nit')
		TEXT TO _cobrador NOSHOW TEXTMERGE
	    {
			<<jsonv("nit",tercero1.nit)>>,<<jsonv("nombre",tercero1.nombre)>>
	    }
		ENDTEXT
	ENDIF
	_agente = 'null'
	IF !EMPTY(tercero.agente) AND SEEK(tercero.agente,'tercero1','nit')
		TEXT TO _agente NOSHOW TEXTMERGE
	    {
			<<jsonv("nit",tercero1.nit)>>,<<jsonv("nombre",tercero1.nombre)>>
	    }
		ENDTEXT
	ENDIF
	_transporta = 'null'
	IF !EMPTY(tercero.transporta) AND SEEK(tercero.transporta,'tercero1','nit')
		TEXT TO _transporta NOSHOW TEXTMERGE
	    {
			<<jsonv("nit",tercero1.nit)>>,<<jsonv("nombre",tercero1.nombre)>>
	    }
		ENDTEXT
	ENDIF
	TEXT TO jsonbody NOSHOW TEXTMERGE ADDITIVE
	{
  		<<jsonv("nit",tercero.nit)>>,
		<<jsonv("dv",tercero.digver)>>,
		<<jsonv("tipoid",tercero.claseid)>>,
		<<jsonv("nom1",tercero.nombre1)>>,
		<<jsonv("nom2",tercero.nombre2)>>,
		<<jsonv("ape1",tercero.apellido1)>>,
		<<jsonv("ape2",tercero.apellido2)>>,
		<<jsonv("nombrec",tercero.nombrec)>>,
		<<jsonv("dir",tercero.dir)>>,
		<<jsonv("tel",tercero.tel)>>,
		<<jsonv("email",tercero.email)>>,
		<<jsonv("email2",tercero.email2)>>,
		<<jsonv("ciudad",tercero.ciudad)>>,
		<<jsonv("precio",tercero.precio)>>,
		<<jsonv("cupo",tercero.cupo)>>,
		<<jsonv("plazo",tercero.plazo)>>,
		<<jsonv("ccosto",tercero.ccosto)>>,
		<<jsonv("sccosto",tercero.sccosto)>>,
        "activo": <<IIF(!tercero.inactivo,'true','false')>>,
	    "zona": <<_zona>>,
	 	"vendedor": <<_vendedor>>,
	 	"cobrador": <<_cobrador>>,
	 	"agente": <<_agente>>,
	 	"transporta": <<_transporta>>
	}
	ENDTEXT
	IF !enviar('PUT','SendCliente',@jsonbody,@i)
		RETURN .f.
	ENDIF
ENDSCAN
IF !enviar('PUT','SendCliente',@jsonbody,-1)
	RETURN .f.
ENDIF
usein('tercero')
usein('grupoter')
usein('subgrut')
usein('zona')
usein('tercero1')
oScheduler.log(transf(x)+' clientes exportados')


&& ======================
PROCEDURE senddocuments(clasedoc_)
&& ======================
&& 2026-12-11:AZ:m.incluirpos=.t. toma los documentos como el EXPORT: todo documento del rango con
&& lineas en la tabla de items de la clase (itfaven/itdevven/itped), incluidos POS y externos.
&& Campos nuevos en el documento: subcliente, listaprecio, plazo, afecta, motivodevol.
&& Campos nuevos en el cliente: zona, grupo.
&& Campos nuevos en el item: codigo, undmedida, linea, grupo, subgrupo, marca, costoart,
&& bodegamov (bodega como el EXPORT: del item o del encabezado segun el tipo) y bodeganom.
m.fhasta  = IIF(TYPE('m.fechahasta') = 'D' AND !EMPTY(m.fechahasta), m.fechahasta, DATE())	&&2026-12-11:AZ:fecha final opcional; vacia = hoy
m.cdesde = cafecha(m.fhasta-m.senddocsdesde)
m.chasta = cafecha(m.fhasta)
m.conpos = TYPE('m.incluirpos') = 'L' AND m.incluirpos
_nomclase = ICASE(clasedoc_='FV','facturas',clasedoc_='PE','pedidos',clasedoc_='DV','devoluciones')
oScheduler.log('ACCION : Enviando '+_nomclase+' del '+fechalog(m.fhasta-m.senddocsdesde)+' al '+fechalog(m.fhasta)+IIF(m.conpos,' (incluye POS y externos)',''))
STORE 0 TO i,x
jsonbody = ''
USE contab!tercero 		IN 0 ALIAS tercero ORDER TAG nit SHARED AGAIN
USE contab!itdoc3 		IN 0 ALIAS itdoc3 ORDER TAG tipnum SHARED AGAIN
USE contab!itdoc2 		IN 0 ALIAS itdoc2 ORDER TAG tipnum SHARED AGAIN
USE contab!anexo	 	IN 0 ALIAS anexo ORDER TAG tipnum SHARED AGAIN
DO CASE
CASE clasedoc_ = 'PE'
	USE contab!itped IN 0 ALIAS items ORDER TAG tipnum SHARED AGAIN
CASE clasedoc_ = 'FV'
	USE contab!itfaven IN 0 ALIAS items ORDER TAG tipnum SHARED AGAIN
CASE clasedoc_ = 'DV'
	USE contab!itdevven IN 0 ALIAS items ORDER TAG tipnum SHARED AGAIN
ENDCASE

&& tablas de nombres, como cursores indexados para no depender de los tags
SELECT articulo.referencia, articulo.codigo, articulo.undmedida, articulo.costo, ;
	NVL(linea.detalle,SPACE(60))   AS linea, ;
	NVL(grupo.nombre,SPACE(60))    AS grupo, ;
	NVL(subgrupo.nombre,SPACE(60)) AS subgrupo, ;
	NVL(marca.nombre,SPACE(60))    AS marca ;
FROM contab!articulo ;
	LEFT JOIN contab!linea    ON linea.codigo = articulo.linea ;
	LEFT JOIN contab!grupo    ON grupo.codigo = articulo.grupo ;
	LEFT JOIN contab!subgrupo ON subgrupo.codigo = articulo.subgrupo ;
	LEFT JOIN contab!marca    ON marca.codigo = articulo.marca ;
INTO CURSOR artlin READWRITE
INDEX ON referencia TAG referencia
SELECT codigo, nombre FROM contab!bodega INTO CURSOR bods READWRITE
INDEX ON codigo TAG codigo
SELECT codigo, nombre FROM contab!area INTO CURSOR areas READWRITE
INDEX ON codigo TAG codigo
SELECT codigo, nombre FROM contab!zona INTO CURSOR zonas READWRITE
INDEX ON codigo TAG codigo
SELECT codigo, nombre FROM contab!grupoter INTO CURSOR gruposter READWRITE
INDEX ON codigo TAG codigo
SELECT codigo, detalle FROM contab!causadev INTO CURSOR causas READWRITE
INDEX ON codigo TAG codigo

&& documentos del rango
SELECT document.*, tipodoc.bodegaitem AS bodegaitem ;
FROM contab!document ;
INNER JOIN contab!tipodoc ON document.tipo = tipodoc.codigo ;
WHERE document.ano+document.mes+STR(document.dia,2) BETWEEN m.cdesde AND m.chasta ;
	AND (m.conpos OR (tipodoc.clasedoc = clasedoc_ AND !tipodoc.externo AND !document.exportado)) ;
INTO CURSOR doc
oScheduler.log(IIF(m.conpos,'Documentos en el rango: '+TRANSFORM(_tally)+' (se envian solo los que son '+_nomclase+')','Documentos encontrados: '+TRANSFORM(_tally)))

SCAN
	_hayitems = SEEK(doc.tipo+doc.numero,'items','tipnum')
	&& con POS: si no tiene lineas en la tabla de esta clase, no es de esta clase (igual que el EXPORT)
	IF m.conpos AND !_hayitems
		LOOP
	ENDIF

	&& cliente
	_cliente = 'null'
	IF SEEK(doc.tercero1,'tercero','nit')
		_zona  = IIF(!EMPTY(tercero.zona)  AND SEEK(tercero.zona,'zonas','codigo'),      zonas.nombre,     '')
		_grupo = IIF(!EMPTY(tercero.grupo) AND SEEK(tercero.grupo,'gruposter','codigo'), gruposter.nombre, '')
		TEXT TO _cliente NOSHOW TEXTMERGE
		{
			<<jsonv("nit",tercero.nit)>>,
			<<jsonv("dv",tercero.digver)>>,
			<<jsonv("tipoid",tercero.claseid)>>,
			<<jsonv("codigo",tercero.codigo)>>,
			<<jsonv("nom1",tercero.nombre1)>>,
			<<jsonv("nom2",tercero.nombre2)>>,
			<<jsonv("ape1",tercero.apellido1)>>,
			<<jsonv("ape2",tercero.apellido2)>>,
			<<jsonv("nombrec",tercero.nombrec)>>,
			<<jsonv("dir",tercero.dir)>>,
			<<jsonv("tel",tercero.tel)>>,
			<<jsonv("email",tercero.email)>>,
			<<jsonv("ciudad",tercero.ciudad)>>,
			<<jsonv("zona",_zona)>>,
			<<jsonv("grupo",_grupo)>>
		}
		ENDTEXT
	ENDIF

	&& vendedor
	_vendedor = 'null'
	IF SEEK(doc.tercero2,'tercero','nit')
		TEXT TO _vendedor NOSHOW TEXTMERGE
		{
			<<jsonv("nit",tercero.nit)>>,
			<<jsonv("nom1",tercero.nombre1)>>,
			<<jsonv("nom2",tercero.nombre2)>>,
			<<jsonv("ape1",tercero.apellido1)>>,
			<<jsonv("ape2",tercero.apellido2)>>
		}
		ENDTEXT
	ENDIF

	&& subcliente (area / punto del cliente)
	_subcliente = 'null'
	IF !EMPTY(doc.area) AND SEEK(doc.area,'areas','codigo')
		TEXT TO _subcliente NOSHOW TEXTMERGE
		{
			<<jsonv("codigo",areas.codigo)>>,
			<<jsonv("nombre",areas.nombre)>>
		}
		ENDTEXT
	ENDIF

	&& items (el SEEK de arriba ya dejo items en la primera linea, si la hay)
	_items = ''
	IF _hayitems
		DO WHILE doc.tipo+doc.numero = items.tipo+items.numero
			_bodmov = IIF(doc.bodegaitem, items.bodega, doc.bodega1)
			_bodnom = IIF(!EMPTY(_bodmov) AND SEEK(_bodmov,'bods','codigo'), bods.nombre, '')
			IF !EMPTY(items.referencia) AND SEEK(items.referencia,'artlin','referencia')
				_artcod   = artlin.codigo
				_artund   = artlin.undmedida
				_artlinea = artlin.linea
				_artgrupo = artlin.grupo
				_artsubg  = artlin.subgrupo
				_artmarca = artlin.marca
				_artcosto = artlin.costo
			ELSE
				STORE '' TO _artcod, _artund, _artlinea, _artgrupo, _artsubg, _artmarca
				_artcosto = 0
			ENDIF
			addcoma(@_items)
			TEXT TO _items NOSHOW TEXTMERGE ADDITIVE
			{
				<<jsonv("referencia",items.referencia,'X')>>,
				<<jsonv("servicio",items.servicio,'X')>>,
				<<jsonv("detalle",items.detalle)>>,
				<<jsonv("cant",items.cant)>>,
				<<jsonv("precio",items.sugerido)>>,
				<<jsonv("vrunit",items.vrunit)>>,
				<<jsonv("vrtotal",items.vrtotal)>>,
				<<jsonv("piva",items.piva)>>,
				<<jsonv("vriva",items.vriva)>>,
				<<jsonv("vrico",items.vripocon)>>,
				<<jsonv("costouni",items.costouni)>>,
				<<jsonv("vrdescto",(items.sugerido*items.cant) - IIF(items.sugepos,items.vriva+items.vripocon,0) - items.vrtotal)>>,
				<<jsonv("pdto",items.pdto)>>,
				<<jsonv("bodega",items.bodega)>>,
				<<jsonv("ccosto",items.ccosto)>>,
				<<jsonv("sccosto",items.sccosto)>>,
				<<jsonv("bodegamov",_bodmov)>>,
				<<jsonv("bodeganom",_bodnom)>>,
				<<jsonv("codigo",_artcod)>>,
				<<jsonv("undmedida",_artund)>>,
				<<jsonv("linea",_artlinea)>>,
				<<jsonv("grupo",_artgrupo)>>,
				<<jsonv("subgrupo",_artsubg)>>,
				<<jsonv("marca",_artmarca)>>,
				<<jsonv("costoart",_artcosto)>>
			}
			ENDTEXT
			SKIP IN items
		ENDDO
	ENDIF
	_items = '['+_items+']'

	&& formas de pago
	_fpagos = ''
	IF doc.vrfpago != 0
		TEXT TO _fpagos NOSHOW TEXTMERGE ADDITIVE
		{
			<<jsonv("codigo",doc.fpago)>>,<<jsonv("valor",doc.vrfpago)>>
		}
		ENDTEXT
	ENDIF
	IF SEEK(doc.tipo+doc.numero,'itdoc3','tipnum')
		DO WHILE doc.tipo+doc.numero = itdoc3.tipo+itdoc3.numero
			addcoma(@_fpagos)
			TEXT TO _fpagos NOSHOW TEXTMERGE ADDITIVE
			{
				<<jsonv("codigo",itdoc3.fpago)>>,<<jsonv("valor",itdoc3.vrfpago)>>
			}
			ENDTEXT
			SKIP IN itdoc3
		ENDDO
	ENDIF
	_fpagos = '['+_fpagos+']'

	&& anexo
	_obs = IIF(SEEK(doc.tipo+doc.numero,'anexo','tipnum'), anexo.detalle, '')

	&& ingreso (retenciones / cargos / desctos / agente / transportador) y motivo de devolucion
	_ingreso = 'null'
	_motivo  = ''
	IF SEEK(doc.tipo+doc.numero,'itdoc2','tipnum')
		_motivo = IIF(!EMPTY(itdoc2.causadev) AND SEEK(itdoc2.causadev,'causas','codigo'), causas.detalle, '')
		TEXT TO _ingreso NOSHOW TEXTMERGE
		{
			<<jsonv("vrretef",itdoc2.vrretef)>>,
			<<jsonv("vrretec",itdoc2.vrretec)>>,
			<<jsonv("vrreteiva",itdoc2.vrretei)>>,
			<<jsonv("vrreteica",itdoc2.vrretic)>>,
			<<jsonv("cargos",itdoc2.cargos)>>,
			<<jsonv("desctos",itdoc2.desctos)>>,
			<<jsonv("vrdtog",itdoc2.vrdtog)>>,
			<<jsonv("anticipo",itdoc2.anticipo)>>,
			<<jsonv("agente",itdoc2.tercero3)>>,
			<<jsonv("transporta",itdoc2.tercero4)>>
		}
		ENDTEXT
	ENDIF

	&& hora del documento (de document.fechar)
	_fechahora = STRTRAN(TTOC(doc.fechar,3),'T',' ')
	_hora      = cerosizq(HOUR(doc.fechar),2)+':'+cerosizq(MINUTE(doc.fechar),2)

	&& documento (sin comentarios dentro del TEXT: FoxPro los copia tal cual al JSON)
	i = i + 1
	x = x + 1
	addcoma(@jsonbody)
	TEXT TO jsonbody NOSHOW TEXTMERGE ADDITIVE
	{
		<<jsonv("clasedoc",clasedoc_)>>,
		<<jsonv("tipo",doc.tipo)>>,
		<<jsonv("numero",doc.numero)>>,
		<<jsonv("noext",doc.numexterno)>>,
		<<jsonv("fecha",doc.ano+'-'+doc.mes+'-'+cerosizq(doc.dia,2))>>,
		<<jsonv("fechahora",_fechahora)>>,
		<<jsonv("hora",_hora)>>,
		<<jsonv("fechaven",doc.fechaven)>>,
		<<jsonv("anulado",doc.anulado)>>,
		<<jsonv("vrtotal",doc.vrtotal)>>,
		<<jsonv("detalle",doc.detalle)>>,
		<<jsonv("obs",_obs)>>,
		<<jsonv("listaprecio",doc.precio)>>,
		<<jsonv("plazo",doc.plazo)>>,
		<<jsonv("afecta",doc.afecta)>>,
		<<jsonv("motivodevol",_motivo)>>,
		"cliente": <<_cliente>>,
		"vendedor": <<_vendedor>>,
		"subcliente": <<_subcliente>>,
		"ingreso": <<_ingreso>>,
		"fpagos": <<_fpagos>>,
		"items": <<_items>>
	}
	ENDTEXT
	IF !enviar('PUT','SendDocument',@jsonbody,@i)
		RETURN .f.
	ENDIF
ENDSCAN
IF !enviar('PUT','SendDocument',@jsonbody,-1)
	RETURN .f.
ENDIF

usein('tercero')
usein('doc')
usein('items')
usein('itdoc3')
usein('itdoc2')
usein('anexo')
usein('artlin')
usein('bods')
usein('areas')
usein('zonas')
usein('gruposter')
usein('causas')
oScheduler.log('Enviados: '+TRANSFORM(x)+' '+_nomclase)


&& ======================
PROCEDURE sendrecaudos()
&& ======================
&& 2026-12-11:AZ:Recibos de caja (clasedoc RC) a SendRecaudos. Encabezado como los documentos,
&& formas de pago (document.fpago + itdoc3) y las lineas contables del recibo (itdocum), cada una
&& con su cuenta, la factura que paga (docrela/cuota) y si la cuenta es de caja, banco, cxc o anticipo.
m.fhasta  = IIF(TYPE('m.fechahasta') = 'D' AND !EMPTY(m.fechahasta), m.fechahasta, DATE())	&&2026-12-11:AZ:fecha final opcional; vacia = hoy
m.cdesde = cafecha(m.fhasta-m.senddocsdesde)
m.chasta = cafecha(m.fhasta)
oScheduler.log('ACCION : Enviando recaudos del '+fechalog(m.fhasta-m.senddocsdesde)+' al '+fechalog(m.fhasta))
STORE 0 TO i,x
jsonbody = ''
USE contab!tercero 		IN 0 ALIAS tercero ORDER TAG nit SHARED AGAIN
USE contab!itdoc3 		IN 0 ALIAS itdoc3 ORDER TAG tipnum SHARED AGAIN
USE contab!anexo	 	IN 0 ALIAS anexo ORDER TAG tipnum SHARED AGAIN

&& cuentas de las formas de pago: para saber si cada linea es caja, banco, cxc o anticipo
SELECT cuenta, ;
	MAX(IIF(escaja,1,0))    AS escaja, ;
	MAX(IIF(esbanco,1,0))   AS esbanco, ;
	MAX(IIF(escxc,1,0))     AS escxc, ;
	MAX(IIF(esanticic,1,0)) AS esanticipo ;
FROM contab!fpago ;
GROUP BY cuenta ;
INTO CURSOR ctasfp READWRITE
INDEX ON cuenta TAG cuenta

&& recibos del rango
SELECT document.* ;
FROM contab!document ;
INNER JOIN contab!tipodoc ON document.tipo = tipodoc.codigo ;
WHERE document.ano+document.mes+STR(document.dia,2) BETWEEN m.cdesde AND m.chasta ;
	AND tipodoc.clasedoc = 'RC' ;
INTO CURSOR doc
oScheduler.log('Recibos de caja encontrados: '+TRANSFORM(_tally))

&& lineas contables de esos recibos (igual que recaudos() del EXPORT)
oScheduler.AbrirItDocum(m.cdesde,m.chasta)
SELECT itdocum.tipo, itdocum.numero, itdocum.codpuc, ;
	NVL(plactas.nombre,SPACE(120)) AS nombrecta, ;
	itdocum.tercero, itdocum.detalle, itdocum.debito, itdocum.credito, ;
	itdocum.docrela, itdocum.cuota ;
FROM itdocum ;
	INNER JOIN doc ON itdocum.tipo+itdocum.numero = doc.tipo+doc.numero ;
	LEFT JOIN contab!plactas ON plactas.codigo = itdocum.codpuc ;
INTO CURSOR movrc READWRITE
INDEX ON tipo+numero TAG tipnum

SELECT doc
SCAN
	&& cliente
	_cliente = 'null'
	IF SEEK(doc.tercero1,'tercero','nit')
		TEXT TO _cliente NOSHOW TEXTMERGE
		{
			<<jsonv("nit",tercero.nit)>>,
			<<jsonv("codigo",tercero.codigo)>>,
			<<jsonv("nom1",tercero.nombre1)>>,
			<<jsonv("nom2",tercero.nombre2)>>,
			<<jsonv("ape1",tercero.apellido1)>>,
			<<jsonv("ape2",tercero.apellido2)>>,
			<<jsonv("nombrec",tercero.nombrec)>>
		}
		ENDTEXT
	ENDIF

	&& vendedor / cobrador del encabezado
	_vendedor = 'null'
	IF !EMPTY(doc.tercero2) AND SEEK(doc.tercero2,'tercero','nit')
		TEXT TO _vendedor NOSHOW TEXTMERGE
		{
			<<jsonv("nit",tercero.nit)>>,
			<<jsonv("nom1",tercero.nombre1)>>,
			<<jsonv("nom2",tercero.nombre2)>>,
			<<jsonv("ape1",tercero.apellido1)>>,
			<<jsonv("ape2",tercero.apellido2)>>
		}
		ENDTEXT
	ENDIF

	&& formas de pago
	_fpagos = ''
	IF doc.vrfpago != 0
		TEXT TO _fpagos NOSHOW TEXTMERGE ADDITIVE
		{
			<<jsonv("codigo",doc.fpago)>>,<<jsonv("valor",doc.vrfpago)>>
		}
		ENDTEXT
	ENDIF
	IF SEEK(doc.tipo+doc.numero,'itdoc3','tipnum')
		DO WHILE doc.tipo+doc.numero = itdoc3.tipo+itdoc3.numero
			addcoma(@_fpagos)
			TEXT TO _fpagos NOSHOW TEXTMERGE ADDITIVE
			{
				<<jsonv("codigo",itdoc3.fpago)>>,<<jsonv("valor",itdoc3.vrfpago)>>
			}
			ENDTEXT
			SKIP IN itdoc3
		ENDDO
	ENDIF
	_fpagos = '['+_fpagos+']'

	&& lineas contables
	_lineas = ''
	IF SEEK(doc.tipo+doc.numero,'movrc','tipnum')
		DO WHILE doc.tipo+doc.numero = movrc.tipo+movrc.numero
			IF SEEK(movrc.codpuc,'ctasfp','cuenta')
				STORE ctasfp.escaja = 1    TO _escaja
				STORE ctasfp.esbanco = 1   TO _esbanco
				STORE ctasfp.escxc = 1     TO _escxc
				STORE ctasfp.esanticipo = 1 TO _esanticipo
			ELSE
				STORE .f. TO _escaja, _esbanco, _escxc, _esanticipo
			ENDIF
			addcoma(@_lineas)
			TEXT TO _lineas NOSHOW TEXTMERGE ADDITIVE
			{
				<<jsonv("codpuc",movrc.codpuc)>>,
				<<jsonv("cuenta",movrc.nombrecta)>>,
				<<jsonv("tercero",movrc.tercero)>>,
				<<jsonv("detalle",movrc.detalle)>>,
				<<jsonv("debito",movrc.debito)>>,
				<<jsonv("credito",movrc.credito)>>,
				<<jsonv("docrela",movrc.docrela)>>,
				<<jsonv("cuota",movrc.cuota)>>,
				<<jsonv("escaja",_escaja)>>,
				<<jsonv("esbanco",_esbanco)>>,
				<<jsonv("escxc",_escxc)>>,
				<<jsonv("esanticipo",_esanticipo)>>
			}
			ENDTEXT
			SKIP IN movrc
		ENDDO
	ENDIF
	_lineas = '['+_lineas+']'

	_obs       = IIF(SEEK(doc.tipo+doc.numero,'anexo','tipnum'), anexo.detalle, '')
	_fechahora = STRTRAN(TTOC(doc.fechar,3),'T',' ')
	_hora      = cerosizq(HOUR(doc.fechar),2)+':'+cerosizq(MINUTE(doc.fechar),2)

	i = i + 1
	x = x + 1
	addcoma(@jsonbody)
	TEXT TO jsonbody NOSHOW TEXTMERGE ADDITIVE
	{
		<<jsonv("clasedoc","RC")>>,
		<<jsonv("tipo",doc.tipo)>>,
		<<jsonv("numero",doc.numero)>>,
		<<jsonv("noext",doc.numexterno)>>,
		<<jsonv("fecha",doc.ano+'-'+doc.mes+'-'+cerosizq(doc.dia,2))>>,
		<<jsonv("fechahora",_fechahora)>>,
		<<jsonv("hora",_hora)>>,
		<<jsonv("anulado",doc.anulado)>>,
		<<jsonv("vrtotal",doc.vrtotal)>>,
		<<jsonv("detalle",doc.detalle)>>,
		<<jsonv("obs",_obs)>>,
		"cliente": <<_cliente>>,
		"vendedor": <<_vendedor>>,
		"fpagos": <<_fpagos>>,
		"lineas": <<_lineas>>
	}
	ENDTEXT
	IF !enviar('PUT','SendRecaudos',@jsonbody,@i)
		RETURN .f.
	ENDIF
ENDSCAN
IF !enviar('PUT','SendRecaudos',@jsonbody,-1)
	RETURN .f.
ENDIF

usein('tercero')
usein('doc')
usein('itdoc3')
usein('anexo')
usein('movrc')
usein('ctasfp')
oScheduler.log('Enviados: '+TRANSFORM(x)+' recaudos')


*!*	&& ======================
*!*	FUNCTION marcar_documents_exportados(response_body)
*!*	&& ======================
*!*	oScheduler.log('ACCION : Marcando documentos como exportados')
*!*	_lis = CreateObject('Chilkat_9_5_0.JsonArray')
*!*	IF _lis.Load(response_body) = 1 
*!*		oScheduler.log('INFORMACION : Marcando documentos como exportados')
*!*	ENDIF 
