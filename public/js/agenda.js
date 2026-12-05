requerirSesion();
renderBarraLateral('agenda');
const esAdmin = ocultarAccionesAdmin();

let fechaActual = new Date();
let eventosDelMes = [];

async function cargarMes() {
  const anio = fechaActual.getFullYear();
  const mes = fechaActual.getMonth();
  const desde = new Date(anio, mes, 1);
  const hasta = new Date(anio, mes + 1, 0, 23, 59, 59);

  document.getElementById('tituloMes').textContent = fechaActual.toLocaleDateString('es-PY', {
    month: 'long',
    year: 'numeric',
  });

  eventosDelMes = await apiFetch(`/agenda?desde=${desde.toISOString()}&hasta=${hasta.toISOString()}`);
  pintarCalendario(anio, mes);
}

function pintarCalendario(anio, mes) {
  const contenedor = document.getElementById('calendario');
  const nombresDias = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const primerDiaSemana = new Date(anio, mes, 1).getDay();
  const diasEnMes = new Date(anio, mes + 1, 0).getDate();
  const TIPOS_CALENDARIO = ['audiencia', 'vencimiento', 'reunion', 'compromiso', 'otro'];

  let html = nombresDias.map((d) => `<div class="sj-cal-dow">${d}</div>`).join('');
  for (let i = 0; i < primerDiaSemana; i += 1) html += '<div class="sj-cal-celda sj-cal-celda--vacia"></div>';

  for (let dia = 1; dia <= diasEnMes; dia += 1) {
    // Compara año, mes y día: evita arrastrar eventos de otros meses que
    // compartan el mismo número de día (bug de calendario).
    const eventosDelDia = eventosDelMes.filter((e) => {
      const fecha = new Date(e.fechaInicio);
      return (
        fecha.getFullYear() === anio &&
        fecha.getMonth() === mes &&
        fecha.getDate() === dia
      );
    });
    html += `<div class="sj-cal-celda">
      <div class="sj-cal-num">${dia}</div>
      ${eventosDelDia
        .map((e) => {
          const tipo = String(e.tipo || 'otro').toLowerCase();
          const claseTipo = TIPOS_CALENDARIO.includes(tipo) ? tipo : 'otro';
          const hora = new Date(e.fechaInicio).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
          return `<button type="button" class="sj-cal-evento sj-cal-evento--${claseTipo}" title="${escapeHtml(e.titulo)}" ${atributosAccionDelegada('verEvento', e)}>${hora} ${escapeHtml(e.titulo)}</button>`;
        })
        .join('')}
    </div>`;
  }

  contenedor.innerHTML = html;
}

function verEvento(evento) {
  const lugar = evento.lugar || 'N/D';
  const descripcion = evento.descripcion ? ` — ${evento.descripcion}` : '';
  mostrarToast(`${evento.titulo} · ${evento.tipo} · ${lugar}${descripcion}`, {
    tipo: 'info',
    duracion: 6000,
  });
}

function cambiarMes(delta) {
  fechaActual.setMonth(fechaActual.getMonth() + delta);
  cargarMes();
}

function abrirModalEvento() {
  document.getElementById('modalEvento').classList.remove('oculto');
}
function cerrarModalEvento() {
  document.getElementById('modalEvento').classList.add('oculto');
}

async function guardarEvento() {
  try {
    await apiFetch('/agenda', {
      method: 'POST',
      body: {
        titulo: document.getElementById('evTitulo').value,
        tipo: document.getElementById('evTipo').value,
        fechaInicio: document.getElementById('evFechaInicio').value,
        lugar: document.getElementById('evLugar').value,
        descripcion: document.getElementById('evDescripcion').value,
      },
    });
    cerrarModalEvento();
    cargarMes();
    mostrarToast('Audiencia/plazo agendado correctamente.', { tipo: 'exito' });
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

cargarMes().catch((err) => mostrarToast(err.message, { tipo: 'error', duracion: 7000 }));

// Enlazado de la vista: sin manejadores inline, tolerante a CSP estricta.
document.querySelectorAll('[data-abrir-modal-evento]').forEach((boton) => {
  boton.addEventListener('click', abrirModalEvento);
});
document.querySelectorAll('[data-cerrar-modal-evento]').forEach((boton) => {
  boton.addEventListener('click', cerrarModalEvento);
});
document.querySelectorAll('[data-guardar-evento]').forEach((boton) => {
  boton.addEventListener('click', guardarEvento);
});
document.querySelectorAll('[data-cambiar-mes]').forEach((boton) => {
  boton.addEventListener('click', () => cambiarMes(Number(boton.dataset.cambiarMes) || 0));
});
