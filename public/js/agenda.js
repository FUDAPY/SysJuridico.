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

  let html = nombresDias.map((d) => `<div class="cabecera-cal">${d}</div>`).join('');
  for (let i = 0; i < primerDiaSemana; i += 1) html += '<div></div>';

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
    html += `<div class="dia-cal">
      <div class="numero">${dia}</div>
      ${eventosDelDia
        .map(
          (e) =>
            `<div class="evento" title="${escapeHtml(e.titulo)}" ${atributosAccionDelegada('verEvento', e)}>${new Date(e.fechaInicio).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' })} ${escapeHtml(e.titulo)}</div>`
        )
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
