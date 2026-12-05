/**
 * editor.routes.js
 * Rutas de la API para el Editor Judicial Forense (SysJuridico)
 * - POST /api/v1/editor/export-docx: Genera archivo .docx nativo
 * - POST /api/v1/editor/razonamiento: Genera respuesta Split-Brain
 * - POST /api/v1/editor/analizar-pdf: Analiza PDF de expediente con Gemini 2.5 Pro
 */

const express = require('express');
const router = express.Router();
const editorService = require('../services/editorService');
const Usuario = require('../models/Usuario');
const { protect } = require('../middleware/auth');
const { obtenerExpedienteAutorizado } = require('../services/accessControlService');
const { verificarDisponibilidadTokens } = require('../services/tokenAccountingService');
const { buscarReferenciasJurisprudenciales } = require('../services/jurisprudenciaService');

/**
 * Detecta si la petición exige respaldo jurisprudencial.
 * Heurística explícita y auditable: no simula razonamiento del modelo.
 */
function requiereRespaldoJurisprudencial({ accion = '', instruccion = '', texto = '' }) {
  const contenido = `${accion} ${instruccion} ${texto}`.toLowerCase();
  const senales = [
    'fundament', 'jurisprudenc', 'precedente', 'criterio de la corte', 'corte suprema',
    'acuerdo y sentencia', 'doctrina', 'casación', 'recurso', 'excepci', 'prescripci',
    'caducidad', 'nulidad', 'inconstitucional', 'amparo', 'contradicci',
  ];
  return senales.some((senal) => contenido.includes(senal));
}

