# AUDITORÍA INTEGRAL DE SYSJURÍDICO

- **Rama de trabajo:** `audit/sysjuridico-complete-review`
- **Fecha de auditoría:** 2026-12-01
- **Alcance:** Inspección completa en modo solo lectura de backend (`server/`), frontend (`public/`), base de datos (`server/models/`), motor RAG (`OtelaxWisdom`), servicios IA (`FreeLLMAPI` / `LexPY` / `Editor`), procesamiento documental, conectores jurídicos paraguayos, infraestructura (`Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.gitignore`) y dependencias (`package.json`, `npm audit`).
- **Principio aplicado:** Cero suposiciones; cada hallazgo está respaldado por archivo, línea exacta y verificación empírica en el repositorio.

---

## Resumen Ejecutivo de Hallazgos

| Prioridad | Cantidad | Resumen de Riesgo |
| :--- | :---: | :--- |
| **P0 — EXTREMO** | 7 | Chat técnico roto por `ReferenceError`, lectura de PDFs digitales 100% rota por incompatibilidad `pdf-parse` v2, bypass total de autenticación como `admin` en `/api/v1/*`, fuga de expedientes privados vía índice RAG compartido, IDOR masivo en expedientes/documentos/sesiones, y funcionalidades CSJ/conectores simuladas que inventan cargos y resultados oficiales. |
| **P1 — CRÍTICO** | 12 | Exportación `.docx` sin autenticación, bypass de doble barrera de tokens en Editor/Redactor/OCR, auto-aprendizaje IA sin validación humana entrando al corpus RAG, alucinación inducida de citas en Editor, `ReferenceError` y desajustes `apiFetch` en Frontend (`editor.js`, `expedientes.js`), XSS persistente + JWT en `localStorage` sin CSP, `docker-compose.yml` roto en credenciales Mongo, 7 vulnerabilidades `npm audit` (1 crítica). |
| **P2 — ALTO** | 9 | Fuga de RAM por buffers binarios sin `.select('-datos')` y workers Tesseract sin `finally`, bloqueos síncronos `fs.*Sync`/`execSync`, falta de rate limiting en IA/OCR, ausencia de OCR para PDFs escaneados, límite BSON 16 MB vs 25 MB, errores de concurrencia en cuotas/sync, falta de índices MongoDB y `CastError` 500. |
| **P3 — MEDIO / LEVE** | 6 | RAG puramente léxico sin embeddings, falta total de suite de pruebas (`npm test`), contenedores ejecutando como `root`, deuda técnica de dependencias sin uso, bugs menores de lógica (cálculo de meses laborales, filtro de agenda, `ano` evaluado al arrancar) y limpieza de logs locales. |

---

## A. Errores de Ejecución, Imports Rotos y Bugs Fatales

### A1. `ReferenceError` en tiempo de ejecución en el Chat de Techapyrã IA (`forzarWeb` y `usuarioRol` no definidos)
1. **Problema encontrado:** `procesarConsultaTecnica` referencia `forzarWeb` y `usuarioRol` sin haberlos recibido en su desestructuración de parámetros.
2. **Archivo y ubicación:** `server/services/lexpyService.js:232`, `:282`, `:393` (invocado desde `:476-485`).
3. **Causa técnica:** `procesarConsultaLexPY` pasa `{ pregunta, usuarioId, usuarioRol, expedienteId, clienteId, modo, archivosAdjuntos, forzarWeb }`, pero la firma de `procesarConsultaTecnica` solo destructura `{ pregunta, usuarioId, expedienteId, clienteId, modo = 'MODO_CHAT', archivosAdjuntos = [] }`.
4. **Impacto:** Toda consulta técnica real del chat (que no sea saludo, meta-consulta ni hit de caché) lanza `ReferenceError: forzarWeb is not defined` (y luego `usuarioRol is not defined`) en producción.
5. **Solución propuesta:** Agregar `usuarioRol = 'abogado'` y `forzarWeb = false` a la firma de `procesarConsultaTecnica` y cubrir la función con tests unitarios.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Ninguna (corrección inmediata en Etapa 2).

### A2. Lectura de PDFs digitales 100% rota por incompatibilidad con `pdf-parse` v2.4.5
1. **Problema encontrado:** Todos los archivos PDF subidos al sistema fallan al extraer texto y quedan marcados erróneamente como escaneados sin texto.
2. **Archivo y ubicación:** `server/services/documentProcessorService.js:1, 21, 36-39`; `package.json:37`.
3. **Causa técnica:** `package.json` usa `"pdf-parse": "^2.4.5"`, que exporta un objeto `{ PDFParse, ... }` (verificado empíricamente con Node: `typeof require('pdf-parse') === 'object'`), no una función. `await pdfParse(buffer)` siempre lanza `TypeError: pdfParse is not a function`, absorbido por el `catch` en L36-39.
4. **Impacto:** Ningún PDF digital cargado en expedientes o chat es leído por Techapyrã IA.
5. **Solución propuesta:** Migrar el extractor de `documentProcessorService.js` a la API oficial de `PDFParse` (`new PDFParse({ data: buffer })` / `.getText()`) y validarlo con fixtures PDF reales en tests.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Ninguna (Etapa 2 y evolución en Etapa 6).

### A3. Import inexistente `reindexarMemoriaEstudio` rompe el Destino B del enrutador de memoria
1. **Problema encontrado:** Al intentar guardar conocimiento nuevo en Destino B, el servicio lanza `TypeError: reindexarMemoriaEstudio is not a function`.
2. **Archivo y ubicación:** `server/services/memoriaRouterService.js:6, 219` vs `server/services/otelaxWisdomService.js:900-916`.
3. **Causa técnica:** `memoriaRouterService.js` importa `reindexarMemoriaEstudio`, pero `otelaxWisdomService.js` exporta `recargarIndice`.
4. **Impacto:** Falla silenciosa (capturada en L223) al reindexar documentos nuevos en memoria.
5. **Solución propuesta:** Corregir el import/llamada usando la API de actualización incremental (y deshabilitar la auto-promoción no validada al corpus oficial).
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Política de validación humana de Etapa 2/3.

