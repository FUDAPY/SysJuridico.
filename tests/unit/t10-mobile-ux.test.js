const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.resolve(__dirname, '../../public');
const readPublic = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');
const sharedStyles = readPublic('css/styles.css');
const chatPage = readPublic('lexpy.html');
// Las reglas de vista del asistente se movieron a /css/lexpy.css para cumplir CSP.
const chatStyles = readPublic('css/lexpy.css');
const chatScript = readPublic('js/lexpy.js');
const casesPage = readPublic('expedientes.html');
const archivePage = readPublic('archivos.html');
const archiveScript = readPublic('js/archivos.js');

test('T10.1 Chat muestra acciones rápidas móviles y completa consultas sin enviar automáticamente', () => {
  for (const [action, label] of [
    ['ley', 'Consultar ley'],
    ['caso', 'Analizar caso'],
    ['internet', 'Buscar en internet'],
  ]) {
    assert.match(chatPage, new RegExp(`data-chat-action="${action}"[^>]*>[^<]*${label}`));
  }
  assert.match(chatStyles, /@media \(max-width: 768px\)[\s\S]*?\.chat-quick-actions\s*\{\s*display: grid/);
  assert.match(chatScript, /const promptsAccionChat = \{[\s\S]*?ley:[\s\S]*?caso:[\s\S]*?internet:/);
  assert.match(chatScript, /campo\.value = campo\.value\.trim\(\) \? `\$\{campo\.value\.trim\(\)\}\\n\\n\$\{prompt\}` : prompt/);
  assert.match(chatScript, /campo\.focus\(\)/);
});

test('T10.2 enlaces de fuentes conservan navegación segura y un área táctil móvil', () => {
  assert.match(chatScript, /class="fuente-enlace"[^>]+rel="noopener noreferrer"/);
  assert.match(chatStyles, /@media \(max-width: 768px\)[\s\S]*?\.chat-asistente a\.fuente-enlace\s*\{[\s\S]*?min-height:\s*44px/);
  assert.match(chatStyles, /\.fuente-enlace:focus-visible/);
});

test('T10.3 búsqueda y acciones principales quedan adheridas arriba en expedientes e inventario documental', () => {
  assert.match(casesPage, /class="mobile-table-controls expediente-table-controls"/);
  assert.match(casesPage, /id="fBuscar"[^>]+aria-label="Buscar expediente"/);
  assert.match(archivePage, /class="mobile-table-controls archivos-table-controls"/);
  assert.match(archivePage, /id="buscador"[^>]+aria-label="Buscar archivo por caso o ubicación"/);
  assert.match(sharedStyles, /@media \(max-width: 768px\)\s*\{[\s\S]*?\.mobile-table-controls\s*\{[\s\S]*?position:\s*sticky[\s\S]*?top:\s*0/);
});

test('T10.4 tarjetas de expedientes y documentos tienen campos identificables y controles táctiles', () => {
  assert.match(casesPage, /tabla-expedientes-responsive/);
  for (const label of ['Carpeta / caso', 'Ubicación física', 'Fecha de registro', 'Acciones']) {
    assert.ok(archiveScript.includes(`data-label="${label}"`), `Missing archive card label: ${label}`);
  }
  assert.match(sharedStyles, /\.tabla-archivos-responsive tr\.archivo-fila-tarjeta\s*\{[\s\S]*?display: block/);
  assert.match(sharedStyles, /\.tabla-archivos-responsive tr\.archivo-fila-tarjeta td:last-child button\s*\{[\s\S]*?min-height:\s*44px/);
});

test('T10.5 mobile controls constrain chat and table layouts to the viewport', () => {
  assert.match(sharedStyles, /@media \(max-width: 768px\)\s*\{[\s\S]*?overflow-x:\s*hidden\s*!important/);
  assert.match(chatStyles, /grid-template-columns:\s*44px 44px minmax\(0, 1fr\) auto/);
  assert.match(chatStyles, /\.chat-quick-actions\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
});
