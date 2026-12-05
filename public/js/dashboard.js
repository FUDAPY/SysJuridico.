const { usuario } = requerirSesion();
renderBarraLateral('resumen');

// Reloj en tiempo real para el badge "Actualizado HH:MM a.m./p.m."
function actualizarReloj() {
  const elHora = document.getElementById('valHora');
  if (elHora) {
    const ahora = new Date();
    elHora.textContent = ahora.toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
  }
}
setInterval(actualizarReloj, 60000);
actualizarReloj();

let todosLosExpedientes = [];
let vistaFinancieraActiva = false;

// Cargar estadísticas y causas
async function inicializarInicio() {
  try {
    const [expedientes, dashData] = await Promise.all([
      apiFetch('/expedientes'),
      apiFetch('/dashboard').catch(() => null),
    ]);

    todosLosExpedientes = expedientes || [];

    // Cantidades de causas
    const totalCausas = todosLosExpedientes.length;
    const elCausas = document.getElementById('cantCausasActivas');
    if (elCausas) elCausas.textContent = totalCausas;
    const elSeg = document.getElementById('cantSeguimiento');
    if (elSeg) elSeg.textContent = totalCausas;

    // Calcular KPIs
    const hoy = new Date().toDateString();
    const novedadesHoy = todosLosExpedientes.filter((e) => new Date(e.updatedAt || e.createdAt).toDateString() === hoy).length;
    const enCaducidad = todosLosExpedientes.filter((e) => {
      const diasInactivo = (Date.now() - new Date(e.updatedAt || e.createdAt).getTime()) / (1000 * 60 * 60 * 24);
      return diasInactivo > 90 && e.estado !== 'archivado' && e.estado !== 'finalizado';
    }).length;
    const paraImpulsar = todosLosExpedientes.filter((e) => e.estado === 'activo' || e.estado === 'en_proceso').length;

    const elKpiNov = document.getElementById('kpiNovedades');
    if (elKpiNov) elKpiNov.textContent = novedadesHoy;
    const elKpiCad = document.getElementById('kpiCaducidad');
    if (elKpiCad) elKpiCad.textContent = enCaducidad;
    const elKpiPlazos = document.getElementById('kpiPlazos');
    if (elKpiPlazos) elKpiPlazos.textContent = dashData?.plazosPorVencer || 0;
    const elKpiImp = document.getElementById('kpiImpulsar');
    if (elKpiImp) elKpiImp.textContent = paraImpulsar;

    // Actualizaciones recientes (Llevan directo a la Agenda/Calendario al pulsar)
    const zonaAct = document.getElementById('zonaUltimasActuaciones');
    const cantUlt = document.getElementById('cantUltActuaciones');
    if (cantUlt) cantUlt.textContent = novedadesHoy;
    if (zonaAct && novedadesHoy > 0) {
      const recientes = todosLosExpedientes.slice(0, 4);
      zonaAct.innerHTML = recientes
        .map(
          (e) => `
          <a href="/agenda.html" style="display:block; background:#F8FAFC; padding:10px 14px; border-radius:8px; margin-bottom:8px; text-align:left; border:1px solid #E2E8F0; cursor:pointer; text-decoration:none;" title="Haga clic para ver en el Calendario Judicial">
            <div style="font-weight:600; font-size:0.86rem; color:#0F172A; display:flex; justify-content:space-between; align-items:center;">
              <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:80%;">${escapeHtml(e.caratula)}</span>
              <span style="font-size:0.75rem; color:#2563EB; font-weight:600;">📅 Ver &rarr;</span>
            </div>
            <div style="font-size:0.75rem; color:#64748B; margin-top:3px;">${escapeHtml(e.ultimaActuacionTexto || 'Actuación procesal')} &bull; ${formatoFecha(e.updatedAt || e.createdAt)}</div>
          </a>
        `
        )
        .join('');
    }

    // Datos del Centro Financiero (si están disponibles)
    if (dashData) {
      if (document.getElementById('mExpedientes')) document.getElementById('mExpedientes').textContent = dashData.expedientesActivos;
      if (document.getElementById('mSaldo')) document.getElementById('mSaldo').textContent = formatoGs(dashData.saldoPorCobrar);
      if (document.getElementById('mDiario')) document.getElementById('mDiario').textContent = formatoGs(dashData.ingresoDiario);
      if (document.getElementById('mMensual')) document.getElementById('mMensual').textContent = formatoGs(dashData.ingresoMensual);

      if (document.getElementById('tablaMovimientos') && dashData.movimientosRecientes) {
        document.getElementById('tablaMovimientos').innerHTML = dashData.movimientosRecientes.length
          ? dashData.movimientosRecientes
              .map(
                (m) => `<tr>
                  <td>${formatoFecha(m.fecha)}</td>
                  <td>${escapeHtml(m.concepto)}</td>
                  <td>${escapeHtml(m.cliente?.nombreCompleto || '-')}</td>
                  <td>${escapeHtml(m.expediente?.caratula || '-')}</td>
                  <td><span class="badge ${m.tipo === 'ingreso' ? 'badge-verde' : 'badge-rojo'}">${escapeHtml(m.tipo)}</span></td>
                  <td>${formatoGs(m.monto)}</td>
                </tr>`
              )
              .join('')
          : '<tr><td colspan="6">Sin movimientos recientes.</td></tr>';
      }
    }

    // Comprobar estado de credenciales CSJ y métricas de tokens (admin)
    verificarEstadoCSJ();
    cargarMetricasTokensAdmin();
  } catch (err) {
    console.error('[Inicio] Error al inicializar:', err);
  }
}