### A4. Bugs fatales de scope y contrato `apiFetch` en el Frontend (`editor.js`, `expedientes.js`, `dashboard.js`)
1. **Problema encontrado:** Múltiples `ReferenceError`, `TypeError` y pérdidas de estado en el cliente:
   - `public/js/editor.js:1520-1598`: `abrirModalVersiones` y `restaurarVersion` están fuera del callback `DOMContentLoaded` (cierra en L1517) y acceden a `borradorActualId`, `hoja`, `tituloDocInput` y `actualizarMetricas` locales -> `ReferenceError`.
   - `public/js/editor.js:1477-1479, 1493`: referencia variables/funciones inexistentes (`selPromptRapido`, `inputPromptAi`, `actualizarEstructuraOutline`).
   - `public/js/editor.js:1213-1218, 1273-1277, 1085`: `apiFetch` ya desenvuelve `json.data`, pero el código lee `resp?.data?.borradorId` y `res?.data?.nodos` (siempre `undefined`), creando borradores duplicados en cada autoguardado en lugar de versionar.
   - `public/js/editor.js:1374-1396` y `public/js/dashboard.js:240, 253, 266-288`: invocan métodos inexistentes en `voiceAssistant.js` (`soportaReconocimiento`, `reproducirTexto`, callbacks `alRecibirTexto`/`alTerminar`).
   - `public/js/editor.js:1406-1415`: lee PDFs binarios locales con `reader.readAsText(file)` enviando basura corrupta al backend.
   - `public/js/expedientes.js:429, 432`: llama a `escaparHtml` inexistente (se llama `escapeHtml`) -> `ReferenceError` al abrir detalle con `memoriaPersistente`.
   - `public/js/expedientes.js:307`: compara `usuario._id` pero login devuelve `usuario.id`, ocultando el botón `Compartir` a abogados.
   - `public/js/expedientes.js:958`: accede a `res.data.total` tras `apiFetch` (ya desenvuelto) -> `TypeError`.
   - `public/js/expedientes.js:998`: abogados titulares llaman a `GET /api/usuarios` que requiere `authorize('admin')` -> HTTP `403`.
   - `public/js/dashboard.js:49, 427`: lee propiedades inexistentes (`plazosPorVencer`, `totalExpedientesSincronizados`).
2. **Archivo y ubicación:** `public/js/editor.js`, `public/js/expedientes.js`, `public/js/dashboard.js`, `public/js/voiceAssistant.js`.
3. **Causa técnica:** Refactorizaciones previas sin tests de integración ni contrato consistente entre `apiFetch` y respuestas JSON del backend.
4. **Impacto:** Versionado del editor roto (duplicación en cada autoguardado), modal de versiones roto, detalle de expediente con cronología roto, compartir expedientes roto para abogados y asistente de voz inoperativo.
5. **Solución propuesta:** Unificar scopes y contratos de respuesta en frontend, exponer endpoint seguro de listado mínimo de abogados compartibles (`id`, `nombre`) para usuarios autenticados, y reparar el adaptador de `voiceAssistant.js`.
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Ninguna (Etapa 2 y Etapa 7).

### A5. Desajustes de campos entre servicios y esquemas Mongoose (`Cliente`, `AprendizajeSistema`, `Expediente`)
1. **Problema encontrado:**
   - `server/services/agentMemoryService.js:171, 212` lee `clienteDoc.nombre` y `clienteDoc.apellido`, inexistentes en `Cliente.js` (`nombreCompleto`), generando nodos `"undefined "`.
   - `server/services/lexpyService.js:507-513` inserta valores de `origen` (`'otelaxwisdom'`, `'web_institucional_oficial'`, `'web_en_vivo'`, etc.) fuera del enum de `AprendizajeSistema.js:10`, fallando silenciosamente cada guardado.
   - `server/services/csjSyncService.js:184-189` escribe `domicilio` en `Cliente` cuando el campo es `direccion`.
   - `server/routes/expedientes.routes.js:147, 179` ignora `req.body.tipo` y hardcodea `'ESCRITO_EDITOR'`.
   - `server/routes/editor.routes.js:112-116` ignora `expedienteId` en `/analizar-pdf`.
   - `server/controllers/expedienteController.js:152` convierte `cantidadCuotas: 0` en `1`.
   - `server/models/Expediente.js:36` evalúa `default: new Date().getFullYear()` al importar el módulo y no con función flecha.
   - `server/services/liquidacionLaboralService.js:9-10, 61-65` no valida fechas (`NaN`) y suma un mes completo cuando `salida.getDate() >= inicioComputo.getDate()`.
   - `server/services/creditoService.js:6-40` propaga `NaN` / `Invalid Date` ante entradas inválidas.
   - `public/js/agenda.js:33` filtra eventos solo por día del mes sin comprobar mes/año.
2. **Archivo y ubicación:** Indicados arriba.
3. **Causa técnica:** Evolución paralela de modelos y servicios sin validación de esquema ni tests unitarios.
4. **Impacto:** Corrupción silenciosa de metadatos, pérdida de registros de aprendizaje y errores de cálculo financiero/laboral.
5. **Solución propuesta:** Alinear todos los servicios con los esquemas canónicos y agregar validaciones y pruebas unitarias por módulo.
6. **Prioridad:** `P2 — ALTO` (sub-ítems menores `P3 — LEVE`).
7. **Dependencias de la corrección:** Ninguna (Etapa 2).

---

## B. Seguridad, Autenticación y Autorización

### B1. Bypass total de autenticación y escalada a `admin` en `/api/v1/*` y `/api/obsidian/*`
1. **Problema encontrado:** Endpoints de inferencia IA (`POST /api/v1/chat/completions`, `POST /api/obsidian/chat/completions`) y consulta de grafo/normas (`GET /api/v1/grafo`, `/norma/:id`, `/buscar-norma`, `/models`) aceptan peticiones sin token o con token inválido y las ejecutan con identidad del primer `admin`.
2. **Archivo y ubicación:** `server/routes/obsidian.routes.js:13-37, 43, 58, 126, 139, 153`; montado en `server/server.js:54-55`.
3. **Causa técnica:** `authObsidianOpcional` captura errores de `jwt.verify` en un `catch` silencioso y hace fallback a `Usuario.findOne({ rol: 'admin' })` o a un objeto sintético `rol: 'admin'`.
4. **Impacto:** Cualquier atacante anónimo en internet puede agotar la cuota mensual de 10B tokens de FreeLLMAPI (saltándose incluso el bloqueo global del 98% reservado a `admin`), leer el grafo de conocimiento privado y contaminar la `MemoriaAgente` del administrador.
5. **Solución propuesta:** Reemplazar `authObsidianOpcional` por autenticación obligatoria (`protect` o API Key dedicada configurada por entorno con verificación en tiempo constante + rate limit) y nunca hacer fallback a `admin`.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Definir con el administrador si Obsidian usa JWT o API Key en `.env` (si no está configurado, exigir `protect` por defecto).

