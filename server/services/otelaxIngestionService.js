const mongoose = require('mongoose');
const OtelaxDocumento = require('../models/OtelaxDocumento');
const OtelaxFragmento = require('../models/OtelaxFragmento');
const {
  calcularHash,
  fragmentarDocumentoJuridico,
  extraerMetadatosJuridicos,
} = require('./otelaxChunkerService');
const { generarEmbedding } = require('./otelaxEmbeddingService');

/**
 * Ingesta idempotente, no destructiva, con deduplicación por contentHash y control de versiones.
 * Soporta persistencia en MongoDB o en un repositorio en memoria (store) para tests/entornos offline.
 */
async function ingestarDocumentoOtelax({
  claveCanon,
  contenido,
  metadata = {},
  relPath = '',
  autorId = null,
  autorNombre = '',
  notaCambio = '',
  estudioId = null,
  usuarioPropietario = null,
  usuariosAutorizados = [],
  store = null,
}) {
  if (!claveCanon || !String(claveCanon).trim()) {
    throw new Error('claveCanon es obligatoria para ingestar en OtelaxWisdom.');
  }
  if (!contenido || !String(contenido).trim()) {
    throw new Error('El contenido del documento no puede estar vacío.');
  }

  const clave = String(claveCanon).trim();
  const contentHash = calcularHash(contenido);
  const meta = extraerMetadatosJuridicos({ metadata, contenido, relPath, tituloFallback: clave });

  // Si es ficha de expediente, nunca permitir visibilidad pública
  if (meta.esFichaExpediente) {
    meta.visibilidad = 'PRIVADO_ESTUDIO';
  }
  const soloEmbeddingLocal =
    meta.visibilidad !== 'PUBLICO_ACERVO' ||
    meta.esFichaExpediente ||
    Boolean(estudioId || usuarioPropietario || usuariosAutorizados.length);

  const fragmentosRaw = fragmentarDocumentoJuridico(contenido, {
    tipoInstrumento: meta.tipoInstrumento,
  });
  const articulosIncluidos = Array.from(
    new Set(fragmentosRaw.map((f) => f.articuloNumero).filter(Boolean))
  );

  // Generar embeddings de cada fragmento
  const fragmentosConVector = [];
  for (const f of fragmentosRaw) {
    const textoParaEmbedding = [
      meta.titulo,
      meta.numeroNorma,
      meta.materiaJuridica,
      f.jerarquiaSeccion,
      f.articuloEtiqueta,
      f.texto,
    ]
      .filter(Boolean)
      .join(' ');
    const { vector, model, dim } = await generarEmbedding(textoParaEmbedding, {
      forceLocal: soloEmbeddingLocal,
    });
    fragmentosConVector.push({
      ...f,
      embedding: vector,
      embeddingModel: model,
      embeddingDim: dim,
    });
  }

  // Modo store en memoria (tests unitarios o índice offline sin MongoDB)
  if (store) {
    return ingestarEnMemoria({
      store,
      clave,
      contentHash,
      meta,
      articulosIncluidos,
      fragmentosConVector,
      relPath,
      autorId,
      autorNombre,
      notaCambio,
      estudioId,
      usuarioPropietario,
      usuariosAutorizados,
    });
  }

  // Modo MongoDB real (no destructivo: conserva historial de versiones)
  if (mongoose.connection.readyState !== 1) {
    throw new Error('MongoDB no está conectado para ingestar en OtelaxDocumento.');
  }

  // 1. Verificar duplicado exacto por contentHash en el mismo ámbito de visibilidad/estudio
  const existentePorClave = await OtelaxDocumento.findOne({ claveCanon: clave });
  if (existentePorClave && existentePorClave.contentHash === contentHash) {
    return {
      accion: 'OMITIDO_DUPLICADO',
      duplicado: true,
      documentoId: existentePorClave._id,
      claveCanon: clave,
      version: existentePorClave.versionActual,
      cantidadFragmentos: existentePorClave.cantidadFragmentos,
    };
  }

  // Verificar si ya existe otro documento idéntico en contenido dentro del mismo ámbito
  if (!existentePorClave) {
    const duplicadoPorHash = await OtelaxDocumento.findOne({
      contentHash,
      visibilidad: meta.visibilidad,
      estudioId: estudioId || null,
    }).lean();
    if (duplicadoPorHash) {
      return {
        accion: 'OMITIDO_DUPLICADO_HASH',
        duplicado: true,
        documentoId: duplicadoPorHash._id,
        claveCanon: duplicadoPorHash.claveCanon,
        version: duplicadoPorHash.versionActual,
        cantidadFragmentos: duplicadoPorHash.cantidadFragmentos,
      };
    }
  }

  let docGuardado;
  let accion = 'CREADO';

  if (existentePorClave) {
    // Control de versiones: archivar versión anterior en historialVersiones
    existentePorClave.historialVersiones.push({
      version: existentePorClave.versionActual,
      contentHash: existentePorClave.contentHash,
      fecha: existentePorClave.updatedAt || new Date(),
      autor: autorId,
      autorNombre: autorNombre || '',
      notaCambio: notaCambio || 'Actualización de documento',
      cantidadFragmentos: existentePorClave.cantidadFragmentos,
    });

    existentePorClave.versionActual += 1;
    existentePorClave.contentHash = contentHash;
    Object.assign(existentePorClave, meta, {
      articulosIncluidos,
      rutaArchivo: relPath || existentePorClave.rutaArchivo,
      estudioId: estudioId !== null ? estudioId : existentePorClave.estudioId,
      usuarioPropietario: usuarioPropietario !== null ? usuarioPropietario : existentePorClave.usuarioPropietario,
      usuariosAutorizados: usuariosAutorizados.length ? usuariosAutorizados : existentePorClave.usuariosAutorizados,
      cantidadFragmentos: fragmentosConVector.length,
    });
    docGuardado = await existentePorClave.save();
    accion = 'ACTUALIZADO_VERSION';
  } else {
    docGuardado = await OtelaxDocumento.create({
      claveCanon: clave,
      contentHash,
      ...meta,
      articulosIncluidos,
      rutaArchivo: relPath,
      estudioId: estudioId || null,
      usuarioPropietario: usuarioPropietario || null,
      usuariosAutorizados: usuariosAutorizados || [],
      versionActual: 1,
      historialVersiones: [],
      cantidadFragmentos: fragmentosConVector.length,
    });
  }

  // Insertar los fragmentos de la versión actual (reemplaza solo los de este documento en versiones anteriores si se desea mantener espacio acotado, preservando historial en OtelaxDocumento)
  await OtelaxFragmento.deleteMany({
    documentoId: docGuardado._id,
    versionDocumento: { $lt: docGuardado.versionActual },
  });

  const docsFragmentos = fragmentosConVector.map((f) => ({
    documentoId: docGuardado._id,
    claveCanonDocumento: docGuardado.claveCanon,
    versionDocumento: docGuardado.versionActual,
    orden: f.orden,
    fragmentoHash: f.fragmentoHash,
    jerarquiaSeccion: f.jerarquiaSeccion,
    capitulo: f.capitulo,
    articuloNumero: f.articuloNumero,
    articuloEtiqueta: f.articuloEtiqueta,
    incisos: f.incisos,
    numerales: f.numerales,
    texto: f.texto,
    textoNormalizado: f.textoNormalizado,
    naturalezaContenido: f.naturalezaContenido,
    citasDetectadas: f.citasDetectadas,
    tituloDocumento: docGuardado.titulo,
    tipoInstrumento: docGuardado.tipoInstrumento,
    numeroNorma: docGuardado.numeroNorma,
    anioNorma: docGuardado.anioNorma,
    institucionEmisora: docGuardado.institucionEmisora,
    fechaPromulgacion: docGuardado.fechaPromulgacion,
    fechaPublicacion: docGuardado.fechaPublicacion,
    materiaJuridica: docGuardado.materiaJuridica,
    jurisdiccion: docGuardado.jurisdiccion,
    fuenteOriginal: docGuardado.fuenteOriginal,
    urlProcedencia: docGuardado.urlProcedencia,
    fechaConsulta: docGuardado.fechaConsulta,
    estadoVerificacion: docGuardado.estadoVerificacion,
    estadoVigencia: docGuardado.estadoVigencia,
    estadoFuente: docGuardado.evidenciaRecuperacion?.estadoFuente,
    hashTextoDocumento: docGuardado.evidenciaRecuperacion?.hashTexto,
    visibilidad: docGuardado.visibilidad,
    estudioId: docGuardado.estudioId,
    usuarioPropietario: docGuardado.usuarioPropietario,
    usuariosAutorizados: docGuardado.usuariosAutorizados,
    esFichaExpediente: docGuardado.esFichaExpediente,
    embedding: f.embedding,
    embeddingModel: f.embeddingModel,
    embeddingDim: f.embeddingDim,
  }));

  if (docsFragmentos.length > 0) {
    await OtelaxFragmento.insertMany(docsFragmentos, { ordered: false });
  }

  return {
    accion,
    duplicado: false,
    documentoId: docGuardado._id,
    claveCanon: docGuardado.claveCanon,
    version: docGuardado.versionActual,
    cantidadFragmentos: docsFragmentos.length,
  };
}

