const test = require('node:test');
const assert = require('node:assert/strict');

const { classifyLegalTask, buildRouterRules } = require('../../server/services/legalTaskRouterService');
const { extractCitations, verifyGeneratedCitations, removeUnsupportedCitationClaims, buildCitationAuditBlock } = require('../../server/services/citationVerifierService');
const { expandirConsultaJuridica, esMismoSubtemaJuridico } = require('../../server/services/legalQueryService');

test('T5.1 clasifica legislación, jurisprudencia y expedientes', () => {
  assert.equal(classifyLegalTask({ pregunta: '¿Está vigente la Ley 1183/1985?' }).task, 'LEGISLACION');
  assert.equal(classifyLegalTask({ pregunta: 'Busca jurisprudencia de la Sala Penal sobre condena' }).task, 'JURISPRUDENCIA');
  assert.equal(classifyLegalTask({ pregunta: 'Analiza la carátula del expediente', expedienteId: '507f1f77bcf86cd799439011' }).task, 'EXPEDIENTES');
});

test('T5.2 clasifica escritos, contratos, dictámenes y laborales', () => {
  assert.equal(classifyLegalTask({ pregunta: 'Redacta una demanda de desalojo', modo: 'MODO_EDITOR' }).task, 'ESCRITOS');
  assert.equal(classifyLegalTask({ pregunta: 'Revisa las cláusulas de este contrato' }).task, 'CONTRATOS');
  assert.equal(classifyLegalTask({ pregunta: 'Emite un dictamen jurídico sobre responsabilidad civil' }).task, 'DICTAMEN');
  assert.equal(classifyLegalTask({ pregunta: 'Calcula preaviso e indemnización por despido injustificado' }).task, 'LABORAL');
});

test('T5.3 clasifica PDF, administrativo/notarial e investigación', () => {
  assert.equal(classifyLegalTask({ pregunta: 'Resume el PDF adjunto', archivosAdjuntos: [{ nombre: 'causa.pdf' }] }).task, 'DOCUMENTOS_PDF');
  assert.equal(classifyLegalTask({ pregunta: 'Consulta los requisitos notariales de una escritura' }).task, 'ADMINISTRATIVO_NOTARIAL');
  assert.equal(classifyLegalTask({ pregunta: 'Investiga las modificaciones y concordancias de esta ley' }).task, 'INVESTIGACION');
});

test('T5.4 router genera flujo y validación específicos', () => {
  const route = classifyLegalTask({ pregunta: 'Verifica jurisprudencia de amparo constitucional' });
  const rules = buildRouterRules(route);
  assert.match(rules, /Router Jurídico Especializado/);
  assert.match(rules, /Validación posterior/);
  assert.match(rules, /No inventes/);
});

test('T5.5 verifica artículo correcto contra evidencia exacta', () => {
  const evidence = [{ titulo: 'Ley 1183/1985', numeroNorma: '1183/1985', articuloNumero: '2', fragmento: 'Artículo 2. Las leyes no tendrán efecto retroactivo ni serán alterados los derechos adquiridos.' }];
  const result = verifyGeneratedCitations('Según la Ley 1183/1985, el Artículo 2 establece irretroactividad.', evidence);
  assert.equal(result.status, 'VERIFICADA');
  assert.equal(result.verified.length, 1);
  assert.equal(result.verified[0].evidence[0].articuloNumero, '2');
});

test('T5.6 detecta cita inexistente y elimina afirmación no respaldada', () => {
  const evidence = [{ titulo: 'Ley 1183/1985', numeroNorma: '1183/1985', fragmento: 'Artículo 2. Texto completo recuperado.' }];
  const text = 'La Ley 9999/2028 dispone libertad absoluta. Este texto no contiene esa norma.';
  const result = verifyGeneratedCitations(text, evidence);
  assert.ok(result.unverified.length >= 1);
  const cleaned = removeUnsupportedCitationClaims(text, result);
  assert.doesNotMatch(cleaned, /9999\/2028/);
});

test('T5.7 detecta cita parcialmente incorrecta', () => {
  const evidence = [{ titulo: 'Ley 1183/1985', numeroNorma: '1183/1985', articuloNumero: '2', fragmento: 'Artículo 2. Texto completo recuperado.' }];
  const result = verifyGeneratedCitations('La Ley 1183/1985 establece en el Artículo 999 una regla inexistente.', evidence);
  assert.ok(result.partiallyIncorrect.length >= 1);
  assert.equal(result.status, 'PENDIENTE_VERIFICACION');
});

test('T5.8 ausencia de evidencia es explícita', () => {
  const text = 'El Artículo 134 de la Constitución Nacional protege el amparo.';
  const result = verifyGeneratedCitations(text, []);
  assert.equal(result.status, 'SIN_EVIDENCIA');
  assert.ok(result.unverified.length >= 1);
});

