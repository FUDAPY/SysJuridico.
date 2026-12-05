const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cheerio = require('cheerio');

const publicDir = path.resolve(__dirname, '../../public');
const readPublic = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');

/** Extrae el bloque de una @media concreta respetando llaves anidadas. */
function bloqueMedia(css, encabezado) {
  const inicio = css.indexOf(encabezado);
  if (inicio === -1) return '';
  const apertura = css.indexOf('{', inicio);
  if (apertura === -1) return '';

  let profundidad = 0;
  for (let i = apertura; i < css.length; i += 1) {
    if (css[i] === '{') profundidad += 1;
    else if (css[i] === '}') {
      profundidad -= 1;
      if (profundidad === 0) return css.slice(apertura + 1, i);
    }
  }
  return '';
}

test('T16.1 el sidebar queda fijo y a la altura exacta del viewport en escritorio', () => {
  const layout = readPublic('css/layout.css');
  const escritorio = bloqueMedia(layout, '@media (min-width: 1024px)');

  assert.ok(escritorio, 'layout.css debe declarar un bloque @media (min-width: 1024px)');

  const sidebar = escritorio.match(/body:not\(\.sidebar-colapsado\) \.barra-lateral,[\s\S]*?\}/);
  assert.ok(sidebar, 'debe existir la regla del sidebar fijo de escritorio');
  assert.match(sidebar[0], /position:\s*fixed\s*!important/);
  assert.match(sidebar[0], /top:\s*0\s*!important/);
  assert.match(sidebar[0], /left:\s*0\s*!important/);
  assert.match(sidebar[0], /bottom:\s*0\s*!important/);
  assert.match(sidebar[0], /height:\s*100dvh\s*!important/);
  assert.match(sidebar[0], /flex-direction:\s*column\s*!important/);
  assert.match(sidebar[0], /overflow:\s*hidden\s*!important/);

  // Cabecera anclada, navegación con scroll propio y pie empujado al fondo.
  assert.match(escritorio, /\.barra-lateral \.logo-marca\s*\{[^}]*flex:\s*0 0 auto/);
  assert.match(escritorio, /\.barra-lateral nav\s*\{[^}]*flex:\s*1 1 auto/);
  assert.match(escritorio, /\.barra-lateral nav\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(escritorio, /\.barra-lateral nav\s*\{[^}]*overscroll-behavior:\s*contain/);
  assert.match(escritorio, /\.barra-lateral \.usuario-actual\s*\{[^}]*margin-top:\s*auto/);
});

test('T16.2 el contenido respeta el ancho del sidebar fijo sin generar scroll horizontal', () => {
  const layout = readPublic('css/layout.css');
  const escritorio = bloqueMedia(layout, '@media (min-width: 1024px)');

  const contenido = escritorio.match(/\.contenido\s*\{[\s\S]*?\}/);
  assert.ok(contenido, 'debe existir la regla .contenido del layout de escritorio');
  assert.match(contenido[0], /margin-left:\s*var\(--sidebar-w\)\s*!important/);
  assert.match(contenido[0], /width:\s*auto\s*!important/);
  assert.match(contenido[0], /min-width:\s*0/);

  const colapsado = escritorio.match(/body\.sidebar-colapsado \.contenido\s*\{[\s\S]*?\}/);
  assert.ok(colapsado, 'el sidebar colapsado debe reducir el margen del contenido');
  assert.match(colapsado[0], /margin-left:\s*var\(--sidebar-w-colapsado\)\s*!important/);

  // Las vistas con barra lateral deben usar el contenedor .contenido.
  const vistas = fs.readdirSync(publicDir).filter((nombre) => nombre.endsWith('.html'));
  let vistasConSidebar = 0;
  for (const archivo of vistas) {
    const $ = cheerio.load(readPublic(archivo));
    if ($('#barra-lateral').length === 0) continue;
    vistasConSidebar += 1;
    assert.ok($('.contenido').length >= 1, `${archivo}: el layout con sidebar requiere .contenido`);
  }
  assert.ok(vistasConSidebar >= 11, `deben existir al menos 11 vistas con sidebar (encontradas: ${vistasConSidebar})`);
});


