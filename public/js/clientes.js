requerirSesion();
renderBarraLateral('clientes');
const esAdmin = ocultarAccionesAdmin();

let temporizadorBusqueda = null;

async function cargarClientes(buscar = '') {
  const clientes = await apiFetch(`/clientes${buscar ? `?buscar=${encodeURIComponent(buscar)}` : ''}`);
  document.getElementById('tablaClientes').innerHTML = clientes.length
    ? clientes
        .map(
          (c) => `<tr>
            <td><strong>${escapeHtml(c.nombreCompleto)}</strong></td>
            <td>${escapeHtml(c.cedula)}</td>
            <td>${escapeHtml(c.telefono)}</td>
            <td>${escapeHtml(c.direccion || '—')}</td>
            <td>
              <div class="sj-acciones">
                ${esAdmin
                  ? `<button class="btn-secundario btn-sm" ${atributosAccionDelegada('editarCliente', c)}>Editar</button>
                     <button class="btn-peligro btn-sm" ${atributosAccionDelegada('eliminarCliente', c._id)}>Eliminar</button>`
                  : '—'}
              </div>
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="5">No hay clientes registrados todavía.</td></tr>';
}

function buscarClientes() {
  clearTimeout(temporizadorBusqueda);
  const valor = document.getElementById('buscador').value;
  temporizadorBusqueda = setTimeout(() => cargarClientes(valor), 300);
}

function abrirModalCliente() {
  document.getElementById('tituloModalCliente').textContent = 'Nuevo cliente';
  document.getElementById('clienteId').value = '';
  ['fNombre', 'fCedula', 'fTelefono', 'fDireccion'].forEach((id) => (document.getElementById(id).value = ''));
  document.getElementById('modalCliente').classList.remove('oculto');
}

function editarCliente(cliente) {
  document.getElementById('tituloModalCliente').textContent = 'Editar cliente';
  document.getElementById('clienteId').value = cliente._id;
  document.getElementById('fNombre').value = cliente.nombreCompleto;
  document.getElementById('fCedula').value = cliente.cedula;
  document.getElementById('fTelefono').value = cliente.telefono;
  document.getElementById('fDireccion').value = cliente.direccion || '';
  document.getElementById('modalCliente').classList.remove('oculto');
}

function cerrarModalCliente() {
  document.getElementById('modalCliente').classList.add('oculto');
}

async function guardarCliente() {
  const id = document.getElementById('clienteId').value;
  const datos = {
    nombreCompleto: document.getElementById('fNombre').value,
    cedula: document.getElementById('fCedula').value,
    telefono: document.getElementById('fTelefono').value,
    direccion: document.getElementById('fDireccion').value,
  };

  try {
    await apiFetch(id ? `/clientes/${id}` : '/clientes', { method: id ? 'PUT' : 'POST', body: datos });
    cerrarModalCliente();
    cargarClientes();
    mostrarToast(id ? 'Cliente actualizado correctamente.' : 'Cliente registrado correctamente.', {
      tipo: 'exito',
    });
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

async function eliminarCliente(id) {
  if (!confirm('¿Eliminar este cliente?')) return;
  try {
    await apiFetch(`/clientes/${id}`, { method: 'DELETE' });
    cargarClientes();
    mostrarToast('Cliente eliminado.', { tipo: 'exito' });
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

// ---------------------------------------------------------------------------
// Selector segmentado Persona física / jurídica.
// Solo adapta etiquetas y ayudas visuales: el payload enviado al backend sigue
// siendo exactamente { nombreCompleto, cedula, telefono, direccion }.
// ---------------------------------------------------------------------------
const ETIQUETAS_TIPO_CLIENTE = {
  fisica: {
    nombre: 'Nombre y apellido',
    nombrePlaceholder: 'Ej: Juan Pérez',
    documento: 'Cédula de identidad',
    documentoPlaceholder: 'Ej: 3.456.789',
  },
  juridica: {
    nombre: 'Razón social',
    nombrePlaceholder: 'Ej: Inversiones del Este S.A.',
    documento: 'RUC',
    documentoPlaceholder: 'Ej: 80012345-6',
  },
};

function aplicarTipoCliente(tipo) {
  const configuracion = ETIQUETAS_TIPO_CLIENTE[tipo] || ETIQUETAS_TIPO_CLIENTE.fisica;
  const labelNombre = document.getElementById('labelNombreCliente');
  const labelDocumento = document.getElementById('labelDocumentoCliente');
  const campoNombre = document.getElementById('fNombre');
  const campoDocumento = document.getElementById('fCedula');

  if (labelNombre) labelNombre.textContent = configuracion.nombre;
  if (labelDocumento) labelDocumento.textContent = configuracion.documento;
  if (campoNombre) campoNombre.placeholder = configuracion.nombrePlaceholder;
  if (campoDocumento) campoDocumento.placeholder = configuracion.documentoPlaceholder;

  document.querySelectorAll('[data-tipo-cliente]').forEach((boton) => {
    boton.setAttribute('aria-pressed', String(boton.dataset.tipoCliente === tipo));
  });
}

document.querySelectorAll('[data-tipo-cliente]').forEach((boton) => {
  boton.addEventListener('click', () => aplicarTipoCliente(boton.dataset.tipoCliente));
});

// Enlazado de la vista: sin manejadores inline, tolerante a CSP estricta.
document.getElementById('buscador')?.addEventListener('input', buscarClientes);
document.querySelectorAll('[data-abrir-modal-cliente]').forEach((boton) => {
  boton.addEventListener('click', abrirModalCliente);
});
document.querySelectorAll('[data-cerrar-modal-cliente]').forEach((boton) => {
  boton.addEventListener('click', cerrarModalCliente);
});
document.querySelectorAll('[data-guardar-cliente]').forEach((boton) => {
  boton.addEventListener('click', guardarCliente);
});

// La búsqueda global (Ctrl + K) puede llegar como parámetro de URL.
const busquedaDesdeURL = new URLSearchParams(window.location.search).get('buscar');
if (busquedaDesdeURL) {
  const campoBusqueda = document.getElementById('buscador');
  if (campoBusqueda) campoBusqueda.value = busquedaDesdeURL;
}

cargarClientes(busquedaDesdeURL || '').catch((err) =>
  mostrarToast(err.message, { tipo: 'error', duracion: 7000 })
);
