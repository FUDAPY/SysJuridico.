const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cheerio = require('cheerio');

const publicDir = path.resolve(__dirname, '../../public');
const readPublic = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');

// Vistas migradas al sistema de diseño corporativo: sin handlers inline, sin
// bloques <style> propios y con el enlazado de eventos resuelto en su JS.
const VISTAS_MIGRADAS = [
  { html: 'agenda.html', script: 'js/agenda.js' },
  { html: 'archivos.html', script: 'js/archivos.js' },
  { html: 'clientes.html', script: 'js/clientes.js' },
  { html: 'creditos.html', script: 'js/creditos.js' },
  { html: 'liquidacion.html', script: 'js/liquidacion.js' },
  { html: 'otelaxwisdom.html', script: 'js/otelaxwisdom.js' },
  { html: 'requisitos.html', script: 'js/requisitos.js' },
  { html: 'usuarios.html', script: 'js/usuarios.js' },
];

// La vista del asistente conserva sus reglas en una hoja propia servida por HTTP.
const VISTAS_CON_HOJA_PROPIA = [
  { html: 'lexpy.html', hoja: 'css/lexpy.css' },
];

// Atributos de datos que no disparan comportamiento (estado, etiquetas, marcadores).
const DATA_ESTATICOS = new Set([
  'data-admin',
  'data-label',
  'data-tipo-cliente',
  'data-fallback-src',
  'data-theme',
  'data-action',
  'data-action-args',
  'data-lexpy-file-input',
  'data-lexpy-file-picker',
  'data-lexpy-suggestion',
  'data-lexpy-action',
  'data-chat-action',
]);

function atributosData(archivoHtml) {
  const $ = cheerio.load(readPublic(archivoHtml));
  const encontrados = new Set();
  $('*').each((_, elemento) => {
    for (const atributo of Object.keys(elemento.attribs || {})) {
      if (/^data-[a-z0-9-]+$/i.test(atributo)) encontrados.add(atributo.toLowerCase());
    }
  });
  return encontrados;
}

function handlersInline(archivoHtml) {
  const $ = cheerio.load(readPublic(archivoHtml));
  const hallazgos = [];
  $('*').each((_, elemento) => {
    for (const atributo of Object.keys(elemento.attribs || {})) {
      if (/^on[a-z]+$/i.test(atributo)) hallazgos.push(`${elemento.tagName}[${atributo}]`);
    }
  });
  return hallazgos;
}

test('T13.1 las vistas operativas no usan handlers inline ni bloques <style> propios', () => {
  for (const vista of [...VISTAS_MIGRADAS, ...VISTAS_CON_HOJA_PROPIA]) {
    const html = readPublic(vista.html);
    assert.deepEqual(handlersInline(vista.html), [], `${vista.html} todavía declara handlers inline`);
    assert.doesNotMatch(html, /<style[\s>]/i, `${vista.html} todavía declara un bloque <style>`);
    assert.doesNotMatch(html, /\sstyle="/i, `${vista.html} todavía usa atributos style inline`);
  }
});

test('T13.2 cada vista operativa carga el sistema de diseño y api.js antes que su script', () => {
  for (const vista of [...VISTAS_MIGRADAS, ...VISTAS_CON_HOJA_PROPIA]) {
    const html = readPublic(vista.html);
    for (const hoja of ['/css/tokens.css', '/css/layout.css', '/css/components.css']) {
      assert.ok(html.includes(hoja), `${vista.html} no referencia ${hoja}`);
    }

    const $ = cheerio.load(html);
    const scripts = $('script[src]').map((_, elemento) => $(elemento).attr('src')).get();
    const posicionApi = scripts.indexOf('/js/api.js');
    assert.equal(posicionApi, 0, `${vista.html} debe cargar /js/api.js como primer script`);

    if (vista.script) {
      const posicionVista = scripts.indexOf(`/${vista.script}`);
      assert.ok(posicionVista > posicionApi, `${vista.html} debe cargar ${vista.script} después de api.js`);
    }

    if (vista.hoja) {
      assert.ok(html.includes(`/${vista.hoja}`), `${vista.html} no referencia ${vista.hoja}`);
    }
  }
});

test('T13.3 todo atributo data-* de enlace tiene su selector registrado en el JS de la vista', () => {
  const pendientes = [];

  for (const vista of VISTAS_MIGRADAS) {
    const script = readPublic(vista.script);
    for (const atributo of atributosData(vista.html)) {
      if (DATA_ESTATICOS.has(atributo)) continue;
      const selector = `[${atributo}]`;
      if (!script.includes(selector)) pendientes.push(`${vista.html} -> ${atributo}`);
    }
  }

  assert.deepEqual(pendientes, [], `Atributos sin listener: ${pendientes.join(', ')}`);
});

test('T13.4 el Service Worker precachea la hoja del asistente y versiona el shell actual', () => {
  const sw = readPublic('sw.js');
  const version = Number((sw.match(/sysjuridico-shell-v(\d+)/) || [])[1]);
  assert.ok(version >= 6, `el shell debe estar en v6 o superior (actual: v${version})`);
  assert.match(sw, /'\/css\/lexpy\.css'/);
  assert.match(sw, /'\/css\/components\.css'/);
});

test('T13.5 las hojas del sistema de diseño mantienen las llaves balanceadas', () => {
  const hojas = ['css/tokens.css', 'css/layout.css', 'css/components.css', 'css/sysjuridico-ui.css', 'css/lexpy.css'];

  for (const hoja of hojas) {
    const css = readPublic(hoja).replace(/\/\*[\s\S]*?\*\//g, '');
    const apertura = (css.match(/\{/g) || []).length;
    const cierre = (css.match(/\}/g) || []).length;
    assert.equal(apertura, cierre, `${hoja} tiene llaves desbalanceadas (${apertura} abiertas / ${cierre} cerradas)`);
  }
});

test('T13.6 las utilidades de las vistas operativas están definidas en components.css', () => {
  const estilos = readPublic('css/components.css');
  const clasesRequeridas = [
    '.sj-toolbar',
    '.sj-buscador',
    '.sj-card-head',
    '.sj-tabla-scroll',
    '.sj-monto',
    '.sj-acciones',
    '.sj-modal-head',
    '.sj-modal-cerrar',
    '.sj-modal-pie',
    '.sj-info-box',
    '.sj-form-grid',
    '.sj-calendario',
    '.sj-cal-evento',
    '.sj-step',
    '.sj-paso-nav',
    '.sj-cita',
    '.modal-ancho',
    '.sj-pestanas',
    '.sj-drop-zone',
    '.sj-editor-md',
    '.sj-preview-md',
    '.reporte-mtess',
    '.documento-print',
  ];

  for (const clase of clasesRequeridas) {
    assert.ok(estilos.includes(clase), `components.css ya no define ${clase}`);
  }
});
