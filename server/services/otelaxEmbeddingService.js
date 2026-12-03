const axios = require('axios');
const { normalizarTexto } = require('./otelaxChunkerService');

const DEFAULT_DIM = 512;
const MODELO_LOCAL = 'local_semantic_v1';

// Red de conceptos y sinónimos jurídicos paraguayos para recuperación semántica real sin costos externos
const CONCEPTOS_JURIDICOS_PY = {
  despido_laboral: [
    'despido', 'injustificado', 'indemnizacion', 'preaviso', 'estabilidad', 'cesantia',
    'antiguedad', 'liquidacion', 'aguinaldo', 'vacaciones', 'trabajador', 'empleador', 'laboral', 'salario',
  ],
  usucapion_posesion: [
    'usucapion', 'prescripcion', 'adquisitiva', 'posesion', 'veinteanal', 'inmueble',
    'dominio', 'propiedad', 'ocupacion', 'animo', 'dueno', 'titularidad',
  ],
  amparo_constitucional: [
    'amparo', 'garantia', 'constitucional', 'acto', 'ilegitimo', 'urgencia', 'lesion',
    'derechos', 'fundamentales', 'habeas', 'inconstitucionalidad',
  ],
  irretroactividad_ley: [
    'irretroactividad', 'retroactivo', 'derechos', 'adquiridos', 'leyes', 'futuro',
    'expectativa', 'vigencia', 'derogacion', 'efectos', 'anteriores',
  ],
  notificacion_electronica: [
    'notificacion', 'electronica', 'cedula', 'traslado', 'demanda', 'reconvencion',
    'tramite', 'acordada', 'domicilio', 'procesal', 'oficio', 'juzgado',
  ],
  alimentos_ninez: [
    'alimentos', 'asistencia', 'alimenticia', 'cuota', 'alimentaria', 'ninez',
    'adolescencia', 'menor', 'hijo', 'padre', 'madre', 'patria', 'potestad', 'convivencia',
  ],
  divorcio_familia: [
    'divorcio', 'matrimonio', 'conyuge', 'separacion', 'vinculo', 'sociedad',
    'conyugal', 'bienes', 'gananciales', 'familia',
  ],
  desalojo_locacion: [
    'desalojo', 'locacion', 'alquiler', 'arrendamiento', 'inquilino', 'locador',
    'locatario', 'restitucion', 'inmueble', 'contrato',
  ],
  recursos_impugnacion: [
    'apelacion', 'nulidad', 'reposicion', 'aclaratoria', 'recurso', 'impugnacion',
    'agravios', 'tribunal', 'alzada', 'sentencia', 'resolucion', 'instancia',
  ],
  medidas_cautelares: [
    'embargo', 'preventivo', 'cautelar', 'inhibicion', 'secuestro', 'prohibicion',
    'innovar', 'contratar', 'verosimilitud', 'peligro', 'demora', 'contracautela',
  ],
  ejecucion_titulos: [
    'ejecutivo', 'pagare', 'cheque', 'ejecucion', 'cobro', 'guaranies', 'deuda',
    'mora', 'intereses', 'intimacion', 'remate', 'subasta', 'hipoteca', 'prenda',
  ],
  penal_cautelar: [
    'prision', 'preventiva', 'imputado', 'procesado', 'fiscalia', 'peligro', 'fuga',
    'obstruccion', 'libertad', 'arresto', 'domiciliario', 'imputacion', 'acusacion', 'pena',
  ],
  caducidad_plazos: [
    'caducidad', 'perencion', 'instancia', 'plazo', 'terminos', 'inactividad',
    'procesal', 'impulso', 'prescripcion', 'extintiva', 'vencimiento',
  ],
  sucesion_herencia: [
    'sucesion', 'herencia', 'heredero', 'testamento', 'causante', 'legitima',
    'inventario', 'avaluo', 'particion', 'acervo', 'hereditario', 'declaratoria',
  ],
  responsabilidad_danos: [
    'danos', 'perjuicios', 'indemnizacion', 'responsabilidad', 'civil', 'culpa',
    'dolo', 'nexo', 'causal', 'lucro', 'cesante', 'dano', 'moral', 'ilicito',
  ],
};

// Índice inverso término -> conceptos
const TERMINO_A_CONCEPTOS = new Map();
for (const [concepto, terminos] of Object.entries(CONCEPTOS_JURIDICOS_PY)) {
  for (const t of terminos) {
    if (!TERMINO_A_CONCEPTOS.has(t)) TERMINO_A_CONCEPTOS.set(t, []);
    TERMINO_A_CONCEPTOS.get(t).push(concepto);
  }
}

const STOPWORDS_ES = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en', 'y', 'o', 'u',
  'que', 'por', 'para', 'con', 'sin', 'sobre', 'entre', 'hacia', 'desde', 'hasta', 'se', 'su', 'sus',
  'es', 'son', 'fue', 'ser', 'esta', 'este', 'esto', 'estos', 'estas', 'como', 'mas', 'pero', 'si',
  'no', 'ni', 'ya', 'cuando', 'donde', 'cual', 'quien', 'todo', 'toda', 'todos', 'todas', 'muy',
]);