// Búsqueda con IA en Expedientes del Sistema y CSJ
function manejarBusquedaAI(valor) {
  const dropdown = document.getElementById('dropdownResultadosAI');
  const q = (valor || '').trim().toLowerCase();
  if (!q) {
    dropdown.style.display = 'none';
    return;
  }

  const matches = todosLosExpedientes.filter((e) =>
    `${e.caratula} ${e.numero} ${e.juzgado} ${e.cliente?.nombreCompleto || ''}`.toLowerCase().includes(q)
  );

  let html = '';
  if (matches.length) {
    html = matches
      .slice(0, 6)
      .map(
        (e) => `
        <div class="search-result-item" ${atributosAccionDelegada('seleccionarExpedienteBusqueda', e._id)}>
          <div style="font-weight:600; color:#fff;">${escapeHtml(e.caratula)}</div>
          <div style="font-size:0.75rem; color:#94a3b8;">${e.numero ? `Exp. ${escapeHtml(e.numero)}/${escapeHtml(e.ano || '2026')}` : 'S/N'} &bull; ${escapeHtml(e.juzgado || 'Juzgado')} &bull; Cliente: ${escapeHtml(e.cliente?.nombreCompleto || '-')}</div>
        </div>
      `
      )
      .join('');
  } else {
    html = `
      <div class="search-result-item" ${atributosAccionDelegada('consultarIAExterna', encodeURIComponent(q))}>
        <div style="color:#60a5fa;">✨ Consultar en doctrina CSJ y legislación con Techapyrã IA...</div>
        <div style="font-size:0.75rem; color:#94a3b8;">Buscar "${escapeHtml(q)}" en el acervo jurisprudencial de la CSJ y BACN</div>
      </div>
    `;
  }

  dropdown.innerHTML = html;
  dropdown.style.display = 'block';
}

function seleccionarExpedienteBusqueda(id) {
  document.getElementById('dropdownResultadosAI').style.display = 'none';
  window.location.href = `/expedientes.html`;
}

function consultarIAExterna(q) {
  window.location.href = `/lexpy.html?consulta=${q}`;
}

// Ocultar dropdown al hacer click afuera
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-container-ai')) {
    const dropdown = document.getElementById('dropdownResultadosAI');
    if (dropdown) dropdown.style.display = 'none';
  }
});

