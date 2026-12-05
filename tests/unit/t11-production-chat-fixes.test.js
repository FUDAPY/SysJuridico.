const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cheerio = require('cheerio');
const express = require('express');

const root = path.resolve(__dirname, '../..');
const publicDir = path.join(root, 'public');

test('T11.1 api.js precedes every script using delegated actions in all public pages', () => {
  const helperUsers = new Set(
    fs.readdirSync(path.join(publicDir, 'js'))
      .filter((name) => name.endsWith('.js'))
      .filter((name) => fs.readFileSync(path.join(publicDir, 'js', name), 'utf8').includes('atributosAccionDelegada('))
      .filter((name) => name !== 'api.js')
      .map((name) => `/js/${name}`)
  );

  const htmlFiles = fs.readdirSync(publicDir).filter((name) => name.endsWith('.html'));
  // 13 páginas de la aplicación + offline.html (fallback del Service Worker 3.0).
  assert.equal(htmlFiles.length, 14);

  for (const htmlFile of htmlFiles) {
    const $ = cheerio.load(fs.readFileSync(path.join(publicDir, htmlFile), 'utf8'));
    const scripts = $('script[src]').toArray().map((script) => ({
      src: $(script).attr('src'),
      async: $(script).attr('async'),
      defer: $(script).attr('defer'),
      type: $(script).attr('type'),
    }));
    const consumerIndexes = scripts
      .map((script, index) => helperUsers.has(script.src) ? index : -1)
      .filter((index) => index >= 0);

    if (consumerIndexes.length) {
      const apiIndex = scripts.findIndex((script) => script.src === '/js/api.js');
      assert.ok(apiIndex >= 0, `${htmlFile} must load api.js`);
      assert.ok(consumerIndexes.every((index) => apiIndex < index), `${htmlFile} must load api.js first`);
      for (const script of [scripts[apiIndex], ...consumerIndexes.map((index) => scripts[index])]) {
        assert.equal(script.async, undefined, `${htmlFile} script ${script.src} cannot be async`);
        assert.equal(script.defer, undefined, `${htmlFile} script ${script.src} cannot be deferred`);
        assert.notEqual(script.type, 'module', `${htmlFile} script ${script.src} must remain a classic script`);
      }
    }
  }
});

test('T11.2 el chat no depende de event handlers inline protegidos por hashes CSP', () => {
  const $ = cheerio.load(fs.readFileSync(path.join(publicDir, 'lexpy.html'), 'utf8'));
  const inlineHandlers = [];

  $('*').each((_, element) => {
    for (const attribute of Object.keys(element.attribs || {})) {
      if (/^on[a-z]+$/i.test(attribute)) inlineHandlers.push(`${element.tagName}[${attribute}]`);
    }
  });

  assert.deepEqual(inlineHandlers, []);
});

