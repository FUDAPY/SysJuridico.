const axios = require('axios');
const { GoogleGenAI } = require('@google/genai');
const { registrarConsumoTokens } = require('./tokenAccountingService');
const aiModelRouter = require('./aiModelRouterService');
const ApiError = require('../utils/ApiError');

const ERRORES_TRANSITORIOS_AI = new Set([429, 502, 503, 504]);

// Algunos modelos del enrutador (p. ej. Nemotron o variantes «thinking») devuelven
// su cadena de pensamiento dentro del mismo mensaje. Ese texto jamás debe llegar a
// un escrito judicial, pero tampoco se puede recortar a ciegas: se elimina solo
// cuando el bloque está delimitado de forma explícita o cuando existe un separador
// declarado de respuesta final y el remanente sigue siendo sustancial.
// Si no hay certeza, se devuelve el texto original íntegro y nunca una cadena vacía.
const BLOQUES_RAZONAMIENTO = [
  /<thinking>[\s\S]*?<\/thinking>/gi,
  /<\|thinking\|>[\s\S]*?<\/\|thinking\|>/gi,
  /<reasoning>[\s\S]*?<\/reasoning>/gi,
  /\[THINKING\][\s\S]*?\[\/THINKING\]/gi,
  /```thinking[\s\S]*?```/gi,
];
const SEPARADOR_RESPUESTA = /(?:^|\n)[ \t]*(?:\*\*(?:answer|final answer|respuesta(?: final)?)\*\*|#{1,6}[ \t]*(?:answer|respuesta(?: final)?)|(?:final )?answer[ \t]*:|respuesta(?: final)?[ \t]*:)[ \t]*\n/i;
const MARCADOR_PENSAMIENTO = /(here'?s a thinking process|thinking process|chain of thought|cadena de pensamiento|let me think|vamos a razonar|we need to)/i;

function limpiarCadenaDePensamiento(texto) {
  if (typeof texto !== 'string' || !texto.trim()) return texto;

  let limpio = texto;
  for (const patron of BLOQUES_RAZONAMIENTO) limpio = limpio.replace(patron, '');
  limpio = limpio.replace(/\n{3,}/g, '\n\n').trim();

  const separador = limpio.match(SEPARADOR_RESPUESTA);
  if (separador) {
    const encabezado = limpio.slice(0, separador.index + separador[0].length);
    const remanente = limpio.slice(separador.index + separador[0].length).trim();
    if (MARCADOR_PENSAMIENTO.test(encabezado) && remanente.length >= 120) {
      limpio = remanente;
    }
  }

  return limpio.trim() ? limpio : texto;
}

async function consultarFreeLlmApi({ messages, temperatura, maxTokens, tarea }) {
  const chain = await aiModelRouter.getModelChain(tarea);
  if (!chain.length) throw new Error('No hay modelos permitidos disponibles para esta tarea.');

  const timeout = Number(process.env.FREELLMAPI_TIMEOUT_MS || process.env.FREELMMAPI_TIMEOUT_MS) || 60_000;
  const endpoint = process.env.FREELMMAPI_CHAT_COMPLETIONS_URL ||
    aiModelRouter.endpointFor(aiModelRouter.getBaseUrl(), 'chat/completions');

  for (const candidate of chain) {
    if (aiModelRouter.isCoolingDown(candidate.id)) continue;
    const startedAt = Date.now();
    try {
      const payload = {
        model: candidate.id,
        messages,
        temperature: typeof temperatura === 'number' ? temperatura : 0.2,
      };
      if (Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0) {
        payload.max_tokens = Number(maxTokens);
      }

      const response = await axios.post(endpoint, payload, {
        headers: aiModelRouter.getHeaders(),
        timeout,
      });
      const text = limpiarCadenaDePensamiento(response.data?.choices?.[0]?.message?.content || null);
      if (!text) {
        const error = new Error('Empty model response');
        error.code = 'EMPTY_MODEL_RESPONSE';
        error.response = { status: 502 };
        throw error;
      }
      const usage = response.data?.usage || {};
      const promptText = messages.map((message) => message.content || '').join('\n');
      const latencyMs = Date.now() - startedAt;
      // FreeLLMAPI/OpenAI-compatible no siempre informa consumo real: si falta, se
      // estima por longitud para la cuota interna y se marca `estimado` para que la
      // interfaz muestre «No disponible» en lugar de una cifra inventada.
      const usageReal = Number.isFinite(Number(usage.total_tokens)) && Number(usage.total_tokens) > 0;
      const result = {
        text,
        model: candidate.id,
        latencyMs,
        usage: {
          promptTokens: usage.prompt_tokens || Math.ceil(promptText.length / 4),
          completionTokens: usage.completion_tokens || Math.ceil(text.length / 4),
          totalTokens: usage.total_tokens || Math.ceil(promptText.length / 4) + Math.ceil(text.length / 4),
          estimado: !usageReal,
        },
      };
      console.info(JSON.stringify({
        event: 'ai_model_request_succeeded',
        task: tarea,
        model: result.model,
        latencyMs,
        promptTokens: result.usage.promptTokens,
        completionTokens: result.usage.completionTokens,
      }));
      return result;
    } catch (error) {
      const status = error.response?.status;
      const timedOut = ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code);
      if (!ERRORES_TRANSITORIOS_AI.has(status) && !timedOut) throw error;
      aiModelRouter.markCooldown(candidate);
      console.warn(JSON.stringify({
        event: 'ai_model_request_fallback',
        task: tarea,
        model: candidate.id,
        status: status || null,
        code: error.code || null,
        cooldownMs: aiModelRouter.getCooldownMs(candidate),
      }));
    }
  }
  throw new Error('Los modelos configurados están temporalmente indisponibles.');
}

/**
 * Cliente para el motor de Inteligencia Artificial de SysJurídico.
 * Inferencia principal: FreeLLMAPI (OpenAI-compatible) y Gemini 2.5 Pro (@google/genai).
 * Contabiliza tokens reales de prompt y completion para respetar el techo mensual (< 10B).
 */
async function generarRespuestaIA({
  prompt,
  contexto,
  system,
  activarGrounding = false,
  retornarDetalle = false,
  usuarioId = null,
  rol = 'abogado',
  temperatura = 0.2,
  maxTokens = null,
  tarea = 'CHAT',
}) {
  const envProvider = (process.env.LEXPY_AI_PROVIDER || '').toLowerCase().trim();
  const rawBaseUrl =
    process.env.FREELLMAPI_BASE_URL ||
    process.env.FREELMMAPI_BASE_URL ||
    process.env.LEXPY_AI_BASE_URL;
  const freeLlmApiKey =
    process.env.FREELLMAPI_API_KEY ||
    process.env.FREELMMAPI_API_KEY ||
    process.env.LEXPY_AI_API_KEY ||
    '';
  const freeLlmModel =
    process.env.FREELLMAPI_MODEL ||
    process.env.FREELMMAPI_MODEL ||
    process.env.LEXPY_AI_MODEL ||
    'auto';
  const geminiKey = process.env.GEMINI_API_KEY;

  let proveedor = envProvider;
  if (!proveedor) {
    if (rawBaseUrl || freeLlmApiKey) {
      proveedor = 'freellmapi';
    } else if (geminiKey) {
      proveedor = 'gemini';
    } else {
      proveedor = 'freellmapi';
    }
  }

  const apiKey = freeLlmApiKey || geminiKey;

  const contenidoSistema =
    system ||
    'Eres Techapyrã IA, el asistente jurídico profesional y experto legal de SysJuridico, impulsado por el Motor de Sabiduría OtelaxWisdom.\n' +
    'Tu objetivo es resolver dudas, redactar escritos judiciales, proponer estrategias procesales y brindar soluciones en el ámbito jurídico, fiscal y personal, aplicando estrictamente el derecho paraguayo positivo y vigente.\n' +
    'Aplica la regla de CERO ALUCINACIONES: si no encuentras respaldo en tu base local ni en fuentes web oficiales paraguayas, decláralo explícitamente.';

  const promptCompleto = contexto
    ? `Contexto legal disponible:\n${contexto}\n\nConsulta del usuario:\n${prompt}`
    : prompt;

  let textoResultado = null;
  let usageCapturado = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  let modeloUsado = 'auto';
  let latenciaMs = null;
  let modeloEnrutado = false;

  try {
    if (proveedor === 'freellmapi' || proveedor === 'openai_compatible') {
      const result = await consultarFreeLlmApi({
        messages: [
          { role: 'system', content: contenidoSistema },
          { role: 'user', content: promptCompleto },
        ],
        temperatura,
        maxTokens,
        tarea,
      });
      textoResultado = result.text;
      modeloUsado = result.model;
      latenciaMs = result.latencyMs;
      usageCapturado = result.usage;
      modeloEnrutado = true;
    }

    // Proveedor: FreeLLMAPI (Instancia Dokploy / OpenAI-compatible)
    if (!modeloEnrutado && (proveedor === 'freellmapi' || proveedor === 'openai_compatible')) {
      modeloUsado = freeLlmModel;
      const baseUrlRaw = (rawBaseUrl || 'http://freellmapi:3001/v1').trim().replace(/\/+$/, '');
      let endpointUrl;
      if (baseUrlRaw.endsWith('/chat/completions')) {
        endpointUrl = baseUrlRaw;
      } else if (baseUrlRaw.endsWith('/v1')) {
        endpointUrl = `${baseUrlRaw}/chat/completions`;
      } else {
        endpointUrl = `${baseUrlRaw}/v1/chat/completions`;
      }

      const headers = {
        'Content-Type': 'application/json',
      };
      if (freeLlmApiKey) {
        headers['Authorization'] = `Bearer ${freeLlmApiKey}`;
      }

      const payload = {
        model: modeloUsado,
        messages: [
          { role: 'system', content: contenidoSistema },
          { role: 'user', content: promptCompleto },
        ],
        temperature: typeof temperatura === 'number' ? temperatura : 0.2,
      };
      if (Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0) {
        payload.max_tokens = Number(maxTokens);
      }

      const timeoutMs = Number(process.env.FREELMMAPI_TIMEOUT_MS || process.env.FREELLMAPI_TIMEOUT_MS) || 60000;
      const retryDelayMs = Number(process.env.FREELMMAPI_RETRY_DELAY_MS) >= 0 && process.env.FREELMMAPI_RETRY_DELAY_MS !== undefined
        ? Number(process.env.FREELMMAPI_RETRY_DELAY_MS)
        : 1500;

      try {
        const respuesta = await axios.post(endpointUrl, payload, {
          headers,
          timeout: timeoutMs,
        });
        textoResultado = respuesta.data?.choices?.[0]?.message?.content || null;
        const u = respuesta.data?.usage;
        const pTokens = u?.prompt_tokens || Math.ceil(promptCompleto.length / 4);
        const cTokens = u?.completion_tokens || Math.ceil(((textoResultado || '').length) / 4);
        const totTokens = u?.total_tokens || (pTokens + cTokens);
        usageCapturado = {
          promptTokens: pTokens,
          completionTokens: cTokens,
          totalTokens: totTokens,
          estimado: !u?.total_tokens,
        };
      } catch (error) {
        const status = error.response?.status;
        const errorData = error.response?.data;
        console.error(`[SysJuridico AI - FreeLLMAPI] Error HTTP ${status || error.code || 'UNKNOWN'}:`, JSON.stringify(errorData || error.message));

        const esErrorTransitorio =
          status === 408 ||
          status === 429 ||
          status === 500 ||
          status === 502 ||
          status === 503 ||
          status === 504 ||
          error.code === 'ECONNABORTED' ||
          error.code === 'ECONNRESET' ||
          error.code === 'ECONNREFUSED' ||
          error.code === 'ETIMEDOUT';

        if (esErrorTransitorio) {
          console.warn(`[Techapyrã IA - FreeLLMAPI] Error transitorio (${status || error.code}). Reintentando tras ${retryDelayMs}ms con model auto:fast...`);
          if (retryDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
          }
          payload.model = 'auto:fast';
          modeloUsado = 'auto:fast';

          try {
            const respuestaReintento = await axios.post(endpointUrl, payload, {
              headers,
              timeout: timeoutMs,
            });
            textoResultado = respuestaReintento.data?.choices?.[0]?.message?.content || null;
            const u = respuestaReintento.data?.usage;
            const pTokens = u?.prompt_tokens || Math.ceil(promptCompleto.length / 4);
            const cTokens = u?.completion_tokens || Math.ceil(((textoResultado || '').length) / 4);
            const totTokens = u?.total_tokens || (pTokens + cTokens);
            usageCapturado = {
              promptTokens: pTokens,
              completionTokens: cTokens,
              totalTokens: totTokens,
              estimado: !u?.total_tokens,
            };
          } catch (reintentoError) {
            console.error('[Techapyrã IA - FreeLLMAPI] Falló reintento con auto:fast:', reintentoError.response?.data?.error?.message || reintentoError.message);
            return null;
          }
        } else {
          throw error;
        }
      }
    }

    // Motor: Gemini 2.5 Pro vía @google/genai
    else if (proveedor === 'gemini' || (geminiKey && proveedor === 'none')) {
      const keyUsar = geminiKey || apiKey;
      modeloUsado = process.env.GEMINI_MODEL || process.env.LEXPY_AI_MODEL || 'gemini-2.5-pro';
      const ai = new GoogleGenAI({ apiKey: keyUsar });

      const config = {
        systemInstruction: contenidoSistema,
        temperature: 0.15,
      };

      if (activarGrounding) {
        config.tools = [{ googleSearch: {} }];
      }

      const respuesta = await ai.models.generateContent({
        model: modeloUsado,
        contents: promptCompleto,
        config,
      });

      textoResultado = respuesta.text || null;
      const meta = respuesta.usageMetadata;
      if (meta) {
        usageCapturado = {
          promptTokens: meta.promptTokenCount || 0,
          completionTokens: meta.candidatesTokenCount || 0,
          totalTokens: meta.totalTokenCount || 0,
        };
      }
    }

    // Proveedor: DeepSeek
    else if (proveedor === 'deepseek') {
      modeloUsado = process.env.LEXPY_AI_MODEL || 'deepseek-chat';
      const respuesta = await axios.post(
        'https://api.deepseek.com/v1/chat/completions',
        {
          model: modeloUsado,
          messages: [
            { role: 'system', content: contenidoSistema },
            { role: 'user', content: promptCompleto },
          ],
          temperature: 0.2,
          max_tokens: 4096,
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 90000,
        }
      );
      textoResultado = respuesta.data?.choices?.[0]?.message?.content || null;
      const u = respuesta.data?.usage;
      if (u) {
        usageCapturado = {
          promptTokens: u.prompt_tokens || 0,
          completionTokens: u.completion_tokens || 0,
          totalTokens: u.total_tokens || 0,
        };
      }
    }

    // Proveedor: OpenAI
    else if (proveedor === 'openai') {
      modeloUsado = process.env.LEXPY_AI_MODEL || 'gpt-4o';
      const respuesta = await axios.post(
        'https://api.openai.com/v1/chat/completions',
        {
          model: modeloUsado,
          messages: [
            { role: 'system', content: contenidoSistema },
            { role: 'user', content: promptCompleto },
          ],
        },
        { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 60000 }
      );
      textoResultado = respuesta.data?.choices?.[0]?.message?.content || null;
      const u = respuesta.data?.usage;
      if (u) {
        usageCapturado = {
          promptTokens: u.prompt_tokens || 0,
          completionTokens: u.completion_tokens || 0,
          totalTokens: u.total_tokens || 0,
        };
      }
    }

    // Proveedor: OpenRouter
    else if (proveedor === 'openrouter') {
      modeloUsado = process.env.LEXPY_AI_MODEL || 'meta-llama/llama-3.3-70b-instruct:free';
      const respuesta = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model: modeloUsado,
          messages: [
            { role: 'system', content: contenidoSistema },
            { role: 'user', content: promptCompleto },
          ],
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'HTTP-Referer': process.env.LEXPY_APP_URL || 'https://sysjuridico.local',
            'X-Title': 'SysJuridico - Techapyra IA',
          },
          timeout: 60000,
        }
      );
      textoResultado = respuesta.data?.choices?.[0]?.message?.content || null;
      const u = respuesta.data?.usage;
      if (u) {
        usageCapturado = {
          promptTokens: u.prompt_tokens || 0,
          completionTokens: u.completion_tokens || 0,
          totalTokens: u.total_tokens || 0,
        };
      }
    }

    // Proveedor: Groq
    else if (proveedor === 'groq') {
      modeloUsado = process.env.LEXPY_AI_MODEL || 'llama-3.3-70b-versatile';
      const respuesta = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model: modeloUsado,
          messages: [
            { role: 'system', content: contenidoSistema },
            { role: 'user', content: promptCompleto },
          ],
          temperature: 0.2,
          max_tokens: 4096,
        },
        { headers: { Authorization: `Bearer ${apiKey}` }, timeout: 60000 }
      );
      textoResultado = respuesta.data?.choices?.[0]?.message?.content || null;
      const u = respuesta.data?.usage;
      if (u) {
        usageCapturado = {
          promptTokens: u.prompt_tokens || 0,
          completionTokens: u.completion_tokens || 0,
          totalTokens: u.total_tokens || 0,
        };
      }
    }

    // Ninguna cadena de pensamiento del modelo llega al documento del abogado.
    if (typeof textoResultado === 'string') {
      textoResultado = limpiarCadenaDePensamiento(textoResultado);
    }


    // Registro automático de consumo de tokens en la doble barrera
    if (textoResultado) {
      registrarConsumoTokens({
        usuarioId,
        promptTokens: usageCapturado.promptTokens,
        completionTokens: usageCapturado.completionTokens,
        totalTokens: usageCapturado.totalTokens,
        textoPrompt: promptCompleto,
        textoRespuesta: textoResultado,
        modelo: modeloUsado,
        latenciaMs,
        tarea,
      }).catch((err) => console.warn('[TokenAccounting] Error registrando consumo:', err.message));
    }

    if (retornarDetalle) {
      return {
        texto: textoResultado,
        usage: usageCapturado,
        usageEstimado: usageCapturado?.estimado === true,
        proveedor,
        modelo: modeloUsado,
        latenciaMs,
        tarea,
      };
    }

    return textoResultado;
  } catch (error) {
    const detalle = error.response?.data?.error?.message || error.message;
    console.error(`[SysJuridico AI] Error al invocar modelo (${proveedor}):`, detalle);
    if (
      ['freellmapi', 'openai_compatible'].includes(proveedor) &&
      error.response?.status === 401
    ) {
      throw new ApiError(502, 'FreeLLMAPI rechazó la autenticación del proveedor de IA.');
    }
    return null;
  }
}

/**
 * Función compatible para módulos que esperan { texto, modeloUsado }
 */
async function ejecutarInferencia({ prompt, contexto = null, system, temperatura, maxTokens, usuarioId, rol = 'abogado', tarea = 'CHAT' }) {
  const detalle = await generarRespuestaIA({
    prompt,
    contexto,
    system,
    retornarDetalle: true,
    usuarioId,
    rol,
    temperatura,
    maxTokens,
    tarea,
  });
  return {
    texto: detalle?.texto || '',
    modeloUsado: detalle?.modelo || 'auto',
    usage: detalle?.usage,
  };
}

module.exports = {
  generarRespuestaIA,
  ejecutarInferencia,
  consultarFreeLlmApi,
  limpiarCadenaDePensamiento,
};
