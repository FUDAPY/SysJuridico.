const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('T2.4.1 csjSyncService: no inserta expedientes ficticios ni genera cargos CARGO-CSJ-* simulados', async () => {
  const Usuario = require('../../server/models/Usuario');
  const Expediente = require('../../server/models/Expediente');
  const Cliente = require('../../server/models/Cliente');

  const origUserFind = Usuario.findById;
  const origExpCreate = Expediente.create;
  const origCliCreate = Cliente.create;

  let expCreados = 0;
  let cliCreados = 0;

  Usuario.findById = () => ({
    select: async () => ({
      _id: '507f1f77bcf86cd799439011',
      csjConfig: { conectado: true, usuarioCSJ: 'abogado_py', passwordCSJ: 'iv:tag:enc' },
      save: async () => {},
    }),
  });
  Expediente.create = async () => { expCreados++; return {}; };
  Cliente.create = async () => { cliCreados++; return { _id: '1' }; };

  delete require.cache[require.resolve('../../server/services/csjSyncService')];
  const csj = require('../../server/services/csjSyncService');

  try {
    const resSync = await csj.sincronizarExpedientesCSJ({ usuarioId: '507f1f77bcf86cd799439011' });
    assert.equal(expCreados, 0, 'No debe crear expedientes ficticios');
    assert.equal(cliCreados, 0, 'No debe crear clientes ficticios');
    assert.equal(resSync.disponible, false, 'Debe declarar disponible: false al no existir conexión oficial verificada');
    assert.equal(resSync.total, 0);

    const resCargo = await csj.prepararPresentacionElectronica({
      expedienteId: '507f1f77bcf86cd799439099',
      escritoTexto: 'Escrito de prueba',
    });
    assert.equal(resCargo.disponible, false, 'No debe simular presentación electrónica ni emitir CARGO-CSJ-*');
    assert.equal(resCargo.numeroCargo || null, null, 'Nunca debe inventar un numeroCargo');
  } finally {
    Usuario.findById = origUserFind;
    Expediente.create = origExpCreate;
    Cliente.create = origCliCreate;
  }
});

test('T2.4.2 paraguayConnectorsService: devuelve null cuando no hay resultados reales (sin textos placebo)', async () => {
  const axios = require('axios');
  const LexpyFuenteCache = require('../../server/models/LexpyFuenteCache');
  const origGet = axios.get;
  const origFindOne = LexpyFuenteCache.findOne;
  const origCreate = LexpyFuenteCache.create;

  axios.get = async () => ({ data: '<html><body><p>Sin resultados</p></body></html>' });
  LexpyFuenteCache.findOne = () => ({ sort: async () => null });
  LexpyFuenteCache.create = async () => ({});

  delete require.cache[require.resolve('../../server/services/paraguayConnectorsService')];
  const connectors = require('../../server/services/paraguayConnectorsService');

  try {
    const [rCsj, rBacn, rSilpy, rGaceta] = await Promise.all([
      connectors.buscarJurisprudenciaCSJ('desalojo inexistente xyz'),
      connectors.buscarLeyesBACN('ley inexistente xyz'),
      connectors.buscarSilpyProyectos('proyecto inexistente xyz'),
      connectors.buscarGacetaOficial('decreto inexistente xyz'),
    ]);

    assert.equal(rCsj, null, 'CSJ no debe retornar texto placebo');
    assert.equal(rBacn, null, 'BACN no debe retornar texto placebo');
    assert.equal(rSilpy, null, 'SILpy no debe retornar texto placebo');
    assert.equal(rGaceta, null, 'Gaceta Oficial no debe retornar texto placebo');
  } finally {
    axios.get = origGet;
    LexpyFuenteCache.findOne = origFindOne;
    LexpyFuenteCache.create = origCreate;
  }
});

test('T2.4.3 institutionalWebFallback: bloquea SSRF a IPs privadas/localhost y marca vigencia NO_VERIFICADA', () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, '../../server/services/institutionalWebFallback.js'),
    'utf8'
  );
  assert.doesNotMatch(src, /vigencia:\s*['"]Vigente['"]/, 'No debe hardcodear vigencia Vigente sin verificación');
  assert.match(src, /vigencia:\s*['"]NO_VERIFICADA['"]/, 'Debe marcar vigencia como NO_VERIFICADA');

  delete require.cache[require.resolve('../../server/services/institutionalWebFallback')];
  const webFb = require('../../server/services/institutionalWebFallback');
  assert.equal(typeof webFb.esUrlValidaParaExtraccion, 'function');
  assert.equal(webFb.esUrlValidaParaExtraccion('http://127.0.0.1:4000/api/health'), false);
  assert.equal(webFb.esUrlValidaParaExtraccion('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(webFb.esUrlValidaParaExtraccion('http://localhost:27017'), false);
  assert.equal(webFb.esUrlValidaParaExtraccion('http://10.0.0.5/internal'), false);
  assert.equal(webFb.esUrlValidaParaExtraccion('https://www.bacn.gov.py/leyes-paraguayas'), true);
});

test('T2.4.4 creditoService y liquidacionLaboralService: no propagan NaN ni Invalid Date', () => {
  const { generarPlanPagos } = require('../../server/services/creditoService');
  const plan = generarPlanPagos({
    honorariosTotales: 'no-numero',
    entregaInicial: undefined,
    cantidadCuotas: 0,
    fechaInicio: 'fecha-invalida',
  });
  assert.equal(Number.isNaN(plan.saldoPendiente), false);
  assert.equal(Number.isNaN(plan.planPagos[0].montoEsperado), false);
  assert.equal(Number.isNaN(plan.planPagos[0].fechaVencimiento.getTime()), false);

  const { calcularAntiguedad } = require('../../server/services/liquidacionLaboralService');
  assert.throws(() => calcularAntiguedad('invalida', '2026-01-01'), /fecha/i);
});
