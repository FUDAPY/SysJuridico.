# SysJurídico — Informe consolidado ejecutivo y técnico

- **Fecha de consolidación:** 3 de diciembre de 2026
- **Rama de trabajo:** `audit/sysjuridico-complete-review`
- **Alcance:** consolidación de la auditoría inicial y de los informes de las Etapas 4 a 9, incluyendo correcciones y validaciones realizadas en esta rama.
- **Estado del árbol de trabajo:** los cambios están registrados en cuatro commits locales de la rama de auditoría; el árbol queda limpio. No se debe asumir que el contenido está desplegado.
- **Producción:** no se desplegó ni se modificó durante los trabajos aquí reportados.

> **Criterio de certeza:** “Verificado localmente” significa que se ejecutó una prueba o comprobación en este repositorio. No equivale a una prueba en Dokploy, staging o producción. Los reportes históricos se identifican como tales cuando su ejecución ocurrió antes de la corrida más reciente.

## 1. Resumen ejecutivo

SysJurídico recorrió la auditoría inicial y las etapas autorizadas hasta la evaluación de calidad (Etapa 9). En esta rama se implementaron correcciones y componentes para RAG, verificación de fuentes y citas, OCR, integración del Editor Judicial, aislamiento de embeddings privados y CSP.

### Estado general

| Etapa | Alcance | Estado actual |
|---|---|---|
| 1 | Auditoría integral del repositorio | Completada y documentada; el informe inicial necesita reconciliarse con todos los cambios posteriores. |
| 2 | Reparación del sistema | Reportada como completada en el historial; no todos los hallazgos del inventario inicial han sido re-auditados después de las modificaciones. |
| 3 | OtelaxWisdom / RAG híbrido | Implementada en código según cambios y pruebas; no certificada contra una ingesta persistente real en staging. |
| 4 | Fuentes jurídicas oficiales | Conectores y controles implementados; backup e ingesta persistente en staging siguen pendientes. |
| 5 | Router jurídico y verificador de citas | Implementada; pruebas unitarias aprobadas; no equivale a validación jurídica humana. |
| 6 | OCR y gestión documental | Implementada; `pdftoppm` verificado en imagen local construida. Precisión OCR real y GridFS contra MongoDB continúan pendientes. |
| 7 | Integración avanzada del Editor | Implementada y probada localmente; no se probó generación real contra FreeLLMAPI/Gemini ni MongoDB de staging. |
| 8 | Seguridad | Hallazgos identificados corregidos en las rutas cubiertas; Helmet/CSP se activó por página y pasó pruebas de configuración. No es una certificación de seguridad ni una prueba de penetración. |
| 9 | Evaluación de calidad | Benchmark determinista agregado; recuperación local obtuvo Hit@3 4/4 y la suite final pasó 94/94. No se midió calidad de generación real. |

### Luz verde

**Se puede continuar el desarrollo en esta rama. No hay luz verde para despliegue, producción, ni para afirmar que staging fue ingerido.** Antes de una habilitación operativa se deben cerrar los pendientes enumerados en la sección 7, especialmente las verificaciones de staging y las comprobaciones en infraestructura real.

### Aclaración sobre la numeración de etapas

En la solicitud original había nueve etapas y la Etapa 5 era la orquestación de Techapyrã IA/FreeLLMAPI. En autorizaciones posteriores el usuario estableció una numeración de trabajo específica: Etapa 4 fuentes oficiales, Etapa 5 router/verificador, Etapa 6 OCR, Etapa 7 Editor, Etapa 8 seguridad y Etapa 9 evaluación. Este informe respeta la numeración posterior para el avance realizado y también registra los componentes de la hoja de ruta original que no quedan demostrados solo por esas autorizaciones.

