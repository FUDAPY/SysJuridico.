# Etapa 6 — OCR y procesamiento documental avanzado

## Arquitectura

- `documentProcessorService.js`: validación de firmas, PDF digital, OCR local de imágenes/PDF escaneado, trazabilidad por página y metadatos básicos.
- `documentStorageService.js`: SHA-256, deduplicación por expediente y almacenamiento GridFS opcional.
- `DocumentoExpediente`: compatibilidad con Buffer existente más `GRIDFS`, hash, estudio, visibilidad, páginas y calidad OCR.
- Controladores: autorización de expediente, estudio y usuario para listar, descargar y eliminar.

## Motor OCR

Se seleccionó Tesseract.js local con español (`spa`) y Sharp para normalización de imágenes: EXIF orientation, escala de grises y normalización. Para PDFs escaneados se intenta conversión local por página con `pdftoppm` cuando está disponible en el sistema. No se envían documentos privados a servicios externos.

## Flujo

1. Validar tamaño configurable y firma.
2. Calcular SHA-256 y rechazar duplicados dentro del expediente.
3. Detectar PDF digital o escaneado.
4. Extraer texto por capa PDF o OCR por página.
5. Clasificar el documento y extraer expediente, fechas y nombres básicos.
6. Registrar páginas, vacío/ilegible, confianza y método.
7. Persistir Buffer legado o GridFS opcional.
8. Mantener el documento privado al expediente y estudio.

## GridFS

GridFS queda desactivado por defecto. Se habilita con `DOCUMENT_GRIDFS_ENABLED=true` y umbral configurable `GRIDFS_THRESHOLD_BYTES`. `MAX_DOCUMENT_BYTES` limita archivos nuevos. Archivos existentes se conservan sin migración automática.

## Migración y reversión

- No existe migración destructiva.
- Activar GridFS primero para cargas nuevas.
- Mantener lectura de ambos tipos `MONGO_BUFFER` y `GRIDFS`.
- Antes de reversión: desactivar la bandera, conservar los buckets, verificar conteos y hashes.
- En eliminación de expedientes se limpian primero los objetos GridFS asociados.

## Riesgos pendientes

- `pdftoppm` puede no estar disponible en todos los contenedores.
- OCR de documentos con tablas complejas, sellos superpuestos o escritura manuscrita puede ser limitado.
- Rotación basada en EXIF y normalización no sustituye una detección robusta de deskew multiángulo.
- Las entidades extraídas son heurísticas y no declaraciones jurídicas.
- No se incorporaron documentos privados al RAG global.
