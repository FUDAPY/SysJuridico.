const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const SesionChat = require('../models/SesionChat');
const AprendizajeSistema = require('../models/AprendizajeSistema');
const { procesarConsultaLexPY, procesarAsistenteEditor } = require('../services/lexpyService');
const { redactarBorrador } = require('../services/draftService');
const { obtenerNormaPorId } = require('../services/agentMemoryService');
const {
  esAdmin,
  obtenerExpedienteAutorizado,
  validarObjectId,
} = require('../services/accessControlService');
const { verificarDisponibilidadTokens, registrarConsumoArchivo } = require('../services/tokenAccountingService');
const {
  LIMITE_MENSAJES_CONTEXTO,
  leerMemoriaExpediente,
  construirContextoContinuidad,
  normalizarMensajesRecientes,
} = require('../services/chatMemoryService');
const {
  resolverEstudioId,
  registrarTurnoMemoria,
} = require('./lexpyMemoriaController');

const EXTENSIONES_ADJUNTOS_PERMITIDAS = new Set(['pdf', 'docx', 'doc', 'txt', 'html', 'png', 'jpg', 'jpeg', 'webp']);
const MAX_ADJUNTOS_TURNO = 5;
const MAX_BYTES_ADJUNTO = 12 * 1024 * 1024;