| Alcance original | Trazabilidad en este trabajo | Estado |
|---|---|---|
| Etapa 1: auditoría | Auditoría inicial en `AUDITORIA_SYSJURIDICO.md`. | Completada como baseline; conciliación final pendiente. |
| Etapa 2: reparación | Pruebas y correcciones distribuidas por servicios y etapas posteriores. | Reportada como completada; revisión global actualizada pendiente. |
| Etapa 3: RAG avanzado | OtelaxWisdom híbrido, embeddings y fragmentación; evaluación T3.4 local. | Implementado; ingesta MongoDB staging pendiente. |
| Etapa 4: investigación jurídica oficial | Coincide con Etapa 4 posterior. | Conectores implementados; staging pendiente. |
| Etapa 5: orquestación FreeLLMAPI/modelos | Complementa la Etapa 5 posterior con selección por tarea, discovery de `/models`, caché, fallback/cooldown y registro de modelo/latencia/tokens. | **Implementado y probado con mocks; disponibilidad real e IDs configurados pendientes de validación con el proveedor.** |
| Etapa 6: procesamiento documental | Coincide con Etapa 6 posterior. | OCR local y almacenamiento opcional implementados; validación en infraestructura pendiente. |
| Etapa 7: Editor Judicial | Coincide con Etapa 7 posterior. | RAG y verificación de citas integrados; exportación, versionado y flujos existentes requieren regresión funcional end-to-end adicional. |
| Etapa 8: seguridad | Coincide con Etapa 8 posterior. | XSS/embeddings/CSP/CORS abordados; revisión integral y pentest siguen pendientes. |
| Etapa 9: evaluación | Coincide con Etapa 9 posterior. | Benchmark local agregado; conjunto oro y calidad real del LLM no medidos; suite 94/94. |

## 2. Estado de pruebas y evidencia

### Corrida local más reciente

- `npm test`: **94 aprobadas, 0 fallidas, 0 omitidas** en la corrida más reciente de esta consolidación.
- `node --check` sobre los archivos JavaScript modificados: aprobado.
- `git diff --check`: aprobado.
- Benchmark de OtelaxWisdom sobre el acervo local:
  - Hit@3: **4/4** consultas de regresión.
  - Caso fuera de dominio: rechazado sin resultados.
  - Latencia observada en esa corrida: aproximadamente **441 ms** de promedio de recuperación; es variable y no constituye SLA.
- Benchmark determinista de verificación de citas: **6/6** disposiciones esperadas.
- CSP:
  - 13 páginas HTML detectadas y con una política calculada por página.
  - Encabezado máximo medido: **3.429 bytes**.
  - La política de JavaScript no incluye `unsafe-inline` ni `unsafe-eval`.
  - Smoke test local de Express Static: respuesta HTTP 200 y CSP presente.

### Límites de la evidencia

- Estas son pruebas locales. No acreditan comportamiento en un servidor Dokploy ni en una base MongoDB real.
- No hubo llamada de generación a FreeLLMAPI/Gemini durante las pruebas de Etapas 7 y 9.
- La evaluación de citas comprueba reglas estructurales y coincidencias con evidencia recuperada; no demuestra que la interpretación sea jurídicamente correcta.
- El Hit@3 mide recuperación frente al corpus disponible, no autenticidad de cada documento, exactitud de vigencia ni exhaustividad jurídica.
- Los resultados históricos de pruebas anteriores (por ejemplo, 38/38, 68/68 y 79/79) pertenecen a distintas corridas y no reemplazan la última corrida de 94/94.

## 3. Hallazgos de la auditoría inicial

La auditoría inicial está en [AUDITORIA_SYSJURIDICO.md](./AUDITORIA_SYSJURIDICO.md), con fecha 1 de diciembre de 2026. Allí se identificaron **7 hallazgos P0, 12 P1, 9 P2 y 6 P3**. Ese inventario describe el estado de referencia inspeccionado y no debe leerse como el estado actual sin revisar cada hallazgo contra el código final.

### Categorías auditadas inicialmente

