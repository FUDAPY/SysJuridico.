function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCitations(text) {
  const raw = String(text || '');
  const citations = [];
  const patterns = [
    /(?:ley|decreto|acordada)\s*(?:n[°ºo.]*)?\s*[\d.]+(?:\/\d{2,4})?/gi,
    /(?:c[oó]digo\s+(?:civil|comercial|penal|procesal\s+civil|procesal\s+penal|del\s+trabajo|laboral|de\s+organizaci[oó]n\s+judicial|de\s+la\s+niñez\s+y\s+la\s+adolescencia))/gi,
    /constituci[oó]n\s+nacional/gi,
  ];
  for (const pattern of patterns) {
    for (const match of raw.matchAll(pattern)) {
      const value = match[0].replace(/\s+/g, ' ').trim();
      const windowStart = Math.max(0, match.index - 180);
      const windowEnd = Math.min(raw.length, match.index + match[0].length + 180);
      const windowText = raw.slice(windowStart, windowEnd);
      const articles = Array.from(windowText.matchAll(/art(?:[íi]culo)?[. ]*\s*(\d+(?:\s*(?:bis|ter))?)/gi), (m) => m[1].trim());
      for (const listMatch of windowText.matchAll(/art(?:[íi]culos?|\.?)\s*([^.;:\n]{0,80})/gi)) {
        for (const numberMatch of listMatch[1].matchAll(/\b(\d+(?:\s*(?:bis|ter))?)\b/g)) articles.push(numberMatch[1].trim());
      }
      citations.push({ raw: value, normalized: normalizeText(value), articles: [...new Set(articles)], excerpt: windowText.replace(/\s+/g, ' ').trim() });
    }
  }

  const articleOnly = /art(?:[íi]culo)?[. ]*\s*(\d+(?:\s*(?:bis|ter))?)/gi;
  for (const match of raw.matchAll(articleOnly)) {
    const start = Math.max(0, match.index - 220);
    const end = Math.min(raw.length, match.index + match[0].length + 220);
    const window = raw.slice(start, end);
    const normMatch = window.match(/(?:ley|código|codigo|decreto|acordada)[^.;\n]{0,80}/i);
    if (normMatch) continue;
    citations.push({ raw: `Artículo ${match[1]}`, normalized: `articulo ${normalizeText(match[1])}`, articles: [match[1]], excerpt: window.replace(/\s+/g, ' ').trim(), associatedNorm: '' });
  }

  return [...new Map(citations.map((item) => [normalizeText(item.raw) + '|' + item.articles.join(','), item])).values()];
}

function evidenceMatchesCitation(citation, evidence) {
  const evidenceText = normalizeText([
    evidence.titulo,
    evidence.numeroNorma,
    evidence.tipo,
    evidence.tipoInstrumento,
    evidence.fragmento,
    evidence.texto,
    evidence.contenido,
  ].filter(Boolean).join(' '));

  const citationNorm = normalizeText(citation.associatedNorm || citation.raw);
  const explicitNumberYear = String(citation.raw || '').match(/([\d.]+)\s*\/\s*((?:19|20)\d{2})/);
  let normMatch = true;
  if (explicitNumberYear) {
    const citedNumber = explicitNumberYear[1].replace(/\./g, '').replace(/^0+(?=\d)/, '');
    const citedYear = explicitNumberYear[2];
    const evidenceNumberYear = String([evidence.numeroNorma, evidence.titulo, evidence.rawNumero, evidence.numeroLey].filter(Boolean).join(' '));
    const exactEvidence = evidenceNumberYear.match(/([\d.]+)\s*\/\s*((?:19|20)\d{2})/);
    normMatch = Boolean(exactEvidence && exactEvidence[1].replace(/\./g, '').replace(/^0+(?=\d)/, '') === citedNumber && exactEvidence[2] === citedYear);
  } else if (/(constitucion nacional)/.test(citationNorm)) {
    normMatch = evidenceText.includes('constitucion nacional');
  } else if (/((c[oó]digo|codigo))/i.test(citationNorm)) {
    normMatch = evidenceText.includes(citationNorm);
  } else {
    normMatch = evidenceText.includes(citationNorm);
  }

  if (/constitucion nacional/.test(citationNorm) || evidenceText.includes('constitucion nacional')) {
    normMatch = evidenceText.includes('constitucion nacional');
  }

  const articleMatches = citation.articles.length === 0
    ? true
    : citation.articles.every((article) => {
        const artNumber = normalizeText(article).replace(/[^a-z0-9]/g, '');
        const articlesInEvidence = Array.from(evidenceText.matchAll(/(?:articulo|art)\s+([a-z0-9]+(?:bis|ter)?)/g), (match) => normalizeText(match[1]).replace(/[^a-z0-9]/g, ''));
        return articlesInEvidence.includes(artNumber);
      });

  const exactTextEvidence = evidenceText.length > 0;
  return { matched: normMatch && articleMatches && exactTextEvidence, normMatch, articleMatches, evidenceTextLength: evidenceText.length };
}

