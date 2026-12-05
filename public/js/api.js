// Cliente API compartido: maneja token JWT, sesión y helpers comunes a todas las páginas.
const API_BASE = '/api';
const ACCIONES_DELEGADAS_PERMITIDAS = new Set([
  'alternarActivo',
  'alternarSidebar',
  'abrirCobro',
  'abrirModalCSJ',
  'abrirModalCompartir',
  'abrirModalEditar',
  'abrirModalGestionPDF',
  'aprobarDocAuto',
  'cerrarSesion',
  'copiarTextoRespuesta',
  'descargarDocumentoExpediente',
  'descargarDocumentoExpedienteDirecto',
  'editarArchivo',
  'editarCliente',
  'editarCredito',
  'editarRequisito',
  'eliminarArchivo',
  'eliminarCliente',
  'eliminarCredito',
  'eliminarDoc',
  'eliminarDocumentoExpediente',
  'eliminarExpediente',
  'eliminarPDFModal',
  'eliminarRequisito',
  'eliminarUsuario',
  'enviarRespuestaAlEditor',
  'ejecutarRevocarComparticion',
  'guardarRespuestaEnCronologia',
  'imprimirTicketCuota',
  'insertarJurisprudenciaCSJ',
  'irPaso',
  'quitarArchivoAdjunto',
  'reimprimirTicketCredito',
  'restaurarVersion',
  'seleccionarClienteCRM',
  'seleccionarExpedienteBusqueda',
  'seleccionarMencionExpediente',
  'verDetalleExpediente',
  'verDocumento',
  'verEvento',
  'consultarIAExterna',
  'alternarTema',
]);
const ARGUMENTO_ELEMENTO_DELEGADO = Object.freeze({ elementoDelegado: true });

function atributosAccionDelegada(nombre, ...argumentos) {
  if (!ACCIONES_DELEGADAS_PERMITIDAS.has(nombre)) {
    throw new Error(`Acción delegada no permitida: ${nombre}`);
  }
  const serializados = argumentos.map((argumento) =>
    argumento === ARGUMENTO_ELEMENTO_DELEGADO ? { elementoDelegado: true } : argumento
  );
  return `data-action="${nombre}" data-action-args="${encodeURIComponent(JSON.stringify(serializados))}"`;
}

function elementoAccionDelegada() {
  return ARGUMENTO_ELEMENTO_DELEGADO;
}

window.atributosAccionDelegada = atributosAccionDelegada;
window.elementoAccionDelegada = elementoAccionDelegada;

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
  if (!target) return;

  const nombre = target.dataset.action;
  if (!ACCIONES_DELEGADAS_PERMITIDAS.has(nombre)) {
    console.error(`[Acciones delegadas] Acción no permitida: ${nombre}`);
    return;
  }

  let argumentos;
  try {
    argumentos = JSON.parse(decodeURIComponent(target.dataset.actionArgs || '%5B%5D'));
  } catch (error) {
    console.error(`[Acciones delegadas] Argumentos inválidos para ${nombre}:`, error);
    return;
  }

  const manejador = window[nombre];
  if (typeof manejador !== 'function') {
    console.error(`[Acciones delegadas] Manejador no disponible: ${nombre}`);
    return;
  }

  manejador(
    ...argumentos.map((argumento) =>
      argumento &&
      typeof argumento === 'object' &&
      argumento.elementoDelegado === true &&
      Object.keys(argumento).length === 1
        ? target
        : argumento
    )
  );
});

document.addEventListener(
  'error',
  (event) => {
    const imagen = event.target;
    if (!(imagen instanceof HTMLImageElement)) return;
    const alternativa = imagen.dataset.fallbackSrc;
    if (!alternativa || imagen.dataset.fallbackAttempted) return;
    imagen.dataset.fallbackAttempted = 'true';
    imagen.src = alternativa;
  },
  true
);

function obtenerSesion() {
  const token = localStorage.getItem('token');
  const usuario = JSON.parse(localStorage.getItem('usuario') || 'null');
  return { token, usuario };
}

function requerirSesion() {
  const { token, usuario } = obtenerSesion();
  if (!token || !usuario) {
    window.location.href = '/login.html';
    throw new Error('Sesión no encontrada');
  }
  return { token, usuario };
}

function esAdministrador() {
  const { usuario } = obtenerSesion();
  return !!(usuario && usuario.rol === 'admin');
}

// Oculta los elementos marcados con [data-admin] cuando el usuario no es admin.
function ocultarAccionesAdmin() {
  const admin = esAdministrador();
  document.querySelectorAll('[data-admin]').forEach((el) => {
    el.style.display = admin ? '' : 'none';
  });
  return admin;
}

function cerrarSesion() {
  localStorage.removeItem('token');
  localStorage.removeItem('usuario');
  window.location.href = '/login.html';
}

