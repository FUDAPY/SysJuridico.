/**
 * Ingesta incremental y NO DESTRUCTIVA del acervo OtelaxWisdom (.md)
 * hacia las colecciones otelax_documentos y otelax_fragmentos (RAG Híbrido).
 *
 * Uso:
 *   node scripts/ingest-otelax-hybrid.js --dry-run   (simula y reporta sin escribir en MongoDB)
 *   node scripts/ingest-otelax-hybrid.js             (ingesta incremental con deduplicación y versionado)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { ingestarDocumentoOtelax, crearStoreMemoria } = require('../server/services/otelaxIngestionService');

const DRY_RUN = process.argv.includes('--dry-run');

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) return { metadata: {}, content: raw.trim() };
  const metadata = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx !== -1) {
      const k = line.slice(0, idx).trim();
      let v = line.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      metadata[k] = v;
    }
  }
  return { metadata, content: match[2].trim() };
}

function escanearMd(dir, baseDir = dir) {
  let out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out = out.concat(escanearMd(full, baseDir));
    } else if (entry.isFile() && entry.name.endsWith('.md') && !/^readme\.md$/i.test(entry.name)) {
      out.push({ full, relPath: path.relative(baseDir, full).replace(/\\/g, '/') });
    }
  }
  return out;
}

async function main() {
  const acervoDir =
    process.env.OTELAXWISDOM_DATA_DIR
      ? path.join(process.env.OTELAXWISDOM_DATA_DIR, 'acervo')
      : path.resolve(__dirname, '../data/otelaxwisdom/acervo');

  const archivos = escanearMd(acervoDir);
  console.log(`[OtelaxHybridIngest] Modo: ${DRY_RUN ? 'DRY-RUN (sin escritura en MongoDB)' : 'PRODUCCIÓN/LOCAL'}`);
  console.log(`[OtelaxHybridIngest] Directorio: ${acervoDir} | Archivos .md encontrados: ${archivos.length}`);

  let store = null;
  if (DRY_RUN) {
    store = crearStoreMemoria();
  } else {
    const dbUrl = process.env.DATABASE_URL || process.env.MONGODB_URI;
    if (!dbUrl) {
      throw new Error('DATABASE_URL o MONGODB_URI no definida en entorno.');
    }
    await mongoose.connect(dbUrl);
  }

  const stats = { creados: 0, actualizados: 0, duplicados: 0, errores: 0, fragmentos: 0 };

  for (const { full, relPath } of archivos) {
    try {
      const raw = fs.readFileSync(full, 'utf8');
      const { metadata, content } = parseFrontmatter(raw);
      if (!content) continue;

      const res = await ingestarDocumentoOtelax({
        claveCanon: `acervo/${relPath}`,
        contenido: content,
        metadata,
        relPath: `acervo/${relPath}`,
        store,
      });

      if (res.duplicado) stats.duplicados++;
      else if (res.accion === 'ACTUALIZADO_VERSION') stats.actualizados++;
      else stats.creados++;
      stats.fragmentos += res.cantidadFragmentos || 0;
    } catch (err) {
      stats.errores++;
      console.error(`[OtelaxHybridIngest] Error en ${relPath}:`, err.message);
    }
  }

  console.log('[OtelaxHybridIngest] Resumen:', JSON.stringify(stats));
  if (!DRY_RUN) {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('[OtelaxHybridIngest] Error fatal:', err.message);
  process.exit(1);
});
