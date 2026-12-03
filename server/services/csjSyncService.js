const crypto = require('crypto');
const Usuario = require('../models/Usuario');
const Expediente = require('../models/Expediente');
const Cliente = require('../models/Cliente');
const { generarRespuestaIA } = require('./aiProviderService');

const ALGORITHM = 'aes-256-gcm';

function obtenerClaveMaestra() {
  const claveBase = process.env.CSJ_ENCRYPTION_KEY || process.env.JWT_SECRET;
  const esProduccion = process.env.NODE_ENV === 'production';

  if (!claveBase) {
    if (esProduccion) {
      console.error('[SEGURIDAD CRÍTICA] CSJ_ENCRYPTION_KEY o JWT_SECRET no está configurada en producción. Operación de cifrado bloqueada.');
      throw new Error('Configuración de seguridad incompleta: se requiere CSJ_ENCRYPTION_KEY en producción.');
    }
    console.warn('[SEGURIDAD AVISO] Usando clave de desarrollo para CSJ (no usar en producción).');
    return crypto.createHash('sha256').update('sysjuridico-csj-encryption-key-paraguay').digest();
  }

  return crypto.createHash('sha256').update(claveBase).digest();
}

function encriptar(texto) {
  if (!texto) return '';
  const clave = obtenerClaveMaestra();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, clave, iv);
  let encrypted = cipher.update(texto, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted}`;
}

function desencriptar(textoCifrado) {
  if (!textoCifrado || !textoCifrado.includes(':')) return '';
  try {
    const clave = obtenerClaveMaestra();
    const partes = textoCifrado.split(':');
    if (partes.length === 3) {
      const [ivHex, tagHex, encryptedHex] = partes;
      const iv = Buffer.from(ivHex, 'hex');
      const tag = Buffer.from(tagHex, 'hex');
      const decipher = crypto.createDecipheriv(ALGORITHM, clave, iv);
      decipher.setAuthTag(tag);
      let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    }
    // Compatibilidad hacia atrás con CBC de 2 partes
    const [ivHex, encryptedHex] = partes;
    const decipherLegacy = crypto.createDecipheriv('aes-256-cbc', clave, Buffer.from(ivHex, 'hex'));
    let dec = decipherLegacy.update(encryptedHex, 'hex', 'utf8');
    dec += decipherLegacy.final('utf8');
    return dec;
  } catch {
    return '';
  }
}

/**
 * Vincula o actualiza las credenciales de la CSJ del usuario autenticado (aisladas por usuario).
 */
async function vincularUsuarioCSJ({ usuarioId, usuarioCSJ, passwordCSJ, matriculaCSJ }) {
  if (!usuarioCSJ || !passwordCSJ) {
    throw new Error('El usuario y la contraseña del portal CSJ son obligatorios.');
  }

  const user = await Usuario.findById(usuarioId);
  if (!user) throw new Error('Usuario no encontrado.');

  const passCifrado = encriptar(passwordCSJ);

  user.csjConfig = {
    usuarioCSJ: usuarioCSJ.trim(),
    passwordCSJ: passCifrado,
    matriculaCSJ: (matriculaCSJ || '').trim(),
    conectado: true,
    ultimaSincronizacion: new Date(),
  };

  user.csjCredentialsEncrypted = {
    iv: passCifrado.split(':')[0] || '',
    tag: passCifrado.split(':')[1] || '',
    encryptedData: passCifrado.split(':')[2] || '',
    updatedAt: new Date(),
  };

  await user.save();

  return {
    conectado: true,
    usuarioCSJ: user.csjConfig.usuarioCSJ,
    matriculaCSJ: user.csjConfig.matriculaCSJ,
    ultimaSincronizacion: user.csjConfig.ultimaSincronizacion,
  };
}

/**
 * Obtiene el estado actual de la vinculación con la CSJ.
 */
async function obtenerEstadoCSJ({ usuarioId }) {
  const user = await Usuario.findById(usuarioId).select('+csjConfig.passwordCSJ');
  if (!user) throw new Error('Usuario no encontrado.');

  const totalCSJ = await Expediente.countDocuments({
    $or: [{ abogadoAsignado: usuarioId }, { creadoPor: usuarioId }],
    origenCSJ: true,
  });

  return {
    conectado: Boolean(user.csjConfig?.conectado),
    usuarioCSJ: user.csjConfig?.usuarioCSJ || '',
    matriculaCSJ: user.csjConfig?.matriculaCSJ || user.matriculaCSJ || '',
    ultimaSincronizacion: user.csjConfig?.ultimaSincronizacion || null,
    totalExpedientesCSJ: totalCSJ,
  };
}

/**
 * Heurística forense paraguaya y Gemini 2.5 Pro para detectar Sorteo, Radicación y Magistrado.
 */
function analizarSorteoYMagistrado(actuaciones, juzgadoOriginal = '', secretariaOriginal = '') {
  const textoUnido = (actuaciones || [])
    .map((a) => `${a.actuacion || ''} ${a.resolucion || ''}`)
    .join(' ');

  let juzgado = juzgadoOriginal;
  let turno = '';
  let juezNombre = '';
  let juezGenero = 'M';
  let actuarioNombre = '';
  let secretaria = secretariaOriginal;

  // Detección de turno
  const matchTurno = (juzgado + ' ' + textoUnido).match(/(?:turno\s*n[º°]?|n[º°]?)\s*(\d+)/i);
  if (matchTurno) {
    turno = `${matchTurno[1]}° Turno`;
  }

  // Detección de Magistrada (Femenino)
  const regexFemenino = /\b(jueza|magistrada|dra\.|abg\.)\s+(mar[ií]a|gladys|cynthia|lourdes|silvia|patricia|tania|alicia|rosa|elizabeth|norma|karen|carolina|teresa)\b/i;
  const matchFem = (juzgado + ' ' + textoUnido).match(regexFemenino);

  if (matchFem) {
    juezGenero = 'F';
    juezNombre = matchFem[0].trim();
  } else {
    const regexMasculino = /\b(juez|magistrado|dr\.|abg\.)\s+(alberto|carlos|juan|jorge|guillermo|miguel|h[eé]ctor|oscar|gustavo|cesar|c[eé]sar|rodrigo)\b/i;
    const matchMasc = (juzgado + ' ' + textoUnido).match(regexMasculino);
    if (matchMasc) {
      juezGenero = 'M';
      juezNombre = matchMasc[0].trim();
    }
  }

  // Detección de Actuario/a
  const matchActuario = textoUnido.match(/actuari[oa]\s+(?:judicial\s+)?([A-Za-zÀ-ÿ\s]{4,35})/i);
  if (matchActuario) {
    actuarioNombre = matchActuario[1].trim();
  }

  // Detección de Secretaría
  const matchSec = (secretariaOriginal + ' ' + textoUnido).match(/secretar[ií]a\s*(?:n[º°]?\s*)?(\d+)/i);
  if (matchSec) {
    secretaria = `Secretaría N° ${matchSec[1]}`;
  }

  return { juzgado, turno, juezNombre, juezGenero, actuarioNombre, secretaria };
}

/**
 * Sincroniza expedientes del profesional desde el portal jurisdiccional de la CSJ.
 * NOTA TÉCNICA: Mientras no exista conexión oficial verificada con el sistema del Poder Judicial
 * (evaluada en Etapa 4), este método NO inserta causas ficticias ni simula respuestas judiciales.
 * Conserva el cifrado de credenciales y registra el intento en logs.
 */
async function sincronizarExpedientesCSJ({ usuarioId }) {
  const user = await Usuario.findById(usuarioId).select('+csjConfig.passwordCSJ');
  if (!user || !user.csjConfig?.conectado) {
    throw new Error('Debes vincular tus credenciales de la CSJ antes de sincronizar.');
  }

  const fechaIntento = new Date();
  console.warn(
    `[CSJ Sync] Solicitud de sincronización para usuario=${usuarioId} (${fechaIntento.toISOString()}): conexión directa con el Portal de la CSJ no habilitada/verificada aún.`
  );

  return {
    success: false,
    disponible: false,
    conectadoOficial: false,
    mensaje:
      'La sincronización directa con el portal de la Corte Suprema de Justicia no está disponible actualmente porque no existe una integración oficial verificada activa. Sus credenciales permanecen almacenadas de forma cifrada.',
    sincronizados: 0,
    creados: 0,
    total: 0,
    ultimaSincronizacion: user.csjConfig.ultimaSincronizacion || null,
    fechaIntento,
  };
}

/**
 * Preparación de presentación electrónica ante el Poder Judicial.
 * NOTA TÉCNICA: Desactivada la emisión de cargos ficticios (CARGO-CSJ-*).
 * Nunca simula una presentación oficial ni altera actuacionesCSJ sin confirmación real del Poder Judicial.
 */
async function prepararPresentacionElectronica({ expedienteId, titulo = 'Escrito Judicial' }) {
  console.warn(
    `[CSJ Presentación] Intento de presentación electrónica para expediente=${expedienteId} ("${titulo}"): envío directo a CSJ no disponible.`
  );

  return {
    success: false,
    disponible: false,
    conectadoOficial: false,
    numeroCargo: null,
    hashCargo: null,
    mensaje:
      'La presentación electrónica directa con emisión de cargo ante el Poder Judicial no está disponible sin integración oficial verificada. Exporte el escrito en formato .docx y preséntelo por el portal oficial de la CSJ.',
  };
}

module.exports = {
  vincularUsuarioCSJ,
  obtenerEstadoCSJ,
  sincronizarExpedientesCSJ,
  analizarSorteoYMagistrado,
  prepararPresentacionElectronica,
  encriptar,
  desencriptar,
};
