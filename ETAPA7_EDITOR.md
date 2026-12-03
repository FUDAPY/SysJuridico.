# Etapa 7 — Integración del Editor Judicial

## Arquitectura implementada

El endpoint autenticado de razonamiento del Editor conserva la validación del expediente y pasa el `estudioId` de la sesión al servicio. Antes de generar, el servicio consulta OtelaxWisdom con el identificador de usuario, estudio y rol; el motor RAG aplica sus filtros de visibilidad y solo incluye contenido aprobado o verificado por una persona.

La evidencia recuperada se entrega al modelo como datos JSON no confiables, limitada a cinco fragmentos y 1.800 caracteres por fragmento. Las consultas de recuperación del Editor usan embeddings locales, incluso si hay un proveedor remoto configurado, porque pueden contener texto privado del expediente. Sin resultados, el prompt ordena no inventar normas, artículos ni jurisprudencia. Tras generar, el verificador de citas de Etapa 5 contrasta las referencias con esos fragmentos y elimina del borrador los enunciados que contienen citas inexistentes o parcialmente incorrectas. Las bases mostradas en la respuesta se derivan únicamente de citas coincidentes e incluyen URL, identificador y hash del fragmento, estado de revisión y vigencia cuando están disponibles.

La interfaz distingue la estrategia interpretativa propuesta por IA de las fuentes recuperadas. Una cita coincidente significa que coincide con evidencia del RAG; no demuestra vigencia. Se conserva expresamente `NO_VERIFICADA` cuando ese es el estado de la fuente.

## Cambios

- `server/routes/editor.routes.js`: transmite el estudio de la sesión autenticada al servicio.
- `server/services/editorService.js`: recuperación autorizada, prompt acotado y posverificación de citas.
- `public/editor.html` y `public/js/editor.js`: muestra procedencia, estado de verificación, vigencia y limitaciones.
- `tests/unit/t7-editor-evidence.test.js`: pruebas de prompt, ausencia de evidencia, filtrado de citas y conexión con RAG.

## Validación local

- Pruebas focalizadas de Etapa 5 + Etapa 7: 17/17 aprobadas.
- Suite completa `npm test`: 76/76 aprobadas (0 fallos, 0 omitidas), incluyendo las pruebas posteriores de seguridad y privacidad.
- `node --check` de los archivos JavaScript modificados: aprobado.
- `git diff --check`: aprobado.
- No se hizo una llamada de generación a FreeLLMAPI ni una prueba contra una instancia real de MongoDB; estas pruebas unitarias no demuestran disponibilidad externa ni operación productiva.

## Límites y operación

- La comprobación de citas verifica coincidencia con fragmentos recuperados; no prueba por sí sola la exactitud semántica de cada afirmación ni la vigencia legal.
- La detección y eliminación opera por enunciados asociados a citas detectadas. Un profesional debe revisar el documento completo antes de presentarlo.
- No se activa ingesta automática, GridFS, ni publicación automática de documentos.
- No se ejecutó despliegue y no se modificó producción.
- La ingesta persistente de OtelaxWisdom en staging permanece pendiente; esta etapa no la sustituye ni afirma haberla probado.
