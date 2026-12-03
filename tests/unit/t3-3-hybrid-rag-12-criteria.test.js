const test = require('node:test');
const assert = require('node:assert/strict');

const { ingestarDocumentoOtelax, crearStoreMemoria } = require('../../server/services/otelaxIngestionService');
const { buscarHibrido } = require('../../server/services/otelaxHybridRagService');

async function construirCorpusDePrueba() {
  const store = crearStoreMemoria();

  // 1. Código Civil Paraguayo (Ley N° 1183/1985) — APROBADO
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/civil/codigo-civil-preliminar.md',
    metadata: {
      titulo: 'Código Civil Paraguayo (Ley N° 1183/1985) — Título Preliminar',
      tipo: 'CODIGO',
      fuero: 'CIVIL Y COMERCIAL',
      numero_norma: 'Ley N° 1183/1985',
      fuente: 'BACN — Biblioteca y Archivo del Congreso de la Nación',
      url_fuente: 'https://www.bacn.gov.py/leyes-paraguayas/5293/ley-n-1183-codigo-civil',
      vigencia: 'Vigente',
      estado_revision: 'APROBADO',
      origen: 'REPO_GITHUB_ZETTI',
    },
    contenido: `
## Resumen y Comentario
Análisis doctrinario sobre la aplicación temporal de las leyes y el principio de irretroactividad.

## Texto Íntegro
### TÍTULO PRELIMINAR — DE LAS DISPOSICIONES GENERALES

**Art. 2.-** Las leyes disponen para el futuro, no tienen efecto retroactivo, ni pueden alterar los derechos adquiridos. Las leyes nuevas deben ser aplicadas a los hechos anteriores solamente cuando priven a las personas de meros derechos en expectativa.

**Art. 6.-** Los jueces no pueden dejar de juzgar en caso de silencio, oscuridad o insuficiencia de las leyes.
`,
  });

  // 2. Acordada N° 1233/2018 (cita a Acordada N° 1107/2016) — APROBADO
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/civil/acordada-1233-2018.md',
    metadata: {
      titulo: 'Acordada N° 1233/2018 — Notificación electrónica Civil y Comercial',
      tipo: 'ACORDADA',
      fuero: 'CIVIL Y COMERCIAL',
      numero_norma: 'Acordada N° 1233/2018',
      fuente: 'Corte Suprema de Justicia del Paraguay',
      url_fuente: 'https://www.pj.gov.py/images/contenido/acordadas/acordada1233.pdf',
      vigencia: 'Vigente',
      estado_revision: 'APROBADO',
    },
    contenido: `
## Parte resolutiva

**Artículo 1.** Disponer la ampliación de la notificación electrónica a todas las partes del proceso en los Juzgados Civiles y Comerciales aplicando la Acordada N° 1107/2016.
Se exceptúan:
- a) el traslado de la demanda y la reconvención;
- b) las comunicaciones a personas extrañas al proceso;
- c) los casos dispuestos por el Magistrado.
`,
  });

  // 3. Acordada N° 1107/2016 (norma relacionada citada por Acordada 1233/2018) — APROBADO
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/civil/acordada-1107-2016.md',
    metadata: {
      titulo: 'Acordada N° 1107/2016 — Implementación del Trámite Electrónico',
      tipo: 'ACORDADA',
      fuero: 'CIVIL Y COMERCIAL',
      numero_norma: 'Acordada N° 1107/2016',
      fuente: 'Corte Suprema de Justicia del Paraguay',
      url_fuente: 'https://www.pj.gov.py/images/contenido/acordadas/acordada1107.pdf',
      vigencia: 'NO_VERIFICADA',
      estado_revision: 'APROBADO',
    },
    contenido: `
**Artículo 1.** Aprobar el protocolo de trámite judicial electrónico y notificaciones electrónicas en el Poder Judicial.
`,
  });

  // 4. Código del Trabajo (Ley N° 213/1993) — APROBADO
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/laboral/codigo-trabajo-despido.md',
    metadata: {
      titulo: 'Código del Trabajo (Ley N° 213/1993)',
      tipo: 'CODIGO',
      fuero: 'LABORAL',
      numero_norma: 'Ley N° 213/1993',
      fuente: 'BACN',
      url_fuente: 'https://www.bacn.gov.py/leyes-paraguayas/2608/ley-n-213-establece-el-codigo-del-trabajo',
      vigencia: 'Vigente',
      estado_revision: 'APROBADO',
    },
    contenido: `
### CAPÍTULO IX — DE LA TERMINACIÓN DE LOS CONTRATOS DE TRABAJO

**Art. 91.-** En caso de despido sin causa justificada dispuesto por el empleador, habiendo o no mediado preaviso, éste deberá abonar al trabajador una indemnización equivalente a quince salarios diarios por cada año de servicio o fracción superior a seis meses.
`,
  });

  // 5. Documento PENDIENTE_REVISION (jamás debe aparecer como fuente verificada)
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'auto-aprendido/borrador-pendiente.md',
    metadata: {
      titulo: 'Resolución sin revisar sobre notificaciones electrónicas',
      tipo: 'RESOLUCION',
      fuero: 'CIVIL Y COMERCIAL',
      numero_norma: 'Resolución N° 999/2026',
      fuente: 'Web automática',
      vigencia: 'Vigente',
      estado_revision: 'PENDIENTE_REVISION',
      origen: 'WEB_INSTITUCIONAL_AUTO',
    },
    contenido: `**Artículo 1.** Texto automático pendiente de revisión sobre notificación electrónica y traslado de demanda.`,
  });

  // 6. Documento privado de ESTUDIO A (modelo interno aprobado del Estudio A)
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'memoria-estudio/estudio-a/estrategia-usucapion.md',
    estudioId: 'estudio_A_001',
    usuarioPropietario: 'abogado_A_001',
    metadata: {
      titulo: 'Guía interna Estudio A — Estrategia de Usucapión',
      tipo: 'DOCTRINA',
      fuero: 'CIVIL Y COMERCIAL',
      visibilidad: 'PRIVADO_ESTUDIO',
      estado_revision: 'APROBADO',
      vigencia: 'Vigente',
    },
    contenido: `Estrategia confidencial del Estudio A para demanda de usucapión y posesión veinteañal de inmuebles urbanos.`,
  });

  // 7. Ficha de expediente privado (jamás debe aparecer en búsqueda global)
  await ingestarDocumentoOtelax({
    store,
    claveCanon: 'memoria-estudio/expedientes/exp-confidencial-123.md',
    estudioId: 'estudio_A_001',
    metadata: {
      titulo: 'Ficha Expediente Confidencial Juan Perez s/ Despido',
      tipo: 'OTRO',
      subtipo: 'FICHA_EXPEDIENTE',
      visibilidad: 'PRIVADO_ESTUDIO',
      estado_revision: 'APROBADO',
    },
    contenido: `Datos privados del cliente Juan Perez sobre despido sin causa justificada e indemnización.`,
  });

  return store;
}