// Pensamiento Jurídico & Motivación Forense para Abogados
const FRASES_MOTIVACIONALES = [
  {
    texto: 'Estudia: el derecho se transforma constantemente. Si no sigues sus pasos, serás cada día un poco menos abogado. Piensa: el derecho se aprende estudiando, pero se ejerce pensando. Lucha: tu deber es luchar por el derecho; pero el día en que encuentres en conflicto el derecho con la justicia, lucha por la justicia.',
    autor: 'Eduardo J. Couture, Los Mandamientos del Abogado',
    tema: 'Ética & Ejercicio Profesional',
  },
  {
    texto: 'El abogado debe ser un sembrador de paz y claridad procesal. Quien defiende con verdad ilumina la balanza de la justicia antes de que caiga la espada del juez.',
    autor: 'Piero Calamandrei, Elogio de los Jueces',
    tema: 'Función Social de la Abogacía',
  },
  {
    texto: 'Iustitia est constans et perpetua voluntas ius suum cuique tribuendi: La justicia es la constante y perpetua voluntad de dar a cada uno su derecho.',
    autor: 'Ulpiano, Digesto Romano',
    tema: 'Fundamento Clásico del Derecho',
  },
  {
    texto: 'En el abogado, la rectitud de la conciencia es mil veces más importante que el tesoro de los conocimientos. Primero ser bueno; luego, ser firme; después, ser prudente; la ilustración viene en cuarto lugar; la pericia, en el último.',
    autor: 'Ángel Ossorio y Gallardo, El Alma de la Toga',
    tema: 'Moral Forense',
  },
  {
    texto: 'Ten fe en el derecho como el mejor instrumento para la convivencia humana; en la justicia, como destino normal del derecho; en la paz, como sustitutivo bondadoso de la justicia; y sobre todo, ten fe en la libertad, sin la cual no hay derecho, ni justicia, ni paz.',
    autor: 'Eduardo J. Couture',
    tema: 'Fe en la Justicia & Libertad',
  },
  {
    texto: 'Para ser verdaderamente libres, debemos ser servidores fieles de la ley.',
    autor: 'Marco Tulio Cicerón, Pro Cluentio',
    tema: 'Estado de Derecho',
  },
  {
    texto: 'Pon la moral por encima de las leyes; la justicia, por encima del éxito; la verdad, por encima de los aplausos.',
    autor: 'Máxima Forense de Deontología Jurídica',
    tema: 'Integridad Profesional',
  },
  {
    texto: 'Tolera la verdad ajena en la misma medida en que quieres que sea tolerada la tuya. Ten paciencia: el tiempo se venga de las cosas que se hacen sin su colaboración.',
    autor: 'Eduardo J. Couture',
    tema: 'Paciencia Procesal & Tolerancia',
  },
];
let fraseActualIndex = Math.floor(Math.random() * FRASES_MOTIVACIONALES.length);

function siguienteFraseMotivacional() {
  fraseActualIndex = (fraseActualIndex + 1) % FRASES_MOTIVACIONALES.length;
  renderFraseMotivacional();
}

function renderFraseMotivacional() {
  const f = FRASES_MOTIVACIONALES[fraseActualIndex];
  const elTexto = document.getElementById('citaTexto');
  const elAutor = document.getElementById('citaAutor');
  const elTema = document.getElementById('citaTema');
  if (elTexto) elTexto.textContent = `"${f.texto}"`;
  if (elAutor) elAutor.textContent = `— ${f.autor}`;
  if (elTema) elTema.textContent = f.tema;
}

// Inicializar la primera frase al cargar
setTimeout(renderFraseMotivacional, 100);

// Escuchar briefing/pensamiento en voz alta (Text-to-Speech)
function leerBriefingEnVozAlta() {
  const f = FRASES_MOTIVACIONALES[fraseActualIndex];
  const btn = document.getElementById('btnEscucharBriefing');
  const icono = document.getElementById('iconoVozBriefing');

  if (!window.voiceAssistant) {
    mostrarToast('El asistente de voz no está disponible en este navegador.', { tipo: 'aviso' });
    return;
  }

  const textoALeer = `Pensamiento jurídico del día. ${f.texto}. Autor: ${f.autor}.`;
  
  if (icono) icono.textContent = '⏸️';
  window.voiceAssistant.leerTexto(textoALeer, {
    onFin: () => {
      if (icono) icono.textContent = '🔊';
    },
  });
}

// Dictado por voz (Speech-to-Text) en la barra de consulta
let dictandoPrompt = false;
function alternarMicrofonoPrompt() {
  const btnMic = document.getElementById('btnMicPrompt');
  const input = document.getElementById('inputPromptInicio');

  if (!window.voiceAssistant || !window.voiceAssistant.estaSoportadoDictado()) {
    mostrarToast('Tu navegador no admite dictado por micrófono.', { tipo: 'aviso' });
    return;
  }

  if (!dictandoPrompt) {
    dictandoPrompt = true;
    if (btnMic) {
      btnMic.style.color = '#ef4444';
      btnMic.title = 'Escuchando... Haz clic para detener';
    }

    window.voiceAssistant.iniciarDictado({
      onResultado: (texto) => {
        if (input && texto) {
          input.value = (input.value ? input.value + ' ' : '') + texto;
          manejarInputPromptInicio(input.value);
        }
      },
      onFin: () => {
        dictandoPrompt = false;
        if (btnMic) {
          btnMic.style.color = '#60a5fa';
          btnMic.title = 'Dictar consulta por voz (Speech-to-Text)';
        }
      },
      onError: (err) => {
        console.warn('[Voz] Error:', err);
        dictandoPrompt = false;
        if (btnMic) {
          btnMic.style.color = '#60a5fa';
        }
      },
    });
  } else {
    window.voiceAssistant.detenerDictado();
    dictandoPrompt = false;
    if (btnMic) {
      btnMic.style.color = '#60a5fa';
    }
  }
}

