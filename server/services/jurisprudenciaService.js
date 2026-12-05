/**
 * jurisprudenciaService.js
 * Búsqueda de referencias jurisprudenciales VERIFICABLES para el Editor Judicial.
 *
 * Reglas estrictas:
 * - Solo lectura: consulta colecciones existentes (otelax_fragmentos, jurisprudencia).
 *   Nunca crea, modifica ni elimina documentos ni índices.
 * - Nunca inventa carátulas, números de resolución, fechas, tribunales ni enlaces.
 *   Todo dato ausente se declara explícitamente en `camposNoDisponibles`.
 * - Una referencia solo se marca como verificada cuando el acervo registra
 *   estadoVerificacion APROBADO o VERIFICADO_HUMANO.
 */

const mongoose = require('mongoose');
const OtelaxFragmento = require('../models/OtelaxFragmento');
const Jurisprudencia = require('../models/Jurisprudencia');
const { buscarHibrido } = require('./otelaxHybridRagService');

const ESTADOS_VERIFICADOS = ['APROBADO', 'VERIFICADO_HUMANO'];
const MAX_EXTRACTO = 600;

function texto(valor, max = 0) {
  const limpio = String(valor == null ? '' : valor).trim();
  if (!max || limpio.length <= max) return limpio;
  return `${limpio.slice(0, max).trimEnd()}…`;
}

function esUrlHttps(valor) {
  try {
    return new URL(String(valor)).protocol === 'https:';
  } catch {
    return false;
  }
}

function esPdf(valor) {
  return esUrlHttps(valor) && /\.pdf($|\?)/i.test(String(valor));
}

function aIso(valor) {
  if (!valor) return '';
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? '' : fecha.toISOString();
}

function construirReferenciaDesdeFragmento(resultado) {
  const camposNoDisponibles = [];
  const sala = '';
  const expediente = '';
  if (!resultado.institucionEmisora) camposNoDisponibles.push('tribunal');
  camposNoDisponibles.push('sala', 'numeroExpediente');

  const urlFuente = esUrlHttps(resultado.urlProcedencia) ? texto(resultado.urlProcedencia) : '';
  if (!urlFuente) camposNoDisponibles.push('urlFuente');

  const verificado = ESTADOS_VERIFICADOS.includes(resultado.estadoVerificacion);

  return {
    id: `otelax:${resultado.fragmentoId}`,
    origen: 'otelax_fragmentos',
    fragmentoId: resultado.fragmentoId || '',
    fragmentoHash: resultado.fragmentoHash || '',
    caratula: texto(resultado.titulo) || 'Sin carátula registrada en el acervo',
    tipoResolucion: texto(resultado.tipoInstrumento),
    numeroResolucion: texto(resultado.numeroNorma),
    anio: resultado.anioNorma || null,
    fecha: aIso(resultado.fechaPublicacion || resultado.fechaPromulgacion),
    tribunal: texto(resultado.institucionEmisora),
    sala,
    numeroExpediente: expediente,
    fundamentoExtracto: texto(resultado.fragmento, MAX_EXTRACTO),
    relacionArgumento: texto(resultado.articuloEtiqueta),
    urlFuente,
    urlPdf: esPdf(urlFuente) ? urlFuente : '',
    fuenteOrigen: texto(resultado.fuenteOriginal) || 'OtelaxWisdom',
    estadoVerificacion: texto(resultado.estadoVerificacion) || 'PENDIENTE_REVISION',
    estadoVigencia: texto(resultado.estadoVigencia) || 'NO_VERIFICADA',
    verificado,
    motivoNoVerificado: verificado
      ? ''
      : 'La referencia existe en el acervo pero no cuenta con verificación humana registrada contra la fuente oficial.',
    camposNoDisponibles,
    puntuacion: Number(resultado?.scores?.final || 0),
  };
}

