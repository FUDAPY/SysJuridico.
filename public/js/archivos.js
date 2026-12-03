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
            <td data-label="Carpeta / caso"><strong>${a.nombre || '—'}</strong></td>
            <td data-label="Ubicación física">${a.ubicacion || '—'}</td>
            <td data-label="Fecha de registro">${formatoFecha(a.createdAt)}</td>
            <td data-label="Acciones">
              ${esAdmin
                ? `<button class="btn-secundario" ${atributosAccionDelegada('editarArchivo', a)}>Editar</button>
                   <button class="btn-peligro" ${atributosAccionDelegada('eliminarArchivo', a._id)}>Eliminar</button>`
                : '—'}
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="4">No hay archivos registrados.</td></tr>';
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
  } catch (err) {
    alert(err.message);
  }
}

async function eliminarArchivo(id) {
  if (!confirm('¿Eliminar este registro de archivo?')) return;
  try {
    await apiFetch(`/archivos/${id}`, { method: 'DELETE' });
    cargarArchivos();
  } catch (err) {
    alert(err.message);
  }
}

cargarArchivos().catch((err) => alert(err.message));