function crearStoreMemoria() {
  return {
    documentos: new Map(), // claveCanon -> doc
    fragmentos: [], // array de fragmentos activos
  };
}

function ingestarEnMemoria({
  store,
  clave,
  contentHash,
  meta,
  articulosIncluidos,
  fragmentosConVector,
  relPath,
  autorId,
  autorNombre,
  notaCambio,
  estudioId,
  usuarioPropietario,
  usuariosAutorizados,
}) {
  const existente = store.documentos.get(clave);
  if (existente && existente.contentHash === contentHash) {
    return {
      accion: 'OMITIDO_DUPLICADO',
      duplicado: true,
      documentoId: existente._id,
      claveCanon: clave,
      version: existente.versionActual,
      cantidadFragmentos: existente.cantidadFragmentos,
    };
  }

  if (!existente) {
    for (const d of store.documentos.values()) {
      if (
        d.contentHash === contentHash &&
        d.visibilidad === meta.visibilidad &&
        String(d.estudioId || '') === String(estudioId || '')
      ) {
        return {
          accion: 'OMITIDO_DUPLICADO_HASH',
          duplicado: true,
          documentoId: d._id,
          claveCanon: d.claveCanon,
          version: d.versionActual,
          cantidadFragmentos: d.cantidadFragmentos,
        };
      }
    }
  }

  let doc;
  let accion = 'CREADO';
  if (existente) {
    existente.historialVersiones.push({
      version: existente.versionActual,
      contentHash: existente.contentHash,
      fecha: existente.updatedAt || new Date(),
      autor: autorId,
      autorNombre: autorNombre || '',
      notaCambio: notaCambio || 'Actualización de documento',
      cantidadFragmentos: existente.cantidadFragmentos,
    });
    existente.versionActual += 1;
    existente.contentHash = contentHash;
    Object.assign(existente, meta, {
      articulosIncluidos,
      rutaArchivo: relPath || existente.rutaArchivo,
      estudioId: estudioId !== null ? estudioId : existente.estudioId,
      usuarioPropietario: usuarioPropietario !== null ? usuarioPropietario : existente.usuarioPropietario,
      usuariosAutorizados: usuariosAutorizados.length ? usuariosAutorizados : existente.usuariosAutorizados,
      cantidadFragmentos: fragmentosConVector.length,
      updatedAt: new Date(),
    });
    doc = existente;
    accion = 'ACTUALIZADO_VERSION';
  } else {
    doc = {
      _id: new mongoose.Types.ObjectId().toString(),
      claveCanon: clave,
      contentHash,
      ...meta,
      articulosIncluidos,
      rutaArchivo: relPath,
      estudioId: estudioId || null,
      usuarioPropietario: usuarioPropietario || null,
      usuariosAutorizados: usuariosAutorizados || [],
      versionActual: 1,
      historialVersiones: [],
      cantidadFragmentos: fragmentosConVector.length,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    store.documentos.set(clave, doc);
  }

  // Reemplazar fragmentos previos de este documento
  store.fragmentos = store.fragmentos.filter((f) => f.claveCanonDocumento !== clave);
  for (const f of fragmentosConVector) {
    store.fragmentos.push({
      _id: new mongoose.Types.ObjectId().toString(),
      documentoId: doc._id,
      claveCanonDocumento: doc.claveCanon,
      versionDocumento: doc.versionActual,
      orden: f.orden,
      fragmentoHash: f.fragmentoHash,
      jerarquiaSeccion: f.jerarquiaSeccion,
      capitulo: f.capitulo,
      articuloNumero: f.articuloNumero,
      articuloEtiqueta: f.articuloEtiqueta,
      incisos: f.incisos,
      numerales: f.numerales,
      texto: f.texto,
      textoNormalizado: f.textoNormalizado,
      naturalezaContenido: f.naturalezaContenido,
      citasDetectadas: f.citasDetectadas,
      tituloDocumento: doc.titulo,
      tipoInstrumento: doc.tipoInstrumento,
      numeroNorma: doc.numeroNorma,
      anioNorma: doc.anioNorma,
      institucionEmisora: doc.institucionEmisora,
      fechaPromulgacion: doc.fechaPromulgacion,
      fechaPublicacion: doc.fechaPublicacion,
      materiaJuridica: doc.materiaJuridica,
      jurisdiccion: doc.jurisdiccion,
      fuenteOriginal: doc.fuenteOriginal,
      urlProcedencia: doc.urlProcedencia,
      fechaConsulta: doc.fechaConsulta,
      estadoVerificacion: doc.estadoVerificacion,
      estadoVigencia: doc.estadoVigencia,
      relacionesNormativas: doc.relacionesNormativas,
      visibilidad: doc.visibilidad,
      estudioId: doc.estudioId,
      usuarioPropietario: doc.usuarioPropietario,
      usuariosAutorizados: doc.usuariosAutorizados,
      esFichaExpediente: doc.esFichaExpediente,
      embedding: f.embedding,
      embeddingModel: f.embeddingModel,
      embeddingDim: f.embeddingDim,
    });
  }

  return {
    accion,
    duplicado: false,
    documentoId: doc._id,
    claveCanon: doc.claveCanon,
    version: doc.versionActual,
    cantidadFragmentos: fragmentosConVector.length,
  };
}

module.exports = {
  ingestarDocumentoOtelax,
  crearStoreMemoria,
};