// Manejo de autocompletado con @ para mencionar expedientes
let expedienteMencionadoId = null;

function insertarArrobaPrompt() {
  const input = document.getElementById('inputPromptInicio');
  if (input) {
    input.value += '@';
    input.focus();
    manejarInputPromptInicio(input.value);
  }
}

function manejarInputPromptInicio(valor) {
  const dropdown = document.getElementById('dropdownMencionesExpediente');
  if (!dropdown) return;

  const ultimoArroba = valor.lastIndexOf('@');
  if (ultimoArroba === -1) {
    dropdown.style.display = 'none';
    return;
  }

  const filtro = valor.substring(ultimoArroba + 1).toLowerCase().trim();
  const coincidencias = todosLosExpedientes.filter((e) =>
    `${e.caratula} ${e.numero || ''}`.toLowerCase().includes(filtro)
  );

  if (!coincidencias.length) {
    dropdown.style.display = 'none';
    return;
  }

  dropdown.innerHTML = coincidencias
    .slice(0, 5)
    .map(
      (e) => `
      <div class="search-result-item" ${atributosAccionDelegada('seleccionarMencionExpediente', e._id, e.caratula)}>
        <strong style="color:#60a5fa;">📁 ${escapeHtml(e.caratula)}</strong>
        <div style="font-size:0.75rem; color:#94a3b8;">${e.numero ? `Exp. N° ${escapeHtml(e.numero)}/${escapeHtml(e.ano || '2026')}` : 'S/N'} &bull; ${escapeHtml(e.juzgado || 'Juzgado')}</div>
      </div>
    `
    )
    .join('');
  dropdown.style.display = 'block';
}

function seleccionarMencionExpediente(expId, caratula) {
  const input = document.getElementById('inputPromptInicio');
  const dropdown = document.getElementById('dropdownMencionesExpediente');
  expedienteMencionadoId = expId;

  if (input) {
    const ultimoArroba = input.value.lastIndexOf('@');
    if (ultimoArroba !== -1) {
      input.value = input.value.substring(0, ultimoArroba) + `@${caratula} `;
    } else {
      input.value = `@${caratula} `;
    }
    input.focus();
  }
  if (dropdown) dropdown.style.display = 'none';
}

// Acción de click en prioridades para enfocar en el prompt
function enfocarPromptEnAccion(tema) {
  const input = document.getElementById('inputPromptInicio');
  if (input) {
    input.value = `${tema}: `;
    input.focus();
  }
}

// Envío desde la barra de consulta inferior persistente
async function enviarConsultaPromptInicio() {
  const input = document.getElementById('inputPromptInicio');
  const pregunta = input?.value.trim();
  if (!pregunta) return;

  let url = `/lexpy.html?consulta=${encodeURIComponent(pregunta)}`;
  if (expedienteMencionadoId) {
    url += `&expedienteId=${encodeURIComponent(expedienteMencionadoId)}`;
  }
  window.location.href = url;
}

// Alternar entre Asistente Jurídico y Centro Financiero
function alternarVistaFinanciera() {
  vistaFinancieraActiva = !vistaFinancieraActiva;
  const vAsistente = document.getElementById('vistaAsistenteJuridico');
  const vFinanzas = document.getElementById('vistaCentroFinanciero');

  if (vistaFinancieraActiva) {
    vAsistente.classList.add('oculto');
    vFinanzas.classList.remove('oculto');
  } else {
    vAsistente.classList.remove('oculto');
    vFinanzas.classList.add('oculto');
  }
}