// POST /api/lexpy/chat  { pregunta, sesionId?, cliente?, expediente?, modo?, archivosAdjuntos? }
const chat = asyncHandler(async (req, res) => {
  const { pregunta, sesionId, cliente, expediente, modo, archivosAdjuntos, forzarWeb } = req.body;
  if (!pregunta || typeof pregunta !== 'string' || !pregunta.trim()) {
    throw new ApiError(400, 'La pregunta es obligatoria.');
  }

  let expedienteAutorizado = null;
  if (expediente && expediente !== 'sin_vincular' && expediente !== 'null') {
    expedienteAutorizado = await obtenerExpedienteAutorizado(expediente, req.usuario);
  }

  let sesionExistente = null;
  if (sesionId) {
    validarObjectId(sesionId, 'ID de sesión');
    sesionExistente = await SesionChat.findById(sesionId);
    if (sesionExistente && !esAdmin(req.usuario) && String(sesionExistente.usuario) !== String(req.usuario._id)) {
      throw new ApiError(403, 'No tiene permisos para continuar esta sesión de chat.');
    }
  }

  // Memoria conversacional persistente: se lee la bitácora .md del expediente y
  // los últimos turnos para inyectar continuidad sin repetir explicaciones.
  let contextoMemoria = '';
  let estudioMemoria = null;
  if (expedienteAutorizado) {
    try {
      estudioMemoria = resolverEstudioId(req.usuario, expedienteAutorizado);
      const memoriaMd = leerMemoriaExpediente({
        estudioId: estudioMemoria,
        expedienteId: expedienteAutorizado._id,
      });
      const sesionPrevia = sesionExistente
        || await SesionChat.findOne({ usuario: req.usuario._id, expediente: expedienteAutorizado._id })
          .sort({ updatedAt: -1 })
          .lean();
      contextoMemoria = construirContextoContinuidad({
        memoriaMd,
        mensajes: sesionPrevia?.mensajes || [],
        caratula: expedienteAutorizado.caratula,
        limite: LIMITE_MENSAJES_CONTEXTO,
      });
    } catch (errMem) {
      console.warn('[LexPY] No se pudo cargar la memoria persistente del expediente:', errMem.message);
      contextoMemoria = '';
    }
  }

  const { extraerTextoDeBuffer, analizarYResumirDocumento } = require('../services/documentProcessorService');
  const DocumentoExpediente = require('../models/DocumentoExpediente');
  const { enrutarMemoriaTurno } = require('../services/memoriaRouterService');

  // Procesamiento previo de archivos adjuntos (.docx, .pdf, .png/.jpg con OCR) con límites seguros
  const archivosProcesados = [];
  if (Array.isArray(archivosAdjuntos) && archivosAdjuntos.length > 0) {
    if (archivosAdjuntos.length > MAX_ADJUNTOS_TURNO) {
      throw new ApiError(400, `Máximo ${MAX_ADJUNTOS_TURNO} archivos adjuntos por consulta.`);
    }

    for (const arch of archivosAdjuntos) {
      if (arch && arch.bufferBase64) {
        const nombreLimpio = String(arch.nombre || 'archivo').split(/[\\/]/).pop();
        const ext = nombreLimpio.split('.').pop().toLowerCase();
        if (!EXTENSIONES_ADJUNTOS_PERMITIDAS.has(ext)) {
          throw new ApiError(400, `Tipo de archivo no permitido en adjunto: ${nombreLimpio}`);
        }

        const buffer = Buffer.from(String(arch.bufferBase64), 'base64');
        if (buffer.length > MAX_BYTES_ADJUNTO) {
          throw new ApiError(400, `El archivo "${nombreLimpio}" supera el máximo de 12 MB.`);
        }

        try {
          const extraido = await extraerTextoDeBuffer({
            buffer,
            tipo: arch.tipo || '',
            nombre: nombreLimpio,
          });
          if (extraido.errorExtraccion || extraido.metodoExtraccion === 'RECHAZADO') {
            throw new ApiError(400, `Archivo rechazado: ${extraido.errorExtraccion || 'formato inválido'}`);
          }
          const { texto, esEscaneado, paginas, paginasProcesadas = 0, paginasVacias = [], paginasIlegibles = [], trazabilidadPaginas = [], calidadOCR = null, metodoExtraccion = '', clasificacionDocumental = 'OTRO', metadatosExtraidos = {}, sha256 } = extraido;

          const textoRecortado = String(texto || '').slice(0, 15000);
          arch.textoExtraido = textoRecortado;
          archivosProcesados.push({
            nombre: nombreLimpio,
            tipo: arch.tipo || '',
            textoExtraido: textoRecortado,
          });

          await registrarConsumoArchivo(req.usuario._id).catch(() => {});

          // Si la consulta está vinculada a un expediente autorizado, guardar el archivo en la causa
          if (expedienteAutorizado) {
            const { resumenIA } = await analizarYResumirDocumento({
              texto: textoRecortado,
              nombre: nombreLimpio,
              caratulaExpediente: expedienteAutorizado.caratula,
              usuarioId: req.usuario._id,
              rol: req.usuario.rol || 'abogado',
            }).catch((errRes) => {
              console.warn('[LexPY] Fallo en resumen IA de adjunto:', errRes.message);
              return { resumenIA: `Archivo adjunto: ${nombreLimpio}` };
            });

            if (sha256) {
              const duplicado = await DocumentoExpediente.findOne({ expediente: expedienteAutorizado._id, sha256 }).select('_id nombre').lean();
              if (duplicado) throw new ApiError(409, `El archivo ya fue adjuntado como "${duplicado.nombre}".`);
            }

            await DocumentoExpediente.create({
              expediente: expedienteAutorizado._id,
              estudioId: req.usuario.estudioId || expedienteAutorizado.estudioId || null,
              visibilidad: 'PRIVADO_ESTUDIO',
              nombre: nombreLimpio,
              tipo: arch.tipo || '',
              tamano: buffer.length,
              datos: buffer,
              subidoPor: req.usuario._id,
              sha256: sha256 || undefined,
              textoExtraido: textoRecortado,
              textoExtraidoAt: new Date(),
              resumenIA,
              esEscaneado: !!esEscaneado,
              paginas: paginas || 1,
              paginasProcesadas,
              paginasVacias,
              paginasIlegibles,
              trazabilidadPaginas,
              calidadOCR,
              metodoExtraccion,
              clasificacionDocumental,
              metadatosExtraidos,
            }).catch((errDoc) => console.warn('[LexPY] Error guardando archivo en expediente:', errDoc.message));
          }
        } catch (errP) {
          if (errP instanceof ApiError) throw errP;
          console.warn(`[LexPY] Error procesando archivo "${nombreLimpio}":`, errP.message);
        }
      }
    }
  }

  const resultado = await procesarConsultaLexPY({
    pregunta,
    usuarioId: req.usuario._id,
    usuarioRol: req.usuario.rol || 'abogado',
    clienteId: cliente || null,
    expedienteId: expedienteAutorizado ? expedienteAutorizado._id : null,
    modo: modo || 'MODO_CHAT',
    archivosAdjuntos: archivosProcesados,
    forzarWeb: Boolean(forzarWeb),
    contextoMemoria,
  });

  if (resultado.bloqueado) {
    return res.status(429).json({
      success: false,
      message: resultado.respuesta,
      codigo: resultado.codigo || 'LIMITE_EXCEDIDO',
      data: { respuesta: resultado.respuesta, fuente: resultado.fuente, bloqueado: true },
    });
  }

  const { respuesta, fuente } = resultado;

  let sesion = sesionExistente;
  if (!sesion) {
    sesion = await SesionChat.create({
      usuario: req.usuario._id,
      estudioId: expedienteAutorizado ? (expedienteAutorizado.estudioId || req.usuario.estudioId || null) : (req.usuario.estudioId || null),
      titulo: pregunta.slice(0, 60),
      cliente: cliente || null,
      expediente: expedienteAutorizado ? expedienteAutorizado._id : null,
      mensajes: [],
    });
  }

  sesion.mensajes.push({ rol: 'usuario', contenido: pregunta });
  sesion.mensajes.push({ rol: 'asistente', contenido: respuesta, fuenteRespuesta: fuente });
  // Cota de seguridad: la ventana deslizante vive en la bitácora .md, no en el array.
  if (sesion.mensajes.length > 120) sesion.mensajes = sesion.mensajes.slice(-120);
  await sesion.save();

  // Bitácora .md por expediente: append del turno + resumen vivo actualizado.
  if (expedienteAutorizado && estudioMemoria) {
    await registrarTurnoMemoria({
      expediente: expedienteAutorizado,
      estudioId: estudioMemoria,
      usuarioId: req.usuario._id,
      usuarioNombre: req.usuario.nombre || req.usuario.nombreCompleto || 'Abogado',
      sesion,
      pregunta,
      respuesta,
      fuenteRespuesta: fuente,
    });
  }

  // Enrutamiento inteligente de memoria persistente (Destino A, B o C)
  enrutarMemoriaTurno({
    pregunta,
    respuesta,
    usuarioId: req.usuario._id,
    expedienteId: expedienteAutorizado ? expedienteAutorizado._id : (sesion.expediente || null),
    fuenteRespuesta: fuente,
    archivosAdjuntos: archivosProcesados.map((a) => a.nombre),
    tipoHito: archivosProcesados.length ? 'ANALISIS_ARCHIVO' : 'CONSULTA_CHAT',
  }).catch((err) => console.warn('[LexPY] Error enrutando memoria:', err.message));

  const metaIA = resultado.metaIA || null;
  res.json({
    success: true,
    data: {
      respuesta,
      fuente,
      sesionId: sesion._id,
      desdeCache: !!resultado.desdeCache,
      tokensConsumidos: metaIA?.tokens?.totalTokens ?? (resultado.tokensConsumidos !== undefined ? resultado.tokensConsumidos : null),
      tokensEstimados: metaIA?.tokensEstimados || null,
      consumoIA: metaIA?.consumo || 'NO_DISPONIBLE',
      modeloIA: metaIA?.modelo || null,
      proveedorIA: metaIA?.proveedor || null,
      latenciaMs: metaIA?.latenciaMs ?? null,
      verificacionCitas: resultado.verificacionCitas || null,
      docsOtelax: resultado.docsOtelax || [],
      fallbackWeb: resultado.fallbackWeb || null,
    },
  });
});

