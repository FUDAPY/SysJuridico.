const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const {
  TIPOS_VALIDOS,
  FUEROS_VALIDOS,
  listarDocumentos,
  obtenerDocumento,
  guardarDocumento,
  eliminarDocumento,
  aprobarDocumento,
  obtenerEstiloForense,
  guardarEstiloForense,
} = require('../services/otelaxWisdomService');
const { buscarHibridoOtelaxWisdom } = require('../services/otelaxWisdomService');
const { sincronizarRepoZetti } = require('../services/otelaxwisdomGithubSync');
const { puedeAccederDocumento } = require('../services/otelaxDocumentAccessService');

// Todas las rutas de gestión de conocimiento requieren autenticación
router.use(protect);

/**
 * GET /api/otelaxwisdom/docs
 * Lista documentos .md con filtros por fuero, tipo, visibilidad, subtipo, origen y búsqueda
 */
router.get(
  '/docs',
  asyncHandler(async (req, res) => {
    const { fuero, tipo, visibilidad, subtipo, origen, busqueda } = req.query;
    const docs = listarDocumentos({ fuero, tipo, visibilidad, subtipo, origen, busqueda })
      .filter((doc) => puedeAccederDocumento(req.usuario, doc));
    res.json({
      ok: true,
      tiposValidos: TIPOS_VALIDOS,
      fuerosValidos: FUEROS_VALIDOS,
      total: docs.length,
      docs,
    });
  })
);

/**
 * POST /api/otelaxwisdom/sync-github
 * Ejecuta la sincronización oficial desde el repositorio GitHub ZETTI (solo admin)
 */
router.post(
  '/sync-github',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    try {
      const { forzar } = req.body || {};
      const resultado = await sincronizarRepoZetti({ forzar: !!forzar });
      res.json({
        ok: resultado.ok,
        mensaje: resultado.ok
          ? 'Sincronización oficial de legislación paraguaya completada.'
          : 'Sincronización completada con advertencias.',
        resultado,
      });
    } catch (err) {
      console.error('[OtelaxWisdom Sync Route] Error al sincronizar:', err.message);
      res.status(500).json({
        ok: false,
        mensaje: `Error al sincronizar con GitHub: ${err.message}`,
        error: err.message,
      });
    }
  })
);

/**
 * GET /api/otelaxwisdom/estilo-forense
 * Devuelve el contenido maestro de Estilo Forense del Estudio
 */
router.get(
  '/estilo-forense',
  asyncHandler(async (req, res) => {
    const contenido = obtenerEstiloForense();
    res.json({
      ok: true,
      contenido,
    });
  })
);

/**
 * PUT /api/otelaxwisdom/estilo-forense
 * Actualiza el manual de Estilo Forense del Estudio (solo admin)
 */
router.put(
  '/estilo-forense',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { contenido } = req.body;
    if (!contenido || typeof contenido !== 'string' || !contenido.trim()) {
      throw new ApiError(400, 'El contenido del estilo forense no puede estar vacío.');
    }
    const resultado = guardarEstiloForense(contenido);
    res.json(resultado);
  })
);

/**
 * GET /api/otelaxwisdom/memoria-estudio
 * Lista exclusivamente los documentos de la memoria privada del estudio (excluyendo expedientes ajenos)
 */
router.get(
  '/memoria-estudio',
  asyncHandler(async (req, res) => {
    const { subtipo, busqueda } = req.query;
    const docs = listarDocumentos({
      visibilidad: 'PRIVADO_ESTUDIO',
      subtipo,
      busqueda,
    }).filter((doc) => puedeAccederDocumento(req.usuario, doc));
    res.json({
      ok: true,
      total: docs.length,
      docs,
    });
  })
);

/**
 * POST /api/otelaxwisdom/memoria-estudio
 * Guarda un escrito modelo en la memoria privada (solo admin)
 */
