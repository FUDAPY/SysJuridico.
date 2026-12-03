const test = require('node:test');
const assert = require('node:assert/strict');

const { createCorsOptions, getAllowedOrigins } = require('../../server/config/corsOptions');
const { puedeAccederDocumento } = require('../../server/services/otelaxDocumentAccessService');
const { parseAuthorizedIds } = require('../../server/services/otelaxWisdomService');

test('CORS only allows configured production origins and localhost in development', () => {
  const production = createCorsOptions({
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://legal.example,https://admin.example',
  });
  const decisions = [];
  production.origin('https://legal.example', (_error, allowed) => decisions.push(allowed));
  production.origin('https://attacker.example', (_error, allowed) => decisions.push(allowed));
  production.origin(undefined, (_error, allowed) => decisions.push(allowed));

  assert.deepEqual(decisions, [true, false, true]);
  assert.equal(production.credentials, true);
  assert.equal(getAllowedOrigins({ NODE_ENV: 'development' }).has('http://localhost:5173'), true);
});

test('private Otelax documents require matching study or explicit authorization', () => {
  const userA = { _id: 'user-a', estudioId: 'study-a', rol: 'admin' };
  const userB = { _id: 'user-b', estudioId: 'study-b', rol: 'admin' };
  const privateStudyDocument = { visibilidad: 'PRIVADO_ESTUDIO', estudioId: 'study-a' };
  const legacyDocument = { visibilidad: 'PRIVADO_ESTUDIO', estudioId: null };
  const privateUserDocument = {
    visibilidad: 'PRIVADO_USUARIO',
    usuarioPropietario: 'user-a',
  };

  assert.equal(puedeAccederDocumento(userA, privateStudyDocument), true);
  assert.equal(puedeAccederDocumento(userB, privateStudyDocument), false);
  assert.equal(puedeAccederDocumento(userA, legacyDocument), false);
  assert.equal(puedeAccederDocumento(userA, privateUserDocument), true);
  assert.equal(puedeAccederDocumento(userB, privateUserDocument), false);
  assert.equal(puedeAccederDocumento(userB, {
    ...privateStudyDocument,
    usuariosAutorizados: ['user-b'],
  }), true);
});

test('Otelax authorized-user metadata round-trips from its Markdown representation', () => {
  assert.deepEqual(parseAuthorizedIds('user-a,user-b'), ['user-a', 'user-b']);
  assert.deepEqual(parseAuthorizedIds(['user-a', 'user-b']), ['user-a', 'user-b']);
  assert.deepEqual(parseAuthorizedIds(''), []);
});
