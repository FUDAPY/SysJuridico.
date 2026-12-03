# Etapa 4 — Fuentes jurídicas oficiales y control de vigencia

## Estado de implementación

Se incorporó una capa de conectores oficiales con dominios permitidos, reintentos controlados, registro de estado HTTP y rechazo de contenido externo no verificable. Las respuestas no se marcan como vigentes automáticamente.

## Validación operativa ejecutada

- Suite completa: 38/38 aprobadas.
- Pruebas ampliadas T4: 10/10 aprobadas.
- Dry-run OtelaxWisdom: 215 documentos encontrados, 215 preparados, 15.953 fragmentos, 0 errores y 0 duplicados.
- Sintaxis de rutas y servicios críticos validada.
- El bloqueo `slirp4netns` quedó resuelto en las ejecuciones posteriores y no se modificó producción.
- Backup e ingesta real no ejecutados: el proceso no recibió `STAGING_DATABASE_URL` ni `STAGING_DATABASE_CONFIRMED=true` y `mongodump` no está disponible en el entorno.

## Arquitectura

- `server/services/officialLegalSourcesService.js`: allowlist HTTPS de dominios, limpieza de HTML activo, hash SHA-256, detección de modificaciones/derogaciones y comparación de versiones.
- `server/services/paraguayConnectorsService.js`: orquesta BACN, CSJ/Poder Judicial, Gaceta, SILpy y caché. Una respuesta solo se expone si el conector obtiene contenido verificable; un fallo HTTP o ausencia de contenido devuelve `null`.
- `server/models/OtelaxDocumento.js`: agrega evidencia de recuperación, hash, fecha de consulta/verificación y estado fuente.
- `server/models/OtelaxFragmento.js`: desnormaliza el estado fuente y el hash del documento para trazabilidad en búsquedas.
- `server/services/otelaxIngestionService.js`: conserva versionado, deduplicación por clave/hash y ACL por estudio.

## Fuentes

| Fuente | Estado | Verificación técnica |
|---|---|---|
| BACN | Conector implementado | Dominio HTTPS permitido; catálogo HTML puede cambiar estructura |
| Corte Suprema/Poder Judicial | Conector implementado | Dominio HTTPS permitido; ausencia de API pública estable |
| Gaceta Oficial | Conector implementado | Dominio HTTPS permitido; estructura y disponibilidad pueden variar |
| SILpy Congreso | Conector conservado con extracción de HTML | Portal sin contrato de API estable |

## Limitaciones

- No se asumió una API donde solo existe HTML.
- Un selector o portal que cambie puede producir fuente inaccesible, no datos placebo.
- La vigencia no se infiere solo de publicación en portal oficial.
- No se confirman automáticamente derogaciones/modificaciones a partir de menciones en texto; quedan como relación a validar humanamente.
- Los resultados históricos conservan su estado histórico y deben someterse a revisión humana.

## Control de ingesta y vigencia

- `PENDIENTE_REVISION`/`NO_VERIFICADA` por defecto.
- Solo revisión humana puede aprobar vigencia verificada.
- Texto recuperado pasa por limpieza de scripts, estilos, frames y formularios.
- `hashTexto` permite detectar cambios entre versiones.
- Duplicados exactos se omiten; cambios generan nueva versión.
- Las ACL y restricciones de estudio se conservan en documento y fragmentos.

## Ingesta staging

Comandos:

```bash
npm run ingest:otelax-dry-run
npm run backup:staging-mongo
STAGING_DATABASE_CONFIRMED=true npm run ingest:otelax-staging
```

`STAGING_DATABASE_URL` debe apuntar a una base exclusiva. El script real:

1. exige `--staging` y `STAGING_DATABASE_CONFIRMED=true`;
2. exige `STAGING_DATABASE_URL`, nunca usa `DATABASE_URL` o `MONGODB_URI`;
3. exige que las colecciones `otelax_documentos` y `otelax_fragmentos` estén vacías;
4. usa la ingesta incremental e idempotente existente;
5. no modifica Markdown originales;
6. reporta creados, actualizados, duplicados, fragmentos y errores;
7. puede revertirse eliminando solo las colecciones nuevas y restaurando el backup staging.

## Backup y reversión

El backup usa `mongodump --gzip --archive` y se rechaza si el URI staging coincide con `DATABASE_URL`.

Reversión sugerida:

1. detener el proceso de ingesta;
2. verificar el archivo de backup generado;
3. restaurar el snapshot staging con `mongorestore --gzip --archive=... --drop`;
4. confirmar que las ACL, conteos y pruebas de integridad vuelven a su estado previo;
5. no tocar producción ni los archivos Markdown originales.

## Actualización periódica

1. ejecutar recuperación con límites y reintentos;
2. comparar hash contra la última versión;
3. registrar HTTP, URL, fecha y error;
4. marcar el contenido previo como posiblemente desactualizado ante una fuente inaccesible;
5. someter cambios jurídicos a revisión humana;
6. publicar a RAG productivo solo después de aprobación.