1. Errores de ejecución, imports rotos y contratos frontend/backend.
2. Autenticación, autorización, IDOR, mass assignment y acceso administrativo.
3. Funcionalidades CSJ o conectores que aparentaban éxito sin evidencia real.
4. RAG, contaminación de corpus y citas jurídicas sin fuente.
5. Orquestación de IA, cuota/tokens, resiliencia y timeouts.
6. PDF, OCR, formatos documentales, límites de tamaño y recursos de OCR.
7. MongoDB, buffers, índices, concurrencia, rendimiento y bloqueos síncronos.
8. Docker/Dokploy, dependencias, pruebas y caché del service worker.

### Seguimiento resumido de hallazgos

| Hallazgo de referencia | Resultado posterior conocido | Estado |
|---|---|---|
| Aislamiento entre expedientes/estudios | El usuario reportó como corregido el problema crítico de aislamiento; cambios posteriores incorporaron filtros por estudio y ACL y pruebas T6. | Corregido según implementación/reportes; la matriz completa multiusuario requiere prueba de integración con usuarios de estudios distintos. |
| Error del chat por parámetros no definidos | Se añadió una prueba T2.2 para parámetros `forzarWeb` y `usuarioRol`; suites actuales pasan. | Cubierto por pruebas locales. |
| Extracción de PDF digital incompatible | Se incorporó el servicio unificado de procesamiento documental y pruebas para PDF digital. | Cubierto por pruebas locales; no valida PDFs reales del entorno de producción. |
| Import/reindexado de memoria | El informe inicial propuso corregirlo; la prueba T2.2 cubre ausencia del import roto. | Cubierto por esa prueba; no se certifica aquí toda sincronización persistente. |
| Endpoints Editor/expediente con autenticación y permisos | Se agregaron controles en rutas y servicios en etapas posteriores; pruebas existentes incluyen `protect` y controles ACL. | Parte cubierta; cada endpoint enumerado en la auditoría inicial debe revalidarse antes de despliegue. |
| Filtración del RAG y cachés | Se implementaron filtros ACL, exclusión de documentos no aprobados y controles de estudio; el informe T5 describe cachés privados desactivados. | Cubierto por pruebas unitarias; falta validación end-to-end con MongoDB real y cuentas de distintos estudios. |
| Respuestas o conectores ficticios | Se incorporaron conectores con estados de fuente, errores y respuesta sin datos placebo. | Cubierto por T4; portales reales y condiciones de acceso siguen dependiendo de disponibilidad y verificación operativa. |
| Citas inventadas en el Editor | Etapa 7 conecta recuperación y verificación posterior; elimina enunciados con citas no respaldadas. | Corregido en flujo del Editor; persiste revisión humana y límites semánticos del verificador. |
| OCR y fugas de workers | Se incorporó Tesseract.js local, Sharp, extracción por página y metadatos. | `pdftoppm` verificado en imagen local; faltan pruebas reales de precisión y carga en Dokploy. |
| XSS del selector de expedientes del Editor | Se reemplazó interpolación HTML de carátulas por nodos DOM y `textContent`. | Corregido y cubierto por prueba T8. |
| Exposición de texto privado a embeddings externos | Se fuerza embedding local para consultas del Editor y documentos privados/estudio. | Corregido para las rutas cubiertas y probado interceptando la llamada HTTP; no se certifica todo flujo externo de IA. |
| CSP deshabilitada | Helmet está activo y la CSP se genera por página con hashes de scripts/manejadores existentes. | Implementado y probado localmente; revisar compatibilidad de navegadores antes de cualquier despliegue. |
| CORS, token en `localStorage`, cuotas, índices, Docker y otros hallazgos del inventario | No todos tienen evidencia de cierre consolidada en esta sesión. | **Pendiente de reconciliación explícita** contra el inventario inicial y la configuración real; no declararlos resueltos por inferencia. |

## 4. Informe por etapas

### Etapa 1 — Auditoría integral

