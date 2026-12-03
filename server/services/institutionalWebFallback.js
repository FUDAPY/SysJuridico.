const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');
const fs = require('fs');
const {
  OTELAX_DATA_DIR,
  recargarIndice,
  guardarDocumento,
  calcularContentHash,
  normalizarTipo,
  normalizarFuero,
} = require('./otelaxWisdomService');

// Dominios oficiales de la República del Paraguay autorizados para ingesta automática
const DOMINIOS_OFICIALES_PERMITIDOS = [
  'bacn.gov.py',
  'csj.gov.py',
  'pj.gov.py',
  'gacetaoficial.gov.py',
  'mtess.gov.py',
  'dnit.gov.py',
  'dncp.gov.py',
  'contraloria.gov.py',
  'mic.gov.py',
  'mre.gov.py',
  'mspbs.gov.py',
  'mec.gov.py',
  'policianacional.gov.py',
  'mopc.gov.py',
];

/**
 * Verifica si una URL pertenece a un dominio gubernamental oficial paraguayo
 */
function esUrlInstitucionalValida(urlStr) {
  try {
    const parsed = new URL(urlStr);
    const hostname = parsed.hostname.toLowerCase();

    // Debe terminar en .gov.py
    if (hostname.endsWith('.gov.py')) {
      return true;
    }

    return DOMINIOS_OFICIALES_PERMITIDOS.some(
      (dom) => hostname === dom || hostname.endsWith('.' + dom)
    );
  } catch (e) {
    return false;
  }
}

/**
 * Extrae texto relevante y limpio de un HTML institucional usando Cheerio
 */
function extraerTextoLimpio(html, url) {
  const $ = cheerio.load(html);

  // Eliminar elementos no textuales y de navegación
  $(
    'script, style, noscript, nav, header, footer, iframe, .menu, .navbar, .sidebar, .ad, .publicidad, #cookies, .cookie-banner'
  ).remove();

  // Buscar título representativo
  let titulo =
    $('meta[property="og:title"]').attr('content') ||
    $('h1').first().text().trim() ||
    $('title').text().trim() ||
    'Documento Institucional Oficial';

  titulo = titulo.replace(/\s+/g, ' ').slice(0, 150);

  // Intentar localizar el contenedor de contenido principal
  let contenido = '';
  const selectoresPrincipales = [
    'article',
    '.content',
    '#content',
    '.documento',
    '#documento',
    '.texto-norma',
    '.entry-content',
    'main',
    '.main',
    'body',
  ];

  for (const sel of selectoresPrincipales) {
    const el = $(sel);
    if (el.length > 0) {
      const txt = el.text().trim();
      if (txt.length > 200) {
        contenido = txt;
        break;
      }
    }
  }

  if (!contenido) {
    contenido = $('body').text().trim();
  }

  // Normalizar saltos de línea y espacios
  contenido = contenido
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join('\n\n');

  return { titulo, contenido };
}

