const mongoose = require('mongoose');
const OtelaxFragmento = require('../models/OtelaxFragmento');
const { normalizarTexto } = require('./otelaxChunkerService');
const { generarEmbedding, similitudCoseno } = require('./otelaxEmbeddingService');
const { expandirConsultaJuridica } = require('./legalQueryService');

const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en', 'y', 'o', 'u',
  'que', 'por', 'para', 'con', 'sin', 'sobre', 'entre', 'desde', 'hasta', 'se', 'su', 'sus', 'es',
  'son', 'fue', 'ser', 'esta', 'este', 'esto', 'como', 'mas', 'pero', 'si', 'no', 'ni', 'ya',
  'cual', 'quien', 'cuando', 'donde', 'articulo', 'art', 'ley', 'codigo', 'paraguay', 'paraguayo',
]);

/**
 * Construye filtro MongoDB estricto de ACL y verificación.
 * - Jamás incluye fichas de expedientes en búsqueda global.
 * - Jamás incluye documentos PENDIENTE_REVISION / RECHAZADO / OBSERVADO como fuentes verificadas.
 * - Aísla estrictamente por estudioId y usuarioPropietario.
 */
function construirFiltroACL({
  usuarioId = null,
  estudioId = null,
  rol = 'abogado',
  incluirPendientes = false,
  materia = null,
  tipoInstrumento = null,
} = {}) {
  const filtro = {
    esFichaExpediente: false,
  };

  if (incluirPendientes && rol === 'admin') {
    filtro.estadoVerificacion = { $ne: 'RECHAZADO' };
  } else {
    filtro.estadoVerificacion = { $in: ['APROBADO', 'VERIFICADO_HUMANO'] };
  }

  const condicionesVisibilidad = [{ visibilidad: 'PUBLICO_ACERVO' }];
  if (estudioId) {
    condicionesVisibilidad.push({
      visibilidad: 'PRIVADO_ESTUDIO',
      estudioId: mongoose.Types.ObjectId.isValid(estudioId) ? new mongoose.Types.ObjectId(estudioId) : estudioId,
    });
  }
  if (usuarioId) {
    const uid = mongoose.Types.ObjectId.isValid(usuarioId) ? new mongoose.Types.ObjectId(usuarioId) : usuarioId;
    condicionesVisibilidad.push({ visibilidad: 'PRIVADO_USUARIO', usuarioPropietario: uid });
    condicionesVisibilidad.push({ visibilidad: 'PRIVADO_USUARIO', usuariosAutorizados: uid });
  }
  filtro.$or = condicionesVisibilidad;

  if (materia) {
    filtro.materiaJuridica = String(materia).trim().toUpperCase();
  }
  if (tipoInstrumento) {
    filtro.tipoInstrumento = String(tipoInstrumento).trim().toUpperCase();
  }

  return filtro;
}

/**
 * Segunda barrera ACL en memoria (garantiza que ningún fragmento ni embedding de otro estudio
 * o pendiente de revisión pueda evaluarse en el ranking vectorial).
 */
function cumpleACLFragmento(frag, { usuarioId = null, estudioId = null, rol = 'abogado', incluirPendientes = false } = {}) {
  if (!frag || frag.esFichaExpediente) return false;

  const est = String(frag.estadoVerificacion || 'PENDIENTE_REVISION').toUpperCase();
  if (!(incluirPendientes && rol === 'admin')) {
    if (est !== 'APROBADO' && est !== 'VERIFICADO_HUMANO') return false;
  } else if (est === 'RECHAZADO') {
    return false;
  }

  const vis = frag.visibilidad || 'PUBLICO_ACERVO';
  if (vis === 'PUBLICO_ACERVO') return true;
  if (vis === 'PRIVADO_ESTUDIO') {
    return Boolean(estudioId && frag.estudioId && String(frag.estudioId) === String(estudioId));
  }
  if (vis === 'PRIVADO_USUARIO') {
    if (!usuarioId) return false;
    const uid = String(usuarioId);
    if (frag.usuarioPropietario && String(frag.usuarioPropietario) === uid) return true;
    if (Array.isArray(frag.usuariosAutorizados) && frag.usuariosAutorizados.some((u) => String(u) === uid)) {
      return true;
    }
    return false;
  }
  return false;
}