// GET /api/lexpy/sesiones  (historial del usuario autenticado)
const listarSesiones = asyncHandler(async (req, res) => {
  const sesiones = await SesionChat.find({ usuario: req.usuario._id }).sort({ updatedAt: -1 }).lean();
  res.json({ success: true, data: sesiones });
});

// GET /api/lexpy/sesiones/:id (con ACL estricto por dueño o admin)
const obtenerSesion = asyncHandler(async (req, res) => {
  validarObjectId(req.params.id, 'ID de sesión');
  const sesion = await SesionChat.findById(req.params.id).lean();
  if (!sesion) throw new ApiError(404, 'Sesión no encontrada.');
  if (!esAdmin(req.usuario) && String(sesion.usuario) !== String(req.usuario._id)) {
    throw new ApiError(403, 'No tiene permisos para ver esta sesión de chat.');
  }
  res.json({ success: true, data: sesion });
});

// POST /api/lexpy/validar  { aprendizajeId }  -> solo admin (compuerta humana)
const validarAprendizaje = asyncHandler(async (req, res) => {
  const { aprendizajeId } = req.body;
  validarObjectId(aprendizajeId, 'ID de aprendizaje');
  const aprendizaje = await AprendizajeSistema.findByIdAndUpdate(
    aprendizajeId,
    { validado: true, validadoPor: req.usuario._id },
    { new: true }
  );
  if (!aprendizaje) throw new ApiError(404, 'Registro de aprendizaje no encontrado.');
  res.json({ success: true, data: aprendizaje });
});

