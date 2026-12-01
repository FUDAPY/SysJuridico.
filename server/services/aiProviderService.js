const axios = require('axios');
const { GoogleGenAI } = require('@google/genai');
const { registrarConsumoTokens } = require('./tokenAccountingService');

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
}) {
  const envProvider = (process.env.LEXPY_AI_PROVIDER || '').toLowerCase().trim();
  const rawBaseUrl =
    process.env.FREELMMAPI_BASE_URL ||
    process.env.FREELLMAPI_BASE_URL ||
    process.env.LEXPY_AI_BASE_URL;
  const freeLlmApiKey =
    process.env.FREELMMAPI_API_KEY ||
    process.env.FREELLMAPI_API_KEY ||
    process.env.LEXPY_AI_API_KEY ||
    '';
  const freeLlmModel =
    process.env.FREELMMAPI_MODEL ||
    process.env.FREELLMAPI_MODEL ||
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

  try {
    // Proveedor: FreeLLMAPI (Instancia Dokploy / OpenAI-compatible)
    if (proveedor === 'freellmapi' || proveedor === 'openai_compatible') {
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

    // Registro automático de consumo de tokens en la doble barrera
    if (textoResultado) {
      registrarConsumoTokens({
        usuarioId,
        promptTokens: usageCapturado.promptTokens,
        completionTokens: usageCapturado.completionTokens,
        totalTokens: usageCapturado.totalTokens,
        textoPrompt: promptCompleto,
        textoRespuesta: textoResultado,
      }).catch((err) => console.warn('[TokenAccounting] Error registrando consumo:', err.message));
    }

    if (retornarDetalle) {
      return {
        texto: textoResultado,
        usage: usageCapturado,
        proveedor,
        modelo: modeloUsado,
      };
    }

    return textoResultado;
  } catch (error) {
    const detalle = error.response?.data?.error?.message || error.message;
    console.error(`[SysJuridico AI] Error al invocar modelo (${proveedor}):`, detalle);
    return null;
  }
}

/**
 * Función compatible para módulos que esperan { texto, modeloUsado }
 */
async function ejecutarInferencia({ prompt, contexto = null, system, temperatura, maxTokens, usuarioId, rol = 'abogado' }) {
  const detalle = await generarRespuestaIA({
    prompt,
    contexto,
    system,
    retornarDetalle: true,
    usuarioId,
    rol,
    temperatura,
    maxTokens,
  });
  return {
    texto: detalle?.texto || '',
    modeloUsado: detalle?.modelo || 'auto',
    usage: detalle?.usage,
  };
}

module.exports = { generarRespuestaIA, ejecutarInferencia };
