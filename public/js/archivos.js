requerirSesion();
renderBarraLateral('archivos');
const esAdmin = ocultarAccionesAdmin();

let archivos = [];

function pintarTabla() {
  const q = (document.getElementById('buscador').value || '').toLowerCase();
  const filtrados = archivos.filter((a) =>
    [a.nombre || '', a.ubicacion || ''].join(' ').toLowerCase().includes(q)
  );

  document.getElementById('tablaArchivos').innerHTML = filtrados.length
    ? filtrados
        .map(
          (a) => `<tr class="archivo-fila-tarjeta">
            <td data-label="Carpeta / caso"><strong>${escapeHtml(a.nombre || '—')}</strong></td>
            <td data-label="Ubicación física">${escapeHtml(a.ubicacion || '—')}</td>
            <td data-label="Fecha de registro">${formatoFecha(a.createdAt)}</td>
            <td data-label="Acciones">
              <div class="sj-acciones">
                ${esAdmin
                  ? `<button class="btn-secundario btn-sm" ${atributosAccionDelegada('editarArchivo', a)}>Editar</button>
                     <button class="btn-peligro btn-sm" ${atributosAccionDelegada('eliminarArchivo', a._id)}>Eliminar</button>`
                  : '—'}
              </div>
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="4">No hay archivos registrados todavía.</td></tr>';

  const contador = document.getElementById('contadorArchivos');
  if (contador) contador.textContent = `${filtrados.length} de ${archivos.length} legajos`;
}

async function cargarArchivos() {
  archivos = await apiFetch('/archivos');
  pintarTabla();
}

function abrirModalArchivo() {
  document.getElementById('tituloModalArchivo').textContent = 'Registrar archivo';
  document.getElementById('archivoId').value = '';
  document.getElementById('afNombre').value = '';
  document.getElementById('afUbicacion').value = '';
  document.getElementById('modalArchivo').classList.remove('oculto');
}

function editarArchivo(archivo) {
  document.getElementById('tituloModalArchivo').textContent = 'Editar archivo';
  document.getElementById('archivoId').value = archivo._id;
  document.getElementById('afNombre').value = archivo.nombre || '';
  document.getElementById('afUbicacion').value = archivo.ubicacion || '';
  document.getElementById('modalArchivo').classList.remove('oculto');
}

function cerrarModalArchivo() {
  document.getElementById('modalArchivo').classList.add('oculto');
}

async function guardarArchivo() {
  const id = document.getElementById('archivoId').value;
  const datos = {
    nombre: document.getElementById('afNombre').value,
    ubicacion: document.getElementById('afUbicacion').value,
  };

  try {
    await apiFetch(id ? `/archivos/${id}` : '/archivos', { method: id ? 'PUT' : 'POST', body: datos });
    cerrarModalArchivo();
    cargarArchivos();
    mostrarToast(id ? 'Registro de archivo actualizado.' : 'Archivo registrado correctamente.', {
      tipo: 'exito',
    });
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

async function eliminarArchivo(id) {
  if (!confirm('¿Eliminar este registro de archivo?')) return;
  try {
    await apiFetch(`/archivos/${id}`, { method: 'DELETE' });
    cargarArchivos();
    mostrarToast('Registro de archivo eliminado.', { tipo: 'exito' });
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

cargarArchivos().catch((err) => mostrarToast(err.message, { tipo: 'error', duracion: 7000 }));

// Enlazado de la vista: sin manejadores inline, tolerante a CSP estricta.
document.getElementById('buscador')?.addEventListener('input', pintarTabla);
document.querySelectorAll('[data-abrir-modal-archivo]').forEach((boton) => {
  boton.addEventListener('click', abrirModalArchivo);
});
document.querySelectorAll('[data-cerrar-modal-archivo]').forEach((boton) => {
  boton.addEventListener('click', cerrarModalArchivo);
});
document.querySelectorAll('[data-guardar-archivo]').forEach((boton) => {
  boton.addEventListener('click', guardarArchivo);
});
