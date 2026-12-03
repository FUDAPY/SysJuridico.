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
const OtelaxDocumento = require('../server/models/OtelaxDocumento');
const OtelaxFragmento = require('../server/models/OtelaxFragmento');

const DRY_RUN = process.argv.includes('--dry-run');
const STAGING_MODE = process.argv.includes('--staging');
const STAGING_CONFIRMED = process.env.STAGING_DATABASE_CONFIRMED === 'true';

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
    if (!STAGING_MODE || !STAGING_CONFIRMED) {
      throw new Error('Bloqueado: la ingesta real exige --staging y STAGING_DATABASE_CONFIRMED=true.');
    }
    const dbUrl = process.env.STAGING_DATABASE_URL;
    if (!dbUrl) {
      throw new Error('STAGING_DATABASE_URL no definida: no se permite usar DATABASE_URL/MONGODB_URI para staging.');
    }
    await mongoose.connect(dbUrl, { serverSelectionTimeoutMS: 8000 });

    const [documentosPrevios, fragmentosPrevios] = await Promise.all([
      OtelaxDocumento.countDocuments(),
      OtelaxFragmento.countDocuments(),
    ]);
    if (documentosPrevios !== 0 || fragmentosPrevios !== 0) {
      throw new Error(`Bloqueado: las colecciones staging no están vacías (documentos=${documentosPrevios}, fragmentos=${fragmentosPrevios}). No se sobrescribirá contenido previo.`);
    }
    console.log('[OtelaxHybridIngest] Preflight staging: colecciones nuevas vacías; integridad inicial confirmada.');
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
