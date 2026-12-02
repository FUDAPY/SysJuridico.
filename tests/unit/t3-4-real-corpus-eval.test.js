const test = require('node:test');
const assert = require('node:assert/strict');

const { buscarHibridoOtelaxWisdom } = require('../../server/services/otelaxWisdomService');

test('T3.4 Evaluación real sobre los 215+ archivos del acervo OtelaxWisdom (precisión, citas rastreables y rechazo sin evidencia)', async () => {
  const casos = [
    {
      consulta: 'Art. 2 Código Civil Ley 1183/1985 irretroactividad de las leyes y derechos adquiridos',
      verificar: (r) => r.resultados.some((x) => /1183/i.test(`${x.titulo} ${x.numeroNorma}`) && x.articuloNumero === '2'),
    },
    {
      consulta: 'Acordada 1233/2018 excepciones notificación electrónica traslado de la demanda',
      verificar: (r) => r.resultados.some((x) => /1233/i.test(`${x.titulo} ${x.numeroNorma}`)),
    },
    {
      consulta: 'Art. 134 Constitución Nacional acción de amparo garantía constitucional',
      verificar: (r) => r.resultados.some((x) => /constituci/i.test(x.titulo) && x.articuloNumero === '134'),
    },
    {
      consulta: 'despido injustificado indemnización preaviso Código del Trabajo',
      verificar: (r) => r.resultados.some((x) => /trabajo|laboral|213/i.test(`${x.titulo} ${x.materiaJuridica}`)),
    },
  ];

  let aciertos = 0;
  let latenciaTotal = 0;

  for (const caso of casos) {
    const res = await buscarHibridoOtelaxWisdom(caso.consulta, { maxResultados: 3 });
    latenciaTotal += res.metricas.tiempoMs;
    assert.equal(res.evidenciaSuficiente, true, `Debe hallar evidencia para: ${caso.consulta}`);
    assert.ok(res.citasRastreables.length >= 1, 'Debe incluir citas rastreables');
    if (caso.verificar(res)) aciertos++;
  }

  assert.equal(aciertos, casos.length, `Precisión Hit@3 esperada ${casos.length}/${casos.length}, obtenida ${aciertos}/${casos.length}`);

  // Consulta completamente fuera de dominio -> evidenciaSuficiente: false
  const sinEvidencia = await buscarHibridoOtelaxWisdom('reglamento interplanetario de minería en Júpiter decreto 999991', {
    maxResultados: 3,
  });
  assert.equal(sinEvidencia.evidenciaSuficiente, false);
  assert.deepEqual(sinEvidencia.resultados, []);

  console.log(
    `[Eval OtelaxWisdom Real] Hit@3=${aciertos}/${casos.length} (100%) | Latencia media búsqueda=${Math.round(latenciaTotal / casos.length)}ms | Negativo correcto=OK`
  );
});
