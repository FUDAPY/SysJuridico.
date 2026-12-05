const mongoose = require('mongoose');

const INTENTOS_MAXIMOS = 5;
const INTENTOS_RESPALDO = 2;
const ESPERA_MS = 3000;

const BASES_INVALIDAS = ['test', 'admin', 'local', 'config'];

/**
 * Host sin credenciales (para logs seguros).
 */
function hostSinCredenciales(uri) {
  try {
    const u = new URL(uri);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return uri;
  }
}

/**
 * Nombre de base explícito en la cadena ('' si no lo trae).
 */
function baseDeclarada(uri) {
  try {
    return new URL(uri).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
}

/**
 * Intenta conectar con una cadena concreta, reintentando por arranque lento.
 * @returns {Promise<boolean>} true si la conexión se estableció.
 */
async function intentarConexion(uri, intentosMaximos, etiqueta) {
  for (let intento = 1; intento <= intentosMaximos; intento++) {
    try {
      await mongoose.connect(uri, {
        autoIndex: true,
        serverSelectionTimeoutMS: 8000,
      });
      return true;
    } catch (error) {
      console.warn(
        `[DB] ${etiqueta} intento ${intento}/${intentosMaximos}: no se pudo conectar. ${error.message}`
      );
      // Una sola conexión pendiente a la vez: se limpia antes de reintentar.
      try {
        await mongoose.disconnect();
      } catch {
        /* nada */
      }
      if (intento < intentosMaximos) {
        // Errores de configuración (DNS, credenciales, base inexistente) no se
        // arreglan reintentando: se corta para no demorar el arranque.
        const definitivo = /ENOTFOUND|EAI_AGAIN|Authentication failed|bad auth|not authorized/i.test(
          error.message
        );
        if (definitivo) {
          console.warn(`[DB] ${etiqueta} error de configuración, no se reintenta.`);
          return false;
        }
        await new Promise((resolver) => setTimeout(resolver, ESPERA_MS));
      }
    }
  }
  return false;
}

/**
 * Conecta a MongoDB vía DATABASE_URL. Si la cadena principal no responde y
 * existe DATABASE_URL_RESPALDO, reintenta con ella (útil en desarrollo local,
 * donde el host interno de Dokploy no resuelve y se usa la IP pública).
 */
async function connectDB() {
  const uri = process.env.DATABASE_URL;
  const uriRespaldo = process.env.DATABASE_URL_RESPALDO;

  if (!uri) {
    console.error('[DB] FALTA la variable de entorno DATABASE_URL.');
    console.error('[DB] Defínala en el panel de Dokploy en: Aplicación -> Variables de entorno.');
    console.error('[DB] Ej.: mongodb://usuario:password@<host-mongodb>:27017/sysjuridico?authSource=admin');
    process.exit(1);
  }

  mongoose.set('strictQuery', true);

  let conectado = await intentarConexion(uri, INTENTOS_MAXIMOS, 'Principal:');
  let usada = uri;

  if (!conectado && uriRespaldo && uriRespaldo !== uri) {
    console.warn('[DB] La cadena principal no respondió. Probando DATABASE_URL_RESPALDO...');
    conectado = await intentarConexion(uriRespaldo, INTENTOS_RESPALDO, 'Respaldo:');
    usada = uriRespaldo;
  }

  if (!conectado) {
    console.error('[DB] MongoDB inaccesible. Verifique la cadena DATABASE_URL (el host debe ser');
    console.error('[DB] alcanzable desde el contenedor: un servicio MongoDB de Dokploy, un host de');
    console.error('[DB] Atlas o una IP pública; nunca localhost/127.0.0.1 salvo uso local).');
    console.error('[DB] Recuerde incluir el nombre de la base en la cadena: .../sysjuridico?authSource=admin');
    process.exit(1);
  }

  const nombreBase = mongoose.connection.name;
  console.log(`[DB] Conectado a MongoDB -> "${nombreBase}" (${hostSinCredenciales(usada)})`);

  if (usada === uriRespaldo && uriRespaldo) {
    console.warn('[DB] AVISO: se usó DATABASE_URL_RESPALDO (ruta publicada). En Dokploy debe');
    console.warn('[DB] usar la red interna; revise que DATABASE_URL apunte al servicio correcto.');
  }

  // Salvaguarda: una cadena sin base hace que Mongoose use "test" (vacía) y la
  // aplicación parezca no tener datos aunque sigan intactos en "sysjuridico".
  if (!baseDeclarada(usada)) {
    console.error('[DB] ERROR: DATABASE_URL no incluye el nombre de la base de datos.');
    console.error(`[DB] MongoDB está usando "${nombreBase}", que no es su base real.`);
    console.error('[DB] Corrija la cadena: mongodb://usuario:clave@host:27017/sysjuridico?authSource=admin');
  } else if (BASES_INVALIDAS.includes(nombreBase)) {
    console.error(`[DB] ERROR: base activa "${nombreBase}" no es una base de la aplicación.`);
    console.error('[DB] Revise DATABASE_URL: debe terminar en /sysjuridico?authSource=admin');
  }

  mongoose.connection.on('disconnected', () => {
    console.warn('[DB] Conexión a MongoDB perdida.');
  });
}

module.exports = connectDB;
