const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

function leer(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('T2.5.1 editor.js: versiones dentro de DOMContentLoaded, sin símbolos indefinidos y API voice/apiFetch correcta', () => {
  const src = leer('public/js/editor.js');

  // No deben existir llamadas a funciones/variables inexistentes
  assert.equal(/\bselPromptRapido\b/.test(src), false, 'selPromptRapido no existe en editor.js');
  assert.equal(/\binputPromptAi\b/.test(src), false, 'inputPromptAi no existe en editor.js');
  assert.equal(/\bactualizarEstructuraOutline\b/.test(src), false, 'actualizarEstructuraOutline no existe en editor.js');

  // API correcta de voiceAssistant
  assert.equal(/soportaReconocimiento/.test(src), false, 'Debe usar estaSoportadoDictado()');
  assert.equal(/alRecibirTexto/.test(src), false, 'Debe usar onResultado');

  // abrirModalVersiones y restaurarVersion deben estar dentro de DOMContentLoaded (antes del cierre final del listener)
  const idxAbrir = src.indexOf('window.abrirModalVersiones');
  const idxRestaurar = src.indexOf('window.restaurarVersion');
  const idxCierreDOM = src.indexOf('});\n\n// Control de paneles laterales');
  assert.ok(idxAbrir > 0 && idxRestaurar > 0, 'Deben existir funciones de versiones');
  assert.ok(idxCierreDOM > idxRestaurar, 'abrirModalVersiones y restaurarVersion deben estar dentro de DOMContentLoaded');

  // PDF debe enviarse como bufferBase64 (no solo readAsText)
  assert.match(src, /readAsDataURL/, 'Debe leer PDFs como base64 con readAsDataURL');
  assert.match(src, /bufferBase64/, 'Debe enviar bufferBase64 a /v1/editor/analizar-pdf');

  // apiFetch unwrap seguro para borradorId y respuestas de jurisprudencia
  assert.match(src, /resp\?\.borradorId\s*\|\|\s*resp\?\.data\?\.borradorId/, 'Debe soportar respuesta desenvuelta por apiFetch');
  assert.match(src, /res\?\.datos\s*\|\|\s*res\?\.data/, 'Debe soportar respuesta desenvuelta por apiFetch en jurisprudencia');
});

test('T2.5.2 expedientes.js: sin escaparHtml indefinido, usuario._id||id, /usuarios/compartibles y CSJ disponible:false', () => {
  const src = leer('public/js/expedientes.js');

  assert.equal(/\bescaparHtml\s*\(/.test(src), false, 'escaparHtml no existe; debe usarse escapeHtml');
  assert.match(src, /usuario\._id\s*\|\|\s*usuario\.id/, 'Debe soportar usuario._id || usuario.id');
  assert.match(src, /apiFetch\(['"]\/usuarios\/compartibles['"]\)/, 'Debe usar /usuarios/compartibles');
  assert.equal(/res\.data\.total/.test(src), false, 'No debe asumir res.data.total tras unwrap de apiFetch');
  assert.match(src, /disponible\s*===\s*false/, 'Debe manejar respuesta CSJ disponible:false sin simular éxito');
});

test('T2.5.3 dashboard.js: API voiceAssistant correcta y manejo honesto de CSJ', () => {
  const src = leer('public/js/dashboard.js');

  assert.equal(/reproducirTexto/.test(src), false, 'Debe usar leerTexto()');
  assert.equal(/soportaReconocimiento/.test(src), false, 'Debe usar estaSoportadoDictado()');
  assert.equal(/alRecibirTexto/.test(src), false, 'Debe usar onResultado');
  assert.equal(/alFinalizar/.test(src), false, 'Debe usar onFin');
  assert.match(src, /disponible\s*===\s*false/, 'Debe manejar respuesta CSJ disponible:false');
});
