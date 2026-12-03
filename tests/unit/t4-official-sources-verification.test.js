const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const official = require('../../server/services/officialLegalSourcesService');
const { extraerMetadatosJuridicos } = require('../../server/services/otelaxChunkerService');

test('T4.1 dominio oficial permitido y rechazo de procedencia externa', () => {
  assert.equal(official.validateOfficialUrl('https://www.bacn.gov.py/leyes/1', 'bacn').valido, true);
  assert.equal(official.validateOfficialUrl('https://evil.example/ley', 'bacn').valido, false);
  assert.equal(official.validateOfficialUrl('http://www.bacn.gov.py/leyes/1', 'bacn').valido, false);
});

test('T4.2 limpieza elimina scripts y contenido activo del documento externo', () => {
  const html = '<html><body><script>alert(1)</script><style>x{}</style><h1>Ley 1/2024</h1><p>Texto íntegro verificable</p><iframe src="https://evil.example"></iframe></body></html>';
  const clean = official.cleanDocumentText(html);
  assert.match(clean, /Ley 1\/2024/);
  assert.match(clean, /Texto íntegro verificable/);
  assert.doesNotMatch(clean, /alert|evil\.example|<script|<iframe/i);
});

test('T4.3 detección de derogación, modificación y concordancias', () => {
  const r = official.detectRelations('La presente ley modifica la Ley 1234/2020 y deroga la Ley 99/1999. Concordancia con Decreto 10/2022.');
  assert.equal(r.modificada, true);
  assert.equal(r.derogada, true);
  assert.ok(r.concordancias.some((x) => /1234/.test(x)));
});

test('T4.4 comparación íntegra de versiones', () => {
  const same = official.compareDocumentVersions('Artículo 1: texto', 'Artículo 1: texto');
  const changed = official.compareDocumentVersions('Artículo 1: texto', 'Artículo 1: texto modificado');
  assert.equal(same.changed, false);
  assert.equal(changed.changed, true);
  assert.notEqual(changed.previousHash, changed.currentHash);
});

test('T4.5 metadatos evidenciales y regla estricta de vigencia', () => {
  const meta = extraerMetadatosJuridicos({
    metadata: { tipo: 'LEY', numero_norma: '1234/2020', fuente: 'BACN', url_fuente: 'https://www.bacn.gov.py/leyes/1234', estadoFuente: 'OFICIAL_RECUPERADA', estado_revision: 'PENDIENTE_REVISION', httpStatus: '200', vigencia: 'vigente' },
    contenido: 'Ley N.º 1234/2020\nPromulgada el 1 de enero de 2020.',
    relPath: 'acervo/ley.md',
  });
  assert.equal(meta.estadoVigencia, 'NO_VERIFICADA');
  assert.equal(meta.evidenciaRecuperacion.estadoFuente, 'OFICIAL_RECUPERADA');
  assert.equal(meta.evidenciaRecuperacion.httpStatus, 200);
  assert.ok(meta.evidenciaRecuperacion.hashTexto);
});

test('T4.6 fuente inaccesible no genera contenido placebo', async () => {
  const axios = require('axios');
  const original = axios.get;
  axios.get = async () => ({ status: 503, data: '<html></html>' });
  try {
    const r = await official.retrieveOfficialSource('gaceta', 'xyz', { retries: 0 });
    assert.equal(r.disponible, false);
    assert.equal(r.httpStatus, 503);
  } finally {
    axios.get = original;
  }
});

test('T4.7 script de ingesta exige staging explícito', () => {
  const src = fs.readFileSync('scripts/ingest-otelax-hybrid.js', 'utf8');
  assert.match(src, /STAGING_DATABASE_CONFIRMED/);
  assert.match(src, /STAGING_DATABASE_URL/);
  assert.match(src, /colecciones staging no están vacías/);
});

test('T4.8 caché normativa y fallback legado no pueden mezclar ACL', () => {
  const lexpy = fs.readFileSync('server/services/lexpyService.js', 'utf8');
  assert.match(lexpy, /Caché normativa deshabilitada/);
  assert.match(lexpy, /No se usa el motor legado sin contexto ACL/);
  assert.doesNotMatch(lexpy, /NormativaCache\.findOne/);
});

test('T4.9 búsqueda de ruta exige motor híbrido con usuario/rol y rechaza visibilidad externa', () => {
  const route = fs.readFileSync('server/routes/otelaxWisdom.routes.js', 'utf8');
  assert.match(route, /buscarHibridoOtelaxWisdom/);
  assert.match(route, /usuarioId:\s*req\.user/);
  assert.doesNotMatch(route, /buscarEnOtelaxWisdom\(q/);
});

test('T4.10 ACL híbrida separa estudio, usuario y visibilidad', () => {
  const { construirFiltroACL, cumpleACLFragmento } = require('../../server/services/otelaxHybridRagService');
  const filtroA = construirFiltroACL({ usuarioId: '507f1f77bcf86cd799439011', estudioId: '507f1f77bcf86cd799439021' });
  assert.ok(filtroA.$or.some((x) => x.visibilidad === 'PRIVADO_ESTUDIO' && String(x.estudioId) === '507f1f77bcf86cd799439021'));
  assert.equal(cumpleACLFragmento({ esFichaExpediente: false, estadoVerificacion: 'APROBADO', visibilidad: 'PRIVADO_ESTUDIO', estudioId: '507f1f77bcf86cd799439022' }, { usuarioId: '507f1f77bcf86cd799439011', estudioId: '507f1f77bcf86cd799439021' }), false);
  assert.equal(cumpleACLFragmento({ esFichaExpediente: true, estadoVerificacion: 'APROBADO', visibilidad: 'PUBLICO_ACERVO' }, { usuarioId: '507f1f77bcf86cd799439011', estudioId: '507f1f77bcf86cd799439021' }), false);
});