function esHostPrivadoOReservado(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  // IPv4 privadas / loopback / link-local / metadata cloud
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

/**
 * Verifica si una URL es adecuada para extracción web (evitando motores, publicidad y SSRF interno)
 */
function esUrlValidaParaExtraccion(urlStr) {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (esHostPrivadoOReservado(host)) {
      return false;
    }
    if (host.includes('duckduckgo.com') || host.includes('google.') || host.includes('bing.') || host.includes('yahoo.')) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Ejecuta búsqueda web priorizando dominios oficiales de Paraguay (.gov.py)
 * y abriéndose a fuentes web confiables si no hay resultados oficiales.
 */
async function buscarEnlacesOficiales(termino) {
  const terminoLimpio = String(termino || '')
    .replace(/[¿?¡!"']/g, '')
    .replace(/\b(?:que es|que son|cuales son|cual es|definicion de|como funciona|donde se regula|que regula)\b/gi, '')
    .trim();

  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

  const urlsOficiales = [];
  const urlsGenerales = [];

  // 1. Consulta prioritaria con filtro site:gov.py
  try {
    const queryGov = `site:gov.py ${terminoLimpio}`;
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(queryGov)}`;
    const response = await axios.get(searchUrl, {
      headers: { 'User-Agent': userAgent },
      timeout: 8000,
    });

    const $ = cheerio.load(response.data);
    $('.result__url, .result__snippet, .result__title a').each((_, el) => {
      let href = $(el).attr('href');
      if (href) {
        if (href.includes('uddg=')) {
          const match = href.match(/uddg=([^&]+)/);
          if (match) href = decodeURIComponent(match[1]);
        }
        if (esUrlInstitucionalValida(href)) {
          urlsOficiales.push(href);
        }
      }
    });
  } catch (err) {
    console.warn('[InstitutionalFallback] Búsqueda gov.py externa no disponible:', err.message);
  }

  // 2. Si no hubo resultados en .gov.py, ampliar a búsqueda web general de Paraguay
  if (!urlsOficiales.length) {
    try {
      const fallbackQuery = `Paraguay ${terminoLimpio}`;
      const searchUrl2 = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(fallbackQuery)}`;
      const response2 = await axios.get(searchUrl2, {
        headers: { 'User-Agent': userAgent },
        timeout: 8000,
      });

      const $2 = cheerio.load(response2.data);
      $2('.result__url, .result__snippet, .result__title a').each((_, el) => {
        let href = $2(el).attr('href');
        if (href) {
          if (href.includes('uddg=')) {
            const match = href.match(/uddg=([^&]+)/);
            if (match) href = decodeURIComponent(match[1]);
          }
          if (esUrlInstitucionalValida(href)) {
            urlsOficiales.push(href);
          } else if (esUrlValidaParaExtraccion(href)) {
            urlsGenerales.push(href);
          }
        }
      });
    } catch (err2) {
      console.warn('[InstitutionalFallback] Búsqueda abierta externa falló:', err2.message);
    }
  }

  const combinadas = [...new Set([...urlsOficiales, ...urlsGenerales])];
  return combinadas.slice(0, 3);
}

/**
 * Ejecuta el Fallback Web e inspecciona el contenido en vivo con timeout corto (8000ms)
 */
async function ejecutarFallbackInstitucional(consulta) {
  if (!consulta || typeof consulta !== 'string' || consulta.trim().length < 4) {
    return { encontrado: false, razon: 'Consulta demasiado corta' };
  }

  console.log(`[InstitutionalFallback] Ejecutando búsqueda web en vivo para: "${consulta}"`);
  const enlaces = await buscarEnlacesOficiales(consulta);

  if (!enlaces.length) {
    return { encontrado: false, razon: 'No se encontraron portales web con la información solicitada' };
  }

  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

  for (const url of enlaces) {
    try {
      const res = await axios.get(url, {
        headers: {
          'User-Agent': userAgent,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        timeout: 8000,
      });

      if (res.status === 200 && typeof res.data === 'string') {
        const { titulo, contenido } = extraerTextoLimpio(res.data, url);

        if (contenido.length >= 180) {
          const host = new URL(url).hostname;
          const esInstitucional = esUrlInstitucionalValida(url);
          const fuenteNombre = esInstitucional ? `Portal Oficial ${host}` : `Fuente Web: ${host}`;

          // Determinar tipo y fuero según texto y URL
          let tipo = 'INFORMATIVO';
          if (/acordada/i.test(titulo) || /acordada/i.test(url)) tipo = 'ACORDADA';
          else if (/decreto/i.test(titulo) || /decreto/i.test(url)) tipo = 'RESOLUCION';
          else if (/resoluci[oó]n/i.test(titulo) || /resoluci[oó]n/i.test(url)) tipo = 'RESOLUCION';
          else if (/c[oó]digo/i.test(titulo)) tipo = 'CODIGO';
          else if (/ley/i.test(titulo) || /ley/i.test(url)) tipo = 'LEY';

          let fuero = 'GENERAL';
          if (/laboral|trabajo|empleo/i.test(titulo) || /mtess/i.test(url)) fuero = 'LABORAL';
          else if (/penal|crimen|delito/i.test(titulo)) fuero = 'PENAL';
          else if (/tributari|impuesto|dnit/i.test(titulo)) fuero = 'CONTENCIOSO ADMINISTRATIVO';
          else if (/niñez|adolescencia/i.test(titulo)) fuero = 'NIÑEZ Y ADOLESCENCIA';
          else if (/civil|comercial/i.test(titulo)) fuero = 'CIVIL Y COMERCIAL';

          let relPath = null;
          // Si el resultado es de un dominio .gov.py con valor normativo, auto-guardar en OtelaxWisdom
          if (esInstitucional) {
            try {
              const guardado = guardarDocumento({
                titulo: `[OFICIAL] ${titulo}`,
                tipo,
                fuero,
                fuente: fuenteNombre,
                url_fuente: url,
                vigencia: 'NO_VERIFICADA',
                contenido,
                origen: 'WEB_INSTITUCIONAL_AUTO',
                estado_revision: 'PENDIENTE_REVISION',
              });
              relPath = guardado?.relPath;
            } catch (saveErr) {
              console.warn('[InstitutionalFallback] No se pudo auto-guardar en OtelaxWisdom:', saveErr.message);
            }
          }

          return {
            encontrado: true,
            titulo,
            url_fuente: url,
            fuente: fuenteNombre,
            fragmento: contenido.slice(0, 3000),
            relPath,
            tipo,
            fuero,
            esInstitucional,
          };
        }
      }
    } catch (fetchErr) {
      console.warn(`[InstitutionalFallback] Error descargando ${url}:`, fetchErr.message);
    }
  }

  return { encontrado: false, razon: 'No se pudo extraer contenido sustantivo de las fuentes encontradas' };
}

module.exports = {
  DOMINIOS_OFICIALES_PERMITIDOS,
  esUrlInstitucionalValida,
  esUrlValidaParaExtraccion,
  ejecutarFallbackInstitucional,
};