- **Solicitud original:** inspeccionar estructura, backend, frontend, rutas, controladores, modelos, seguridad, IA, RAG, documentos, conectores, Docker/Dokploy, rendimiento y dependencias; registrar problema, archivo, causa, impacto, solución, prioridad y dependencias.
- **Entregable:** [AUDITORIA_SYSJURIDICO.md](./AUDITORIA_SYSJURIDICO.md).
- **Estado:** completada como auditoría inicial. El informe tiene conteos y prioridades para su momento; varios hallazgos son previos a correcciones posteriores. Se necesita un pase de cierre hallazgo por hallazgo para declarar la remediación integral terminada.

### Etapa 2 — Reparación del sistema

- **Objetivos:** corregir errores de ejecución/lógica, autenticación, permisos, validación, manejo de excepciones, integridad de MongoDB y rendimiento; crear pruebas sin romper funcionalidades.
- **Resultado reportado:** correcciones de bugs críticos y pruebas T2; las ejecuciones posteriores informaron 50/50 y luego 68/68/79/79 según el estado de cada etapa.
- **Evidencia actual:** la suite integral final pasa 94/94.
- **Pendiente:** los conteos de tests no prueban que cada ítem de la auditoría antigua esté corregido. Reconciliar cada punto A–H, especialmente seguridad de todos los endpoints, CORS, cuotas, Docker, datos sensibles y dependencias.

### Etapa 3 — OtelaxWisdom / RAG híbrido

- **Objetivos:** búsqueda léxica y semántica, embeddings, vectorial/híbrida, reranking, fragmentación jurídica, metadatos, versiones, duplicados, actualización incremental, ACL y revisión humana.
- **Resultado:** existe implementación de RAG híbrido sobre OtelaxWisdom y MongoDB, además de recuperación local desde el corpus empaquetado.
- **Medición local actual:** Hit@3 4/4 y caso negativo rechazado. Se midió en corpus local; no es una medición de precisión jurídica independiente.
- **Pendiente:** ingesta persistente en MongoDB de staging, validación con datos de staging aislados y pruebas con permisos reales entre estudios. No afirmar que la base persistente fue operada.

### Etapa 4 — Fuentes jurídicas oficiales de Paraguay

- **Informe:** [ETAPA4_CONECTORES_JURIDICOS.md](./ETAPA4_CONECTORES_JURIDICOS.md).
- **Conectores implementados:** BACN, CSJ/Poder Judicial, Gaceta Oficial y SILpy mediante mecanismos permitidos de consulta; no se presume API estable cuando la fuente es HTML.
- **Controles:** allowlist HTTPS, recuperación y errores trazables, límites/reintentos, hash/versionado, rechazo de resultados vacíos/placebo, estados de procedencia y vigencia no inferida automáticamente.
- **Pruebas históricas:** 38/38 suite y 10/10 T4; dry-run histórico: 215 documentos, 15.953 fragmentos, cero errores/duplicados.
- **Backup e ingesta real:** **no ejecutados**. En el entorno faltaron credenciales de staging y `mongodump`; no se confirmó la separación de infraestructura/credenciales respecto a producción.
- **Siguiente paso operativo:** confirmar aislamiento real de staging; ejecutar dry-run, backup verificable, inspección de backup, ingesta solo con guardas staging y comprobación de conteos/ACL. Detenerse ante cualquier duda de recursos compartidos.
- **Reversión:** está descrita en el informe de Etapa 4 y requiere restaurar el backup del staging, nunca producción.

### Etapa 5 — Router jurídico y verificador de citas

- **Informe:** [ETAPA5_ROUTER_VERIFICADOR.md](./ETAPA5_ROUTER_VERIFICADOR.md).
- **Cobertura del router:** legislación, jurisprudencia, expedientes, escritos, contratos, dictámenes, laboral, documentos PDF, administrativo/notarial e investigación.
- **Verificación:** extracción de ley/número/año/artículo, comparación con evidencia recuperada, estados verificada/parcial/no encontrada/sin evidencia y eliminación de afirmaciones asociadas a citas no respaldadas.
- **Pruebas:** `tests/unit/t5-legal-router-citation-verifier.test.js` cubre tareas, artículos, año, citas inexistentes/parciales, ausencia de evidencia, trazabilidad e integración.
- **Pendiente:** verificación léxico-estructural no es análisis jurídico humano ni garantiza vigencia. Mantener aprobación humana antes de publicar corpus oficial.

