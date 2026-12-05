/**
 * Verificador de conexión MongoDB (SOLO LECTURA).
 *
 * Uso:
 *   npm run verificar:mongo
 *   npm run verificar:mongo -- "mongodb://usuario:clave@host:27017/base?authSource=admin"
 *
 * No crea, modifica ni elimina documentos: únicamente lista bases, colecciones
 * y cantidades, para confirmar que la aplicación está apuntando a la base que
 * contiene los datos existentes del estudio jurídico.
 */
require('dotenv').config();

const mongoose = require('mongoose');

const COLECCIONES_CLAVE = [
  'users',
  'clientes',
  'expedientes',
  'movimientofinancieros',
  'eventoagendas',
  'creditos',
  'requisitos_tramites',
  'documentos_expedientes',
];

function uriSinCredenciales(uri) {
  try {
    const u = new URL(uri);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return '(cadena no parseable)';
  }
}

function baseDesdeUri(uri) {
  try {
    const u = new URL(uri);
    const base = u.pathname.replace(/^\//, '');
    return base || '(sin base explícita -> MongoDB usará "test")';
  } catch {
    return '(desconocida)';
  }
}

function puertoDesdeUri(uri) {
  try {
    const u = new URL(uri);
    return u.port || '27017';
  } catch {
    return null;
  }
}

// Cadena objetivo: argumento explícito o DATABASE_URL. Se resuelve a nivel de
// módulo para que el manejador de errores pueda diagnosticar host y puerto.
const argumentoUri = process.argv
  .slice(2)
  .find((a) => a.startsWith('mongodb://') || a.startsWith('mongodb+srv://'));
const uriObjetivo = argumentoUri || process.env.DATABASE_URL;
// Última cadena realmente intentada (para diagnosticar el error final).
let uriDiagnostico = uriObjetivo;

/**
 * Audita (solo lectura) la cadena indicada e imprime el inventario.
 * @returns {Promise<number>} total de documentos en la base activa.
 */
async function auditar(uri) {
  console.log('[VERIFICAR] Servidor :', uriSinCredenciales(uri));
  console.log('[VERIFICAR] Base     :', baseDesdeUri(uri));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 12000 });
  console.log('[VERIFICAR] Conexión establecida. Base activa:', mongoose.connection.name);

  const admin = mongoose.connection.db.admin();
  const { databases } = await admin.listDatabases();
  console.log('\n[VERIFICAR] Bases visibles:');
  databases.forEach((db) => console.log(`  - ${db.name}`));

  console.log('\n[VERIFICAR] Contenido de la base activa:');
  const colecciones = await mongoose.connection.db.listCollections().toArray();
  if (!colecciones.length) {
    console.log('  (la base está vacía: revise si el nombre de base en DATABASE_URL es el correcto)');
  }
  const resumen = {};
  for (const col of colecciones.sort((a, b) => a.name.localeCompare(b.name))) {
    const total = await mongoose.connection.db.collection(col.name).countDocuments();
    resumen[col.name] = total;
    console.log(`  - ${col.name}: ${total} documento(s)`);
  }

  const faltantes = COLECCIONES_CLAVE.filter((nombre) => !(nombre in resumen));
  const conDatos = COLECCIONES_CLAVE.filter((nombre) => (resumen[nombre] || 0) > 0);

  console.log('\n[VERIFICAR] Colecciones clave con datos:', conDatos.length ? conDatos.join(', ') : 'ninguna');
  if (faltantes.length) {
    console.log('[VERIFICAR] Colecciones clave ausentes:', faltantes.join(', '));
  }

  const totalDocumentos = Object.values(resumen).reduce((suma, n) => suma + n, 0);
  console.log('[VERIFICAR] Total de documentos en la base activa:', totalDocumentos);

  if (!totalDocumentos) {
    console.warn('[VERIFICAR] ADVERTENCIA: la base activa no tiene documentos. No ejecute seeds ni cargas hasta corregir DATABASE_URL.');
  }

  return totalDocumentos;
}

async function main() {
  if (!uriObjetivo) {
    console.error('[VERIFICAR] Falta DATABASE_URL en el entorno o no se recibió una cadena por argumento.');
    console.error('[VERIFICAR] Ejemplo: npm run verificar:mongo -- "mongodb://usuario:clave@host:27017/sysjuridico?authSource=admin"');
    process.exit(1);
  }

  let totalDocumentos;

  try {
    totalDocumentos = await auditar(uriObjetivo);
  } catch (error) {
    const respaldo = process.env.DATABASE_URL_RESPALDO;
    const puedeRespaldar = !argumentoUri && respaldo && respaldo !== uriObjetivo;

    if (!puedeRespaldar) throw error;

    console.warn('[VERIFICAR] La cadena principal no respondió:', error.message);
    console.warn('[VERIFICAR] Probando DATABASE_URL_RESPALDO...');
    try {
      await mongoose.disconnect();
    } catch {
      /* nada */
    }
    uriDiagnostico = respaldo;
    totalDocumentos = await auditar(respaldo);
    console.warn('[VERIFICAR] AVISO: los datos se leyeron por la ruta de respaldo (IP pública).');
  }

  await mongoose.disconnect();
  process.exit(totalDocumentos ? 0 : 2);
}

main().catch(async (err) => {
  console.error('[VERIFICAR] No se pudo conectar:', err.message);

  const puerto = puertoDesdeUri(uriDiagnostico);
  if (err.message.includes('ECONNREFUSED') || err.message.includes('ETIMEDOUT')) {
    if (puerto === '27017') {
      console.error('[VERIFICAR] El puerto 27017 es el INTERNO de MongoDB y no está publicado a internet.');
      console.error('[VERIFICAR]   - Dentro de Dokploy: use el nombre del servicio (red interna) y el puerto 27017.');
      console.error('[VERIFICAR]   - Desde su equipo: use la IP del servidor Dokploy y el puerto PUBLICADO (37017).');
    } else {
      console.error(`[VERIFICAR] El puerto ${puerto} no responde. Confirme el puerto publicado en Dokploy y el firewall.`);
    }
  } else if (err.message.includes('ENOTFOUND') || err.message.includes('EAI_AGAIN')) {
    console.error('[VERIFICAR] El host no resuelve: el nombre interno de Dokploy solo existe dentro de su red Docker.');
    console.error('[VERIFICAR]   Fuera de Dokploy use la IP del servidor y el puerto publicado (37017).');
  } else if (err.message.toLowerCase().includes('authentication')) {
    console.error('[VERIFICAR] Credenciales rechazadas: revise usuario, contraseña y authSource=admin.');
  }

  console.error('[VERIFICAR] Verifique host, puerto, usuario, contraseña y authSource.');
  try {
    await mongoose.disconnect();
  } catch {
    /* nada */
  }
  process.exit(1);
});
