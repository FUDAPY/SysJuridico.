# Etapa 8 — Seguridad y privacidad: cierre de hallazgos verificados

## Alcance

Revisión estática del repositorio y correcciones locales en la rama `audit/sysjuridico-complete-review`. No se accedió a staging, producción ni servicios externos. No se modificaron secretos ni variables de entorno.

## Hallazgos y tratamiento

| Severidad | Hallazgo | Corrección | Estado |
|---|---|---|---|
| HIGH | La carátula de expedientes compartidos se interpolaba dentro de `innerHTML`, permitiendo XSS almacenado en el Editor. | Los selectores se construyen con `document.createElement` y `textContent`; se añadió prueba de regresión. | Corregido |
| HIGH, condicionado | Las consultas de recuperación del Editor incluyen borradores y podrían enviarse a un proveedor remoto de embeddings si `OTELAX_EMBEDDING_PROVIDER=openai_compatible`. | La recuperación del Editor fuerza embeddings locales. Las ingestas privadas, fichas de expediente y documentos asociados a estudio/propietario/autorizados también fuerzan embeddings locales. | Corregido para las rutas cubiertas |

## Cambios técnicos

- `public/js/editor.js`: carátulas remotas como texto, no HTML ejecutable.
- `server/services/editorService.js`: fuerza recuperación con embedding local para consultas potencialmente confidenciales.
- `server/services/otelaxHybridRagService.js`: admite la opción de embedding local exclusivo.
- `server/services/otelaxEmbeddingService.js`: permite omitir explícitamente el proveedor remoto.
- `server/services/otelaxIngestionService.js`: detecta ámbito privado y fuerza generación local de vectores.
- `server/config/contentSecurityPolicy.js` y `server/server.js`: activan Helmet y generan CSP por página con hashes de scripts inline/manejadores existentes; JavaScript no permite `unsafe-inline`.
- `public/index.html`: elimina el esquema `javascript:` de un enlace inline.
- `tests/unit/t8-editor-xss.test.js`: regresión XSS y pruebas que verifican que el proveedor externo no se invoca para consultas del Editor ni ingesta privada.
- `tests/unit/t8-content-security-policy.test.js`: cobertura de hashes, directivas, tamaño del encabezado y activación de Helmet.

## Validación

- Las 13 páginas HTML tienen política CSP propia; el mayor encabezado medido fue 3.429 bytes.
- JavaScript solo autoriza origen propio y hashes estáticos; no incluye `'unsafe-inline'` ni `'unsafe-eval'`.
- Pruebas focalizadas CSP/XSS/privacidad: 6/6 aprobadas.
- Suite completa `npm test` después de CSP: 82/82 pruebas aprobadas; 0 fallos y 0 omitidas.
- `node --check` de JavaScript modificado y `git diff --check`: aprobados.

Las pruebas interceptan la llamada HTTP del cliente en memoria; no realizan ni necesitan una conexión real al proveedor de embeddings.

## Riesgos y límites pendientes

- Las políticas permiten `unsafe-inline` en `style-src` para mantener los estilos inline actuales. El contenido en JavaScript no recibe esa excepción.
- La CSP con `unsafe-hashes` requiere un navegador compatible con CSP nivel 3 para conservar manejadores inline; se recomienda una prueba visual/funcional en los navegadores soportados antes del despliegue.
- La revisión estática y las pruebas locales no sustituyen una prueba de penetración, revisión de despliegue, ni validación de configuración en Dokploy.
- La ingesta persistente de OtelaxWisdom en staging sigue pendiente.
- No hubo despliegues ni cambios en producción.

## Recomendación

Luz verde para continuar el trabajo de desarrollo. La producción permanece fuera del alcance hasta validar los navegadores soportados y completar las pendientes operativas de staging.
