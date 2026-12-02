const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

test('T2.6.1 Modelos Mongoose: select:false en binarios/IV/tag, default dinámico en ano e índices no destructivos', () => {
  const DocumentoExpediente = require('../../server/models/DocumentoExpediente');
  const Usuario = require('../../server/models/Usuario');
  const Expediente = require('../../server/models/Expediente');
  const SesionChat = require('../../server/models/SesionChat');
  const LexpyFuenteCache = require('../../server/models/LexpyFuenteCache');

  // 1. DocumentoExpediente.datos select:false + índice compuesto
  assert.equal(DocumentoExpediente.schema.path('datos').options.select, false, 'DocumentoExpediente.datos debe tener select:false');
  const docIndexes = DocumentoExpediente.schema.indexes();
  assert.ok(
    docIndexes.some(([fields]) => fields.expediente === 1 && fields.createdAt === -1),
    'DocumentoExpediente debe tener índice { expediente: 1, createdAt: -1 }'
  );

  // 2. Usuario csjCredentialsEncrypted.iv y tag select:false
  assert.equal(Usuario.schema.path('csjCredentialsEncrypted.iv').options.select, false);
  assert.equal(Usuario.schema.path('csjCredentialsEncrypted.tag').options.select, false);

  // 3. Expediente ano default es función + índices clave
  assert.equal(typeof Expediente.schema.path('ano').defaultValue, 'function', 'Expediente.ano default debe ser una función');
  const expIndexes = Expediente.schema.indexes();
  for (const campo of ['abogadoAsignado', 'creadoPor', 'compartidoCon', 'cliente', 'estado', 'numero']) {
    assert.ok(
      expIndexes.some(([fields]) => Object.prototype.hasOwnProperty.call(fields, campo)),
      `Expediente debe tener índice sobre ${campo}`
    );
  }

  // 4. SesionChat índice { usuario: 1, updatedAt: -1 }
  const chatIndexes = SesionChat.schema.indexes();
  assert.ok(
    chatIndexes.some(([fields]) => fields.usuario === 1 && fields.updatedAt === -1),
    'SesionChat debe tener índice { usuario: 1, updatedAt: -1 }'
  );

  // 5. LexpyFuenteCache índice TTL en expiraEn
  const cacheIndexes = LexpyFuenteCache.schema.indexes();
  assert.ok(
    cacheIndexes.some(([fields, opts]) => fields.expiraEn === 1 && opts?.expireAfterSeconds === 0),
    'LexpyFuenteCache debe tener índice TTL expireAfterSeconds: 0 en expiraEn'
  );
});

test('T2.6.2 errorHandler: convierte CastError y SyntaxError JSON en HTTP 400 (no 500)', () => {
  const { errorHandler } = require('../../server/middleware/errorHandler');

  function ejecutar(err) {
    let statusCode = null;
    let payload = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };
    errorHandler(err, {}, res, () => {});
    return { statusCode, payload };
  }

  const rCast = ejecutar({ name: 'CastError', path: '_id', value: 'invalido' });
  assert.equal(rCast.statusCode, 400);
  assert.equal(rCast.payload.success, false);

  const syntaxErr = new SyntaxError('Unexpected token');
  syntaxErr.status = 400;
  syntaxErr.body = '{mal}';
  const rJson = ejecutar(syntaxErr);
  assert.equal(rJson.statusCode, 400);
  assert.equal(rJson.payload.success, false);
});

test('T2.6.3 docker-compose.yml: credenciales Mongo consistentes y volumen persistente para /app/data', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');

  const matchRootUser = yml.match(/MONGO_INITDB_ROOT_USERNAME:\s*([^\s#]+)/);
  const matchDbUrl = yml.match(/DATABASE_URL:\s*\$\{DATABASE_URL:-mongodb:\/\/([^:]+):/);
  assert.ok(matchRootUser && matchDbUrl, 'Deben existir MONGO_INITDB_ROOT_USERNAME y DATABASE_URL');
  assert.equal(
    matchDbUrl[1],
    matchRootUser[1],
    `El usuario en DATABASE_URL (${matchDbUrl[1]}) debe coincidir con MONGO_INITDB_ROOT_USERNAME (${matchRootUser[1]})`
  );
  assert.match(yml, /\/app\/data/, 'El servicio app debe montar un volumen persistente para /app/data');
});