### Etapa 6 — OCR y procesamiento documental

- **Informe:** [ETAPA6_OCR_DOCUMENTOS.md](./ETAPA6_OCR_DOCUMENTOS.md).
- **Implementación:** PDF digital/escaneado e imágenes, OCR local con Tesseract.js, normalización con Sharp, trazabilidad por página, SHA-256, detección de duplicados, clasificación y metadatos heurísticos.
- **Almacenamiento:** Buffer compatible y GridFS opcional, desactivado por defecto; no se hizo migración de archivos existentes.
- **Privacidad:** documentos de expedientes no se incorporan al RAG jurídico global; ingestas privadas fuerzan embeddings locales.
- **Pruebas históricas:** T6 18/18 y suite 68/68 según reportes previos; la suite actual incluye T6 y pasa dentro de 94/94.
- **Pendientes:** validar el build en Dokploy, medir con corpus judicial autorizado, probar rotación/inclinación, PDFs extensos/ilegibles, GridFS con MongoDB real y ACL entre estudios.

### Etapa 7 — Integración avanzada del Editor Judicial

- **Informe:** [ETAPA7_EDITOR.md](./ETAPA7_EDITOR.md).
- **Implementación:** recuperación OtelaxWisdom con identidad/estudio/rol, prompts con evidencia JSON no confiable, embeddings locales para consultas privadas, verificación posterior y trazabilidad por URL/id/hash/estado.
- **Control de errores:** sin evidencia se prohíbe inventar citas; citas no respaldadas o parcialmente incorrectas se eliminan del borrador; la vigencia `NO_VERIFICADA` se conserva.
- **Pruebas focalizadas reportadas:** T5 + T7 17/17; pruebas T7 incluidas en la suite final.
- **Pendiente:** revisión profesional de textos generados y pruebas reales con proveedor de IA, base persistente y expedientes autorizados.

### Etapa 8 — Seguridad

- **Informe:** [ETAPA8_SEGURIDAD.md](./ETAPA8_SEGURIDAD.md).
- **Hallazgos corregidos:** XSS almacenado del selector de expedientes; riesgo de exfiltrar texto privado a proveedor remoto de embeddings; CSP deshabilitada.
- **CSP:** Helmet habilitado, políticas específicas para las 13 páginas HTML, hashes para scripts y manejadores inline, sin `unsafe-inline` en fuentes JavaScript ni `unsafe-eval`; `style-src` mantiene `unsafe-inline` por estilos actuales.
- **Pruebas:** pruebas focalizadas CSP/XSS/privacidad y CORS aprobadas; suite final 94/94; encabezado HTTP verificado con smoke test local.
- **Pendiente:** probar navegadores soportados, revisar CSP/style inline, auditar CORS/JWT/localStorage y completar prueba de penetración. Esta revisión estática no certifica seguridad integral.

### Etapa 9 — Evaluación de calidad

- **Informe:** [ETAPA9_EVALUACION_CALIDAD.md](./ETAPA9_EVALUACION_CALIDAD.md).
- **Benchmark agregado:** `tests/unit/t9-quality-evaluation.test.js`, con casos exactos, año/artículo incorrectos, cita parcial, norma ausente, sin evidencia, trazabilidad, vigencia modificada y clasificación de tarea.
- **Resultado:** benchmark de citas, 6/6; recuperación T3.4, Hit@3 4/4 y rechazo de negativo; suite total 94/94.
- **Pendiente:** evaluación con conjunto oro independiente, autenticidad/vigencia verificada por profesionales, calidad de generación real, latencia y tokens de LLM, y corpus OCR autorizado.

## 5. Seguridad, ACL y privacidad — estado consolidado

