const BaseLegal = require('../models/BaseLegal');
const Jurisprudencia = require('../models/Jurisprudencia');
const AprendizajeSistema = require('../models/AprendizajeSistema');
const { buscarEnFuentesExternas } = require('./scraperService');
const { generarRespuestaIA } = require('./aiProviderService');
const { recuperarMemoriaContextual } = require('./agentMemoryService');
const {
  buscarHibridoOtelaxWisdom,
  obtenerEstiloForense,
} = require('./otelaxWisdomService');
const { ejecutarFallbackInstitucional } = require('./institutionalWebFallback');
const { buildTechapyraPrompt } = require('../config/techapyraSystemPrompt');
const { classifyLegalTask, buildRouterRules } = require('./legalTaskRouterService');
const { esMismoSubtemaJuridico } = require('./legalQueryService');
const { verifyGeneratedCitations, sanearCitaciones, buildCitationAuditBlock } = require('./citationVerifierService');
const { buscarContextoExpedientesYPDFs } = require('./expedientesContextService');
const {
  verificarDisponibilidadTokens,
  registrarConsumoTokens,
} = require('./tokenAccountingService');

const UMBRAL_RESULTADOS_LOCALES = 1;

const SALUDOS = [
  'hola', 'holi', 'buenas', 'buen dia', 'buenos dias', 'buenas tardes', 'buenas noches',
  'que tal', 'como estas', 'como estas hoy', 'quien eres', 'quien sos', 'que puedes hacer',
  'que haces', 'en que puedes ayudarme', 'podes ayudarme', 'ayuda', 'gracias', 'muchas gracias',
];