test('T16.3 el FAB de Techapyrã IA no se superpone al botón "Consultar" del Inicio', () => {
  const layout = readPublic('css/layout.css');

  const fabEscritorio = layout.match(/body\.sj-con-prompt-bar \.widget-lexpy-btn\s*\{[\s\S]*?\}/);
  assert.ok(fabEscritorio, 'debe existir la regla del FAB cuando hay barra de consulta');
  assert.match(fabEscritorio[0], /bottom:\s*84px\s*!important/);
  assert.match(fabEscritorio[0], /right:\s*20px\s*!important/);

  assert.match(
    layout,
    /body:has\(\.prompt-bar-flotante\) \.widget-lexpy-btn\s*\{[^}]*bottom:\s*84px\s*!important/,
    'el refuerzo con :has() debe aplicar aunque falte la clase del body'
  );

  const movil = bloqueMedia(layout, '@media (max-width: 1023px)');
  assert.match(
    movil,
    /body\.sj-con-prompt-bar \.widget-lexpy-btn\s*\{[^}]*bottom:\s*calc\(var\(--bottom-nav-h\) \+ 96px/,
    'en móvil el FAB debe quedar por encima de la barra inferior y de la barra de consulta'
  );

  const $ = cheerio.load(readPublic('index.html'));
  assert.equal($('body').attr('class'), 'sj-con-prompt-bar', 'index.html debe marcar el body con la clase del FAB');
  assert.equal($('.prompt-bar-flotante').length, 1, 'index.html conserva su barra inferior de consulta');
  assert.equal($('.btn-enviar-ai').length, 1, 'el botón Consultar debe seguir presente');

  const hojaIndex = $('style').html() || '';
  assert.match(
    hojaIndex,
    /\.prompt-bar-flotante\s*\{[^}]*left:\s*calc\(var\(--sidebar-w, 248px\) \+ 20px\)/,
    'la barra debe alinearse con el sidebar usando la variable del sistema'
  );
  assert.match(
    hojaIndex,
    /body\.sidebar-colapsado \.prompt-bar-flotante\s*\{[^}]*left:\s*calc\(var\(--sidebar-w-colapsado, 72px\) \+ 20px\)/,
    'la barra debe seguir al sidebar colapsado'
  );
});

test('T16.4 el Service Worker sube a v7 y las acciones de memoria están cableadas en Expedientes', () => {
  const sw = readPublic('sw.js');
  const version = Number((sw.match(/sysjuridico-shell-v(\d+)/) || [])[1]);
  assert.ok(version >= 7, `el SW debe estar al menos en v7 (actual: v${version})`);

  const expedientesJs = readPublic('js/expedientes.js');
  assert.match(expedientesJs, /function retomarChatMemoriaIA\(/, 'debe existir el acceso directo al chat');
  assert.match(expedientesJs, /\/lexpy\.html\?expediente=/, 'debe abrir lexpy.html con el expediente vinculado');
  assert.match(expedientesJs, /function descargarMemoriaIAExpediente\(/, 'debe descargar la memoria .md');
  assert.match(expedientesJs, /cargarEstadoMemoriaIA\(/, 'debe consultar el estado de memoria del expediente');

  const expedientesHtml = readPublic('expedientes.html');
  const $ = cheerio.load(expedientesHtml);
  assert.match(expedientesHtml, /Memoria IA \(\.md\)/, 'la ficha debe mostrar la sección Memoria IA (.md)');
  assert.equal($('#btnRetomarMemoriaIA').length, 1);
  assert.equal($('#btnDescargarMemoriaIA').length, 1);
  assert.equal($('#btnDescargarHistorialIA').length, 1);

  $('#btnRetomarMemoriaIA, #btnDescargarMemoriaIA, #btnDescargarHistorialIA').each((_, boton) => {
    assert.equal($(boton).attr('onclick'), undefined, 'las acciones de memoria no deben usar onclick inline');
  });
});