function stemBasicoEs(token) {
  if (token.length <= 4) return token;
  return token
    .replace(/(aciones|iciones|amientos|imientos|idades)$/i, '')
    .replace(/(acion|icion|amiento|imiento|mente|idad|ables|ibles|antes|entes)$/i, '')
    .replace(/(ando|iendo|aron|ieron|ados|idas|ados|osas|osos)$/i, '')
    .replace(/(es|s)$/i, '');
}

function hashFnv1a(str, seed = 2166136261) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function proyectarCaracteristica(vec, key, peso, dim) {
  const h1 = hashFnv1a(key, 2166136261);
  const h2 = hashFnv1a(key, 374761393);
  const idx = h1 % dim;
  const signo = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] += signo * peso;
}

/**
 * Genera un embedding semántico local L2-normalizado (0 costo, determinista, compatible con MongoDB).
 */
function generarEmbeddingLocal(texto, dim = DEFAULT_DIM) {
  const vec = new Float64Array(dim);
  const norm = normalizarTexto(texto);
  if (!norm) return Array.from(vec);

  const tokens = norm.split(' ').filter((t) => t.length >= 2 && !STOPWORDS_ES.has(t));
  const conteoConceptos = new Map();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const stem = stemBasicoEs(tok);

    // 1. Token exacto y stem
    proyectarCaracteristica(vec, `t:${tok}`, 1.2, dim);
    if (stem && stem !== tok && stem.length >= 3) {
      proyectarCaracteristica(vec, `s:${stem}`, 1.0, dim);
    }

    // 2. Bigramas jurídicos (ej. "despido injustificado", "notificacion electronica")
    if (i + 1 < tokens.length) {
      proyectarCaracteristica(vec, `b:${tok}_${tokens[i + 1]}`, 1.4, dim);
    }

    // 3. N-gramas de caracteres (tolerancia a variaciones morfológicas/ortográficas)
    if (tok.length >= 5) {
      const padded = `^${tok}$`;
      for (let j = 0; j <= padded.length - 4; j++) {
        proyectarCaracteristica(vec, `c:${padded.slice(j, j + 4)}`, 0.25, dim);
      }
    }

    // 4. Expansión semántica de conceptos jurídicos paraguayos
    const conceptos = TERMINO_A_CONCEPTOS.get(tok) || TERMINO_A_CONCEPTOS.get(stem);
    if (conceptos) {
      for (const c of conceptos) {
        conteoConceptos.set(c, (conteoConceptos.get(c) || 0) + 1);
      }
    }
  }

  // Proyectar conceptos jurídicos activados (peso fuerte para similitud semántica entre sinónimos)
  for (const [concepto, freq] of conteoConceptos.entries()) {
    const peso = 2.6 * (1 + Math.log1p(freq));
    proyectarCaracteristica(vec, `concept:${concepto}`, peso, dim);
    proyectarCaracteristica(vec, `concept2:${concepto}`, peso * 0.7, dim);
  }

  // Normalización L2
  let sumaCuadrados = 0;
  for (let i = 0; i < dim; i++) sumaCuadrados += vec[i] * vec[i];
  const norma = Math.sqrt(sumaCuadrados);
  if (norma === 0) return Array.from(vec);

  const resultado = new Array(dim);
  for (let i = 0; i < dim; i++) {
    resultado[i] = Number((vec[i] / norma).toFixed(6));
  }
  return resultado;
}

/**
 * Capa pluggable de embeddings: usa local_semantic_v1 por defecto (0 costo)
 * o proveedor externo OpenAI-compatible/Ollama si está explícitamente configurado.
 */
async function generarEmbedding(texto, { forceLocal = false } = {}) {
  const provider = String(process.env.OTELAX_EMBEDDING_PROVIDER || MODELO_LOCAL).trim();
  const url = process.env.OTELAX_EMBEDDING_URL || '';

  if (!forceLocal && provider === 'openai_compatible' && url) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.OTELAX_EMBEDDING_API_KEY) {
        headers.Authorization = `Bearer ${process.env.OTELAX_EMBEDDING_API_KEY}`;
      }
      const { data } = await axios.post(
        url,
        {
          model: process.env.OTELAX_EMBEDDING_MODEL || 'text-embedding-3-small',
          input: String(texto || '').slice(0, 8000),
        },
        { headers, timeout: 10000 }
      );
      const vector = data?.data?.[0]?.embedding || data?.embedding;
      if (Array.isArray(vector) && vector.length > 0) {
        return {
          vector,
          model: process.env.OTELAX_EMBEDDING_MODEL || 'openai_compatible',
          dim: vector.length,
        };
      }
    } catch (err) {
      console.warn('[OtelaxEmbedding] Fallback a local_semantic_v1 tras error externo:', err.message);
    }
  }

  const vector = generarEmbeddingLocal(texto, DEFAULT_DIM);
  return { vector, model: MODELO_LOCAL, dim: DEFAULT_DIM };
}

function similitudCoseno(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

module.exports = {
  DEFAULT_DIM,
  MODELO_LOCAL,
  generarEmbeddingLocal,
  generarEmbedding,
  similitudCoseno,
};
