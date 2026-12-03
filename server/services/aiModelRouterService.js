const axios = require('axios');

const COOLDOWN_BY_RATE = { rpm2: 65_000, default: 30_000 };
const FALLBACK_MODELS = [
  { name: 'Nemotron 3.5 Super VL', rate: 'default' },
  { name: 'Baidu: ERNIE-5.5-Flash-Preview', rate: 'default' },
  { name: 'Mistral Small 3.2 24B', rate: 'rpm2' },
];

const TASK_MODELS = {
  EDITOR: [
    { name: 'Nemotron 3 Ultra 550B', rate: 'default' },
    { name: 'Qwen3.8 27B', rate: 'rpm2' },
    { name: 'Qwen3.5 397B', rate: 'rpm2' },
    { name: 'Qwen3.6 27B', rate: 'rpm2' },
  ],
  REDACCION_COMPLEJA: null,
  ANALISIS_PROFUNDO: null,
  CHAT: [
    { name: 'Nemotron 3.5 Lightning', rate: 'default' },
    { name: 'Kilo Auto', rate: 'default' },
    { name: 'Llama 3.3 70B', rate: 'rpm2' },
    { name: 'GPT Oss 120B', rate: 'rpm2' },
  ],
  INICIO: null,
  CONSULTA_RAPIDA: null,
  VISION: [
    { name: 'Free Router', rate: 'default' },
    { name: 'Nemotron 3 Nano Omni Reasoning', rate: 'default' },
    { name: 'Qwen2.5 VL 72B', rate: 'rpm2' },
  ],
  OCR_ASISTIDO: null,
  FALLBACK_EMERGENCIA: FALLBACK_MODELS,
};

for (const alias of ['REDACCION_COMPLEJA', 'ANALISIS_PROFUNDO']) TASK_MODELS[alias] = TASK_MODELS.EDITOR;
for (const alias of ['INICIO', 'CONSULTA_RAPIDA']) TASK_MODELS[alias] = TASK_MODELS.CHAT;
TASK_MODELS.OCR_ASISTIDO = TASK_MODELS.VISION;

const cooldowns = new Map();
let modelCache = null;
let modelCacheAt = 0;

function normalizeModel(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isBlockedModel(model) {
  const values = [model?.id, model?.name, model?.provider, model?.owned_by]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return /aihorde|\brp\b|uncensored|heretic/.test(values);
}

function getBaseUrl() {
  return (process.env.FREELLMAPI_BASE_URL ||
    process.env.FREELMMAPI_BASE_URL ||
    process.env.LEXPY_AI_BASE_URL ||
    'http://freellmapi:3001/v1').trim().replace(/\/+$/, '');
}

function getApiKey() {
  return process.env.FREELLMAPI_API_KEY ||
    process.env.FREELMMAPI_API_KEY ||
    process.env.LEXPY_AI_API_KEY ||
    '';
}

function endpointFor(base, suffix) {
  if (base.endsWith(`/${suffix}`)) return base;
  if (base.endsWith('/v1')) return `${base}/${suffix}`;
  return `${base}/v1/${suffix}`;
}

function getHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const apiKey = getApiKey();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

async function discoverModels({ forceRefresh = false } = {}) {
  const ttl = Number(process.env.FREELLMAPI_MODELS_CACHE_MS) || 300_000;
  if (!forceRefresh && modelCache && Date.now() - modelCacheAt < ttl) return modelCache;

  const url = process.env.FREELLMAPI_MODELS_URL || endpointFor(getBaseUrl(), 'models');
  try {
    const response = await axios.get(url, {
      headers: getHeaders(),
      timeout: Number(process.env.FREELLMAPI_MODELS_TIMEOUT_MS) || 5_000,
    });
    const models = response.data?.data || response.data?.models || [];
    if (!Array.isArray(models)) throw new Error('FreeLLMAPI /models devolvió una lista inválida.');
    modelCache = models.filter((model) => !isBlockedModel(model));
    modelCacheAt = Date.now();
    return modelCache;
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'ai_model_discovery_failed',
      status: error.response?.status || null,
      code: error.code || 'MODEL_DISCOVERY_ERROR',
    }));
    return null;
  }
}

function getConfiguredModels(task, registry = TASK_MODELS) {
  const normalizedTask = String(task || 'CHAT').toUpperCase();
  const models = registry[normalizedTask] || registry.CHAT;
  const configured = process.env[`FREELLMAPI_MODELS_${normalizedTask}`] ||
    process.env[`FREELMMAPI_MODELS_${normalizedTask}`];
  if (!configured) {
    const legacyModel = process.env.FREELLMAPI_MODEL ||
      process.env.FREELMMAPI_MODEL ||
      process.env.LEXPY_AI_MODEL;
    if (!legacyModel || ['auto', 'auto:fast'].includes(legacyModel.toLowerCase())) return models;
    return [{ name: legacyModel, rate: 'default' }, ...models];
  }

  const requested = configured.split(',').map((item) => item.trim()).filter(Boolean);
  return requested.map((name, index) => ({
    name,
    rate: models[index]?.rate || 'default',
  }));
}

function resolveAvailableModel(candidate, availableModels) {
  const target = normalizeModel(candidate.name);
  if (!Array.isArray(availableModels)) {
    return { ...candidate, id: candidate.name, provider: '' };
  }

  const match = availableModels.find((model) => {
    if (!model || isBlockedModel(model)) return false;
    const id = normalizeModel(model.id);
    const name = normalizeModel(model.name);
    return id === target || name === target || id.endsWith(target) || name.endsWith(target);
  });
  if (!match) return null;
  return { ...candidate, ...match, id: String(match.id || match.name) };
}

function getCooldownMs(candidate) {
  return Number(candidate.cooldownMs) || COOLDOWN_BY_RATE[candidate.rate] || COOLDOWN_BY_RATE.default;
}

function isCoolingDown(modelId, now = Date.now()) {
  const until = cooldowns.get(modelId) || 0;
  if (until <= now) {
    cooldowns.delete(modelId);
    return false;
  }
  return true;
}

function markCooldown(candidate, now = Date.now()) {
  cooldowns.set(candidate.id, now + getCooldownMs(candidate));
}

function clearStateForTests() {
  cooldowns.clear();
  modelCache = null;
  modelCacheAt = 0;
}

async function getModelChain(task) {
  const configured = getConfiguredModels(task);
  const available = await discoverModels();
  const resolved = configured
    .map((candidate) => resolveAvailableModel(candidate, available))
    .filter(Boolean);
  const emergency = getConfiguredModels('FALLBACK_EMERGENCIA')
    .map((candidate) => resolveAvailableModel(candidate, available))
    .filter(Boolean);
  const combined = [...resolved, ...emergency];
  const seen = new Set();
  return combined.filter((model) => {
    const key = model.id.toLowerCase();
    if (seen.has(key) || isBlockedModel(model)) return false;
    seen.add(key);
    return true;
  });
}

module.exports = {
  TASK_MODELS,
  COOLDOWN_BY_RATE,
  discoverModels,
  getModelChain,
  getCooldownMs,
  isBlockedModel,
  isCoolingDown,
  markCooldown,
  clearStateForTests,
  getBaseUrl,
  endpointFor,
  getHeaders,
};
