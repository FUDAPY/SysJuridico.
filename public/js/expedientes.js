const { usuario } = requerirSesion();
renderBarraLateral('expedientes');

const esAdmin = usuario.rol === 'admin';
let pestanaEstadoActual = 'todos';
let listaExpedientesMemoria = [];
let filtroEspecialURL = null;
let clientesMemoria = [];

// Inicialización segura de elementos condicionales de admin
const contFiltro = document.getElementById('contenedorFiltroAbogado');
if (contFiltro) contFiltro.classList.toggle('oculto', !esAdmin);
const contAsignado = document.getElementById('contenedorAbogadoAsignado');
if (contAsignado) contAsignado.classList.toggle('oculto', !esAdmin);

// Los botones de nuevo expediente y subida de documentos están disponibles para todos los operadores autenticados

async function cargarSelects() {
  try {
    const clientes = await apiFetch('/clientes').catch(() => []);
    clientesMemoria = clientes || [];

    // Filtro de tabla de expedientes
    const opcionesClientes = clientesMemoria.map((c) => `<option value="${c._id}">${c.nombreCompleto} (${c.cedula})</option>`).join('');
    const fCliente = document.getElementById('fCliente');
    if (fCliente) fCliente.innerHTML = '<option value="">Todos</option>' + opcionesClientes;

    // Configurar autocompletado en modal
    configurarAutocompletadoClientes();

    if (esAdmin) {
      const usuarios = await apiFetch('/usuarios').catch(() => []);
      const abogados = (usuarios || []).filter((u) => u.rol === 'abogado' || u.rol === 'admin');
      const opcionesAbogados = abogados.map((u) => `<option value="${u._id}">${u.nombre}</option>`).join('');
      const eAbogado = document.getElementById('eAbogado');
      if (eAbogado) eAbogado.innerHTML = opcionesAbogados;
      const fAbogado = document.getElementById('fAbogado');
      if (fAbogado) fAbogado.innerHTML = '<option value="">Todos</option>' + opcionesAbogados;
    }
  } catch (err) {
    console.warn('[Expedientes] Error al cargar selects:', err);
  }
}

function configurarAutocompletadoClientes() {
  const inputBusqueda = document.getElementById('busquedaClienteExpediente');
  const dropdown = document.getElementById('dropdownSugerenciasClientes');
  const btnLimpiar = document.getElementById('btnLimpiarCliente');
  if (!inputBusqueda || !dropdown) return;

  function renderizarSugerencias(filtro = '') {
    const term = filtro.toLowerCase().trim();
    const filtrados = term
      ? clientesMemoria.filter((c) => {
          const nombre = (c.nombreCompleto || '').toLowerCase();
          const ci = (c.cedula || '').toLowerCase();
          const tel = (c.telefono || '').toLowerCase();
          return nombre.includes(term) || ci.includes(term) || tel.includes(term);
        })
      : clientesMemoria.slice(0, 10);

    if (!filtrados.length) {
      dropdown.innerHTML = `
        <div style="padding:12px 14px; font-size:0.85rem; color:#94a3b8; text-align:center;">
          No se encontró ningún cliente en CRM coincidente con "<em>${filtro}</em>".
        </div>
      `;
      dropdown.style.display = 'block';
      return;
    }

    dropdown.innerHTML = filtrados
      .map(
        (c) => `
        <div 
          class="item-sugerencia-cliente" 
          style="padding:10px 14px; border-bottom:1px solid #334155; cursor:pointer; display:flex; justify-content:space-between; align-items:center; transition:background 0.15s;"
          ${atributosAccionDelegada('seleccionarClienteCRM', c._id)}
        >
          <div>
            <div style="font-weight:600; color:#fff; font-size:0.88rem;">${c.nombreCompleto}</div>
            <div style="font-size:0.75rem; color:#94a3b8; margin-top:2px;">
              C.I.: <span style="color:#cbd5e1;">${c.cedula || 'S/D'}</span>
              ${c.telefono ? `<span style="margin-left:8px;">Tel: ${c.telefono}</span>` : ''}
            </div>
          </div>
          <span style="font-size:0.75rem; color:#60a5fa; font-weight:600;">Elegir &rarr;</span>
        </div>
      `
      )
      .join('');
    dropdown.style.display = 'block';
  }

  inputBusqueda.addEventListener('input', (e) => {
    const val = e.target.value;
    if (btnLimpiar) btnLimpiar.style.display = val ? 'block' : 'none';
    const hiddenId = document.getElementById('eCliente');
    if (hiddenId) hiddenId.value = ''; // Reset ID hasta que seleccione uno de la lista
    const badge = document.getElementById('badgeClienteSeleccionado');
    if (badge) badge.style.display = 'none';
    renderizarSugerencias(val);
  });

  inputBusqueda.addEventListener('focus', () => {
    renderizarSugerencias(inputBusqueda.value);
  });

  btnLimpiar?.addEventListener('click', () => {
    limpiarSeleccionCliente();
  });

  // Cerrar al hacer clic fuera
  document.addEventListener('click', (e) => {
    if (!inputBusqueda.contains(e.target) && !dropdown.contains(e.target) && !btnLimpiar?.contains(e.target)) {
      dropdown.style.display = 'none';
    }
  });
}

window.seleccionarClienteCRM = function(clienteId) {
  const cliente = clientesMemoria.find((c) => String(c._id) === String(clienteId));
  if (!cliente) return;

  const hidden = document.getElementById('eCliente');
  if (hidden) hidden.value = cliente._id;

  const input = document.getElementById('busquedaClienteExpediente');
  if (input) input.value = `${cliente.nombreCompleto} (C.I.: ${cliente.cedula || 'S/D'})`;

  const badge = document.getElementById('badgeClienteSeleccionado');
  if (badge) badge.style.display = 'inline-block';

  const btnLimpiar = document.getElementById('btnLimpiarCliente');
  if (btnLimpiar) btnLimpiar.style.display = 'block';

  const dropdown = document.getElementById('dropdownSugerenciasClientes');
  if (dropdown) dropdown.style.display = 'none';
};

function limpiarSeleccionCliente() {
  const hidden = document.getElementById('eCliente');
  if (hidden) hidden.value = '';

  const input = document.getElementById('busquedaClienteExpediente');
  if (input) {
    input.value = '';
    input.focus();
  }

  const badge = document.getElementById('badgeClienteSeleccionado');
  if (badge) badge.style.display = 'none';

  const btnLimpiar = document.getElementById('btnLimpiarCliente');
  if (btnLimpiar) btnLimpiar.style.display = 'none';

  const dropdown = document.getElementById('dropdownSugerenciasClientes');
  if (dropdown) dropdown.style.display = 'none';
}

function badgeEstado(estado) {
  const clases = { activo: 'badge-verde', en_proceso: 'badge-azul', finalizado: 'badge-verde', suspendido: 'badge-rojo', archivado: 'badge-rojo' };
  return `<span class="badge ${clases[estado] || 'badge-azul'}">${estado}</span>`;
}

