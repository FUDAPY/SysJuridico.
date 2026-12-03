# Etapa 5 — Router jurídico y verificador posterior de citas

## Arquitectura

1. `legalTaskRouterService.js` clasifica la consulta en legislación, jurisprudencia, expedientes, escritos, contratos, dictámenes, laboral, PDF, administrativo/notarial e investigación.
2. LexPY recibe el resultado del router y añade instrucciones específicas al prompt sin sustituir FreeLLMAPI.
3. `citationVerifierService.js` extrae citas, las compara contra evidencia Otelax autorizada y produce estados verificable, parcial, no encontrada o sin evidencia.
4. Las afirmaciones no respaldadas se retiran o se presentan únicamente como pendientes.
5. La respuesta incluye trazabilidad con documento, norma, artículo, URL, vigencia, estado de verificación y hash cuando existe.

## Flujo

- Recuperar evidencia mediante búsqueda híbrida ACL.
- Generar respuesta con FreeLLMAPI.
- Extraer ley, código, decreto, acordada, Constitución y artículos.
- Verificar número, año y artículo contra fragmentos recuperados.
- Marcar coincidencias exactas, parciales o inexistentes.
- Retirar frases con citas no verificadas.
- Adjuntar bloque auditable de control posterior.

## Evidencia y privacidad

- La verificación solo usa `docsOtelax` obtenidos por la búsqueda híbrida protegida por ACL.
- Se mantienen las barreras de `estudioId`, usuario propietario, usuarios autorizados y estado de revisión.
- El caché normativa compartido permanece deshabilitado.
- El fallback legado sin ACL permanece deshabilitado.
- Los documentos privados nunca entran en la verificación fuera del conjunto autorizado para el usuario.

## Pruebas

`npm run test:t5` cubre clasificación de las diez tareas, selección de flujo, artículos, citas inexistentes, citas parcialmente incorrectas, normas y artículos mal años, ausencia de evidencia, trazabilidad e integración ACL.

## Riesgos pendientes

- La verificación es léxicoestructural y no constituye análisis jurídico humano.
- Jurisprudencia, vigencia histórica y derogaciones pueden requerir validación oficial adicional.
- La extracción no sustituye una base estructurada de normas, modificaciones y concordancias.
- Persistirá revisión humana antes de publicar conocimiento al RAG productivo.
