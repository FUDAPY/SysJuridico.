const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cheerio = require('cheerio');

const publicDir = path.resolve(__dirname, '../../public');
const readPublic = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');

// Hojas del sistema de diseño corporativo + hojas heredadas. Todas deben tener
// estructura de bloques válida: un bloque de declaraciones nunca puede contener
// un selector anidado, porque el navegador descarta el resto de la hoja.
const HOJAS = [
  'css/tokens.css',
  'css/layout.css',
  'css/components.css',
  'css/lexpy.css',
  'css/sysjuridico-ui.css',
  'css/styles.css',
];

// At-rules que sí admiten selectores y bloques anidados.
const AT_ANIDABLES = /^@(-[a-z]+-)?(media|supports|layer|container|keyframes|document|scope|starting-style)\b/i;

/**
 * Recorre una hoja CSS y devuelve los bloques de declaraciones que no cierran
 * antes del siguiente selector (el patrón que rompe el parseo del navegador).
 */
function erroresDeEstructura(css) {
  const problemas = [];
  const pila = [];
  let i = 0;
  let linea = 1;
  let inicioPrelude = 0;

  const preludeHasta = (pos) =>
    css
      .slice(inicioPrelude, pos)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();

  while (i < css.length) {
    const caracter = css[i];

    if (caracter === '\n') {
      linea += 1;
      i += 1;
      continue;
    }

    if (caracter === '/' && css[i + 1] === '*') {
      const fin = css.indexOf('*/', i + 2);
      if (fin === -1) {
        problemas.push(`comentario sin cerrar desde la línea ${linea}`);
        break;
      }
      linea += (css.slice(i, fin).match(/\n/g) || []).length;
      i = fin + 2;
      continue;
    }

    if (caracter === '"' || caracter === "'") {
      const comilla = caracter;
      i += 1;
      while (i < css.length && css[i] !== comilla) {
        if (css[i] === '\\') i += 1;
        else if (css[i] === '\n') linea += 1;
        i += 1;
      }
      i += 1;
      continue;
    }

    if (caracter === '{') {
      const prelude = preludeHasta(i);
      const padre = pila[pila.length - 1];
      if (padre && padre.tipo === 'decl') {
        problemas.push(
          `el bloque abierto en la línea ${padre.linea} ("${padre.prelude.slice(0, 48)}") no cierra antes del selector de la línea ${linea}`
        );
      }
      pila.push({ linea, tipo: AT_ANIDABLES.test(prelude) ? 'at' : 'decl', prelude });
      inicioPrelude = i + 1;
      i += 1;
      continue;
    }

    if (caracter === '}') {
      if (pila.length === 0) {
        problemas.push(`llave "}" sin bloque abierto en la línea ${linea}`);
      } else {
        pila.pop();
      }
      inicioPrelude = i + 1;
      i += 1;
      continue;
    }

    if (caracter === ';') {
      inicioPrelude = i + 1;
      i += 1;
      continue;
    }

    i += 1;
  }

  for (const abierto of pila) {
    problemas.push(`bloque sin cerrar al final: "${abierto.prelude.slice(0, 48)}" (línea ${abierto.linea})`);
  }

  return problemas;
}

test('T14.1 Las hojas CSS tienen estructura de bloques válida', () => {
  for (const hoja of HOJAS) {
    const problemas = erroresDeEstructura(readPublic(hoja));
    assert.deepEqual(problemas, [], `${hoja} tiene bloques mal cerrados: ${problemas.join(' | ')}`);
  }
});

test('T14.2 Los bloques <style> de los HTML también están bien cerrados', () => {
  const archivos = fs.readdirSync(publicDir).filter((nombre) => nombre.endsWith('.html'));
  for (const archivo of archivos) {
    const $ = cheerio.load(readPublic(archivo));
    $('style').each((_, bloque) => {
      const problemas = erroresDeEstructura($(bloque).html() || '');
      assert.deepEqual(problemas, [], `${archivo}: <style> con bloques mal cerrados: ${problemas.join(' | ')}`);
    });
  }
});


