const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('T8.1 las carátulas remotas se insertan como texto, no como HTML', () => {
  const editor = fs.readFileSync(
    path.resolve(__dirname, '../../public/js/editor.js'),
    'utf8'
  );
  const inicio = editor.indexOf('const poblarSelectorExpedientes');
  const fin = editor.indexOf('// Parámetro en URL', inicio);
  const renderExpedientes = editor.slice(inicio, fin);

  assert.notEqual(inicio, -1);
  assert.notEqual(fin, -1);
  assert.match(renderExpedientes, /document\.createElement\('option'\)/);
  assert.match(renderExpedientes, /opcion\.textContent\s*=/);
  assert.doesNotMatch(renderExpedientes, /innerHTML/);
  assert.doesNotMatch(renderExpedientes, /<option[^>]*\$\{/);
});

test('T8.2 los embeddings del Editor fuerzan ejecución local aunque haya proveedor externo', async () => {
  const axios = require('axios');
  const { generarEmbedding, MODELO_LOCAL } = require('../../server/services/otelaxEmbeddingService');
  const anteriorProvider = process.env.OTELAX_EMBEDDING_PROVIDER;
  const anteriorUrl = process.env.OTELAX_EMBEDDING_URL;
  const postOriginal = axios.post;
  let llamadasExternas = 0;

  process.env.OTELAX_EMBEDDING_PROVIDER = 'openai_compatible';
  process.env.OTELAX_EMBEDDING_URL = 'https://embedding.example.test';
  axios.post = async () => {
    llamadasExternas += 1;
    throw new Error('No debe invocarse el proveedor remoto para texto privado.');
  };

  try {
    const resultado = await generarEmbedding('contenido privado del expediente', { forceLocal: true });
    assert.equal(resultado.model, MODELO_LOCAL);
    assert.equal(llamadasExternas, 0);
  } finally {
    axios.post = postOriginal;
    if (anteriorProvider === undefined) delete process.env.OTELAX_EMBEDDING_PROVIDER;
    else process.env.OTELAX_EMBEDDING_PROVIDER = anteriorProvider;
    if (anteriorUrl === undefined) delete process.env.OTELAX_EMBEDDING_URL;
    else process.env.OTELAX_EMBEDDING_URL = anteriorUrl;
  }
});

test('T8.3 la ingesta privada calcula embeddings localmente', async () => {
  const axios = require('axios');
  const { ingestarDocumentoOtelax, crearStoreMemoria } = require('../../server/services/otelaxIngestionService');
  const anteriorProvider = process.env.OTELAX_EMBEDDING_PROVIDER;
  const anteriorUrl = process.env.OTELAX_EMBEDDING_URL;
  const postOriginal = axios.post;
  let llamadasExternas = 0;
  const store = crearStoreMemoria();

  process.env.OTELAX_EMBEDDING_PROVIDER = 'openai_compatible';
  process.env.OTELAX_EMBEDDING_URL = 'https://embedding.example.test';
  axios.post = async () => {
    llamadasExternas += 1;
    throw new Error('La ingesta privada no debe invocar proveedores remotos.');
  };

  try {
    const resultado = await ingestarDocumentoOtelax({
      claveCanon: 'expediente-privado-prueba',
      contenido: '# Documento privado\n\nArtículo 1. Contenido privado suficiente para generar el fragmento local.',
      metadata: { visibilidad: 'PRIVADO_ESTUDIO' },
      estudioId: 'estudio-prueba',
      store,
    });

    assert.equal(resultado.accion, 'CREADO');
    assert.equal(llamadasExternas, 0);
    assert.ok(store.fragmentos.length > 0);
    assert.ok(store.fragmentos.every((fragmento) => fragmento.embeddingModel === 'local_semantic_v1'));
  } finally {
    axios.post = postOriginal;
    if (anteriorProvider === undefined) delete process.env.OTELAX_EMBEDDING_PROVIDER;
    else process.env.OTELAX_EMBEDDING_PROVIDER = anteriorProvider;
    if (anteriorUrl === undefined) delete process.env.OTELAX_EMBEDDING_URL;
    else process.env.OTELAX_EMBEDDING_URL = anteriorUrl;
  }
});