| Superficie | Estado informado/implementado | Evidencia o limitación |
|---|---|---|
| Expedientes y estudio | Filtrado por `estudioId` y ACL implementado en superficies modificadas. | Requiere pruebas integrales multiusuario y de cuentas distintas. |
| Documentos y GridFS | Almacenamiento opcional y controles de acceso en rutas de documentos. | GridFS no está habilitado/validado con una instancia real según evidencia disponible. |
| RAG | Filtra documentos privados y no aprobados según ACL; exclusión de fichas de expediente de búsquedas globales. | Unit tests no sustituyen consulta de MongoDB persistente ni revisión de índices/cache. |
| Embeddings | Forzados localmente para Editor y documentos con visibilidad privada/estudio/propietario/autorizados. | Pruebas interceptan cliente HTTP y demuestran que la ruta no lo invoca bajo esas condiciones. |
| HTML/DOM | El hallazgo concreto de carátula en Editor se corrigió con `textContent`; se activó CSP. | Otras inserciones de HTML dinámico identificadas por auditoría inicial necesitan repaso global actualizado. |
| CSP | Activa en middleware Helmet y aplicada a páginas HTML por política/hashes. | Compatibility test visual real pendiente; `style-src` mantiene inline styles. |
| CORS y almacenamiento JWT | CORS ahora usa `CORS_ORIGINS` con orígenes exactos; helmet ya no aplica una CSP global adicional a las CSP por página. | Tests locales aprobados; la prueba interactiva de CSP y la revisión del almacenamiento JWT siguen pendientes. |
| Documentos privados Otelax | Listado, lectura, modificación, aprobación y eliminación aplican propietario/estudio/usuarios autorizados. Documentos privados heredados sin metadata de estudio quedan denegados. | Prueba unitaria de ACL aprobada; asignación segura de metadata a documentos heredados queda pendiente, sin migración automática. |
| Proveedor de IA | Router de tareas, discovery `/models` con caché, listas de modelos, blacklist, fallback/cooldown y métricas implementados. | Fallback/blacklist probados con mocks. No se consultó proveedor real; disponibilidad e IDs exactos están pendientes de verificación con credenciales autorizadas. |

## 6. Archivos e informes de referencia

- [AUDITORIA_SYSJURIDICO.md](./AUDITORIA_SYSJURIDICO.md): inventario inicial de problemas y prioridades.
- [ETAPA4_CONECTORES_JURIDICOS.md](./ETAPA4_CONECTORES_JURIDICOS.md): fuentes oficiales, guardas de staging y reversión.
- [ETAPA5_ROUTER_VERIFICADOR.md](./ETAPA5_ROUTER_VERIFICADOR.md): router y control de citas.
- [ETAPA6_OCR_DOCUMENTOS.md](./ETAPA6_OCR_DOCUMENTOS.md): OCR y GridFS.
- [ETAPA7_EDITOR.md](./ETAPA7_EDITOR.md): integración del Editor.
- [ETAPA8_SEGURIDAD.md](./ETAPA8_SEGURIDAD.md): correcciones de seguridad y CSP.
- [ETAPA9_EVALUACION_CALIDAD.md](./ETAPA9_EVALUACION_CALIDAD.md): benchmark de calidad.

Pruebas relevantes:

- `tests/unit/t4-official-sources-verification.test.js`
- `tests/unit/t5-legal-router-citation-verifier.test.js`
- `tests/unit/t6-document-processing.test.js`
- `tests/unit/t7-editor-evidence.test.js`
- `tests/unit/t8-editor-xss.test.js`
- `tests/unit/t8-content-security-policy.test.js`
- `tests/unit/t9-quality-evaluation.test.js`
- `tests/unit/t3-4-real-corpus-eval.test.js`

## 7. Pendientes priorizados antes de afirmar preparación operativa

### Bloqueantes para la validación de staging

