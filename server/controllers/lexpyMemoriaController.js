const fs = require('fs');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const SesionChat = require('../models/SesionChat');
const Expediente = require('../models/Expediente');
const {
  esTitularOAdminExpediente,
  obtenerExpedienteAutorizado,
} = require('../services/accessControlService');
const {
  TURNOS_PARA_RESUMEN_CONSOLIDADO,
  resolverRutasMemoria,
  leerMemoriaExpediente,
  leerHistorialExpediente,
  existeHistorialExpediente,
  construirResumenEstructurado,
  guardarMemoriaExpediente,
  actualizarUltimoPuntoTratado,
  anexarTurnoHistorial,
  marcarNuevaSesionHistorial,
  reiniciarMemoriaExpediente,
  normalizarMensajesRecientes,
} = require('../services/chatMemoryService');

const TIPOS_DESCARGA = new Set(['memoria', 'historial']);

function extraerId(ref) {
  if (!ref) return null;
  if (typeof ref === 'object' && ref._id) return String(ref._id);
  return String(ref);
}

/**
 * Aislamiento estricto por estudio: la memoria de un expediente nunca se sirve
 * a un profesional de otro estudio, ni siquiera con acceso compartido puntual.
 */
function validarAislamientoEstudio(expediente, usuario) {
  const estudioExpediente = extraerId(expediente?.estudioId);
  const estudioUsuario = extraerId(usuario?.estudioId);
  // Sin estudio declarado en alguno de los dos lados no hay nada que aislar:
  // el ACL por asignación/compartición ya resolvió el acceso.
  if (!estudioExpediente || !estudioUsuario) return;
  if (estudioExpediente === estudioUsuario) return;

  console.warn(
    `[SEGURIDAD ACL] Memoria IA denegada: expediente ${extraerId(expediente?._id)} del estudio ${estudioExpediente} solicitado por usuario ${extraerId(usuario?._id)} del estudio ${estudioUsuario}`
  );
  throw new ApiError(403, 'No tiene permisos para acceder a la memoria de un expediente de otro estudio.');
}

/** Estudio con el que se aísla la carpeta de memoria. */
function resolverEstudioId(usuario, expediente) {
  const candidato =
    extraerId(expediente?.estudioId) ||
    extraerId(usuario?.estudioId) ||
    'general';
  return candidato;
}