router.post(
  '/memoria-estudio',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const { titulo, subtipo, contenido, fuero } = req.body;
    if (!req.usuario.estudioId) {
      throw new ApiError(403, 'El usuario administrador no está asociado a un estudio jurídico.');
    }
    if (!titulo || typeof titulo !== 'string' || !titulo.trim()) {
      throw new ApiError(400, 'El título es obligatorio.');
    }
    if (!contenido || typeof contenido !== 'string' || !contenido.trim()) {
      throw new ApiError(400, 'El contenido no puede estar vacío.');
    }

    const doc = guardarDocumento({
      titulo,
      tipo: 'DOCTRINA',
      fuero: fuero || 'GENERAL',
      contenido,
      visibilidad: 'PRIVADO_ESTUDIO',
      subtipo: subtipo === 'FICHA_EXPEDIENTE' ? 'FICHA_EXPEDIENTE' : 'ESCRITO_MODELO',
      origen: 'MANUAL',
      estado_revision: 'APROBADO',
      estudioId: req.usuario.estudioId,
      usuarioPropietario: req.usuario._id,
    });

    res.status(201).json({
      ok: true,
      mensaje: 'Documento registrado en la memoria privada del estudio.',
      doc,
    });
  })
);

/**
 * GET /api/otelaxwisdom/docs/:filename
 * Devuelve el contenido completo de un documento para ver o editar
 */
router.get(
  '/docs/:filename(*)',
  asyncHandler(async (req, res) => {
    const filename = req.params.filename;
    const doc = obtenerDocumento(filename);
    if (!doc) {
      throw new ApiError(404, 'Documento no encontrado en OtelaxWisdom.');
    }
    if (!puedeAccederDocumento(req.usuario, doc)) {
      throw new ApiError(403, 'No tiene permisos para acceder a este documento privado.');
    }
    res.json({
      ok: true,
      doc,
    });
  })
);

/**
 * POST /api/otelaxwisdom/docs
 * Crea un nuevo documento .md y actualiza el índice en memoria al instante (solo admin)
 */
router.post(
  '/docs',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const {
      titulo,
      tipo,
      fuero,
      numero_norma,
      fuente,
      url_fuente,
      vigencia,
      contenido,
      visibilidad,
      subtipo,
      origen,
      usuariosAutorizados = [],
    } = req.body;

    if (!titulo || typeof titulo !== 'string' || !titulo.trim()) {
      throw new ApiError(400, 'El título del documento es obligatorio.');
    }
    if (!contenido || typeof contenido !== 'string' || !contenido.trim()) {
      throw new ApiError(400, 'El contenido del documento no puede estar vacío.');
    }
    if (visibilidad === 'PRIVADO_ESTUDIO' && !req.usuario.estudioId) {
      throw new ApiError(403, 'El usuario administrador no está asociado a un estudio jurídico.');
    }

    const guardado = guardarDocumento({
      titulo,
      tipo,
      fuero,
      numero_norma,
      fuente,
      url_fuente,
      vigencia,
      contenido,
      visibilidad,
      subtipo,
      origen,
      estudioId: visibilidad === 'PRIVADO_ESTUDIO' ? req.usuario.estudioId : null,
      usuarioPropietario: visibilidad === 'PRIVADO_USUARIO' ? req.usuario._id : null,
      usuariosAutorizados,
    });

    res.status(201).json({
      ok: true,
      mensaje: 'Documento indexado exitosamente en OtelaxWisdom.',
      doc: guardado,
    });
  })
);

/**
 * PUT /api/otelaxwisdom/docs/:filename/aprobar
 * Aprueba un documento auto-aprendido (solo admin — compuerta de validación humana)
 */
router.put(
  '/docs/:filename(*)/aprobar',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const filename = req.params.filename;
    const existente = obtenerDocumento(filename);
    if (!existente) {
      throw new ApiError(404, 'Documento a aprobar no encontrado.');
    }
    if (!puedeAccederDocumento(req.usuario, existente)) {
      throw new ApiError(403, 'No tiene permisos para aprobar este documento privado.');
    }
    const aprobado = aprobarDocumento(filename);
    res.json({
      ok: true,
      mensaje: 'Documento aprobado e integrado oficialmente al acervo.',
      doc: aprobado,
    });
  })
);