### B2. Fuga de confidencialidad de expedientes privados entre abogados vía `OtelaxWisdom`
1. **Problema encontrado:** Los respaldos `.md` de expedientes privados (`memoria-estudio/expedientes/<id>.md`) se indexan en el `indiceMemoria` global de `OtelaxWisdom` y se devuelven en `buscarEnOtelaxWisdom` a cualquier usuario autenticado.
2. **Archivo y ubicación:** `server/services/memoriaRouterService.js:68-102, 133-139`; `server/services/otelaxWisdomService.js:315-377, 728-885`.
3. **Causa técnica:** `escanearArchivosMdRecursivo(OTELAX_DATA_DIR)` indexa `memoria-estudio/expedientes/` junto al acervo público y `buscarEnOtelaxWisdom` no filtra por pertenencia al usuario ni excluye `FICHA_EXPEDIENTE` de consultas sin autorización sobre ese expediente. Además `memoriaRouterService.js:136` busca `Expediente.findOne({ numero })` sin filtrar por usuario, pudiendo escribir turnos en un expediente ajeno.
4. **Impacto:** Ruptura grave del secreto profesional: un abogado puede recibir en el chat datos de expedientes confidenciales de otro abogado o contaminar la cronología de una causa ajena.
5. **Solución propuesta:** Aislar estrictamente las fichas de expedientes fuera del índice global compartido (o filtrarlas obligatoriamente por ACL de expediente del `usuarioId` actual) y exigir validación de acceso en `memoriaRouterService.js`.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Helper centralizado de autorización de expedientes (Etapa 2).

### B3. Vulnerabilidades IDOR masivas y Mass Assignment en Expedientes, Documentos, Chat, Editor, Liquidaciones y Movimientos
1. **Problema encontrado:** Múltiples endpoints verifican solo `protect` (autenticación) pero no validan autorización sobre el recurso solicitado:
   - `PUT /api/expedientes/:id` (`expedienteController.js:192-217`): IDOR + `Object.assign(expediente, req.body)` (Mass Assignment: permite reasignar `abogadoAsignado`, `creadoPor`, `compartidoCon`, `honorariosTotales`).
   - `GET/POST/DELETE /api/expedientes/:id/documentos*` (`expedienteController.js:241-325`): cualquier usuario autenticado lista, sube, descarga en base64 y borra documentos de expedientes ajenos.
   - `POST /api/expedientes/:id/actuaciones` (`expedientes.routes.js:145-195`): escribe actuaciones y documentos en expedientes ajenos.
   - Rol `'asistente'` (`Usuario.js:27` vs `expedienteController.js:27, 61`): los filtros dicen `if (req.usuario.rol === 'abogado')` en lugar de `!== 'admin'`, dando a `'asistente'` visibilidad total de todos los expedientes.
   - `GET /api/lexpy/sesiones/:id` y `POST /api/lexpy/chat` con `sesionId` / `expediente` (`lexpyController.js:41-60, 89-102, 136-140`): lectura y escritura en sesiones de chat ajenas e inyección de documentos en expedientes ajenos.
   - `POST /api/lexpy/redactar`, `POST /api/lexpy/editor-ai`, `POST /api/editor/razonamiento`, `POST /api/editor/guardar` (`lexpyController.js:155-190`, `editor.routes.js:55, 176`): leen/modifican expedientes ajenos sin control de acceso.
   - `GET /api/liquidaciones/:id` (`liquidacionController.js:72-78`): no filtra por `calculadoPor`.
   - `POST /api/movimientos` (`movimientoController.js:29-68`): cualquier abogado puede descontar saldos y marcar cuotas pagadas de expedientes ajenos.
   - `POST /api/lexpy/validar` (`lexpyController.js:143-152`) y rutas de escritura/borrado/sync en `otelaxWisdom.routes.js:46-319`: carecen de `authorize('admin')`, permitiendo a cualquier usuario borrar el acervo normativo global o aprobar aprendizajes globales.
   - `GET /api/creditos` (`legados.routes.js:80, 87`) y `GET /api/agenda` (`agenda.routes.js:8`): exponen cartera financiera y agenda de todo el estudio sin restricción de rol ni propietario.
2. **Archivo y ubicación:** Detallados en los puntos anteriores.
3. **Causa técnica:** Ausencia de una capa centralizada de autorización por recurso (`verificarAccesoExpediente`, whitelist de campos actualizables) y omisión de `authorize('admin')` en operaciones globales.
4. **Impacto:** Acceso, modificación y destrucción no autorizada de información jurídica, financiera y documental entre usuarios del sistema.
5. **Solución propuesta:** Crear middleware/servicio `autorizarExpediente(modo: 'lectura'|'escritura'|'titular')`, reemplazar `Object.assign(doc, req.body)` por whitelists explícitas, corregir la condición `rol !== 'admin'`, y restringir `otelaxWisdom` (escritura/sync/aprobación) y `validarAprendizaje` a `authorize('admin')`.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Ninguna (Etapa 2).

### B4. Endpoint `POST /api/editor/export-docx` sin autenticación
1. **Problema encontrado:** Permite generar archivos `.docx` en el servidor sin estar autenticado.
2. **Archivo y ubicación:** `server/routes/editor.routes.js:17-43`.
3. **Causa técnica:** Falta el middleware `protect` en la definición de la ruta.
4. **Impacto:** Abuso público de CPU/RAM enviando payloads HTML de hasta 20 MB.
5. **Solución propuesta:** Añadir `protect` y limitar tamaño de payload HTML permitido.
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Verificar que el cliente envíe `Authorization: Bearer` (confirmado: `editor.js` usa el token).