test('T14.3 El hero del Inicio y el login usan /img/fondo.jpg con overlay grafito', () => {
  const layout = readPublic('css/layout.css');

  const hero = layout.match(/\.sj-hero::before\s*\{[\s\S]*?\}/);
  assert.ok(hero, 'layout.css debe definir .sj-hero::before');
  assert.match(hero[0], /url\('\/img\/fondo\.jpg'\)/, 'el hero debe usar la imagen /img/fondo.jpg');
  assert.match(hero[0], /linear-gradient\(\s*95deg/, 'el hero debe usar el gradiente a 95deg');
  assert.match(hero[0], /rgba\(20,\s*24,\s*33,\s*0\.92\)/, 'el hero debe partir del grafito 0.92');
  assert.match(hero[0], /background-size:\s*cover/, 'la imagen del hero debe cubrir el contenedor');
  assert.match(hero[0], /background-position:\s*center/, 'la imagen del hero debe estar centrada');

  const login = layout.match(/\.sj-auth__marca::before\s*\{[\s\S]*?\}/);
  assert.ok(login, 'layout.css debe definir .sj-auth__marca::before');
  assert.match(login[0], /url\('\/img\/fondo\.jpg'\)/, 'el panel izquierdo del login debe usar /img/fondo.jpg');
  assert.match(login[0], /linear-gradient\(\s*135deg/, 'el login debe usar el overlay a 135deg');
  assert.match(login[0], /rgba\(20,\s*24,\s*33,\s*0\.88\)/, 'el login debe partir del grafito 0.88');
});

test('T14.4 El hero es una tarjeta oscura compacta y el login respeta sus medidas', () => {
  const layout = readPublic('css/layout.css');

  const hero = layout.match(/\.sj-hero\s*\{[\s\S]*?\}/);
  assert.ok(hero);
  assert.match(hero[0], /min-height:\s*136px/);
  assert.match(hero[0], /border-radius:\s*14px/);
  assert.match(hero[0], /padding:\s*24px\s+28px/);
  assert.match(hero[0], /color:\s*#f8fafc/i);

  const tarjeta = layout.match(/\.sj-auth__tarjeta\s*\{[\s\S]*?\}/);
  assert.ok(tarjeta);
  assert.match(tarjeta[0], /max-width:\s*420px/);
  assert.match(tarjeta[0], /background:\s*#ffffff/i);

  const logo = layout.match(/\.sj-auth__marca img\.sj-auth__logo\s*\{[\s\S]*?\}/);
  assert.ok(logo);
  assert.match(logo[0], /max-width:\s*140px/);
  assert.match(logo[0], /height:\s*auto/);

  const input = layout.match(/\.sj-campo__control input\s*\{[\s\S]*?\}/);
  assert.ok(input);
  assert.match(input[0], /border:\s*1px solid #e2e8f0/i);

  const foco = layout.match(/\.sj-campo__control input:focus\s*\{[\s\S]*?\}/);
  assert.ok(foco);
  assert.match(foco[0], /border-color:\s*#b8924a/i);

  const boton = layout.match(/\.sj-auth__enviar\s*\{[\s\S]*?\}/);
  assert.ok(boton);
  assert.match(boton[0], /background:\s*#1e293b/i);
  assert.match(boton[0], /color:\s*#ffffff/i);

  const botonHover = layout.match(/\.sj-auth__enviar:hover\s*\{[\s\S]*?\}/);
  assert.ok(botonHover);
  assert.match(botonHover[0], /background:\s*#0f172a/i);
});

test('T14.5 El atajo Ctrl K y el pie del sidebar no se rompen', () => {
  const layout = readPublic('css/layout.css');

  const busqueda = layout.match(/\.sj-busqueda-global\s*\{[\s\S]*?\}/);
  assert.ok(busqueda);
  assert.match(busqueda[0], /display:\s*inline-flex/);
  assert.match(busqueda[0], /flex-direction:\s*row/);
  assert.match(busqueda[0], /white-space:\s*nowrap/);

  const atajo = layout.match(/\.sj-busqueda-global kbd\s*\{[\s\S]*?\}/);
  assert.ok(atajo);
  assert.match(atajo[0], /white-space:\s*nowrap/);
  assert.match(atajo[0], /display:\s*inline-flex/);

  const pie = layout.match(/\.barra-lateral \.usuario-actual\s*\{[\s\S]*?\}/);
  assert.ok(pie);
  assert.match(pie[0], /background:\s*transparent\s*!important/);

  const tarjetaUsuario = layout.match(/\.barra-lateral \.usuario-actual \.user-card\s*\{[\s\S]*?\}/);
  assert.ok(tarjetaUsuario);
  assert.match(tarjetaUsuario[0], /background:\s*transparent\s*!important/);

  const items = layout.match(/\.barra-lateral \.usuario-actual \.sj-sidebar-config,[\s\S]*?\}/);
  assert.ok(items, 'debe existir la regla de los ítems del pie del sidebar');
  assert.match(items[0], /rgba\(255,\s*255,\s*255,\s*0\.06\)/);
  assert.match(items[0], /color:\s*#e2e8f0/i);
  assert.match(items[0], /border:\s*1px solid rgba\(255,\s*255,\s*255,\s*0\.1\)/);
});

test('T14.6 Ningún SVG puede expandirse: tamaño fijo en CSS y en el DOM generado', () => {
  const layout = readPublic('css/layout.css');
  assert.match(layout, /svg\s*\{\s*max-width:\s*100%;?\s*\}/, 'debe existir el límite global de SVG');
  assert.match(
    layout,
    /\.sidebar svg,[\s\S]*?\.sj-hero svg,[\s\S]*?button svg\s*\{[\s\S]*?max-width:\s*48px/,
    'el chrome (sidebar/topbar/hero/botones) debe acotar sus SVG'
  );
  assert.match(
    layout,
    /\.barra-lateral svg,[\s\S]*?width:\s*18px;[\s\S]*?height:\s*18px;/,
    'los SVG del shell deben medir 18px'
  );

  const api = readPublic('js/api.js');
  assert.match(api, /function iconoSvg\(clave, tamano\)/, 'iconoSvg debe aceptar un tamaño');
  assert.match(api, /<svg width="\$\{medida\}" height="\$\{medida\}"/, 'iconoSvg debe emitir width/height explícitos');

  const shell = readPublic('js/layoutShell.js');
  assert.match(shell, /svg\.setAttribute\('width'/, 'layoutShell debe fijar width en cada SVG');
  assert.match(shell, /svg\.setAttribute\('height'/, 'layoutShell debe fijar height en cada SVG');

  const archivos = fs.readdirSync(publicDir).filter((nombre) => nombre.endsWith('.html'));
  for (const archivo of archivos) {
    const $ = cheerio.load(readPublic(archivo));
    $('svg').each((_, svg) => {
      const etiqueta = $(svg).toString().slice(0, 120);
      assert.ok($(svg).attr('width'), `${archivo}: SVG sin width → ${etiqueta}`);
      assert.ok($(svg).attr('height'), `${archivo}: SVG sin height → ${etiqueta}`);
    });
  }
});

test('T14.7 Las hojas heredadas se cargan antes del sistema de diseño', () => {
  const archivos = fs.readdirSync(publicDir).filter((nombre) => nombre.endsWith('.html'));

  for (const archivo of archivos) {
    const $ = cheerio.load(readPublic(archivo));
    const orden = [];
    $('link[rel="stylesheet"]').each((_, link) => {
      orden.push(String($(link).attr('href') || ''));
    });

    const indice = (href) => orden.indexOf(href);
    if (indice('/css/tokens.css') === -1) continue;

    const tokens = indice('/css/tokens.css');
    const layout = indice('/css/layout.css');
    const components = indice('/css/components.css');
    const estilos = indice('/css/styles.css');
    const ui = indice('/css/sysjuridico-ui.css');

    assert.ok(estilos === -1 || estilos < tokens, `${archivo}: styles.css debe cargarse antes de tokens.css`);
    assert.ok(ui === -1 || ui < tokens, `${archivo}: sysjuridico-ui.css debe cargarse antes de tokens.css`);
    assert.ok(layout === -1 || tokens < layout, `${archivo}: tokens.css debe cargarse antes de layout.css`);
    assert.ok(components === -1 || layout < components, `${archivo}: layout.css debe cargarse antes de components.css`);
  }
});

test('T14.8 La tarjeta de tokens nunca imprime undefined', () => {
  const dashboard = readPublic('js/dashboard.js');
  assert.match(dashboard, /global\.tokensUsadosGlobal/, 'debe leer el campo real tokensUsadosGlobal');
  assert.match(dashboard, /global\.limiteGlobalTokens/, 'debe leer el campo real limiteGlobalTokens');
  assert.match(dashboard, /global\.porcentajeGlobal/, 'debe leer el campo real porcentajeGlobal');
  assert.match(dashboard, /Number\.isFinite/, 'debe proteger los valores no numéricos');
});

test('T14.9 El Service Worker purga la caché anterior y precachea los recursos visuales', () => {
  const sw = readPublic('sw.js');
  const version = Number((sw.match(/sysjuridico-shell-v(\d+)/) || [])[1]);
  assert.ok(version >= 6, `el SW debe estar al menos en v6 (actual: v${version})`);
  assert.match(sw, /'\/img\/fondo\.jpg'/, 'el SW debe precachear /img/fondo.jpg');
  assert.match(sw, /'\/css\/layout\.css'/, 'el SW debe precachear /css/layout.css');
  assert.match(sw, /'\/css\/components\.css'/, 'el SW debe precachear /css/components.css');
});

test('T14.10 login.html acota el logo y declara el tamaño de su SVG', () => {
  const $ = cheerio.load(readPublic('login.html'));
  const logo = $('img.sj-auth__logo');
  assert.equal(logo.length, 1, 'login.html debe tener el logo del estudio');
  assert.equal($('.sj-auth__logo-caja').length, 1, 'el logo debe vivir dentro de un contenedor limpio');
  assert.ok(logo.attr('width'), 'el logo debe declarar width');
  assert.ok(logo.attr('height'), 'el logo debe declarar height');
  assert.equal(logo.attr('src'), '/img/logo.jpg');
  assert.equal($('main.sj-auth').length, 1, 'el login debe usar el layout dividido .sj-auth');
});
