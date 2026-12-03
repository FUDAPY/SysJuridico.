const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Construye un PDF digital mínimo válido (sin dependencias externas)
 * con el texto indicado para probar la extracción real de pdf-parse v2.
 */
function crearPdfMinimoValido(texto) {
  const safe = String(texto).replace(/[()\\]/g, '');
  const stream = `BT\n/F1 12 Tf\n72 720 Td\n(${safe}) Tj\nET\n`;
  const objetos = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objetos) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

test('T2.2.1 documentProcessorService: extrae texto real de un PDF digital con pdf-parse v2', async () => {
  const { extraerTextoDeBuffer } = require('../../server/services/documentProcessorService');
  const pdfBuffer = crearPdfMinimoValido('Expediente Judicial Paraguay Articulo 172 CPC');
  const res = await extraerTextoDeBuffer({
    buffer: pdfBuffer,
    tipo: 'application/pdf',
    nombre: 'resolucion_prueba.pdf',
  });

  assert.equal(res.esEscaneado, false, 'Un PDF digital con texto no debe marcarse como escaneado');
  assert.match(res.texto, /Expediente Judicial Paraguay/i, 'Debe extraer el texto real del PDF');
  assert.ok(res.paginas >= 1);
});

test('T2.2.2 lexpyService: procesarConsultaTecnica acepta forzarWeb y usuarioRol sin lanzar ReferenceError', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '../../server/services/lexpyService.js'),
    'utf8'
  );
  const matchFirma = src.match(/async function procesarConsultaTecnica\s*\(\{([\s\S]*?)\}\)/);
  assert.ok(matchFirma, 'Debe existir la función procesarConsultaTecnica');
  assert.match(matchFirma[1], /\bforzarWeb\b/, 'procesarConsultaTecnica debe desestructurar forzarWeb');
  assert.match(matchFirma[1], /\busuarioRol\b/, 'procesarConsultaTecnica debe desestructurar usuarioRol');
});

test('T2.2.3 memoriaRouterService: no importa función inexistente reindexarMemoriaEstudio', () => {
  const otelax = require('../../server/services/otelaxWisdomService');
  const src = fs.readFileSync(
    path.resolve(__dirname, '../../server/services/memoriaRouterService.js'),
    'utf8'
  );
  assert.equal(typeof otelax.recargarIndice, 'function');
  assert.doesNotMatch(
    src,
    /\breindexarMemoriaEstudio\b/,
    'memoriaRouterService no debe referenciar reindexarMemoriaEstudio (no exportada)'
  );
});

test('T2.2.4 aiProviderService: ante timeout recorre fallbacks FreeLLMAPI y no retorna error como éxito', async () => {
  const axios = require('axios');
  const origPost = axios.post;
  const origGet = axios.get;
  const origEnv = { ...process.env };

  let llamadas = 0;
  axios.post = async () => {
    llamadas += 1;
    const err = new Error('timeout of 90000ms exceeded');
    err.code = 'ECONNABORTED';
    throw err;
  };
  axios.get = async () => {
    throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' });
  };

  process.env.LEXPY_AI_PROVIDER = 'freellmapi';
  process.env.FREELMMAPI_BASE_URL = 'http://127.0.0.1:59999/v1';
  process.env.FREELMMAPI_MODEL = 'auto';
  delete process.env.FREELLMAPI_MODELS_CHAT;
  delete process.env.FREELMMAPI_MODELS_CHAT;
  delete process.env.LEXPY_AI_MODEL;

  try {
    // Recargar módulo limpio para evitar caché de pruebas previas
    delete require.cache[require.resolve('../../server/services/aiProviderService')];
    const { generarRespuestaIA } = require('../../server/services/aiProviderService');
    const resultado = await generarRespuestaIA({
      prompt: 'Consulta de prueba',
      retornarDetalle: true,
    });

    assert.equal(llamadas, 7, 'Debe probar la cadena de modelos de chat y los tres fallbacks de emergencia');
    assert.equal(
      resultado,
      null,
      'Cuando fallan ambos intentos debe retornar null (nunca un texto humano cacheable como éxito)'
    );
  } finally {
    axios.post = origPost;
    axios.get = origGet;
    process.env = origEnv;
  }
});