### B5. Superficie XSS persistente + `CSP` desactivado + `CORS` abierto (`*`) + JWT en `localStorage`
1. **Problema encontrado:** Múltiples vistas interpolan campos de BD (`caratula`, `nombreCompleto`, `resumenIA`, `contenidoHtml`, `url_fuente`, etc.) directamente en `innerHTML`, `document.write` y handlers `onclick` inline sin sanitización; el servidor tiene `contentSecurityPolicy: false` y `cors()` abierto; y el JWT se almacena en `localStorage`.
2. **Archivo y ubicación:** `server/server.js:32-33`; `public/js/api.js:5, 196-200, 345-351`; `public/js/expedientes.js`; `public/js/editor.js:764-802, 1583`; `public/js/lexpy.js:39, 45, 158`; `public/js/dashboard.js`; `public/js/otelaxwisdom.js`.
3. **Causa técnica:** Construcción de DOM por concatenación de strings sin sanitizador HTML (DOMPurify o equivalente) ni política CSP estricta.
4. **Impacto:** Un payload XSS almacenado en una carátula, documento o borrador permite robar el JWT de `localStorage` y tomar control completo de cuentas (incluida `admin`).
5. **Solución propuesta:** Escapar todo dato no-HTML (incluyendo comillas simples `'`), sanitizar el HTML del Editor con lista blanca estricta de etiquetas/atributos, eliminar `onclick` inline con datos interpolados, restringir `CORS` por `CORS_ALLOWED_ORIGINS`, habilitar `CSP` en Helmet y evaluar migración a cookie `HttpOnly; SameSite=Lax; Secure` (manteniendo compatibilidad controlada).
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Coordinación backend + frontend en Etapa 2 y Etapa 8.

### B6. Regex Injection / ReDoS, falta de validación de entradas y `CastError` 500
1. **Problema encontrado:** `req.query.buscar` y `juzgado` se pasan sin escapar a `$regex`; `express-validator` está instalado pero no se usa en ninguna ruta; `ObjectId` no se valida ni se maneja `CastError` en `errorHandler.js`; varios modelos usan `strict: false` recibiendo `req.body` directo; `hostSinCredenciales` puede loguear credenciales de `DATABASE_URL` si falla `new URL()`; falta validación de `JWT_SECRET` al arranque y falta rate limiting fuera de `/login`.
2. **Archivo y ubicación:** `server/controllers/clienteController.js:8-15`; `server/controllers/expedienteController.js:16-23`; `server/services/agentMemoryService.js:998, 1034`; `server/middleware/errorHandler.js:5-31`; `server/config/db.js:13-15, 39`; `server/routes/auth.routes.js:9-17`; `server/models/Credito.js:15`, `LiquidacionLaboral.js:40`.
3. **Causa técnica:** Ausencia de capa de validación y saneamiento estandarizada.
4. **Impacto:** Errores 500 explotables, ReDoS, inyección de campos arbitrarios en MongoDB y posible fuga de credenciales en logs.
5. **Solución propuesta:** Implementar helper `escaparRegex`, validar `ObjectId` y manejar `CastError`/`SyntaxError` en `errorHandler.js`, añadir `rateLimit` dedicado a rutas IA/OCR/export, redactar credenciales siempre en `db.js` y exigir `JWT_SECRET` al arranque en producción.
6. **Prioridad:** `P2 — ALTO`.
7. **Dependencias de la corrección:** Ninguna (Etapa 2 y Etapa 8).

---

## C. Funcionalidades Simuladas / Mockeadas que Aparentan Funcionar

### C1. Sincronización y Presentación Electrónica CSJ completamente simuladas
1. **Problema encontrado:** `csjSyncService.js` solicita y guarda credenciales reales del abogado de la CSJ, pero:
   - `sincronizarExpedientesCSJ` nunca desencripta `passwordCSJ` ni se conecta a ningún servidor de la CSJ; inserta 4 expedientes ficticios hardcodeados (`JUAN PÉREZ`, `BANCO REGIONAL`, `MARÍA GONZÁLEZ`, `ANA BOGADO`) asignándolos al primer cliente aleatorio de la BD.
   - `prepararPresentacionElectronica` fabrica un número de cargo ficticio (`CARGO-CSJ-YYYY-random`) y marca el escrito como `'Presentado electrónicamente con cargo verificado'`.
   - `analizarSorteoYMagistrado` promete usar Gemini 2.5 Pro en comentarios pero nunca llama a la IA (solo 4 regex cerradas).
2. **Archivo y ubicación:** `server/services/csjSyncService.js:122-349`.
3. **Causa técnica:** Implementación demo/placeholder mantenida en producción.
4. **Impacto:** Riesgo profesional gravísimo: un abogado puede creer que un escrito fue presentado ante el Poder Judicial con cargo válido cuando jamás salió del servidor, o ver causas falsas mezcladas con su cartera real.
5. **Solución propuesta:** Desactivar o etiquetar inequívocamente como "no conectado a la CSJ" cualquier flujo que no tenga integración real autorizada; jamás emitir cargos falsos ni insertar expedientes ficticios en producción.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Definición legal/técnica de acceso permitido al portal CSJ (Etapa 2 para desactivar engaño + Etapa 4 para evaluación real).

### C2. Conectores jurídicos paraguayos (`paraguayConnectorsService.js`) devuelven textos placebo como fuentes oficiales
1. **Problema encontrado:**
   - `obtenerCatalogoLocalCSJ()` retorna `null` siempre pese a anunciar "72.375 fallos".
   - Cuando el scraping falla en extraer resultados (comprobado empíricamente hoy: `bacn.gov.py/leyes-paraguayas/buscar` da `302`, `jurisprudencia.pj.gov.py` da `502`, `gacetaoficial.gov.py` da `000`/timeout, `silpy.congreso.gov.py` ignora `?q=`), los 4 conectores devuelven strings afirmativos falsos (`"Precedentes de CSJ consultados para..."`, `"Catálogo BACN... Incluye texto de leyes vigentes..."`) y los cachean 24h en `LexpyFuenteCache`.
   - `buscarGacetaOficial` hace `GET` al home sin siquiera pasar el término de búsqueda.
   - `agentMemoryService.js:344-971` devuelve conteos estáticos hardcodeados (`7179` leyes, `72375` fallos CSJ) en el grafo.
2. **Archivo y ubicación:** `server/services/paraguayConnectorsService.js:62-235`; `server/services/scraperService.js:46-66`; `server/services/agentMemoryService.js:344-971`.
3. **Causa técnica:** Fallbacks optimistas sin verificación de contenido real ni respeto de endpoints reales de cada organismo.
4. **Impacto:** Engaña al LLM haciéndole creer que una ley o fallo fue verificado en BACN/CSJ/Gaceta Oficial, incentivando alucinaciones legales con apariencia oficial.
5. **Solución propuesta:** Eliminar todo texto placebo (retornar `null` con error trazable cuando no haya evidencia real), auditar los endpoints/APIs reales permitidos de BACN, CSJ y Gaceta Oficial en Etapa 4, y calcular métricas reales del grafo desde MongoDB/OtelaxWisdom.
6. **Prioridad:** `P0 — EXTREMO`.
7. **Dependencias de la corrección:** Investigación oficial de fuentes en Etapa 4 (retiro inmediato de placebos en Etapa 2).

