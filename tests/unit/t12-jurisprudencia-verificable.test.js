const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const {
  construirReferenciaDesdeFragmento,
  construirReferenciaDesdeDocumento,
  buscarReferenciasJurisprudenciales,
} = require('../../server/services/jurisprudenciaService');

const publicDir = path.resolve(__dirname, '../../public');
const readPublic = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');

test('T12.1 una referencia sin metadatos declara lo ausente y no se marca verificada', () => {
  const referencia = construirReferenciaDesdeFragmento({
    fragmentoId: 'frag-1',
    fragmentoHash: 'hash-1',
    titulo: 'Criterio sobre caducidad',
    tipoInstrumento: 'JURISPRUDENCIA',
    numeroNorma: '',
    anioNorma: null,
    institucionEmisora: '',
    fechaPublicacion: null,
    urlProcedencia: 'http://inseguro.example/doc', // no HTTPS: no se expone
    fuenteOriginal: 'Carga manual',
    estadoVerificacion: 'PENDIENTE_REVISION',
    estadoVigencia: 'NO_VERIFICADA',
    fragmento: 'Extracto del fallo',
    scores: { final: 0.4 },
  });

  assert.equal(referencia.verificado, false);
  assert.equal(referencia.tribunal, '');
  assert.equal(referencia.urlFuente, '');
  assert.equal(referencia.urlPdf, '');
  assert.match(referencia.motivoNoVerificado, /no cuenta con verificación humana/i);
  ['tribunal', 'sala', 'numeroExpediente', 'urlFuente'].forEach((campo) => {
    assert.ok(referencia.camposNoDisponibles.includes(campo), `debe declarar ausente ${campo}`);
  });
});

test('T12.2 solo el estado aprobado o verificado humano acredita la referencia y se expone el PDF', () => {
  const aprobada = construirReferenciaDesdeFragmento({
    fragmentoId: 'frag-2',
    titulo: 'Acuerdo y Sentencia N.º 45',
    tipoInstrumento: 'JURISPRUDENCIA',
    numeroNorma: '45',
    anioNorma: 2021,
    institucionEmisora: 'Corte Suprema de Justicia',
    fechaPublicacion: '2021-05-10T00:00:00.000Z',
    urlProcedencia: 'https://www.pj.gov.py/resoluciones/as-45-2021.pdf',
    estadoVerificacion: 'VERIFICADO_HUMANO',
    estadoVigencia: 'VIGENTE_VERIFICADA',
    fragmento: 'Texto del acuerdo',
  });

  assert.equal(aprobada.verificado, true);
  assert.equal(aprobada.motivoNoVerificado, '');
  assert.equal(aprobada.urlPdf, 'https://www.pj.gov.py/resoluciones/as-45-2021.pdf');
  assert.match(aprobada.fecha, /^2021-05-10/);
});

test('T12.3 el catálogo interno nunca se presenta como resolución verificada', () => {
  const referencia = construirReferenciaDesdeDocumento({
    _id: 'abc123',
    caratula: 'Carátula registrada',
    tipoResolucion: 'Acuerdo y Sentencia',
    numeroResolucion: '123',
    ano: 2019,
    fechaResolucion: null,
    tribunal: 'Corte Suprema de Justicia del Paraguay',
    sala: '',
    contenido: 'Contenido íntegro',
    fuenteOficialUrl: '',
  });

  assert.equal(referencia.verificado, false);
  assert.equal(referencia.estadoVerificacion, 'NO_REGISTRADA');
  assert.equal(referencia.urlFuente, '');
  assert.match(referencia.motivoNoVerificado, /sin acta de verificación/i);
  assert.ok(referencia.camposNoDisponibles.includes('sala'));
  assert.ok(referencia.camposNoDisponibles.includes('fecha'));
  assert.ok(referencia.camposNoDisponibles.includes('urlFuente'));
});

test('T12.4 sin base de datos la búsqueda informa la limitación en lugar de simular resultados', async () => {
  const resultado = await buscarReferenciasJurisprudenciales({ consulta: 'caducidad', usuarioId: 'u1' });

  assert.equal(resultado.evidenciaSuficiente, false);
  assert.deepEqual(resultado.referencias, []);
  assert.equal(resultado.avisos.length, 1);
  assert.match(resultado.avisos[0], /base de datos no está disponible/i);
});

test('T12.5 la ruta de jurisprudencia exige autenticación y está montada en el servidor', () => {
  const routeFile = fs.readFileSync(path.resolve(__dirname, '../../server/routes/jurisprudencia.routes.js'), 'utf8');
  const serverFile = fs.readFileSync(path.resolve(__dirname, '../../server/server.js'), 'utf8');

  assert.match(routeFile, /router\.get\('\/buscar', protect, buscar\)/);
  assert.match(serverFile, /app\.use\('\/api\/jurisprudencia', jurisprudenciaRoutes\)/);
});

test('T12.6 el editor ya no atribuye jurisprudencia a la CSJ desde el grafo de memoria', () => {
  const editorScript = readPublic('js/editor.js');
  const editorPage = readPublic('editor.html');

  assert.doesNotMatch(editorScript, /insertarJurisprudenciaCSJ/);
  assert.doesNotMatch(editorScript, /Corte Suprema de Justicia del Paraguay \(\$\{escapeHtml\(nodo\.etiqueta\)\}\)/);
  assert.match(editorScript, /\/jurisprudencia\/buscar\?q=/);
  assert.match(editorScript, /ref-juris--pendiente/);
  assert.match(editorScript, /aprobarReferenciaJurisprudencial/);
  assert.match(editorScript, /rechazarReferenciaJurisprudencial/);
  assert.match(editorPage, /id="panelReferenciaSeleccionada"/);
  assert.match(editorPage, /id="btnBuscarCSJ"/);
});

test('T12.7 las referencias se marcan sin alterar el párrafo y no se imprimen con color', () => {
  const uiStyles = readPublic('css/sysjuridico-ui.css');

  assert.match(uiStyles, /\.ref-juris--pendiente\s*\{[^}]*color:\s*var\(--rojo\)/);
  assert.match(uiStyles, /\.ref-juris--verificada\s*\{[^}]*color:\s*var\(--verde-texto\)/);
  assert.match(uiStyles, /\.ref-juris--informativa\s*\{[^}]*color:\s*var\(--texto-muted\)/);
  assert.match(uiStyles, /@media print\s*\{[\s\S]*?\.ref-juris\s*\{[\s\S]*?color:\s*inherit\s*!important/);
});