function alternarMenuHerramientas() {
  const opcion = prompt('Herramientas Rápidas:\n1. Editor Judicial (Google Docs)\n2. OtelaxWisdom (.md)\n3. Liquidación Laboral MTESS\n4. Cartera de Créditos\n5. Ver Centro Financiero\n\nIngresá el número de opción:');
  if (opcion === '1') window.location.href = '/editor.html';
  else if (opcion === '2') window.location.href = '/otelaxwisdom.html';
  else if (opcion === '3') window.location.href = '/liquidacion.html';
  else if (opcion === '4') window.location.href = '/creditos.html';
  else if (opcion === '5') alternarVistaFinanciera();
}

// CSJ Modal
function abrirModalCSJ() {
  document.getElementById('modalCSJ').classList.remove('oculto');
}
function cerrarModalCSJ() {
  document.getElementById('modalCSJ').classList.add('oculto');
}

async function sincronizarCSJInicio() {
  const u = document.getElementById('csjUsuario')?.value?.trim();
  const p = document.getElementById('csjPassword')?.value;
  if (!u || !p) {
    mostrarToast('Ingresá tu usuario y contraseña del Portal CSJ.', { tipo: 'aviso' });
    return;
  }

  try {
    mostrarToast('Conectando de forma segura con el Portal CSJ…', { tipo: 'info', duracion: 3000 });
    await apiFetch('/expedientes/csj/credenciales', {
      method: 'POST',
      body: { usuarioCSJ: u, passwordCSJ: p },
    });
    const resSync = await apiFetch('/expedientes/csj/sincronizar', { method: 'POST' });
    const dataSync = resSync?.data || resSync || {};
    if (dataSync.disponible === false) {
      mostrarToast(
        dataSync.mensaje ||
          'Credenciales guardadas. La sincronización directa con el Portal CSJ no está disponible todavía.',
        { tipo: 'aviso', duracion: 7000 }
      );
    } else {
      const total = dataSync.total ?? dataSync.totalExpedientesSincronizados ?? 0;
      mostrarToast(`Sincronización completada. Causas actualizadas: ${total}.`, { tipo: 'exito' });
    }
    cerrarModalCSJ();
    inicializarInicio();
  } catch (err) {
    mostrarToast('Error al sincronizar con CSJ: ' + (err?.message || err), {
      tipo: 'error',
      duracion: 8000,
    });
  }
}

async function verificarEstadoCSJ() {
  try {
    const res = await apiFetch('/expedientes/csj/credenciales');
    const usuarioValido = res?.credenciales?.usuario || res?.usuario || res?.usuarioCSJ || '';
    const conectado = Boolean(res?.conectado || res?.tieneCredenciales || usuarioValido);

    if (conectado) {
      const banner = document.getElementById('bannerCSJ');
      if (banner) {
        banner.style.background = 'linear-gradient(90deg, #065f46 0%, #047857 100%)';
        banner.innerHTML = `
          <div style="display:flex; align-items:center; gap:12px;">
            <span style="font-size:1.5rem;">✅</span>
            <div>
              <div style="font-size:0.75rem; text-transform:uppercase; letter-spacing:0.05em; color:#a7f3d0; font-weight:700;">PORTAL CSJ VINCULADO${usuarioValido ? ` (${escapeHtml(usuarioValido)})` : ''}</div>
              <div style="font-size:0.95rem; font-weight:600; color:#fff;">Sincronización automática de causas y notificaciones activa</div>
            </div>
          </div>
          <button ${atributosAccionDelegada('abrirModalCSJ')} style="background:#059669; border:none; padding:8px 16px; border-radius:6px; color:#fff; font-weight:600; cursor:pointer;">
            ↻ Actualizar CSJ
          </button>
        `;
      }
      const uInput = document.getElementById('csjUsuario');
      if (uInput && usuarioValido) uInput.value = usuarioValido;
    }
  } catch (err) {
    console.warn('[CSJ] Sin credenciales configuradas o error consultando estado:', err?.message || err);
  }
}

// Modal Nuevo Expediente desde Inicio (Image 4)
function abrirModalNuevoExpediente() {
  document.getElementById('modalExpediente').classList.remove('oculto');
  if (document.getElementById('eCaratula')) document.getElementById('eCaratula').value = '';
  if (document.getElementById('eNumero')) document.getElementById('eNumero').value = '';
  if (document.getElementById('eAno')) document.getElementById('eAno').value = '2026';
  if (document.getElementById('eJuzgado')) document.getElementById('eJuzgado').value = '';
  if (document.getElementById('eCircunscripcion')) document.getElementById('eCircunscripcion').value = 'Capital';
  if (document.getElementById('eTipoProceso')) document.getElementById('eTipoProceso').value = '';
  if (document.getElementById('eFase')) document.getElementById('eFase').value = 'Inicio';
  if (document.getElementById('eMontoCuantia')) document.getElementById('eMontoCuantia').value = '';
}