/**
 * PUT /api/otelaxwisdom/docs/:filename
 * Actualiza un documento .md existente y reindexa (solo admin)
 */
router.put(
  '/docs/:filename(*)',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const filename = req.params.filename;
    const {
      titulo,
      tipo,
      fuero,
      numero_norma,
      fuente,
      url_fuente,
      vigencia,
      contenido,
      visibilidad,
      subtipo,
      origen,
    } = req.body;

    if (!titulo || typeof titulo !== 'string' || !titulo.trim()) {
      throw new ApiError(400, 'El título del documento es obligatorio.');
    }
    if (!contenido || typeof contenido !== 'string' || !contenido.trim()) {
      throw new ApiError(400, 'El contenido del documento no puede estar vacío.');
    }

    const existente = obtenerDocumento(filename);
    if (!existente) {
      throw new ApiError(404, 'Documento a actualizar no encontrado.');
    }
    if (!puedeAccederDocumento(req.usuario, existente)) {
      throw new ApiError(403, 'No tiene permisos para modificar este documento privado.');
    }
    const visibilidadFinal = visibilidad || existente.visibilidad;
    if (visibilidadFinal === 'PRIVADO_ESTUDIO' && !req.usuario.estudioId) {
      throw new ApiError(403, 'El usuario administrador no está asociado a un estudio jurídico.');
    }

    const guardado = guardarDocumento({
      titulo,
      tipo: tipo || existente.tipo,
      fuero: fuero || existente.fuero,
      numero_norma: numero_norma !== undefined ? numero_norma : existente.numero_norma,
      fuente: fuente || existente.fuente,
      url_fuente: url_fuente !== undefined ? url_fuente : existente.url_fuente,
      vigencia: vigencia || existente.vigencia,
      contenido,
      filename,
      visibilidad: visibilidadFinal,
      subtipo: subtipo || existente.subtipo,
      origen: origen || existente.origen,
      estudioId: visibilidadFinal === 'PRIVADO_ESTUDIO' ? req.usuario.estudioId : existente.estudioId,
      usuarioPropietario: visibilidadFinal === 'PRIVADO_USUARIO'
        ? (existente.usuarioPropietario || req.usuario._id)
        : existente.usuarioPropietario,
      usuariosAutorizados: existente.usuariosAutorizados,
    });

    res.json({
      ok: true,
      mensaje: 'Documento actualizado y reindexado exitosamente.',
      doc: guardado,
    });
  })
);

/**
 * DELETE /api/otelaxwisdom/docs/:filename
 * Elimina el archivo .md y reindexa (solo admin)
 */
router.delete(
  '/docs/:filename(*)',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const filename = req.params.filename;
    const existente = obtenerDocumento(filename);
    if (existente && !puedeAccederDocumento(req.usuario, existente)) {
      throw new ApiError(403, 'No tiene permisos para eliminar este documento privado.');
    }
    const eliminado = eliminarDocumento(filename);
    if (!eliminado) {
      throw new ApiError(404, 'Documento a eliminar no encontrado.');
    }
    res.json({
      ok: true,
      mensaje: 'Documento eliminado de OtelaxWisdom.',
    });
  })
);

/**
 * GET /api/otelaxwisdom/search
 * Endpoint de prueba de búsqueda semántica/léxica en OtelaxWisdom
 */
router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const { q, maxDocs, minScore, fuero, tipo, visibilidad } = req.query;
    const resultado = await buscarHibridoOtelaxWisdom(q || '', {
      maxResultados: maxDocs ? Number(maxDocs) : 3,
      usuarioId: req.user?.id || req.user?._id || null,
      rol: req.user?.rol || 'abogado',
      materia: fuero || null,
      tipoInstrumento: tipo || null,
    });
    res.json({
      ok: true,
      ...resultado,
    });
  })
);

module.exports = router;
