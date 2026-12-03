const crypto = require('crypto');

const MAX_CHUNK_CHARS_DEFAULT = 2200;

function calcularHash(texto) {
  return crypto.createHash('sha256').update(String(texto || '').trim()).digest('hex');
}

function normalizarTexto(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function limpiarUrl(raw) {
  if (!raw) return '';
  let limpio = String(raw).trim();
  // Limpiar comillas escapadas residuales (ej. \"https://...\")
  limpio = limpio.replace(/^\\?"+/, '').replace(/\\?"+$/, '').trim();
  return /^https?:\/\//i.test(limpio) ? limpio : '';
}

function mapearTipoInstrumento(rawTipo, titulo = '') {
  const s = `${rawTipo || ''} ${titulo || ''}`.toLowerCase();
  if (s.includes('constituci')) return 'CONSTITUCION';
  if (s.includes('código') || s.includes('codigo')) return 'CODIGO';
  if (s.includes('acordada')) return 'ACORDADA';
  if (s.includes('decreto')) return 'DECRETO';
  if (s.includes('jurisprudencia') || s.includes('acuerdo y sentencia') || s.includes('auto interlocutorio') || s.includes('fallo')) {
    return 'JURISPRUDENCIA';
  }
  if (s.includes('tratado') || s.includes('convenio') || s.includes('pacto internacional')) return 'TRATADO_INTERNACIONAL';
  if (s.includes('resoluci')) return 'RESOLUCION';
  if (s.includes('protocolo')) return 'PROTOCOLO';
  if (s.includes('escrito') && s.includes('modelo')) return 'ESCRITO_MODELO';
  if (s.includes('doctrina') || s.includes('guía') || s.includes('guia') || s.includes('manual')) return 'DOCTRINA';
  if (s.includes('ley')) return 'LEY';
  return 'OTRO';
}

function extraerAnioNorma(numeroNorma = '', titulo = '', contenido = '') {
  const fuentes = [numeroNorma, titulo, contenido.slice(0, 800)];
  for (const src of fuentes) {
    const mBarra = String(src || '').match(/(?:\/|de\s+)((?:19|20)\d{2})\b/);
    if (mBarra) return Number(mBarra[1]);
    const mCorto = String(src || '').match(/\/\s*(\d{2})\b/);
    if (mCorto) {
      const yy = Number(mCorto[1]);
      return yy >= 30 ? 1900 + yy : 2000 + yy;
    }
  }
  return null;
}

function inferirInstitucionEmisora(tipoInstrumento, fuenteOriginal = '', contenido = '') {
  const f = `${fuenteOriginal} ${contenido.slice(0, 600)}`.toLowerCase();
  if (tipoInstrumento === 'CONSTITUCION') return 'Convención Nacional Constituyente';
  if (tipoInstrumento === 'ACORDADA' || tipoInstrumento === 'JURISPRUDENCIA' || f.includes('corte suprema')) {
    return 'Corte Suprema de Justicia';
  }
  if (tipoInstrumento === 'DECRETO' || f.includes('poder ejecutivo')) return 'Poder Ejecutivo';
  if (tipoInstrumento === 'LEY' || tipoInstrumento === 'CODIGO' || f.includes('congreso nacional')) {
    return 'Congreso Nacional de la República del Paraguay';
  }
  if (f.includes('ministerio')) return 'Ministerio / Poder Ejecutivo';
  return fuenteOriginal ? String(fuenteOriginal).split('—')[0].trim().slice(0, 120) : 'No especificada';
}

function extraerFechaISO(texto, patrones) {
  const muestra = String(texto || '').slice(0, 2500);
  const meses = {
    enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5,
    julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
  };
  for (const pat of patrones) {
    const m = muestra.match(pat);
    if (m) {
      if (m[1] && /^\d{4}-\d{2}-\d{2}/.test(m[1])) {
        const d = new Date(m[1]);
        if (!Number.isNaN(d.getTime())) return d;
      }
      if (m[1] && m[2] && m[3]) {
        const dia = Number(m[1]);
        const mes = meses[m[2].toLowerCase()];
        const anio = Number(m[3]);
        if (dia >= 1 && dia <= 31 && mes !== undefined && anio >= 1800 && anio <= 2100) {
          return new Date(Date.UTC(anio, mes, dia));
        }
      }
    }
  }
  return null;
}

/**
 * Regla estricta de vigencia:
 * Nunca marca VIGENTE_VERIFICADA por el solo hecho de provenir de una fuente web o auto-aprendizaje.
 */
function clasificarEstadoVigencia({ rawVigencia = '', estadoVerificacion = 'PENDIENTE_REVISION', origen = 'MANUAL' }) {
  const v = String(rawVigencia || '').trim().toLowerCase();
  if (!v || v.includes('no_verificada') || v.includes('no verificada') || v.includes('sin verificar')) {
    return 'NO_VERIFICADA';
  }
  if (v.includes('derogad')) return 'DEROGADA';
  if (v.includes('vacatio')) return 'EN_VACATIO_LEGIS';

  // Si proviene de captura automática o aún está pendiente de revisión humana, nunca afirmar vigencia verificada
  if (
    estadoVerificacion === 'PENDIENTE_REVISION' ||
    estadoVerificacion === 'OBSERVADO' ||
    estadoVerificacion === 'RECHAZADO' ||
    origen === 'WEB_INSTITUCIONAL_AUTO'
  ) {
    return 'NO_VERIFICADA';
  }

  if (v.includes('modificad')) return 'MODIFICADA_PARCIALMENTE';
  if (v.includes('vigente')) return 'VIGENTE_VERIFICADA';
  return 'NO_VERIFICADA';
}

function extraerCitasNormativas(texto) {
  const citas = new Set();
  const s = String(texto || '');

  const patrones = [
    /\bLey\s+N[°ºo.]*\s*[\d.]+\/\d{2,4}\b/gi,
    /\bAcordada\s+N[°ºo.]*\s*[\d.]+\/\d{2,4}\b/gi,
    /\bDecreto\s+N[°ºo.]*\s*[\d.]+\/\d{2,4}\b/gi,
    /\bC[óo]digo\s+(?:Civil|Procesal\s+Civil|Penal|Procesal\s+Penal|del\s+Trabajo|Laboral|de\s+Organizaci[óo]n\s+Judicial|de\s+la\s+Ni[ñn]ez\s+y\s+la\s+Adolescencia)\b/gi,
    /\bConstituci[óo]n\s+Nacional\b/gi,
    /\bArt(?:[íi]culo|\.)\s*\d+\s*(?:bis|ter)?\s*(?:de\s+la\s+(?:CN|Constituci[óo]n|Ley\s+N[°ºo.]*\s*[\d./]+)|del\s+C[óo]digo\s+[A-Za-záéíóúñ\s]{3,25})?/gi,
  ];

  for (const pat of patrones) {
    const matches = s.match(pat) || [];
    for (const m of matches) {
      const limpia = m.replace(/\s+/g, ' ').trim();
      if (limpia.length >= 4 && limpia.length <= 90) {
        citas.add(limpia);
      }
      if (citas.size >= 25) break;
    }
  }
  return Array.from(citas);
}

function extraerRelacionesNormativas(contenido = '', numeroNormaActual = '') {
  const s = String(contenido || '');
  const actualNorm = normalizarTexto(numeroNormaActual);
  const modificaA = new Set();
  const modificadoPor = new Set();
  const derogaA = new Set();
  const derogadoPor = new Set();
  const concordancias = new Set();

  // Detectar relaciones explícitas por contexto cercano
  const regexModifica = /(?:modifica(?:da|do)?\s+por|reforma\s+parcial[^.\n]{0,40})\s+(Ley\s+N[°ºo.]*\s*[\d.]+\/\d{2,4})/gi;
  let m;
  while ((m = regexModifica.exec(s)) !== null) {
    modificadoPor.add(m[1].replace(/\s+/g, ' ').trim());
  }

  const regexDeroga = /(?:deroga(?:da|do)?\s+por)\s+(Ley\s+N[°ºo.]*\s*[\d.]+\/\d{2,4}|Decreto\s+N[°ºo.]*\s*[\d.]+\/\d{2,4})/gi;
  while ((m = regexDeroga.exec(s)) !== null) {
    derogadoPor.add(m[1].replace(/\s+/g, ' ').trim());
  }

  const regexDerogaA = /(?:der[óo]gase|queda\s+derogad[ao]|deroga\s+la)\s+(Ley\s+N[°ºo.]*\s*[\d.]+\/\d{2,4}|Art(?:[íi]culo|\.)\s*\d+)/gi;
  while ((m = regexDerogaA.exec(s)) !== null) {
    derogaA.add(m[1].replace(/\s+/g, ' ').trim());
  }

  const regexModificaA = /(?:modif[íi]case|modifica\s+la)\s+(Ley\s+N[°ºo.]*\s*[\d.]+\/\d{2,4}|Art(?:[íi]culo|\.)\s*\d+)/gi;
  while ((m = regexModificaA.exec(s)) !== null) {
    modificaA.add(m[1].replace(/\s+/g, ' ').trim());
  }

  for (const cita of extraerCitasNormativas(s)) {
    if (!actualNorm || !normalizarTexto(cita).includes(actualNorm)) {
      if (/^(Ley|Acordada|Decreto|C[óo]digo|Constituci)/i.test(cita)) {
        concordancias.add(cita);
      }
    }
    if (concordancias.size >= 15) break;
  }

  return {
    modificaA: Array.from(modificaA),
    modificadoPor: Array.from(modificadoPor),
    derogaA: Array.from(derogaA),
    derogadoPor: Array.from(derogadoPor),
    concordancias: Array.from(concordancias),
    jurisprudenciaRelacionada: [],
  };
}

function extraerIncisosYNumerales(texto) {
  const incisos = new Set();
  const numerales = new Set();

  const regexInciso = /(?:^|\n|\s)(?:-\s*)?([a-z])\)\s+/gi;
  let m;
  while ((m = regexInciso.exec(texto)) !== null) {
    incisos.add(m[1].toLowerCase());
  }
  const regexIncExplicit = /\binc(?:iso|\.)\s*([a-z0-9]+)\b/gi;
  while ((m = regexIncExplicit.exec(texto)) !== null) {
    incisos.add(m[1].toLowerCase());
  }

  const regexNumeral = /(?:^|\n)\s*(?:-\s*)?(\d{1,2})\s*[.)°º-]\s+/g;
  while ((m = regexNumeral.exec(texto)) !== null) {
    numerales.add(m[1]);
  }

  return {
    incisos: Array.from(incisos).slice(0, 30),
    numerales: Array.from(numerales).slice(0, 30),
  };
}