function construirReferenciaDesdeDocumento(doc) {
  const camposNoDisponibles = [];
  if (!doc.sala) camposNoDisponibles.push('sala');
  if (!doc.fechaResolucion) camposNoDisponibles.push('fecha');

  const urlFuente = esUrlHttps(doc.fuenteOficialUrl) ? texto(doc.fuenteOficialUrl) : '';
  if (!urlFuente) camposNoDisponibles.push('urlFuente');

  return {
    id: `catalogo:${String(doc._id)}`,
    origen: 'jurisprudencia',
    fragmentoId: '',
    fragmentoHash: '',
    caratula: texto(doc.caratula) || 'Sin carátula registrada',
    tipoResolucion: texto(doc.tipoResolucion),
    numeroResolucion: texto(doc.numeroResolucion),
    anio: doc.ano || null,
    fecha: aIso(doc.fechaResolucion),
    tribunal: texto(doc.tribunal),
    sala: texto(doc.sala),
    numeroExpediente: '',
    fundamentoExtracto: texto(doc.doctrinaSumario || doc.contenido, MAX_EXTRACTO),
    relacionArgumento: texto(doc.fuero),
    urlFuente,
    urlPdf: esPdf(urlFuente) ? urlFuente : '',
    fuenteOrigen: 'Catálogo interno de jurisprudencia',
    estadoVerificacion: 'NO_REGISTRADA',
    estadoVigencia: 'NO_VERIFICADA',
    verificado: false,
    motivoNoVerificado:
      'Registro incorporado al catálogo interno sin acta de verificación contra la fuente oficial. No debe citarse como resolución confirmada hasta su cotejo.',
    camposNoDisponibles,
    puntuacion: 0,
  };
}

function claveUnica(referencia) {
  return [
    referencia.origen,
    referencia.caratula.toLowerCase(),
    referencia.numeroResolucion.toLowerCase(),
    referencia.fecha,
  ].join('|');
}

/**
 * Busca referencias jurisprudenciales pertinentes y devuelve metadatos auditables.
 * @param {Object} opciones
 * @param {string} [opciones.consulta]
 * @param {string|null} [opciones.materia]
 * @param {string|null} [opciones.usuarioId]
 * @param {string|null} [opciones.estudioId]
 * @param {string} [opciones.rol]
 * @param {number} [opciones.limite]
 */
async function buscarReferenciasJurisprudenciales({
  consulta = '',
  materia = null,
  usuarioId = null,
  estudioId = null,
  rol = 'abogado',
  limite = 5,
} = {}) {
  const referencias = [];
  const avisos = [];
  const fuentesConsultadas = [];
  const termino = texto(consulta);
  const maximo = Math.min(Math.max(Number(limite) || 5, 1), 12);

  if (mongoose.connection.readyState !== 1) {
    return {
      referencias: [],
      avisos: ['La base de datos no está disponible: no es posible verificar jurisprudencia en este momento.'],
      fuentesConsultadas: [],
      evidenciaSuficiente: false,
      termino,
    };
  }

  // 1. Acervo OtelaxWisdom: solo fragmentos aprobados/verificados por ACL
  fuentesConsultadas.push('acervo OtelaxWisdom (fragmentos verificados)');
  try {
    const resultado = await buscarHibrido(termino, {
      usuarioId,
      estudioId,
      rol,
      materia,
      tipoInstrumento: 'JURISPRUDENCIA',
      maxResultados: maximo,
    });
    if (Array.isArray(resultado.resultados)) {
      referencias.push(...resultado.resultados.map(construirReferenciaDesdeFragmento));
    }
    if (resultado.evidenciaSuficiente === false && resultado.motivoInsuficiencia) {
      avisos.push(resultado.motivoInsuficiencia);
    }
  } catch (error) {
    avisos.push(`El acervo OtelaxWisdom no respondió: ${error.message}`);
  }

  // 2. Catálogo interno de jurisprudencia (siempre marcado como no verificado)
  fuentesConsultadas.push('catálogo interno de jurisprudencia');
  try {
    const filtro = {};
    if (termino) filtro.$text = { $search: termino };
    if (materia) filtro.fuero = String(materia).trim().toUpperCase();
    const consultaCatalogo = Jurisprudencia.find(filtro).limit(maximo);
    const documentos = termino
      ? await consultaCatalogo.sort({ score: { $meta: 'textScore' } }).lean()
      : await consultaCatalogo.sort({ ano: -1 }).lean();
    referencias.push(...(documentos || []).map(construirReferenciaDesdeDocumento));
  } catch (error) {
    avisos.push(
      termino
        ? 'El catálogo interno de jurisprudencia no pudo resolver la búsqueda de texto.'
        : `El catálogo interno de jurisprudencia no pudo consultarse: ${error.message}`
    );
  }

  const vistos = new Set();
  const unicas = referencias.filter((referencia) => {
    const clave = claveUnica(referencia);
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });

  unicas.sort((a, b) => Number(b.verificado) - Number(a.verificado) || b.puntuacion - a.puntuacion);

  return {
    referencias: unicas.slice(0, maximo),
    avisos,
    fuentesConsultadas,
    evidenciaSuficiente: unicas.some((referencia) => referencia.verificado),
    termino,
  };
}

module.exports = {
  buscarReferenciasJurisprudenciales,
  construirReferenciaDesdeFragmento,
  construirReferenciaDesdeDocumento,
  ESTADOS_VERIFICADOS,
};