function filtrarPorPestanaEstado(tab) {
  pestanaEstadoActual = tab;
  filtroEspecialURL = null;
  const tabTodos = document.getElementById('tabEstadoTodos');
  const tabArch = document.getElementById('tabEstadoArchivado');
  if (tabTodos) tabTodos.classList.toggle('activo', tab === 'todos');
  if (tabArch) tabArch.classList.toggle('activo', tab === 'archivado');
  
  if (tab === 'todos') {
    if (tabTodos) { tabTodos.style.background = '#fff'; tabTodos.style.color = 'var(--azul-accent)'; tabTodos.style.boxShadow = 'var(--sombra-sm)'; }
    if (tabArch) { tabArch.style.background = 'transparent'; tabArch.style.color = 'var(--texto-muted)'; tabArch.style.boxShadow = 'none'; }
  } else {
    if (tabArch) { tabArch.style.background = '#fff'; tabArch.style.color = 'var(--azul-accent)'; tabArch.style.boxShadow = 'var(--sombra-sm)'; }
    if (tabTodos) { tabTodos.style.background = 'transparent'; tabTodos.style.color = 'var(--texto-muted)'; tabTodos.style.boxShadow = 'none'; }
  }
  cargarExpedientes();
}

let timerDebounceExpedientes = null;
function cargarExpedientesDebounced() {
  clearTimeout(timerDebounceExpedientes);
  timerDebounceExpedientes = setTimeout(cargarExpedientes, 300);
}

function quitarFiltroEspecial() {
  filtroEspecialURL = null;
  window.history.replaceState({}, document.title, window.location.pathname);
  const banner = document.getElementById('bannerFiltroActivo');
  if (banner) banner.style.display = 'none';
  cargarExpedientes();
}