function extraerIntencionConsulta(consulta) {
  const raw = String(consulta || '');
  const norm = normalizarTexto(raw);
  const tokens = norm.split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  // Detectar artículos solicitados (ej. "art. 134", "articulo 2", "arts. 87 y 91")
  const articulosBuscados = new Set();
  const regArt = /\bart(?:[íi]culos?|\.?)\s*(\d+(?:\s*(?:bis|ter))?)/gi;
  let m;
  while ((m = regArt.exec(raw)) !== null) {
    articulosBuscados.add(m[1].replace(/\s+/g, ' ').trim().toLowerCase());
  }

  // Detectar números de ley/acordada (ej. "1183/85", "1183/1985", "1233/2018", "Ley 609")
  const normasBuscadas = new Set();
  const regNorma = /\b(?:ley|acordada|decreto)\s*(?:n[°ºo.]*\s*)?([\d.]+(?:\/\d{2,4})?)/gi;
  while ((m = regNorma.exec(raw)) !== null) {
    normasBuscadas.add(m[1].replace(/\./g, '').toLowerCase());
  }

  return {
    raw,
    norm,
    tokens,
    articulosBuscados: Array.from(articulosBuscados),
    normasBuscadas: Array.from(normasBuscadas),
  };
}

/**
 * 1. Recuperación Léxica (BM25-lite + coincidencia exacta de artículo y número de norma).
 */
function recuperarLexico(intencion, fragmentosPermitidos, topK = 30) {
  const { tokens, articulosBuscados, normasBuscadas } = intencion;
  const totalDocs = Math.max(1, fragmentosPermitidos.length);

  // Document frequency por token
  const df = new Map();
  for (const tok of tokens) {
    let count = 0;
    for (const f of fragmentosPermitidos) {
      const textoNorm = f.textoNormalizado || normalizarTexto(`${f.tituloDocumento} ${f.texto}`);
      if (textoNorm.includes(tok)) count++;
    }
    df.set(tok, count);
  }

  const puntuados = [];
  for (const f of fragmentosPermitidos) {
    const tituloNorm = normalizarTexto(`${f.tituloDocumento || ''} ${f.numeroNorma || ''} ${f.jerarquiaSeccion || ''}`);
    const cuerpoNorm = f.textoNormalizado || normalizarTexto(f.texto || '');
    const normaFragNorm = String(f.numeroNorma || '').replace(/\./g, '').toLowerCase();
    const artFragNorm = String(f.articuloNumero || '').trim().toLowerCase();

    let score = 0;
    let hitsTexto = 0;

    for (const tok of tokens) {
      const idf = Math.log(1 + (totalDocs - (df.get(tok) || 0) + 0.5) / ((df.get(tok) || 0) + 0.5));
      if (cuerpoNorm.includes(tok)) {
        hitsTexto++;
        score += 1.0 * idf;
      }
      if (tituloNorm.includes(tok)) {
        score += 0.85 * idf;
      }
    }

    // Coincidencia exacta de número de norma
    let matchNorma = false;
    for (const nb of normasBuscadas) {
      const soloNum = nb.split('/')[0];
      if (normaFragNorm.includes(nb) || (soloNum.length >= 2 && normaFragNorm.includes(soloNum))) {
        matchNorma = true;
        score += 4.0;
      }
    }

    // Coincidencia exacta de artículo (alta prioridad si además coincide temáticamente)
    let matchArticulo = false;
    if (artFragNorm && articulosBuscados.includes(artFragNorm)) {
      matchArticulo = true;
      score += hitsTexto > 0 || matchNorma ? 18.0 : 8.0;
    }

    if (score > 0 && (hitsTexto > 0 || matchNorma || matchArticulo)) {
      const coberturaTokens = tokens.length > 0 ? hitsTexto / tokens.length : 0;
      puntuados.push({
        frag: f,
        scoreLexico: Number(score.toFixed(4)),
        coberturaTokens: Number(coberturaTokens.toFixed(4)),
        matchArticulo,
        matchNorma,
      });
    }
  }

  puntuados.sort((a, b) => b.scoreLexico - a.scoreLexico);
  return puntuados.slice(0, topK);
}

/**
 * 2. Recuperación Semántica mediante embeddings (similitud coseno).
 */
