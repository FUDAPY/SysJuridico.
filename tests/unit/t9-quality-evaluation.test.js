const test = require('node:test');
const assert = require('node:assert/strict');

const {
  verifyGeneratedCitations,
  removeUnsupportedCitationClaims,
  buildCitationAuditBlock,
} = require('../../server/services/citationVerifierService');
const { classifyLegalTask } = require('../../server/services/legalTaskRouterService');

const evidenciaLey1183 = [{
  titulo: 'Ley 1183/1985',
  numeroNorma: '1183/1985',
  articuloNumero: '2',
  fragmento: 'Artículo 2. Texto de evidencia para probar la correspondencia de una cita.',
  urlProcedencia: 'https://fuente.example.test/ley-1183-1985',
  estadoVerificacion: 'VERIFICADO_HUMANO',
  estadoVigencia: 'NO_VERIFICADA',
  fragmentoId: 'fragmento-1183-2',
  fragmentoHash: 'hash-1183-2',
}];

test('T9.1 el benchmark distingue citas correctas, incorrectas y sin evidencia', () => {
  const casos = [
    {
      nombre: 'cita exacta',
      texto: 'La Ley 1183/1985, artículo 2, contiene la disposición.',
      evidencia: evidenciaLey1183,
      esperado: 'VERIFICADA',
    },
    {
      nombre: 'año incorrecto',
      texto: 'La Ley 1183/2028, artículo 2, contiene la disposición.',
      evidencia: evidenciaLey1183,
      esperado: 'PENDIENTE_VERIFICACION',
    },
    {
      nombre: 'artículo incorrecto',
      texto: 'La Ley 1183/1985, artículo 20, contiene la disposición.',
      evidencia: evidenciaLey1183,
      esperado: 'PENDIENTE_VERIFICACION',
    },
    {
      nombre: 'artículos parcialmente incorrectos',
      texto: 'La Ley 1183/1985 establece los artículos 2 y 999.',
      evidencia: evidenciaLey1183,
      esperado: 'PENDIENTE_VERIFICACION',
    },
    {
      nombre: 'norma ausente del conjunto de evidencia',
      texto: 'La Ley 9999/2028, artículo 4, concede el beneficio.',
      evidencia: evidenciaLey1183,
      esperado: 'PENDIENTE_VERIFICACION',
    },
    {
      nombre: 'ausencia total de evidencia',
      texto: 'La Ley 9999/2028, artículo 4, concede el beneficio.',
      evidencia: [],
      esperado: 'SIN_EVIDENCIA',
    },
  ];

  let disposicionesCorrectas = 0;
  for (const caso of casos) {
    const resultado = verifyGeneratedCitations(caso.texto, caso.evidencia);
    assert.equal(resultado.status, caso.esperado, `Caso: ${caso.nombre}`);
    disposicionesCorrectas += 1;
  }

  assert.equal(disposicionesCorrectas, casos.length);
  console.log(`[Eval T9 citas] Disposición correcta=${disposicionesCorrectas}/${casos.length}`);
});

test('T9.2 el benchmark mantiene la advertencia de vigencia y la trazabilidad', () => {
  const evidenciaModificada = [{
    ...evidenciaLey1183[0],
    estadoVigencia: 'MODIFICADA_PARCIALMENTE',
  }];
  const resultado = verifyGeneratedCitations(
    'La Ley 1183/1985, artículo 2, contiene la disposición.',
    evidenciaModificada
  );

  assert.equal(resultado.status, 'VERIFICADA');
  assert.equal(resultado.verified[0].evidence[0].estadoVigencia, 'MODIFICADA_PARCIALMENTE');
  assert.equal(resultado.verified[0].evidence[0].fragmentoId, 'fragmento-1183-2');
  assert.equal(resultado.verified[0].evidence[0].fragmentoHash, 'hash-1183-2');
  assert.match(buildCitationAuditBlock(resultado), /respaldada por evidencia recuperada/);
});

test('T9.3 los enunciados con citas no respaldadas se excluyen y el router selecciona el flujo', () => {
  const texto = 'La Ley 1183/1985, artículo 2, consta en evidencia. La Ley 9999/2028 crea una obligación.';
  const verificacion = verifyGeneratedCitations(texto, evidenciaLey1183);
  const limpio = removeUnsupportedCitationClaims(texto, verificacion);

  assert.match(limpio, /1183\/1985/);
  assert.doesNotMatch(limpio, /9999\/2028/);
  assert.equal(classifyLegalTask({ pregunta: 'Busca jurisprudencia sobre responsabilidad civil' }).task, 'JURISPRUDENCIA');
  assert.equal(classifyLegalTask({ pregunta: 'Redacta un recurso de apelación', modo: 'MODO_EDITOR' }).task, 'ESCRITOS');
});