async function cargarExpedientes() {
  // La búsqueda global (Ctrl + K) puede llegar como parámetro de URL.
  const parametrosIniciales = new URLSearchParams(window.location.search);
  const busquedaInicial = parametrosIniciales.get('buscar');
  const campoBusquedaInicial = document.getElementById('fBuscar');
  if (busquedaInicial && campoBusquedaInicial && !campoBusquedaInicial.value) {
    campoBusquedaInicial.value = busquedaInicial;
  }

  const params = new URLSearchParams();
  const buscar = document.getElementById('fBuscar')?.value;
  const juzgado = document.getElementById('fJuzgado')?.value;
  
  if (buscar) params.set('buscar', buscar);
  if (juzgado) params.set('juzgado', juzgado);
  if (pestanaEstadoActual === 'archivado') params.set('estado', 'archivado');

  // Lectura de parámetro especial de filtro desde la URL
  const urlParams = new URLSearchParams(window.location.search);
  const filtroParam = filtroEspecialURL || urlParams.get('filtro');

  try {
    let expedientes = await apiFetch(`/expedientes?${params.toString()}`);
    listaExpedientesMemoria = expedientes;

    // Aplicar filtro especial si viene desde los botones del inicio
    const banner = document.getElementById('bannerFiltroActivo');
    const txtBanner = document.getElementById('txtFiltroActivo');

    if (filtroParam === 'caducidad') {
      expedientes = expedientes.filter((e) => {
        const dias = (Date.now() - new Date(e.updatedAt || e.createdAt).getTime()) / (1000 * 60 * 60 * 24);
        return dias > 90 && e.estado !== 'archivado' && e.estado !== 'finalizado';
      });
      if (banner && txtBanner) {
        txtBanner.innerHTML = `⚠️ <strong>Causas en riesgo de Caducidad (Art. 172 CPC):</strong> Mostrando ${expedientes.length} expedientes sin actuación hace más de 90 días.`;
        banner.style.display = 'flex';
      }
    } else if (filtroParam === 'novedades') {
      const hoyStr = new Date().toDateString();
      expedientes = expedientes.filter((e) => new Date(e.updatedAt || e.createdAt).toDateString() === hoyStr);
      if (banner && txtBanner) {
        txtBanner.innerHTML = `✨ <strong>Novedades del Día:</strong> Mostrando ${expedientes.length} causas con actuaciones en la jornada.`;
        banner.style.display = 'flex';
      }
    } else if (filtroParam === 'impulsar') {
      expedientes = expedientes.filter((e) => e.estado === 'activo' || e.estado === 'en_proceso');
      if (banner && txtBanner) {
        txtBanner.innerHTML = `⚡ <strong>Causas para Impulsar:</strong> Mostrando ${expedientes.length} causas activas en trámite.`;
        banner.style.display = 'flex';
      }
    } else {
      if (banner) banner.style.display = 'none';
    }

    // Actualizar contador en header de columna
    const badgeCant = document.getElementById('cantExpedientes');
    if (badgeCant) badgeCant.textContent = `(${expedientes.length})`;

    // Población dinámica de juzgados únicos si está vacío
    const selectJuzgado = document.getElementById('fJuzgado');
    if (selectJuzgado && selectJuzgado.options.length <= 1) {
      const juzgadosUnicos = [...new Set(listaExpedientesMemoria.map((e) => e.juzgado).filter(Boolean))];
      juzgadosUnicos.forEach((j) => {
        const opt = document.createElement('option');
        opt.value = j;
        opt.textContent = j;
        selectJuzgado.appendChild(opt);
      });
    }

    const tabla = document.getElementById('tablaExpedientes');
    if (!expedientes.length) {
      tabla.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:48px 20px; color:var(--texto-muted); font-size:0.95rem;">No hay expedientes para mostrar con los filtros aplicados.</td></tr>`;
      return;
    }

    tabla.innerHTML = expedientes
      .map(
        (e) => `
        <tr class="exp-fila-tarjeta" style="border-bottom:1px solid var(--borde); transition:background 0.2s;">
          <td class="exp-col-nro" data-label="Expediente" style="padding:16px 18px; font-weight:700; color:var(--azul-accent); font-size:0.9rem;">
            ${e.numero || 'S/N'}/${e.ano || '2026'}
          </td>
          <td class="exp-col-caratula" data-label="Carátula y partes" style="padding:16px 18px;">
            <div style="font-weight:600; color:var(--texto); font-size:0.92rem; margin-bottom:4px; word-break:break-word; overflow-wrap:anywhere; white-space:normal;">${e.caratula}</div>
            <div style="font-size:0.78rem; color:var(--texto-muted); display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <span class="badge" style="background:var(--azul-tag-bg); color:var(--azul-tag-texto); padding:2px 8px; border-radius:4px; font-size:0.75rem;">${e.materia || e.fuero || 'Civil y Comercial'}</span>
              <span>🏛️ ${e.juzgado || 'Juzgado s/d'}</span>
              <span>👤 ${e.cliente?.nombreCompleto || 'Cliente s/d'}</span>
              ${
                Array.isArray(e.compartidoCon) && e.compartidoCon.length > 0
                  ? `<span class="badge" style="background:rgba(147, 51, 234, 0.15); color:#7e22ce; padding:2px 8px; border-radius:4px; font-size:0.75rem;" title="Compartido con ${e.compartidoCon.length} profesional(es)">👥 Compartido (${e.compartidoCon.length})</span>`
                  : ''
              }
            </div>
          </td>
          <td class="exp-col-visto" data-label="Estado de lectura" style="padding:16px 18px;">
            <span style="display:inline-flex; align-items:center; gap:5px; font-size:0.82rem; color:${e.visto ? 'var(--verde)' : 'var(--texto-muted)'};">
              <span>${e.visto ? '👁️' : '⚪'}</span> ${e.visto ? 'Visto' : 'Sin ver'}
            </span>
          </td>
          <td class="exp-col-actuacion" data-label="Última actuación" style="padding:16px 18px;">
            <div style="font-size:0.85rem; color:var(--texto-secundario); word-break:break-word;">${e.ultimaActuacionTexto || 'Actuación en trámite'}</div>
            <div style="font-size:0.75rem; color:var(--texto-muted); margin-top:2px;">${formatoFecha(e.updatedAt || e.createdAt)}</div>
          </td>
          <td class="exp-col-acciones" data-label="Acciones" style="padding:16px 18px; text-align:right;">
            <div class="exp-acciones-btns" style="display:inline-flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <button class="boton btn-secundario btn-sm" ${atributosAccionDelegada('verDetalleExpediente', e)} title="Ver detalles y documentación">
                👁️ Ver
              </button>
              <a href="/lexpy.html?expediente=${encodeURIComponent(e._id)}" class="boton btn-secundario btn-sm" title="Retomar la conversación con Techapyrã IA en esta causa">
                💬 IA
              </a>
              <button class="boton btn-secundario btn-sm" ${atributosAccionDelegada('abrirModalGestionPDF', e._id, e.caratula || '')} title="Subir y gestionar PDFs">
                📎 PDFs / Docs
              </button>
              ${
                esAdmin || (usuario && String(e.abogadoAsignado?._id || e.abogadoAsignado) === String(usuario._id || usuario.id))
                  ? `<button class="boton btn-secundario btn-sm" ${atributosAccionDelegada('abrirModalCompartir', e._id, e.caratula || '')} title="Compartir causa con abogados">🔗 Compartir</button>`
                  : ''
              }
              ${Number(e.saldoPendiente) > 0 ? `<a href="/creditos.html" class="boton btn-primario btn-sm" title="Registrar cobranza">💰 Cobro</a>` : ''}
              <button class="boton btn-sm" ${atributosAccionDelegada('eliminarExpediente', e._id, e.caratula || '')} style="background:#dc2626; color:#fff; border:none; padding:5px 9px; border-radius:6px; cursor:pointer;" title="Eliminar expediente">
                🗑️ Eliminar
              </button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');
  } catch (err) {
    document.getElementById('tablaExpedientes').innerHTML = `<tr><td colspan="5" style="padding:20px; color:#f87171; text-align:center;">Error cargando causas: ${err.message}</td></tr>`;
  }
}

async function eliminarExpediente(id, caratula) {
  if (!confirm(`¿Estás seguro de que deseas eliminar permanentemente el expediente:\n"${caratula}"?\n\nEsta acción no se puede deshacer.`)) {
    return;
  }
  try {
    await apiFetch(`/expedientes/${id}`, { method: 'DELETE' });
    mostrarToast('Expediente eliminado correctamente.');
    cargarExpedientes();
  } catch (err) {
    mostrarToast('Error al eliminar expediente: ' + err.message);
  }
}

function alternarModoFocus() {
  const lateral = document.getElementById('barra-lateral');
  const contenido = document.querySelector('.contenido');
  if (lateral) lateral.classList.toggle('oculto');
  if (contenido) contenido.classList.toggle('modo-focus-activo');
  const btn = document.getElementById('btnModoFocus');
  if (btn) {
    btn.innerHTML = lateral?.classList.contains('oculto') ? '<span>🔙</span> Salir Focus' : '<span>⚡</span> Modo Focus 🚀';
  }
}

function exportarExpedientesCSV() {
  if (!listaExpedientesMemoria.length) return mostrarToast('No hay expedientes para exportar.');
  const encabezados = ['Nro', 'Ano', 'Caratula', 'Juzgado', 'Materia', 'TipoProceso', 'Fase', 'Cliente', 'SaldoPendiente'];
  const filas = listaExpedientesMemoria.map((e) => [
    `"${e.numero || ''}"`,
    `"${e.ano || ''}"`,
    `"${(e.caratula || '').replace(/"/g, '""')}"`,
    `"${(e.juzgado || '').replace(/"/g, '""')}"`,
    `"${(e.materia || e.fuero || '').replace(/"/g, '""')}"`,
    `"${(e.tipoProceso || '').replace(/"/g, '""')}"`,
    `"${(e.fase || '').replace(/"/g, '""')}"`,
    `"${(e.cliente?.nombreCompleto || '').replace(/"/g, '""')}"`,
    e.saldoPendiente || 0,
  ]);

  const csvContenido = 'data:text/csv;charset=utf-8,' + [encabezados.join(','), ...filas.map((f) => f.join(','))].join('\n');
  const link = document.createElement('a');
  link.setAttribute('href', encodeURI(csvContenido));
  link.setAttribute('download', `Expedientes_SysJuridico_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Detalle del expediente en modal con plan de pagos y tickets 80mm.
let expedienteActual = null;

function badgeCuota(c) {
  return c.pagada
    ? `<span class="badge badge-verde">Pagada</span>`
    : `<span class="badge badge-rojo">Pendiente</span>`;
}

function verDetalleExpediente(expediente) {
  expedienteActual = expediente;
  document.getElementById('modalDetalle').classList.remove('oculto');
  document.getElementById('detTitulo').textContent = expediente.caratula;
  document.getElementById('detSub').textContent = `Creado: ${formatoFecha(expediente.createdAt)}`;

  document.getElementById('detDatos').innerHTML = `
    <div class="tarjeta" style="padding:10px"><div class="etiqueta" style="text-transform:uppercase">Cliente</div>${expediente.cliente?.nombreCompleto || '-'}</div>
    <div class="tarjeta" style="padding:10px"><div class="etiqueta" style="text-transform:uppercase">C.I.</div>${expediente.cliente?.cedula || '-'}</div>
    <div class="tarjeta" style="padding:10px"><div class="etiqueta" style="text-transform:uppercase">Materia / Fuero</div>${expediente.materia || expediente.fuero || '-'}</div>
    <div class="tarjeta" style="padding:10px"><div class="etiqueta" style="text-transform:uppercase">Juzgado</div>${expediente.juzgado || '-'}</div>
    <div class="tarjeta" style="padding:10px"><div class="etiqueta" style="text-transform:uppercase">Nro / Año</div>${expediente.numero || 'S/N'} / ${expediente.ano || '-'}</div>
    <div class="tarjeta" style="padding:10px"><div class="etiqueta" style="text-transform:uppercase">Tipo Proceso</div>${expediente.tipoProceso || '-'}</div>
  `;

  const cuotas = expediente.planPagos || [];
  document.getElementById('detPlan').innerHTML = cuotas.length
    ? `<table>
        <thead><tr><th>N.º</th><th>Monto</th><th>Vencimiento</th><th>Estado</th><th>Ticket</th></tr></thead>
        <tbody>
          ${cuotas.map((c) => `
            <tr>
              <td>${c.numero}</td>
              <td>${formatoGs(c.montoEsperado)}</td>
              <td>${formatoFecha(c.fechaVencimiento)}</td>
              <td>${badgeCuota(c)}</td>
              <td><button class="btn-secundario" ${atributosAccionDelegada('imprimirTicketCuota', c)}>🖨️ Comprobante</button></td>
            </tr>`).join('')}
        </tbody>
      </table>`
    : '<p style="color:var(--texto-suave)">Sin plan de pagos asociado.</p>';

  document.getElementById('detSaldo').textContent = `Saldo pendiente: ${formatoGs(expediente.saldoPendiente)}`;

  // Renderizar Cronología & Memoria Viva IA del Expediente
  const elCron = document.getElementById('detCronologiaIA');
  if (elCron) {
    const hitos = expediente.memoriaPersistente || [];
    if (hitos.length) {
      elCron.innerHTML = hitos
        .slice()
        .reverse()
        .map(
          (h) => `
        <div style="padding:8px 12px; background:var(--bg-card); border-radius:8px; border:1px solid var(--borde);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <span style="font-weight:700; color:var(--texto); font-size:0.85rem;">[${escapeHtml(h.tipo)}] ${escapeHtml(h.titulo || 'Actuación')}</span>
            <small style="color:var(--texto-muted); font-size:0.75rem;">${formatoFecha(h.fecha)}</small>
          </div>
          <p style="margin:0; color:var(--texto-secundario); font-size:0.8rem; line-height:1.4;">${escapeHtml(h.resumenHechosYDecisiones || '')}</p>
          ${h.plazosDetectados?.length ? `<div style="margin-top:4px;"><span class="badge" style="background:#FEF2F2; color:#DC2626; border:1px solid #FECACA; font-size:0.7rem;">Plazos: ${h.plazosDetectados.join(', ')}</span></div>` : ''}
          ${h.archivosAsociados?.length ? `<div style="margin-top:4px;"><span class="badge" style="background:#F0FDF4; color:#16A34A; border:1px solid #BBF7D0; font-size:0.7rem;">📎 ${h.archivosAsociados.join(', ')}</span></div>` : ''}
        </div>`
        )
        .join('');
    } else {
      elCron.innerHTML = '<p style="color:var(--texto-muted); font-size:0.8rem; margin:0;">No hay actuaciones ni consultas registradas en la memoria de esta causa.</p>';
    }
  }

  cargarDocumentosExpediente(expediente._id);
  cargarEstadoMemoriaIA(expediente._id);
}

// ---------- Memoria conversacional persistente de Techapyrã IA (.md) ----------
let estadoMemoriaExpediente = null;

function acortarTextoMemoria(texto, maximo = 320) {
  const limpio = String(texto || '')
    .replace(/^---[\s\S]*?---/, '')
    .replace(/[#*_`>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limpio) return '';
  return limpio.length > maximo ? `${limpio.slice(0, maximo)}…` : limpio;
}

