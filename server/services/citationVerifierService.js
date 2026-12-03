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

  const paragraphs = String(generatedText || '').split(/(?<=[.!?])\s+/);
  return paragraphs.filter((sentence) => {
    const lower = normalizeText(sentence);
    for (const unsupportedCitation of unsupported) {
      if (unsupportedCitation && lower.includes(unsupportedCitation)) return false;
    }
    return true;
  }).join(' ').trim();
}

function buildCitationAuditBlock(verification) {
  if (!verification.citations.length) return '\n\n**Control posterior de citas:** Sin citas jurídicas explícitas detectadas; no se declara procedencia verificable adicional.';
  const lines = verification.citations.map((citation) => {
    const found = verification.verified.find((item) => item.raw === citation.raw && item.articles.join(',') === citation.articles.join(','));
    const bad = verification.partiallyIncorrect.find((item) => item.raw === citation.raw);
    const missing = verification.unverified.find((item) => item.raw === citation.raw);
    if (found) return `- ✅ ${citation.raw}${citation.articles.length ? `, artículo(s) ${citation.articles.join(', ')}` : ''}: respaldada por evidencia recuperada.`;
    if (bad) return `- ⚠️ ${citation.raw}: parcialmente incorrecta; no confirmar como comprobada.`;
    if (missing) return `- ❌ ${citation.raw}: no encontrada en la evidencia recuperada; no debe presentarse como comprobada.`;
    return `- ⚪ ${citation.raw}: pendiente de verificación.`;
  });
  return `\n\n**Control posterior de citas:**\n${lines.join('\n')}`;
}

module.exports = { extractCitations, evidenceMatchesCitation, verifyGeneratedCitations, removeUnsupportedCitationClaims, buildCitationAuditBlock };
