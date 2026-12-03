const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.resolve(__dirname, '../../public');
const {
  buildContentSecurityPolicies,
  collectInlineScriptHashes,
} = require('../../server/config/contentSecurityPolicy');

test('T8.4 cada página HTML recibe una CSP con hashes y sin unsafe-inline para JavaScript', () => {
  const policies = buildContentSecurityPolicies(publicDir);
  assert.equal(policies.size, 13);

  for (const [file, policy] of policies) {
    const { directives, header, metrics } = policy;
    assert.ok(directives.scriptSrc.includes("'self'"), path.basename(file));
    assert.ok(directives.scriptSrc.includes("'unsafe-hashes'"), path.basename(file));
    assert.ok(directives.scriptSrcAttr.includes("'unsafe-hashes'"), path.basename(file));
    assert.ok(directives.scriptSrcElem.includes("'self'"), path.basename(file));
    assert.ok(!directives.scriptSrc.includes("'unsafe-inline'"), path.basename(file));
    assert.ok(!directives.scriptSrcAttr.includes("'unsafe-inline'"), path.basename(file));
    assert.ok(!directives.scriptSrcElem.includes("'unsafe-inline'"), path.basename(file));
    assert.ok(header.includes('object-src \'none\''), path.basename(file));
    assert.ok(Buffer.byteLength(header) < 4096, `${path.basename(file)} CSP header too large`);

    const { scriptHashes, handlerHashes } = collectInlineScriptHashes([file]);
    for (const hash of scriptHashes) assert.ok(directives.scriptSrcElem.includes(hash));
    for (const hash of handlerHashes) assert.ok(directives.scriptSrcAttr.includes(hash));
    assert.equal(metrics.inlineScriptCount, scriptHashes.length);
    assert.equal(metrics.inlineHandlerCount, handlerHashes.length);
  }
});

test('T8.5 CSP permite recursos locales y solo los orígenes requeridos para las fuentes', () => {
  const policies = buildContentSecurityPolicies(publicDir);
  const editor = [...policies.entries()].find(([file]) => path.basename(file) === 'editor.html')[1];

  assert.deepEqual(editor.directives.connectSrc, ["'self'"]);
  assert.ok(editor.directives.styleSrc.includes('https://fonts.googleapis.com'));
  assert.ok(editor.directives.fontSrc.includes('https://fonts.gstatic.com'));
  assert.ok(editor.directives.formAction.includes("'self'"));
  assert.ok(editor.directives.baseUri.includes("'self'"));
});

test('T8.6 el servidor activa Helmet y aplica la CSP específica al servir cada HTML', () => {
  const server = fs.readFileSync(path.resolve(__dirname, '../../server/server.js'), 'utf8');
  const dashboard = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');

  assert.match(server, /app\.use\(helmet\(\{\s*contentSecurityPolicy:\s*false\s*\}\)\)/);
  assert.match(server, /app\.use\(cors\(createCorsOptions\(\)\)\)/);
  assert.match(server, /contentSecurityPolicies\.get\(path\.resolve\(rutaArchivo\)\)/);
  assert.match(dashboard, /href="#"\s+onclick="event\.preventDefault\(\);/);
  assert.doesNotMatch(dashboard, /javascript:/i);
});