---

## D. Motor RAG (`OtelaxWisdom`), Alucinaciones e Integridad Normativa

### D1. Documentos sin validación humana y salidas de IA ingresan automáticamente al corpus RAG oficial
1. **Problema encontrado:**
   - `institutionalWebFallback.js:260-276` guarda páginas `.gov.py` con `vigencia: 'Vigente'` (hardcodeado sin verificar) y `estado_revision: 'PENDIENTE_REVISION'`, pero `buscarEnOtelaxWisdom` (`otelaxWisdomService.js:774`) **no filtra por `estado_revision === 'APROBADO'`**, por lo que entran inmediatamente al RAG productivo.
   - `memoriaRouterService.js:183-225` escribe respuestas generadas por el propio LLM directamente en `data/otelaxwisdom/auto-aprendido/` sin `estado_revision: 'PENDIENTE_REVISION'`, provocando auto-contaminación del corpus.
   - `lexpyService.js:488-503` cachea en `NormativaCache` (7 días) respuestas sin evidencia documental e incluso el mensaje de error de alta demanda de `aiProviderService.js:133`.
2. **Archivo y ubicación:** `server/services/institutionalWebFallback.js:260-276`; `server/services/otelaxWisdomService.js:774`; `server/services/memoriaRouterService.js:183-225`; `server/services/lexpyService.js:488-503`.
3. **Causa técnica:** Falta de compuerta de curación/aprobación humana y de distinción entre vigencia verificada y no verificada.
4. **Impacto:** Contaminación progresiva del corpus jurídico con normas derogadas, texto web ruidoso o alucinaciones de IA presentadas como "OtelaxWisdom Local".
5. **Solución propuesta:** Filtrar estrictamente `estado_revision === 'APROBADO'` en consultas del corpus oficial; marcar vigencia como `'NO_VERIFICADA'` por defecto hasta validación; prohibir auto-guardar salidas del LLM como normativa oficial; y bloquear cacheo de respuestas de error o sin evidencia.
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Evolución de esquema de trazabilidad en Etapa 3 y Etapa 4.

### D2. Editor Judicial y Redactor inducen alucinación de citas atribuidas a OtelaxWisdom
1. **Problema encontrado:** `generarRazonamientoSplitBrain` (`editorService.js:146-298`) y `redactarBorrador` (`draftService.js:66`) invocan al LLM con `contexto: ''` sin consultar OtelaxWisdom ni MongoDB, mientras el prompt de `editorService.js:235-241, 268-274` pide explícitamente rellenar `basesNormativas` con `"procedencia": "[OTELAXWISDOM LOCAL]"`. Además en `editorService.js:367-376`, el fallback ante ausencia de `META_JSON` fabrica una cita genérica etiquetada como `[OTELAXWISDOM LOCAL]`.
2. **Archivo y ubicación:** `server/services/editorService.js:146-298, 367-376`; `server/services/draftService.js:20-66`; `server/services/lexpyService.js:563-585`.
3. **Causa técnica:** Desconexión entre el Editor Judicial y el motor RAG `OtelaxWisdom`.
4. **Impacto:** Citas legales inventadas o desactualizadas en escritos judiciales listos para presentar ante tribunales.
5. **Solución propuesta:** Conectar el Editor Judicial al motor RAG híbrido de OtelaxWisdom + documentos del expediente, eliminar etiquetas falsas de procedencia y añadir un verificador de citas contra evidencia recuperada (Etapa 7).
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Etapas 3, 5 y 7.

### D3. Motor RAG puramente léxico (sin embeddings, búsqueda vectorial, reranking ni fragmentación jurídica por artículo)
1. **Problema encontrado:** `buscarEnOtelaxWisdom` opera únicamente por coincidencia de substrings/bigramas en memoria RAM; carece de embeddings, búsqueda vectorial, recuperación híbrida (BM25/léxica + vectorial + RRF/reranking), segmentación respetando artículos/capítulos y relaciones norma-jurisprudencia.
2. **Archivo y ubicación:** `server/services/otelaxWisdomService.js:344, 728-898`.
3. **Causa técnica:** Diseño inicial ligero en archivos `.md` en disco sin índice vectorial persistente en MongoDB.
4. **Impacto:** Baja precisión semántica (fallos ante sinónimos jurídicos o consultas conceptuales) y disparo innecesario de búsquedas externas.
5. **Solución propuesta:** Evolucionar OtelaxWisdom sobre MongoDB (`OtelaxDocumento` + `OtelaxFragmento` con embeddings, búsqueda híbrida léxica + vectorial compatible con MongoDB local/Atlas, reranking, chunking por artículo y trazabilidad completa) preservando los 469 documentos actuales (Etapa 3).
6. **Prioridad:** `P3 — MEDIO / ESTRATÉGICO` (objetivo central de Etapa 3).
7. **Dependencias de la corrección:** Evaluación de soporte de embeddings en FreeLLMAPI o motor local ligero compatible con Docker/Node 22.

---

## E. Orquestación IA, FreeLLMAPI y Control de Tokens

### E1. Bypass de la doble barrera de tokens en Editor, Redactor, Análisis de PDF, Resumen Documental y Memoria
1. **Problema encontrado:** `verificarDisponibilidadTokens` solo se invoca en `lexpyService.js:425` y `:634`. No se invoca en `/api/editor/razonamiento`, `/api/editor/analizar-pdf`, `/api/lexpy/redactar`, `analizarYResumirDocumento` ni `destilarYGuardarMemoria`. Adicionalmente:
   - `registrarConsumoArchivo` (`tokenAccountingService.js:181-191`) jamás se invoca en todo el código.
   - `tokenAccountingService.js:160-168` actualiza `periodoActual` sin resetear `tokensUsadosMes` cuando ocurre un bypass al cambiar de mes.
   - `verificarDisponibilidadTokens` tiene condición de carrera TOCTOU en llamadas concurrentes.