function cerrarModalNuevoExpediente() {
  document.getElementById('modalExpediente').classList.add('oculto');
}

async function guardarExpedienteDesdeInicio() {
  const caratula = document.getElementById('eCaratula')?.value.trim();
  if (!caratula) {
    mostrarToast('Ingresá la carátula del expediente.', { tipo: 'aviso' });
    return;
  }

  const monto = Number(document.getElementById('eMontoCuantia')?.value) || 0;
  const datos = {
    caratula,
    numero: document.getElementById('eNumero')?.value.trim() || '',
    ano: Number(document.getElementById('eAno')?.value) || 2026,
    juzgado: document.getElementById('eJuzgado')?.value.trim() || '',
    circunscripcion: document.getElementById('eCircunscripcion')?.value.trim() || 'Capital',
    materia: document.getElementById('eMateria')?.value || 'Civil y Comercial',
    tipoProceso: document.getElementById('eTipoProceso')?.value.trim() || '',
    fase: document.getElementById('eFase')?.value.trim() || 'Inicio',
    montoCuantia: monto,
    honorariosTotales: monto,
    creditoAutomatico: document.getElementById('eCreditoAutomatico')?.checked !== false,
    cantidadCuotas: 3,
    frecuenciaCuotas: 'mensual',
    entregaInicial: 0,
  };

  try {
    await apiFetch('/expedientes', { method: 'POST', body: datos });
    mostrarToast('Expediente y crédito creados correctamente.', { tipo: 'exito' });
    cerrarModalNuevoExpediente();
    inicializarInicio();
  } catch (err) {
    mostrarToast('Error al crear expediente: ' + err.message, { tipo: 'error', duracion: 8000 });
  }
}

// Modal Movimiento Financiero
function abrirModalIngreso() {
  document.getElementById('modalIngreso').classList.remove('oculto');
}
function cerrarModalIngreso() {
  document.getElementById('modalIngreso').classList.add('oculto');
}
async function guardarMovimiento() {
  const concepto = document.getElementById('movConcepto')?.value.trim();
  const monto = Number(document.getElementById('movMonto')?.value) || 0;
  if (!concepto || monto <= 0) {
    mostrarToast('Ingresá un concepto y un monto válido.', { tipo: 'aviso' });
    return;
  }

  try {
    await apiFetch('/movimientos', {
      method: 'POST',
      body: {
        tipo: 'ingreso',
        concepto,
        monto,
        metodoPago: 'efectivo',
      },
    });
    cerrarModalIngreso();
    inicializarInicio();
    mostrarToast('Ingreso registrado en el Centro Financiero.', { tipo: 'exito' });
  } catch (err) {
    mostrarToast(err.message, { tipo: 'error', duracion: 7000 });
  }
}

