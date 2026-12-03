const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const cheerio = require('cheerio');

const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const GOOGLE_FONTS_STYLES = 'https://fonts.googleapis.com';
const GOOGLE_FONTS = 'https://fonts.gstatic.com';

function hashSource(value) {
  const digest = crypto.createHash('sha256').update(value, 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

function collectInlineScriptHashes(htmlFiles) {
  const scriptHashes = new Set();
  const handlerHashes = new Set();

  for (const htmlFile of htmlFiles) {
    const $ = cheerio.load(fs.readFileSync(htmlFile, 'utf8'));

    $('script:not([src])').each((_, script) => {
      const type = String($(script).attr('type') || '').trim().toLowerCase();
      if (type && !['module', 'text/javascript', 'application/javascript'].includes(type)) return;
      const contents = $(script).html() || '';
      if (contents.trim()) scriptHashes.add(hashSource(contents));
    });

    $('*').each((_, element) => {
      for (const [attribute, value] of Object.entries(element.attribs || {})) {
        if (/^on[a-z]+$/i.test(attribute) && value.trim()) {
          handlerHashes.add(hashSource(value));
        }
      }
    });
  }

  return { scriptHashes: [...scriptHashes], handlerHashes: [...handlerHashes] };
}

function getPublicHtmlFiles(publicDir = PUBLIC_DIR) {
  return fs.readdirSync(publicDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(publicDir, entry.name));
}

function buildPolicyForHtml(htmlFile) {
  const { scriptHashes, handlerHashes } = collectInlineScriptHashes([htmlFile]);
  const scriptSrc = ["'self'", ...scriptHashes, "'unsafe-hashes'", ...handlerHashes];
  const scriptSrcAttr = ["'unsafe-hashes'", ...handlerHashes];
  const scriptSrcElem = ["'self'", ...scriptHashes];

  const directives = {
    defaultSrc: ["'self'"],
    scriptSrc,
    scriptSrcAttr,
    scriptSrcElem,
    styleSrc: ["'self'", "'unsafe-inline'", GOOGLE_FONTS_STYLES],
    fontSrc: ["'self'", 'data:', GOOGLE_FONTS],
    imgSrc: ["'self'", 'data:', 'blob:'],
    connectSrc: ["'self'"],
    mediaSrc: ["'self'", 'data:', 'blob:'],
    workerSrc: ["'self'", 'blob:'],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'self'"],
  };

  return {
    directives,
    header: serializeContentSecurityPolicy(directives),
    metrics: {
      inlineScriptCount: scriptHashes.length,
      inlineHandlerCount: handlerHashes.length,
    },
  };
}

function serializeContentSecurityPolicy(directives) {
  return Object.entries(directives)
    .map(([name, values]) => `${name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)} ${values.join(' ')}`)
    .join('; ');
}

function buildContentSecurityPolicies(publicDir = PUBLIC_DIR) {
  const policies = new Map();
  for (const htmlFile of getPublicHtmlFiles(publicDir)) {
    policies.set(path.resolve(htmlFile), buildPolicyForHtml(htmlFile));
  }
  return policies;
}

module.exports = {
  buildContentSecurityPolicies,
  collectInlineScriptHashes,
  serializeContentSecurityPolicy,
};