function recuperarSemantico(embeddingConsulta, fragmentosPermitidos, topK = 30, minSimilitud = 0.14) {
  const puntuados = [];
  for (const f of fragmentosPermitidos) {
    if (!Array.isArray(f.embedding) || f.embedding.length === 0) continue;
    const sim = similitudCoseno(embeddingConsulta, f.embedding);
    if (sim >= minSimilitud) {
      puntuados.push({
        frag: f,
        scoreSemantico: Number(sim.toFixed(4)),
      });
    }
  }
  puntuados.sort((a, b) => b.scoreSemantico - a.scoreSemantico);
  return puntuados.slice(0, topK);
}

/**
 * 3. Fusión Híbrida mediante Reciprocal Rank Fusion (RRF).
 */
function fusionarRRF(rankLexico, rankSemantico, { k = 60, pesoLexico = 0.55, pesoSemantico = 0.45 } = {}) {
  const mapa = new Map();

  rankLexico.forEach((item, idx) => {
    const id = String(item.frag._id || item.frag.fragmentoHash);
    mapa.set(id, {
      frag: item.frag,
      scoreLexico: item.scoreLexico,
      coberturaTokens: item.coberturaTokens || 0,
      scoreSemantico: 0,
      rankLexico: idx + 1,
      rankSemantico: null,
      matchArticulo: item.matchArticulo,
      matchNorma: item.matchNorma,
      scoreRRF: pesoLexico / (k + idx + 1),
    });
  });

  rankSemantico.forEach((item, idx) => {
    const id = String(item.frag._id || item.frag.fragmentoHash);
    const rrfSem = pesoSemantico / (k + idx + 1);
    if (mapa.has(id)) {
      const prev = mapa.get(id);
      prev.scoreSemantico = item.scoreSemantico;
      prev.rankSemantico = idx + 1;
      prev.scoreRRF += rrfSem;
    } else {
      mapa.set(id, {
        frag: item.frag,
        scoreLexico: 0,
        coberturaTokens: 0,
        scoreSemantico: item.scoreSemantico,
        rankLexico: null,
        rankSemantico: idx + 1,
        matchArticulo: false,
        matchNorma: false,
        scoreRRF: rrfSem,
      });
    }
  });

  return Array.from(mapa.values()).map((c) => ({
    ...c,
    scoreRRF: Number(c.scoreRRF.toFixed(6)),
    metodoMatch:
      c.rankLexico && c.rankSemantico ? 'hibrido' : c.rankLexico ? 'lexico' : 'semantico',
  }));
}

/**
 * 4. Re-ranking Jurídico: prioriza artículo exacto, norma exacta, texto normativo sobre doctrina,
 * materia coincidente y vigencia verificada.
 */
function rerankearJuridico(candidatos, intencion, { materiaPreferida = null } = {}) {
  const maxRRF = Math.max(0.00001, ...candidatos.map((c) => c.scoreRRF));

  const rerankeados = candidatos.map((c) => {
    const f = c.frag;
    // Base normalizada [0, 1] desde RRF + señal semántica directa
    let score = (c.scoreRRF / maxRRF) * 0.55 + Math.min(1, c.scoreSemantico) * 0.25;

    // Bonus por coincidencia híbrida (ambos motores coinciden)
    if (c.metodoMatch === 'hibrido') score += 0.12;

    // Prioridad jurídica: artículo exacto y norma exacta
    if (c.matchArticulo) score += 0.35;
    if (c.matchNorma) score += 0.25;

    // Diferenciar texto normativo de interpretaciones doctrinarias
    if (f.naturalezaContenido === 'TEXTO_NORMATIVO') score += 0.12;
    else if (f.naturalezaContenido === 'JURISPRUDENCIA') score += 0.06;

    // Alineación de materia jurídica
    if (materiaPreferida && String(f.materiaJuridica || '').toUpperCase() === String(materiaPreferida).toUpperCase()) {
      score += 0.08;
    }

    // Estado de vigencia (transparencia: penaliza derogadas o no verificadas)
    if (f.estadoVigencia === 'VIGENTE_VERIFICADA') score += 0.05;
    else if (f.estadoVigencia === 'DEROGADA') score -= 0.18;
    else if (f.estadoVigencia === 'NO_VERIFICADA') score -= 0.04;

    return {
      ...c,
      scoreFinal: Number(Math.max(0, score).toFixed(4)),
    };
  });

  rerankeados.sort((a, b) => b.scoreFinal - a.scoreFinal);
  return rerankeados;
}

