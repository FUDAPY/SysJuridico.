const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const publicDir = path.resolve(__dirname, '../../public');
const {
  buildContentSecurityPolicies,
  collectInlineScriptHashes,
} = require('../../server/config/contentSecurityPolicy');

test('T8.4 cada página HTML recibe una CSP con hashes y sin unsafe-inline para JavaScript', () => {
  const policies = buildContentSecurityPolicies(publicDir);
  // 13 páginas de la aplicación + offline.html (fallback del Service Worker 3.0).
  assert.equal(policies.size, 14);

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

test('T8.7 no se permiten atributos de eventos inline en JavaScript del frontend', () => {
  const archivos = [];
  function recorrer(directorio) {
    for (const entry of fs.readdirSync(directorio, { withFileTypes: true })) {
      const archivo = path.join(directorio, entry.name);
      if (entry.isDirectory()) recorrer(archivo);
      else if (entry.isFile() && entry.name.endsWith('.js')) archivos.push(archivo);
    }
  }

  recorrer(publicDir);
  const atributoEventoInline = /(?:^|\s)on[a-z]+\s*=/i;
  const hallazgos = archivos.flatMap((archivo) => {
    const contenido = fs.readFileSync(archivo, 'utf8');
    return atributoEventoInline.test(contenido) ? [path.relative(publicDir, archivo)] : [];
  });

  assert.deepEqual(hallazgos, [], `Atributos de evento inline encontrados en: ${hallazgos.join(', ')}`);
});

test('T8.8 los hashes de handlers HTML se calculan sobre el valor decodificado de entidades', () => {
  const directorioTemporal = fs.mkdtempSync(path.join(os.tmpdir(), 'sysjuridico-csp-'));
  const archivoTemporal = path.join(directorioTemporal, 'entidades.html');
  const handlerDecodificado = `decir("A&B's")`;
  const hashEsperado = `'sha256-${crypto.createHash('sha256').update(handlerDecodificado, 'utf8').digest('base64')}'`;

  try {
    fs.writeFileSync(
      archivoTemporal,
      '<button onclick="decir(&quot;A&amp;B&#39;s&quot;)">Probar</button>',
      'utf8'
    );
    const { handlerHashes } = collectInlineScriptHashes([archivoTemporal]);
    assert.ok(handlerHashes.includes(hashEsperado));
  } finally {
    fs.rmSync(directorioTemporal, { recursive: true, force: true });
  }
});

test('T8.9 cada página con capacidad Apple incluye la meta PWA moderna', () => {
  for (const archivo of fs.readdirSync(publicDir).filter((name) => name.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(publicDir, archivo), 'utf8');
    if (!/name="apple-mobile-web-app-capable"/i.test(html)) continue;
    assert.match(
      html,
      /<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"\s*\/?>\s*<meta\s+name="mobile-web-app-capable"\s+content="yes"\s*\/?>/i,
      archivo
    );
  }
});