// POST /api/lexpy/redactar  { tipoDocumento, clienteId?, expedienteId?, instrucciones?, textoExistente?, accion? }
const redactar = asyncHandler(async (req, res) => {
  const { tipoDocumento, clienteId, expedienteId, instrucciones, textoExistente, textoSeleccionado, accion } = req.body;
  if (!tipoDocumento && !instrucciones && !textoExistente && !textoSeleccionado) {
    throw new ApiError(400, 'El tipo de documento o las instrucciones/texto son obligatorios.');
  }

  if (expedienteId && expedienteId !== 'sin_vincular' && expedienteId !== 'null') {
    await obtenerExpedienteAutorizado(expedienteId, req.usuario);
  }

  const checkTokens = await verificarDisponibilidadTokens({
    usuarioId: req.usuario._id,
    rol: req.usuario.rol || 'abogado',
    tokensEstimados: 1500,
  });
  if (!checkTokens.permitido) {
    throw new ApiError(checkTokens.status || 429, checkTokens.mensaje);
  }

  const resultado = await redactarBorrador({
    tipoDocumento: tipoDocumento || 'escrito_judicial',
    clienteId,
    expedienteId,
    instrucciones,
    textoExistente: textoExistente || textoSeleccionado,
    accion,
    usuarioId: req.usuario?._id || req.usuario?.id,
    rol: req.usuario?.rol || 'abogado',
  });

  if (!resultado || !resultado.borrador) {
    throw new ApiError(502, 'El motor de IA no pudo generar el borrador.');
  }

  res.json({ ok: true, success: true, data: resultado });
});

// POST /api/lexpy/editor-ai -> Asistente de redacción rápida para el Editor Judicial
const asistenteEditor = asyncHandler(async (req, res) => {
  const { accion, textoSeleccionado, instrucciones, expedienteId, incluirCSJ } = req.body;
  if (expedienteId && expedienteId !== 'sin_vincular' && expedienteId !== 'null') {
    await obtenerExpedienteAutorizado(expedienteId, req.usuario);
  }
  const resultado = await procesarAsistenteEditor({
    accion,
    textoSeleccionado,
    instrucciones,
    expedienteId,
    incluirCSJ,
    usuarioId: req.usuario._id,
    usuarioRol: req.usuario.rol || 'abogado',
  });
  res.json({ success: true, data: resultado });
});

