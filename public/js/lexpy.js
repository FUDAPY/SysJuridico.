requerirSesion();
renderBarraLateral('lexpy');

let sesionId = null;

// ==========================================================================
// MEMORIA CONVERSACIONAL PERSISTENTE (por expediente, archivos .md)
// ==========================================================================
const CLAVE_ULTIMO_EXPEDIENTE_LEXP = 'sysjuridico_lexpy_ultimo_expediente';

const estadoMemoria = {
  expedienteId: null,
  sesionId: null,
  caratula: '',
  memoriaMd: '',
  ultimaActividad: null,
  totalTurnos: 0,
  descargas: null,
};

function formatearFechaHoraMemoria(valor) {
  if (!valor) return '';
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return '';
  return fecha.toLocaleString('es-PY', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function recordarUltimoExpediente(expedienteId) {
  try {
    if (expedienteId) localStorage.setItem(CLAVE_ULTIMO_EXPEDIENTE_LEXP, expedienteId);
    else localStorage.removeItem(CLAVE_ULTIMO_EXPEDIENTE_LEXP);
  } catch (err) {
    // Almacenamiento no disponible (navegación privada): se reanuda sólo en memoria.
  }
}

function leerUltimoExpediente() {
  try {
    return localStorage.getItem(CLAVE_ULTIMO_EXPEDIENTE_LEXP) || '';
  } catch (err) {
    return '';
  }
}

function actualizarBarraMemoria() {
  const barra = document.getElementById('memoriaBarra');
  const texto = document.getElementById('memoriaBarraTexto');
  if (!barra) return;

  const activa = Boolean(estadoMemoria.expedienteId);
  if (barra.classList) barra.classList.toggle('lexpy-memoria-barra--activa', activa);
  barra.hidden = !activa;
  if (!activa || !texto) return;

  const fecha = formatearFechaHoraMemoria(estadoMemoria.ultimaActividad);
  texto.textContent = fecha
    ? `Memoria activa · Última sesión: ${fecha}`
    : 'Memoria activa · Primera sesión de esta causa';
}

function renderHistorialMemoria(mensajes) {
  const contenedor = document.getElementById('chatMensajes');
  if (!contenedor || !Array.isArray(mensajes) || !mensajes.length) return;

  contenedor.innerHTML = '';
  mensajes.forEach((mensaje) => {
    const contenido = mensaje && mensaje.contenido ? mensaje.contenido : '';
    if (!contenido) return;
    const esUsuario = mensaje.rol === 'usuario';
    agregarBurbuja(contenido, esUsuario, esUsuario ? null : (mensaje.fuenteRespuesta || null), null);
  });
}

async function cargarMemoriaExpediente(expedienteId, { reanudar = true } = {}) {
  if (!expedienteId) {
    estadoMemoria.expedienteId = null;
    estadoMemoria.sesionId = null;
    estadoMemoria.caratula = '';
    estadoMemoria.memoriaMd = '';
    estadoMemoria.ultimaActividad = null;
    estadoMemoria.descargas = null;
    actualizarBarraMemoria();
    return;
  }

  try {
    const datos = await apiFetch(`/lexpy/sesion?expedienteId=${encodeURIComponent(expedienteId)}`);
    const info = datos && !Array.isArray(datos) ? datos : {};

    estadoMemoria.expedienteId = info.expedienteId || expedienteId;
    estadoMemoria.sesionId = info.sesionId || null;
    estadoMemoria.caratula = info.caratula || '';
    estadoMemoria.memoriaMd = info.memoriaMd || '';
    estadoMemoria.ultimaActividad = info.ultimaActividad || null;
    estadoMemoria.totalTurnos = Number(info.totalTurnos) || 0;
    estadoMemoria.descargas = info.descargas || null;

    sesionId = estadoMemoria.sesionId;
    recordarUltimoExpediente(estadoMemoria.expedienteId);
    actualizarBarraMemoria();

    if (reanudar && Array.isArray(info.mensajes) && info.mensajes.length) {
      renderHistorialMemoria(info.mensajes);
    }
  } catch (err) {
    console.warn('No se pudo cargar la memoria del expediente:', err.message);
    estadoMemoria.expedienteId = expedienteId;
    actualizarBarraMemoria();
  }
}

function seleccionarTab(tab) {
  document.getElementById('tabChat').classList.toggle('activo', tab === 'chat');
  document.getElementById('tabRedactor').classList.toggle('activo', tab === 'redactor');
  document.getElementById('panelChat').classList.toggle('activo', tab === 'chat');
  document.getElementById('panelRedactor').classList.toggle('activo', tab === 'redactor');
}

function usarSugerencia(texto) {
  document.getElementById('entradaChat').value = texto;
  enviarPregunta();
}

function limpiarChat() {
  iniciarNuevaConversacion();
}

async function cargarSelectsRedactor() {
  try {
    const [clientes, expedientes] = await Promise.all([
      apiFetch('/clientes').catch(() => []),
      apiFetch('/expedientes').catch(() => []),
    ]);

    const elCli = document.getElementById('borradorCliente');
    if (elCli && clientes.length) {
      elCli.innerHTML = '<option value="">— Sin cliente asociado —</option>' +
        clientes.map((c) => `<option value="${c._id}">${c.nombreCompleto} (${c.cedula || 'S/D'})</option>`).join('');
    }

    const elExp = document.getElementById('borradorExpediente');
    if (elExp && expedientes.length) {
      elExp.innerHTML = '<option value="">— Sin expediente vinculado —</option>' +
        expedientes.map((e) => `<option value="${e._id}">${e.caratula}</option>`).join('');
    }
  } catch (err) {
    console.warn('Error cargando selects del redactor:', err.message);
  }
}

function escaparHtml(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatoEnLinea(texto) {
  return texto
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a class="fuente-enlace" href="$2" target="_blank" rel="noopener noreferrer" style="color:var(--azul-accent)">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,0.06); padding:2px 4px; border-radius:4px">$1</code>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function renderMarkdown(md) {
  const lineas = escaparHtml(md).split('\n');
  let html = '';
  let listaAbierta = null;
  const cerrarLista = () => {
    if (listaAbierta) {
      html += `</${listaAbierta}>`;
      listaAbierta = null;
    }
  };

  lineas.forEach((linea) => {
    const heading = linea.match(/^(#{1,4})\s+(.*)$/);
    const hr = /^\s*---+\s*$/.test(linea);
    const bullet = linea.match(/^\s*[-*]\s+(.*)$/);
    const numerada = linea.match(/^\s*\d+[.)]\s+(.*)$/);
    const tipoLista = bullet ? 'ul' : numerada ? 'ol' : null;

    if (hr) {
      cerrarLista();
      html += '<hr style="border:none; border-top:1px dashed var(--borde); margin:10px 0"/>';
      return;
    }
    if (heading) {
      cerrarLista();
      html += `<div style="font-family:var(--fuente-titulos); font-weight:700; margin-top:10px; color:var(--azul-accent)">${formatoEnLinea(heading[2])}</div>`;
      return;
    }
    if (tipoLista) {
      if (listaAbierta !== tipoLista) {
        cerrarLista();
        html += `<${tipoLista} style="margin:4px 0 4px 18px">`;
        listaAbierta = tipoLista;
      }
      html += `<li>${formatoEnLinea((bullet || numerada)[1])}</li>`;
      return;
    }

    cerrarLista();
    if (!linea.trim()) {
      html += '<br/>';
      return;
    }
    html += `<p style="margin:4px 0">${formatoEnLinea(linea)}</p>`;
  });
  cerrarLista();
  return html;
}

const NOMBRES_FUENTE = {
  base_local: 'Techapyrã IA · Motor OtelaxWisdom',
  otelaxwisdom: 'Techapyrã IA · Motor OtelaxWisdom',
  externo_csj: 'CSJ Paraguay (Scraping oficial)',
  externo_baselegal: 'BaseLegal Paraguay (Scraping)',
  web_institucional_oficial: 'Portal oficial de la República del Paraguay (consulta en vivo)',
  web_en_vivo: 'Búsqueda web en vivo',
  expedientes_y_documentos: 'Expediente y documentos del caso',
  archivo_adjunto_chat: 'Archivo adjunto al chat',
  memoria_agente: 'Memoria procesal del estudio',
  ia_generativa: 'Techapyrã IA',
  temporalmente_no_disponible: 'Motor de IA no disponible',
};

function agregarBurbuja(texto, esUsuario, fuente, metadatos) {
  const contenedor = document.getElementById('chatMensajes');
  const burbuja = document.createElement('div');
  burbuja.className = `chat-burbuja ${esUsuario ? 'chat-usuario' : 'chat-asistente'}`;
  if (esUsuario) {
    burbuja.textContent = texto;
  } else {
    burbuja.innerHTML = renderMarkdown(texto);

    // Botones de acción rápida para respuestas del asistente
    const barraAcciones = document.createElement('div');
    barraAcciones.style.cssText = 'display:flex; gap:6px; flex-wrap:wrap; margin-top:10px; padding-top:8px; border-top:1px solid var(--borde);';
    barraAcciones.innerHTML = `
      <button type="button" class="btn-chip" ${atributosAccionDelegada('copiarTextoRespuesta', elementoAccionDelegada())} style="font-size:0.75rem; padding:3px 8px; cursor:pointer;" title="Copiar respuesta completa">
        📋 Copiar
      </button>
      <button type="button" class="btn-chip" ${atributosAccionDelegada('enviarRespuestaAlEditor', elementoAccionDelegada())} style="font-size:0.75rem; padding:3px 8px; cursor:pointer;" title="Abrir y continuar redactando en el Editor Judicial">
        ✍️ Enviar al Editor Judicial
      </button>
      <button type="button" class="btn-chip" ${atributosAccionDelegada('guardarRespuestaEnCronologia', elementoAccionDelegada())} style="font-size:0.75rem; padding:3px 8px; cursor:pointer;" title="Guardar informe en la memoria del expediente activo">
        📌 Guardar en Cronología
      </button>
    `;
    burbuja.appendChild(barraAcciones);
    burbuja.dataset.rawText = texto;
  }
  contenedor.appendChild(burbuja);

  if (!esUsuario && fuente) {
    const etiqueta = document.createElement('div');
    etiqueta.className = 'fuente-tag';
    const docs = metadatos?.documentosConsultados?.length ? ` &bull; ${metadatos.documentosConsultados.length} norma(s)` : '';
    const cacheInfo = metadatos?.desdeCache ? ' &bull; ⚡ Caché Normativo (0 tokens)' : '';
    // Trazabilidad real de la inferencia: modelo, latencia y consumo informado por el proveedor.
    const motor = metadatos?.modeloIA ? ` &bull; ⚙️ ${escaparHtml(metadatos.modeloIA)}` : '';
    const latenciaMs = Number(metadatos?.latenciaMs);
    const latencia = Number.isFinite(latenciaMs) && latenciaMs > 0 ? ` &bull; ⏱️ ${(latenciaMs / 1000).toFixed(1)}s` : '';
    const tokens = Number(metadatos?.tokensConsumidos) > 0
      ? ` &bull; ${Number(metadatos.tokensConsumidos).toLocaleString('es-PY')} tokens`
      : (metadatos?.consumoIA === 'NO_DISPONIBLE' ? ' &bull; tokens: No disponible' : '');
    etiqueta.innerHTML = `<span>📌</span> Fuente: <strong>${NOMBRES_FUENTE[fuente] || fuente}</strong>${docs}${cacheInfo}${motor}${latencia}${tokens}`;
    contenedor.appendChild(etiqueta);
  }
  contenedor.scrollTop = contenedor.scrollHeight;
}

function copiarTextoRespuesta(btn) {
  const burbuja = btn.closest('.chat-burbuja');
  const texto = burbuja?.dataset?.rawText || burbuja?.innerText || '';
  navigator.clipboard.writeText(texto).then(() => {
    const original = btn.textContent;
    btn.textContent = '✓ ¡Copiado!';
    setTimeout(() => { btn.textContent = original; }, 1800);
  });
}

function enviarRespuestaAlEditor(btn) {
  const burbuja = btn.closest('.chat-burbuja');
  const texto = burbuja?.dataset?.rawText || burbuja?.innerText || '';
  const expId = document.getElementById('selectExpedienteChat')?.value || '';
  localStorage.setItem('sysjuridico_editor_import_text', texto);
  if (expId) localStorage.setItem('sysjuridico_editor_import_exp', expId);
  window.location.href = `/editor.html?importar=1${expId ? `&expedienteId=${expId}` : ''}`;
}

async function guardarRespuestaEnCronologia(btn) {
  const burbuja = btn.closest('.chat-burbuja');
  const texto = burbuja?.dataset?.rawText || burbuja?.innerText || '';
  const expId = document.getElementById('selectExpedienteChat')?.value;

  if (!expId) {
    mostrarToast('Por favor selecciona un expediente en la parte superior del chat para guardar esta respuesta en su cronología.');
    document.getElementById('selectExpedienteChat')?.focus();
    return;
  }

  const titulo = prompt('Título para asentar en la cronología del caso:', 'Informe Jurídico de Techapyrã IA');
  if (!titulo) return;

  try {
    btn.disabled = true;
    btn.textContent = '⏳ Guardando...';
    await apiFetch('/v1/editor/guardar', {
      method: 'POST',
      body: {
        expedienteId: expId,
        titulo,
        contenidoTexto: texto,
        contenidoHtml: `<p>${texto.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`,
      },
    });
    btn.textContent = '✓ Asentado en Causa';
    setTimeout(() => { btn.textContent = '📌 Guardar en Cronología'; btn.disabled = false; }, 2500);
    mostrarToast('¡Hito guardado con éxito en la memoria persistente del expediente!');
  } catch (err) {
    mostrarToast('Error al guardar en cronología: ' + err.message);
    btn.disabled = false;
    btn.textContent = '📌 Guardar en Cronología';
  }
}

let archivosAdjuntosParaEnvio = [];

function renderChipsArchivos() {
  const caja = document.getElementById('cajaArchivosAdjuntosChat');
  if (!caja) return;
  if (!archivosAdjuntosParaEnvio.length) {
    caja.style.display = 'none';
    caja.innerHTML = '';
    return;
  }

  caja.style.display = 'flex';
  caja.innerHTML = archivosAdjuntosParaEnvio
    .map(
      (a, idx) => `
    <div style="display:inline-flex; align-items:center; gap:6px; background:#EFF6FF; border:1px solid #BFDBFE; color:#1D4ED8; padding:3px 10px; border-radius:12px; font-size:0.78rem;">
      <span>📎 ${escaparHtml(a.nombre)}</span>
      <button type="button" ${atributosAccionDelegada('quitarArchivoAdjunto', idx)} style="background:transparent; border:none; cursor:pointer; font-weight:bold; color:#DC2626;">&times;</button>
    </div>`
    )
    .join('');
}

function quitarArchivoAdjunto(index) {
  archivosAdjuntosParaEnvio.splice(index, 1);
  renderChipsArchivos();
}

async function procesarArchivosLocales(archivos) {
  for (const file of archivos) {
    if (file.size > 25 * 1024 * 1024) {
      mostrarToast(`El archivo ${file.name} supera el límite de 25 MB.`);
      continue;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const base64Completo = e.target.result;
      const base64Pure = base64Completo.split(',')[1];
      archivosAdjuntosParaEnvio.push({
        nombre: file.name,
        tipo: file.type,
        bufferBase64: base64Pure,
      });
      renderChipsArchivos();
    };
    reader.readAsDataURL(file);
  }
}

function manejarSeleccionArchivosChat(event) {
  const files = Array.from(event.target.files || []);
  procesarArchivosLocales(files);
  event.target.value = '';
}

// Soporte Drag & Drop en el panel de chat
(function setupDragAndDrop() {
  const dropZone = document.getElementById('panelChat');
  if (!dropZone) return;

  ['dragenter', 'dragover'].forEach((eventName) => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.style.border = '2px dashed var(--azul-primary)';
    });
  });

  ['dragleave', 'drop'].forEach((eventName) => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.style.border = '';
    });
  });

  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = Array.from(dt.files || []);
    if (files.length) {
      procesarArchivosLocales(files);
    }
  });
})();