function nombreArchivoDescarga(expediente, tipo) {
  const base = String(expediente?.caratula || 'expediente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'expediente';
  return `${tipo === 'historial' ? 'chat_historial' : 'memoria_ia'}_${base}.md`;
}

/**
 * Carga el expediente, valida ACL + aislamiento por estudio y devuelve el
 * contexto mínimo para operar sobre sus archivos de memoria.
 */
async function prepararContextoExpediente(expedienteId, usuario, { soloTitular = false } = {}) {
  if (!expedienteId || expedienteId === 'sin_vincular' || expedienteId === 'null') {
    throw new ApiError(400, 'El expediente es obligatorio para esta operación de memoria.');
  }

  const expediente = await obtenerExpedienteAutorizado(expedienteId, usuario, { soloTitular });

  if (soloTitular && !esTitularOAdminExpediente(expediente, usuario)) {
    throw new ApiError(403, 'Solo el titular de la causa o un administrador pueden modificar la memoria.');
  }

  validarAislamientoEstudio(expediente, usuario);

  const estudioId = resolverEstudioId(usuario, expediente);
  let rutas;
  try {
    rutas = resolverRutasMemoria({ estudioId, expedienteId: expediente._id });
  } catch (error) {
    throw new ApiError(400, `Identificadores inválidos para la memoria del expediente: ${error.message}`);
  }

  return { expediente, estudioId, rutas };
}

const ETIQUETAS_HITO = {
  CONSULTA_CHAT: 'Consulta',
  ANALISIS_ARCHIVO: 'Análisis documental',
  ESCRITO_EDITOR: 'Escrito del editor',
  ACTUACION_PROCESAL: 'Actuación procesal',
  NOTA: 'Nota',
  OTRO: 'Registro',
};

function fechaCorta(valor) {
  const fecha = valor ? new Date(valor) : new Date();
  if (Number.isNaN(fecha.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
}

/**
 * Sintetiza el resumen consolidado del caso a partir de la cronología viva del
 * expediente y de los últimos turnos del chat, sin consumir tokens de IA.
 */
function construirResumenDesdeCausa({ expediente, estudioId, mensajes = [], totalTurnos = 0, fecha } = {}) {
  const hitos = Array.isArray(expediente?.memoriaPersistente) ? expediente.memoriaPersistente.slice(-15) : [];

  const describir = (h) => {
    const etiqueta = ETIQUETAS_HITO[h.tipo] || ETIQUETAS_HITO.OTRO;
    return `- [${fechaCorta(h.fecha)}] **${etiqueta}:** ${h.titulo || 'Sin título'} — ${h.resumenHechosYDecisiones || 'Sin síntesis registrada.'}`;
  };

  const hechos = hitos
    .filter((h) => ['CONSULTA_CHAT', 'ANALISIS_ARCHIVO', 'ACTUACION_PROCESAL'].includes(h.tipo))
    .map(describir)
    .join('\n');

  const estrategia = hitos
    .filter((h) => h.tipo === 'ESCRITO_EDITOR')
    .map(describir)
    .join('\n');

  const plazos = [...new Set(hitos.flatMap((h) => (Array.isArray(h.plazosDetectados) ? h.plazosDetectados : [])))];
  const ultimoHito = hitos[hitos.length - 1];
  const ultimoMensajeUsuario = [...mensajes].reverse().find((m) => m && m.rol === 'usuario');

  return construirResumenEstructurado({
    expediente,
    estudioId,
    cliente: typeof expediente?.cliente === 'object' ? expediente.cliente?.nombreCompleto : '',
    hechos,
    estrategia,
    estadoProcesal: `Fase ${expediente?.fase || 'Inicio'} · Estado ${expediente?.estado || 'activo'} · Última actuación: ${expediente?.ultimaActuacionTexto || 'sin registrar'}`,
    pendientes: plazos.length ? `Plazos detectados en la causa: ${plazos.join(', ')}.` : '',
    ultimoPunto:
      (ultimoMensajeUsuario && ultimoMensajeUsuario.contenido) ||
      (ultimoHito && `${ultimoHito.titulo || 'Actuación'} — ${ultimoHito.resumenHechosYDecisiones || ''}`) ||
      '',
    totalTurnos,
    fecha,
  });
}

/**
 * Persiste un turno completo: bitácora `.md` (append), resumen vivo, referencias
 * en la sesión de chat y en el expediente. Todo el trabajo de disco es tolerante
 * a fallos: nunca debe romper la respuesta al abogado.
 */
async function registrarTurnoMemoria({
  expediente,
  estudioId,
  usuarioId = null,
  usuarioNombre = 'Abogado',
  sesion = null,
  pregunta = '',
  respuesta = '',
  fuenteRespuesta = '',
  fecha = new Date(),
} = {}) {
  if (!expediente || !estudioId) return null;
  const expedienteId = expediente._id;

  try {
    const rutas = anexarTurnoHistorial({
      estudioId,
      expedienteId,
      pregunta,
      respuesta,
      usuarioNombre,
      fuenteRespuesta,
      fecha,
    });

    const totalTurnos = Number(sesion?.totalTurnos || 0) + 1;
    const tituloPunto = String(pregunta || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    const tocaConsolidar = totalTurnos % TURNOS_PARA_RESUMEN_CONSOLIDADO === 0;

    if (tocaConsolidar) {
      const mensajes = Array.isArray(sesion?.mensajes) ? sesion.mensajes : [];
      const resumen = construirResumenDesdeCausa({ expediente, estudioId, mensajes, totalTurnos, fecha });
      guardarMemoriaExpediente({ estudioId, expedienteId, contenido: resumen });
    } else {
      actualizarUltimoPuntoTratado({ estudioId, expedienteId, ultimoPunto: tituloPunto, fecha });
    }

    const resumenVigente = leerMemoriaExpediente({ estudioId, expedienteId });

    if (sesion && typeof sesion.save === 'function') {
      sesion.totalTurnos = totalTurnos;
      sesion.ultimaActividad = fecha;
      sesion.rutaMemoriaMd = rutas.rutaRelativaMemoria;
      sesion.rutaHistorialMd = rutas.rutaRelativaHistorial;
      sesion.resumenMemoriaMd = resumenVigente.slice(0, 8000);
      await sesion.save().catch((error) => console.warn('[LexPY] No se pudo actualizar la sesión con la memoria:', error.message));
    }

    if (Expediente && typeof Expediente.updateOne === 'function') {
      await Expediente.updateOne(
        { _id: expedienteId },
        {
          $set: {
            'memoriaIA.rutaMemoriaMd': rutas.rutaRelativaMemoria,
            'memoriaIA.rutaHistorialMd': rutas.rutaRelativaHistorial,
            'memoriaIA.resumenMd': resumenVigente.slice(0, 8000),
            'memoriaIA.ultimaActividad': fecha,
            'memoriaIA.actualizadaEn': fecha,
          },
          $inc: { 'memoriaIA.totalTurnos': 1 },
        }
      ).catch((error) => console.warn('[LexPY] No se pudo registrar la memoria en el expediente:', error.message));
    }

    return { rutas, totalTurnos, resumenVigente, consolidado: tocaConsolidar };
  } catch (error) {
    console.warn('[LexPY] Error escribiendo la memoria persistente del expediente:', error.message);
    return null;
  }
}

// GET /api/lexpy/sesion?expedienteId=<id>
// Devuelve la ventana de mensajes recientes + la memoria viva para reanudar el chat.
const obtenerSesionMemoria = asyncHandler(async (req, res) => {
  const expedienteId = req.query.expedienteId || req.query.expediente || '';

  if (!expedienteId || expedienteId === 'sin_vincular' || expedienteId === 'null') {
    const sesionGeneral = await SesionChat.findOne({
      usuario: req.usuario._id,
      $or: [{ expediente: null }, { expediente: { $exists: false } }],
    })
      .sort({ updatedAt: -1 })
      .lean();

    return res.json({
      success: true,
      data: {
        modo: 'general',
        expedienteId: null,
        sesionId: sesionGeneral?._id ? String(sesionGeneral._id) : null,
        caratula: '',
        mensajes: normalizarMensajesRecientes(sesionGeneral?.mensajes, 12),
        memoriaMd: sesionGeneral?.resumenMemoriaMd || '',
        ultimaActividad: sesionGeneral?.ultimaActividad || sesionGeneral?.updatedAt || null,
        totalTurnos: Number(sesionGeneral?.totalTurnos) || 0,
        tieneMemoria: Boolean(sesionGeneral?.resumenMemoriaMd),
        tieneHistorial: false,
        descargas: null,
      },
    });
  }

  const { expediente, estudioId } = await prepararContextoExpediente(expedienteId, req.usuario);
  const memoriaMd = leerMemoriaExpediente({ estudioId, expedienteId: expediente._id });
  const sesion = await SesionChat.findOne({ usuario: req.usuario._id, expediente: expediente._id })
    .sort({ updatedAt: -1 })
    .lean();

  res.json({
    success: true,
    data: {
      modo: 'expediente',
      expedienteId: String(expediente._id),
      sesionId: sesion?._id ? String(sesion._id) : null,
      caratula: expediente.caratula || '',
      mensajes: normalizarMensajesRecientes(sesion?.mensajes, 12),
      memoriaMd,
      ultimaActividad:
        expediente.memoriaIA?.ultimaActividad || sesion?.ultimaActividad || sesion?.updatedAt || null,
      totalTurnos: Number(expediente.memoriaIA?.totalTurnos ?? sesion?.totalTurnos ?? 0),
      tieneMemoria: Boolean(memoriaMd),
      tieneHistorial: existeHistorialExpediente({ estudioId, expedienteId: expediente._id }),
      descargas: {
        memoria: `/api/lexpy/memoria/${expediente._id}/descargar?tipo=memoria`,
        historial: `/api/lexpy/memoria/${expediente._id}/descargar?tipo=historial`,
      },
    },
  });
});

// POST /api/lexpy/sesion/nueva  { expedienteId?, reiniciarMemoria? }
// Archiva la conversación actual y limpia la vista. La memoria sólo se borra si
// se pide explícitamente y el usuario es titular de la causa o administrador.
const nuevaSesionMemoria = asyncHandler(async (req, res) => {
  const { expedienteId, reiniciarMemoria } = req.body || {};
  const reiniciar = reiniciarMemoria === true || reiniciarMemoria === 'true';

  if (!expedienteId || expedienteId === 'sin_vincular' || expedienteId === 'null') {
    await SesionChat.updateMany(
      {
        usuario: req.usuario._id,
        $or: [{ expediente: null }, { expediente: { $exists: false } }],
      },
      { $set: { archivadaEn: new Date() } }
    ).catch(() => {});
    return res.json({ success: true, data: { archivada: true, reiniciada: false, expedienteId: null } });
  }

  const { expediente, estudioId } = await prepararContextoExpediente(expedienteId, req.usuario, {
    soloTitular: reiniciar,
  });

  marcarNuevaSesionHistorial({
    estudioId,
    expedienteId: expediente._id,
    usuarioNombre: req.usuario.nombre || req.usuario.nombreCompleto || 'Abogado',
  });

  await SesionChat.updateMany(
    { usuario: req.usuario._id, expediente: expediente._id },
    { $set: { archivadaEn: new Date() } }
  ).catch(() => {});

  if (reiniciar) {
    reiniciarMemoriaExpediente({ estudioId, expedienteId: expediente._id, expediente });
    await Expediente.updateOne(
      { _id: expediente._id },
      {
        $set: {
          'memoriaIA.resumenMd': '',
          'memoriaIA.totalTurnos': 0,
          'memoriaIA.actualizadaEn': new Date(),
        },
      }
    ).catch(() => {});
  }

  res.json({
    success: true,
    data: {
      archivada: true,
      reiniciada: reiniciar,
      expedienteId: String(expediente._id),
    },
  });
});

// GET /api/lexpy/memoria/:expedienteId/descargar?tipo=memoria|historial
// Descarga autenticada: el volumen persistente nunca se expone como estático.
const descargarMemoriaExpediente = asyncHandler(async (req, res) => {
  const tipo = String(req.query.tipo || 'memoria').toLowerCase();
  if (!TIPOS_DESCARGA.has(tipo)) {
    throw new ApiError(400, 'Tipo de archivo inválido. Use tipo=memoria o tipo=historial.');
  }

  const { expediente, estudioId, rutas } = await prepararContextoExpediente(req.params.expedienteId, req.usuario);
  const ruta = tipo === 'historial' ? rutas.historialMd : rutas.memoriaMd;

  if (!fs.existsSync(ruta)) {
    throw new ApiError(
      404,
      tipo === 'historial'
        ? 'Este expediente todavía no tiene bitácora de chat.'
        : 'Este expediente todavía no tiene memoria de Techapyrã IA.'
    );
  }

  const contenido = tipo === 'historial'
    ? leerHistorialExpediente({ estudioId, expedienteId: expediente._id })
    : leerMemoriaExpediente({ estudioId, expedienteId: expediente._id });

  const descarga = nombreArchivoDescarga(expediente, tipo);
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${descarga}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(contenido);
});

// POST /api/lexpy/memoria/:expedienteId/resumen
// Refresca el resumen consolidado sin consumir tokens de IA.
const actualizarResumenMemoria = asyncHandler(async (req, res) => {
  const { expediente, estudioId } = await prepararContextoExpediente(req.params.expedienteId, req.usuario);
  const sesion = await SesionChat.findOne({ usuario: req.usuario._id, expediente: expediente._id })
    .sort({ updatedAt: -1 })
    .lean();

  const totalTurnos = Number(expediente.memoriaIA?.totalTurnos ?? sesion?.totalTurnos ?? 0);
  const resumen = construirResumenDesdeCausa({
    expediente,
    estudioId,
    mensajes: Array.isArray(sesion?.mensajes) ? sesion.mensajes : [],
    totalTurnos,
  });

  const rutas = guardarMemoriaExpediente({ estudioId, expedienteId: expediente._id, contenido: resumen });

  await Expediente.updateOne(
    { _id: expediente._id },
    {
      $set: {
        'memoriaIA.rutaMemoriaMd': rutas.rutaRelativaMemoria,
        'memoriaIA.rutaHistorialMd': rutas.rutaRelativaHistorial,
        'memoriaIA.resumenMd': resumen.slice(0, 8000),
        'memoriaIA.actualizadaEn': new Date(),
      },
    }
  ).catch((error) => console.warn('[LexPY] No se pudo refrescar el resumen en el expediente:', error.message));

  res.json({
    success: true,
    data: {
      expedienteId: String(expediente._id),
      memoriaMd: resumen,
      actualizadaEn: new Date().toISOString(),
      totalTurnos,
    },
  });
});

module.exports = {
  TIPOS_DESCARGA,
  validarAislamientoEstudio,
  resolverEstudioId,
  nombreArchivoDescarga,
  prepararContextoExpediente,
  construirResumenDesdeCausa,
  registrarTurnoMemoria,
  obtenerSesionMemoria,
  nuevaSesionMemoria,
  descargarMemoriaExpediente,
  actualizarResumenMemoria,
};