test('T3.3 (Criterios 1, 2, 3, 4, 5, 6): léxico, semántico, fusión RRF, re-ranking jurídico, artículos y metadatos', async () => {
  const store = await construirCorpusDePrueba();

  // Criterio 1 + 3 + 4 + 5 + 6: Consulta con artículo exacto -> debe priorizar Art. 2 TEXTO_NORMATIVO sobre Resumen doctrinario
  const resArt2 = await buscarHibrido('Art. 2 Ley 1183/1985 irretroactividad de las leyes y derechos adquiridos', {
    store,
    estudioId: 'estudio_A_001',
  });
  assert.equal(resArt2.evidenciaSuficiente, true);
  assert.ok(resArt2.resultados.length >= 1);
  const top = resArt2.resultados[0];
  assert.equal(top.articuloNumero, '2');
  assert.equal(top.naturalezaContenido, 'TEXTO_NORMATIVO');
  assert.equal(top.scores.metodoMatch, 'hibrido');
  assert.ok(top.scores.lexico > 0 && top.scores.semantico > 0 && top.scores.rrf > 0);
  // Conservación de metadatos
  assert.equal(top.tipoInstrumento, 'CODIGO');
  assert.equal(top.anioNorma, 1985);
  assert.equal(top.jurisdiccion, 'Paraguay');
  assert.equal(top.urlProcedencia, 'https://www.bacn.gov.py/leyes-paraguayas/5293/ley-n-1183-codigo-civil');

  // Criterio 2: Recuperación semántica (consulta por sinónimos "cesantía laboral y estabilidad del trabajador" -> recupera Art. 91 despido)
  const resSem = await buscarHibrido('cesantía laboral estabilidad y preaviso del trabajador', {
    store,
    estudioId: 'estudio_A_001',
  });
  assert.equal(resSem.evidenciaSuficiente, true);
  assert.ok(
    resSem.resultados.some((r) => r.numeroNorma === 'Ley N° 213/1993' && r.articuloNumero === '91'),
    'La búsqueda semántica debe recuperar Art. 91 del Código del Trabajo mediante sinónimos jurídicos'
  );
});