async function descargarMemoriaIA(tipo = 'memoria') {
  const expedienteId = estadoMemoria.expedienteId;
  if (!expedienteId) {
    mostrarToast('Seleccioná un expediente para descargar su memoria.', { tipo: 'aviso' });
    return;
  }

  try {
    const { token } = obtenerSesion();
    const respuesta = await fetch(
      `/api/lexpy/memoria/${encodeURIComponent(expedienteId)}/descargar?tipo=${tipo === 'historial' ? 'historial' : 'memoria'}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (!respuesta.ok) throw new Error('No se pudo descargar el archivo de memoria.');

    const blob = await respuesta.blob();
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `${tipo === 'historial' ? 'chat_historial' : 'memoria_ia'}.md`;
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
    URL.revokeObjectURL(url);
    mostrarToast('Memoria descargada en formato Markdown.');
  } catch (err) {
    mostrarToast(`Error al descargar la memoria: ${err.message}`, { tipo: 'error' });
  }
}

function abrirModalMemoria() {
  const modal = document.getElementById('modalMemoriaIA');
  if (!modal) return;

  const meta = document.getElementById('memoriaModalMeta');
  const texto = document.getElementById('memoriaModalTexto');

  if (meta) {
    meta.textContent = estadoMemoria.expedienteId
      ? `${estadoMemoria.caratula || 'Expediente'} · ${estadoMemoria.totalTurnos} turno(s) registrados`
      : 'Sin expediente vinculado: la memoria sólo se guarda por causa.';
  }
  if (texto) {
    texto.value = estadoMemoria.memoriaMd
      || 'Todavía no hay memoria registrada para esta causa. Realizá una consulta para generarla.';
  }

  modal.classList.remove('oculto');
}

function cerrarModalMemoria() {
  const modal = document.getElementById('modalMemoriaIA');
  if (modal) modal.classList.add('oculto');
}

async function actualizarResumenMemoria() {
  const expedienteId = estadoMemoria.expedienteId;
  if (!expedienteId) {
    mostrarToast('Seleccioná un expediente para actualizar su memoria.', { tipo: 'aviso' });
    return;
  }

  const boton = document.getElementById('btnActualizarResumenMemoria');
  if (boton) boton.disabled = true;

  try {
    const datos = await apiFetch(`/lexpy/memoria/${encodeURIComponent(expedienteId)}/resumen`, { method: 'POST' });
    if (datos && typeof datos === 'object' && datos.memoriaMd) {
      estadoMemoria.memoriaMd = datos.memoriaMd;
      estadoMemoria.totalTurnos = Number(datos.totalTurnos) || estadoMemoria.totalTurnos;
      estadoMemoria.ultimaActividad = datos.actualizadaEn || new Date().toISOString();
      const texto = document.getElementById('memoriaModalTexto');
      if (texto) texto.value = datos.memoriaMd;
      actualizarBarraMemoria();
    }
    mostrarToast('Resumen .md actualizado.');
  } catch (err) {
    mostrarToast(`No se pudo actualizar el resumen: ${err.message}`, { tipo: 'error' });
  } finally {
    if (boton) boton.disabled = false;
  }
}

async function iniciarNuevaConversacion() {
  const expedienteId = estadoMemoria.expedienteId;
  sesionId = null;
  estadoMemoria.sesionId = null;

  const contenedor = document.getElementById('chatMensajes');
  if (contenedor) {
    contenedor.innerHTML = `
      <div class="chat-burbuja chat-asistente">
        <strong>¡Nueva conversación iniciada!</strong>
        <p class="chat-parrafo-intro">¿En qué asunto legal o trámite procesal puedo ayudarte?</p>
      </div>
    `;
  }

  if (!expedienteId) return;

  try {
    await apiFetch('/lexpy/sesion/nueva', { method: 'POST', body: { expedienteId } });
    estadoMemoria.ultimaActividad = new Date().toISOString();
    actualizarBarraMemoria();
    mostrarToast('Conversación archivada. La memoria del caso se mantiene intacta.');
  } catch (err) {
    mostrarToast(`No se pudo archivar la conversación: ${err.message}`, { tipo: 'error' });
  }
}

async function cargarSelectExpedientesChat() {
  try {
    const expedientes = await apiFetch('/expedientes').catch(() => []);
    const el = document.getElementById('selectExpedienteChat');
    if (el && Array.isArray(expedientes)) {
      el.innerHTML =
        '<option value="">📁 Vincular a Expediente (Opcional)</option>' +
        expedientes.map((e) => `<option value="${e._id}">${escaparHtml(e.caratula)} (N° ${e.numero || 'S/N'})</option>`).join('');

      // Reanudación: ?expediente= / ?expedienteId= tienen prioridad; si no hay
      // parámetro se retoma el último expediente recordado en localStorage.
      const params = new URLSearchParams(window.location.search);
      const expUrl = params.get('expediente') || params.get('expedienteId') || leerUltimoExpediente();
      const existe = expUrl && expedientes.some((e) => String(e._id) === String(expUrl));
      if (existe) {
        el.value = expUrl;
        await cargarMemoriaExpediente(expUrl);
      } else {
        actualizarBarraMemoria();
      }
    }
  } catch (err) {
    console.warn('Error cargando expedientes en chat:', err.message);
  }
}

async function enviarPregunta() {
  const campo = document.getElementById('entradaChat');
  const pregunta = campo.value.trim();
  if (!pregunta && !archivosAdjuntosParaEnvio.length) return;

  const expSeleccionado = document.getElementById('selectExpedienteChat')?.value || null;
  const archivosActuales = [...archivosAdjuntosParaEnvio];

  let textoMostrado = pregunta;
  if (archivosActuales.length) {
    textoMostrado += `\n[Archivos adjuntos: ${archivosActuales.map((a) => a.nombre).join(', ')}]`;
  }

  agregarBurbuja(textoMostrado, true);
  campo.value = '';
  archivosAdjuntosParaEnvio = [];
  renderChipsArchivos();

  // Mensaje temporal con retroalimentación progresiva en tiempo real
  const contenedor = document.getElementById('chatMensajes');
  const tempMsg = document.createElement('div');
  tempMsg.className = 'chat-burbuja chat-asistente';
  tempMsg.id = 'tempThinking';

  const pasos = [
    '🔍 Consultando antecedentes de la causa y memoria procesal...',
    '📚 Buscando doctrina y normas en OtelaxWisdom (215 leyes)...',
    '🌐 Verificando normativa actualizada en portales oficiales paraguayos...',
    '⚖️ Redactando fundamentación forense con Techapyrã IA...',
  ];
  let pasoIdx = 0;
  tempMsg.innerHTML = `<span style="color:var(--dorado)">${pasos[0]}</span>`;
  contenedor.appendChild(tempMsg);
  contenedor.scrollTop = contenedor.scrollHeight;

  const timerPasos = setInterval(() => {
    pasoIdx = (pasoIdx + 1) % pasos.length;
    if (tempMsg && tempMsg.parentNode) {
      tempMsg.innerHTML = `<span style="color:var(--dorado)">${pasos[pasoIdx]}</span>`;
    }
  }, 1400);

  try {
    const data = await apiFetch('/lexpy/chat', {
      method: 'POST',
      body: {
        pregunta: pregunta || 'Analiza los documentos adjuntos y realiza un informe procesal.',
        sesionId,
        expediente: expSeleccionado,
        archivosAdjuntos: archivosActuales,
        modo: 'MODO_CHAT',
      },
    });
    clearInterval(timerPasos);
    tempMsg.remove();
    sesionId = data.sesionId;
    agregarBurbuja(data.respuesta, false, data.fuente, data);

    // La memoria del expediente se refresca tras cada turno (bitácora .md).
    if (expSeleccionado) {
      recordarUltimoExpediente(expSeleccionado);
      estadoMemoria.expedienteId = expSeleccionado;
      estadoMemoria.sesionId = data.sesionId || estadoMemoria.sesionId;
      estadoMemoria.ultimaActividad = new Date().toISOString();
      estadoMemoria.totalTurnos = (Number(estadoMemoria.totalTurnos) || 0) + 1;
      actualizarBarraMemoria();
    }
  } catch (err) {
    clearInterval(timerPasos);
    tempMsg.remove();
    agregarBurbuja(`Error al consultar: ${err.message}`, false);
  }
}

document.getElementById('entradaChat').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') enviarPregunta();
});

const promptsAccionChat = {
  ley: 'Consulta la ley paraguaya que indicaré: explica su vigencia, ámbito de aplicación y artículos pertinentes. Cita la norma y enlaza las fuentes oficiales disponibles. Ley: [escribe el número o nombre de la ley].',
  caso: 'Quiero analizar un caso. Te compartiré los hechos y, si corresponde, documentos. Ordena los hechos, identifica cuestiones jurídicas y procesales, posibles vías y plazos relevantes; distingue datos confirmados de los que debo verificar. Caso: [describe los hechos o adjunta un documento].',
  internet: 'Busca información en internet usando las fuentes oficiales y confiables disponibles para Paraguay. Devuelve enlaces directos y fecha de consulta; separa lo verificado de lo que no pudiste comprobar. Si no tienes acceso a búsqueda web en tiempo real para esta consulta, indícalo expresamente y no inventes enlaces. Tema: [escribe qué necesitas buscar].',
};

document.querySelectorAll('[data-chat-action]').forEach((button) => {
  button.addEventListener('click', () => {
    const prompt = promptsAccionChat[button.dataset.chatAction];
    const campo = document.getElementById('entradaChat');
    if (!prompt || !campo) return;

    campo.value = campo.value.trim() ? `${campo.value.trim()}\n\n${prompt}` : prompt;
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
  });
});

const promptsSugeridosChat = {
  plazos: '¿Cuáles son los plazos perentorios para contestar una demanda ordinaria en Paraguay?',
  laboral: '¿Qué conceptos integran la indemnización por despido injustificado según la Ley 213/93?',
  sucesion: 'Requisitos para promover un juicio de sucesión intestada en Paraguay',
};

document.querySelectorAll('[data-lexpy-tab]').forEach((button) => {
  button.addEventListener('click', () => seleccionarTab(button.dataset.lexpyTab));
});

document.querySelector('[data-lexpy-action="limpiar-chat"]')
  ?.addEventListener('click', limpiarChat);

document.querySelectorAll('[data-lexpy-suggestion]').forEach((suggestion) => {
  suggestion.addEventListener('click', () => {
    const prompt = promptsSugeridosChat[suggestion.dataset.lexpySuggestion];
    if (prompt) usarSugerencia(prompt);
  });
});

document.querySelectorAll('[data-lexpy-file-input]').forEach((input) => {
  input.addEventListener('change', manejarSeleccionArchivosChat);
});

document.querySelectorAll('[data-lexpy-file-picker]').forEach((button) => {
  button.addEventListener('click', () => {
    document.getElementById(button.dataset.lexpyFilePicker)?.click();
  });
});

document.getElementById('btnEnviarPregunta').addEventListener('click', enviarPregunta);
document.getElementById('btnGenerarEscrito').addEventListener('click', redactarBorrador);
document.getElementById('btnCopiarBorrador').addEventListener('click', copiarBorrador);

// ---- Memoria persistente: selector de expediente y acciones de la barra ----
document.getElementById('selectExpedienteChat')?.addEventListener('change', async (event) => {
  const expedienteId = event.target.value || '';
  if (!expedienteId) {
    recordarUltimoExpediente('');
    sesionId = null;
    await cargarMemoriaExpediente(null);
    return;
  }
  await cargarMemoriaExpediente(expedienteId);
});

document.getElementById('btnMemoriaDescargar')?.addEventListener('click', () => descargarMemoriaIA('memoria'));
document.getElementById('btnMemoriaVer')?.addEventListener('click', abrirModalMemoria);
document.getElementById('btnMemoriaNueva')?.addEventListener('click', iniciarNuevaConversacion);
document.getElementById('btnActualizarResumenMemoria')?.addEventListener('click', actualizarResumenMemoria);
document.getElementById('btnCerrarMemoriaModal')?.addEventListener('click', cerrarModalMemoria);
document.getElementById('btnCerrarMemoriaModalPie')?.addEventListener('click', cerrarModalMemoria);

document.getElementById('modalMemoriaIA')?.addEventListener('click', (event) => {
  if (event.target === event.currentTarget) cerrarModalMemoria();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') cerrarModalMemoria();
});

async function redactarBorrador() {
  const btn = document.getElementById('btnGenerarEscrito');
  const caja = document.getElementById('cajaBorrador');
  const resultado = document.getElementById('resultadoBorrador');

  caja.classList.remove('oculto');
  resultado.textContent = '⚡ Analizando hechos y redactando documento con Techapyrã IA...';
  btn.disabled = true;

  try {
    const data = await apiFetch('/lexpy/redactar', {
      method: 'POST',
      body: {
        tipoDocumento: document.getElementById('tipoDocumento').value,
        clienteId: document.getElementById('borradorCliente').value || null,
        expedienteId: document.getElementById('borradorExpediente').value || null,
        instrucciones: document.getElementById('borradorInstrucciones').value,
      },
    });
    resultado.textContent = data.borrador;
  } catch (err) {
    resultado.textContent = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
}

function copiarBorrador() {
  const texto = document.getElementById('resultadoBorrador').textContent;
  if (!texto) return;
  navigator.clipboard.writeText(texto).then(() => {
    mostrarToast('¡Escrito copiado al portapapeles!');
  });
}

cargarSelectsRedactor();
cargarSelectExpedientesChat();

// Si viene un parámetro ?q= o ?consulta= en la URL, ejecutar automáticamente
(function () {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') || params.get('consulta');
  if (q && q.trim()) {
    const input = document.getElementById('entradaChat');
    if (input) {
      input.value = q;
      setTimeout(() => enviarPregunta(), 350);
    }
  }
})();