// Registro de Service Worker para soporte PWA (con aviso de nueva versión)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registro) => {
        // Si ya hay una versión nueva esperando, se activa de inmediato.
        if (registro.waiting) registro.waiting.postMessage({ type: 'SKIP_WAITING' });

        registro.addEventListener('updatefound', () => {
          const instalando = registro.installing;
          if (!instalando) return;
          instalando.addEventListener('statechange', () => {
            if (instalando.state !== 'installed' || !navigator.serviceWorker.controller) return;
            instalando.postMessage({ type: 'SKIP_WAITING' });
            mostrarToast('Nueva versión de SysJurídico disponible. Recargá para actualizar.', {
              tipo: 'aviso',
              duracion: 8000,
            });
          });
        });
      })
      .catch((err) => {
        console.warn('[SW] Error al registrar service worker:', err);
      });
  });
}

async function apiFetch(ruta, { method = 'GET', body } = {}) {
  const { token } = obtenerSesion();
  const urlFinal = ruta.startsWith('/api') ? ruta : `${API_BASE}${ruta.startsWith('/') ? ruta : '/' + ruta}`;
  const respuesta = await fetch(urlFinal, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const json = await respuesta.json().catch(() => ({}));
  if (respuesta.status === 401) {
    cerrarSesion();
    throw new Error('Sesión expirada');
  }
  if (!respuesta.ok) {
    throw new Error(json.message || 'Error en la solicitud.');
  }
  return json.data !== undefined ? json.data : json;
}

function formatoGs(numero) {
  return new Intl.NumberFormat('es-PY').format(Math.round(numero || 0)) + ' Gs.';
}

function formatoFecha(fecha) {
  if (!fecha) return '';
  return new Date(fecha).toLocaleDateString('es-PY');
}

// ============================================================
// TEMA VISUAL — Claro institucional (predeterminado) / Oscuro (opt-in)
// El modo oscuro es una preferencia explícita y persistente del usuario; no se
// activa por prefers-color-scheme para preservar la identidad blanca
// institucional en equipos compartidos de estudio jurídico.
// ============================================================
const TEMA_CLAVE_ALMACENAMIENTO = 'sysjuridico_theme';
const TEMAS_VALIDOS = new Set(['light', 'dark']);
const COLORES_BARRA_ESTADO = { light: '#FFFFFF', dark: '#0F1A2B' };

function leerTemaGuardado() {
  try {
    const guardado = localStorage.getItem(TEMA_CLAVE_ALMACENAMIENTO);
    return TEMAS_VALIDOS.has(guardado) ? guardado : null;
  } catch {
    return null;
  }
}

function obtenerTemaActual() {
  const atributo = document.documentElement.getAttribute
    ? document.documentElement.getAttribute('data-theme')
    : null;
  if (TEMAS_VALIDOS.has(atributo)) return atributo;
  return leerTemaGuardado() || 'light';
}

function sincronizarBarraEstado(tema) {
  const meta = document.querySelector ? document.querySelector('meta[name="theme-color"]') : null;
  const color = COLORES_BARRA_ESTADO[tema];
  if (meta && color) meta.setAttribute('content', color);
}

function pintarBotonTema(boton, tema) {
  if (!boton) return;
  const oscuro = tema === 'dark';
  boton.textContent = oscuro ? '☀️ Modo claro' : '🌙 Modo oscuro';
  boton.setAttribute('aria-pressed', String(oscuro));
  boton.setAttribute(
    'title',
    oscuro ? 'Cambiar al tema claro institucional' : 'Cambiar al tema oscuro'
  );
}

function actualizarBotonesTema() {
  if (!document.querySelectorAll) return;
  const tema = obtenerTemaActual();
  document.querySelectorAll('[data-tema-toggle]').forEach((boton) => pintarBotonTema(boton, tema));
}

function aplicarTema(tema, { persistir = false } = {}) {
  const temaFinal = TEMAS_VALIDOS.has(tema) ? tema : 'light';
  document.documentElement.setAttribute('data-theme', temaFinal);
  document.documentElement.classList.remove('dark');
  if (persistir) {
    try {
      localStorage.setItem(TEMA_CLAVE_ALMACENAMIENTO, temaFinal);
    } catch {
      // Almacenamiento no disponible (navegación privada): el tema dura la sesión.
    }
  }
  sincronizarBarraEstado(temaFinal);
  actualizarBotonesTema();
  return temaFinal;
}

function alternarTema() {
  const siguiente = obtenerTemaActual() === 'dark' ? 'light' : 'dark';
  aplicarTema(siguiente, { persistir: true });
  mostrarToast(
    siguiente === 'dark' ? 'Modo oscuro activado' : 'Modo claro institucional activado',
    { tipo: 'info', duracion: 2400 }
  );
  return siguiente;
}

// Aplica el tema guardado antes del primer pintado para evitar parpadeos.
(function inicializarTema() {
  const tema = leerTemaGuardado() || 'light';
  document.documentElement.setAttribute('data-theme', tema);
  document.documentElement.classList.remove('dark');
  sincronizarBarraEstado(tema);
})();

// ============================================================
// NOTIFICACIONES NO BLOQUEANTES (toasts) — alternativa accesible a alert()
// ============================================================
const TOAST_DURACION_MS = 4200;
const TOAST_ICONOS = { info: 'ℹ️', exito: '✅', error: '⚠️', aviso: '🔔' };

function obtenerRegionToasts() {
  if (!document.body) return null;
  let region = document.getElementById('regionToasts');
  if (!region) {
    region = document.createElement('div');
    region.id = 'regionToasts';
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'false');
    document.body.appendChild(region);
  }
  return region;
}