test('T5.9 trazabilidad incluye documento, URL, vigencia y fragmento', () => {
  const evidence = [{ titulo: 'Código Civil', numeroNorma: '1/1985', tipoInstrumento: 'CODIGO', fragmento: 'Artículo 2. Texto íntegro.', urlProcedencia: 'https://www.bacn.gov.py/codigo-civil', estadoVigencia: 'NO_VERIFICADA', fragmentoHash: 'abc123' }];
  const result = verifyGeneratedCitations('El Código Civil, artículo 2, dispone lo indicado.', evidence);
  assert.equal(result.verified.length > 0, true);
  const audit = buildCitationAuditBlock(result);
  assert.match(audit, /Control posterior de citas/);
  assert.ok(result.verified[0].evidence[0].urlProcedencia);
  assert.ok(result.verified[0].evidence[0].fragmentoHash);
});

test('T5.10 rechaza coincidencias parciales de año y artículo', () => {
  const wrongYear = verifyGeneratedCitations('Según la Ley 1183/2028, el Artículo 20 aplica.', [{ titulo: 'Ley 1183/1985', numeroNorma: '1183/1985', fragmento: 'Artículo 20. Texto recuperado.' }]);
  assert.notEqual(wrongYear.status, 'VERIFICADA');

  const wrongArticle = verifyGeneratedCitations('La Ley 1183/1985 dispone en el Artículo 2.', [{ titulo: 'Ley 1183/1985', numeroNorma: '1183/1985', fragmento: 'Artículo 20. Texto recuperado.' }]);
  assert.notEqual(wrongArticle.status, 'VERIFICADA');
});

test('T5.11 exige que todos los artículos citados existan', () => {
  const result = verifyGeneratedCitations('La Ley 1183/1985 establece en los artículos 2 y 999.', [{ titulo: 'Ley 1183/1985', numeroNorma: '1183/1985', fragmento: 'Artículo 2. Texto recuperado.' }]);
  assert.notEqual(result.status, 'VERIFICADA');
  assert.ok(result.partiallyIncorrect.length >= 1 || result.unverified.length >= 1);
});

test('T5.12 integración con LexPY conserva trazabilidad y no expone caché privado', () => {
  const fs = require('node:fs');
  const lexpy = fs.readFileSync('server/services/lexpyService.js', 'utf8');
  assert.match(lexpy, /classifyLegalTask/);
  assert.match(lexpy, /verifyGeneratedCitations/);
  assert.match(lexpy, /routerJurídico/);
  assert.match(lexpy, /verificacionCitas/);
  assert.doesNotMatch(lexpy, /NormativaCache\.findOne/);

  const citations = extractCitations('Ley 1183/1985, artículo 2');
  assert.ok(citations.length >= 1);
});

test('T5.13 elimina citas no respaldadas completas sin mutilar abreviaturas ni formato', () => {
  const text = [
    'Introducción válida.',
    '1. Numeración conservada.',
    'La Ley 9999/2028, Arts. 86, 88 y concordantes (C.C.), establece esta regla.',
    'Título conservado',
    '- Según Arts. 5 y 6 del C.P.C., corresponde revisar el trámite.',
    'Referencia: Art. 2, Arts. 5 y 6, N° 3 y Nº 4; C.C., C.P.C., C.N., Inc. 1, ej. demostrativo.',
    '¿Se invocó el art. 134?',
  ].join('\n');
  const verification = verifyGeneratedCitations(text, []);
  const cleaned = removeUnsupportedCitationClaims(text, verification);

  assert.equal(cleaned, [
    'Introducción válida.',
    '1. Numeración conservada.',
    'Título conservado',
    '- Según Arts. 5 y 6 del C.P.C., corresponde revisar el trámite.',
    'Referencia: Art. 2, Arts. 5 y 6, N° 3 y Nº 4; C.C., C.P.C., C.N., Inc. 1, ej. demostrativo.',
    '¿Se invocó el art. 134?',
  ].join('\n'));
  assert.doesNotMatch(cleaned, /86, 88 y concordantes|\(\)|\)\s*$/);
});

test('T5.14 consolida variantes de una misma ley en el control posterior', () => {
  const verification = {
    citations: [{ raw: 'Ley 609/1995', articles: [] }],
    verified: [{ raw: 'Ley Nº 609/1995', articles: [] }],
    partiallyIncorrect: [],
    unverified: [{ raw: 'LEY 609/1995', articles: [] }],
  };
  const audit = buildCitationAuditBlock(verification);

  assert.equal((audit.match(/Ley Nº 609\/1995/g) || []).length, 1);
  assert.doesNotMatch(audit, /Se omitieron/);
  assert.doesNotMatch(audit, /⚠️|❌/);
});

test('T5.15 expande siglas legales para la consulta efectiva del RAG', () => {
  const expanded = expandirConsultaJuridica('Aplicación del C.C. y del C.P.C. al caso');

  assert.match(expanded, /Código Civil Paraguayo Ley 1183\/1985/);
  assert.match(expanded, /Código Procesal Civil Paraguayo Ley 1337\/1988/);
});

test('T5.16 no recupera aprendizajes validados de subtemas distintos', () => {
  assert.equal(esMismoSubtemaJuridico('problema de alquiler y acceso al departamento', 'caducidad de instancia por inactividad procesal'), false);
  assert.equal(esMismoSubtemaJuridico('inquilino sin acceso a su departamento', 'obstrucción de acceso a departamento en condominio'), true);
});