// GET /api/lexpy/norma/:id -> Devuelve el texto y articulado completo de una norma
const obtenerNorma = asyncHandler(async (req, res) => {
  const norma = await obtenerNormaPorId(req.params.id);
  if (!norma) throw new ApiError(404, 'Norma no encontrada.');
  res.json({ success: true, data: norma });
});

// GET /api/lexpy/diagnostico?probar=1 -> Verificación real del motor FreeLLMAPI (solo admin)
// Devuelve modelos realmente descubiertos por /v1/models y, con ?probar=1, ejecuta
// una inferencia mínima real reportando modelo, latencia y tokens sólo si el proveedor los informa.
const diagnosticoIA = asyncHandler(async (req, res) => {
  const aiModelRouter = require('../services/aiModelRouterService');
  const { consultarFreeLlmApi } = require('../services/aiProviderService');

  const inicio = Date.now();
  const modelos = await aiModelRouter.discoverModels({ forceRefresh: true });
  const proveedor = (process.env.LEXPY_AI_PROVIDER || '').toLowerCase().trim() || 'freellmapi';
  const headers = aiModelRouter.getHeaders();
  const cadena = async (tarea) => (await aiModelRouter.getModelChain(tarea)).map((modelo) => modelo.id);

  const configurado = {
    proveedor,
    baseUrl: aiModelRouter.getBaseUrl(),
    apiKeyPresente: Boolean(headers.Authorization),
    modelosDescubiertos: Array.isArray(modelos) ? modelos.length : null,
    muestraModelos: Array.isArray(modelos) ? modelos.slice(0, 8).map((m) => String(m.id || m.name || '')) : [],
    cadenaChat: await cadena('CHAT'),
    cadenaEditor: await cadena('EDITOR'),
  };

  let pruebaInferencia = null;
  if (String(req.query.probar || '') === '1') {
    const t0 = Date.now();
    try {
      const r = await consultarFreeLlmApi({
        messages: [
          {
            role: 'system',
            content: 'Eres un asistente jurídico. Responde en una sola línea, sin explicar tu razonamiento.',
          },
          { role: 'user', content: 'Responde exactamente: OK' },
        ],
        temperatura: 0,
        // Los modelos de razonamiento consumen tokens antes de emitir la respuesta:
        // con un límite muy bajo se cortan a mitad de su cadena de pensamiento y la
        // prueba parecería un fallo del motor.
        maxTokens: 96,
        tarea: 'CHAT',
      });
      const texto = String(r.text || '');
      const razonamientoExpuesto = /thinking process|chain of thought|cadena de pensamiento|<thinking>/i.test(texto);
      pruebaInferencia = {
        ok: true,
        modelo: r.model,
        latenciaMs: r.latencyMs || (Date.now() - t0),
        tokens: r.usage?.estimado === true ? null : { totalTokens: r.usage?.totalTokens ?? null },
        tokensEstimados: r.usage?.estimado === true ? { totalTokens: r.usage.totalTokens } : null,
        razonamientoExpuesto,
        advertencia: razonamientoExpuesto
          ? 'El modelo primario expone su cadena de pensamiento en la respuesta; revise el orden de TASK_MODELS.CHAT en aiModelRouterService.'
          : null,
        respuesta: texto.slice(0, 160),
      };
    } catch (error) {
      pruebaInferencia = {
        ok: false,
        codigo: error.response?.status ? `HTTP_${error.response.status}` : (error.code || 'ERROR_INFERENCIA'),
        detalle: String(error.message || '').slice(0, 200),
      };
    }
  }

  res.json({
    success: true,
    data: {
      estado: Array.isArray(modelos) && modelos.length > 0 ? 'OPERATIVO' : 'SIN_MODELOS',
      duracionDescubrimientoMs: Date.now() - inicio,
      configurado,
      pruebaInferencia,
    },
  });
});

module.exports = {
  chat,
  listarSesiones,
  obtenerSesion,
  validarAprendizaje,
  redactar,
  asistenteEditor,
  obtenerNorma,
  diagnosticoIA,
};

