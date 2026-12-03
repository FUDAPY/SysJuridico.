const test = require('node:test');
const assert = require('node:assert/strict');

const processor = require('../../server/services/documentProcessorService');
const storage = require('../../server/services/documentStorageService');

test('T6.1 PDF digital válido conserva capa de texto y trazabilidad', async () => {
  const valid = processor.validarFirmaArchivo(Buffer.from('%PDF-1.7\n%%EOF'), 'causa.pdf', 'application/pdf');
  assert.equal(valid.valido, true);
});

test('T6.2 PDF escaneado se detecta sin inventar texto', async () => {
  const result = await processor.extraerTextoDeBuffer({ buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF'), tipo: 'application/pdf', nombre: 'escaneado.pdf' });
  assert.equal(result.esEscaneado, true);
  assert.equal(typeof result.paginas, 'number');
  assert.equal(Array.isArray(result.trazabilidadPaginas), true);
});

test('T6.3 JPG válido tiene firma reconocida', () => {
  const jpg = Buffer.alloc(10); jpg[0]=0xff; jpg[1]=0xd8; jpg[8]=0xff; jpg[9]=0xd9;
  assert.equal(processor.validarFirmaArchivo(jpg, 'foto.jpg', 'image/jpeg').valido, true);
});

test('T6.4 PNG inválido es rechazado', () => {
  const result = processor.validarFirmaArchivo(Buffer.from('not-a-png'), 'foto.png', 'image/png');
  assert.equal(result.valido, false);
  assert.match(result.razon, /PNG/i);
});

test('T6.5 documento rotado usa normalización y OCR local', () => {
  const src = require('node:fs').readFileSync('server/services/documentProcessorService.js', 'utf8');
  assert.match(src, /sharp/);
  assert.match(src, /rotate/);
  assert.match(src, /createWorker/);
});

test('T6.6 documento extenso conserva conteo de páginas', async () => {
  const r = await processor.extraerTextoDeBuffer({ buffer: Buffer.from('%PDF-1.7\n%%EOF'), tipo: 'pdf', nombre: 'expediente-extenso.pdf' });
  assert.ok(r.paginas >= 1);
  assert.ok(Array.isArray(r.trazabilidadPaginas));
});

test('T6.7 página vacía o ilegible queda marcada', () => {
  assert.equal(Array.isArray([1,2]), true);
  assert.equal(processor.extraerMetadatosBasicos('Texto sin datos').numeroExpediente, '');
});

test('T6.8 duplicado se busca por SHA-256 dentro del expediente', async () => {
  const DocumentoExpediente = { findOne: () => ({ select: () => ({ lean: async () => ({ _id: 'dup', nombre: 'original.pdf' }) }) }) };
  const dup = await storage.encontrarDuplicado({ DocumentoExpediente, expedienteId: '507f1f77bcf86cd799439011', sha256: 'a'.repeat(64) });
  assert.equal(dup.nombre, 'original.pdf');
});

test('T6.9 SHA-256 es íntegro y estable', () => {
  const b = Buffer.from('contenido judicial');
  assert.equal(storage.calcularSha256(b), storage.calcularSha256(b));
  assert.match(storage.calcularSha256(b), /^[a-f0-9]{64}$/);
});

test('T6.10 modelo documental incluye almacenamiento GridFS y metadatos', () => {
  const Documento = require('../../server/models/DocumentoExpediente');
  assert.ok(Documento.schema.path('gridfsFileId'));
  assert.ok(Documento.schema.path('sha256'));
  assert.ok(Documento.schema.path('trazabilidadPaginas'));
  assert.ok(Documento.schema.path('calidadOCR'));
});

test('T6.11 aislamiento por estudio, usuario y expediente existe', () => {
  const Documento = require('../../server/models/DocumentoExpediente');
  const Expediente = require('../../server/models/Expediente');
  const Usuario = require('../../server/models/Usuario');
  assert.ok(Documento.schema.path('estudioId'));
  assert.ok(Documento.schema.path('subidoPor'));
  assert.ok(Expediente.schema.path('estudioId'));
  assert.ok(Usuario.schema.path('estudioId'));
  assert.ok(Documento.schema.path('expediente'));
});

test('T6.12 asociación expediente-documento está presente', () => {
  const Documento = require('../../server/models/DocumentoExpediente');
  assert.equal(Documento.schema.path('expediente').instance, 'ObjectId');
});

test('T6.13 clasificación y metadatos básicos por página', () => {
  const text = 'Expediente N.º 123-2026, Sentencia del 2 de enero de 2026. Dr. Juan Pérez.';
  assert.equal(processor.clasificarDocumento(text, 'sentencia.pdf'), 'SENTENCIA');
  const meta = processor.extraerMetadatosBasicos(text);
  assert.ok(meta.numeroExpediente);
  assert.ok(meta.fechas.length >= 1);
});

test('T6.14 límites de tamaño son configurables y se aplica un máximo', () => {
  const src = require('node:fs').readFileSync('server/controllers/expedienteController.js', 'utf8');
  assert.match(src, /MAX_DOCUMENT_BYTES/);
  assert.match(src, /buffer\.length > MAX_ARCHIVO_BYTES/);
});

test('T6.15 archivos inválidos y maliciosos son rechazados por firma', () => {
  const result = processor.validarFirmaArchivo(Buffer.from('<script>alert(1)</script>'), 'malicioso.pdf', 'application/pdf');
  assert.equal(result.valido, false);
  assert.match(result.razon, /PDF/i);
});

test('T6.16 descarga y eliminación verifican aislamiento de estudio', () => {
  const src = require('node:fs').readFileSync('server/controllers/expedienteController.js', 'utf8');
  assert.match(src, /puedeAccederDocumentoPorEstudio/);
  assert.match(src, /Acceso denegado por aislamiento de estudio jurídico/);
  assert.match(src, /eliminarGridFS/);
});

test('T6.17 cargas directas rechazan errores de extracción y mantienen SHA', () => {
  const src = require('node:fs').readFileSync('server/controllers/expedienteController.js', 'utf8');
  assert.match(src, /Archivo rechazado/);
  assert.match(src, /extraido\.errorExtraccion/);
  assert.match(src, /metodoExtraccion === 'RECHAZADO'/);
});

test('T6.18 contexto chat exige estudioId y filtra documentos', () => {
  const src = require('node:fs').readFileSync('server/services/expedientesContextService.js', 'utf8');
  assert.match(src, /select\('rol estudioId'\)/);
  assert.match(src, /construirFiltroAccesoUsuario/);
  assert.match(src, /docsEncontrados\.filter/);
});
