const test = require('node:test');
const assert = require('node:assert/strict');

const {
  verifyGeneratedCitations,
  removeUnsupportedCitationClaims,
  sanearCitaciones,
  buildCitationAuditBlock,
} = require('../../server/services/citationVerifierService');
const editorService = require('../../server/services/editorService');
const { limpiarCadenaDePensamiento } = require('../../server/services/aiProviderService');

// Respuesta forense típica del motor: todas las oraciones relevantes citan normas.
// Con evidencia recuperada parcial, el saneador antiguo eliminaba el 100% del contenido.
const RESPUESTA_FORENSE_CITADA = [
  'El plazo para contestar la demanda es de nueve días conforme al Código Procesal Civil.',
  'La Ley 1337/1988 regula el proceso de conocimiento y sus plazos procesales.',
  'El artículo 235 del Código Procesal Civil impone la carga de la prueba al actor.',
].join(' ');

test('T7.1 conserva la respuesta cuando el saneo de citas la vaciaría y marca los pendientes', () => {
  const verificacion = verifyGeneratedCitations(RESPUESTA_FORENSE_CITADA, []);
  // Comportamiento histórico del filtro: elimina todas las oraciones citadas (respuesta vacía).
  assert.equal(removeUnsupportedCitationClaims(RESPUESTA_FORENSE_CITADA, verificacion).trim(), '');

  const saneado = sanearCitaciones(RESPUESTA_FORENSE_CITADA, verificacion);
  assert.ok(saneado.texto.trim().length > 0, 'la respuesta nunca debe quedar vacía');
  assert.equal(saneado.motivo, 'CITAS_MARCADAS');
  assert.ok(saneado.citasMarcadas >= 2, 'debe marcar cada cita sin respaldo');
  assert.match(saneado.texto, /El plazo para contestar la demanda es de nueve días/);
  assert.match(saneado.texto, /CITA PENDIENTE DE VERIFICACIÓN/);
  // Ninguna referencia inventada sobrevive en el texto entregable.
  assert.doesNotMatch(saneado.texto, /1337\/1988/);
  assert.doesNotMatch(saneado.texto, /artículo 235/i);
});

test('T7.2 elimina citas falsas puntuales cuando la retención de texto es alta', () => {
  const texto = [
    'El objeto del proceso es el cobro de pesos.',
    'El actor acompaña el titulo ejecutivo con la planilla de liquidacion.',
    'El demandado fue constituido en mora por intimacion extrajudicial.',
    'La pretension se funda en los hechos expuestos en el libelo inicial.',
    'Se ofrece prueba documental y confesoria en la etapa procesal oportuna.',
    'La Ley 9999/2028 dispone libertad absoluta para el deudor.',
  ].join(' ');
  const verificacion = verifyGeneratedCitations(texto, []);
  const saneado = sanearCitaciones(texto, verificacion);

  assert.equal(saneado.omisionesAplicadas, true);
  assert.equal(saneado.motivo, 'OMISIONES_APLICADAS');
  assert.equal(saneado.citasMarcadas, 0);
  assert.doesNotMatch(saneado.texto, /9999\/2028/);
  assert.match(saneado.texto, /El objeto del proceso es el cobro de pesos/);
  assert.ok(saneado.retenido >= 0.6 && saneado.retenido <= 1);
});

test('T7.3 el bloque de auditoría distingue omitir, marcar y conservar', () => {
  const verificacion = verifyGeneratedCitations(RESPUESTA_FORENSE_CITADA, []);

  const conOmision = buildCitationAuditBlock(verificacion);
  assert.match(conOmision, /Se omitieron \d+ cita/);

  const conMarcas = buildCitationAuditBlock(verificacion, { omitidas: false, marcadas: 2 });
  assert.match(conMarcas, /sustituidas por/);
  assert.match(conMarcas, /CITA PENDIENTE DE VERIFICACIÓN/);
  assert.doesNotMatch(conMarcas, /Se omitieron/);

  const conservado = buildCitationAuditBlock(verificacion, { omitidas: false, marcadas: 0 });
  assert.match(conservado, /el texto se conservó íntegro/);
});

