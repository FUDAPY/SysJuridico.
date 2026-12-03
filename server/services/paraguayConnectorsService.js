const fs = require('fs');
const path = require('path');
const axios = require('axios');
const cheerio = require('cheerio');
const LexpyFuenteCache = require('../models/LexpyFuenteCache');
const { retrieveOfficialSource } = require('./officialLegalSourcesService');

const CACHE_TTL_HORAS = 24;
const TIMEOUT_MS = 6000;

/**
 * Normaliza y limpia cadenas de texto para búsquedas legales
 */
function limpiarTexto(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

/**
 * Helper con caché para cualquier conector jurídico paraguayo
 */
async function conectorConCache(nombreFuente, consulta, fetcherFn) {
  const termino = String(consulta || '').trim().toLowerCase();
  try {
    const cacheExistente = await LexpyFuenteCache.findOne({
      consulta: `${nombreFuente}:${termino}`,
      expiraEn: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    if (cacheExistente) {
      return {
        fuente: nombreFuente,
        resultado: cacheExistente.resultado,
        urlConsultada: cacheExistente.urlConsultada,
        desdeCache: true,
      };
    }
  } catch (cacheErr) {
    console.warn(`[Conectores] Error leyendo caché ${nombreFuente}:`, cacheErr.message);
  }

  try {
    const data = await fetcherFn();
    if (data && data.resultado && String(data.resultado).trim().length > 0) {
      const expiraEn = new Date(Date.now() + CACHE_TTL_HORAS * 60 * 60 * 1000);
      await LexpyFuenteCache.create({
        consulta: `${nombreFuente}:${termino}`,
        fuente: nombreFuente,
        urlConsultada: data.url || `https://${nombreFuente}.gov.py`,
        resultado: data.resultado.slice(0, 2500),
        expiraEn,
      }).catch((e) => console.warn(`[Conectores] Error guardando caché ${nombreFuente}:`, e.message));

      return {
        fuente: nombreFuente,
        resultado: data.resultado.slice(0, 2500),
        urlConsultada: data.url || null,
        desdeCache: false,
      };
    }
  } catch (err) {
    console.warn(`[Conectores] Conector ${nombreFuente} falló:`, err.message);
  }

  return null;
}

/**
 * 1. Conector CSJ Jurisprudencia (Corte Suprema de Justicia de Paraguay)
 * Solo retorna resultados reales extraídos; nunca devuelve textos placebo.
 */
async function buscarJurisprudenciaCSJ(consulta) {
  return conectorConCache('csj_jurisprudencia', consulta, async () => {
    const recuperado = await retrieveOfficialSource('csj', consulta, { timeout: TIMEOUT_MS, retries: 2 });
    if (!recuperado.disponible) {
      console.warn(`[Conectores] CSJ inaccesible: HTTP ${recuperado.httpStatus || '-'} / ${recuperado.error}`);
      return null;
    }
    if (!recuperado.text.toLowerCase().includes(String(consulta || '').toLowerCase()) && !/(acuerdo|sentencia|jurisprudencia)/i.test(recuperado.text)) {
      return null;
    }
    return { resultado: recuperado.text.slice(0, 2500), url: recuperado.url };
  });
}

/**
 * 2. Conector BACN Leyes (Biblioteca y Archivo Central del Congreso Nacional)
 * Solo retorna resultados reales extraídos; nunca devuelve textos placebo.
 */
async function buscarLeyesBACN(consulta) {
  return conectorConCache('bacn_leyes', consulta, async () => {
    const recuperado = await retrieveOfficialSource('bacn', consulta, { timeout: TIMEOUT_MS, retries: 2 });
    if (!recuperado.disponible) {
      console.warn(`[Conectores] BACN inaccesible: HTTP ${recuperado.httpStatus || '-'} / ${recuperado.error}`);
      return null;
    }
    if (!/(ley|decreto|código|codigo|artículo|articulo)/i.test(recuperado.text)) return null;
    return { resultado: recuperado.text.slice(0, 2500), url: recuperado.url };
  });
}

/**
 * 3. Conector Congreso Abierto / SILpy (Sistema de Información Legislativa)
 * Solo retorna resultados reales extraídos; nunca devuelve textos placebo.
 */
async function buscarSilpyProyectos(consulta) {
  return conectorConCache('silpy_congreso', consulta, async () => {
    const url = 'https://silpy.congreso.gov.py/';
    const { data } = await axios.get(url, {
      params: { q: consulta },
      timeout: TIMEOUT_MS,
      headers: { 'User-Agent': 'SysJuridico-Paraguay-Agent/2.0' },
    });

    const $ = cheerio.load(data);
    const proyectos = [];

    $('table tr, .proyecto-item, .card').each((i, el) => {
      const t = limpiarTexto($(el).text());
      if (t.length > 30 && (t.includes('Proyecto') || t.includes('Cámara') || t.includes('Diputados') || t.includes('Senadores'))) {
        proyectos.push(t.slice(0, 300));
      }
    });

    if (!proyectos.length) return null;
    return { resultado: proyectos.slice(0, 3).join('\n---\n'), url };
  });
}

/**
 * 4. Conector Gaceta Oficial de la República del Paraguay
 * Solo retorna resultados reales extraídos; nunca devuelve textos placebo.
 */
async function buscarGacetaOficial(consulta) {
  return conectorConCache('gaceta_oficial', consulta, async () => {
    const recuperado = await retrieveOfficialSource('gaceta', consulta, { timeout: TIMEOUT_MS, retries: 2 });
    if (!recuperado.disponible) {
      console.warn(`[Conectores] Gaceta inaccesible: HTTP ${recuperado.httpStatus || '-'} / ${recuperado.error}`);
      return null;
    }
    const qLower = String(consulta || '').toLowerCase();
    if (!qLower && !/(decreto|promúlgase|presidencia)/i.test(recuperado.text)) return null;
    if (qLower && !recuperado.text.toLowerCase().includes(qLower) && !/(decreto|promúlgase|presidencia)/i.test(recuperado.text)) return null;
    return { resultado: recuperado.text.slice(0, 2500), url: recuperado.url };
  });
}

/**
 * Orquestador principal de búsqueda en el ecosistema jurídico paraguayo:
 * Dispara consultas concurrentes con timeouts seguros y consolida las fuentes.
 */
async function consultarEcosistemaJuridico(consulta) {
  if (!consulta || consulta.trim().length < 3) return null;

  // Consultar en paralelo CSJ, BACN, SILpy y Gaceta
  const resultados = await Promise.allSettled([
    buscarJurisprudenciaCSJ(consulta),
    buscarLeyesBACN(consulta),
    buscarSilpyProyectos(consulta),
    buscarGacetaOficial(consulta),
  ]);

  const fuentesExitosas = resultados
    .filter((r) => r.status === 'fulfilled' && r.value && r.value.resultado)
    .map((r) => r.value);

  if (!fuentesExitosas.length) return null;

  const bloques = fuentesExitosas.map((f) => {
    const nombreLegible = {
      csj_jurisprudencia: 'Corte Suprema de Justicia (Jurisprudencia)',
      bacn_leyes: 'BACN - Biblioteca del Congreso Nacional (Leyes)',
      silpy_congreso: 'SILpy - Sistema Legislativo del Congreso',
      gaceta_oficial: 'Gaceta Oficial de la República del Paraguay',
    }[f.fuente] || f.fuente;

    return `[FUENTE OFICIAL: ${nombreLegible}]${f.urlConsultada ? ` (${f.urlConsultada})` : ''}\n${f.resultado}`;
  });

  return {
    resultado: bloques.join('\n\n---\n\n'),
    fuente: 'ecosistema_oficial_py',
    fuentesConsultadas: fuentesExitosas.map((f) => f.fuente),
    urlConsultada: fuentesExitosas[0]?.urlConsultada || null,
  };
}

module.exports = {
  buscarJurisprudenciaCSJ,
  buscarLeyesBACN,
  buscarSilpyProyectos,
  buscarGacetaOficial,
  consultarEcosistemaJuridico,
};
