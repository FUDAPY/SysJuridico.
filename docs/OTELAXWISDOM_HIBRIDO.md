# OtelaxWisdom Híbrido — Arquitectura, Migración y Reversión (Etapa 3)

## 1. Arquitectura

```mermaid
flowchart TD
  Q["Consulta (Techapyrã / Editor)"] --> I["extraerIntencionConsulta: tokens, artículos, normas"]
  I --> ACL["Filtro ACL: PUBLICO_ACERVO + PRIVADO_ESTUDIO(estudioId) + PRIVADO_USUARIO; sin fichas; solo APROBADO/VERIFICADO_HUMANO"]
  ACL --> SRC{"¿otelax_fragmentos poblada?"}
  SRC -- "Sí" --> M["MongoDB: $text + artículo exacto + base vectorial (≤4000)"]
  SRC -- "No" --> MEM["Índice híbrido en memoria desde acervo .md (sin escribir en BD)"]
  M --> ACL2["2ª barrera ACL en memoria"]
  MEM --> ACL2
  ACL2 --> LEX["Léxico BM25-lite + match artículo/norma"]
  ACL2 --> SEM["Semántico: coseno sobre embeddings"]
  LEX --> RRF["Fusión RRF (0.55 / 0.45)"]
  SEM --> RRF
  RRF --> RR["Re-ranking jurídico: artículo exacto, norma, TEXTO_NORMATIVO, materia, vigencia"]
  RR --> EV{"¿Evidencia suficiente?"}
  EV -- "No" --> NO["evidenciaSuficiente:false + motivo (prohibido inventar)"]
  EV -- "Sí" --> OUT["Resultados + citasRastreables + normasRelacionadas + advertenciasVigencia"]
```

| Componente | Archivo |
|---|---|
| Modelo documento (14 metadatos, versionado, ACL) | `server/models/OtelaxDocumento.js` |
| Modelo fragmento (artículo/incisos, ACL replicada, embedding) | `server/models/OtelaxFragmento.js` |
| Fragmentador jurídico + metadatos + vigencia | `server/services/otelaxChunkerService.js` |
| Embeddings (local / OpenAI-compatible opcional) | `server/services/otelaxEmbeddingService.js` |
| Ingesta idempotente, deduplicación, versiones | `server/services/otelaxIngestionService.js` |
| Motor híbrido (léxico, semántico, RRF, rerank) | `server/services/otelaxHybridRagService.js` |
| Integración (`buscarHibridoOtelaxWisdom`) | `server/services/otelaxWisdomService.js`, `lexpyService.js` |
| Script de ingesta | `scripts/ingest-otelax-hybrid.js` |

## 2. Estrategia de embeddings y almacenamiento

- **Evaluación de alternativas:**
  - *Atlas Vector Search:* requiere MongoDB Atlas (no disponible en el `mongo:7` autoalojado del docker-compose). Descartado por ahora.
  - *Servicio vectorial externo (Pinecone/Qdrant):* infraestructura y/o costo adicional. Descartado sin autorización.
  - *API de embeddings paga:* costo por token y fuga potencial de texto privado. Solo opcional.
  - **Elegida:** embeddings locales `local_semantic_v1` (512 dim, hashing de tokens/stems/bigramas/n-gramas + red de 15 conceptos jurídicos PY), sin costo, deterministas y almacenados como `[Number]` en `otelax_fragmentos`. La similitud coseno se calcula en Node sobre candidatos ya filtrados por ACL.
- **Proveedor opcional:** `OTELAX_EMBEDDING_PROVIDER=openai_compatible`, `OTELAX_EMBEDDING_URL`, `OTELAX_EMBEDDING_MODEL`, `OTELAX_EMBEDDING_API_KEY` (por ejemplo, Ollama local). Si falla, vuelve a `local_semantic_v1`. **Importante:** al cambiar de modelo hay que reindexar, porque no se pueden mezclar dimensiones.
- **Compatibilidad futura con Atlas:** los campos `embedding`, `visibilidad`, `estudioId` y `estadoVerificacion` permiten crear un índice `$vectorSearch` con pre-filtro sin cambiar el esquema.

## 3. Impacto de la migración

- Solo **crea** dos colecciones nuevas: `otelax_documentos` y `otelax_fragmentos`. **No modifica ni borra** archivos `.md`, `base_legal`, `jurisprudencia` ni otras colecciones.
- Dry-run real: **215 documentos → 15.953 fragmentos, 0 errores**.
- Almacenamiento estimado: ~15.953 × (512 floats + texto) ≈ 120–180 MB en MongoDB.
- Sin migrar, el sistema funciona igual: usa el índice híbrido en memoria construido desde el acervo. Se construye una vez por proceso (unos 6 s) y la latencia media es de unos 335 ms.

**Recomendación:** mantener el modo en memoria hasta autorizar la ingesta. Luego, migrar primero en staging.

## 4. Instrucciones

```bash
# Simulación (no escribe nada)
node scripts/ingest-otelax-hybrid.js --dry-run
# Ingesta real (requiere DATABASE_URL; idempotente: re-ejecutar solo versiona los cambios)
npm run ingest:otelax-hybrid
```

## 5. Reversión

```bash
# Vuelve al modo en memoria automáticamente (no afecta otros datos)
mongosh "$DATABASE_URL" --eval 'db.otelax_fragmentos.drop(); db.otelax_documentos.drop()'
# Revertir el código de la Etapa 3
git revert d075190c0 3e2e2b29b 20281d7fc d79a4d8e6
```

Si el motor híbrido falla o no devuelve evidencia, `lexpyService` usa como respaldo `buscarEnOtelaxWisdom` (el motor léxico original).

## 6. Riesgos pendientes

1. **Embeddings locales:** su semántica es inferior a la de un modelo neuronal. Cubren sinónimos jurídicos mapeados, pero no paráfrasis arbitrarias.
2. **Vigencia heredada del frontmatter:** los `.md` con `vigencia: "Vigente"` y `APROBADO` se clasifican como `VIGENTE_VERIFICADA`. Conviene auditarlos con fuentes oficiales en la Etapa 4.
3. **`estudioId` sin uso real:** el modelo `Usuario` no tiene `estudioId`, así que hoy el aislamiento efectivo es por usuario y por visibilidad. Hay que vincularlo a `EstudioJuridico` antes de habilitar `PRIVADO_ESTUDIO` con varios estudios.
4. **Escalabilidad del coseno en Node:** el cálculo es O(n) sobre un máximo de 4000 candidatos. Por encima de unos 100 mil fragmentos conviene Atlas Vector Search o un índice ANN.
5. **Índice de texto en MongoDB:** se crea con `autoIndex` en el primer arranque. Si está deshabilitado, ejecutar `syncIndexes()`.