function clasificarNaturalezaSeccion(seccion = '', tipoInstrumento = 'OTRO', tieneArticulo = false) {
  const s = normalizarTexto(seccion);
  if (tipoInstrumento === 'JURISPRUDENCIA') return 'JURISPRUDENCIA';
  if (tipoInstrumento === 'ESCRITO_MODELO') return 'PRACTICA_ESTUDIO';
  if (tipoInstrumento === 'DOCTRINA') return 'INTERPRETACION_DOCTRINARIA';

  if (
    !tieneArticulo &&
    (s.includes('resumen') ||
      s.includes('alcance practico') ||
      s.includes('comentario') ||
      s.includes('analisis') ||
      s.includes('interpretacion') ||
      s.includes('estructura y verificacion') ||
      s.includes('identificacion'))
  ) {
    return 'INTERPRETACION_DOCTRINARIA';
  }
  return 'TEXTO_NORMATIVO';
}

/**
 * Fragmentador Jurídico Inteligente:
 * Respeta jerarquía (Libro/Título/Capítulo/Sección), artículos completos, incisos y numerales.
 */
function fragmentarDocumentoJuridico(
  contenido,
  { maxChars = MAX_CHUNK_CHARS_DEFAULT, tipoInstrumento = 'OTRO' } = {}
) {
  const texto = String(contenido || '').trim();
  if (!texto) return [];

  const lineas = texto.split(/\r?\n/);
  const jerarquia = { h1: '', h2: '', h3: '', libro: '', titulo: '', capitulo: '' };
  const bloques = [];

  const regexHeading = /^(#{1,4})\s+(.+)$/;
  const regexJerarquia = /^(?:\*\*)?\s*(LIBRO|T[ÍI]TULO|CAP[ÍI]TULO|SECCI[ÓO]N)\s+([IVXLCDM0-9A-Z]+[^\n*]{0,120})(?:\*\*)?$/i;
  const regexArticulo = /^\s*(?:\*\*)?(?:Art(?:[íi]culo|\.)\s*(\d+(?:\s*(?:bis|ter|quater))?)[°º.\-:\s]*)(?:\*\*)?/i;

  let actual = {
    jerarquiaSeccion: '',
    capitulo: '',
    articuloNumero: '',
    articuloEtiqueta: '',
    lineas: [],
    esSeccionIntro: true,
  };

  function construirJerarquia() {
    return [jerarquia.libro, jerarquia.titulo, jerarquia.capitulo, jerarquia.h2, jerarquia.h3]
      .filter(Boolean)
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .join(' > ')
      .slice(0, 260);
  }

  function volcarActual() {
    const cuerpo = actual.lineas.join('\n').trim();
    if (!cuerpo || cuerpo.length < 15) return;
    // Evitar fragmentos "huérfanos" que solo contienen un encabezado sin cuerpo sustantivo
    const lineasNoVacias = actual.lineas.map((l) => l.trim()).filter(Boolean);
    if (
      actual.esSeccionIntro &&
      lineasNoVacias.length === 1 &&
      (regexHeading.test(lineasNoVacias[0]) || regexJerarquia.test(lineasNoVacias[0]))
    ) {
      return;
    }
    bloques.push({
      jerarquiaSeccion: actual.jerarquiaSeccion || construirJerarquia(),
      capitulo: actual.capitulo || jerarquia.capitulo || jerarquia.h3 || jerarquia.h2 || '',
      articuloNumero: actual.articuloNumero,
      articuloEtiqueta: actual.articuloEtiqueta,
      texto: cuerpo,
    });
  }

  for (const linea of lineas) {
    const trim = linea.trim();

    // 1. Encabezado Markdown
    const mH = trim.match(regexHeading);
    if (mH) {
      volcarActual();
      const nivel = mH[1].length;
      const label = mH[2].replace(/\*\*/g, '').trim();
      if (nivel === 1) {
        jerarquia.h1 = label;
      } else if (nivel === 2) {
        jerarquia.h2 = label;
        jerarquia.h3 = '';
      } else {
        jerarquia.h3 = label;
        if (/^(LIBRO|T[ÍI]TULO|CAP[ÍI]TULO|SECCI[ÓO]N)/i.test(label)) {
          jerarquia.capitulo = label;
        }
      }
      actual = {
        jerarquiaSeccion: construirJerarquia(),
        capitulo: jerarquia.capitulo || jerarquia.h3 || jerarquia.h2,
        articuloNumero: '',
        articuloEtiqueta: '',
        lineas: [trim],
        esSeccionIntro: true,
      };
      continue;
    }

    // 2. División legal explícita (LIBRO / TÍTULO / CAPÍTULO / SECCIÓN)
    const mJ = trim.match(regexJerarquia);
    if (mJ && trim.length < 140) {
      volcarActual();
      const tipoDiv = mJ[1].toUpperCase();
      const textoDiv = `${tipoDiv} ${mJ[2].trim()}`;
      if (tipoDiv.startsWith('LIBRO')) {
        jerarquia.libro = textoDiv;
        jerarquia.titulo = '';
        jerarquia.capitulo = '';
      } else if (tipoDiv.startsWith('T')) {
        jerarquia.titulo = textoDiv;
        jerarquia.capitulo = '';
      } else {
        jerarquia.capitulo = textoDiv;
      }
      actual = {
        jerarquiaSeccion: construirJerarquia(),
        capitulo: jerarquia.capitulo || jerarquia.titulo,
        articuloNumero: '',
        articuloEtiqueta: '',
        lineas: [trim],
        esSeccionIntro: true,
      };
      continue;
    }

    // 3. Inicio de Artículo (nunca mezclar dos artículos en el mismo bloque)
    const mArt = trim.match(regexArticulo);
    if (mArt) {
      volcarActual();
      const numArt = mArt[1].replace(/\s+/g, ' ').trim();
      actual = {
        jerarquiaSeccion: construirJerarquia(),
        capitulo: jerarquia.capitulo || jerarquia.h3 || jerarquia.h2 || '',
        articuloNumero: numArt,
        articuloEtiqueta: `Art. ${numArt}`,
        lineas: [linea],
        esSeccionIntro: false,
      };
      continue;
    }

    actual.lineas.push(linea);
  }
  volcarActual();

  // Subdividir bloques que excedan maxChars respetando incisos/párrafos y conservando artículo + jerarquía
  const fragmentos = [];
  let orden = 0;

  for (const b of bloques) {
    const subTextos = [];
    if (b.texto.length <= maxChars) {
      subTextos.push(b.texto);
    } else {
      const partes = b.texto.split(/\n(?=\s*(?:-\s*)?[a-z]\)\s+|\s*\d{1,2}[.)°]\s+|\n)/i).filter((p) => p.trim());
      let acum = '';
      const prefijoArt = b.articuloEtiqueta ? `[${b.articuloEtiqueta} — continuación]\n` : '';
      for (const parte of partes) {
        const candidato = acum ? `${acum}\n${parte}` : parte;
        if (candidato.length <= maxChars) {
          acum = candidato;
        } else {
          if (acum) subTextos.push(acum.trim());
          if (parte.length <= maxChars) {
            acum = subTextos.length > 0 && prefijoArt && !parte.startsWith(b.articuloEtiqueta)
              ? `${prefijoArt}${parte}`
              : parte;
          } else {
            // Corte limpio por oraciones/caracteres
            for (let i = 0; i < parte.length; i += maxChars - prefijoArt.length) {
              const slice = parte.slice(i, i + maxChars - prefijoArt.length).trim();
              if (slice) subTextos.push(subTextos.length > 0 ? `${prefijoArt}${slice}` : slice);
            }
            acum = '';
          }
        }
      }
      if (acum.trim()) subTextos.push(acum.trim());
    }

    for (const sub of subTextos) {
      const { incisos, numerales } = extraerIncisosYNumerales(sub);
      const naturalezaContenido = clasificarNaturalezaSeccion(
        b.jerarquiaSeccion,
        tipoInstrumento,
        Boolean(b.articuloNumero)
      );
      fragmentos.push({
        orden: orden++,
        jerarquiaSeccion: b.jerarquiaSeccion,
        capitulo: b.capitulo,
        articuloNumero: b.articuloNumero,
        articuloEtiqueta: b.articuloEtiqueta,
        incisos,
        numerales,
        texto: sub,
        textoNormalizado: normalizarTexto(sub),
        naturalezaContenido,
        citasDetectadas: extraerCitasNormativas(sub),
        fragmentoHash: calcularHash(`${b.articuloEtiqueta}|${b.jerarquiaSeccion}|${sub}`),
      });
    }
  }

  return fragmentos;
}