async function cargarEstadoMemoriaIA(expedienteId) {
  const badge = document.getElementById('detMemoriaEstado');
  const resumen = document.getElementById('detMemoriaResumen');
  const btnMemoria = document.getElementById('btnDescargarMemoriaIA');
  const btnHistorial = document.getElementById('btnDescargarHistorialIA');
  estadoMemoriaExpediente = null;

  if (btnMemoria) btnMemoria.disabled = true;
  if (btnHistorial) btnHistorial.disabled = true;

  try {
    const info = await apiFetch(`/lexpy/sesion?expedienteId=${encodeURIComponent(expedienteId)}`);
    estadoMemoriaExpediente = info && typeof info === 'object' ? info : null;

    if (badge) {
      const tiene = Boolean(info?.tieneMemoria);
      badge.textContent = tiene
        ? `Memoria activa · ${Number(info?.totalTurnos) || 0} turno(s)`
        : 'Sin memoria registrada';
      badge.style.background = tiene ? '#F0FDF4' : '#F8FAFC';
      badge.style.color = tiene ? '#16A34A' : '#475569';
      badge.style.borderColor = tiene ? '#BBF7D0' : '#E2E8F0';
    }

    if (resumen) {
      const extracto = acortarTextoMemoria(info?.memoriaMd);
      resumen.textContent = extracto || 'Todavía no hay consultas registradas con Techapyrã IA en esta causa.';
    }

    if (btnMemoria) btnMemoria.disabled = !info?.tieneMemoria;
    if (btnHistorial) btnHistorial.disabled = !info?.tieneHistorial;
  } catch (err) {
    if (badge) badge.textContent = 'Memoria no disponible';
    if (resumen) resumen.textContent = `No se pudo leer la memoria del expediente: ${err.message}`;
  }
}

function retomarChatMemoriaIA() {
  if (!expedienteActual) return;
  window.location.href = `/lexpy.html?expediente=${encodeURIComponent(expedienteActual._id)}`;
}