1. Confirmar con evidencia que la base, credenciales, almacenamiento y red de staging son independientes de producción.
2. Obtener variables de staging de un administrador de forma segura; no escribir credenciales en el repositorio ni en este informe.
3. Asegurar disponibilidad de `mongodump`/`mongorestore`.
4. Ejecutar dry-run y validar duplicados/integridad.
5. Ejecutar backup, comprobar tamaño y poder inspeccionarlo/restaurarlo.
6. Solo después, ejecutar ingesta con las guardas `--staging`, colecciones vacías y confirmación explícita.
7. Medir documentos/fragmentos/errores/rechazos, revisar ACL y ejecutar procedimiento de reversión.

### Bloqueantes para certificación del Editor/documentos

1. Confirmar `pdftoppm` dentro de la imagen real de Dokploy y medir OCR con documentos judiciales autorizados.
2. Validar Buffer/GridFS con MongoDB de prueba: carga, deduplicación, hash, descarga, borrado y reversión.
3. Realizar pruebas de acceso con usuarios de al menos dos estudios distintos en rutas de documento, expediente, RAG, cachés e ingesta.
4. Probar CSP visual/funcionalmente en navegadores soportados, incluyendo login, dashboard, Editor, formularios, herramientas y menús.
5. Validar generación con proveedor de IA autorizado usando datos sintéticos o especialmente aprobados; medir tokens, latencia y fallos sin enviar documentos privados sin autorización.

### Cierre de auditoría global

1. Reconciliar todos los hallazgos A–H de [AUDITORIA_SYSJURIDICO.md](./AUDITORIA_SYSJURIDICO.md) contra la rama actual.
2. Confirmar estado de CORS, JWT, rate limiting, cuotas, permisos administrativos, Docker/Dokploy y vulnerabilidades de dependencias.
3. Actualizar el informe inicial con estados `corregido`, `parcial`, `pendiente` y evidencia de pruebas para cada hallazgo.
4. Revisar todos los cambios acumulados en la rama; separar commits pequeños y reversibles solo cuando se solicite.

## 8. Restricciones respetadas y decisiones pendientes

- No se modificó la rama `main`.
- No se añadieron credenciales al código ni se modificaron secretos de producción.
- No se ejecutó migración destructiva ni se eliminaron documentos.
- GridFS permanece opcional y sin migración automática.
- No hubo despliegues.
- La ingesta persistente de OtelaxWisdom en staging sigue pendiente.
- No se ejecutó ni se afirmó una validación de producción.
- La Etapa 9 está completa para el benchmark local. La siguiente etapa del plan original requeriría autorización explícita; este documento no autoriza comenzar etapas nuevas, despliegues, staging o producción.

## 9. Conclusión

La rama cuenta con implementación y pruebas locales para las Etapas 4–9 y correcciones adicionales de seguridad y privacidad. La corrida final de la suite fue satisfactoria (**94/94**). Esto permite **continuar desarrollo**, pero no equivale a certificación integral ni a autorización operativa. La ingesta de staging, las pruebas con infraestructura real, la reconciliación total de hallazgos de la auditoría inicial y la verificación humana de calidad/vigencia jurídica siguen siendo pendientes explícitos.

## 10. Cierre de consolidación y UX móvil — 3 de diciembre de 2026

### Ejecutivo

- Se completó la navegación inferior móvil, cajón “Más”, mejoras de Editor/expedientes y superficies táctiles mediante cambios en `public/`.
- Se implementó router FreeLLMAPI con selección por tarea, discovery de modelos, caché, exclusión de proveedores/modelos prohibidos y fallback en la misma petición ante `429`, `502`, `503`, `504` y timeout.
- Se creó `docker-compose.staging.yml` con Mongo, red y volúmenes propios; únicamente publica la app en loopback. Su interpolación se validó sin iniciar contenedores ni bases.
- Se eliminaron credenciales predeterminadas de `docker-compose.yml`; ahora son variables obligatorias. Se añadió backup seguro que requiere `MONGO_URI` y nunca imprime la URI.
- Se aplicó autorización por usuario/estudio a documentos privados Otelax; datos heredados sin atribución quedan inaccesibles hasta una asignación revisada.
- No se hizo backup, ingesta real, despliegue ni migración. Los cambios se organizaron en commits locales sobre la rama de auditoría; no hubo merge/push y `main` no fue modificada.

