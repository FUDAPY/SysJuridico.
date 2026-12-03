const axios = require('axios');
const crypto = require('crypto');
const cheerio = require('cheerio');
const dns = require('dns').promises;
const net = require('net');

const SOURCES = {
  bacn: {
    name: 'Biblioteca y Archivo Central del Congreso Nacional',
    hostnames: ['bacn.gov.py', 'www.bacn.gov.py'],
    url: 'https://www.bacn.gov.py/leyes-paraguayas/buscar',
  },
  csj: {
    name: 'Corte Suprema de Justicia / Poder Judicial',
    hostnames: ['pj.gov.py', 'www.pj.gov.py', 'jurisprudencia.pj.gov.py'],
    url: 'https://jurisprudencia.pj.gov.py/',
  },
  gaceta: {
    name: 'Gaceta Oficial',
    hostnames: ['gacetaoficial.gov.py', 'www.gacetaoficial.gov.py'],
    url: 'https://www.gacetaoficial.gov.py/',
  },
};

function calcularHash(content) {
  return crypto.createHash('sha256').update(String(content || '')).digest('hex');
}

function validateOfficialUrl(rawUrl, sourceId) {
  try {
    const url = new URL(rawUrl);
    const source = SOURCES[sourceId];
    if (
      !source ||
      url.protocol !== 'https:' ||
      url.username || url.password ||
      (url.port && url.port !== '443') ||
      !source.hostnames.includes(url.hostname.toLowerCase())
    ) {
      return { valido: false, razon: 'URL no pertenece a un destino HTTPS oficial permitido' };
    }
    return { valido: true, url: url.href };
  } catch (_) {
    return { valido: false, razon: 'URL malformada' };
  }
}

function isPrivateAddress(address) {
  if (!net.isIP(address)) return true;
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      parts[0] >= 224;
  }
  const lower = address.toLowerCase();
  return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') ||
    lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb') ||
    lower.startsWith('::ffff:10.') || lower.startsWith('::ffff:127.') || lower.startsWith('::ffff:192.168.');
}

async function validateResolvedPublicHostname(hostname) {
  const addresses = [];
  try { addresses.push(...await dns.resolve4(hostname)); } catch (_) {}
  try { addresses.push(...await dns.resolve6(hostname)); } catch (_) {}
  if (!addresses.length) return { valido: false, razon: 'DNS no pudo resolver el destino oficial' };
  if (addresses.some(isPrivateAddress)) return { valido: false, razon: 'DNS resolvió a una dirección no pública' };
  return { valido: true, addresses };
}

function cleanDocumentText(html) {
  const $ = cheerio.load(String(html || ''));
  $('script,style,iframe,object,embed,svg,form,input,button').remove();
  const text = $('body').text()
    .replace(/\u00a0/g, ' ')
    .replace(/[^\S\r\n]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .trim();
  return text.slice(0, 2 * 1024 * 1024);
}

function detectRelations(text) {
  const source = String(text || '');
  const lower = source.toLowerCase();
  return {
    derogada: /\b(?:deroga(?:d[ao]|r)?|derógas[e]?|abrogad[ao]|sin efecto)\b/i.test(source),
    modificada: /\b(?:modifica(?:d[ao]|r)?|reforma(?:d[ao]|r)?|sustituid[ao])\b/i.test(source),
    vigenciaExplicita: /(vigente|no vigente|derogada|modificada|vacatio legis)/i.test(source),
    concordancias: (source.match(/\b(?:Ley|Decreto|Acordada)\s+(?:N[°º.]?\s*)?[\d.]+(?:\/\d{2,4})?/gi) || []).slice(0, 25),
  };
}

async function retrieveOfficialSource(sourceId, query, options = {}) {
  const source = SOURCES[sourceId];
  if (!source) {
    return { disponible: false, sourceId, httpStatus: null, error: 'FUENTE_DESCONOCIDA', retrievedAt: new Date().toISOString() };
  }

  const attemptedUrl = new URL(source.url);
  if (query) attemptedUrl.searchParams.set('q', String(query));
  const validation = validateOfficialUrl(attemptedUrl.href, sourceId);
  if (!validation.valido) {
    return { disponible: false, sourceId, httpStatus: null, error: validation.razon, retrievedAt: new Date().toISOString() };
  }

  let lastError = null;
  let status = null;
  const retries = Math.max(0, Math.min(5, Number(options.retries ?? 3)));
  const timeout = Math.max(1000, Math.min(30000, Number(options.timeout ?? 10000)));

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      let currentUrl = validation.url;
      let response = null;

      for (let redirectCount = 0; redirectCount <= 3; redirectCount += 1) {
        const currentValidation = validateOfficialUrl(currentUrl, sourceId);
        if (!currentValidation.valido) throw new Error(currentValidation.razon);
        const dnsCheck = await validateResolvedPublicHostname(new URL(currentValidation.url).hostname);
        if (!dnsCheck.valido) throw new Error(dnsCheck.razon);

        response = await axios.get(currentValidation.url, {
          timeout,
          headers: { 'User-Agent': 'SysJuridico-LegalConnector/1.0', Accept: 'text/html' },
          maxRedirects: 0,
          maxContentLength: 20 * 1024 * 1024,
          maxBodyLength: 20 * 1024 * 1024,
          validateStatus: () => true,
        });
        status = response.status;

        if (status >= 300 && status < 400) {
          const location = response.headers?.location;
          if (!location) throw new Error(`REDIRECT_SIN_LOCATION_HTTP_${status}`);
          currentUrl = new URL(location, currentValidation.url).href;
          continue;
        }
        break;
      }

      if (!response || (status >= 300 && status < 400)) throw new Error(`REDIRECT_LIMIT_HTTP_${status}`);
      if (status < 200 || status >= 300) throw new Error(`HTTP_${status}`);

      const $ = cheerio.load(String(response.data || ''));
      const canonical = $('link[rel="canonical"]').attr('href') || validation.url;
      const canonicalCheck = validateOfficialUrl(canonical, sourceId);
      if (!canonicalCheck.valido) throw new Error('CANONICAL_NO_OFICIAL');
      const text = cleanDocumentText(response.data);

      if (!text || text.length < 40) {
        return { disponible: false, sourceId, httpStatus: status, url: validation.url, error: 'SIN_CONTENIDO_VERIFICABLE', retrievedAt: new Date().toISOString() };
      }

      return {
        disponible: true,
        sourceId,
        sourceName: source.name,
        httpStatus: status,
        url: canonicalCheck.valido ? canonicalCheck.url : validation.url,
        retrievedAt: new Date().toISOString(),
        contentHash: calcularHash(text),
        text,
        relations: detectRelations(text),
      };
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt)));
    }
  }

  return {
    disponible: false,
    sourceId,
    httpStatus: status,
    url: validation.url,
    error: lastError?.message || 'ERROR_RED',
    retrievedAt: new Date().toISOString(),
  };
}

function compareDocumentVersions(previousText, currentText) {
  const previous = String(previousText || '');
  const current = String(currentText || '');
  return {
    changed: calcularHash(previous) !== calcularHash(current),
    previousHash: calcularHash(previous),
    currentHash: calcularHash(current),
    previousLength: previous.length,
    currentLength: current.length,
  };
}

module.exports = {
  SOURCES,
  calcularHash,
  validateOfficialUrl,
  cleanDocumentText,
  detectRelations,
  retrieveOfficialSource,
  compareDocumentVersions,
};
