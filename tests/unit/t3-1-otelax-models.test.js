const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const OtelaxDocumento = require('../../server/models/OtelaxDocumento');
const OtelaxFragmento = require('../../server/models/OtelaxFragmento');

test('T3.1.1 OtelaxDocumento: contiene los 14 metadatos jurídicos, defaults conservadores y campos de aislamiento', () => {
  const doc = new OtelaxDocumento({
    claveCanon: 'leyes/ley-1183-1985.md',
    titulo: 'Código Civil Paraguayo',
    contentHash: 'abc123',
  });

  // Defaults obligatorios: nunca auto-aprobar ni auto-marcar vigente
  assert.equal(doc.estadoVerificacion, 'PENDIENTE_REVISION');
  assert.equal(doc.estadoVigencia, 'NO_VERIFICADA');
  assert.equal(doc.jurisdiccion, 'Paraguay');
  assert.equal(doc.esFichaExpediente, false);
  assert.equal(doc.versionActual, 1);

  const camposEsperados = [
    'tipoInstrumento',
    'numeroNorma',
    'anioNorma',
    'institucionEmisora',
    'fechaPromulgacion',
    'fechaPublicacion',
    'articulosIncluidos',
    'materiaJuridica',
    'jurisdiccion',
    'fuenteOriginal',
    'urlProcedencia',
    'fechaConsulta',
    'estadoVerificacion',
    'estadoVigencia',
    'relacionesNormativas.modificaA',
    'relacionesNormativas.derogaA',
    'relacionesNormativas.concordancias',
    'visibilidad',
    'estudioId',
    'usuarioPropietario',
    'esFichaExpediente',
    'historialVersiones',
  ];

  for (const campo of camposEsperados) {
    assert.ok(OtelaxDocumento.schema.path(campo), `Falta campo obligatorio ${campo} en OtelaxDocumento`);
  }
});

test('T3.1.2 OtelaxFragmento: incluye estructura jurídica, ACL replicada, embedding e índice de texto', () => {
  const frag = new OtelaxFragmento({
    documentoId: new mongoose.Types.ObjectId(),
    claveCanonDocumento: 'leyes/ley-1183-1985.md',
    versionDocumento: 1,
    orden: 0,
    fragmentoHash: 'hash1',
    texto: 'Art. 2.- Las leyes disponen para el futuro.',
    tituloDocumento: 'Código Civil Paraguayo',
  });

  assert.equal(frag.estadoVerificacion, 'PENDIENTE_REVISION');
  assert.equal(frag.estadoVigencia, 'NO_VERIFICADA');
  assert.equal(frag.esFichaExpediente, false);
  assert.equal(frag.embeddingDim, 256);

  const indexes = OtelaxFragmento.schema.indexes();
  assert.ok(
    indexes.some(([fields]) => fields.visibilidad === 1 && fields.estudioId === 1 && fields.estadoVerificacion === 1),
    'Debe tener índice compuesto ACL + estadoVerificacion'
  );
  assert.ok(
    indexes.some(([fields]) => fields.texto === 'text'),
    'Debe tener índice de texto para búsqueda léxica MongoDB'
  );
});