async function descargarMemoriaIAExpediente(tipo = 'memoria') {
  if (!expedienteActual) return;
  try {
    const { token } = obtenerSesion();
    const respuesta = await fetch(
      `/api/lexpy/memoria/${encodeURIComponent(expedienteActual._id)}/descargar?tipo=${tipo === 'historial' ? 'historial' : 'memoria'}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!respuesta.ok) throw new Error('El archivo de memoria no está disponible.');

    const blob = await respuesta.blob();
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `${tipo === 'historial' ? 'chat_historial' : 'memoria_ia'}.md`;
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
    URL.revokeObjectURL(url);
    mostrarToast('Archivo Markdown descargado.');
  } catch (err) {
    mostrarToast(`No se pudo descargar la memoria: ${err.message}`, { tipo: 'error' });
  }
}

function cerrarModalDetalle() {
  document.getElementById('modalDetalle').classList.add('oculto');
}

// ---------- Impresión de ticket 80mm (comprobante de pago) ----------
const EMPRESA = {
  nombre: 'LIN GROUP & ASOCIADOS',
  slogan: 'ESTUDIO JURÍDICO - PARAGUAY',
  direccion: 'Av. Camilo Recalde c/ Av. Pioneros del Este',
  email: 'asesoria@lingroupsapy.com',
  telefono: '0982 210777',
};

function HTMLTicket(contenidoCuota, documentoEtiqueta = '') {
  const e = expedienteActual;
  const ahora = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const folio = `${ahora.getFullYear()}${pad(ahora.getMonth() + 1)}${pad(ahora.getDate())}-${pad(ahora.getHours())}${pad(ahora.getMinutes())}${pad(ahora.getSeconds())}`;
  const etiquetaDoc =
    documentoEtiqueta ||
    (e.planPagos?.find((c) => c.numero === 1)?.pagada ? 'RECIBO DE PAGO' : 'AVISO DE COBRO');
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8" />
<title>${etiquetaDoc} - LIN GROUP</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  body { font-family: 'Courier New', monospace; width: 80mm; font-size: 11px; color: #000; margin: 0; }
  .centro { text-align: center; }
  .linea { border-top: 1px dashed #000; margin: 4px 0; }
  .borde { border: 1px dashed #000; padding: 6px; margin-top: 5px; border-radius: 2px; }
  .empresa { font-size: 13px; font-weight: bold; }
  .slogan { letter-spacing: 1px; font-size: 10px; }
  .contacto { font-size: 9px; margin-top: 3px; line-height: 1.35; }
  .titulo-doc { font-size: 13px; font-weight: bold; letter-spacing: 2px; margin-top: 4px; background: #000; color: #fff; padding: 3px 0; }
  .fila { display: flex; justify-content: space-between; }
  b { font-size: 12px; }
  .pie { font-size: 9px; margin-top: 6px; text-align: center; }
</style></head><body>
  <div class="centro"><img src="/img/logo.jpg" style="width:38mm; object-fit:contain" alt="Logo" /></div>
  <div class="centro empresa">LIN GROUP &amp; ASOCIADOS</div>
  <div class="centro slogan">ESTUDIO JURÍDICO - PARAGUAY</div>
  <div class="centro contacto">${EMPRESA.direccion}<br>${EMPRESA.email} - Tel. ${EMPRESA.telefono}</div>
  <div class="linea"></div>
  <div class="centro titulo-doc">${etiquetaDoc}</div>
  <div class="fila" style="margin-top:4px"><span>FOLIO: ${folio}</span><span>${ahora.toLocaleDateString('es-PY')} ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}</span></div>
  <div class="linea"></div>
  <div class="borde">
    <b>EXPEDIENTE:</b> ${e.caratula}<br>
    <b>CLIENTE:</b> ${e.cliente?.nombreCompleto || '-'}<br>
    <b>C.I.:</b> ${e.cliente?.cedula || '-'}<br>
    <b>FUERO:</b> ${e.materia || e.fuero || '-'} &nbsp; <b>JUZGADO:</b> ${e.juzgado || '-'}
  </div>
  <div class="borde">${contenidoCuota || ''}</div>
  <div class="linea"></div>
  <div class="pie">
    Gracias por su preferencia<br><b>LIN GROUP &amp; ASOCIADOS</b><br>${EMPRESA.email} - ${EMPRESA.telefono}<br><i>Documento de control, no es factura.</i>
  </div>
</body></html>`;
}

function imprimirTicketCuota(cuota) {
  const contenido = `
    <b>N.º DE CUOTA:</b> ${cuota.numero}<br>
    <b>MONTO:</b> ${formatoGs(cuota.montoEsperado)}<br>
    <b>VENCIMIENTO:</b> ${formatoFecha(cuota.fechaVencimiento)}<br>
    <b>ESTADO:</b> ${cuota.pagada ? 'PAGADA' : 'PENDIENTE'}`;
  abrirVentanaTicket(HTMLTicket(contenido));
}

function imprimirPlanCompleto() {
  const e = expedienteActual;
  const filas = (e.planPagos || [])
    .map((c) => `${String(c.numero).padStart(2, '0')} | ${formatoGs(c.montoEsperado)} | ${formatoFecha(c.fechaVencimiento)} | ${c.pagada ? 'PAG' : 'PEND'}`)
    .join('<br>');
  const contenido = `<b>HONORARIOS:</b> ${formatoGs(e.honorariosTotales)}<br><b>ENTREGA:</b> ${formatoGs(e.entregaInicial)}<br><b>SALDO:</b> ${formatoGs(e.saldoPendiente)}<br><br>${filas}`;
  abrirVentanaTicket(HTMLTicket(contenido));
}

function abrirVentanaTicket(html) {
  const ventana = window.open('', '_blank', 'width=420,height=560');
  if (!ventana) { mostrarToast('Permite las ventanas emergentes para imprimir tickets.'); return; }
  ventana.document.write(html);
  ventana.document.close();
  ventana.focus();
  setTimeout(() => { ventana.print(); }, 400);
}

function alternarCamposCredito() {
  const chk = document.getElementById('eCreditoAutomatico');
  const grupo = document.getElementById('grupoCredito');
  if (chk && grupo) {
    grupo.style.display = chk.checked ? 'grid' : 'none';
  }
}

function abrirModalExpediente() {
  const chk = document.getElementById('eCreditoAutomatico');
  if (chk) chk.checked = true; // Activo por defecto como solicitado
  alternarCamposCredito();
  limpiarSeleccionCliente();

  if (document.getElementById('eCaratula')) document.getElementById('eCaratula').value = '';
  if (document.getElementById('eNumero')) document.getElementById('eNumero').value = '';
  if (document.getElementById('eAno')) document.getElementById('eAno').value = '2026';
  if (document.getElementById('eJuzgado')) document.getElementById('eJuzgado').value = '';
  if (document.getElementById('eCircunscripcion')) document.getElementById('eCircunscripcion').value = 'Capital';
  if (document.getElementById('eMateria')) document.getElementById('eMateria').value = 'Civil y Comercial';
  if (document.getElementById('eTipoProceso')) document.getElementById('eTipoProceso').value = '';
  if (document.getElementById('eFase')) document.getElementById('eFase').value = 'Inicio';
  if (document.getElementById('eMontoCuantia')) document.getElementById('eMontoCuantia').value = '';
  if (document.getElementById('eCantidadCuotas')) document.getElementById('eCantidadCuotas').value = '3';
  if (document.getElementById('eFrecuenciaCuotas')) document.getElementById('eFrecuenciaCuotas').value = 'mensual';
  if (document.getElementById('eEntregaInicial')) document.getElementById('eEntregaInicial').value = '0';

  document.getElementById('modalExpediente').classList.remove('oculto');
}

function cerrarModalExpediente() {
  document.getElementById('modalExpediente').classList.add('oculto');
}

async function guardarExpediente() {
  const caratula = document.getElementById('eCaratula')?.value.trim();
  if (!caratula) {
    return mostrarToast('Por favor, ingresá la Carátula del Expediente.');
  }

  const datos = {
    caratula,
    numero: document.getElementById('eNumero')?.value.trim() || '',
    ano: Number(document.getElementById('eAno')?.value) || 2026,
    juzgado: document.getElementById('eJuzgado')?.value.trim() || '',
    circunscripcion: document.getElementById('eCircunscripcion')?.value.trim() || 'Capital',
    materia: document.getElementById('eMateria')?.value || 'Civil y Comercial',
    tipoProceso: document.getElementById('eTipoProceso')?.value.trim() || '',
    fase: document.getElementById('eFase')?.value.trim() || 'Inicio',
    montoCuantia: Number(document.getElementById('eMontoCuantia')?.value) || 0,
    honorariosTotales: Number(document.getElementById('eMontoCuantia')?.value) || 0,
    cliente: document.getElementById('eCliente')?.value || null,
    abogadoAsignado: document.getElementById('eAbogado')?.value || usuario.id,
    creditoAutomatico: document.getElementById('eCreditoAutomatico')?.checked !== false,
    cantidadCuotas: Number(document.getElementById('eCantidadCuotas')?.value) || 3,
    frecuenciaCuotas: document.getElementById('eFrecuenciaCuotas')?.value || 'mensual',
    entregaInicial: Number(document.getElementById('eEntregaInicial')?.value) || 0,
  };

  const btn = document.getElementById('btnCrearExpedienteModal');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Guardando expediente...';
  }

  try {
    const resExp = await apiFetch('/expedientes', { method: 'POST', body: datos });
    const expId = resExp?.data?._id || resExp?._id;

    // Subir PDF o documento inicial si fue seleccionado
    const fileInput = document.getElementById('eArchivoInicial');
    const archivoInicial = fileInput?.files?.[0];
    if (archivoInicial && expId) {
      if (btn) btn.textContent = 'Indexando documento PDF con IA...';
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(archivoInicial);
        });

        await apiFetch(`/expedientes/${expId}/documentos`, {
          method: 'POST',
          body: {
            nombre: archivoInicial.name,
            tipo: archivoInicial.type || '',
            datos: base64,
          },
        });
      } catch (uploadErr) {
        console.warn('Error subiendo PDF inicial:', uploadErr.message);
      }
    }

    mostrarToast('Expediente creado y documentación registrada exitosamente.');
    if (fileInput) fileInput.value = '';
    cerrarModalExpediente();
    cargarExpedientes();
  } catch (err) {
    mostrarToast('Error al guardar expediente: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Crear Expediente';
    }
  }
}