### Técnico y evidencia

| Cambio | Evidencia local | Límite operativo |
|---|---|---|
| Imagen OCR | `podman build` exitoso; `pdftoppm -v` dentro de la imagen respondió Poppler 25.12.0. Tamaño reportado por Podman: **534.474.092 bytes**. | No es una imagen desplegada en Dokploy; `/app/node_modules` ocupa aproximadamente 308 MiB. |
| Datos build context | `.dockerignore` excluye `/data` y `/backups` además de documentos subidos/secretos. | Verificar configuración final de Dokploy y volúmenes antes de desplegar. |
| Compose staging | `docker compose ... config -q` pasó con credenciales sintéticas locales; red y volúmenes usan nombres `sysjuridico_staging_*`. | Stack no iniciado; no se demostró independencia de infraestructura administrada. |
| Backup Mongo | `scripts/backup-mongo.sh` valida `MONGO_URI`, usa permisos restrictivos y suprime diagnósticos que podrían revelar credenciales. | No ejecutado: `mongodump` no está instalado en este entorno. No hay archivo de backup. |
| Router FreeLLMAPI | Pruebas simuladas de `/models`, blacklist, 429/502/503/504, timeout/cooldown y fallback aprobadas; registro global guarda modelo, tarea y latencia. | IDs dinámicos, cuotas reales y disponibilidad del servicio no fueron validados en vivo. |
| CORS/CSP | Pruebas unitarias de allowlist CORS y CSP por página pasan. | La prueba interactiva del agente cubrió Chat/Expedientes/Archivos en 360/390/430 px; no se hizo validación de CSP para todos los flujos en navegador. |
| UX móvil | Cinco pruebas nuevas; la búsqueda se revisó en navegador con APIs simuladas y no hubo overflow horizontal en 360, 390 o 430 px. | No equivale a validación en dispositivos físicos o con datos reales. |
| Dependencias | `npm audit --omit=dev`: **0 vulnerabilidades** después de actualizar dependencias compatibles y Sharp a `0.35.6`. | El árbol completo conserva vulnerabilidades moderadas en dependencias de desarrollo (Firebase Admin/transitivas y herramientas); no se aplicó una actualización mayor no verificada. |
| ACL Otelax | Tests prueban dueño/estudio/autorizados y rechazo de documento sin `estudioId`. | Hace falta test de integración con cuentas y MongoDB reales; no actualizar metadata heredada automáticamente. |
| Suite | `npm test`: **94/94**; JS modificado pasó `node --check`; script shell pasó `sh -n`; `git diff --check` pasó. | Evidencia local solamente. |

### Estado final para el siguiente paso

**Luz verde únicamente para continuar la revisión/preparación en esta rama. No está lista para merge ni para desplegar a producción.** La URL de GitHub indicada no pudo consultarse sin autenticación y devolvió “Repository not found”; el `origin` local además contiene un nombre con un punto extra. Se prepararon commits locales en la rama de auditoría, pero no se hizo merge ni push. Antes de completar ese paso, autenticar `gh`, confirmar el remoto correcto y actualizar la referencia local de `main`. Antes de staging real se requiere confirmar separación de recursos con el administrador, instalar/verificar `mongodump`, realizar backup de staging y cumplir las guardas de ingesta.

Commits locales de implementación:

1. `ecbe7c475` — `feat: integrate official legal sources and hybrid Otelax RAG`
2. `8ed1fe731` — `feat: add local legal OCR and model-routed judicial editor`
3. `817c466bb` — `feat: secure staging and complete mobile-first consolidation`

El `main` local permaneció en `62c10a814`; no se pudo consultar ni actualizar el remoto.