2. **Archivo y ubicación:** `server/services/editorService.js:293, 419`; `server/services/draftService.js:66`; `server/services/documentProcessorService.js:120`; `server/services/agentMemoryService.js:140`; `server/services/tokenAccountingService.js:45-191`.
3. **Causa técnica:** Controles de cuota aplicados en puntos aislados en lugar de centralizarse en la capa de orquestación IA.
4. **Impacto:** Un usuario bloqueado por cuota (o con el techo global del 98% alcanzado) puede seguir consumiendo tokens ilimitados desde el Editor o subiendo archivos.
5. **Solución propuesta:** Centralizar la verificación/reserva de cuota y métricas en el orquestador central de IA (Etapa 2 para cierre de bypass + Etapa 5 para router completo).
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Ninguna (Etapa 2 y Etapa 5).

### E2. Defectos de resiliencia, timeout, typo de variables y falso positivo de éxito en `aiProviderService.js`
1. **Problema encontrado:**
   - **Falso positivo de éxito (L133):** si falla el reintento con `auto:fast`, retorna el string `'En este momento el servicio inteligente...'` como si fuera una respuesta válida; esto contabiliza tokens, adjunta fuentes y **se guarda en `NormativaCache` por 7 días**.
   - **Timeout de Axios no reintentado (L102-108):** solo evalúa `error.code === 'ETIMEDOUT'`, pero Axios en timeouts emite `ECONNABORTED`.
   - **Latencia acumulada extrema (L85, L119):** `90s × 2 + 1.5s = 181.5s`, superando el timeout de Traefik/proxies.
   - **Parámetros ignorados (L322-334):** `ejecutarInferencia` acepta `temperatura` y `maxTokens` pero los descarta al llamar a `generarRespuestaIA`.
   - **Variables con doble M (L20-22):** `FREELMMAPI_*` (coexiste con `LEXPY_AI_*`, mantener alias por retrocompatibilidad y agregar `FREELMAPI_*` / `FREELLMAPI_*` si aplica sin romper producción).
   - **Sin router por complejidad ni métricas de latencia/disponibilidad.**