/* ---------- Documentos adjuntos del expediente ---------- */
function tamanoArchivo(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function iconoDocumento(nombre) {
  const ext = (nombre.split('.').pop() || '').toUpperCase();
  return ext === 'PDF' ? '📕' : '📘';
}

async function cargarDocumentosExpediente(id) {
  const contenedor = document.getElementById('listaDocs');
  if (!contenedor) return;
  contenedor.innerHTML = 'Cargando documentos…';
  try {
    const docs = await apiFetch(`/expedientes/${id}/documentos`);
    contenedor.innerHTML = docs.length
      ? docs
          .map(
            (d) => `<div style="display:flex; align-items:center; gap:8px; padding:6px 8px; border:1px solid var(--borde); border-radius:8px; margin-bottom:6px; flex-wrap:wrap">
              <span style="font-size:1.1rem">${iconoDocumento(d.nombre)}</span>
              <span style="flex:1; min-width:120px"><strong>${d.nombre}</strong><br /><small style="color:var(--texto-suave)">${tamanoArchivo(d.tamano)} · ${formatoFecha(d.createdAt)}</small></span>
              <button class="btn-secundario" ${atributosAccionDelegada('descargarDocumentoExpediente', d._id)} style="padding:5px 8px;font-size:.75rem">⬇ Descargar</button>
              ${esAdmin ? `<button class="btn-peligro" ${atributosAccionDelegada('eliminarDocumentoExpediente', d._id)} style="padding:5px 8px;font-size:.75rem">🗑 Eliminar</button>` : ''}
            </div>`
          )
          .join('')
      : '<p style="color:var(--texto-suave)">Aún no hay documentos adjuntos.</p>';
  } catch (err) {
    contenedor.innerHTML = `<p style="color:var(--rojo)">Error: ${err.message}</p>`;
  }
}

async function subirDocumentoExpediente() {
  if (!expedienteActual) return;
  const input = document.getElementById('inputDocumento');
  const archivo = input.files && input.files[0];
  if (!archivo) return mostrarToast('Seleccione un archivo .doc, .docx o .pdf.');
  if (!/\.(doc|docx|pdf)$/i.test(archivo.name)) return mostrarToast('Solo se permiten archivos .doc, .docx o .pdf.');
  if (archivo.size > 15 * 1024 * 1024) return mostrarToast('El archivo supera el tamaño máximo de 15 MB.');

  const lector = new FileReader();
  lector.onload = async () => {
    try {
      const base64 = String(lector.result).split(',')[1];
      await apiFetch(`/expedientes/${expedienteActual._id}/documentos`, {
        method: 'POST',
        body: { nombre: archivo.name, tipo: archivo.type || '', datos: base64 },
      });
      input.value = '';
      cargarDocumentosExpediente(expedienteActual._id);
    } catch (err) {
      mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
    }
  };
  lector.onerror = () => mostrarToast('No se pudo leer el archivo.');
  lector.readAsDataURL(archivo);
}

async function descargarDocumentoExpediente(docId) {
  if (!expedienteActual) return;
  try {
    const data = await apiFetch(`/expedientes/${expedienteActual._id}/documentos/${docId}/descargar`);
    const binario = atob(data.base64);
    const arreglo = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i += 1) arreglo[i] = binario.charCodeAt(i);
    const blob = new Blob([arreglo], { type: data.tipo || 'application/octet-stream' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = data.nombre;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 4000);
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

async function eliminarDocumentoExpediente(docId) {
  if (!expedienteActual) return;
  if (!confirm('¿Eliminar este documento?')) return;
  try {
    await apiFetch(`/expedientes/${expedienteActual._id}/documentos/${docId}`, { method: 'DELETE' });
    cargarDocumentosExpediente(expedienteActual._id);
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

/* ---------- Gestor Dedicado de PDFs de Expediente ---------- */
let modalPDFExpedienteId = null;

async function abrirModalGestionPDF(expId, caratula) {
  modalPDFExpedienteId = expId;
  const titulo = document.getElementById('tituloModalPDF');
  const sub = document.getElementById('subtituloModalPDF');
  const modal = document.getElementById('modalGestionPDF');
  const input = document.getElementById('archivoPDFDirecto');
  if (input) input.value = '';

  if (titulo) titulo.textContent = 'Documentos y PDFs del Expediente';
  if (sub) sub.textContent = caratula || 'Causa seleccionada';
  if (modal) modal.classList.remove('oculto');

  await cargarPDFsModal(expId);
}

function cerrarModalGestionPDF() {
  const modal = document.getElementById('modalGestionPDF');
  if (modal) modal.classList.add('oculto');
  modalPDFExpedienteId = null;
}

async function cargarPDFsModal(expId) {
  const contenedor = document.getElementById('listaPDFsExpediente');
  if (!contenedor) return;
  contenedor.innerHTML = '<div style="padding:16px; text-align:center; color:var(--texto-muted)">⏳ Cargando archivos...</div>';

  try {
    const docs = await apiFetch(`/expedientes/${expId}/documentos`);
    if (!docs || !docs.length) {
      contenedor.innerHTML = `
        <div style="padding:24px; text-align:center; color:var(--texto-muted); background:var(--bg-subtle); border-radius:8px">
          <div style="font-size:1.8rem; margin-bottom:4px">📂</div>
          <strong>No hay archivos PDF o documentos adjuntos en este expediente.</strong>
          <p style="margin:4px 0 0; font-size:0.8rem">Haz clic en el cuadro superior para adjuntar el primer archivo.</p>
        </div>
      `;
      return;
    }

    contenedor.innerHTML = docs
      .map(
        (d) => `
        <div style="display:flex; align-items:center; gap:10px; padding:10px 12px; border:1px solid var(--borde); border-radius:8px; margin-bottom:8px; background:#FFFFFF; flex-wrap:wrap">
          <span style="font-size:1.4rem">${iconoDocumento(d.nombre)}</span>
          <div style="flex:1; min-width:180px">
            <strong style="color:var(--texto); font-size:0.88rem; display:block; word-break:break-all">${d.nombre}</strong>
            <small style="color:var(--texto-muted); font-size:0.75rem">${tamanoArchivo(d.tamano)} &bull; ${formatoFecha(d.createdAt)}</small>
            ${d.resumenIA ? `<p style="margin:4px 0 0; font-size:0.75rem; color:var(--azul-primary); line-height:1.3">💡 ${d.resumenIA.slice(0, 160)}...</p>` : ''}
          </div>
          <div style="display:flex; gap:6px; align-items:center">
            <button class="boton btn-secundario btn-sm" ${atributosAccionDelegada('descargarDocumentoExpedienteDirecto', expId, d._id, d.nombre)}>
              ⬇ Descargar
            </button>
            <button class="boton btn-sm" ${atributosAccionDelegada('eliminarPDFModal', expId, d._id)} style="background:#dc2626; color:#fff; border:none; padding:5px 8px; border-radius:6px; cursor:pointer;">
              🗑️
            </button>
          </div>
        </div>
      `
      )
      .join('');
  } catch (err) {
    contenedor.innerHTML = `<div style="padding:16px; color:#DC2626; text-align:center">Error al cargar documentos: ${err.message}</div>`;
  }
}

async function subirPDFSeleccionado() {
  if (!modalPDFExpedienteId) return;
  const input = document.getElementById('archivoPDFDirecto');
  const archivo = input?.files?.[0];
  if (!archivo) return;

  if (!/\.(pdf|doc|docx|txt|jpg|png)$/i.test(archivo.name)) {
    return mostrarToast('Formato de archivo no soportado. Seleccione un archivo .pdf, .doc o .docx.');
  }

  if (archivo.size > 25 * 1024 * 1024) {
    return mostrarToast('El archivo supera el límite máximo de 25 MB.');
  }

  const contenedor = document.getElementById('listaPDFsExpediente');
  if (contenedor) {
    contenedor.insertAdjacentHTML(
      'afterbegin',
      '<div id="avisoSubiendo" style="padding:10px 14px; background:#EFF6FF; border:1px solid #DBEAFE; color:#1D4ED8; border-radius:8px; margin-bottom:8px; font-size:0.83rem">⏳ Subiendo y procesando "' +
        archivo.name +
        '"...</div>'
    );
  }

  try {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(archivo);
    });

    await apiFetch(`/expedientes/${modalPDFExpedienteId}/documentos`, {
      method: 'POST',
      body: { nombre: archivo.name, tipo: archivo.type || '', datos: base64 },
    });

    input.value = '';
    await cargarPDFsModal(modalPDFExpedienteId);
    cargarExpedientes();
  } catch (err) {
    mostrarToast('Error al subir documento: ' + err.message);
    await cargarPDFsModal(modalPDFExpedienteId);
  }
}

async function descargarDocumentoExpedienteDirecto(expId, docId, nombre) {
  try {
    const res = await apiFetch(`/expedientes/${expId}/documentos/${docId}/descargar`);
    const data = res?.data || res;
    if (!data || !data.base64) throw new Error('No se pudo obtener el archivo.');

    const binario = atob(data.base64);
    const arreglo = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) arreglo[i] = binario.charCodeAt(i);
    const blob = new Blob([arreglo], { type: data.tipo || 'application/pdf' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = data.nombre || nombre || 'documento.pdf';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 4000);
  } catch (err) {
    mostrarToast('Error descargando documento: ' + err.message);
  }
}

async function eliminarPDFModal(expId, docId) {
  if (!confirm('¿Deseas eliminar este documento del expediente?')) return;
  try {
    await apiFetch(`/expedientes/${expId}/documentos/${docId}`, { method: 'DELETE' });
    await cargarPDFsModal(expId);
    cargarExpedientes();
  } catch (err) {
    mostrarToast('Error al eliminar: ' + err.message);
  }
}

/* ---------- Sincronización con Portal CSJ (Judisoft) ---------- */
async function verificarEstadoCSJ() {
  try {
    const res = await apiFetch('/expedientes/csj/credenciales');
    const est = res?.data || res || {};
    const usuarioVal = est?.credenciales?.usuario || est?.usuarioCSJ || est?.usuario || '';
    const conectado = Boolean(est?.conectado || est?.tieneCredenciales || usuarioVal);

    const badge = document.getElementById('csjBadgeEstado');
    const txt = document.getElementById('txtEstadoCSJ');

    if (conectado) {
      if (badge) {
        badge.textContent = `Conectado (${usuarioVal})`;
        badge.className = 'badge badge-success';
      }
      if (txt) txt.textContent = `CSJ Conectado (${est?.totalExpedientesCSJ || 0})`;
      const u = document.getElementById('csjUsuario');
      const m = document.getElementById('csjMatricula');
      if (u && usuarioVal) u.value = usuarioVal;
      if (m && (est?.matriculaCSJ || est?.credenciales?.matricula)) {
        m.value = est.matriculaCSJ || est.credenciales.matricula;
      }
    } else {
      if (badge) {
        badge.textContent = 'No vinculado';
        badge.className = 'badge badge-warning';
      }
      if (txt) txt.textContent = 'Vincular CSJ';
    }
  } catch (err) {
    console.warn('[CSJ] Error consultando estado:', err?.message || err);
  }
}

function abrirModalCSJ() {
  verificarEstadoCSJ();
  document.getElementById('modalCSJ')?.classList.remove('oculto');
}

function cerrarModalCSJ() {
  document.getElementById('modalCSJ')?.classList.add('oculto');
}

async function guardarCredencialesCSJ() {
  const usuarioCSJ = document.getElementById('csjUsuario')?.value?.trim();
  const passwordCSJ = document.getElementById('csjPassword')?.value;
  const matriculaCSJ = document.getElementById('csjMatricula')?.value?.trim();

  if (!usuarioCSJ || !passwordCSJ) {
    mostrarToast('Ingresa el usuario y la contraseña del portal CSJ.');
    return;
  }

  try {
    await apiFetch('/expedientes/csj/credenciales', {
      method: 'POST',
      body: { usuarioCSJ, passwordCSJ, matriculaCSJ },
    });
    mostrarToast('¡Credenciales de la CSJ vinculadas exitosamente con cifrado AES-256!');
    verificarEstadoCSJ();
  } catch (err) {
    mostrarToast(`Error: ${err?.message || err}`);
  }
}

async function ejecutarSincronizacionCSJ() {
  const btn = document.getElementById('btnSincronizarAhora');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Sincronizando causas...';
  }

  try {
    const res = await apiFetch('/expedientes/csj/sincronizar', { method: 'POST' });
    const data = res?.data || res || {};
    if (data.disponible === false) {
      mostrarToast(data.mensaje || 'La sincronización automática con el Portal CSJ no está disponible actualmente.');
    } else {
      mostrarToast(`¡Sincronización completada! ${data.total || 0} causas procesadas (${data.sincronizados || 0} actualizadas, ${data.creados || 0} nuevas).`);
    }
    cerrarModalCSJ();
    cargarExpedientes();
    verificarEstadoCSJ();
  } catch (err) {
    mostrarToast(`Error al sincronizar: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '⚡ Sincronizar Ahora';
    }
  }
}

/* ---------- Compartición de Expedientes (Administración & Roles) ---------- */
let expedienteACompartirId = null;
let abogadosDisponiblesMemoria = [];

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function abrirModalCompartir(id, caratula) {
  expedienteACompartirId = id;
  const modal = document.getElementById('modalCompartirExpediente');
  const txtTitulo = document.getElementById('compCaratulaTitulo');
  const inputId = document.getElementById('compExpedienteId');
  if (inputId) inputId.value = id;
  if (txtTitulo) txtTitulo.textContent = `🔗 Compartir: ${caratula ? caratula.slice(0, 45) + '...' : 'Causa Judicial'}`;

  if (modal) modal.classList.remove('oculto');

  try {
    if (!abogadosDisponiblesMemoria.length) {
      const usuarios = await apiFetch('/usuarios/compartibles').catch(() => []);
      abogadosDisponiblesMemoria = (usuarios || []).filter((u) => u.activo !== false);
    }

    const select = document.getElementById('compSelectAbogado');
    if (select) {
      select.innerHTML =
        '<option value="">-- Seleccionar Abogado --</option>' +
        abogadosDisponiblesMemoria
          .map((u) => `<option value="${u._id}">${u.nombre} (${u.email || u.rol})</option>`)
          .join('');
    }

    await recargarListaUsuariosCompartidos(id);
  } catch (err) {
    console.warn('[Compartir] Error preparando modal:', err);
  }
}

async function recargarListaUsuariosCompartidos(expedienteId) {
  const cont = document.getElementById('compListaUsuarios');
  if (!cont) return;

  try {
    const res = await apiFetch(`/expedientes/${expedienteId}`);
    const exp = res?.data || res;
    const compartidos = exp?.compartidoCon || [];

    if (!compartidos.length) {
      cont.innerHTML = `
        <div style="padding:14px; text-align:center; color:var(--texto-muted); font-size:0.85rem; background:var(--bg-subtle); border-radius:8px;">
          Este expediente aún no ha sido compartido con ningún otro profesional.
        </div>`;
      return;
    }

    cont.innerHTML = compartidos
      .map((u) => {
        const uId = u._id || u;
        const nombre = u.nombre || 'Abogado de la firma';
        const email = u.email ? `(${u.email})` : '';
        return `
        <div style="display:flex; justify-content:space-between; align-items:center; background:var(--bg-subtle); border:1px solid var(--borde); padding:8px 12px; border-radius:6px;">
          <div>
            <span style="font-weight:600; font-size:0.88rem; color:var(--texto);">${escapeHtml(nombre)}</span>
            <span style="font-size:0.78rem; color:var(--texto-muted); margin-left:4px;">${escapeHtml(email)}</span>
          </div>
          <button class="boton btn-sm" ${atributosAccionDelegada('ejecutarRevocarComparticion', uId)} style="background:#dc2626; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:0.75rem; cursor:pointer;" title="Revocar acceso">
            ✕ Quitar
          </button>
        </div>`;
      })
      .join('');
  } catch (err) {
    cont.innerHTML = `<div style="color:#f87171; font-size:0.85rem;">Error cargando permisos: ${err.message}</div>`;
  }
}

function cerrarModalCompartir() {
  const modal = document.getElementById('modalCompartirExpediente');
  if (modal) modal.classList.add('oculto');
  expedienteACompartirId = null;
}

async function ejecutarCompartirExpediente() {
  if (!expedienteACompartirId) return;
  const select = document.getElementById('compSelectAbogado');
  const usuarioId = select?.value;

  if (!usuarioId) {
    mostrarToast('Por favor selecciona un abogado de la lista.');
    return;
  }

  try {
    await apiFetch(`/expedientes/${expedienteACompartirId}/compartir`, {
      method: 'POST',
      body: { usuarioId },
    });
    mostrarToast('¡Expediente compartido exitosamente!');
    if (select) select.value = '';
    await recargarListaUsuariosCompartidos(expedienteACompartirId);
    cargarExpedientes();
  } catch (err) {
    mostrarToast('Error al compartir expediente: ' + err.message);
  }
}

async function ejecutarRevocarComparticion(usuarioId) {
  if (!expedienteACompartirId || !usuarioId) return;
  if (!confirm('¿Deseas revocar el acceso a este profesional para esta causa?')) return;

  try {
    await apiFetch(`/expedientes/${expedienteACompartirId}/compartir/${usuarioId}`, {
      method: 'DELETE',
    });
    await recargarListaUsuariosCompartidos(expedienteACompartirId);
    cargarExpedientes();
  } catch (err) {
    mostrarToast('Error al revocar acceso: ' + err.message);
  }
}

cargarSelects().then(() => {
  cargarExpedientes();
  verificarEstadoCSJ();
}).catch((err) => mostrarToast(err.message, { tipo: 'error', duracion: 7000 }));

// ---- Memoria IA (.md) dentro de la ficha del expediente ----
document.getElementById('btnRetomarMemoriaIA')?.addEventListener('click', retomarChatMemoriaIA);
document.getElementById('btnDescargarMemoriaIA')?.addEventListener('click', () => descargarMemoriaIAExpediente('memoria'));
document.getElementById('btnDescargarHistorialIA')?.addEventListener('click', () => descargarMemoriaIAExpediente('historial'));