/**
 * 5. Recuperación contextual de normas relacionadas respetando la misma ACL.
 */
function recuperarNormasRelacionadas(topSeleccionados, fragmentosPermitidos, maxRelacionadas = 3) {
  const clavesYaIncluidas = new Set(topSeleccionados.map((s) => s.frag.claveCanonDocumento));
  const citasPorOrigen = [];

  for (const s of topSeleccionados) {
    const origenClave = s.frag.claveCanonDocumento;
    for (const c of s.frag.citasDetectadas || []) {
      const m = String(c).match(/(?:Ley|Acordada|Decreto)\s+N[°ºo.]*\s*([\d.]+\/\d{2,4})/i);
      if (m) citasPorOrigen.push({ cita: m[1].replace(/\./g, '').toLowerCase(), origenClave });
    }
    const rel = s.frag.relacionesNormativas || {};
    for (const lista of [rel.modificaA, rel.modificadoPor, rel.derogaA, rel.derogadoPor, rel.concordancias]) {
      for (const item of lista || []) {
        const m = String(item).match(/([\d.]+\/\d{2,4})/);
        if (m) citasPorOrigen.push({ cita: m[1].replace(/\./g, '').toLowerCase(), origenClave });
      }
    }
  }

  if (citasPorOrigen.length === 0) return [];

  const relacionadas = [];
  const vistas = new Set();
  for (const f of fragmentosPermitidos) {
    if (vistas.has(f.claveCanonDocumento)) continue;
    const normaNorm = String(f.numeroNorma || '').replace(/\./g, '').toLowerCase();
    for (const { cita, origenClave } of citasPorOrigen) {
      if (f.claveCanonDocumento === origenClave) continue;
      if (normaNorm && normaNorm.includes(cita)) {
        vistas.add(f.claveCanonDocumento);
        relacionadas.push({
          claveCanonDocumento: f.claveCanonDocumento,
          titulo: f.tituloDocumento,
          tipoInstrumento: f.tipoInstrumento,
          numeroNorma: f.numeroNorma,
          estadoVigencia: f.estadoVigencia,
          urlProcedencia: f.urlProcedencia,
          relacionPorCita: cita,
          yaIncluidaEnResultados: clavesYaIncluidas.has(f.claveCanonDocumento),
        });
        break;
      }
    }
    if (relacionadas.length >= maxRelacionadas) break;
  }

  return relacionadas;
}

function construirCitaTrazable(frag) {
  const partes = [frag.tituloDocumento];
  if (frag.numeroNorma && !frag.tituloDocumento.includes(frag.numeroNorma)) {
    partes.push(`(${frag.numeroNorma})`);
  }
  if (frag.articuloEtiqueta) {
    partes.push(`— ${frag.articuloEtiqueta}`);
  } else if (frag.jerarquiaSeccion) {
    partes.push(`— ${frag.jerarquiaSeccion}`);
  }
  return `${partes.join(' ')} [${frag.naturalezaContenido} | Vigencia: ${frag.estadoVigencia} | Fuente: ${frag.fuenteOriginal}]`;
}

/**
 * Punto de entrada principal del Motor RAG Híbrido OtelaxWisdom.
 */
