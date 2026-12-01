const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

function peticionHttp(server, { method = 'GET', urlPath = '/', headers = {}, body = null }) {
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
          try { json = JSON.parse(data); } catch {}
          resolve({ status: res.statusCode, body: data, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('T2.3.1 obsidian.routes: rechaza peticiones sin JWT (401) y exige OBSIDIAN_API_KEY cuando está configurada', async () => {
  const Usuario = require('../../server/models/Usuario');
  const origFindById = Usuario.findById;
  const origJwt = process.env.JWT_SECRET;
  const origObsKey = process.env.OBSIDIAN_API_KEY;

  process.env.JWT_SECRET = 'test-secret-sysjuridico-2026-largo-y-seguro';
  process.env.OBSIDIAN_API_KEY = 'clave-secreta-obsidian-2026';

  const usuarioAbogado = {
    _id: '507f1f77bcf86cd799439011',
    nombre: 'Abogado Prueba',
    email: 'abogado@test.local',
    rol: 'abogado',
    activo: true,
  };

  Usuario.findById = () => ({
    select: async () => usuarioAbogado,
  });

  delete require.cache[require.resolve('../../server/routes/obsidian.routes')];
  const obsidianRoutes = require('../../server/routes/obsidian.routes');
  const { errorHandler } = require('../../server/middleware/errorHandler');

  const app = express();
  app.use(express.json());
  app.use('/api/v1', obsidianRoutes);
  app.use(errorHandler);

  const server = app.listen(0);
  try {
    // 1. Sin JWT -> 401 en /models y /chat/completions
    const rSinTokenModels = await peticionHttp(server, { urlPath: '/api/v1/models' });
    assert.equal(rSinTokenModels.status, 401, 'GET /api/v1/models debe rechazar sin JWT');

    const rSinTokenChat = await peticionHttp(server, {
      method: 'POST',
      urlPath: '/api/v1/chat/completions',
      body: { messages: [{ role: 'user', content: 'hola' }] },
    });
    assert.equal(rSinTokenChat.status, 401, 'POST /api/v1/chat/completions debe rechazar sin JWT');

    // 2. Con JWT válido pero SIN OBSIDIAN_API_KEY cuando está configurada -> 403/401
    const token = jwt.sign({ id: usuarioAbogado._id, rol: 'abogado' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const rSinApiKey = await peticionHttp(server, {
      urlPath: '/api/v1/models',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.ok([401, 403].includes(rSinApiKey.status), `Debe rechazar si falta OBSIDIAN_API_KEY (obtenido: ${rSinApiKey.status})`);

    // 3. Con JWT válido + OBSIDIAN_API_KEY incorrecta -> 403/401
    const rBadApiKey = await peticionHttp(server, {
      urlPath: '/api/v1/models',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-obsidian-api-key': 'clave-erronea',
      },
    });
    assert.ok([401, 403].includes(rBadApiKey.status), `Debe rechazar OBSIDIAN_API_KEY inválida (obtenido: ${rBadApiKey.status})`);

    // 4. Con JWT válido + OBSIDIAN_API_KEY válida -> 200
    const rOk = await peticionHttp(server, {
      urlPath: '/api/v1/models',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-obsidian-api-key': 'clave-secreta-obsidian-2026',
      },
    });
    assert.equal(rOk.status, 200, 'Debe permitir acceso con JWT válido y OBSIDIAN_API_KEY correcta');
  } finally {
    server.close();
    Usuario.findById = origFindById;
    process.env.JWT_SECRET = origJwt;
    if (origObsKey === undefined) delete process.env.OBSIDIAN_API_KEY;
    else process.env.OBSIDIAN_API_KEY = origObsKey;
  }
});

test('T2.3.2 editor.routes: POST /export-docx exige autenticación protect (401 sin JWT)', async () => {
  delete require.cache[require.resolve('../../server/routes/editor.routes')];
  const editorRoutes = require('../../server/routes/editor.routes');
  const { errorHandler } = require('../../server/middleware/errorHandler');

  const app = express();
  app.use(express.json());
  app.use('/api/editor', editorRoutes);
  app.use(errorHandler);

  const server = app.listen(0);
  try {
    const res = await peticionHttp(server, {
      method: 'POST',
      urlPath: '/api/editor/export-docx',
      body: { titulo: 'Prueba', html: '<p>Texto</p>' },
    });
    assert.equal(res.status, 401, 'POST /api/editor/export-docx debe requerir JWT');
  } finally {
    server.close();
  }
});

test('T2.3.3 accessControlService: aisla expedientes para abogados y asistentes, y bloquea IDOR', () => {
  const acl = require('../../server/services/accessControlService');
  const admin = { _id: '507f1f77bcf86cd799439001', rol: 'admin' };
  const abogadoA = { _id: '507f1f77bcf86cd799439011', rol: 'abogado' };
  const abogadoB = { _id: '507f1f77bcf86cd799439022', rol: 'abogado' };
  const asistente = { _id: '507f1f77bcf86cd799439033', rol: 'asistente' };

  const expA = {
    _id: '507f1f77bcf86cd799439099',
    abogadoAsignado: abogadoA._id,
    creadoPor: abogadoA._id,
    compartidoCon: [],
  };

  assert.equal(acl.puedeAccederExpediente(expA, admin), true);
  assert.equal(acl.puedeAccederExpediente(expA, abogadoA), true);
  assert.equal(acl.puedeAccederExpediente(expA, abogadoB), false, 'Abogado B no debe acceder al expediente de A');
  assert.equal(acl.puedeAccederExpediente(expA, asistente), false, 'Asistente no debe acceder sin asignación/compartición');

  const expCompartido = { ...expA, compartidoCon: [abogadoB._id] };
  assert.equal(acl.puedeAccederExpediente(expCompartido, abogadoB), true);
  assert.equal(acl.esTitularOAdminExpediente(expCompartido, abogadoB), false, 'Compartido no es titular');
  assert.equal(acl.esTitularOAdminExpediente(expCompartido, abogadoA), true);

  // Filtro de listado para asistente NO debe ser vacío {}
  const filtroAsistente = acl.construirFiltroExpedientesUsuario(asistente);
  assert.ok(Array.isArray(filtroAsistente.$or), 'Asistente debe tener filtro restrictivo $or, nunca {}');

  // Escape seguro de regex
  assert.equal(acl.escaparRegex('Ley (123).*?'), 'Ley \\(123\\)\\.\\*\\?');
});

test('T2.3.4 otelaxWisdomService: excluye fichas de expedientes y documentos PENDIENTE_REVISION en búsqueda global', () => {
  const otelax = require('../../server/services/otelaxWisdomService');
  const dataDir = otelax.OTELAX_DATA_DIR;
  const expDir = path.join(dataDir, 'memoria-estudio', 'expedientes');
  const autoDir = path.join(dataDir, 'auto-aprendido');
  fs.mkdirSync(expDir, { recursive: true });
  fs.mkdirSync(autoDir, { recursive: true });

  const tokenSecretoExp = 'EXPEDIENTECONFIDENCIALX987654';
  const tokenPendiente = 'NORMAPENDIENTEZ987654';

  const expFile = path.join(expDir, '_test_privado_acl.md');
  const pendFile = path.join(autoDir, '_test_pendiente_revision.md');

  fs.writeFileSync(
    expFile,
    `---\ntitulo: "Ficha ${tokenSecretoExp}"\ntipo: "DOCTRINA"\nfuero: "CIVIL Y COMERCIAL"\nvisibilidad: "PRIVADO_ESTUDIO"\nsubtipo: "FICHA_EXPEDIENTE"\nestado_revision: "APROBADO"\n---\n\nContenido confidencial ${tokenSecretoExp}\n`,
    'utf8'
  );
  fs.writeFileSync(
    pendFile,
    `---\ntitulo: "Documento ${tokenPendiente}"\ntipo: "LEY"\nfuero: "LABORAL"\nvisibilidad: "PUBLICO_ACERVO"\norigen: "WEB_INSTITUCIONAL_AUTO"\nestado_revision: "PENDIENTE_REVISION"\n---\n\nContenido pendiente ${tokenPendiente}\n`,
    'utf8'
  );

  try {
    otelax.recargarIndice();
    const resExp = otelax.buscarEnOtelaxWisdom(tokenSecretoExp, { minScore: 1 });
    assert.equal(
      resExp.resultados.length,
      0,
      'buscarEnOtelaxWisdom nunca debe filtrar fichas privadas de expedientes en búsquedas globales'
    );

    const resPend = otelax.buscarEnOtelaxWisdom(tokenPendiente, { minScore: 1 });
    assert.equal(
      resPend.resultados.length,
      0,
      'buscarEnOtelaxWisdom no debe devolver documentos con estado_revision PENDIENTE_REVISION'
    );
  } finally {
    if (fs.existsSync(expFile)) fs.unlinkSync(expFile);
    if (fs.existsSync(pendFile)) fs.unlinkSync(pendFile);
    otelax.recargarIndice();
  }
});