function cerrarToast(toast) {
  if (!toast) return;
  if (toast.classList) toast.classList.add('toast--saliendo');
  setTimeout(() => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  }, 220);
}

// Deduce la severidad cuando el llamador no la especifica (compatibilidad con
// los antiguos alert(mensaje) del frontend heredado).
function inferirTipoToast(texto) {
  if (/^(error|no se pudo|no se pudieron|no se puede|falló|fallo|no está disponible)/i.test(texto)) {
    return 'error';
  }
  if (/^(por favor|ingres[áa]|seleccion[áa]|complete|indic[áa]|permite|habilit[áa])/i.test(texto)) {
    return 'aviso';
  }
  return 'info';
}

function mostrarToast(mensaje, { tipo = null, duracion = TOAST_DURACION_MS } = {}) {
  const texto = String(mensaje || '').trim();
  if (!texto) return null;

  const region = obtenerRegionToasts();
  if (!region) {
    console.info(`[SysJurídico] ${texto}`);
    return null;
  }

  const tipoFinal = tipo && TOAST_ICONOS[tipo] ? tipo : inferirTipoToast(texto);
  const toast = document.createElement('div');
  toast.className = `toast toast--${tipoFinal}`;
  toast.setAttribute('role', tipoFinal === 'error' ? 'alert' : 'status');

  const icono = document.createElement('span');
  icono.className = 'toast__icono';
  icono.setAttribute('aria-hidden', 'true');
  icono.textContent = TOAST_ICONOS[tipoFinal];

  const cuerpo = document.createElement('span');
  cuerpo.className = 'toast__texto';
  cuerpo.textContent = texto;

  const cerrar = document.createElement('button');
  cerrar.type = 'button';
  cerrar.className = 'toast__cerrar';
  cerrar.setAttribute('aria-label', 'Cerrar notificación');
  cerrar.textContent = '×';
  cerrar.addEventListener('click', () => cerrarToast(toast));

  toast.appendChild(icono);
  toast.appendChild(cuerpo);
  toast.appendChild(cerrar);
  region.appendChild(toast);

  if (duracion > 0) setTimeout(() => cerrarToast(toast), duracion);
  return toast;
}

window.mostrarToast = mostrarToast;
window.cerrarToast = cerrarToast;

// ============================================================
// ACCESIBILIDAD GLOBAL: enlace de salto al contenido principal
// ============================================================
function inyectarEnlaceSaltarContenido() {
  if (!document.body || document.getElementById('enlaceSaltarContenido')) return;

  const destino =
    document.querySelector('.contenido') ||
    document.querySelector('.app-main') ||
    document.querySelector('main');
  if (!destino) return;

  if (!destino.id) destino.id = 'contenidoPrincipal';
  destino.setAttribute('tabindex', '-1');

  const enlace = document.createElement('a');
  enlace.id = 'enlaceSaltarContenido';
  enlace.className = 'enlace-saltar-contenido';
  enlace.href = `#${destino.id}`;
  enlace.textContent = 'Saltar al contenido principal';
  document.body.insertBefore(enlace, document.body.firstChild);
}

// Iconografía de navegación: SVG local y uniforme (sin fuentes ni CDN).
// Cada trazo usa currentColor para heredar el estado activo/hover del enlace.
const ICONOS_NAV = {
  inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  expedientes: '<path d="M3 7a2 2 0 0 1 2-2h3.6l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  clientes: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0"/><path d="M16.5 11.2a2.6 2.6 0 1 0 0-5.2"/><path d="M17.8 20a5 5 0 0 0-2.3-4.2"/>',
  agenda: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M8 14h2M14 14h2M8 17.5h2"/>',
  creditos: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
  liquidacion: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8"/><path d="M8 11h2M12 11h2M16 11h.01M8 15h2M12 15h2M16 15h.01M8 18h6"/>',
  requisitos: '<path d="M9 4h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2z"/><path d="M9 4v2h6V4"/><path d="M8.5 12.5l1.8 1.8 3.4-3.6"/>',
  archivos: '<path d="M3 7.5 12 4l9 3.5-9 3.5z"/><path d="M3 12l9 3.5L21 12"/><path d="M3 16.5 12 20l9-3.5"/>',
  editor: '<path d="M15.5 3.5 20 8l-9.5 9.5-4.5 1 1-4.5z"/><path d="M13 6l4.5 4.5"/>',
  lexpy: '<path d="M12 3v3M12 18v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M3 12h3M18 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/><circle cx="12" cy="12" r="3.4"/>',
  otelaxwisdom: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v18h4.5A2.5 2.5 0 0 0 20 18.5z"/>',
  usuarios: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};

