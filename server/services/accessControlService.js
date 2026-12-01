const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const Expediente = require('../models/Expediente');

function obtenerUsuarioId(usuario) {
  if (!usuario) return null;
  return usuario._id || usuario.id || null;
}

function esAdmin(usuario) {
  return Boolean(usuario && usuario.rol === 'admin');
}

function extraerId(ref) {
  if (!ref) return null;
  if (typeof ref === 'object' && ref._id) return String(ref._id);
  return String(ref);
}

/**
 * Determina si un usuario puede leer/operar sobre un expediente.
 * - admin: siempre true
 * - abogado / asistente / cualquier rol no-admin: solo si es abogadoAsignado, creadoPor o compartidoCon.
 */
function puedeAccederExpediente(expediente, usuario) {
  if (!expediente || !usuario) return false;
  if (esAdmin(usuario)) return true;

  const uid = String(obtenerUsuarioId(usuario) || '');
  if (!uid) return false;

  const esAsignado = extraerId(expediente.abogadoAsignado) === uid;
  const esCreador = extraerId(expediente.creadoPor) === uid;
  const esCompartido = Array.isArray(expediente.compartidoCon)
    && expediente.compartidoCon.some((u) => extraerId(u) === uid);

  return esAsignado || esCreador || esCompartido;
}

/**
 * Determina si un usuario es titular del expediente (abogadoAsignado o creadoPor) o admin.
 * Requerido para acciones sensibles (eliminar, compartir, revocar compartición, cambios financieros).
 */
function esTitularOAdminExpediente(expediente, usuario) {
  if (!expediente || !usuario) return false;
  if (esAdmin(usuario)) return true;

  const uid = String(obtenerUsuarioId(usuario) || '');
  if (!uid) return false;

  return extraerId(expediente.abogadoAsignado) === uid || extraerId(expediente.creadoPor) === uid;
}

/**
 * Construye el filtro MongoDB de expedientes visibles para el usuario.
 * Aplica aislamiento estricto para cualquier rol distinto de 'admin' (incluye 'abogado' y 'asistente').
 */
function construirFiltroExpedientesUsuario(usuario) {
  if (esAdmin(usuario)) return {};
  const uid = obtenerUsuarioId(usuario);
  if (!uid) return { _id: null };

  return {
    $or: [
      { abogadoAsignado: uid },
      { creadoPor: uid },
      { compartidoCon: uid },
    ],
  };
}

/**
 * Valida formato de ObjectId y lanza ApiError(400) si es inválido.
 */
function validarObjectId(id, nombreCampo = 'ID') {
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
    throw new ApiError(400, `${nombreCampo} inválido.`);
  }
  return String(id);
}

/**
 * Carga un expediente y valida acceso ACL según modo ('lectura' | 'titular').
 */
async function obtenerExpedienteAutorizado(expedienteId, usuario, { soloTitular = false, populate = null } = {}) {
  validarObjectId(expedienteId, 'ID de expediente');

  let query = Expediente.findById(expedienteId);
  if (Array.isArray(populate)) {
    for (const p of populate) {
      query = typeof p === 'string' ? query.populate(p) : query.populate(p.path, p.select);
    }
  }
  const expediente = await query;
  if (!expediente) {
    throw new ApiError(404, 'Expediente no encontrado.');
  }

  const permitido = soloTitular
    ? esTitularOAdminExpediente(expediente, usuario)
    : puedeAccederExpediente(expediente, usuario);

  if (!permitido) {
    console.warn(
      `[SEGURIDAD ACL] Acceso denegado a expediente ${expediente._id} para usuario ${obtenerUsuarioId(usuario)} (rol: ${usuario?.rol})`
    );
    throw new ApiError(403, 'No tiene permisos suficientes para acceder o modificar este expediente.');
  }

  return expediente;
}

/**
 * Escapa metacaracteres RegExp para prevenir Regex Injection / ReDoS.
 */
function escaparRegex(texto) {
  return String(texto || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extrae únicamente campos permitidos de un objeto (previene Mass Assignment).
 */
function filtrarCamposPermitidos(origen, camposPermitidos) {
  const resultado = {};
  if (!origen || typeof origen !== 'object') return resultado;
  for (const campo of camposPermitidos) {
    if (Object.prototype.hasOwnProperty.call(origen, campo) && origen[campo] !== undefined) {
      resultado[campo] = origen[campo];
    }
  }
  return resultado;
}

module.exports = {
  obtenerUsuarioId,
  esAdmin,
  puedeAccederExpediente,
  esTitularOAdminExpediente,
  construirFiltroExpedientesUsuario,
  validarObjectId,
  obtenerExpedienteAutorizado,
  escaparRegex,
  filtrarCamposPermitidos,
};