/**
 * Extrae y normaliza los 14 metadatos jurídicos obligatorios desde frontmatter + contenido.
 */
function extraerMetadatosJuridicos({ metadata = {}, contenido = '', relPath = '', tituloFallback = '' }) {
  const titulo = String(metadata.titulo || tituloFallback || relPath || 'Documento Jurídico').trim();
  const tipoInstrumento = mapearTipoInstrumento(metadata.tipo || metadata.tipoInstrumento, titulo);
  const numeroNorma = String(metadata.numero_norma || metadata.numeroNorma || metadata.numeroLey || '').trim();
  const anioNorma =
    metadata.anioNorma !== undefined && metadata.anioNorma !== null && metadata.anioNorma !== ''
      ? Number(metadata.anioNorma)
      : extraerAnioNorma(numeroNorma, titulo, contenido);
  const fuenteOriginal = String(metadata.fuente || metadata.fuenteOriginal || 'OtelaxWisdom').trim();
  const urlProcedencia = limpiarUrl(metadata.url_fuente || metadata.urlProcedencia || metadata.url || '');
  const institucionEmisora = String(
    metadata.institucionEmisora || inferirInstitucionEmisora(tipoInstrumento, fuenteOriginal, contenido)
  ).trim();

  const fechaPromulgacion =
    metadata.fechaPromulgacion
      ? new Date(metadata.fechaPromulgacion)
      : extraerFechaISO(contenido, [
          /promulgad[ao]\s+el\s+(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})/i,
          /sancionad[ao][^.\n]{0,40}el\s+(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})/i,
          /\|\s*Fecha\s*\|\s*(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})\s*\|/i,
        ]);

  const fechaPublicacion =
    metadata.fechaPublicacion
      ? new Date(metadata.fechaPublicacion)
      : extraerFechaISO(contenido, [
          /publicad[ao]\s+el\s+(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})/i,
          /gaceta\s+oficial[^.\n]{0,30}(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})/i,
        ]);

  const origen = String(metadata.origen || 'MANUAL').trim();
  const rawEstadoVerif = String(metadata.estadoVerificacion || metadata.estado_revision || 'PENDIENTE_REVISION')
    .trim()
    .toUpperCase();
  const estadoVerificacion = ['PENDIENTE_REVISION', 'VERIFICADO_HUMANO', 'APROBADO', 'OBSERVADO', 'RECHAZADO'].includes(
    rawEstadoVerif
  )
    ? rawEstadoVerif
    : 'PENDIENTE_REVISION';

  const estadoVigencia = clasificarEstadoVigencia({
    rawVigencia: metadata.estadoVigencia || metadata.vigencia || '',
    estadoVerificacion,
    origen,
  });

  const esFichaExpediente =
    Boolean(metadata.esFichaExpediente) ||
    String(metadata.subtipo || '').toUpperCase() === 'FICHA_EXPEDIENTE' ||
    String(relPath || '').includes('memoria-estudio/expedientes/');

  const visibilidad = esFichaExpediente
    ? 'PRIVADO_ESTUDIO'
    : ['PUBLICO_ACERVO', 'PRIVADO_ESTUDIO', 'PRIVADO_USUARIO'].includes(metadata.visibilidad)
      ? metadata.visibilidad
      : String(relPath || '').startsWith('memoria-estudio')
        ? 'PRIVADO_ESTUDIO'
        : 'PUBLICO_ACERVO';

  const relacionesNormativas = extraerRelacionesNormativas(contenido, numeroNorma);
  const evidenciaRecuperacion = {
    estadoFuente: ['OFICIAL_RECUPERADA', 'OFICIAL_PENDIENTE_VERIFICACION', 'HISTORICA', 'NO_DISPONIBLE'].includes(metadata.estadoFuente)
      ? metadata.estadoFuente
      : 'OFICIAL_PENDIENTE_VERIFICACION',
    httpStatus: metadata.httpStatus !== undefined && metadata.httpStatus !== '' ? Number(metadata.httpStatus) : null,
    hashTexto: String(metadata.hashTexto || calcularHash(contenido)).trim(),
    recuperadoEn: metadata.recuperadoEn ? new Date(metadata.recuperadoEn) : null,
    ultimaVerificacion: metadata.ultimaVerificacion ? new Date(metadata.ultimaVerificacion) : null,
    errorRecuperacion: String(metadata.errorRecuperacion || '').trim().slice(0, 500),
    desactualizadoPosible: Boolean(metadata.desactualizadoPosible),
  };

  return {
    titulo,
    tipoInstrumento,
    numeroNorma,
    anioNorma: Number.isFinite(anioNorma) ? anioNorma : null,
    institucionEmisora,
    fechaPromulgacion: fechaPromulgacion && !Number.isNaN(fechaPromulgacion.getTime()) ? fechaPromulgacion : null,
    fechaPublicacion: fechaPublicacion && !Number.isNaN(fechaPublicacion.getTime()) ? fechaPublicacion : null,
    materiaJuridica: String(metadata.materiaJuridica || metadata.fuero || 'GENERAL').trim().toUpperCase(),
    jurisdiccion: String(metadata.jurisdiccion || 'Paraguay').trim(),
    fuenteOriginal,
    urlProcedencia,
    fechaConsulta: metadata.actualizado ? new Date(metadata.actualizado) : new Date(),
    estadoVerificacion,
    estadoVigencia,
    observacionesVigencia: String(metadata.vigencia || '').trim().slice(0, 400),
    evidenciaRecuperacion,
    relacionesNormativas,
    visibilidad,
    esFichaExpediente,
    origen,
    naturalezaContenido: clasificarNaturalezaSeccion('', tipoInstrumento, true),
  };
}

module.exports = {
  calcularHash,
  normalizarTexto,
  limpiarUrl,
  mapearTipoInstrumento,
  clasificarEstadoVigencia,
  extraerCitasNormativas,
  extraerRelacionesNormativas,
  extraerIncisosYNumerales,
  fragmentarDocumentoJuridico,
  extraerMetadatosJuridicos,
};