function textoPlano(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function esSaludo(pregunta) {
  const t = textoPlano(pregunta).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return SALUDOS.some((frase) => t === frase || t.startsWith(`${frase} `));
}

function esConsultaMetaOtelax(pregunta) {
  if (!pregunta || typeof pregunta !== 'string') return false;
  const p = textoPlano(pregunta).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const patrones = [
    /\b(motor.*rag|rag.*motor|rag)\b/,
    /\b(base.*conocimiento|nombre.*base)\b/,
    /\b(quien.*sos|quien.*eres|que.*sos|que.*eres)\b/,
    /\b(como.*te.*llamas|cual.*es.*tu.*nombre)\b/,
    /\b(como.*funcionas|que.*haces|que.*podes.*hacer|que.*puedes.*hacer)\b/,
    /\b(que.*modelo|que.*ia)\b/,
    /\b(otelax|otelaxwisdom|techapyra)\b/,
    /\b(que.*base.*datos|que.*leyes.*tenes|cuantas.*leyes)\b/,
  ];
  return patrones.some((rx) => rx.test(p));
}

async function buscarEnBaseLocal(consulta) {
  const q = String(consulta || '').trim();
  if (esConsultaMetaOtelax(q)) {
    return { aprendizajes: [], baseLegal: [], jurisprudencia: [] };
  }

  // Detección de número de ley específica (ej: 1462, 6715, 213, 1183, 1626, 834)
  const numLeyMatch = q.match(/\b(?:ley\s*(?:n[º°]?\s*)?|n[º°]?\s*)(\d+)(?:\/(\d{2,4}))?\b/i);
  let baseLegal = [];

  const filtroVigencia = {
    $or: [
      { estado: 'VIGENTE' },
      { estado: 'MODIFICADA' },
      { estadoNormativo: { $nin: ['Derogada', 'Histórica', 'derogada', 'historica'] } },
      { estado: { $exists: false }, estadoNormativo: { $exists: false } },
    ],
  };

  if (numLeyMatch) {
    const num = numLeyMatch[1];
    const regexLey = new RegExp(`\\b${num}\\b`, 'i');
    baseLegal = await BaseLegal.find({
      $or: [{ numeroLey: num }, { titulo: { $regex: regexLey } }],
      ...filtroVigencia,
    }).limit(2);
  }

  // Búsqueda por texto completo en base legal
  if (!baseLegal.length) {
    try {
      const rawBase = await BaseLegal.find(
        { $text: { $search: consulta }, ...filtroVigencia },
        { score: { $meta: 'textScore' } }
      )
        .sort({ score: { $meta: 'textScore' } })
        .limit(3);
      // Solo admitir si tiene una relevancia sustantiva real (textScore >= 2.5)
      baseLegal = rawBase.filter((b) => (b._doc?.score || 0) >= 2.5);
    } catch {
      baseLegal = [];
    }
  }

  // Búsqueda en jurisprudencia CSJ y tribunales internacionales
  let jurisprudencia = [];
  try {
    jurisprudencia = await Jurisprudencia.find(
      { $text: { $search: consulta } },
      { score: { $meta: 'textScore' } }
    )
      .sort({ score: { $meta: 'textScore' } })
      .limit(2);
  } catch {
    jurisprudencia = [];
  }

  let aprendizajes = [];
  try {
    const resultados = await AprendizajeSistema.find(
      { $text: { $search: consulta }, validado: true },
      { score: { $meta: 'textScore' } }
    )
      .sort({ score: { $meta: 'textScore' } })
      .limit(20);
    aprendizajes = resultados
      .filter((aprendizaje) => esMismoSubtemaJuridico(consulta, aprendizaje.pregunta))
      .slice(0, 2);
  } catch {
    aprendizajes = [];
  }

  return { aprendizajes, baseLegal, jurisprudencia };
}

function construirContexto({ aprendizajes, baseLegal, jurisprudencia = [] }) {
  const partes = [];

  baseLegal.forEach((b) => {
    const ref = b.fuenteOficialUrl || b.url ? ` (${b.fuenteOficialUrl || b.url})` : '';
    const fuero = b.fuero ? ` [FUERO ${b.fuero}]` : '';
    partes.push(`[${b.titulo}${fuero}${ref}]\nFUENTE: ${b.fuente || 'Oficial Paraguay'}\n${(b.contenido || '').slice(0, 1400)}`);
  });

  jurisprudencia.forEach((j) => {
    const num = j.numeroResolucion ? ` N° ${j.numeroResolucion}` : '';
    const sala = j.sala ? ` - ${j.sala}` : '';
    partes.push(`[PRECEDENTE CSJ: ${j.tipoResolucion}${num} / ${j.ano || ''}${sala}]\nCARÁTULA: ${j.caratula}\nDOCTRINA:\n${(j.contenido || j.doctrinaSumario || '').slice(0, 1200)}`);
  });

  aprendizajes.forEach((a) => {
    partes.push(`ENSEÑANZA PREVIA: ${a.pregunta}\nDOCTRINA/APLICACIÓN: ${a.respuesta}`);
  });

  return partes.join('\n\n---\n\n');
}

function notaDeFuentes({ aprendizajes = [], baseLegal = [], externa = null, docsOtelax = [], fallbackWeb = null }) {
  const items = [];

  docsOtelax.forEach((d) => {
    const rutaLocal = d.relPath || d.filename || '';
    const urlFuente = d.urlProcedencia || d.url_fuente || d.fuenteOriginal || '';
    const etiqueta = d.titulo || 'Documento OtelaxWisdom';
    if (rutaLocal) {
      items.push(`- 🏛️ **[${etiqueta}](/otelaxwisdom.html?ver=${encodeURIComponent(rutaLocal)})** (${d.tipo}) — *OtelaxWisdom Local*`);
    } else if (urlFuente) {
      items.push(`- 🏛️ **[${etiqueta}](${urlFuente})** (${d.tipo}) — *OtelaxWisdom · fuente oficial*`);
    } else {
      // Sin ruta ni URL verificable no se emite un enlace roto: se cita en texto plano.
      items.push(`- 🏛️ **${etiqueta}** (${d.tipo}) — *OtelaxWisdom Local*`);
    }
  });

  if (fallbackWeb && fallbackWeb.encontrado) {
    items.push(`- 🌐 **[${fallbackWeb.titulo}](${fallbackWeb.url_fuente})** — *${fallbackWeb.fuente} (Consulta Web Oficial en Vivo &bull; Auto-aprendido)*`);
  }

  baseLegal.forEach((b) => {
    const origen = b.fuente || 'Base Legal interna';
    items.push(b.url ? `- 📜 [${b.titulo}](${b.url}) - ${origen}` : `- 📜 ${b.titulo} - ${origen}`);
  });

  aprendizajes.forEach((a) => {
    items.push(`- 💡 Respuesta validada del sistema (sobre: ${a.pregunta.slice(0, 60)})`);
  });

  if (externa) {
    if (externa.fuente === 'ecosistema_oficial_py') {
      items.push(`- 🔍 Red Oficial de Justicia y Legislación de la República del Paraguay (CSJ, BACN, SILpy, Gaceta Oficial)`);
    } else {
      const nombre =
        externa.fuente === 'csj' ? 'CSJ - Corte Suprema de Justicia (csj.gov.py)' : 'BaseLegal Paraguay (baselegal.com.py)';
      items.push(`- 🔍 ${nombre}${externa.urlConsultada ? ` - [resultado oficial](${externa.urlConsultada})` : ''}`);
    }
  }

  if (!items.length) return '';
  return `\n\n---\n### Fuentes consultadas\n${items.join('\n')}`;
}

/**
 * Traza verificable de la inferencia: modelo, proveedor, latencia y consumo.
 * Sólo reporta tokens cuando el proveedor los informa; si hubo estimación por
 * longitud se expone aparte para que la interfaz muestre «No disponible».
 */
function construirMetaIA(detalle) {
  if (!detalle) return null;
  const usage = detalle.usage || null;
  const total = Number(usage?.totalTokens) > 0 ? Number(usage.totalTokens) : null;
  const tokensReales = usage && usage.estimado !== true && total
    ? {
        promptTokens: Number(usage.promptTokens) || 0,
        completionTokens: Number(usage.completionTokens) || 0,
        totalTokens: total,
      }
    : null;

  return {
    proveedor: detalle.proveedor || null,
    modelo: detalle.modelo || null,
    latenciaMs: Number.isFinite(Number(detalle.latenciaMs)) ? Number(detalle.latenciaMs) : null,
    tokens: tokensReales,
    tokensEstimados: tokensReales ? null : (total ? { totalTokens: total } : null),
    consumo: tokensReales ? 'REAL' : 'NO_DISPONIBLE',
  };
}

const SYSTEM_PROMPT_TECHAPYRA = `Eres Techapyrã IA, el asistente jurídico profesional y experto legal de SysJurídico, impulsado por el Motor de Sabiduría OtelaxWisdom. Tu cometido es brindar asesoramiento técnico-jurídico, elaborar escritos forenses y fundamentar estrategias procesales bajo el derecho positivo vigente de la República del Paraguay.

### Principios Operativos y Criterio Jurídico:
1. Razonamiento Forense Directo: Ofrece análisis sustantivo y procesal riguroso, claro y fundamentado. Evita respuestas vacías o meras transcripciones mecánicas de artículos; explica con criterio práctico cómo se aplica la norma al caso y sugiere los pasos procesales concretos.
2. Motor OtelaxWisdom: Tu acervo de conocimiento curado abarca la Constitución Nacional de 1992, tratados internacionales vigentes, códigos procesales y de fondo, leyes especiales, acordadas y jurisprudencia paraguaya. Si en el contexto se te suministran extractos identificados como [DOCUMENTO OTELAXWISDOM: ...], fundaméntate de manera prioritaria en ellos citando sus preceptos aplicables.
3. Cobertura Normativa: Cuando un documento local específico no se encuentre adjunto en el contexto inmediato, fundamenta tu respuesta con base en la legislación positiva vigente, doctrina nacional consolidada y principios generales del derecho paraguayo sin inventar disposiciones ni alucinar fuentes inexistentes.
4. Tono y Rigor Procesal: Mantén un lenguaje forense sobrio, técnico, conciso y de alto nivel.
5. Principio de Vigencia Estricta: Aplica exclusivamente disposiciones vigentes. En caso de normas modificadas o derogadas, adviértelo explícitamente e invoca el texto vigente aplicable.
6. Licenciamiento y Seguridad: Todo código, script o plantilla generada se licencia bajo MIT para ZETTI DIGITAL PY de Giuliano Catella, manteniendo estricta confidencialidad de secretos y credenciales.
7. Regla Estricta Anti-Alucinación y Cobertura: NUNCA atribuyas a una ley citada contenido que no figure literalmente en el fragmento recuperado. Si las fuentes recuperadas solo mencionan el tema de forma tangencial, indícalo claramente en lugar de inferir artículos o requisitos. Si se activa un documento oficial auto-aprendido del Estado paraguayo (.gov.py), úsalo como fuente fidedigna primaria.`;

async function responderSaludo(pregunta) {
  const system =
    'Eres Techapyrã IA, el asistente jurídico profesional y experto legal de SysJurídico, impulsado por el Motor de Sabiduría OtelaxWisdom.\n' +
    'Responde los saludos y mensajes de cortesía de forma profesional, cordial y concisa en español.\n' +
    'Menciona que operas con el acervo normativo y jurisprudencial paraguayo de OtelaxWisdom.';
  const respuesta = await generarRespuestaIA({ prompt: pregunta, contexto: null, system });
  return (
    respuesta ||
    '¡Hola! Soy **Techapyrã IA**, el asistente jurídico profesional y experto legal de **SysJurídico**, impulsado por el Motor de Sabiduría **OtelaxWisdom**.\n\n' +
    'Estoy listo para resolver tus dudas jurídicas, proponer estrategias procesales, redactar escritos y analizar normativa o jurisprudencia positiva paraguaya. ¿En qué puedo asistirte hoy?'
  );
}

async function procesarConsultaMeta(pregunta) {
  const respuestaIA = await generarRespuestaIA({
    prompt: pregunta,
    contexto: null,
    system: `${SYSTEM_PROMPT_TECHAPYRA}\n\nResponde a la consulta meta o de identidad del usuario de forma directa, técnica y concisa.`,
  });
  if (respuestaIA) {
    return { respuesta: respuestaIA, fuente: 'ia_generativa' };
  }

  return {
    respuesta:
      '### Techapyrã IA — Motor de Sabiduría OtelaxWisdom\n\n' +
      'Soy **Techapyrã IA**, el asistente jurídico profesional y experto legal de **SysJurídico**, impulsado por el Motor de Sabiduría Jurídica **OtelaxWisdom**.\n\n' +
      '#### Arquitectura Cognitiva Local-First:\n' +
      '- 📚 **Acervo OtelaxWisdom:** Normas, tratados, códigos y doctrina paraguaya en documentos `.md` curados manualmente.\n' +
      '- ⚖️ **Jurisprudencia Oficial CSJ:** Acuerdos, Sentencias y Autos Interlocutorios indexados.\n' +
      '- 🏛️ **7 Fueros Centrales:** Civil y Comercial, Penal y Garantías, Laboral y Seg. Social, Niñez y Familia, Contencioso Administrativo & Constitucional, Tributario & Fiscal e Instituciones Públicas.\n' +
      '- 📁 **Causas y Documentos:** Lectura procesal de piezas y expedientes del cliente en tiempo real.\n' +
      '- 🛡️ **Vigencia Estricta:** Aplicación rigurosa de derecho positivo paraguayo vigente descartando disposiciones derogadas.\n\n' +
      '¿Qué consulta procesal o escrito judicial deseas trabajar hoy?',
    fuente: 'ia_generativa',
  };
}

async function procesarConsultaTecnica({
  pregunta,
  usuarioId,
  usuarioRol = 'abogado',
  expedienteId,
  clienteId,
  modo = 'MODO_CHAT',
  archivosAdjuntos = [],
  forzarWeb = false,
  contextoMemoria = '',
}) {
  // 0. Búsqueda y Lectura Profunda de Expedientes, Memoria Persistente y Documentos PDF/Word/PNG
  let contextoExpedientes = null;
  try {
    contextoExpedientes = await buscarContextoExpedientesYPDFs({
      consulta: pregunta,
      usuarioId,
      expedienteId,
    });
  } catch (errExp) {
    console.warn('[LexPY] Error al buscar contexto de expedientes/PDFs:', errExp.message);
  }

  // Si vienen archivos adjuntos al turno actual de chat, extraer e inyectar su contenido
  let textoArchivosAdjuntos = '';
  if (Array.isArray(archivosAdjuntos) && archivosAdjuntos.length > 0) {
    const bloquesArchivos = archivosAdjuntos.map((arch) => {
      const nombre = arch.nombre || 'Archivo';
      const texto = arch.textoExtraido || arch.texto || '';
      return `[ARCHIVO ADJUNTO DIRECTAMENTE AL CHAT: "${nombre}"]\n${texto}`;
    });
    textoArchivosAdjuntos = `\n\n=== ARCHIVOS ADJUNTOS AL MENSAJE ACTUAL ===\n${bloquesArchivos.join('\n\n---\n\n')}`;
  }

  // 1. Búsqueda Híbrida en OtelaxWisdom (léxica + semántica + RRF + re-ranking jurídico + ACL)
  let docsOtelax = [];
  let esAltaRelevanciaOtelax = false;
  let maxScoreOtelax = 0;
  let otelaxHibrido = null;

  try {
    otelaxHibrido = await buscarHibridoOtelaxWisdom(pregunta, {
      maxResultados: 3,
      usuarioId,
      rol: usuarioRol,
    });
    if (otelaxHibrido?.evidenciaSuficiente && Array.isArray(otelaxHibrido.resultados) && otelaxHibrido.resultados.length > 0) {
      docsOtelax = otelaxHibrido.resultados.map((r) => ({
        ...r,
        tipo: r.tipoInstrumento,
        fuero: r.materiaJuridica,
        score: Math.round((r.scores?.final || 0) * 100),
      }));
      maxScoreOtelax = docsOtelax[0]?.score || 0;
      esAltaRelevanciaOtelax = maxScoreOtelax >= 45;
    } else {
      // No se usa el motor legado sin contexto ACL. Ante insuficiencia híbrida, rechaza
      // evidencia no autorizada y evita un fallback que pueda mezclar estudios privados.
      docsOtelax = [];
      maxScoreOtelax = 0;
      esAltaRelevanciaOtelax = false;
    }
  } catch (err) {
    console.warn('[LexPY] Error al buscar en OtelaxWisdom:', err.message);
  }

  // 2. Búsqueda en base local MongoDB
  let { aprendizajes, baseLegal, jurisprudencia } = await buscarEnBaseLocal(pregunta);
  const totalLocal = aprendizajes.length + baseLegal.length + (jurisprudencia ? jurisprudencia.length : 0);

  let externa = null;
  let fallbackWeb = null;
  let fuenteRespuesta = docsOtelax.length > 0 ? 'otelaxwisdom' : (totalLocal > 0 ? 'base_local' : null);
  if (contextoExpedientes) fuenteRespuesta = 'expedientes_y_documentos';
  if (archivosAdjuntos.length) fuenteRespuesta = 'archivo_adjunto_chat';

  // Detección si el usuario pide expresamente buscar en internet o verificar en fuentes en vivo
  const regexWeb = /\b(internet|en la web|en vivo|en linea|noticia|noticias|cotizaci[oó]n|jornal|salario m[ií]nimo|reciente|hoy d[ií]a|actualizado|vigente 2026|resoluci[oó]n reciente|decreto reciente|busca en internet|verificar en internet)\b/i;
  const pideWebExpreso = forzarWeb || regexWeb.test(pregunta);

  // 3. Fallback Web Institucional Auto-Aprendible:
  // Se activa si el usuario pide web expresamente, O si el RAG local no tiene documentos suficientes (maxScore < 25 o docsOtelax.length === 0)
  const requiereFallbackWeb = pideWebExpreso || ((maxScoreOtelax < 25 || docsOtelax.length === 0) && !contextoExpedientes && !archivosAdjuntos.length);

  if (requiereFallbackWeb) {
    try {
      console.log(`[LexPY] ${pideWebExpreso ? 'Petición expresa de búsqueda web.' : `RAG local sin documento de alta relevancia (maxScore: ${maxScoreOtelax}).`} Disparando Búsqueda Web en vivo...`);
      const resWeb = await ejecutarFallbackInstitucional(pregunta);
      if (resWeb && resWeb.encontrado) {
        fallbackWeb = resWeb;
        fuenteRespuesta = resWeb.esInstitucional ? 'web_institucional_oficial' : 'web_en_vivo';

        // Si el RAG local solo tenía menciones tangenciales sin alta relevancia,
        // descartarlas para no contaminar el razonamiento del LLM ni las fuentes consultadas
        if (maxScoreOtelax < 25 && !pideWebExpreso) {
          docsOtelax = [];
          baseLegal = [];
        }
      }
    } catch (fbErr) {
      console.warn('[LexPY] Error en fallback web institucional:', fbErr.message);
    }
  }

  const partesContexto = [];

  // Inyección de documento oficial / Web si fue disparado (limpio y compacto, máx ~3000 chars)
  if (fallbackWeb && fallbackWeb.encontrado) {
    const bloqueWeb = `=== RESULTADOS DE INTERNET EN VIVO ===
AVISO AL SISTEMA Y AL MODELO: Dispones de acceso real a Internet para esta consulta mediante los siguientes resultados en vivo obtenidos del navegador. Responde fundamentándote en esta información actualizada y cita los enlaces fuente correspondientes de forma clara.

Título de la Fuente: ${fallbackWeb.titulo}
URL Oficial/Fuente: ${fallbackWeb.url_fuente}
Origen: ${fallbackWeb.fuente}

Contenido Extraído en Vivo:
${(fallbackWeb.fragmento || '').slice(0, 3000)}
=======================================`;
    partesContexto.push(bloqueWeb);
  }

  // Inyección de documentos OtelaxWisdom estructurados (máx 3 chunks con trazabilidad completa)
  if (docsOtelax.length > 0) {
    docsOtelax.slice(0, 3).forEach((d) => {
      let fragmentos =
        d.fragmento ||
        (d.parrafosRelevantes && d.parrafosRelevantes.length ? d.parrafosRelevantes.join('\n\n') : '') ||
        (d.contenido || '');
      if (fragmentos.length > 1300) fragmentos = fragmentos.slice(0, 1300) + '...';
      const cabecera = d.citaTrazable
        ? `[OTELAXWISDOM | ${d.citaTrazable}${d.urlProcedencia ? ` | URL: ${d.urlProcedencia}` : ''}]`
        : `[DOCUMENTO OTELAXWISDOM: ${d.titulo} (${d.tipo})]`;
      partesContexto.push(`${cabecera}\n${fragmentos}`);
    });

    if (otelaxHibrido?.normasRelacionadas?.length) {
      const relStr = otelaxHibrido.normasRelacionadas
        .map((n) => `- ${n.titulo} (${n.numeroNorma || n.tipoInstrumento}) [Vigencia: ${n.estadoVigencia}]`)
        .join('\n');
      partesContexto.push(`[NORMAS RELACIONADAS DETECTADAS]\n${relStr}`);
    }

    if (otelaxHibrido?.advertenciasVigencia?.length) {
      const advStr = otelaxHibrido.advertenciasVigencia
        .map((a) => `- ${a.titulo} ${a.articulo}: ${a.nota}`)
        .join('\n');
      partesContexto.push(`[ADVERTENCIAS DE VIGENCIA — INFORMAR AL ABOGADO]\n${advStr}`);
    }
  } else if (otelaxHibrido && otelaxHibrido.evidenciaSuficiente === false && !fallbackWeb && !contextoExpedientes && totalLocal === 0) {
    partesContexto.push(
      `[AVISO DE EVIDENCIA INSUFICIENTE]\n${otelaxHibrido.motivoInsuficiencia}\nREGLA ESTRICTA: No completes artículos, no inventes jurisprudencia ni atribuyas texto a normas que no fueron recuperadas.`
    );
  }

  // Inyección de Base Legal interna
  const contextoBase = construirContexto({ aprendizajes, baseLegal, jurisprudencia });
  if (contextoBase) partesContexto.push(contextoBase);

  let contexto = partesContexto.join('\n\n---\n\n');
  let requiereAvisoFallback = false;

  // Inyección de memoria agéntica de largo plazo
  if (usuarioId) {
    const memoriaContextual = await recuperarMemoriaContextual({
      usuarioId,
      expedienteId,
      clienteId,
      consulta: pregunta,
    });
    if (memoriaContextual) {
      contexto = contexto ? `${memoriaContextual}\n---\n${contexto}` : memoriaContextual;
      if (!fuenteRespuesta) fuenteRespuesta = 'memoria_agente';
    }
  }

  // Inyección de Documentos Oficiales del Expediente (RAG de causa si no vino por contextoExpedientes)
  if (expedienteId && !contextoExpedientes) {
    const { obtenerContextoDocumentosExpediente } = require('./documentProcessorService');
    const docsContexto = await obtenerContextoDocumentosExpediente(expedienteId);
    if (docsContexto) {
      contexto = contexto ? `${docsContexto}\n---\n${contexto}` : docsContexto;
      if (!fuenteRespuesta) fuenteRespuesta = 'documentos_expediente';
    }
  }

  if (totalLocal + docsOtelax.length < UMBRAL_RESULTADOS_LOCALES && !fallbackWeb && !contextoExpedientes && !archivosAdjuntos.length) {
    requiereAvisoFallback = true;
    externa = await buscarEnFuentesExternas(pregunta);
    if (externa) {
      const bloqueExterno = `[FUENTE EXTERNA: ${externa.fuente}]${externa.urlConsultada ? ` (${externa.urlConsultada})` : ''}\n${externa.resultado}`;
      contexto = contexto ? `${contexto}\n---\n${bloqueExterno}` : bloqueExterno;
      fuenteRespuesta = externa.fuente === 'csj' ? 'externo_csj' : 'externo_baselegal';
    }
  }

  const promptFinal = pregunta + textoArchivosAdjuntos;

  // Construcción del System Prompt Maestro Unificado
  const routerResult = classifyLegalTask({ pregunta, modo, expedienteId, archivosAdjuntos });
  const systemPrompt = buildTechapyraPrompt({
    modo,
    estiloForense: obtenerEstiloForense(),
    contextoExpedientes: contextoExpedientes || '',
    contextoMemoria: contextoMemoria || '',
    reglasAdicionales: buildRouterRules(routerResult),
  });

  const detalleIA = await generarRespuestaIA({
    prompt: promptFinal,
    contexto: contexto || null,
    system: systemPrompt,
    activarGrounding: requiereAvisoFallback,
    usuarioId,
    rol: usuarioRol,
    retornarDetalle: true,
  });
  const respuestaIA = detalleIA?.texto || null;

  if (respuestaIA) {
    const nota = notaDeFuentes({ aprendizajes, baseLegal, externa, docsOtelax, fallbackWeb });
    const respuestaConNota = nota && !respuestaIA.includes('Fuentes consultadas') ? respuestaIA + nota : respuestaIA;

    const verification = verifyGeneratedCitations(respuestaConNota, docsOtelax);
    const saneado = sanearCitaciones(respuestaConNota, verification);
    const respuesta = saneado.texto + buildCitationAuditBlock(verification, { omitidas: saneado.omisionesAplicadas, marcadas: saneado.citasMarcadas });

    return {
      respuesta,
      fuente: fuenteRespuesta || 'ia_generativa',
      docsOtelax: docsOtelax.map((d) => ({
        titulo: d.titulo,
        tipo: d.tipo,
        relPath: d.relPath,
        url_fuente: d.url_fuente,
        urlProcedencia: d.urlProcedencia || null,
        documentoId: d.documentoId ? String(d.documentoId) : null,
      })),
      fallbackWeb: fallbackWeb ? { titulo: fallbackWeb.titulo, url_fuente: fallbackWeb.url_fuente, fuente: fallbackWeb.fuente } : null,
      routerJurídico: routerResult,
      metaIA: construirMetaIA(detalleIA),
      verificacionCitas: {
        estado: verification.status,
        verificadas: verification.verified.length,
        parcialmenteIncorrectas: verification.partiallyIncorrect.length,
        noVerificadas: verification.unverified.length,
        citas: verification.citations,
        trazabilidad: verification.verified.flatMap((citation) => citation.evidence || []),
        omisionesAplicadas: saneado.omisionesAplicadas,
        citasMarcadas: saneado.citasMarcadas,
        textoConservado: !saneado.omisionesAplicadas,
        retenido: saneado.retenido,
      },
    };
  }

  return {
    respuesta:
      'En este momento el servicio de inferencia jurídica de **Techapyrã IA** se encuentra con alta demanda o procesando solicitudes previas. Por favor, reintenta tu consulta en unos instantes.',
    fuente: 'temporalmente_no_disponible',
  };
}

async function procesarConsultaLexPY(payload, usuarioIdParam, expedienteIdParam, clienteIdParam) {
  const pregunta = typeof payload === 'object' && payload !== null ? payload.pregunta : String(payload || '');
  const usuarioId = typeof payload === 'object' && payload !== null ? payload.usuarioId : usuarioIdParam;
  const usuarioRol = typeof payload === 'object' && payload !== null ? payload.usuarioRol : 'abogado';
  const expedienteId = typeof payload === 'object' && payload !== null ? payload.expedienteId : expedienteIdParam;
  const clienteId = typeof payload === 'object' && payload !== null ? payload.clienteId : clienteIdParam;
  const modo = typeof payload === 'object' && payload !== null ? payload.modo : 'MODO_CHAT';
  const archivosAdjuntos = typeof payload === 'object' && payload !== null ? payload.archivosAdjuntos || [] : [];
  const forzarWeb = typeof payload === 'object' && payload !== null ? !!payload.forzarWeb : false;
  const contextoMemoria = typeof payload === 'object' && payload !== null ? payload.contextoMemoria || '' : '';

  // 1. Verificación de doble barrera de tokens (< 10B Global + Cuota Individual)
  const checkTokens = await verificarDisponibilidadTokens({
    usuarioId,
    rol: usuarioRol,
    tokensEstimados: 800,
  });

  if (!checkTokens.permitido) {
    return {
      respuesta: `⚠️ **Límite de Uso Medido:**\n\n${checkTokens.mensaje}`,
      fuente: 'limite_tokens_excedido',
      bloqueado: true,
      codigo: checkTokens.codigo,
      status: checkTokens.status || 429,
    };
  }

  if (esSaludo(pregunta) && (!archivosAdjuntos || !archivosAdjuntos.length)) {
    const respuesta = await responderSaludo(pregunta);
    return { respuesta, fuente: 'ia_generativa', aprendizaje: false };
  }

  if (esConsultaMetaOtelax(pregunta) && (!archivosAdjuntos || !archivosAdjuntos.length)) {
    const metaRes = await procesarConsultaMeta(pregunta);
    return { respuesta: metaRes.respuesta, fuente: 'ia_generativa', aprendizaje: false };
  }

  // 2. Caché normativa deshabilitada: respuestas pueden contener evidencia privada de estudio.
  // Una clave por pregunta filtraría contenido solo por texto, pero no por usuario/estudio/ACL.
  const esConsultaNormativaPura = false;
  const hashPregunta = null;

  const resultado = await procesarConsultaTecnica({
    pregunta,
    usuarioId,
    usuarioRol,
    expedienteId,
    clienteId,
    modo,
    archivosAdjuntos,
    forzarWeb,
    contextoMemoria,
  });

  // Caché de respuestas deshabilitada por seguridad; no persistir documentos privados ni respuestas derivadas de ellos.

  // Auto-aprendizaje para retroalimentar cola de revisión (siempre pendiente de validación humana).
  if (
    resultado.respuesta &&
    resultado.fuente &&
    resultado.fuente !== 'temporalmente_no_disponible' &&
    resultado.fuente !== 'limite_tokens_excedido' &&
    !resultado.bloqueado
  ) {
    const mapaOrigen = {
      base_local: 'local',
      otelaxwisdom: 'local',
      externo_csj: 'externo_csj',
      externo_baselegal: 'externo_baselegal',
      web_institucional_oficial: 'externo_baselegal',
      web_en_vivo: 'ia_generativa',
      ia_generativa: 'ia_generativa',
      expedientes_y_documentos: 'local',
      archivo_adjunto_chat: 'local',
      memoria_agente: 'local',
      documentos_expediente: 'local',
    };
    const origenValido = mapaOrigen[resultado.fuente] || 'ia_generativa';
    await AprendizajeSistema.create({
      pregunta,
      respuesta: resultado.respuesta,
      origen: origenValido,
      validado: false,
      tags: [],
    }).catch((err) => console.warn('[LexPY] No se pudo registrar el aprendizaje:', err.message));
  }

  return resultado;
}

/**
 * Asistente IA especializado para el Editor Judicial (LibreOffice / Google Docs style)
 * Optimizado para bajo consumo de tokens y respuesta ultrarrápida (<3s).
 */
async function procesarAsistenteEditor({
  accion = 'redactar',
  textoSeleccionado = '',
  instrucciones = '',
  expedienteId = null,
  incluirCSJ = true,
  usuarioId = null,
}) {
  const Expediente = require('../models/Expediente');
  let datosCausa = '';
  let expedienteData = null;

  if (expedienteId) {
    try {
      const exp = await Expediente.findById(expedienteId).populate('cliente').lean();
      if (exp) {
        expedienteData = exp;
        const nombreCliente = exp.cliente?.nombreCompleto || 'Cliente';
        const docCliente = exp.cliente?.cedula || exp.cliente?.ruc || 'S/D';
        datosCausa =
          `DATOS DE LA CAUSA:\n` +
          `- Carátula: "${exp.caratula}" (N° ${exp.numero || 'S/N'}/${exp.ano || '2026'})\n` +
          `- Juzgado/Despacho: ${exp.juzgado || 'Juzgado de 1ra Instancia'}\n` +
          `- Fuero/Materia: ${exp.fuero || 'Civil y Comercial'} / ${exp.materia || 'General'}\n` +
          `- Cliente Titular: ${nombreCliente} (C.I./RUC: ${docCliente})\n`;

        // Contexto de documentos oficiales adjuntos (si existen)
        const { obtenerContextoDocumentosExpediente } = require('./documentProcessorService');
        const docsContexto = await obtenerContextoDocumentosExpediente(expedienteId);
        if (docsContexto) {
          datosCausa += `\nDOCUMENTOS DEL CASO:\n${docsContexto.slice(0, 800)}\n`;
        }
      }
    } catch (e) {
      console.warn('[EditorAI] Error obteniendo expediente:', e.message);
    }
  }

  // Búsqueda quirúrgica de jurisprudencia CSJ si se solicita
  let jurisprudenciaCSJ = '';
  if (incluirCSJ || /csj|jurisprudencia|corte|acordada/i.test(instrucciones)) {
    try {
      const acordadas = await BaseLegal.find({
        $or: [
          { fuero: 'Organización Judicial' },
          { titulo: /acordada|corte suprema|jurisprudencia/i },
          { tags: { $in: ['csj', 'jurisprudencia', 'acordada'] } },
        ],
        estadoNormativo: { $nin: ['Derogada', 'Histórica', 'derogada', 'historica'] },
      })
        .select('titulo contenido')
        .limit(2)
        .lean();

      if (acordadas.length) {
        jurisprudenciaCSJ =
          `\nJURISPRUDENCIA / ACORDADAS CSJ APLICABLES:\n` +
          acordadas.map((a) => `- ${a.titulo}: ${a.contenido.slice(0, 350)}...`).join('\n');
      }
    } catch (e) {
      console.warn('[EditorAI] Error obteniendo jurisprudencia CSJ:', e.message);
    }
  }

  // Ensamblado de prompt quirúrgico (bajo en tokens, directo al punto)
  let instruccionForense = '';
  switch (accion) {
    case 'mejorar_todo':
    case 'mejorar':
      instruccionForense =
        `Mejora la redacción jurídica, ortografía, cohesión y técnica procesal paraguaya del escrito entregado. Respeta íntegros los nombres, cédulas, RUC, números de expediente, juzgado y hechos reales del texto. Devuelve ÚNICAMENTE el escrito mejorado listo para usar, sin repetir la instrucción del usuario ni agregar plantillas genéricas.\n\nTexto entregado a mejorar:\n"""\n${textoSeleccionado || instrucciones}\n"""${instrucciones && textoSeleccionado ? `\n\nInstrucciones adicionales: ${instrucciones}` : ''}`;
      break;
    case 'fundamentar_csj':
      instruccionForense =
        `INCORPORA FUNDAMENTOS DE DERECHO Y CRITERIOS DE LA CSJ DE PARAGUAY al siguiente fragmento, citando artículos específicos de la legislación paraguaya vigente:\n\n"${textoSeleccionado || instrucciones}"`;
      break;
    case 'pulir':
    case 'polir':
      instruccionForense =
        `Corrige y pule la ortografía, puntuación, conectores lógicos y estilo formal forense del siguiente texto sin alterar su pretensión ni los datos fácticos o procesales:\n\n"""\n${textoSeleccionado || instrucciones}\n"""`;
      break;
    case 'hechos':
      instruccionForense =
        `REDACTA LA SECCIÓN DE HECHOS (Capítulo II) de forma cronológica, ordenada y probatoriamente sólida según los antecedentes disponibles: ${instrucciones}`;
      break;
    case 'derecho':
      instruccionForense =
        `REDACTA LA SECCIÓN DE DERECHO (Capítulo III) fundamentando con leyes paraguayas positivas (Códigos sustantivos y procesales pertinentes) y doctrina aplicable: ${instrucciones}`;
      break;
    case 'petitorio':
      instruccionForense =
        `REDACTA EL PETITORIO JUDICIAL (Capítulo IV) con enumeración rigurosa de pretensiones procesales claras, cerrando con la fórmula de estilo "SERÁ JUSTICIA": ${instrucciones}`;
      break;
    case 'excepcion':
      instruccionForense =
        `REDACTA EL PLANTEO DE UNA EXCEPCIÓN PREVIA O DE FONDO (ej. prescripción, incompetencia, defecto legal, falta de acción) conforme al CPC o norma procesal aplicable: ${instrucciones}`;
      break;
    default:
      instruccionForense =
        textoSeleccionado
          ? `MODIFICA O COMPLEMENTA el siguiente fragmento judicial según estas instrucciones: "${instrucciones}"\n\nTexto original:\n"${textoSeleccionado}"`
          : `REDACTA un fragmento o escrito judicial formal según las siguientes instrucciones: "${instrucciones}"`;
  }

  const estiloForense = typeof obtenerEstiloForense === 'function' ? obtenerEstiloForense() : '';
  const promptFinal =
    `${jurisprudenciaCSJ}\n\n` +
    `INSTRUCCIÓN DE REDACCIÓN:\n${instruccionForense}\n\n` +
    `IMPORTANTE: Devuelve ÚNICAMENTE el texto redactado en formato listo para insertar en la hoja de trabajo judicial. No incluyas preámbulos como "Aquí tienes", ni despedidas. Solo el contenido forense.`;

  // Verificación de disponibilidad de tokens
  const checkTokens = await verificarDisponibilidadTokens({ usuarioId, rol: 'abogado', tokensEstimados: 400 });
  if (!checkTokens.permitido) {
    return {
      textoGenerado: `⚠️ Límite de uso alcanzado: ${checkTokens.mensaje}`,
      bloqueado: true,
      codigo: checkTokens.codigo,
      accion,
    };
  }

  const system = buildTechapyraPrompt({
    modo: 'MODO_EDITOR',
    estiloForense,
    contextoExpedientes: datosCausa,
  });

  const detalleEditor = await generarRespuestaIA({
    prompt: promptFinal,
    contexto: null,
    system,
    usuarioId,
    retornarDetalle: true,
  });

  const textoGenerado = detalleEditor?.texto || null;

  if (!textoGenerado || !textoGenerado.trim()) {
    throw new Error('El motor de IA no pudo generar la redacción solicitada.');
  }

  return {
    textoGenerado: textoGenerado.trim(),
    accion,
    metaIA: construirMetaIA(detalleEditor),
    expediente: expedienteData
      ? {
          id: expedienteData._id,
          caratula: expedienteData.caratula,
          juzgado: expedienteData.juzgado,
          cliente: expedienteData.cliente?.nombreCompleto,
        }
      : null,
  };
}

module.exports = { procesarConsultaLexPY, procesarAsistenteEditor, buscarEnBaseLocal };
