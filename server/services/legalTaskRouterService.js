const TASKS = {
  LEGISLACION: ['legisl', 'ley ', 'decreto', 'código', 'constitución', 'normativa', 'vigencia', 'derog'],
  JURISPRUDENCIA: ['jurisprudencia', 'sentencia', 'acuerdo y sentencia', 'auto interlocutorio', 'fallo', 'sala'],
  EXPEDIENTES: ['expediente', 'carátula', 'caratula', 'causa', 'actuación', 'juzgado'],
  ESCRITOS: ['escrito', 'demanda', 'contestación', 'contestacion', 'apelación', 'recurso', 'petitorio'],
  CONTRATOS: ['contrato', 'cláusula', 'clausula', 'convenio', 'poder', 'mandato'],
  DICTAMEN: ['dictamen', 'opinión jurídica', 'opinion juridica', 'evaluación jurídica', 'evaluacion juridica'],
  LABORAL: ['despido', 'liquidación laboral', 'liquidacion laboral', 'preaviso', 'indemnización', 'aguinaldo', 'ips'],
  DOCUMENTOS_PDF: ['pdf', 'documento adjunto', 'archivo adjunto', 'analiza este documento', 'resume el documento'],
  ADMINISTRATIVO_NOTARIAL: ['administrativo', 'notarial', 'notaría', 'notaria', 'registro', 'municipal', 'licitación'],
  INVESTIGACION: ['investiga', 'buscar antecedentes', 'comparar normas', 'concordancia', 'historia de la norma', 'modificaciones'],
};

const TASK_CONFIG = {
  LEGISLACION: { retrieval: 'hibrido', sources: 'OtelaxWisdom + BACN', validation: 'STRICT_ARTICLE_SOURCE_MATCH' },
  JURISPRUDENCIA: { retrieval: 'hibrido', sources: 'OtelaxWisdom + CSJ/Poder Judicial', validation: 'STRICT_CASE_SOURCE_MATCH' },
  EXPEDIENTES: { retrieval: 'acl_expediente', sources: 'Documentos autorizados del expediente', validation: 'PRIVATE_DOCUMENT_ACL' },
  ESCRITOS: { retrieval: 'hibrido_acl', sources: 'Expediente + normas verificadas', validation: 'FORENSIC_SOURCE_MATCH' },
  CONTRATOS: { retrieval: 'hibrido_acl', sources: 'Normas civiles/comerciales verificadas', validation: 'CLAUSE_SOURCE_MATCH' },
  DICTAMEN: { retrieval: 'hibrido', sources: 'Normas y evidencia jurisprudencial', validation: 'OPINION_LABELING' },
  LABORAL: { retrieval: 'hibrido', sources: 'Código del Trabajo y normativa laboral', validation: 'LABOR_CALCULATION_MATCH' },
  DOCUMENTOS_PDF: { retrieval: 'adjuntos_acl', sources: 'Texto extraído del PDF autorizado', validation: 'DOCUMENT_TEXT_MATCH' },
  ADMINISTRATIVO_NOTARIAL: { retrieval: 'hibrido_acl', sources: 'Normativa administrativa/notarial oficial', validation: 'OFFICIAL_SOURCE_MATCH' },
  INVESTIGACION: { retrieval: 'hibrido', sources: 'Fuentes oficiales y documentos históricos', validation: 'HISTORY_AND_MODIFICATION_MATCH' },
};

function classifyLegalTask({ pregunta = '', modo = 'MODO_CHAT', expedienteId = null, archivosAdjuntos = [] } = {}) {
  const text = String(pregunta || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const scores = {};
  for (const [task, terms] of Object.entries(TASKS)) {
    scores[task] = terms.reduce((score, term) => score + (text.includes(term.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) ? 1 : 0), 0);
  }
  if (expedienteId) scores.EXPEDIENTES = (scores.EXPEDIENTES || 0) + 3;
  if (archivosAdjuntos?.length) scores.DOCUMENTOS_PDF = (scores.DOCUMENTOS_PDF || 0) + 3;
  if (String(modo).includes('EDITOR')) scores.ESCRITOS = (scores.ESCRITOS || 0) + 3;

  const ordered = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [candidate, score] = ordered[0];
  const task = score > 0 ? candidate : 'LEGISLACION';
  return {
    task,
    confidence: score > 0 ? Math.min(1, score / 4) : 0.2,
    alternativeTasks: ordered.slice(1, 3).filter(([, value]) => value > 0).map(([name]) => name),
    config: TASK_CONFIG[task] || TASK_CONFIG.LEGISLACION,
  };
}

function buildRouterRules(taskResult) {
  const config = taskResult.config;
  return `
### Router Jurídico Especializado
- Tipo de tarea: ${taskResult.task} (confianza ${Math.round(taskResult.confidence * 100)}%)
- Recuperación obligatoria: ${config.retrieval}
- Fuentes permitidas: ${config.sources}
- Validación posterior: ${config.validation}
- Toda afirmación debe dividirse entre: [RESPALDO DE FUENTE], [INTERPRETACIÓN IA], [PENDIENTE DE VERIFICACIÓN] o [SIN EVIDENCIA SUFICIENTE].
- No inventes citas, jurisprudencia, expedientes, plazos, números de norma ni texto procesal.
`;
}

module.exports = { TASKS, TASK_CONFIG, classifyLegalTask, buildRouterRules };