function verifyGeneratedCitations(generatedText, evidenceItems = []) {
  const citations = extractCitations(generatedText);
  const verified = [];
  const unverified = [];
  const partiallyIncorrect = [];

  for (const citation of citations) {
    if (!evidenceItems.length) {
      unverified.push({ ...citation, status: 'NO_EVIDENCIA', reason: 'No existe evidencia recuperada autorizada para esta cita.' });
      continue;
    }

    const matches = evidenceItems.map((evidence) => ({ evidence, result: evidenceMatchesCitation(citation, evidence) }))
      .filter(({ result }) => result.matched);

    if (matches.length) {
      verified.push({
        ...citation,
        status: 'VERIFICADA',
        evidence: matches.slice(0, 3).map(({ evidence }) => ({
          documento: evidence.titulo || evidence.documento || '',
          fragmentoId: evidence.fragmentoId || (evidence._id ? String(evidence._id) : ''),
          numeroNorma: evidence.numeroNorma || '',
          articuloNumero: evidence.articuloNumero || citation.articles[0] || '',
          relPath: evidence.relPath || evidence.rutaArchivo || '',
          urlProcedencia: evidence.urlProcedencia || evidence.url_fuente || '',
          estadoVigencia: evidence.estadoVigencia || 'NO_VERIFICADA',
          estadoVerificacion: evidence.estadoVerificacion || 'PENDIENTE_REVISION',
          fragmentoHash: evidence.fragmentoHash || evidence.contentHash || '',
          textExcerpt: String(evidence.fragmento || evidence.texto || evidence.contenido || '').slice(0, 500),
        })),
      });
      continue;
    }

    const partial = evidenceItems.map((evidence) => evidenceMatchesCitation(citation, evidence))
      .some((result) => result.normMatch || (citation.articles.length > 0 && result.articleMatches));
    if (partial) {
      partiallyIncorrect.push({ ...citation, status: 'PARCIALMENTE_INCORRECTA', reason: 'La norma o el artículo no coincide completamente con la evidencia recuperada.' });
    } else {
      unverified.push({ ...citation, status: 'NO_EXISTE_EN_EVIDENCIA', reason: 'La cita no corresponde a ninguna norma o fragmento recuperado.' });
    }
  }

  const status = verified.length && !unverified.length && !partiallyIncorrect.length
    ? 'VERIFICADA'
    : evidenceItems.length === 0
      ? 'SIN_EVIDENCIA'
      : 'PENDIENTE_VERIFICACION';

  return { status, citations, verified, unverified, partiallyIncorrect };
}

function removeUnsupportedCitationClaims(generatedText, verification) {
  const unsupported = new Set([...verification.unverified, ...verification.partiallyIncorrect].map((item) => normalizeText(item.raw)));
  if (!unsupported.size) return String(generatedText || '');

  const abbreviationPattern = /\b(?:arts?|incs?|ej|n|c(?:\s*\.\s*[cpnt]){1,2})\s*[.°º]?/gi;
  const protectedDot = '\uE000';
  const lines = String(generatedText || '').split('\n');

  const cleanedLines = lines.map((line) => {
    const numberedListPrefix = /^(\s*\d+)\.([ \t]+)/;
    const lineWithProtectedNumber = line.replace(numberedListPrefix, (prefix) =>
      prefix.replace('.', protectedDot)
    );
    const protectedLine = lineWithProtectedNumber.replace(abbreviationPattern, (abbreviation, offset) => {
      const sentenceEndingPeriod = abbreviation.endsWith('.')
        && /^\s+[A-ZÁÉÍÓÚÑ¿¡]/.test(line.slice(offset + abbreviation.length));
      const protectedAbbreviation = sentenceEndingPeriod
        ? `${abbreviation.slice(0, -1).replace(/\./g, protectedDot)}.`
        : abbreviation.replace(/\./g, protectedDot);
      return protectedAbbreviation;
    });
    const sentences = protectedLine.split(/(?<=[.!?])\s+/);
    const kept = sentences.filter((sentence) => {
      const lower = normalizeText(sentence.replaceAll(protectedDot, '.'));
      for (const unsupportedCitation of unsupported) {
        if (unsupportedCitation && lower.includes(unsupportedCitation)) return false;
      }
      return true;
    });

    const cleanedLine = kept.join(' ').replaceAll(protectedDot, '.');
    return line.trim() && !cleanedLine.trim() ? null : cleanedLine;
  });

  return cleanedLines
    .filter((line) => line !== null)
    .map((line) => line
      .replace(/\(\s*\)/g, '')
      .replace(/\(\s*([,.;:])/g, '$1')
      .replace(/([,;:])\s*\)/g, '$1')
      .replace(/^\s*\)\s*/, '')
      .replace(/\s+\(\s*$/, '')
      .trimEnd())
    .join('\n')
    .trim();
}