test('T3.3 (Criterios 7 y 8): detección de duplicados y control de versiones con historial', async () => {
  const store = crearStoreMemoria();
  const contenidoV1 = '**Art. 1.-** Versión original del artículo primero sobre obligaciones civiles.';
  const contenidoV2 = '**Art. 1.-** Versión modificada del artículo primero sobre obligaciones civiles y comerciales.';

  const r1 = await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/ley-prueba.md',
    contenido: contenidoV1,
    metadata: { titulo: 'Ley de Prueba', tipo: 'LEY', estado_revision: 'APROBADO' },
  });
  assert.equal(r1.accion, 'CREADO');
  assert.equal(r1.version, 1);

  // Criterio 7a: mismo claveCanon + mismo contenido -> duplicado omitido
  const rDup1 = await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/ley-prueba.md',
    contenido: contenidoV1,
    metadata: { titulo: 'Ley de Prueba', tipo: 'LEY', estado_revision: 'APROBADO' },
  });
  assert.equal(rDup1.duplicado, true);
  assert.equal(rDup1.accion, 'OMITIDO_DUPLICADO');

  // Criterio 7b: distinta claveCanon + mismo contentHash en mismo ámbito -> duplicado por hash
  const rDup2 = await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/copia-ley-prueba.md',
    contenido: contenidoV1,
    metadata: { titulo: 'Copia Ley de Prueba', tipo: 'LEY', estado_revision: 'APROBADO' },
  });
  assert.equal(rDup2.duplicado, true);
  assert.equal(rDup2.accion, 'OMITIDO_DUPLICADO_HASH');

  // Criterio 8: actualización de contenido -> version 2 + historialVersiones conserva v1
  const rV2 = await ingestarDocumentoOtelax({
    store,
    claveCanon: 'acervo/ley-prueba.md',
    contenido: contenidoV2,
    metadata: { titulo: 'Ley de Prueba', tipo: 'LEY', estado_revision: 'APROBADO' },
    notaCambio: 'Actualización normativa',
  });
  assert.equal(rV2.accion, 'ACTUALIZADO_VERSION');
  assert.equal(rV2.version, 2);

  const doc = store.documentos.get('acervo/ley-prueba.md');
  assert.equal(doc.versionActual, 2);
  assert.equal(doc.historialVersiones.length, 1);
  assert.equal(doc.historialVersiones[0].version, 1);
});

test('T3.3 (Criterios 9 y 10): aislamiento estricto entre estudios jurídicos, bloqueo de fichas y exclusión de pendientes', async () => {
  const store = await construirCorpusDePrueba();

  // Criterio 9a: Estudio B consulta sobre usucapión -> JAMÁS ve el documento privado del Estudio A
  const resEstudioB = await buscarHibrido('estrategia confidencial de usucapión y posesión veinteañal', {
    store,
    estudioId: 'estudio_B_999',
    usuarioId: 'abogado_B_999',
  });
  assert.equal(
    resEstudioB.resultados.some((r) => r.claveCanonDocumento.includes('estudio-a')),
    false,
    'Estudio B nunca debe recuperar documentos ni embeddings del Estudio A'
  );

  // Criterio 9b: Estudio A SÍ ve su documento privado
  const resEstudioA = await buscarHibrido('estrategia confidencial de usucapión y posesión veinteañal', {
    store,
    estudioId: 'estudio_A_001',
    usuarioId: 'abogado_A_001',
  });
  assert.equal(resEstudioA.evidenciaSuficiente, true);
  assert.ok(resEstudioA.resultados.some((r) => r.claveCanonDocumento.includes('estudio-a')));

  // Criterio 9c: Fichas de expedientes JAMÁS aparecen en búsqueda global (ni para el mismo estudio)
  const resFicha = await buscarHibrido('Juan Perez despido sin causa justificada indemnización', {
    store,
    estudioId: 'estudio_A_001',
    usuarioId: 'abogado_A_001',
  });
  assert.equal(
    resFicha.resultados.some((r) => r.claveCanonDocumento.includes('expedientes/')),
    false,
    'Las fichas de expedientes privados jamás deben incorporarse a la búsqueda global'
  );

  // Criterio 10: Documentos PENDIENTE_REVISION jamás aparecen como fuentes verificadas
  const resPendiente = await buscarHibrido('Resolución 999/2026 notificación electrónica traslado de demanda', {
    store,
    estudioId: 'estudio_A_001',
  });
  assert.equal(
    resPendiente.resultados.some((r) => r.claveCanonDocumento.includes('borrador-pendiente')),
    false,
    'Los documentos PENDIENTE_REVISION deben quedar excluidos'
  );
});

test('T3.3 (Criterios 11 y 12): trazabilidad de citas, normas relacionadas y detección de evidencia insuficiente', async () => {
  const store = await construirCorpusDePrueba();

  // Criterio 11: Acordada 1233/2018 debe incluir cita rastreable y detectar Acordada 1107/2016 como norma relacionada
  const resAcordada = await buscarHibrido('excepciones a la notificación electrónica traslado de la demanda Acordada 1233/2018', {
    store,
    estudioId: 'estudio_A_001',
  });
  assert.equal(resAcordada.evidenciaSuficiente, true);
  assert.ok(resAcordada.citasRastreables.length >= 1);
  assert.match(resAcordada.citasRastreables[0].cita, /Acordada N° 1233\/2018/);
  assert.match(resAcordada.citasRastreables[0].cita, /Art\. 1/);
  assert.ok(
    resAcordada.normasRelacionadas.some((n) => n.numeroNorma === 'Acordada N° 1107/2016'),
    'Debe recuperar Acordada 1107/2016 como norma relacionada'
  );

  // Criterio 12: Consulta sin evidencia en el corpus -> evidenciaSuficiente: false y resultados vacíos
  const resSinEvidencia = await buscarHibrido('reglamento astronáutico de minería espacial en Marte decreto 88442', {
    store,
    estudioId: 'estudio_A_001',
  });
  assert.equal(resSinEvidencia.evidenciaSuficiente, false);
  assert.deepEqual(resSinEvidencia.resultados, []);
  assert.ok(resSinEvidencia.motivoInsuficiencia && resSinEvidencia.motivoInsuficiencia.length > 10);
});