// Carga métricas de control de tokens en el Dashboard (solo administrador)
async function cargarMetricasTokensAdmin() {
  if (!esAdministrador()) return;
  const card = document.getElementById('cardConsumoTokensAdmin');
  if (card) card.style.display = 'block';

  try {
    const [estado, ranking] = await Promise.all([
      apiFetch('/tokens/estado').catch(() => null),
      apiFetch('/tokens/ranking').catch(() => null),
    ]);

    if (estado?.global) {
      // El backend expone los campos con los nombres `*Global*`; se aceptan los
      // alias cortos por compatibilidad y todo valor no numérico cae a 0.
      const global = estado.global;
      const aNumero = (valor) => {
        const numero = Number(valor);
        return Number.isFinite(numero) && numero >= 0 ? numero : 0;
      };
      const tokensUsados = aNumero(global.tokensUsadosGlobal ?? global.tokensUsados);
      const limiteTokens = aNumero(global.limiteGlobalTokens ?? global.limiteTokens);
      const totalPeticiones = aNumero(global.totalPeticiones);
      const peticionesDesdeCache = aNumero(global.peticionesDesdeCache);
      const porcentaje = Number.isFinite(Number(global.porcentajeGlobal ?? global.porcentaje))
        ? Number(global.porcentajeGlobal ?? global.porcentaje)
        : limiteTokens > 0
          ? Math.min(100, Math.round((tokensUsados / limiteTokens) * 1000) / 10)
          : 0;

      const formatNum = (num) => {
        const n = aNumero(num);
        if (n >= 1000000000) return (n / 1000000000).toFixed(2) + 'B';
        if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
        return String(n);
      };

      const elUsados = document.getElementById('kpiTokensUsadosAdmin');
      const elBarra = document.getElementById('kpiBarraTokensAdmin');
      const elCache = document.getElementById('kpiCacheAdmin');
      const elPeticiones = document.getElementById('kpiPeticionesAdmin');
      const elBadge = document.getElementById('badgeEstadoTokensAdmin');

      if (elUsados) elUsados.textContent = `${formatNum(tokensUsados)} / ${formatNum(limiteTokens)} (${porcentaje}%)`;
      if (elBarra) {
        elBarra.style.width = `${Math.max(1, Math.min(100, porcentaje))}%`;
        if (porcentaje >= 98) elBarra.style.background = 'var(--rojo)';
        else if (porcentaje >= 80) elBarra.style.background = 'var(--amber)';
        else elBarra.style.background = 'var(--azul-accent)';
      }
      if (elCache) elCache.textContent = `${peticionesDesdeCache || 0} peticiones`;
      if (elPeticiones) elPeticiones.textContent = `${totalPeticiones || 0}`;

      if (elBadge) {
        if (porcentaje >= 98) {
          elBadge.textContent = 'Bloqueo Crítico (98%)';
          elBadge.className = 'badge badge-rojo';
        } else if (porcentaje >= 80) {
          elBadge.textContent = 'Alerta Consumo (80%)';
          elBadge.className = 'badge badge-dorado';
        } else {
          elBadge.textContent = 'Operativo';
          elBadge.className = 'badge badge-verde';
        }
      }
    }

    if (ranking && Array.isArray(ranking)) {
      const tabla = document.getElementById('tablaRankingTokensAdmin');
      if (tabla) {
        if (!ranking.length) {
          tabla.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:12px; color:var(--texto-muted);">Sin registros de consumo aún.</td></tr>';
        } else {
          tabla.innerHTML = ranking.map((r) => {
            const limiteMensual = Number.isFinite(Number(r.limiteMensual)) ? Number(r.limiteMensual) : 0;
            const tokensMes = Number.isFinite(Number(r.tokensUsadosMes)) ? Number(r.tokensUsadosMes) : 0;
            const pct = limiteMensual > 0 ? Math.round((tokensMes / limiteMensual) * 100) : 0;
            const formatShort = (n) => {
              const valor = Number.isFinite(Number(n)) ? Number(n) : 0;
              if (valor >= 1000000000) return (valor / 1000000000).toFixed(2) + 'B';
              if (valor >= 1000000) return (valor / 1000000).toFixed(1) + 'M';
              if (valor >= 1000) return (valor / 1000).toFixed(0) + 'k';
              return String(valor);
            };
            const nombre = r.nombre || r.email || 'Sin identificar';
            const rol = r.rol || 'abogado';
            return `
              <tr>
                <td><strong>${escapeHtml(nombre)}</strong><br><small style="color:var(--texto-muted);">${escapeHtml(r.email || '—')}</small></td>
                <td><span class="badge" style="background:var(--bg-subtle); color:var(--texto-muted); font-size:0.7rem;">${escapeHtml(rol)}</span></td>
                <td style="font-weight:700; color:var(--azul-accent);">${formatShort(tokensMes)}</td>
                <td>${formatShort(limiteMensual)} (${pct}%)</td>
                <td>${Number(r.archivosUsadosMes) || 0} / ${Number(r.limiteArchivosMensual) || 100}</td>
                <td>
                  <span class="badge ${pct >= 98 ? 'badge-rojo' : pct >= 80 ? 'badge-dorado' : 'badge-verde'}">
                    ${pct >= 98 ? 'Bloqueado' : pct >= 80 ? 'Alerta' : 'Normal'}
                  </span>
                </td>
              </tr>
            `;
          }).join('');
        }
      }
    }
  } catch (err) {
    console.debug('[Tokens] Error cargando métricas admin:', err.message);
  }
}

inicializarInicio();
