const test = require('node:test');
const assert = require('node:assert/strict');

const {
  fragmentarDocumentoJuridico,
  extraerMetadatosJuridicos,
  limpiarUrl,
  clasificarEstadoVigencia,
} = require('../../server/services/otelaxChunkerService');
const {
  generarEmbeddingLocal,
  similitudCoseno,
} = require('../../server/services/otelaxEmbeddingService');

test('T3.2.1 Fragmentador jurídico: respeta jerarquía, artículos, incisos, numerales y separa texto normativo de doctrina', () => {
  const docMd = `
# Acordada N° 1233/2018 — Notificación electrónica

## Resumen y Alcance práctico
Esta acordada explica la implementación práctica en juzgados civiles.

## Parte resolutiva

### CAPÍTULO I — DISPOSICIONES GENERALES

**Artículo 1.** Disponer la ampliación de la notificación electrónica aplicando la Acordada N° 1107/2016.
Se exceptúan las siguientes:
- a) la que dispone el traslado de la demanda;
- b) la comunicación a personas extrañas al proceso;
- c) los casos establecidos por el Magistrado.

**Artículo 2.** La implementación regirá a los 30 días posteriores a la promulgación.
1. Comunicar a la Dirección de Comunicaciones.
2. Publicar en la web oficial del Poder Judicial.
`;

  const frags = fragmentarDocumentoJuridico(docMd, { tipoInstrumento: 'ACORDADA' });
  assert.ok(frags.length >= 3, `Se esperaban >= 3 fragmentos, se obtuvieron ${frags.length}`);

  const fragResumen = frags.find((f) => f.texto.includes('implementación práctica'));
  assert.ok(fragResumen);
  assert.equal(fragResumen.naturalezaContenido, 'INTERPRETACION_DOCTRINARIA');

  const art1 = frags.find((f) => f.articuloNumero === '1');
  assert.ok(art1, 'Debe detectar Art. 1 por separado');
  assert.equal(art1.articuloEtiqueta, 'Art. 1');
  assert.equal(art1.naturalezaContenido, 'TEXTO_NORMATIVO');
  assert.deepEqual(art1.incisos.sort(), ['a', 'b', 'c']);
  assert.match(art1.jerarquiaSeccion, /CAPÍTULO I/i);
  assert.ok(art1.citasDetectadas.some((c) => /1107\/2016/.test(c)), 'Debe detectar cita a Acordada 1107/2016');

  const art2 = frags.find((f) => f.articuloNumero === '2');
  assert.ok(art2, 'Debe detectar Art. 2 por separado sin mezclarlo con Art. 1');
  assert.equal(art2.texto.includes('Artículo 1'), false);
  assert.deepEqual(art2.numerales.sort(), ['1', '2']);
});

test('T3.2.2 Metadatos jurídicos: extrae los 14 campos, limpia URL escapada y nunca auto-marca vigente sin verificación humana', () => {
  assert.equal(
    limpiarUrl('\\"https://www.pj.gov.py/images/contenido/acordadas/acordada1233.pdf\\"'),
    'https://www.pj.gov.py/images/contenido/acordadas/acordada1233.pdf'
  );

  // Regla estricta: fuente web automática o pendiente de revisión => NO_VERIFICADA
  assert.equal(
    clasificarEstadoVigencia({
      rawVigencia: 'Vigente',
      estadoVerificacion: 'PENDIENTE_REVISION',
      origen: 'WEB_INSTITUCIONAL_AUTO',
    }),
    'NO_VERIFICADA'
  );

  const meta = extraerMetadatosJuridicos({
    metadata: {
      titulo: 'Código Civil (Ley N° 1183/1985)',
      tipo: 'CODIGO',
      fuero: 'CIVIL Y COMERCIAL',
      numero_norma: 'Ley N° 1183/1985',
      fuente: 'BACN — Biblioteca y Archivo del Congreso de la Nación',
      url_fuente: '\\"https://www.bacn.gov.py/leyes-paraguayas/5293/ley-n-1183-codigo-civil\\"',
      vigencia: 'Vigente con reforma parcial Ley N° 1/1992',
      estado_revision: 'APROBADO',
      origen: 'REPO_GITHUB_ZETTI',
    },
    contenido: 'Promulgado el 23 de diciembre de 1985. Modificada por Ley N° 1/1992.',
    relPath: 'acervo/CIVIL Y COMERCIAL/Codigos/codigo-civil.md',
  });

  assert.equal(meta.tipoInstrumento, 'CODIGO');
  assert.equal(meta.anioNorma, 1985);
  assert.equal(meta.jurisdiccion, 'Paraguay');
  assert.match(meta.institucionEmisora, /Congreso Nacional/i);
  assert.equal(meta.urlProcedencia, 'https://www.bacn.gov.py/leyes-paraguayas/5293/ley-n-1183-codigo-civil');
  assert.ok(meta.fechaPromulgacion instanceof Date);
  assert.equal(meta.estadoVigencia, 'VIGENTE_VERIFICADA');
  assert.ok(meta.relacionesNormativas.modificadoPor.some((r) => /1\/1992/.test(r)));
});

test('T3.2.3 Embeddings semánticos locales: aproxima sinónimos jurídicos paraguayos y separa temas no relacionados', () => {
  const embConsultaUsucapion = generarEmbeddingLocal('prescripción adquisitiva veinteañal de propiedad inmueble');
  const embDocUsucapion = generarEmbeddingLocal('Usucapión de dominio por posesión continua con ánimo de dueño');
  const embDocPenal = generarEmbeddingLocal('Prisión preventiva del imputado por peligro de fuga en causa penal');

  const simRelacionada = similitudCoseno(embConsultaUsucapion, embDocUsucapion);
  const simNoRelacionada = similitudCoseno(embConsultaUsucapion, embDocPenal);

  assert.ok(
    simRelacionada > 0.35,
    `Similitud semántica esperada > 0.35 para sinónimos jurídicos, obtenida: ${simRelacionada}`
  );
  assert.ok(
    simRelacionada > simNoRelacionada + 0.25,
    `Relacionada (${simRelacionada}) debe superar ampliamente a no relacionada (${simNoRelacionada})`
  );
});
