// Shell corporativo compartido: topbar minimalista, paleta de comandos (Ctrl + K)
// e indicador compacto de estado CSJ.
//
// Se carga DESPUÉS de /js/api.js y reutiliza apiFetch(), mostrarToast() y
// atributosAccionDelegada() definidos allí. No modifica contratos de API: solo
// consume GET /api/expedientes, GET /api/clientes y GET /api/expedientes/csj/credenciales.
(function () {
  'use strict';

  if (window.sjLayoutShell) return;

  const PAGINAS = [
    { id: 'resumen', ruta: '/index.html', titulo: 'Inicio', miga: 'Centro operativo', grupo: 'Navegación' },
    { id: 'expedientes', ruta: '/expedientes.html', titulo: 'Expedientes', miga: 'Gestión procesal', grupo: 'Navegación' },
    { id: 'clientes', ruta: '/clientes.html', titulo: 'Clientes', miga: 'Directorio del estudio', grupo: 'Navegación' },
    { id: 'agenda', ruta: '/agenda.html', titulo: 'Agenda y plazos', miga: 'Calendario procesal', grupo: 'Navegación' },
    { id: 'archivos', ruta: '/archivos.html', titulo: 'Archivo y documentos', miga: 'Inventario físico', grupo: 'Navegación' },
    { id: 'editor', ruta: '/editor.html', titulo: 'Editor judicial', miga: 'Redacción de escritos', grupo: 'Navegación' },
    { id: 'lexpy', ruta: '/lexpy.html', titulo: 'Techapyrã IA', miga: 'Asistente jurídico', grupo: 'Navegación' },
    { id: 'otelaxwisdom', ruta: '/otelaxwisdom.html', titulo: 'OtelaxWisdom', miga: 'Base de conocimiento', grupo: 'Navegación' },
    { id: 'creditos', ruta: '/creditos.html', titulo: 'Créditos y cobros', miga: 'Gestión financiera', grupo: 'Herramientas' },
    { id: 'liquidacion', ruta: '/liquidacion.html', titulo: 'Liquidación MTESS', miga: 'Cálculo laboral', grupo: 'Herramientas' },
    { id: 'requisitos', ruta: '/requisitos.html', titulo: 'Requisitos y trámites', miga: 'Checklist documental', grupo: 'Herramientas' },
    { id: 'usuarios', ruta: '/usuarios.html', titulo: 'Usuarios y equipo', miga: 'Administración del estudio', grupo: 'Herramientas' },
  ];

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TRAZOS = {
    buscar: 'M10.5 3.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5',
    agenda: 'M4 6h16v14H4zM8 3.5V7M16 3.5V7M4 10.5h16',
    rayo: 'M13 3 5 14h6l-1 7 8-11h-6z',
    carpeta: 'M3 7a2 2 0 0 1 2-2h3.6l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    cliente: 'M9 5.5a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM3.5 20a5.5 5.5 0 0 1 11 0M17.8 20a5 5 0 0 0-2.3-4.2',
  };

  function icono(clave, tamano) {
    const trazo = TRAZOS[clave];
    if (!trazo) return null;
    // Tamaño explícito obligatorio: un SVG sin width/height dentro de un
    // contenedor flex se expande hasta ocupar cientos de píxeles.
    const medida = Number(tamano) > 0 ? Number(tamano) : 18;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(medida));
    svg.setAttribute('height', String(medida));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', trazo);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.75');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return svg;
  }

  function idPaginaActual() {
    const ruta = window.location.pathname === '/' ? '/index.html' : window.location.pathname;
    const encontrada = PAGINAS.find((pagina) => pagina.ruta === ruta);
    return encontrada ? encontrada.id : null;
  }

  function sinAcentos(texto) {
    return String(texto || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function crearElemento(etiqueta, clase, texto) {
    const elemento = document.createElement(etiqueta);
    if (clase) elemento.className = clase;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
  }

  // ------------------------------------------------------------------------
  // Indicador de estado CSJ: refleja únicamente lo que informa el backend.
  // Sin credenciales, error o respuesta incompleta se declara explícitamente.
  // ------------------------------------------------------------------------
  function crearChipEstado() {
    const chip = crearElemento('span', 'sj-estado-chip');
    chip.dataset.estado = 'cargando';
    chip.setAttribute('role', 'status');
    chip.setAttribute('aria-live', 'polite');
    chip.appendChild(crearElemento('span', 'sj-estado-chip__punto'));
    chip.appendChild(crearElemento('span', 'sj-estado-chip__texto', 'Estado CSJ…'));
    chip.title = 'Estado de la vinculación con el Portal CSJ';
    return chip;
  }

  async function actualizarEstadoCSJ(chip) {
    if (!chip) return;
    const texto = chip.querySelector('.sj-estado-chip__texto');
    try {
      const estado = await apiFetch('/expedientes/csj/credenciales');
      const conectado = Boolean(estado && estado.conectado);
      chip.dataset.estado = conectado ? 'ok' : 'alerta';
      if (texto) texto.textContent = conectado ? 'CSJ vinculada' : 'CSJ sin vincular';
      chip.title = conectado
        ? `Portal CSJ vinculado${estado.ultimaSincronizacion ? ` · última sincronización ${formatoFecha(estado.ultimaSincronizacion)}` : ''}`
        : 'Vinculá tus credenciales del Portal CSJ desde el Panel de Estudio';
    } catch (error) {
      chip.dataset.estado = 'error';
      if (texto) texto.textContent = 'Estado CSJ no disponible';
      chip.title = 'No fue posible consultar el estado de la vinculación CSJ.';
    }
  }

  // ------------------------------------------------------------------------
  // Hero del Inicio: saludo, fecha y estado CSJ con los datos de la sesión.
  // ------------------------------------------------------------------------
  function saludoSegunHora(fecha) {
    const hora = fecha.getHours();
    if (hora < 12) return 'Buen día';
    if (hora < 19) return 'Buenas tardes';
    return 'Buenas noches';
  }

  async function pintarEstadoHero(pildora, texto) {
    if (!pildora || !texto) return;
    try {
      const estado = await apiFetch('/expedientes/csj/credenciales');
      const conectado = Boolean(estado && estado.conectado);
      pildora.dataset.estado = conectado ? 'ok' : 'alerta';
      texto.textContent = conectado ? 'Sincronización CSJ activa' : 'CSJ sin vincular';
    } catch (error) {
      pildora.dataset.estado = 'error';
      texto.textContent = 'Estado CSJ no disponible';
    }
  }

  function montarHero() {
    const hero = document.getElementById('heroInstitucional');
    if (!hero) return;

    const saludo = document.getElementById('heroSaludo');
    const fecha = document.getElementById('heroFecha');
    const pildora = document.getElementById('heroEstadoCSJ');
    const textoPildora = document.getElementById('heroEstadoCSJTexto');
    const ahora = new Date();

    if (typeof obtenerSesion === 'function') {
      const { usuario } = obtenerSesion();
      const nombre = usuario && usuario.nombre ? String(usuario.nombre).split(' ')[0] : '';
      if (saludo) saludo.textContent = `${saludoSegunHora(ahora)}${nombre ? `, ${nombre}` : ''}`;
    } else if (saludo) {
      saludo.textContent = saludoSegunHora(ahora);
    }

    if (fecha) {
      const formateada = ahora.toLocaleDateString('es-PY', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      fecha.textContent = formateada;
      fecha.setAttribute('datetime', ahora.toISOString().slice(0, 10));
    }

    pintarEstadoHero(pildora, textoPildora);

    const botonNuevo = hero.querySelector('[data-sj-accion="nuevo-expediente"]');
    if (botonNuevo) {
      botonNuevo.addEventListener('click', () => {
        if (typeof window.abrirModalNuevoExpediente === 'function') {
          window.abrirModalNuevoExpediente();
        } else {
          window.location.href = '/expedientes.html';
        }
      });
    }
  }

  // ------------------------------------------------------------------------
  // Topbar minimalista
  // ------------------------------------------------------------------------
  function crearBotonBusqueda() {
    const boton = crearElemento('button', 'sj-busqueda-global');
    boton.type = 'button';
    boton.setAttribute('aria-label', 'Buscar expedientes, clientes y accesos (Ctrl + K)');
    boton.setAttribute('aria-haspopup', 'dialog');
    const lupa = icono('buscar');
    if (lupa) boton.appendChild(lupa);
    boton.appendChild(crearElemento('span', 'sj-busqueda-global__texto', 'Buscar…'));
    const atajo = crearElemento('kbd', null, 'Ctrl K');
    boton.appendChild(atajo);
    boton.addEventListener('click', () => abrirPaleta(boton));
    return boton;
  }

  function crearAccionesTopbar() {
    const acciones = crearElemento('div', 'sj-topbar__acciones');
    acciones.appendChild(crearBotonBusqueda());
    acciones.appendChild(crearChipEstado());

    const enlaceAgenda = crearElemento('a', 'sj-boton-icono');
    enlaceAgenda.href = '/agenda.html';
    enlaceAgenda.setAttribute('aria-label', 'Ver agenda y plazos');
    enlaceAgenda.title = 'Agenda y plazos procesales';
    const iconoAgenda = icono('agenda');
    if (iconoAgenda) enlaceAgenda.appendChild(iconoAgenda);
    acciones.appendChild(enlaceAgenda);

    const chip = acciones.querySelector('.sj-estado-chip');
    if (chip) actualizarEstadoCSJ(chip);
    return acciones;
  }

  function montarTopbar() {
    if (document.querySelector('.sj-topbar')) return;
    // El Editor Judicial tiene su propio chrome de aplicación: no se duplica.
    if (document.querySelector('.lo-header-wrapper')) return;

    const paginas = PAGINAS;
    const actual = paginas.find((pagina) => pagina.id === idPaginaActual());

    const barraOperativa = document.querySelector('.topbar-operativa');
    if (barraOperativa) {
      if (!barraOperativa.querySelector('.sj-busqueda-global')) {
        let acciones = barraOperativa.querySelector('.topbar-acciones');
        if (!acciones) {
          acciones = crearElemento('div', 'topbar-acciones');
          barraOperativa.appendChild(acciones);
        }
        acciones.insertBefore(crearBotonBusqueda(), acciones.firstChild);
        acciones.insertBefore(crearChipEstado(), acciones.children[1] || null);
        actualizarEstadoCSJ(acciones.querySelector('.sj-estado-chip'));
      }
      return;
    }

    const contenido = document.querySelector('.contenido') || document.querySelector('main');
    if (!contenido) return;

    const topbar = crearElemento('header', 'sj-topbar');
    const migas = crearElemento('div', 'sj-topbar__migas');
    migas.appendChild(crearElemento('span', 'sj-miga', 'Lin Group'));
    migas.appendChild(crearElemento('span', 'sj-separador', '/'));
    const titulo = crearElemento('h1', 'sj-topbar__titulo', actual ? actual.miga : 'SysJurídico');
    migas.appendChild(titulo);
    topbar.appendChild(migas);
    topbar.appendChild(crearAccionesTopbar());

    contenido.insertBefore(topbar, contenido.firstChild);
    document.body.classList.add('sj-con-topbar');
  }

  // ------------------------------------------------------------------------
  // Paleta de comandos (Ctrl + K): filtra páginas y los registros que ya
  // expone la API autenticada. No consulta ni escribe datos adicionales.
  // ------------------------------------------------------------------------
  const estadoPaleta = {
    abierta: false,
    indice: 0,
    items: [],
    trigger: null,
    cargandoDatos: false,
    datosCargados: false,
    expedientes: [],
    clientes: [],
    overlay: null,
    entrada: null,
    lista: null,
  };

  function itemPagina(pagina) {
    return { grupo: pagina.grupo, titulo: pagina.titulo, meta: pagina.miga, href: pagina.ruta };
  }

  function itemExpediente(expediente) {
    const caratula = String(expediente.caratula || expediente.nombre || 'Expediente sin carátula');
    const numero = [expediente.numero, expediente.ano].filter(Boolean).join('/');
    return {
      grupo: 'Expedientes',
      titulo: caratula,
      meta: numero ? `N° ${numero}` : 'Sin número registrado',
      href: `/expedientes.html?buscar=${encodeURIComponent(caratula)}`,
    };
  }

  function itemCliente(cliente) {
    const nombre = String(cliente.nombreCompleto || cliente.nombre || 'Cliente sin nombre');
    return {
      grupo: 'Clientes',
      titulo: nombre,
      meta: cliente.cedula ? String(cliente.cedula) : 'Sin documento registrado',
      href: `/clientes.html?buscar=${encodeURIComponent(nombre)}`,
    };
  }

  async function cargarDatosRemotos() {
    if (estadoPaleta.datosCargados || estadoPaleta.cargandoDatos) return;
    estadoPaleta.cargandoDatos = true;
    try {
      const [expedientes, clientes] = await Promise.all([
        apiFetch('/expedientes').catch(() => []),
        apiFetch('/clientes').catch(() => []),
      ]);
      estadoPaleta.expedientes = Array.isArray(expedientes) ? expedientes.slice(0, 60) : [];
      estadoPaleta.clientes = Array.isArray(clientes) ? clientes.slice(0, 60) : [];
      estadoPaleta.datosCargados = true;
    } finally {
      estadoPaleta.cargandoDatos = false;
      if (estadoPaleta.abierta) {
        renderizarPaleta(estadoPaleta.entrada ? estadoPaleta.entrada.value : '');
      }
    }
  }

  function conjuntoItems() {
    return [
      ...PAGINAS.map(itemPagina),
      ...estadoPaleta.expedientes.map(itemExpediente),
      ...estadoPaleta.clientes.map(itemCliente),
    ];
  }

  function seleccionarPosicion(posicion) {
    const items = estadoPaleta.lista ? estadoPaleta.lista.querySelectorAll('.sj-cmdk__item') : [];
    if (!items.length) return;
    estadoPaleta.indice = Math.max(0, Math.min(posicion, items.length - 1));
    items.forEach((elemento, indice) => {
      elemento.setAttribute('aria-selected', indice === estadoPaleta.indice ? 'true' : 'false');
    });
    const activo = items[estadoPaleta.indice];
    if (activo && activo.scrollIntoView) activo.scrollIntoView({ block: 'nearest' });
  }

  function renderizarPaleta(consulta) {
    const lista = estadoPaleta.lista;
    if (!lista) return;
    const termino = sinAcentos(consulta).trim();
    const todos = conjuntoItems().filter((item) => {
      if (!termino) return true;
      return sinAcentos(`${item.titulo} ${item.meta} ${item.grupo}`).includes(termino);
    });

    estadoPaleta.items = todos.slice(0, 40);
    estadoPaleta.indice = 0;
    lista.replaceChildren();

    if (!estadoPaleta.items.length) {
      lista.appendChild(
        crearElemento(
          'li',
          'sj-cmdk__sin-resultados',
          termino ? 'Sin resultados para esa búsqueda.' : 'Escribí para buscar en el estudio.'
        )
      );
      return;
    }

    let grupoActual = null;
    estadoPaleta.items.forEach((item, posicion) => {
      if (item.grupo !== grupoActual) {
        grupoActual = item.grupo;
        const cabecera = crearElemento('li', 'sj-cmdk__grupo', grupoActual);
        cabecera.setAttribute('role', 'presentation');
        lista.appendChild(cabecera);
      }

      const enlace = crearElemento('a', 'sj-cmdk__item');
      enlace.href = item.href;
      enlace.setAttribute('role', 'option');
      enlace.setAttribute('aria-selected', posicion === 0 ? 'true' : 'false');
      enlace.dataset.posicion = String(posicion);
      enlace.appendChild(crearElemento('span', null, item.titulo));
      enlace.appendChild(crearElemento('span', 'sj-cmdk__meta', item.meta));
      enlace.addEventListener('mouseenter', () => seleccionarPosicion(posicion));
      lista.appendChild(enlace);
    });
  }

  function construirOverlay() {
    if (estadoPaleta.overlay) return estadoPaleta.overlay;

    const overlay = crearElemento('div', 'sj-cmdk');
    overlay.dataset.abierto = 'false';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Búsqueda global del estudio');

    const panel = crearElemento('div', 'sj-cmdk__panel');
    const cabecera = crearElemento('div', 'sj-cmdk__cabecera');
    const lupa = icono('buscar');
    if (lupa) cabecera.appendChild(lupa);

    const entrada = crearElemento('input', 'sj-cmdk__entrada');
    entrada.type = 'search';
    entrada.placeholder = 'Buscar expedientes, clientes o módulos…';
    entrada.setAttribute('aria-label', 'Término de búsqueda global');
    entrada.setAttribute('autocomplete', 'off');
    cabecera.appendChild(entrada);
    panel.appendChild(cabecera);

    const lista = crearElemento('ul', 'sj-cmdk__lista');
    lista.setAttribute('role', 'listbox');
    lista.setAttribute('aria-label', 'Resultados');
    panel.appendChild(lista);

    const pie = crearElemento('div', 'sj-cmdk__pie');
    const ayuda = crearElemento('span');
    ayuda.appendChild(crearElemento('kbd', null, '↑'));
    ayuda.appendChild(crearElemento('kbd', null, '↓'));
    ayuda.appendChild(document.createTextNode(' navegar'));
    const ayuda2 = crearElemento('span');
    ayuda2.appendChild(crearElemento('kbd', null, 'Enter'));
    ayuda2.appendChild(document.createTextNode(' abrir'));
    const ayuda3 = crearElemento('span');
    ayuda3.appendChild(crearElemento('kbd', null, 'Esc'));
    ayuda3.appendChild(document.createTextNode(' cerrar'));
    pie.appendChild(ayuda);
    pie.appendChild(ayuda2);
    pie.appendChild(ayuda3);
    panel.appendChild(pie);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    entrada.addEventListener('input', () => renderizarPaleta(entrada.value));
    overlay.addEventListener('click', (evento) => {
      if (evento.target === overlay) cerrarPaleta();
    });
    panel.addEventListener('keydown', manejarTecladoPaleta);

    estadoPaleta.overlay = overlay;
    estadoPaleta.entrada = entrada;
    estadoPaleta.lista = lista;
    return overlay;
  }

  function abrirPaleta(trigger) {
    const overlay = construirOverlay();
    estadoPaleta.trigger = trigger || document.activeElement;
    estadoPaleta.abierta = true;
    overlay.dataset.abierto = 'true';
    document.body.classList.add('sj-cmdk-abierto');
    if (estadoPaleta.entrada) {
      estadoPaleta.entrada.value = '';
      renderizarPaleta('');
      estadoPaleta.entrada.focus();
    }
    cargarDatosRemotos();
  }

  function cerrarPaleta() {
    if (!estadoPaleta.abierta) return;
    estadoPaleta.abierta = false;
    if (estadoPaleta.overlay) estadoPaleta.overlay.dataset.abierto = 'false';
    document.body.classList.remove('sj-cmdk-abierto');
    if (estadoPaleta.trigger && estadoPaleta.trigger.focus) estadoPaleta.trigger.focus();
  }

  function manejarTecladoPaleta(evento) {
    if (evento.key === 'Escape') {
      evento.preventDefault();
      cerrarPaleta();
      return;
    }
    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      seleccionarPosicion(estadoPaleta.indice + 1);
      return;
    }
    if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      seleccionarPosicion(estadoPaleta.indice - 1);
      return;
    }
    if (evento.key === 'Enter') {
      const activo = estadoPaleta.lista
        ? estadoPaleta.lista.querySelector('.sj-cmdk__item[aria-selected="true"]')
        : null;
      if (activo && activo.href) {
        evento.preventDefault();
        window.location.href = activo.href;
      }
    }
  }

  function manejarAtajoGlobal(evento) {
    const esAtajoBusqueda = (evento.ctrlKey || evento.metaKey) && !evento.altKey && String(evento.key).toLowerCase() === 'k';
    if (esAtajoBusqueda) {
      evento.preventDefault();
      if (estadoPaleta.abierta) cerrarPaleta();
      else abrirPaleta(null);
      return;
    }
    if (evento.key === 'Escape' && estadoPaleta.abierta) {
      evento.preventDefault();
      cerrarPaleta();
    }
  }

  function montar() {
    if (typeof apiFetch !== 'function') return;
    // El login y el modo offline no llevan shell autenticado.
    if (window.location.pathname.endsWith('/login.html') || window.location.pathname.endsWith('/offline.html')) {
      return;
    }

    montarTopbar();
    montarHero();
    document.addEventListener('keydown', manejarAtajoGlobal);
  }

  window.sjLayoutShell = {
    montar,
    abrirPaleta,
    cerrarPaleta,
    actualizarEstadoCSJ,
    paginas: PAGINAS,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', montar);
  } else {
    montar();
  }
})();