test('T11.3 api.js y lexpy.js se ejecutan juntos y agregarBurbuja puede crear acciones', async () => {
  const apiSource = fs.readFileSync(path.join(publicDir, 'js/api.js'), 'utf8');
  const lexpySource = fs.readFileSync(path.join(publicDir, 'js/lexpy.js'), 'utf8');
  const elementos = new Map();
  const respuestas = [];

  function crearElemento() {
    return {
      children: [],
      classList: { add() {}, remove() {}, toggle() {} },
      dataset: {},
      style: {},
      addEventListener() {},
      appendChild(child) {
        this.children.push(child);
        child.parentNode = this;
      },
      remove() {},
      setAttribute() {},
      focus() {},
      scrollHeight: 10,
      value: '',
    };
  }

  const document = {
    addEventListener() {},
    createElement: crearElemento,
    documentElement: { setAttribute() {}, classList: { remove() {} } },
    getElementById(id) {
      if (!elementos.has(id)) elementos.set(id, crearElemento());
      return elementos.get(id);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  const localStorage = {
    values: new Map([
      ['token', 'test-token'],
      ['usuario', JSON.stringify({ _id: 'user-test', rol: 'abogado' })],
    ]),
    getItem(key) { return this.values.get(key) || null; },
    removeItem(key) { this.values.delete(key); },
    setItem(key, value) { this.values.set(key, value); },
  };
  const context = {
    URLSearchParams,
    console,
    document,
    fetch: async (_url, options) => {
      respuestas.push(options);
      return { status: 200, ok: true, async json() { return { data: [] }; } };
    },
    localStorage,
    location: { pathname: '/lexpy.html', search: '', href: '/lexpy.html' },
    navigator: { clipboard: { async writeText() {} } },
    renderBarraLateral() {},
    renderMarkdown: (text) => text,
    setInterval,
    setTimeout,
    window: null,
  };
  context.window = context;
  vm.createContext(context);

  vm.runInContext(apiSource, context, { filename: 'api.js' });
  assert.equal(typeof context.window.atributosAccionDelegada, 'function');
  assert.equal(typeof context.window.elementoAccionDelegada, 'function');
  vm.runInContext(lexpySource, context, { filename: 'lexpy.js' });

  context.agregarBurbuja('Respuesta de prueba', false);
  assert.equal(elementos.get('chatMensajes').children.length, 1);
  assert.match(elementos.get('chatMensajes').children[0].children[0].innerHTML, /data-action=/);

  context.fetch = async (_url, options) => {
    respuestas.push(options);
    return { status: 502, ok: false, async json() { return { message: 'Proveedor no disponible' }; } };
  };
  await assert.rejects(context.apiFetch('/lexpy/chat', { method: 'POST', body: { pregunta: 'test' } }), /Proveedor no disponible/);
  assert.equal(localStorage.getItem('token'), 'test-token');
  assert.equal(context.location.href, '/lexpy.html');
  assert.equal(respuestas[0].headers.Authorization, 'Bearer test-token');

  context.fetch = async () => ({
    status: 401,
    ok: false,
    async json() { return { message: 'Token inválido o expirado.' }; },
  });
  await assert.rejects(context.apiFetch('/lexpy/chat'), /Sesión expirada/);
  assert.equal(localStorage.getItem('token'), null);
  assert.equal(context.location.href, '/login.html');
});

test('T11.4 el Service Worker invalida su shell anterior y usa red primero para HTML y JS', () => {
  const sw = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
  // El shell se versiona con un sufijo creciente: al desplegar una hoja nueva
  // la versión debe subir para purgar la caché anterior de los clientes.
  const version = Number((sw.match(/sysjuridico-shell-v(\d+)/) || [])[1]);
  assert.ok(version >= 6, `el shell debe estar en v6 o superior (actual: v${version})`);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /key\.startsWith\(['"]sysjuridico-shell-['"]\)/);
  assert.match(sw, /event\.request\.mode\s*===\s*['"]navigate['"]\s*\|\|\s*isScript/);
  assert.match(sw, /fetch\(event\.request,\s*\{\s*cache:\s*['"]no-cache['"]\s*\}\)/);
});

test('T11.5 el login mantiene el limitador operativo con X-Forwarded-For detrás del proxy', async (t) => {
  const serverSource = fs.readFileSync(path.join(root, 'server/server.js'), 'utf8');
  const trustProxyIndex = serverSource.indexOf("app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));");
  assert.ok(trustProxyIndex >= 0);
  assert.ok(trustProxyIndex < serverSource.indexOf('app.use('), 'trust proxy must be configured before middleware');

  const authRouter = require('../../server/routes/auth.routes');
  const loginLayer = authRouter.stack.find((layer) => layer.route?.path === '/login');
  const loginLimiter = loginLayer.route.stack[0].handle;
  const app = express();
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));
  app.post('/api/auth/login', loginLimiter, (_req, res) => res.sendStatus(204));

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/login`, {
    method: 'POST',
    headers: { 'X-Forwarded-For': '203.0.113.42' },
  });
  assert.equal(response.status, 204);
});