function iconoSvg(clave) {
  const trazo = ICONOS_NAV[clave];
  if (!trazo) return '';
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${trazo}</svg>`;
}

// Construye la barra lateral de navegación según el rol del usuario (100% Blanco Institucional)
function renderBarraLateral(paginaActiva) {
  const { usuario } = obtenerSesion();
  if (!usuario) return;

  const grupos = [
    {
      titulo: 'Operaciones',
      enlaces: [
        { href: '/index.html', texto: 'Inicio / Asistente', id: 'resumen', icono: '🏠' },
        { href: '/expedientes.html', texto: 'Expedientes', id: 'expedientes', icono: '📁' },
        { href: '/clientes.html', texto: 'Clientes', id: 'clientes', icono: '👥' },
        { href: '/agenda.html', texto: 'Agenda & Plazos', id: 'agenda', icono: '📅' },
      ],
    },
    {
      titulo: 'Finanzas & Trámites',
      enlaces: [
        { href: '/creditos.html', texto: 'Créditos / Cobros', id: 'creditos', icono: '💰' },
        { href: '/liquidacion.html', texto: 'Liquidación MTESS', id: 'liquidacion', icono: '🧮' },
        { href: '/requisitos.html', texto: 'Requisitos & Trámites', id: 'requisitos', icono: '🧾' },
        { href: '/archivos.html', texto: 'Ubicación Archivos', id: 'archivos', icono: '🗂️' },
      ],
    },
    {
      titulo: 'Inteligencia & Red',
      enlaces: [
        { href: '/editor.html', texto: 'Editor Judicial', id: 'editor', icono: '📝' },
        { href: '/lexpy.html', texto: 'Techapyrã IA', id: 'lexpy', icono: '🤖' },
        { href: '/otelaxwisdom.html', texto: 'OtelaxWisdom', id: 'otelaxwisdom', icono: '📚' },
        ...(usuario.rol === 'admin' ? [{ href: '/usuarios.html', texto: 'Usuarios & Equipo', id: 'usuarios', icono: '⚙️' }] : []),
      ],
    },
  ];

  const contenedor = document.getElementById('barra-lateral');
  if (!contenedor) {
    inyectarBarraNavegacionMovil(paginaActiva, grupos, usuario);
    actualizarBotonesTema();
    return;
  }

  const iniciales = (usuario.nombre || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  contenedor.innerHTML = `
    <div class="logo-marca" style="display:flex; align-items:center; justify-content:space-between">
      <div style="display:flex; align-items:center; gap:10px; overflow:hidden">
        <img src="/img/logo.jpg" alt="Logo LIN GROUP & Asociados" data-fallback-src="/877114.jpg" />
        <div class="marca-nombre" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis">LIN GROUP<small>Asociados • SysJurídico</small></div>
      </div>
      <button ${atributosAccionDelegada('alternarSidebar')} title="Ocultar barra lateral" style="background:var(--bg-subtle); border:1px solid var(--borde); border-radius:6px; color:var(--texto-muted); width:28px; height:28px; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:0.8rem; flex-shrink:0">
        ◀
      </button>
    </div>
    <nav>
      ${grupos
        .map(
          (g) => `
        <div class="seccion-titulo">${g.titulo}</div>
        ${g.enlaces
          .map(
            (e) => `
          <a href="${e.href}" class="${e.id === paginaActiva ? 'activo' : ''}" ${e.id === paginaActiva ? 'aria-current="page"' : ''}>
            <span class="icono" aria-hidden="true">${iconoSvg(e.id) || e.icono}</span>
            <span>${e.texto}</span>
          </a>`
          )
          .join('')}
      `
        )
        .join('')}
    </nav>
    <div id="chipTokensSidebar" style="margin: 8px 12px; padding: 8px 10px; background: var(--bg-subtle); border: 1px solid var(--borde); border-radius: 8px; font-size: 0.72rem; color: var(--texto-secundario);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
        <span style="font-weight:700; color:var(--azul-accent); font-size:0.68rem; text-transform:uppercase;">Inferencia IA</span>
        <span id="badgeCuotaTokens" style="font-weight:600; color:var(--verde-texto); background:var(--verde-bg); padding:1px 6px; border-radius:10px;">Medido</span>
      </div>
      <div id="textoConsumoTokens" style="font-size:0.75rem; font-weight:600; color:var(--texto);">Cargando cuota...</div>
      <div style="width:100%; height:4px; background:var(--borde); border-radius:4px; margin-top:5px; overflow:hidden;">
        <div id="barraProgresoTokens" style="width:1%; height:100%; background:var(--azul-accent); border-radius:4px; transition:width 300ms ease;"></div>
      </div>
    </div>
    <div class="usuario-actual">
      <div class="user-card">
        <div class="user-avatar">${escapeHtml(iniciales)}</div>
        <div style="flex:1; overflow:hidden">
          <strong style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis">${escapeHtml(usuario.nombre)}</strong>
          <span style="font-size:0.75rem; color:var(--dorado); text-transform:uppercase; font-weight:700">${escapeHtml(usuario.rol)}</span>
        </div>
      </div>
      <button class="salir" ${atributosAccionDelegada('cerrarSesion')}>
        <span>🚪</span> Cerrar sesión
      </button>
      <button type="button" class="btn-tema" data-tema-toggle ${atributosAccionDelegada('alternarTema')}>
        🌙 Modo oscuro
      </button>
    </div>
    <div style="padding: 12px 14px 16px; font-size: 0.7rem; color: var(--texto-muted); text-align: center; border-top: 1px solid var(--borde); line-height: 1.4;">
      Todos los derechos reservados.<br>
      Hecho por <a href="https://zetti.grupooh.online" target="_blank" rel="noopener noreferrer" style="color: var(--azul-accent); font-weight: 700; text-decoration: none;">ZETTI DIGITAL PY</a>
    </div>
  `;

  inyectarWidgetLexpyFlotante(paginaActiva);
  inyectarPieDePaginaGlobal();
  inyectarBarraNavegacionMovil(paginaActiva, grupos, usuario);
  actualizarBotonesTema();
  cargarEstadoTokens();
}

const DOMICILIO_PROCESAL_INSTITUCIONAL = 'Edificio BIJ, Av. Camilo Recalde c/ Capitán Miranda, Microcentro, Ciudad del Este';

function alternarSidebar() {
  const colapsado = document.body.classList.toggle('sidebar-colapsado');
  localStorage.setItem('sysjuridico_sidebar_colapsado', colapsado ? 'true' : 'false');
  actualizarIconoHamburguesa();
}

function inicializarSidebarColapsable() {
  const guardado = localStorage.getItem('sysjuridico_sidebar_colapsado');
  if (guardado === 'true') {
    document.body.classList.add('sidebar-colapsado');
  } else {
    document.body.classList.remove('sidebar-colapsado');
  }
  actualizarIconoHamburguesa();
}

function actualizarIconoHamburguesa() {
  const btn = document.getElementById('btnHamburguesaGlobal');
  if (btn) {
    const colapsado = document.body.classList.contains('sidebar-colapsado');
    btn.innerHTML = '☰';
    btn.title = colapsado ? 'Expandir barra lateral' : 'Colapsar barra lateral (100% pantalla)';
  }
}

// Modal Bloqueante: Identidad Forense Obligatoria
function verificarPerfilForenseObligatorio() {
  if (window.location.pathname.endsWith('login.html')) return;
  const { usuario } = obtenerSesion();
  if (!usuario) return;

  const nombreCompleto = usuario.nombreCompleto || usuario.nombre || '';
  const matriculaCSJ = usuario.matriculaCSJ || '';
  const cedula = usuario.cedula || '';

  const perfilCompleto = Boolean(nombreCompleto.trim() && matriculaCSJ.trim() && cedula.trim());
  if (perfilCompleto) return;

  mostrarModalPerfilForense(usuario);
}

function mostrarModalPerfilForense(usuario) {
  if (document.getElementById('modalPerfilForenseBloqueante')) return;

  const modal = document.createElement('div');
  modal.id = 'modalPerfilForenseBloqueante';
  modal.className = 'modal-forense-overlay';
  modal.innerHTML = `
    <div class="modal-forense-card">
      <div class="modal-forense-header">
        <div style="font-size: 2rem; margin-bottom: 8px;">⚖️</div>
        <h2>Identidad Forense Obligatoria</h2>
        <p>Conforme a la normativa procesal paraguaya, SysJurídico requiere tu identificación profesional completa para la confección y validez de escritos judiciales.</p>
      </div>
      <form id="formPerfilForense" class="modal-forense-form">
        <div class="campo-grupo">
          <label>Nombre y Apellido Completo *</label>
          <input type="text" id="inpPerfilNombre" required placeholder="Ej: Abg. Giuliano Catella" value="${escapeHtml(usuario.nombreCompleto || usuario.nombre || '')}">
        </div>
        <div class="campo-grid-2">
          <div class="campo-grupo">
            <label>N° Matrícula C.S.J. *</label>
            <input type="text" id="inpPerfilMatricula" required placeholder="Ej: 45892" value="${escapeHtml(usuario.matriculaCSJ || '')}">
          </div>
          <div class="campo-grupo">
            <label>Cédula de Identidad *</label>
            <input type="text" id="inpPerfilCedula" required placeholder="Ej: 4.892.103" value="${escapeHtml(usuario.cedula || '')}">
          </div>
        </div>
        <div class="campo-info-fijo">
          <span>📍 Domicilio Procesal Fijo Institucional:</span>
          <strong>${DOMICILIO_PROCESAL_INSTITUCIONAL}</strong>
        </div>
        <div id="errorPerfilForense" class="error-msg" style="display:none; color: var(--rojo); font-size: 0.85rem; margin-bottom: 12px;"></div>
        <button type="submit" class="boton btn-dorado w-full" id="btnGuardarPerfilForense">
          <span>✓</span> Habilitar y Acceder al Sistema
        </button>
      </form>
    </div>
  `;

  document.body.appendChild(modal);

  const form = document.getElementById('formPerfilForense');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btnGuardarPerfilForense');
    const errDiv = document.getElementById('errorPerfilForense');
    errDiv.style.display = 'none';

    const nombreCompleto = document.getElementById('inpPerfilNombre').value.trim();
    const matriculaCSJ = document.getElementById('inpPerfilMatricula').value.trim();
    const cedula = document.getElementById('inpPerfilCedula').value.trim();

    if (!nombreCompleto || !matriculaCSJ || !cedula) {
      errDiv.textContent = 'Todos los campos marcados con (*) son obligatorios.';
      errDiv.style.display = 'block';
      return;
    }

    try {
      btn.disabled = true;
      btn.innerHTML = '<span>⏳</span> Validando y registrando...';

      const res = await apiFetch('/auth/perfil-forense', {
        method: 'PUT',
        body: { nombreCompleto, matriculaCSJ, cedula },
      });

      // Actualizar localStorage
      const { usuario: uActual } = obtenerSesion();
      const uNuevo = { ...uActual, ...res.usuario, perfilForenseCompleto: true };
      localStorage.setItem('usuario', JSON.stringify(uNuevo));

      modal.remove();
      window.location.reload();
    } catch (err) {
      btn.disabled = false;
      btn.innerHTML = '<span>✓</span> Habilitar y Acceder al Sistema';
      errDiv.textContent = err.message || 'Error al guardar perfil forense.';
      errDiv.style.display = 'block';
    }
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Inyecta el botón hamburguesa global en la barra o pantalla
function inyectarBotonHamburguesa() {
  if (window.location.pathname.includes('editor.html')) return;
  if (!document.getElementById('barra-lateral')) return;
  if (document.getElementById('btnHamburguesaGlobal')) return;
  const btn = document.createElement('button');
  btn.id = 'btnHamburguesaGlobal';
  btn.className = 'btn-hamburguesa-flotante';
  btn.title = 'Colapsar/Expandir barra lateral';
  btn.innerHTML = '☰';
  btn.addEventListener('click', alternarSidebar);
  document.body.appendChild(btn);
  inicializarSidebarColapsable();
}

// Inyecta el botón de acceso rápido de Techapyrã si no estamos en la página del chat
function inyectarWidgetLexpyFlotante(paginaActiva) {
  if (paginaActiva === 'lexpy') return;
  if (document.getElementById('btnWidgetLexpy')) return;

  const btn = document.createElement('a');
  btn.id = 'btnWidgetLexpy';
  btn.href = '/lexpy.html';
  btn.className = 'widget-lexpy-btn';
  btn.title = 'Consultar a Techapyrã IA';
  btn.innerHTML = '🤖';
  document.body.appendChild(btn);
}

// Inyecta pie de página institucional de ZETTI DIGITAL PY al final de las vistas
function inyectarPieDePaginaGlobal() {
  if (document.getElementById('piePaginaZetti') || document.getElementById('piePaginaOtelax')) return;
  const target = document.querySelector('.contenido') || document.querySelector('.app-main') || document.querySelector('main');
  if (!target) return;

  const footer = document.createElement('footer');
  footer.id = 'piePaginaZetti';
  footer.className = 'pie-pagina-sistema';
  footer.innerHTML = `
    <div>© ${new Date().getFullYear()} SysJurídico &bull; Todos los derechos reservados.</div>
    <div style="margin-top: 4px; display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap;">
      <span>Sistema hecho por</span>
      <a href="https://zetti.grupooh.online" target="_blank" rel="noopener noreferrer" style="font-weight: 700; color: var(--azul-accent);">ZETTI DIGITAL PY</a>
    </div>
  `;
  target.appendChild(footer);
}

// Inyecta la barra inferior y menú drawer para dispositivos móviles (< 768px)
function inyectarBarraNavegacionMovil(paginaActiva, grupos, usuario) {
  if (document.getElementById('bottomNavBar')) return;

  const nav = document.createElement('nav');
  nav.className = 'bottom-nav-bar';
  nav.id = 'bottomNavBar';
  nav.setAttribute('aria-label', 'Navegación principal');
  nav.innerHTML = `
    <a href="/index.html" class="bottom-nav-item ${paginaActiva === 'resumen' ? 'activo' : ''}" aria-label="Inicio" ${paginaActiva === 'resumen' ? 'aria-current="page"' : ''}>
      <span class="nav-icon">🏠</span>
      <span class="nav-label">Inicio</span>
    </a>
    <a href="/lexpy.html" class="bottom-nav-item ${paginaActiva === 'lexpy' ? 'activo' : ''}" aria-label="Chat IA" ${paginaActiva === 'lexpy' ? 'aria-current="page"' : ''}>
      <span class="nav-icon">🤖</span>
      <span class="nav-label">Chat IA</span>
    </a>
    <a href="/editor.html" class="bottom-nav-item ${paginaActiva === 'editor' ? 'activo' : ''}" aria-label="Editor" ${paginaActiva === 'editor' ? 'aria-current="page"' : ''}>
      <span class="nav-icon">📝</span>
      <span class="nav-label">Editor</span>
    </a>
    <a href="/expedientes.html" class="bottom-nav-item ${paginaActiva === 'expedientes' ? 'activo' : ''}" aria-label="Expedientes" ${paginaActiva === 'expedientes' ? 'aria-current="page"' : ''}>
      <span class="nav-icon">📁</span>
      <span class="nav-label">Expedientes</span>
    </a>
    <button type="button" class="bottom-nav-item ${['resumen', 'lexpy', 'editor', 'expedientes'].includes(paginaActiva) ? '' : 'activo'}" id="btnMenuDrawerMovil" aria-haspopup="dialog" aria-controls="drawerMovilOverlay" aria-expanded="false">
      <span class="nav-icon" aria-hidden="true">☰</span>
      <span class="nav-label">Más</span>
    </button>
  `;
  document.body.appendChild(nav);

  // Inyectar Drawer Móvil (Off-Canvas Sheet)
  if (!document.getElementById('drawerMovilOverlay')) {
    const drawer = document.createElement('div');
    drawer.className = 'drawer-movil-overlay';
    drawer.id = 'drawerMovilOverlay';
    drawer.setAttribute('aria-hidden', 'true');
    drawer.inert = true;

    const todosEnlaces = [];
    grupos.forEach((g) => {
      g.enlaces.forEach((e) => {
        if (!['resumen', 'expedientes', 'lexpy', 'editor'].includes(e.id)) {
          todosEnlaces.push(e);
        }
      });
    });

    drawer.innerHTML = `
      <section class="drawer-movil-sheet" role="dialog" aria-modal="true" aria-labelledby="drawerMovilTitulo" tabindex="-1">
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--borde); padding-bottom:12px; margin-bottom:12px;">
          <div style="display:flex; align-items:center; gap:10px;">
            <div class="user-avatar" style="width:36px; height:36px; font-size:0.9rem;">${escapeHtml((usuario.nombre || 'U').slice(0, 2).toUpperCase())}</div>
            <div>
              <strong id="drawerMovilTitulo" style="display:block; font-size:0.95rem; color:var(--texto);">Más opciones</strong>
              <strong style="display:block; font-size:0.9rem; color:var(--texto);">${escapeHtml(usuario.nombre)}</strong>
              <small style="color:var(--dorado); font-weight:700; text-transform:uppercase;">${escapeHtml(usuario.rol)}</small>
            </div>
          </div>
          <button type="button" class="btn-cerrar-drawer-movil" aria-label="Cerrar menú" style="background:var(--bg-subtle); border:1px solid var(--borde); border-radius:50%; width:44px; height:44px; font-size:1.1rem; cursor:pointer; color:var(--texto-muted);">&times;</button>
        </div>

        <div style="margin-bottom:12px; padding:10px 12px; background:var(--bg-subtle); border:1px solid var(--borde); border-radius:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-weight:700; color:var(--azul-accent); font-size:0.75rem;">USO DE INFERENCIA IA</span>
            <span id="drawerBadgeTokens" style="font-weight:600; font-size:0.7rem; color:var(--verde-texto); background:var(--verde-bg); padding:2px 8px; border-radius:10px;">Medido</span>
          </div>
          <div id="drawerTextoTokens" style="font-size:0.8rem; font-weight:600; color:var(--texto);">Cargando cuota...</div>
          <div style="width:100%; height:5px; background:var(--borde); border-radius:4px; margin-top:6px; overflow:hidden;">
            <div id="drawerBarraTokens" style="width:1%; height:100%; background:var(--azul-accent); border-radius:4px;"></div>
          </div>
        </div>

        <div class="drawer-grid">
          ${todosEnlaces
            .map(
              (e) => `
            <a href="${e.href}" class="drawer-link ${e.id === paginaActiva ? 'activo' : ''}" ${e.id === paginaActiva ? 'aria-current="page"' : ''}>
              <span class="drawer-icono" aria-hidden="true">${iconoSvg(e.id) || e.icono}</span>
              <span>${e.texto}</span>
            </a>`
            )
            .join('')}
        </div>

        <button type="button" class="btn-tema btn-tema--drawer" data-tema-toggle ${atributosAccionDelegada('alternarTema')}>
          🌙 Modo oscuro
        </button>

        <button type="button" class="btn-cerrar-sesion-movil boton w-full" style="background:var(--rojo-bg); color:var(--rojo-texto); border:1px solid var(--borde); font-weight:600; padding:10px; border-radius:10px; margin-top:8px; min-height:44px;">
          🚪 Cerrar sesión
        </button>
      </section>
    `;
    document.body.appendChild(drawer);

    drawer.addEventListener('click', (event) => {
      if (event.target === drawer) alternarDrawerMenuMovil(false);
    });
    drawer.querySelector('.btn-cerrar-drawer-movil').addEventListener('click', () => alternarDrawerMenuMovil(false));
    drawer.querySelector('.btn-cerrar-sesion-movil').addEventListener('click', cerrarSesion);
    drawer.querySelectorAll('.drawer-link').forEach((link) => {
      link.addEventListener('click', () => alternarDrawerMenuMovil(false));
    });
    drawer.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        alternarDrawerMenuMovil(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusables = [...drawer.querySelectorAll('a[href], button:not([disabled])')];
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  document.getElementById('btnMenuDrawerMovil').addEventListener('click', () => alternarDrawerMenuMovil());
}

function alternarDrawerMenuMovil(forceOpen) {
  const drawer = document.getElementById('drawerMovilOverlay');
  if (!drawer) return;

  const isOpen = typeof forceOpen === 'boolean' ? forceOpen : !drawer.classList.contains('abierto');
  const trigger = document.getElementById('btnMenuDrawerMovil');
  drawer.classList.toggle('abierto', isOpen);
  drawer.setAttribute('aria-hidden', String(!isOpen));
  drawer.inert = !isOpen;
  document.body.classList.toggle('drawer-movil-abierto', isOpen);
  if (trigger) trigger.setAttribute('aria-expanded', String(isOpen));

  if (isOpen) {
    drawer.querySelector('.btn-cerrar-drawer-movil')?.focus();
  } else {
    trigger?.focus();
  }
}

// Carga asíncrona del estado de cuota y consumo de tokens
async function cargarEstadoTokens() {
  try {
    const estado = await apiFetch('/tokens/estado');
    if (!estado) return;

    const { global, personal } = estado;
    const tokensUsados = personal?.tokensUsadosMes ?? global?.tokensUsados ?? 0;
    const limiteTokens = personal?.limiteTokensMensual ?? global?.limiteTokens ?? 1;
    const porcentaje = Math.min(100, personal?.porcentaje ?? global?.porcentaje ?? 0);

    const formatNum = (num) => {
      if (num >= 1000000000) return (num / 1000000000).toFixed(1) + 'B';
      if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
      if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
      return String(num);
    };

    const texto = `${formatNum(tokensUsados)} / ${formatNum(limiteTokens)} (${porcentaje}%)`;

    // Sidebar Desktop
    const txtEl = document.getElementById('textoConsumoTokens');
    const barEl = document.getElementById('barraProgresoTokens');
    const badgeEl = document.getElementById('badgeCuotaTokens');

    if (txtEl) txtEl.textContent = texto;
    if (barEl) {
      barEl.style.width = `${Math.max(2, porcentaje)}%`;
      if (porcentaje >= 98) barEl.style.background = 'var(--rojo)';
      else if (porcentaje >= 80) barEl.style.background = 'var(--amber)';
      else barEl.style.background = 'var(--azul-accent)';
    }
    if (badgeEl) {
      if (porcentaje >= 98) {
        badgeEl.textContent = 'Límite Crítico';
        badgeEl.style.background = 'var(--rojo-bg)';
        badgeEl.style.color = 'var(--rojo-texto)';
      } else if (porcentaje >= 80) {
        badgeEl.textContent = 'Alerta 80%';
        badgeEl.style.background = 'var(--amber-bg)';
        badgeEl.style.color = 'var(--amber-texto)';
      } else {
        badgeEl.textContent = 'Activo';
      }
    }

    // Drawer Mobile
    const drawerTxt = document.getElementById('drawerTextoTokens');
    const drawerBar = document.getElementById('drawerBarraTokens');
    const drawerBadge = document.getElementById('drawerBadgeTokens');

    if (drawerTxt) drawerTxt.textContent = texto;
    if (drawerBar) {
      drawerBar.style.width = `${Math.max(2, porcentaje)}%`;
      if (porcentaje >= 98) drawerBar.style.background = 'var(--rojo)';
      else if (porcentaje >= 80) drawerBar.style.background = 'var(--amber)';
      else drawerBar.style.background = 'var(--azul-accent)';
    }
    if (drawerBadge) {
      if (porcentaje >= 98) {
        drawerBadge.textContent = '98% Límite';
        drawerBadge.style.background = 'var(--rojo-bg)';
        drawerBadge.style.color = 'var(--rojo-texto)';
      } else if (porcentaje >= 80) {
        drawerBadge.textContent = 'Alerta 80%';
        drawerBadge.style.background = 'var(--amber-bg)';
        drawerBadge.style.color = 'var(--amber-texto)';
      }
    }
  } catch (err) {
    // Si no tiene permisos o hay fallo silencioso, no romper la UI
    console.debug('[Tokens] Estado de consumo no disponible:', err.message);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  inyectarBotonHamburguesa();
  inyectarEnlaceSaltarContenido();
  actualizarBotonesTema();
  sincronizarBarraEstado(obtenerTemaActual());
  setTimeout(() => {
    inyectarPieDePaginaGlobal();
    verificarPerfilForenseObligatorio();
  }, 100);
});