// Exportación nativa a .docx (requiere autenticación)
router.post('/export-docx', protect, async (req, res, next) => {
  try {
    const { titulo, html, caratula } = req.body;
    if (!html || typeof html !== 'string') {
      return res.status(400).json({ error: 'Contenido HTML requerido para exportar a .docx' });
    }
    if (html.length > 2 * 1024 * 1024) {
      return res.status(413).json({ error: 'El documento excede el límite permitido para exportación.' });
    }

    const bufferDocx = await editorService.generarDocxForense({
      titulo: titulo || 'Escrito_Judicial',
      html,
      caratula,
    });

    const nombreArchivo = (titulo || 'Escrito_Judicial')
      .trim()
      .replace(/[^a-zA-Z0-9_\-]/g, '_') + '.docx';

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`);
    res.send(bufferDocx);
  } catch (err) {
    next(err);
  }
});

// Razonamiento dividido (Split-Brain)
router.post('/razonamiento', protect, async (req, res, next) => {
  try {
    const { instruccion, expedienteId, textoCompleto, textoSeleccionado, accion } = req.body;
    if (!instruccion && !textoCompleto && !textoSeleccionado) {
      return res.status(400).json({ ok: false, error: 'Instrucción o texto requerido para procesar con IA.' });
    }

    const usuario = req.usuario;
    const checkTokens = await verificarDisponibilidadTokens({
      usuarioId: usuario._id,
      rol: usuario.rol || 'abogado',
      tokensEstimados: 1500,
    });
    if (!checkTokens.permitido) {
      return res.status(checkTokens.status || 429).json({
        ok: false,
        success: false,
        codigo: checkTokens.codigo,
        error: checkTokens.mensaje,
      });
    }

    let contextoCausa = {};
    if (expedienteId && expedienteId !== 'sin_vincular' && expedienteId !== 'null' && String(expedienteId).trim() !== '') {
      const exp = await obtenerExpedienteAutorizado(expedienteId, usuario);
      contextoCausa = {
        caratula: exp.caratula,
        numero: exp.numero,
        ano: exp.ano,
        juzgado: exp.juzgado,
        turno: exp.turno,
        juezNombre: exp.juezNombre,
        juezGenero: exp.juezGenero,
      };
    }

    // Datos del abogado en sesión (omitiendo matrículas placeholder de prueba)
    const rawMatricula = usuario?.matriculaCSJ || '';
    const limpiaMatricula = String(rawMatricula).replace(/[\s\.\-_]/g, '').trim();
    const esPlaceholder = !limpiaMatricula ||
      /^(9{3,}|0+|12345+|1234)$/i.test(limpiaMatricula) ||
      /^(test|demo|placeholder|ficticia|ninguna|null|undefined)$/i.test(limpiaMatricula);

    const usuarioForense = {
      id: usuario?._id || usuario?.id,
      nombreCompleto: usuario?.nombreCompleto || usuario?.nombre,
      matriculaCSJ: esPlaceholder ? '' : String(rawMatricula).trim(),
      cedula: usuario?.cedula,
    };

    const resultado = await editorService.generarRazonamientoSplitBrain({
      instruccion: instruccion || '',
      accion: accion || 'redactar',
      textoExistente: textoCompleto || '',
      textoSeleccionado: textoSeleccionado || '',
      contextoCausa,
      usuarioForense,
      usuarioId: usuario?._id || usuario?.id,
      estudioId: usuario?.estudioId || null,
      rol: usuario?.rol || 'abogado',
    });

    // Investigación jurisprudencial (solo lectura del acervo y catálogo existentes).
    // Nunca se adjunta una resolución que no exista en una fuente registrada.
    let referenciasJurisprudenciales = [];
    let fuentesJurisprudencia = [];
    let avisosJurisprudencia = [];
    try {
      const busqueda = await buscarReferenciasJurisprudenciales({
        consulta: instruccion || textoSeleccionado || textoCompleto || '',
        usuarioId: usuario?._id || usuario?.id || null,
        estudioId: usuario?.estudioId || null,
        rol: usuario?.rol || 'abogado',
        limite: 4,
      });
      referenciasJurisprudenciales = busqueda.referencias;
      fuentesJurisprudencia = busqueda.fuentesConsultadas;
      avisosJurisprudencia = busqueda.avisos;
    } catch (error) {
      avisosJurisprudencia = [`No fue posible consultar el acervo jurisprudencial: ${error.message}`];
    }

    res.json({
      ok: true,
      success: true,
      datos: {
        ...resultado,
        investigacionJurisprudencial: {
          requerida: requiereRespaldoJurisprudencial({
            accion: accion || 'redactar',
            instruccion: instruccion || '',
            texto: `${textoCompleto || ''} ${textoSeleccionado || ''}`,
          }),
          referencias: referenciasJurisprudenciales,
          fuentesConsultadas: fuentesJurisprudencia,
          avisos: avisosJurisprudencia,
          nota:
            'Las referencias provienen del acervo y del catálogo interno. Ninguna se inserta automáticamente en el escrito ni se presume verificada.',
        },
      },
    });
  } catch (err) {
    if (err.statusCode) return next(err);
    console.error('[editor.routes] Error en /razonamiento:', err.message);
    res.status(502).json({
      ok: false,
      success: false,
      error: err.message || 'Error al procesar el razonamiento con IA.',
    });
  }
});

// Análisis multimodal de PDF de expediente
router.post('/analizar-pdf', protect, async (req, res, next) => {
  try {
    const { textoExtraido, expedienteId, bufferBase64, nombreArchivo } = req.body;

    if (expedienteId && expedienteId !== 'sin_vincular' && expedienteId !== 'null') {
      await obtenerExpedienteAutorizado(expedienteId, req.usuario);
    }

    const checkTokens = await verificarDisponibilidadTokens({
      usuarioId: req.usuario._id,
      rol: req.usuario.rol || 'abogado',
      tokensEstimados: 1500,
    });
    if (!checkTokens.permitido) {
      return res.status(checkTokens.status || 429).json({
        success: false,
        codigo: checkTokens.codigo,
        message: checkTokens.mensaje,
      });
    }

    let textoAnalizar = textoExtraido || '';
    if (!textoAnalizar && bufferBase64) {
      const { extraerTextoDeBuffer } = require('../services/documentProcessorService');
      const buffer = Buffer.from(String(bufferBase64), 'base64');
      if (buffer.length > 12 * 1024 * 1024) {
        return res.status(400).json({ success: false, message: 'El archivo excede el máximo permitido de 12 MB.' });
      }
      const ext = await extraerTextoDeBuffer({
        buffer,
        tipo: 'application/pdf',
        nombre: nombreArchivo || 'documento.pdf',
      });
      textoAnalizar = ext.texto || '';
    }

    if (!textoAnalizar || !textoAnalizar.trim()) {
      return res.status(400).json({ success: false, message: 'Se requiere textoExtraido o bufferBase64 para analizar.' });
    }

    const resultado = await editorService.analizarExpedientePDF({
      textoExtraido: textoAnalizar,
      usuarioId: req.usuario._id,
      rol: req.usuario.rol || 'abogado',
    });

    res.json({
      success: true,
      datos: resultado,
    });
  } catch (err) {
    next(err);
  }
});

// Guardado y versionado automático de escritos en MongoDB y Expedientes
router.post('/guardar', protect, async (req, res, next) => {
  try {
    const { borradorId, expedienteId, titulo, contenidoHtml, contenidoTexto } = req.body;
    const BorradorEditor = require('../models/BorradorEditor');
    const DocumentoExpediente = require('../models/DocumentoExpediente');
    const { actualizarRespaldoMdExpediente } = require('../services/memoriaRouterService');

    let expAutorizado = null;
    if (expedienteId && expedienteId !== 'sin_vincular' && expedienteId !== 'null') {
      expAutorizado = await obtenerExpedienteAutorizado(expedienteId, req.usuario);
    }

    let borrador = null;
    if (borradorId) {
      borrador = await BorradorEditor.findOne({ _id: borradorId, usuario: req.usuario._id });
    }

    const tituloFinal = (titulo || 'Escrito Judicial').trim();
    const textoLimpio = contenidoTexto || (contenidoHtml ? contenidoHtml.replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim() : '');

    if (borrador) {
      // Guardar versión anterior en historial
      borrador.versiones.push({
        version: borrador.versionActual,
        fecha: new Date(),
        titulo: borrador.titulo,
        contenidoHtml: borrador.contenidoHtml,
        contenidoTexto: borrador.contenidoTexto,
        autor: req.usuario._id,
        autorNombre: req.usuario.nombre || req.usuario.nombreCompleto || 'Abogado',
      });
      borrador.versionActual += 1;
      borrador.titulo = tituloFinal;
      borrador.contenidoHtml = contenidoHtml || '';
      borrador.contenidoTexto = textoLimpio;
      if (expAutorizado) borrador.expediente = expAutorizado._id;
      await borrador.save();
    } else {
      borrador = await BorradorEditor.create({
        usuario: req.usuario._id,
        expediente: expAutorizado ? expAutorizado._id : null,
        titulo: tituloFinal,
        contenidoHtml: contenidoHtml || '',
        contenidoTexto: textoLimpio,
        versionActual: 1,
        versiones: [],
      });
    }

    // Si está vinculado a un expediente autorizado, registrar en DocumentoExpediente y cronología de la causa
    let documentoExpedienteId = null;
    if (expAutorizado) {
      const exp = expAutorizado;
      if (exp) {
        const bufferHtml = Buffer.from(contenidoHtml || '', 'utf8');
        const nombreArchivo = `${tituloFinal.replace(/[^a-zA-Z0-9_\-\s]/g, '')}_v${borrador.versionActual}.html`;

        let docExp = null;
        if (borrador.documentoExpediente) {
          docExp = await DocumentoExpediente.findById(borrador.documentoExpediente);
        }

        if (docExp) {
          docExp.versiones.push({
            version: docExp.version,
            fecha: new Date(),
            autor: req.usuario._id,
            autorNombre: req.usuario.nombre || req.usuario.nombreCompleto || 'Abogado',
            texto: docExp.textoExtraido,
            titulo: docExp.nombre,
          });
          docExp.version += 1;
          docExp.nombre = nombreArchivo;
          docExp.datos = bufferHtml;
          docExp.tamano = bufferHtml.length;
          docExp.textoExtraido = textoLimpio;
          docExp.textoExtraidoAt = new Date();
          await docExp.save();
        } else {
          docExp = await DocumentoExpediente.create({
            expediente: exp._id,
            nombre: nombreArchivo,
            tipo: 'text/html',
            tamano: bufferHtml.length,
            datos: bufferHtml,
            subidoPor: req.usuario._id,
            textoExtraido: textoLimpio,
            textoExtraidoAt: new Date(),
            resumenIA: `Escrito judicial: ${tituloFinal} (v${borrador.versionActual})`,
            esEscaneado: false,
            esEscritoEditor: true,
            version: borrador.versionActual,
            paginas: 1,
          });
          borrador.documentoExpediente = docExp._id;
          await borrador.save();
        }

        documentoExpedienteId = docExp._id;

        // Registrar hito en cronología / memoria persistente
        exp.memoriaPersistente.push({
          fecha: new Date(),
          tipo: 'ESCRITO_EDITOR',
          titulo: `${tituloFinal} (v${borrador.versionActual})`,
          resumenHechosYDecisiones: `Escrito redactado desde el Editor Forense (v${borrador.versionActual}): ${textoLimpio.slice(0, 300)}...`,
          plazosDetectados: [],
          archivosAsociados: [nombreArchivo],
          documentoId: docExp._id,
          autor: req.usuario._id,
          autorNombre: req.usuario.nombre || req.usuario.nombreCompleto || 'Abogado',
        });

        exp.ultimaActuacionTexto = `Escrito: ${tituloFinal} (v${borrador.versionActual})`;
        await exp.save();
        await actualizarRespaldoMdExpediente(exp);
      }
    }

    res.json({
      success: true,
      data: {
        borradorId: borrador._id,
        versionActual: borrador.versionActual,
        titulo: borrador.titulo,
        expedienteId: borrador.expediente,
        documentoExpedienteId,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Listado de borradores del usuario
router.get('/borradores', protect, async (req, res, next) => {
  try {
    const BorradorEditor = require('../models/BorradorEditor');
    const filtro = { usuario: req.usuario._id };
    if (req.query.expedienteId) {
      filtro.expediente = req.query.expedienteId;
    }
    const borradores = await BorradorEditor.find(filtro)
      .populate('expediente', 'caratula numero ano juzgado fuero')
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ success: true, data: borradores });
  } catch (err) {
    next(err);
  }
});

// Obtener un borrador específico
router.get('/borradores/:id', protect, async (req, res, next) => {
  try {
    const BorradorEditor = require('../models/BorradorEditor');
    const borrador = await BorradorEditor.findOne({ _id: req.params.id, usuario: req.usuario._id })
      .populate('expediente', 'caratula numero ano juzgado fuero');
    if (!borrador) return res.status(404).json({ success: false, error: 'Borrador no encontrado' });
    res.json({ success: true, data: borrador });
  } catch (err) {
    next(err);
  }
});

// Restaurar versión específica de un borrador
router.post('/borradores/:id/restaurar/:versionNum', protect, async (req, res, next) => {
  try {
    const BorradorEditor = require('../models/BorradorEditor');
    const versionNum = parseInt(req.params.versionNum, 10);
    const borrador = await BorradorEditor.findOne({ _id: req.params.id, usuario: req.usuario._id });
    if (!borrador) return res.status(404).json({ success: false, error: 'Borrador no encontrado' });

    const verDeseada = borrador.versiones.find((v) => v.version === versionNum);
    if (!verDeseada) return res.status(404).json({ success: false, error: 'Versión no encontrada en el historial' });

    // Guardar versión actual antes de restaurar
    borrador.versiones.push({
      version: borrador.versionActual,
      fecha: new Date(),
      titulo: borrador.titulo,
      contenidoHtml: borrador.contenidoHtml,
      contenidoTexto: borrador.contenidoTexto,
      autor: req.usuario._id,
      autorNombre: req.usuario.nombre || req.usuario.nombreCompleto || 'Abogado',
    });

    borrador.versionActual += 1;
    borrador.contenidoHtml = verDeseada.contenidoHtml;
    borrador.contenidoTexto = verDeseada.contenidoTexto;
    if (verDeseada.titulo) borrador.titulo = verDeseada.titulo;
    await borrador.save();

    res.json({
      success: true,
      data: {
        borradorId: borrador._id,
        versionActual: borrador.versionActual,
        titulo: borrador.titulo,
        contenidoHtml: borrador.contenidoHtml,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
