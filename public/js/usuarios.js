if (!esAdministrador()) {
  window.location.href = '/index.html';
  throw new Error('Acceso restringido a administradores.');
}
requerirSesion();
renderBarraLateral('usuarios');

async function cargarUsuarios() {
  const usuarios = await apiFetch('/usuarios');
  document.getElementById('tablaUsuarios').innerHTML = usuarios.length
    ? usuarios
        .map(
          (u) => `<tr>
            <td><strong>${escapeHtml(u.nombre)}</strong></td>
            <td>${escapeHtml(u.email)}</td>
            <td><span class="badge ${u.rol === 'admin' ? 'badge-dorado' : 'badge-azul'}">${escapeHtml(u.rol)}</span></td>
            <td><span class="badge ${u.activo ? 'badge-verde' : 'badge-rojo'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td>
            <td>
              <div class="sj-acciones">
                <button class="btn-secundario btn-sm" ${atributosAccionDelegada('alternarActivo', u._id, !u.activo)}>${u.activo ? 'Desactivar' : 'Activar'}</button>
                <button class="btn-peligro btn-sm" ${atributosAccionDelegada('eliminarUsuario', u._id)}>Eliminar</button>
              </div>
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="5">Todavía no hay usuarios registrados.</td></tr>';
}

function abrirModalUsuario() {
  document.getElementById('modalUsuario').classList.remove('oculto');
}
function cerrarModalUsuario() {
  document.getElementById('modalUsuario').classList.add('oculto');
}

async function guardarUsuario() {
  try {
    await apiFetch('/usuarios', {
      method: 'POST',
      body: {
        nombre: document.getElementById('uNombre').value,
        email: document.getElementById('uEmail').value,
        password: document.getElementById('uPassword').value,
        rol: document.getElementById('uRol').value,
      },
    });
    cerrarModalUsuario();
    cargarUsuarios();
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

async function alternarActivo(id, nuevoEstado) {
  try {
    await apiFetch(`/usuarios/${id}`, { method: 'PUT', body: { activo: nuevoEstado } });
    cargarUsuarios();
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

async function eliminarUsuario(id) {
  if (!confirm('¿Eliminar este usuario?')) return;
  try {
    await apiFetch(`/usuarios/${id}`, { method: 'DELETE' });
    cargarUsuarios();
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

cargarUsuarios().catch((err) => mostrarToast(err.message, { tipo: 'error', duracion: 7000 }));

// Enlazado de la vista: sin manejadores inline, tolerante a CSP estricta.
document.querySelectorAll('[data-abrir-modal-usuario]').forEach((boton) => {
  boton.addEventListener('click', abrirModalUsuario);
});
document.querySelectorAll('[data-cerrar-modal-usuario]').forEach((boton) => {
  boton.addEventListener('click', cerrarModalUsuario);
});
document.querySelectorAll('[data-guardar-usuario]').forEach((boton) => {
  boton.addEventListener('click', guardarUsuario);
});