2. **Archivo y ubicación:** `server/services/aiProviderService.js:10-139, 291-334`.
3. **Causa técnica:** Implementación monolítica sin diferenciación entre errores de transporte y respuestas útiles.
4. **Impacto:** Respuestas de error cacheadas durante una semana, caídas silenciosas por timeout de Axios y falta de trazabilidad operativa.
5. **Solución propuesta:** Lanzar/retornar error estructurado `{ ok: false, error, codigo }` en fallos de inferencia, manejar `ECONNABORTED`, soportar `temperature`/`maxTokens` reales, y construir el Router de Modelos por tarea/complejidad con métricas (Etapa 2 + Etapa 5).
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Preservar nombres de variables de entorno existentes en Dokploy (Regla #8).

---

## F. Procesamiento Documental (PDF, Escaneados, DOCX, Imágenes)

### F1. PDFs escaneados sin OCR real, fuga de workers Tesseract y límites inconsistentes con BSON (16 MB vs 25 MB)
1. **Problema encontrado:**
   - PDFs escaneados no pasan por OCR (solo devuelven texto fijo `[PDF sin capa de texto seleccionable — requiere OCR]`).
   - Imágenes crean un worker `tesseract.js` nuevo por petición sin `finally { await worker.terminate() }` ni cola/límite de concurrencia (fuga de RAM/WASM y riesgo OOM).
   - Archivos `.doc` binarios pasan por `mammoth` (solo soporta `.docx`) y caen a decodificación `utf8` corrupta.
   - `expedienteController.js:257` admite 25 MB, `server.js:34` limita JSON a 20 MB (~15 MB base64) y MongoDB rechaza documentos BSON > 16 MB (`DocumentoExpediente.js:15`).
   - `lexpyController.js:22-66` acepta `archivosAdjuntos` sin validar extensión, cantidad ni tamaño máximo.
   - `editorService.js:398-403` lee PDFs como texto plano `utf8` con `fs.readFileSync`.
2. **Archivo y ubicación:** `server/services/documentProcessorService.js:10-95`; `server/controllers/expedienteController.js:245-285`; `server/controllers/lexpyController.js:22-66`; `server/services/editorService.js:398-403`; `server/models/DocumentoExpediente.js:15`.
3. **Causa técnica:** Falta de pipeline unificado de ingesta documental, manejo de recursos OCR y almacenamiento de archivos grandes (GridFS o storage aislado por usuario/expediente).
4. **Impacto:** Fallos al subir archivos > 15 MB, imposibilidad de analizar resoluciones judiciales escaneadas y riesgo de caída por OOM ante OCR concurrente.
5. **Solución propuesta:** Reparar `pdf-parse` v2 en Etapa 2 + cerrar fuga de workers Tesseract + alinear límites seguros; en Etapa 6 implementar pipeline completo con OCR real para PDFs escaneados (rasterización + Tesseract con cola acotada), preservación de páginas/errores/metadatos y soporte GridFS para archivos grandes sin migraciones destructivas.
6. **Prioridad:** `P2 — ALTO` (sub-ítem `pdf-parse` ya listado en `P0`).
7. **Dependencias de la corrección:** Verificar disponibilidad de herramientas de rasterización PDF (`poppler-utils`/`pdftoppm` o librería pura JS) en `Dockerfile` (Etapa 6).

---

## G. Base de Datos MongoDB / Mongoose, Rendimiento y Concurrencia

### G1. Fuga de RAM por lectura de `Buffer` sin `.select('-datos')` y consultas N+1
1. **Problema encontrado:** `DocumentoExpediente.datos` (Buffer binario) no tiene `select: false`, y `expedientesContextService.js:249-252, 338-343` hace `DocumentoExpediente.find({ expediente: exp._id })` dentro de un bucle `for` sin `.select('-datos')` ni `.lean()`.
2. **Archivo y ubicación:** `server/models/DocumentoExpediente.js:15`; `server/services/expedientesContextService.js:249-252, 338-343`.
3. **Causa técnica:** Carga ansiosa de binarios completos en cada consulta del chat con contexto de expedientes.
4. **Impacto:** Picos severos de consumo de memoria RAM y latencia al escalar cantidad/tamaño de documentos adjuntos.
5. **Solución propuesta:** Agregar `select: false` en `DocumentoExpediente.datos` (seleccionándolo explícitamente solo en `descargarDocumento` y lazy-extraction), eliminar N+1 usando `$in`, y usar `.lean()` en consultas de solo lectura.
6. **Prioridad:** `P2 — ALTO`.
7. **Dependencias de la corrección:** Verificar todos los sitios que leen `doc.datos` (`expedienteController.js:311`, `expedientesContextService.js:36`).

### G2. Bloqueos síncronos del Event Loop (`fs.*Sync` y `execSync`) y condiciones de carrera
1. **Problema encontrado:** `otelaxWisdomService.js` lee síncronamente cientos de archivos `.md` en `recargarIndice()` (cada 60s en `listarDocumentos` y tras cada guardado); `otelaxwisdomGithubSync.js` bloquea Node hasta 90s con `execSync` (`git`/`tar`) usando rutas `/tmp` fijas sin mutex; `agentMemoryService.js` duplica `backlinks` y `memoriaRouterService.js` sobrescribe archivos/estados sin atomicidad.
2. **Archivo y ubicación:** `server/services/otelaxWisdomService.js:199-381`; `server/services/otelaxwisdomGithubSync.js:3, 126, 141, 167, 173, 245`; `server/services/memoriaRouterService.js:69, 102, 143-169`; `server/services/agentMemoryService.js:184-220`.
3. **Causa técnica:** Uso de primitivas síncronas dentro del servidor HTTP y ausencia de locks/operaciones atómicas (`$push`, `findOneAndUpdate`).
4. **Impacto:** Congelamiento del servidor para todos los usuarios concurrentes durante sincronizaciones o recargas del índice.
5. **Solución propuesta:** Migrar a `fs.promises` / `execFile` asíncrono con mutex y rutas temporales únicas (`os.tmpdir()` + UUID), usar actualizaciones atómicas en MongoDB y actualización incremental del índice en Etapa 3.
6. **Prioridad:** `P2 — ALTO`.
7. **Dependencias de la corrección:** Etapa 2 (mutex/atomicidad) y Etapa 3 (índice incremental en MongoDB).

### G3. Índices faltantes, campos sensibles sin `select: false` y arrays sin tope
1. **Problema encontrado:** Faltan índices clave en `Expediente` (`abogadoAsignado`, `creadoPor`, `compartidoCon`, `cliente`, `estado`, `numero`), `DocumentoExpediente` (`{ expediente: 1, createdAt: -1 }`), `SesionChat` (`{ usuario: 1, updatedAt: -1 }`), `MovimientoFinanciero` (`{ tipo: 1, fecha: -1 }`), `EventoAgenda`, `LexpyFuenteCache` (TTL faltante en `expiraEn`). En `Usuario.js:49-50, 59, 61`, `iv`, `tag`, `usuarioCSJ` no tienen `select: false`. Arrays embebidos (`versiones`, `memoriaPersistente`, `mensajes`) crecen sin cota.
2. **Archivo y ubicación:** `server/models/Expediente.js`, `DocumentoExpediente.js`, `SesionChat.js`, `MovimientoFinanciero.js`, `EventoAgenda.js`, `LexpyFuenteCache.js`, `Usuario.js`, `BorradorEditor.js`.
3. **Causa técnica:** Esquemas creados progresivamente sin auditoría de consultas ni índices TTL.
4. **Impacto:** Collection scans crecientes, crecimiento ilimitado de `LexpyFuenteCache` y riesgo futuro de superar 16 MB BSON.
5. **Solución propuesta:** Añadir índices no destructivos en los esquemas (respetando Zero-Touch: solo `createIndex`, nunca borrar colecciones ni datos), aplicar `select: false` a metadatos criptográficos de `Usuario` y establecer retención/paginación controlada para versiones e hitos.
6. **Prioridad:** `P2 — ALTO`.
7. **Dependencias de la corrección:** Respaldo preventivo antes de crear nuevos índices en producción (Regla #9).

---

## H. Infraestructura Docker / Dokploy, Dependencias y Testing

### H1. `docker-compose.yml` falla al arrancar (mismatch de usuario MongoDB) y carece de volumen `/app/data`
1. **Problema encontrado:** `docker-compose.yml:11` configura `DATABASE_URL` con usuario `sysjuridico`, pero `mongo` en línea `:34` crea `MONGO_INITDB_ROOT_USERNAME: sysjur`. Además no monta volumen persistente para `/app/data` y tiene secretos débiles por defecto.
2. **Archivo y ubicación:** `docker-compose.yml:11-36`; `Dockerfile:1-22`; `.dockerignore:1-35`.
3. **Causa técnica:** Typo en credenciales default y configuración incompleta del servicio `app`.
4. **Impacto:** Cualquier despliegue local/staging vía `docker compose up` falla en autenticación contra MongoDB; la memoria en disco se pierde al recrear el contenedor; `.dockerignore` no excluye `data/otelaxwisdom/.cache_repo_zetti`, `memoria-estudio` ni `auto-aprendido`; el contenedor corre como `root` sin `HEALTHCHECK`.
5. **Solución propuesta:** Corregir mismatch de usuario, agregar volumen para `/app/data`, actualizar `.dockerignore`, agregar `USER node`, `npm ci --omit=dev` y `HEALTHCHECK` en `Dockerfile` (sin tocar variables de entorno productivas de Dokploy).
6. **Prioridad:** `P1 — CRÍTICO`.
7. **Dependencias de la corrección:** Ninguna (Etapa 2 / Etapa 8).

### H2. 7 vulnerabilidades de seguridad en dependencias de producción (`npm audit --omit=dev`) y ausencia total de pruebas
1. **Problema encontrado:**
   - `npm audit --omit=dev` reporta **7 vulnerabilidades**: 1 crítica (`proxy-addr`), 4 altas (`body-parser`, `follow-redirects`, `mongoose`, `undici`), 2 moderadas (`morgan`, `qs`).
   - `package.json` no posee script `test` ni pruebas unitarias/integración; `express-async-handler` y `express-validator` están instaladas sin uso; `firebase-admin` está en `devDependencies` pese a usarse en script `migrate:firestore`.
   - Existen 10 archivos `_srv*.log` residuales y un archivo de clave Firebase (`sys-juridico-firebase-adminsdk-*.json`) en la raíz del workspace local (no trackeados en Git, pero conviene alertar al administrador para mover la credencial fuera del workspace).
2. **Archivo y ubicación:** `package.json`, `package-lock.json`, raíz del workspace.
3. **Causa técnica:** Falta de política de actualización de dependencias y de pipeline de testing automatizado.
4. **Impacto:** Exposición a vulnerabilidades conocidas (ej. IP spoofing en `proxy-addr`, DoS en `undici`/`qs`, log injection en `morgan`) y regresiones silenciosas como `forzarWeb` y `pdf-parse`.
5. **Solución propuesta:** Implementar suite de tests nativos con `node:test` + supertest/mocks (sin dependencias pesadas innecesarias) en Etapa 2, ejecutar `npm audit fix` controlado verificando compatibilidad total, y limpiar archivos residuales locales.
6. **Prioridad:** `P1 — CRÍTICO` (audit) / `P2 — ALTO` (suite de tests).
7. **Dependencias de la corrección:** Validar compatibilidad de actualización menor de `mongoose` y Express con toda la suite de tests.

### H3. Service Worker (`public/sw.js`) no limpia caché al cerrar sesión y cachea orígenes externos
1. **Problema encontrado:** `sw.js:61-72` cachea cualquier GET fuera de `/api/` sin validar `url.origin === self.location.origin`, y `cerrarSesion()` (`api.js:33-37`) no purga Cache Storage ni `sessionStorage`.
2. **Archivo y ubicación:** `public/sw.js:45-72`; `public/js/api.js:33-37`.
3. **Causa técnica:** Estrategia de caché demasiado amplia en PWA.
4. **Impacto:** Persistencia de vistas cacheadas en dispositivos compartidos tras cerrar sesión.
5. **Solución propuesta:** Restringir caché del Service Worker a `url.origin === self.location.origin` y purgar cachés dinámicos al ejecutar `cerrarSesion()`.
6. **Prioridad:** `P3 — LEVE`.
7. **Dependencias de la corrección:** Ninguna (Etapa 8).

---

## Mapa de Dependencias entre Etapas de Remediación

```mermaid
flowchart TD
    E1["Etapa 1: Auditoría Completa (COMPLETADA)"] --> E2["Etapa 2: Reparación Crítica, Seguridad Base y Suite de Tests"]
    E2 --> E3["Etapa 3: Evolución de OtelaxWisdom (RAG Híbrido + Vectorial en MongoDB)"]
    E2 --> E6["Etapa 6: Procesamiento Documental Real (PDF v2 + OCR Escaneados + GridFS)"]
    E3 --> E4["Etapa 4: Investigación Jurídica Paraguaya Oficial y Trazabilidad Normativa"]
    E3 --> E5["Etapa 5: Orquestación Techapyrã IA y Router FreeLLMAPI"]
    E4 --> E5
    E5 --> E7["Etapa 7: Integración Profunda del Editor Judicial con Verificación de Citas"]
    E6 --> E7
    E2 --> E8["Etapa 8: Hardening Integral de Seguridad, XSS/CSP/CORS y Docker"]
    E7 --> E9["Etapa 9: Suite de Evaluación de Calidad Jurídica y Benchmark Anti-Alucinación"]
    E8 --> E9
```

---

## Próximos Pasos (Pendiente de Aprobación)

Con esta auditoría concluida y documentada, **no se ha modificado todavía código de producción**. El plan detallado paso a paso se encuentra en `tasks/plan.md` y el tablero de control en `tasks/todo.md`. Al recibir tu aprobación, iniciaremos la **Etapa 2** en la rama `audit/sysjuridico-complete-review` con enfoque TDD (Rojo-Verde-Refactor) y commits incrementales por bloque funcional.

---

## Reconciliación de hallazgos posteriores — 3 de diciembre de 2026

Este bloque actualiza el estado de hallazgos específicos corregidos después de la auditoría inicial; no reemplaza el inventario histórico ni declara cerrados automáticamente todos sus puntos A–H.

| Hallazgo / control | Estado actual | Evidencia y límite |
|---|---|---|
| Valores inseguros predeterminados en `docker-compose.yml` | **Corregido** | URI, JWT, usuario y contraseña de seed/Mongo requieren variables explícitas. Revisar la configuración secreta de Dokploy antes de cualquier despliegue. |
| Acceso a documentos privados Otelax sin ACL por estudio/propietario | **Mitigado** | Lista, lectura y operaciones administrativas aplican ACL de usuario/estudio/autorizados. Documentos heredados sin metadata de estudio quedan denegados; su clasificación requiere revisión humana. |
| CORS abierto | **Corregido en código** | `CORS_ORIGINS` define origins exactos; localhost solo se añade en desarrollo. Test unitario aprobado; los origins reales de producción deben configurarse en Dokploy. |
| CSP global concurrente con CSP por página | **Corregido en código** | Helmet no emite una segunda CSP global; el middleware continúa aplicando la política por HTML. No se realizó prueba visual completa de navegador en esta corrida. |
| `pdftoppm` ausente en la imagen | **Corregido localmente** | El Dockerfile instala `poppler-utils`; `pdftoppm -v` se comprobó en una imagen local construida. La imagen de Dokploy no ha sido construida ni desplegada. |
| Falta de respaldo previo e ingesta persistente Otelax | **Pendiente operativo** | Se agregó script que requiere `MONGO_URI` y compose aislado. No se instaló `mongodump`, no se generó backup y no se ejecutó ingesta. |
| Router FreeLLMAPI, blacklist y fallback | **Corregido en código / no verificado externamente** | Discovery, caché, fallback/cooldowns y telemetría tienen tests simulados; no se consultó `/models` real ni se verificaron los IDs/planes del proveedor. |
| Dependencias vulnerables de producción | **Corregido según auditoría actual** | Dependencias compatibles actualizadas y Sharp a 0.35.6; `npm audit --omit=dev` reporta 0 vulnerabilidades. El árbol completo conserva vulnerabilidades moderadas en dependencias de desarrollo. |
| Cierre global del inventario A–H, permisos integrales y JWT en almacenamiento del navegador | **Pendiente de reconciliación** | Tests locales no certifican cada endpoint ni sustituyen pruebas multiusuario, revisión de dependencias, auditoría de navegador o pentest. |

La corrida local de esta consolidación reportó **94/94 pruebas aprobadas**; no es certificación de producción. Para el resumen por etapa y limitaciones, consultar [INFORME_CONSOLIDADO_SYSJURIDICO.md](./INFORME_CONSOLIDADO_SYSJURIDICO.md).