async function buscarHibrido(
  consulta,
  {
    usuarioId = null,
    estudioId = null,
    rol = 'abogado',
    incluirPendientes = false,
    materia = null,
    tipoInstrumento = null,
    maxResultados = 5,
    umbralEvidencia = 0.28,
    store = null,
    embeddingLocalOnly = false,
  } = {}
) {
  const t0 = Date.now();
  const consultaExpandida = expandirConsultaJuridica(consulta);
  const intencion = extraerIntencionConsulta(consultaExpandida);

  if (!intencion.norm || intencion.norm.length < 2) {
    return {
      evidenciaSuficiente: false,
      motivoInsuficiencia: 'Consulta vacía o demasiado breve para recuperación jurídica.',
      resultados: [],
      normasRelacionadas: [],
      citasRastreables: [],
      advertenciasVigencia: [],
      metricas: { totalEvaluados: 0, candidatosLexicos: 0, candidatosSemanticos: 0, tiempoMs: 0, modoAlmacen: 'none' },
    };
  }

  let fragmentosPermitidos = [];
  let modoAlmacen = 'memoria';

  if (store && Array.isArray(store.fragmentos)) {
    fragmentosPermitidos = store.fragmentos.filter((f) => {
      if (!cumpleACLFragmento(f, { usuarioId, estudioId, rol, incluirPendientes })) return false;
      if (materia && String(f.materiaJuridica || '').toUpperCase() !== String(materia).toUpperCase()) return false;
      if (tipoInstrumento && String(f.tipoInstrumento || '').toUpperCase() !== String(tipoInstrumento).toUpperCase()) return false;
      return true;
    });
  } else if (mongoose.connection.readyState === 1) {
    modoAlmacen = 'mongodb';
    const filtro = construirFiltroACL({ usuarioId, estudioId, rol, incluirPendientes, materia, tipoInstrumento });
    const mapaCandidatos = new Map();

    // A. Recuperación léxica nativa MongoDB ($text) bajo ACL
    try {
      const porTexto = await OtelaxFragmento.find(
        { ...filtro, $text: { $search: intencion.raw } },
        { scoreText: { $meta: 'textScore' } }
      )
        .sort({ scoreText: { $meta: 'textScore' } })
        .limit(250)
        .lean();
      for (const d of porTexto) mapaCandidatos.set(String(d._id), d);
    } catch {
      // Si el índice $text aún no existe en la colección, continuamos con los demás canales
    }

    // B. Coincidencia exacta por artículo solicitado bajo ACL
    if (intencion.articulosBuscados.length > 0) {
      const porArt = await OtelaxFragmento.find({
        ...filtro,
        articuloNumero: { $in: intencion.articulosBuscados },
      })
        .limit(150)
        .lean();
      for (const d of porArt) mapaCandidatos.set(String(d._id), d);
    }

    // C. Base vectorial bajo ACL (hasta 4000 fragmentos) para cobertura semántica aunque no compartan palabras exactas
    if (mapaCandidatos.size < 4000) {
      const restantes = await OtelaxFragmento.find(filtro).limit(4000 - mapaCandidatos.size).lean();
      for (const d of restantes) {
        if (!mapaCandidatos.has(String(d._id))) mapaCandidatos.set(String(d._id), d);
      }
    }

    // Segunda barrera ACL defensiva antes de calcular similitud coseno
    fragmentosPermitidos = Array.from(mapaCandidatos.values()).filter((f) =>
      cumpleACLFragmento(f, { usuarioId, estudioId, rol, incluirPendientes })
    );
  }

  if (fragmentosPermitidos.length === 0) {
    return {
      evidenciaSuficiente: false,
      motivoInsuficiencia: 'No existen fragmentos verificados autorizados en OtelaxWisdom para esta consulta.',
      resultados: [],
      normasRelacionadas: [],
      citasRastreables: [],
      advertenciasVigencia: [],
      metricas: {
        totalEvaluados: 0,
        candidatosLexicos: 0,
        candidatosSemanticos: 0,
        tiempoMs: Date.now() - t0,
        modoAlmacen,
      },
    };
  }

  const { vector: embeddingConsulta } = await generarEmbedding(consultaExpandida, {
    forceLocal: embeddingLocalOnly,
  });
  const rankLexico = recuperarLexico(intencion, fragmentosPermitidos, 30);
  const rankSemantico = recuperarSemantico(embeddingConsulta, fragmentosPermitidos, 30, 0.16);
  const fusionados = fusionarRRF(rankLexico, rankSemantico);
  const rerankeados = rerankearJuridico(fusionados, intencion, { materiaPreferida: materia });

  // Evaluar evidencia real: evitar devolver ruido cuando ningún candidato tiene respaldo real
  const filtrados = rerankeados.filter((c) => {
    const tieneMatchExacto = c.matchArticulo || c.matchNorma;
    const coberturaSuficiente = intencion.tokens.length < 3 || (c.coberturaTokens || 0) >= 0.34;
    const tieneLexicoReal = (c.scoreLexico >= 1.2 && coberturaSuficiente) || tieneMatchExacto;
    const tieneSemanticoReal = c.scoreSemantico >= 0.45;
    return c.scoreFinal >= umbralEvidencia && (tieneLexicoReal || tieneSemanticoReal);
  });

  const seleccionados = filtrados.slice(0, maxResultados);

  if (seleccionados.length === 0) {
    return {
      evidenciaSuficiente: false,
      motivoInsuficiencia:
        'No se encontró evidencia normativa o documental verificada suficiente en OtelaxWisdom para responder con rigor. No inventar artículos ni jurisprudencia.',
      resultados: [],
      normasRelacionadas: [],
      citasRastreables: [],
      advertenciasVigencia: [],
      metricas: {
        totalEvaluados: fragmentosPermitidos.length,
        candidatosLexicos: rankLexico.length,
        candidatosSemanticos: rankSemantico.length,
        tiempoMs: Date.now() - t0,
        modoAlmacen,
      },
    };
  }

  const normasRelacionadas = recuperarNormasRelacionadas(seleccionados, fragmentosPermitidos, 3);
  const advertenciasVigencia = [];

  const resultados = seleccionados.map((item) => {
    const f = item.frag;
    const citaTrazable = construirCitaTrazable(f);
    if (f.estadoVigencia === 'NO_VERIFICADA' || f.estadoVigencia === 'DEROGADA' || f.estadoVigencia === 'MODIFICADA_PARCIALMENTE') {
      advertenciasVigencia.push({
        titulo: f.tituloDocumento,
        numeroNorma: f.numeroNorma,
        articulo: f.articuloEtiqueta || '',
        estadoVigencia: f.estadoVigencia,
        nota:
          f.estadoVigencia === 'DEROGADA'
            ? 'Norma marcada como DEROGADA: verificar normativa vigente sustitutiva.'
            : f.estadoVigencia === 'MODIFICADA_PARCIALMENTE'
              ? 'Norma con modificaciones parciales: verificar texto actualizado del artículo.'
              : 'Vigencia NO_VERIFICADA: confirmar vigencia actual en fuente oficial antes de citar en escrito.',
      });
    }

    return {
      fragmentoId: f._id ? String(f._id) : '',
      fragmentoHash: f.fragmentoHash || '',
      documentoId: f.documentoId,
      claveCanonDocumento: f.claveCanonDocumento,
      versionDocumento: f.versionDocumento || 1,
      titulo: f.tituloDocumento,
      tipoInstrumento: f.tipoInstrumento,
      numeroNorma: f.numeroNorma,
      anioNorma: f.anioNorma,
      institucionEmisora: f.institucionEmisora,
      fechaPromulgacion: f.fechaPromulgacion,
      fechaPublicacion: f.fechaPublicacion,
      materiaJuridica: f.materiaJuridica,
      jurisdiccion: f.jurisdiccion,
      fuenteOriginal: f.fuenteOriginal,
      urlProcedencia: f.urlProcedencia,
      fechaConsulta: f.fechaConsulta,
      estadoVerificacion: f.estadoVerificacion,
      estadoVigencia: f.estadoVigencia,
      naturalezaContenido: f.naturalezaContenido,
      articuloNumero: f.articuloNumero,
      articuloEtiqueta: f.articuloEtiqueta,
      incisos: f.incisos || [],
      numerales: f.numerales || [],
      jerarquiaSeccion: f.jerarquiaSeccion || '',
      fragmento: f.texto,
      citasDetectadas: f.citasDetectadas || [],
      citaTrazable,
      scores: {
        lexico: item.scoreLexico,
        semantico: item.scoreSemantico,
        rrf: item.scoreRRF,
        final: item.scoreFinal,
        metodoMatch: item.metodoMatch,
      },
    };
  });

  return {
    evidenciaSuficiente: true,
    motivoInsuficiencia: null,
    resultados,
    normasRelacionadas,
    citasRastreables: resultados.map((r) => ({
      cita: r.citaTrazable,
      urlProcedencia: r.urlProcedencia,
      articulo: r.articuloEtiqueta,
      naturalezaContenido: r.naturalezaContenido,
      estadoVigencia: r.estadoVigencia,
      versionDocumento: r.versionDocumento,
    })),
    advertenciasVigencia,
    metricas: {
      totalEvaluados: fragmentosPermitidos.length,
      candidatosLexicos: rankLexico.length,
      candidatosSemanticos: rankSemantico.length,
      tiempoMs: Date.now() - t0,
      modoAlmacen,
    },
  };
}

module.exports = {
  construirFiltroACL,
  cumpleACLFragmento,
  extraerIntencionConsulta,
  expandirConsultaJuridica,
  recuperarLexico,
  recuperarSemantico,
  fusionarRRF,
  rerankearJuridico,
  recuperarNormasRelacionadas,
  buscarHibrido,
};