test('T7.4 no inventa auditoría cuando la respuesta carece de citas', () => {
  const verificacion = verifyGeneratedCitations('Se remiten las actuaciones al juzgado interviniente.', []);
  assert.equal(verificacion.citations.length, 0);
  assert.match(buildCitationAuditBlock(verificacion), /Sin citas jurídicas explícitas detectadas/);
});

test('T7.5 sanearCitaciones tolera entradas vacías sin lanzar excepciones', () => {
  const verificacion = verifyGeneratedCitations('', []);
  const saneado = sanearCitaciones('', verificacion);
  assert.equal(saneado.texto, '');
  assert.equal(saneado.motivo, 'SIN_TEXTO');
});

test('T7.6 el editor no entrega escritos mutilados cuando la evidencia es insuficiente', () => {
  // Reproduce el incidente real: el asistente del editor devolvió 104 caracteres porque
  // el filtro de citas eliminó todas las oraciones fundamentadas.
  const escrito = [
    'PETITORIO:',
    'Por lo expuesto, solicito se haga lugar a la demanda con costas.',
    'Fundo la pretensión en el artículo 235 del Código Procesal Civil.',
    'La Ley 1337/1988 rige el proceso de conocimiento y sus plazos.',
  ].join('\n');

  const resultado = editorService.prepararResultadoConVerificacion(escrito, []);

  assert.ok(resultado.textoEscrito.trim().length > 0);
  assert.match(resultado.textoEscrito, /solicito se haga lugar a la demanda con costas/);
  assert.doesNotMatch(resultado.textoEscrito, /1337\/1988/);
  assert.match(resultado.textoEscrito, /CITA PENDIENTE DE VERIFICACIÓN/);
  assert.equal(resultado.controlCitas.status, 'SIN_EVIDENCIA');
  assert.equal(resultado.controlCitas.textoConservado, true);
  assert.ok(resultado.controlCitas.citasMarcadas >= 1);
  assert.match(resultado.controlCitas.bloqueAuditoria, /verificar y completar antes de presentar/);
});

test('T7.7 elimina la cadena de pensamiento delimitada y conserva la respuesta', () => {
  const respuesta = '<thinking>El usuario pregunta por el plazo. Debo buscar el art. 222.</thinking>\nEl plazo para contestar la demanda es de diez y ocho días (art. 222 del Código Procesal Civil).';
  const limpio = limpiarCadenaDePensamiento(respuesta);

  assert.doesNotMatch(limpio, /<thinking>|Debo buscar el art/);
  assert.match(limpio, /diez y ocho días \(art\. 222 del Código Procesal Civil\)/);
});

test('T7.8 descarta el preámbulo de razonamiento solo con separador explícito de respuesta', () => {
  const conSeparador = [
    "Here's a thinking process:",
    '1. Analyze the input. 2. Identify the applicable article.',
    '',
    'Respuesta final:',
    'El plazo para contestar la demanda en el proceso de conocimiento es de diez y ocho días, conforme al artículo 222 del Código Procesal Civil paraguayo, y debe computarse desde la notificación del traslado.',
  ].join('\n');
  const limpio = limpiarCadenaDePensamiento(conSeparador);
  assert.doesNotMatch(limpio, /thinking process|Analyze the input/i);
  assert.match(limpio, /^El plazo para contestar la demanda/);

  // Sin separador declarado no se recorta nada: es preferible mostrar el texto
  // completo antes que arriesgar la pérdida de contenido jurídico.
  const sinSeparador = "Here's a thinking process: el caso trata de un cobro de pesos y el actor acompaña titulo ejecutivo, por lo que corresponde analizar la via procesal adecuada.";
  assert.equal(limpiarCadenaDePensamiento(sinSeparador), sinSeparador);
});

test('T7.9 la limpieza de razonamiento nunca devuelve vacío ni altera texto limpio', () => {
  const soloBloque = '<thinking>razonamiento interno sin respuesta</thinking>';
  assert.equal(limpiarCadenaDePensamiento(soloBloque), soloBloque);

  const escrito = 'PETITORIO: Por lo expuesto, solicito se haga lugar a la demanda con costas.\n\nFundo la pretensión en el artículo 235 del Código Procesal Civil.';
  assert.equal(limpiarCadenaDePensamiento(escrito), escrito);

  assert.equal(limpiarCadenaDePensamiento(null), null);
  assert.equal(limpiarCadenaDePensamiento('   '), '   ');
});