const MARCA_CITA_PENDIENTE = '⚠️ [CITA PENDIENTE DE VERIFICACIÓN]';

function escaparRegex(texto) {
  return String(texto).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Sustituye cada cita sin respaldo por una marca visible de pendiente de verificación.
 * Preserva el resto del escrito (a diferencia del filtro por oraciones) y elimina del
 * texto la referencia no verificada, de modo que jamás se presente una cita falsa.
 */
function marcarCitacionesNoVerificadas(texto, verification) {
  const citas = [...(verification.unverified || []), ...(verification.partiallyIncorrect || [])];
  let resultado = String(texto || '');
  let total = 0;
  const vistas = new Set();

  for (const cita of citas) {
    const crudo = String(cita.raw || '').trim();
    if (crudo.length < 4) continue;
    const clave = normalizeText(crudo);
    if (!clave || vistas.has(clave)) continue;
    vistas.add(clave);

    const patron = new RegExp(escaparRegex(crudo).replace(/\s+/g, '\\s+'), 'gi');
    const coincidencias = resultado.match(patron);
    if (coincidencias && coincidencias.length) {
      resultado = resultado.replace(patron, MARCA_CITA_PENDIENTE);
      total += coincidencias.length;
    }
  }

  // Los números de artículo asociados a una cita no verificada no siempre aparecen como
  // cita independiente (extractCitations los vincula a la norma), por lo que se marcan
  // también de forma explícita para que no quede un "artículo N" sin respaldo.
  for (const cita of citas) {
    for (const articulo of cita.articles || []) {
      const numero = String(articulo).trim();
      if (!numero) continue;
      const patronArticulo = new RegExp(`(?:art[íi]culos?|arts?\\.?)\\s*${escaparRegex(numero)}\\b`, 'gi');
      const coincidencias = resultado.match(patronArticulo);
      if (coincidencias && coincidencias.length) {
        resultado = resultado.replace(patronArticulo, MARCA_CITA_PENDIENTE);
        total += coincidencias.length;
      }
    }
  }

  return { texto: resultado, total };
}

/**
 * Sanea afirmaciones con citas no respaldadas SIN destruir la respuesta completa.
 *
 * `removeUnsupportedCitationClaims` elimina toda oración que mencione una cita no
 * verificada. En respuestas forenses densas en normas (p. ej. un párrafo que cita el
 * Código Procesal Civil sin evidencia recuperada) eso puede vaciar todo el contenido
 * y dejar únicamente la nota de fuentes: la peor salida posible para el abogado.
 *
 * Estrategia:
 *  1. Si el filtro conserva la mayor parte del texto, se aplica tal cual.
 *  2. Si vaciaría el documento, se conserva el escrito y cada cita no verificada se
 *     sustituye por `[CITA PENDIENTE DE VERIFICACIÓN]`, señalando qué verificar.
 *
 * @returns {{ texto: string, omisionesAplicadas: boolean, citasMarcadas: number, retenido: number, motivo: string }}
 */
function sanearCitaciones(generatedText, verification, { umbralRetencion = 0.6 } = {}) {
  const original = String(generatedText || '');
  const longitudOriginal = original.trim().length;
  if (!longitudOriginal) {
    return { texto: '', omisionesAplicadas: false, citasMarcadas: 0, retenido: 0, motivo: 'SIN_TEXTO' };
  }

  const limpio = removeUnsupportedCitationClaims(original, verification);
  const longitudLimpia = limpio.trim().length;
  const retenido = longitudLimpia / longitudOriginal;

  if (longitudLimpia && retenido >= umbralRetencion) {
    return {
      texto: limpio,
      omisionesAplicadas: true,
      citasMarcadas: 0,
      retenido: Number(retenido.toFixed(2)),
      motivo: 'OMISIONES_APLICADAS',
    };
  }

  const marcado = marcarCitacionesNoVerificadas(original, verification);
  if (marcado.total > 0 && marcado.texto.trim()) {
    return {
      texto: marcado.texto,
      omisionesAplicadas: false,
      citasMarcadas: marcado.total,
      retenido: Number((marcado.texto.trim().length / longitudOriginal).toFixed(2)),
      motivo: 'CITAS_MARCADAS',
    };
  }

  return { texto: original, omisionesAplicadas: false, citasMarcadas: 0, retenido: 1, motivo: 'CONSERVADO_POR_INTEGRIDAD' };
}

function citationKey(citation) {
  const raw = normalizeText(citation.raw)
    .replace(/\b(ley|decreto|acordada)\s+(?:n|no|numero)\s+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  const articles = [...new Set((citation.articles || []).map((article) => normalizeText(article)))].sort();
  return `${raw}|${articles.join(',')}`;
}

function buildCitationAuditBlock(verification, { omitidas = true, marcadas = 0 } = {}) {
  if (!verification.citations.length) return '\n\n**Control posterior de citas:** Sin citas jurídicas explícitas detectadas; no se declara procedencia verificable adicional.';

  const statusByKey = new Map();
  const rank = { VERIFICADA: 3, PARCIALMENTE_INCORRECTA: 2, NO_RESPALDADA: 1 };
  for (const citation of verification.verified) {
    statusByKey.set(citationKey(citation), { citation, status: 'VERIFICADA' });
  }
  for (const citation of verification.partiallyIncorrect) {
    const key = citationKey(citation);
    if ((rank[statusByKey.get(key)?.status] || 0) < rank.PARCIALMENTE_INCORRECTA) {
      statusByKey.set(key, { citation, status: 'PARCIALMENTE_INCORRECTA' });
    }
  }
  for (const citation of verification.unverified) {
    const key = citationKey(citation);
    if (!statusByKey.has(key)) statusByKey.set(key, { citation, status: 'NO_RESPALDADA' });
  }

  const verified = [...statusByKey.values()].filter((item) => item.status === 'VERIFICADA');
  const partial = [...statusByKey.values()].filter((item) => item.status === 'PARCIALMENTE_INCORRECTA');
  const unsupportedCount = [...statusByKey.values()].filter((item) => item.status === 'NO_RESPALDADA').length;
  const lines = [
    ...verified.map(({ citation }) =>
      `- ✅ ${citation.raw}${citation.articles.length ? `, artículo(s) ${citation.articles.join(', ')}` : ''}: respaldada por evidencia recuperada.`
    ),
    ...partial.map(({ citation }) => `- ⚠️ ${citation.raw}: parcialmente incorrecta; no confirmar como comprobada.`),
  ];
  if (marcadas > 0) {
    lines.push(`- ⚠️ ${marcadas} cita(s) sin respaldo suficiente fueron sustituidas por \`[CITA PENDIENTE DE VERIFICACIÓN]\` dentro del texto: verificar y completar antes de presentar.`);
  }

  if (unsupportedCount && marcadas === 0) {
    lines.push(
      omitidas
        ? `- Se omitieron ${unsupportedCount} cita(s) sin respaldo suficiente en la evidencia recuperada.`
        : `- ⚠️ ${unsupportedCount} cita(s) sin respaldo suficiente en la evidencia recuperada: el texto se conservó íntegro, verificar y completar antes de presentar el escrito.`
    );
  }
  if (!lines.length) lines.push('- No se pudo verificar ninguna cita con la evidencia recuperada.');
  return `\n\n**Control posterior de citas:**\n${lines.join('\n')}`;
}

module.exports = { extractCitations, evidenceMatchesCitation, verifyGeneratedCitations, removeUnsupportedCitationClaims, sanearCitaciones, buildCitationAuditBlock };
