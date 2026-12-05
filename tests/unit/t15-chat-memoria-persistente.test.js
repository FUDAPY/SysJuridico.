const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');
const cheerio = require('cheerio');

const root = path.resolve(__dirname, '../..');
const publicDir = path.join(root, 'public');

const memoria = require('../../server/services/chatMemoryService');

const ESTUDIO_A = '507f1f77bcf86cd7994390aa';
const ESTUDIO_B = '507f1f77bcf86cd7994390bb';
const EXPEDIENTE_A = '507f1f77bcf86cd7994390a1';

function crearBaseTemporal() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sysjuridico-memoria-'));
}

function peticionHttp(server, { method = 'GET', urlPath = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: urlPath,
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(data); } catch { /* respuesta Markdown */ }
          resolve({ status: res.statusCode, headers: res.headers, body: data, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('T15.1 memoria_ia.md y chat_historial.md se escriben y leen en el volumen persistente', () => {
  const baseDir = crearBaseTemporal();
  const rutas = memoria.resolverRutasMemoria({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, baseDir });

  assert.equal(
    path.relative(baseDir, rutas.directorio),
    path.join(`estudio_${ESTUDIO_A}`, `expediente_${EXPEDIENTE_A}`),
    'la carpeta debe ser estudio_<estudioId>/expediente_<expedienteId>'
  );
  assert.equal(path.basename(rutas.memoriaMd), 'memoria_ia.md');
  assert.equal(path.basename(rutas.historialMd), 'chat_historial.md');

  const resumen = memoria.construirResumenEstructurado({
    expediente: { _id: EXPEDIENTE_A, caratula: 'Pérez c/ Gómez s/ Daños', numero: '123', juzgado: 'Juzgado Civil 1' },
    estudioId: ESTUDIO_A,
    hechos: 'Accidente de tránsito con lesiones leves.',
    ultimoPunto: 'Análisis de la prescripción bienal.',
  });
  memoria.guardarMemoriaExpediente({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, contenido: resumen, baseDir });

  memoria.actualizarUltimoPuntoTratado({
    estudioId: ESTUDIO_A,
    expedienteId: EXPEDIENTE_A,
    ultimoPunto: 'Plazo para contestar la demanda: 18 días.',
    fecha: new Date('2026-05-12T10:00:00.000Z'),
    baseDir,
  });
  memoria.anexarTurnoHistorial({
    estudioId: ESTUDIO_A,
    expedienteId: EXPEDIENTE_A,
    pregunta: '¿Cuál es el plazo para contestar?',
    respuesta: 'El plazo es de 18 días conforme al CPC.',
    usuarioNombre: 'Abg. Prueba',
    fuenteRespuesta: 'otelaxwisdom',
    fecha: new Date('2026-05-12T10:00:00.000Z'),
    baseDir,
  });

  const leida = memoria.leerMemoriaExpediente({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, baseDir });
  assert.match(leida, /MEMORIA DEL CASO — Techapyrã IA/);
  assert.match(leida, /Plazo para contestar la demanda: 18 días\./);
  assert.match(leida, /Accidente de tránsito con lesiones leves\./);

  const historial = memoria.leerHistorialExpediente({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, baseDir });
  assert.match(historial, /# Historial de consultas — Techapyrã IA/);
  assert.match(historial, /\*\*Consulta:\*\* ¿Cuál es el plazo para contestar\?/);
  assert.match(historial, /fuente: otelaxwisdom/);

  assert.equal(memoria.existeMemoriaExpediente({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, baseDir }), true);
  assert.equal(memoria.existeHistorialExpediente({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, baseDir }), true);
  assert.equal(memoria.obtenerDirectorioBase() !== '', true, 'siempre hay un directorio base resoluble');
});

test('T15.2 el servicio bloquea path traversal y escribe siempre dentro del directorio permitido', () => {
  const baseDir = crearBaseTemporal();
  const intentos = [
    { estudioId: '../fuera', expedienteId: EXPEDIENTE_A },
    { estudioId: ESTUDIO_A, expedienteId: '../../etc/passwd' },
    { estudioId: 'estudio/otro', expedienteId: EXPEDIENTE_A },
    { estudioId: ESTUDIO_A, expedienteId: 'exp\\otro' },
    { estudioId: '', expedienteId: EXPEDIENTE_A },
  ];

  for (const intento of intentos) {
    assert.throws(
      () => memoria.resolverRutasMemoria({ ...intento, baseDir }),
      /no permitidos|solo admite|vacío|fuera del directorio/i,
      `debe rechazar ${JSON.stringify(intento)}`
    );
  }

  // Intentar escribir con un ID malicioso no debe crear archivos fuera de la base.
  assert.throws(() => memoria.guardarMemoriaExpediente({
    estudioId: '../escape',
    expedienteId: EXPEDIENTE_A,
    contenido: 'x',
    baseDir,
  }));
  assert.deepEqual(fs.readdirSync(baseDir), [], 'el directorio base debe permanecer intacto');
});


test('T15.3 aislamiento estricto por estudioId en /sesion y /descargar (incluye text/markdown)', async () => {
  const baseDir = crearBaseTemporal();
  const originalDir = process.env.CHAT_MEMORY_DIR;
  const originalSecret = process.env.JWT_SECRET;
  process.env.CHAT_MEMORY_DIR = baseDir;
  process.env.JWT_SECRET = 'secreto-memoria-test-2026';

  const Usuario = require('../../server/models/Usuario');
  const Expediente = require('../../server/models/Expediente');
  const SesionChat = require('../../server/models/SesionChat');

  const usuarioA = { _id: '507f1f77bcf86cd799439011', nombre: 'Abogado A', rol: 'abogado', activo: true, estudioId: ESTUDIO_A };
  const usuarioB = { _id: '507f1f77bcf86cd799439022', nombre: 'Abogado B', rol: 'abogado', activo: true, estudioId: ESTUDIO_B };

  const expedienteDoc = {
    _id: EXPEDIENTE_A,
    caratula: 'Pérez c/ Gómez s/ Daños',
    numero: '123',
    ano: 2026,
    juzgado: 'Juzgado Civil 1',
    fuero: 'Civil',
    estado: 'activo',
    estudioId: ESTUDIO_A,
    abogadoAsignado: usuarioA._id,
    creadoPor: usuarioA._id,
    // El usuario B tiene acceso compartido puntual: aun así no puede ver la memoria de otro estudio.
    compartidoCon: [usuarioB._id],
    memoriaPersistente: [],
    memoriaIA: { totalTurnos: 2, ultimaActividad: new Date('2026-05-10T12:00:00.000Z') },
  };

  const origFindByIdUsuario = Usuario.findById;
  const origFindByIdExpediente = Expediente.findById;
  const origUpdateOneExpediente = Expediente.updateOne;
  const origFindOneSesion = SesionChat.findOne;
  const origUpdateManySesion = SesionChat.updateMany;

  Usuario.findById = (id) => ({
    select: async () => ([usuarioA._id, usuarioB._id].includes(String(id))
      ? (String(id) === usuarioA._id ? usuarioA : usuarioB)
      : null),
  });
  Expediente.findById = () => ({
    populate: () => expedienteDoc,
    then: (resolver) => Promise.resolve(expedienteDoc).then(resolver),
  });
  Expediente.updateOne = async () => ({ acknowledged: true });
  SesionChat.findOne = () => ({
    sort: () => ({ lean: async () => null }),
    lean: async () => null,
  });
  SesionChat.updateMany = async () => ({ acknowledged: true });

  memoria.guardarMemoriaExpediente({
    estudioId: ESTUDIO_A,
    expedienteId: EXPEDIENTE_A,
    contenido: memoria.construirResumenEstructurado({
      expediente: expedienteDoc,
      estudioId: ESTUDIO_A,
      ultimoPunto: 'Continuar con la contestación de demanda.',
    }),
    baseDir,
  });
  memoria.anexarTurnoHistorial({
    estudioId: ESTUDIO_A,
    expedienteId: EXPEDIENTE_A,
    pregunta: 'Consulta previa',
    respuesta: 'Respuesta previa',
    baseDir,
  });

  delete require.cache[require.resolve('../../server/routes/lexpy.routes')];
  const lexpyRoutes = require('../../server/routes/lexpy.routes');
  const { errorHandler } = require('../../server/middleware/errorHandler');

  const app = express();
  app.use(express.json());
  app.use('/api/lexpy', lexpyRoutes);
  app.use(errorHandler);

  const server = app.listen(0);
  try {
    const tokenA = jwt.sign({ id: usuarioA._id, rol: 'abogado' }, process.env.JWT_SECRET);
    const tokenB = jwt.sign({ id: usuarioB._id, rol: 'abogado' }, process.env.JWT_SECRET);

    const sesionA = await peticionHttp(server, {
      urlPath: `/api/lexpy/sesion?expedienteId=${EXPEDIENTE_A}`,
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(sesionA.status, 200, 'el titular del estudio debe poder reanudar su memoria');
    assert.match(sesionA.body, /Continuar con la contestación de demanda\./);
    assert.equal(sesionA.json.data.tieneMemoria, true);
    assert.equal(sesionA.json.data.tieneHistorial, true);

    const sesionB = await peticionHttp(server, {
      urlPath: `/api/lexpy/sesion?expedienteId=${EXPEDIENTE_A}`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(sesionB.status, 403, 'un estudio distinto nunca puede leer la memoria del expediente');

    const descargaA = await peticionHttp(server, {
      urlPath: `/api/lexpy/memoria/${EXPEDIENTE_A}/descargar?tipo=memoria`,
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(descargaA.status, 200);
    assert.match(String(descargaA.headers['content-type']), /text\/markdown; charset=utf-8/i);
    assert.match(String(descargaA.headers['content-disposition']), /attachment; filename="memoria_ia_.*\.md"/);
    assert.match(descargaA.body, /MEMORIA DEL CASO/);

    const descargaHistorial = await peticionHttp(server, {
      urlPath: `/api/lexpy/memoria/${EXPEDIENTE_A}/descargar?tipo=historial`,
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(descargaHistorial.status, 200);
    assert.match(descargaHistorial.body, /# Historial de consultas/);

    const descargaB = await peticionHttp(server, {
      urlPath: `/api/lexpy/memoria/${EXPEDIENTE_A}/descargar?tipo=memoria`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(descargaB.status, 403, 'la descarga también queda aislada por estudio');

    const tipoInvalido = await peticionHttp(server, {
      urlPath: `/api/lexpy/memoria/${EXPEDIENTE_A}/descargar?tipo=../../etc/passwd`,
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(tipoInvalido.status, 400, 'el parámetro tipo sólo admite memoria|historial');

    const sinToken = await peticionHttp(server, { urlPath: `/api/lexpy/sesion?expedienteId=${EXPEDIENTE_A}` });
    assert.equal(sinToken.status, 401, 'la memoria exige autenticación');
  } finally {
    server.close();
    Usuario.findById = origFindByIdUsuario;
    Expediente.findById = origFindByIdExpediente;
    Expediente.updateOne = origUpdateOneExpediente;
    SesionChat.findOne = origFindOneSesion;
    SesionChat.updateMany = origUpdateManySesion;
    delete require.cache[require.resolve('../../server/routes/lexpy.routes')];
    if (originalDir === undefined) delete process.env.CHAT_MEMORY_DIR;
    else process.env.CHAT_MEMORY_DIR = originalDir;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});



test('T15.4 continuidad: el prompt enviado al proveedor incluye la memoria y los últimos turnos', async () => {
  const baseDir = crearBaseTemporal();
  const originalDir = process.env.CHAT_MEMORY_DIR;
  process.env.CHAT_MEMORY_DIR = baseDir;

  memoria.guardarMemoriaExpediente({
    estudioId: ESTUDIO_A,
    expedienteId: EXPEDIENTE_A,
    contenido: memoria.construirResumenEstructurado({
      expediente: { _id: EXPEDIENTE_A, caratula: 'Pérez c/ Gómez s/ Daños' },
      estudioId: ESTUDIO_A,
      hechos: 'ANTECEDENTE-MEMORIA-2026: prescripción bienal opuesta por la demandada.',
      ultimoPunto: 'Se analizó la excepción de prescripción.',
    }),
    baseDir,
  });

  const contextoMemoria = memoria.construirContextoContinuidad({
    memoriaMd: memoria.leerMemoriaExpediente({ estudioId: ESTUDIO_A, expedienteId: EXPEDIENTE_A, baseDir }),
    mensajes: [
      { rol: 'usuario', contenido: 'TURNO-PREVIO-UNO: ¿corre la prescripción?', fecha: new Date() },
      { rol: 'asistente', contenido: 'RESPUESTA-PREVIA-UNO sobre el cómputo bienal.', fecha: new Date() },
    ],
    caratula: 'Pérez c/ Gómez s/ Daños',
  });
  assert.match(contextoMemoria, /continuación de una conversación previa/i);
  assert.match(contextoMemoria, /ANTECEDENTE-MEMORIA-2026/);
  assert.match(contextoMemoria, /TURNO-PREVIO-UNO/);

  const BaseLegal = require('../../server/models/BaseLegal');
  const Jurisprudencia = require('../../server/models/Jurisprudencia');
  const AprendizajeSistema = require('../../server/models/AprendizajeSistema');
  const tokenAccounting = require('../../server/services/tokenAccountingService');
  const aiProvider = require('../../server/services/aiProviderService');
  const agentMemory = require('../../server/services/agentMemoryService');
  const otelax = require('../../server/services/otelaxWisdomService');
  const fallback = require('../../server/services/institutionalWebFallback');
  const scraper = require('../../server/services/scraperService');
  const contextoServicio = require('../../server/services/expedientesContextService');
  const documentProcessor = require('../../server/services/documentProcessorService');

  const originales = {
    baseFind: BaseLegal.find,
    jurisFind: Jurisprudencia.find,
    aprendizFind: AprendizajeSistema.find,
    aprendizCreate: AprendizajeSistema.create,
    verificarTokens: tokenAccounting.verificarDisponibilidadTokens,
    registrarTokens: tokenAccounting.registrarConsumoTokens,
    generar: aiProvider.generarRespuestaIA,
    recuperarMemoria: agentMemory.recuperarMemoriaContextual,
    buscarHibrido: otelax.buscarHibridoOtelaxWisdom,
    estilo: otelax.obtenerEstiloForense,
    fallbackWeb: fallback.ejecutarFallbackInstitucional,
    fuentes: scraper.buscarEnFuentesExternas,
    contextoExpedientes: contextoServicio.buscarContextoExpedientesYPDFs,
    docsExpediente: documentProcessor.obtenerContextoDocumentosExpediente,
  };

  const consultaVacia = () => ({
    limit: async () => [],
    sort: () => ({ limit: async () => [] }),
    lean: async () => [],
  });

  const payloads = [];

  BaseLegal.find = consultaVacia;
  Jurisprudencia.find = consultaVacia;
  AprendizajeSistema.find = consultaVacia;
  AprendizajeSistema.create = async () => ({});
  tokenAccounting.verificarDisponibilidadTokens = async () => ({ permitido: true });
  tokenAccounting.registrarConsumoTokens = async () => ({});
  aiProvider.generarRespuestaIA = async (opciones) => {
    payloads.push(opciones);
    return { texto: 'Respuesta forense de prueba.', usage: null, proveedor: 'test', modelo: 'test-model' };
  };
  agentMemory.recuperarMemoriaContextual = async () => '';
  otelax.buscarHibridoOtelaxWisdom = async () => ({
    evidenciaSuficiente: false,
    resultados: [],
    motivoInsuficiencia: 'Sin evidencia local suficiente.',
    normasRelacionadas: [],
    advertenciasVigencia: [],
  });
  otelax.obtenerEstiloForense = () => '';
  fallback.ejecutarFallbackInstitucional = async () => null;
  scraper.buscarEnFuentesExternas = async () => null;
  contextoServicio.buscarContextoExpedientesYPDFs = async () => null;
  documentProcessor.obtenerContextoDocumentosExpediente = async () => '';

  try {
    delete require.cache[require.resolve('../../server/services/lexpyService')];
    const { procesarConsultaLexPY } = require('../../server/services/lexpyService');

    const resultado = await procesarConsultaLexPY({
      pregunta: '¿Seguimos con la contestación de demanda?',
      usuarioId: '507f1f77bcf86cd799439011',
      usuarioRol: 'abogado',
      expedienteId: EXPEDIENTE_A,
      modo: 'MODO_CHAT',
      contextoMemoria,
    });

    assert.ok(resultado && resultado.respuesta, 'el servicio debe devolver una respuesta');
    assert.equal(payloads.length, 1, 'debe invocarse exactamente una vez al proveedor de IA');

    const system = String(payloads[0].system || '');
    assert.match(system, /MEMORIA CONVERSACIONAL DEL EXPEDIENTE/, 'el system prompt debe declarar la memoria');
    assert.match(system, /continuación de una conversación previa/i);
    assert.match(system, /ANTECEDENTE-MEMORIA-2026/, 'la memoria consolidada debe viajar en el prompt');
    assert.match(system, /TURNO-PREVIO-UNO/, 'los últimos turnos previos deben viajar en el prompt');
  } finally {
    BaseLegal.find = originales.baseFind;
    Jurisprudencia.find = originales.jurisFind;
    AprendizajeSistema.find = originales.aprendizFind;
    AprendizajeSistema.create = originales.aprendizCreate;
    tokenAccounting.verificarDisponibilidadTokens = originales.verificarTokens;
    tokenAccounting.registrarConsumoTokens = originales.registrarTokens;
    aiProvider.generarRespuestaIA = originales.generar;
    agentMemory.recuperarMemoriaContextual = originales.recuperarMemoria;
    otelax.buscarHibridoOtelaxWisdom = originales.buscarHibrido;
    otelax.obtenerEstiloForense = originales.estilo;
    fallback.ejecutarFallbackInstitucional = originales.fallbackWeb;
    scraper.buscarEnFuentesExternas = originales.fuentes;
    contextoServicio.buscarContextoExpedientesYPDFs = originales.contextoExpedientes;
    documentProcessor.obtenerContextoDocumentosExpediente = originales.docsExpediente;
    delete require.cache[require.resolve('../../server/services/lexpyService')];
    if (originalDir === undefined) delete process.env.CHAT_MEMORY_DIR;
    else process.env.CHAT_MEMORY_DIR = originalDir;
  }
});

test('T15.5 el controlador del chat lee la memoria, la inyecta y persiste la bitácora', () => {
  const controlador = fs.readFileSync(path.join(root, 'server/controllers/lexpyController.js'), 'utf8');

  assert.match(controlador, /leerMemoriaExpediente\(/, 'el chat debe leer memoria_ia.md del expediente');
  assert.match(controlador, /construirContextoContinuidad\(/, 'debe construir el bloque de continuidad');
  assert.match(controlador, /contextoMemoria,/, 'debe enviar el contexto de memoria al servicio de IA');
  assert.match(controlador, /registrarTurnoMemoria\(/, 'debe registrar el turno en la bitácora .md');
  assert.match(controlador, /estudioMemoria = resolverEstudioId\(/, 'el estudio se resuelve desde la ACL del expediente');

  const servicio = fs.readFileSync(path.join(root, 'server/services/lexpyService.js'), 'utf8');
  assert.match(servicio, /contextoMemoria = ''/, 'procesarConsultaTecnica debe aceptar el contexto de memoria');
  assert.match(servicio, /contextoMemoria: contextoMemoria \|\| ''/, 'debe pasarlo al prompt del sistema');

  const prompt = fs.readFileSync(path.join(root, 'server/config/techapyraSystemPrompt.js'), 'utf8');
  assert.match(prompt, /contextoMemoria = ''/, 'buildTechapyraPrompt debe aceptar contextoMemoria');
  assert.match(prompt, /bloques\.push\(contextoMemoria\.trim\(\)\)/, 'debe inyectarlo como bloque del system prompt');

  // Frontend: reanudación, barra de memoria y descarga autenticada, sin handlers inline.
  const lexpyJs = fs.readFileSync(path.join(publicDir, 'js/lexpy.js'), 'utf8');
  assert.match(lexpyJs, /sysjuridico_lexpy_ultimo_expediente/, 'debe recordar el último expediente');
  assert.match(lexpyJs, /cargarMemoriaExpediente\(/, 'debe reanudar el historial del expediente');
  assert.match(lexpyJs, /\/lexpy\/sesion\?expedienteId=/, 'debe consultar GET /api/lexpy/sesion');
  assert.match(lexpyJs, /\/memoria\/\$\{encodeURIComponent\(expedienteId\)\}\/descargar/, 'debe descargar el .md autenticado');
  assert.match(lexpyJs, /\/lexpy\/sesion\/nueva/, 'debe archivar la conversación al iniciar una nueva');

  const $ = cheerio.load(fs.readFileSync(path.join(publicDir, 'lexpy.html'), 'utf8'));
  assert.equal($('#memoriaBarra').length, 1, 'lexpy.html debe tener la barra de estado de memoria');
  assert.equal($('#btnMemoriaDescargar').length, 1);
  assert.equal($('#btnMemoriaVer').length, 1);
  assert.equal($('#btnMemoriaNueva').length, 1);
  assert.equal($('#modalMemoriaIA').length, 1, 'debe existir el modal de resumen');

  const inlineHandlers = [];
  $('*').each((_, elemento) => {
    for (const atributo of Object.keys(elemento.attribs || {})) {
      if (/^on[a-z]+$/i.test(atributo)) inlineHandlers.push(`${elemento.tagName}[${atributo}]`);
    }
  });
  assert.deepEqual(inlineHandlers, [], 'la memoria no puede introducir handlers inline (CSP)');
});
