requerirSesion();
renderBarraLateral('requisitos');
const esAdmin = ocultarAccionesAdmin();

let requisitos = [];

function pintarTabla() {
  const q = (document.getElementById('buscador').value || '').toLowerCase();
  const filtrados = requisitos.filter((r) =>
    [r.titulo || '', r.categoria || ''].join(' ').toLowerCase().includes(q)
  );

  document.getElementById('tablaRequisitos').innerHTML = filtrados.length
    ? filtrados
        .map(
          (r) => `<tr>
            <td><strong>${r.titulo || '—'}</strong></td>
            <td>${r.categoria || '—'}</td>
            <td class="sj-monto">${formatoGs(r.costo)}</td>
            <td class="sj-celda-texto">${r.requisitos || '—'}</td>
            <td>
              <div class="sj-acciones">
                ${esAdmin
                  ? `<button class="btn-secundario btn-sm" ${atributosAccionDelegada('editarRequisito', r)}>Editar</button>
                     <button class="btn-peligro btn-sm" ${atributosAccionDelegada('eliminarRequisito', r._id)}>Eliminar</button>`
                  : '—'}
              </div>
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="5">No hay requisitos para los filtros seleccionados.</td></tr>';

  const contador = document.getElementById('contadorRequisitos');
  if (contador) contador.textContent = `${filtrados.length} de ${requisitos.length} trámites`;
}

async function cargarRequisitos() {
  requisitos = await apiFetch('/requisitos');
  pintarTabla();
}

function abrirModalRequisito() {
  document.getElementById('tituloModalRequisito').textContent = 'Nuevo requisito';
  document.getElementById('requisitoId').value = '';
  ['rqTitulo', 'rqCategoria', 'rqCosto', 'rqRequisitos'].forEach((id) => (document.getElementById(id).value = ''));
  document.getElementById('modalRequisito').classList.remove('oculto');
}

function editarRequisito(requisito) {
  document.getElementById('tituloModalRequisito').textContent = 'Editar requisito';
  document.getElementById('requisitoId').value = requisito._id;
  document.getElementById('rqTitulo').value = requisito.titulo || '';
  document.getElementById('rqCategoria').value = requisito.categoria || '';
  document.getElementById('rqCosto').value = requisito.costo || 0;
  document.getElementById('rqRequisitos').value = requisito.requisitos || '';
  document.getElementById('modalRequisito').classList.remove('oculto');
}

function cerrarModalRequisito() {
  document.getElementById('modalRequisito').classList.add('oculto');
}

async function guardarRequisito() {
  const id = document.getElementById('requisitoId').value;
  const datos = {
    titulo: document.getElementById('rqTitulo').value,
    categoria: document.getElementById('rqCategoria').value,
    costo: Number(document.getElementById('rqCosto').value) || 0,
    requisitos: document.getElementById('rqRequisitos').value,
  };

  try {
    await apiFetch(id ? `/requisitos/${id}` : '/requisitos', { method: id ? 'PUT' : 'POST', body: datos });
    cerrarModalRequisito();
    cargarRequisitos();
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

async function eliminarRequisito(id) {
  if (!confirm('¿Eliminar este requisito?')) return;
  try {
    await apiFetch(`/requisitos/${id}`, { method: 'DELETE' });
    cargarRequisitos();
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

cargarRequisitos().catch((err) => mostrarToast(err.message, { tipo: 'error', duracion: 7000 }));

// Enlazado de la vista: sin manejadores inline, tolerante a CSP estricta.
document.getElementById('buscador')?.addEventListener('input', pintarTabla);
document.querySelectorAll('[data-abrir-modal-requisito]').forEach((boton) => {
  boton.addEventListener('click', abrirModalRequisito);
});
document.querySelectorAll('[data-cerrar-modal-requisito]').forEach((boton) => {
  boton.addEventListener('click', cerrarModalRequisito);
});
document.querySelectorAll('[data-guardar-requisito]').forEach((boton) => {
  boton.addEventListener('click', guardarRequisito);
});
