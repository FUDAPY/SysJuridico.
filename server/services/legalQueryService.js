function normalizarConsulta(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ABREVIATURAS_NORMATIVAS = [
  [/\bc\s*\.?\s*p\s*\.?\s*p\s*\.?\b/gi, 'Código Procesal Penal Paraguayo'],
  [/\bc\s*\.?\s*p\s*\.?\s*c\s*\.?\b/gi, 'Código Procesal Civil Paraguayo Ley 1337/1988'],
  [/\bc\s*\.?\s*n\s*\.?\b/gi, 'Constitución Nacional del Paraguay'],
  [/\bc\s*\.?\s*t\s*\.?\b/gi, 'Código del Trabajo'],
  [/\bc\s*\.?\s*p\s*\.?\b/gi, 'Código Penal Paraguayo'],
  [/\bc\s*\.?\s*c\s*\.?\b/gi, 'Código Civil Paraguayo Ley 1183/1985'],
];

const SINONIMOS_DOMINIO = [
  {
    patron: /\b(condominio|torre|departamento|departamentos|copropiedad|propiedad por pisos)\b/i,
    expansion: 'propiedad por pisos y departamentos copropiedad locación interdicto de retener interdicto de recobrar posesión',
  },
  {
    patron: /\b(alquiler|arrendamiento|inquilino|locatario|locador|locaci[oó]n)\b/i,
    expansion: 'locación goce pacífico del locatario inmueble contrato',
  },
];

const STOPWORDS = new Set([
  'como', 'cuando', 'donde', 'desde', 'hasta', 'sobre', 'entre', 'para', 'porque',
  'esta', 'este', 'esto', 'ellos', 'ellas', 'quien', 'cual', 'segun', 'seria',
]);

const TEMAS_JURIDICOS = {
  propiedad_locacion: /\b(condominio|torre|departamento|copropiedad|locacion|alquiler|arrendamiento|inquilino|locatario|locador|posesion|interdicto)\b/,
  caducidad: /\b(caducidad|perencion|inactividad procesal)\b/,
  amparo: /\b(amparo)\b/,
  inconstitucionalidad: /\b(inconstitucionalidad)\b/,
  laboral: /\b(despido|indemnizacion laboral|preaviso|aguinaldo|trabajador|empleador)\b/,
  sucesion: /\b(sucesion|herencia|heredero|causante|testamento)\b/,
};

function expandirConsultaJuridica(consulta) {
  let expanded = String(consulta || '');
  for (const [pattern, expansion] of ABREVIATURAS_NORMATIVAS) {
    expanded = expanded.replace(pattern, (match) => `${match} ${expansion}`);
  }
  const normalizada = normalizarConsulta(expanded);
  const expansiones = SINONIMOS_DOMINIO
    .filter(({ patron }) => patron.test(normalizada))
    .map(({ expansion }) => expansion);
  return [...new Set([expanded, ...expansiones])].join(' ');
}

function tokensDeTema(texto) {
  return new Set(
    normalizarConsulta(expandirConsultaJuridica(texto))
      .split(' ')
      .filter((token) => token.length > 2 && !STOPWORDS.has(token))
  );
}

function temasDe(texto) {
  const normalizado = normalizarConsulta(expandirConsultaJuridica(texto));
  return Object.entries(TEMAS_JURIDICOS)
    .filter(([, patron]) => patron.test(normalizado))
    .map(([tema]) => tema);
}

function esMismoSubtemaJuridico(consulta, preguntaAprendida, { umbral = 0.35 } = {}) {
  const queryTokens = tokensDeTema(consulta);
  const learnedTokens = tokensDeTema(preguntaAprendida);
  if (!queryTokens.size || !learnedTokens.size) return false;

  const queryThemes = temasDe(consulta);
  const learnedThemes = temasDe(preguntaAprendida);
  const comparteSubtema = queryThemes.some((topic) => learnedThemes.includes(topic));
  if (!comparteSubtema) {
    return false;
  }

  let overlap = 0;
  for (const token of queryTokens) {
    if (learnedTokens.has(token)) overlap += 1;
  }
  const relevance = overlap / (queryTokens.size + learnedTokens.size - overlap);
  return overlap >= 3 && relevance >= umbral;
}

module.exports = {
  expandirConsultaJuridica,
  esMismoSubtemaJuridico,
};
