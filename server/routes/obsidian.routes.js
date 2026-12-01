const express = require('express');
const crypto = require('crypto');
const { protect } = require('../middleware/auth');
const { procesarConsultaLexPY } = require('../services/lexpyService');
const { destilarYGuardarMemoria, obtenerRedDeConocimiento, obtenerNormaPorId, buscarNormas } = require('../services/agentMemoryService');

const router = express.Router();

/**
 * Comparación en tiempo constante para evitar timing attacks en OBSIDIAN_API_KEY.
 */
function compararClaveSegura(recibida, esperada) {
  const a = Buffer.from(String(recibida || ''), 'utf8');
  const b = Buffer.from(String(esperada || ''), 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Segunda barrera opcional para integraciones Obsidian:
 * Si OBSIDIAN_API_KEY está configurada en entorno, exige su envío vía header
 * `x-obsidian-api-key` o `x-api-key`, adicionalmente al JWT verificado por `protect`.
 */
function verificarObsidianApiKey(req, res, next) {
  const claveConfigurada = (process.env.OBSIDIAN_API_KEY || '').trim();
  if (!claveConfigurada) {
    return next();
  }

  const claveHeader = req.headers['x-obsidian-api-key'] || req.headers['x-api-key'] || '';
  if (!compararClaveSegura(claveHeader, claveConfigurada)) {
    console.warn(
      `[SEGURIDAD Obsidian] Intento de acceso no autorizado (API Key ausente o inválida) | usuario=${req.usuario?._id || 'desconocido'} | ip=${req.ip || 'unknown'} | ruta=${req.originalUrl}`
    );
    return res.status(403).json({
      success: false,
      error: { message: 'Acceso denegado: clave de integración Obsidian inválida o ausente.' },
    });
  }

  return next();
}

// Exigir JWT válido en TODAS las rutas (sin fallback anónimo a admin) + segunda barrera si OBSIDIAN_API_KEY está activa
router.use((req, res, next) => {
  protect(req, res, (err) => {
    if (err) {
      console.warn(
        `[SEGURIDAD Obsidian] Intento sin autenticación válida | ip=${req.ip || 'unknown'} | ruta=${req.originalUrl}`
      );
      return next(err);
    }
    return verificarObsidianApiKey(req, res, next);
  });
});

/**
 * GET /api/v1/models (Compatible con OpenAI)
 */
router.get('/models', (req, res) => {
  res.json({
    object: 'list',
    data: [
      { id: 'deepseek-chat', object: 'model', created: 1731190000, owned_by: 'sysjuridico-lexpy' },
      { id: 'deepseek-reasoner', object: 'model', created: 1731190000, owned_by: 'sysjuridico-lexpy' },
      { id: 'lexpy-paraguay', object: 'model', created: 1731190000, owned_by: 'sysjuridico-lexpy' },
    ],
  });
});

/**
 * POST /api/v1/chat/completions (Compatible con OpenAI)
 * Respeta el rol y cuotas del usuario autenticado; nunca asume privilegios de admin.
 */
router.post('/chat/completions', async (req, res) => {
  try {
    const { messages, model = 'deepseek-chat' } = req.body;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: { message: 'El array de messages es requerido.' } });
    }

    const ultimoMensaje = [...messages].reverse().find((m) => m.role === 'user');
    const pregunta = ultimoMensaje ? ultimoMensaje.content : messages[messages.length - 1].content;

    const resultado = await procesarConsultaLexPY({
      pregunta,
      usuarioId: req.usuario._id,
      usuarioRol: req.usuario.rol || 'abogado',
    });

    if (resultado.bloqueado) {
      return res.status(resultado.status || 429).json({
        error: { message: resultado.respuesta, code: resultado.codigo || 'LIMITE_EXCEDIDO' },
      });
    }

    const { respuesta, fuente } = resultado;

    destilarYGuardarMemoria({
      usuarioId: req.usuario._id,
      pregunta,
      respuesta,
    }).catch((e) => console.warn('[ObsidianAPI] Error memoria:', e.message));

    const promptTokens = Math.round(String(pregunta || '').length / 4);
    const completionTokens = Math.round((respuesta || '').length / 4);

    res.json({
      id: `chatcmpl-lexpy-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: respuesta || 'Sin respuesta generada.',
          },
          finish_reason: 'stop',
        },
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens,
      },
      sysjuridico_meta: {
        fuente,
      },
    });
  } catch (error) {
    console.error('[ObsidianAPI] Error en /chat/completions:', error.message);
    res.status(500).json({
      error: {
        message: 'Error interno procesando consulta en LexPY.',
        type: 'server_error',
      },
    });
  }
});

/**
 * GET /api/v1/grafo
 * Devuelve la red de conocimiento del usuario autenticado.
 */
router.get('/grafo', async (req, res) => {
  try {
    const red = await obtenerRedDeConocimiento(req.usuario._id);
    res.json({ success: true, data: red });
  } catch (error) {
    console.error('[ObsidianAPI] Error en /grafo:', error.message);
    res.status(500).json({ success: false, message: 'Error construyendo la red de conocimiento.' });
  }
});

/**
 * GET /api/v1/norma/:id
 */
router.get('/norma/:id', async (req, res) => {
  try {
    const norma = await obtenerNormaPorId(req.params.id);
    if (!norma) {
      return res.status(404).json({ success: false, message: 'Norma no encontrada en la biblioteca legal.' });
    }
    res.json({ success: true, data: norma });
  } catch (error) {
    console.error('[ObsidianAPI] Error en /norma/:id:', error.message);
    res.status(500).json({ success: false, message: 'Error recuperando la norma legal.' });
  }
});

/**
 * GET /api/v1/buscar-norma?q=...
 */
router.get('/buscar-norma', async (req, res) => {
  try {
    const { q = '' } = req.query;
    const resultados = await buscarNormas(q);
    res.json({ success: true, data: resultados });
  } catch (error) {
    console.error('[ObsidianAPI] Error en /buscar-norma:', error.message);
    res.status(500).json({ success: false, message: 'Error buscando normas.' });
  }
});

module.exports = router;
