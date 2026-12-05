document.addEventListener('DOMContentLoaded', async () => {
  renderBarraLateral('editor');

  const hoja = document.getElementById('hojaEditor');
  const docContainer = document.getElementById('documentContainer');
  const canvasScroller = document.getElementById('canvasScroller');
  const tituloDocInput = document.getElementById('tituloDocumento');
  const badgeExpediente = document.getElementById('badgeExpediente');

  // Sidebar y Pestañas
  const loSidebar = document.getElementById('loSidebar');
  const btnToggleSidebar = document.getElementById('btnToggleSidebar');
  const btnCloseSidebar = document.getElementById('btnCloseSidebar');
  const tabButtons = document.querySelectorAll('.lo-tab-btn');
  const tabPanes = document.querySelectorAll('.sidebar-tab-pane');

  // Copiloto IA
  const selectExpediente = document.getElementById('copilotExpediente');
  const promptInput = document.getElementById('copilotPrompt');
  const btnGenerarCopilot = document.getElementById('btnGenerarCopilot');
  const resultadoBox = document.getElementById('copilotResultadoBox');
  const textoGeneradoDiv = document.getElementById('copilotTextoGenerado');
  const btnInsertarEnCursor = document.getElementById('btnInsertarEnCursor');
  const btnCopiarBorrador = document.getElementById('btnCopiarBorrador');
  const btnDescartarBorrador = document.getElementById('btnDescartarBorrador');
  const boxTextoSeleccionado = document.getElementById('boxTextoSeleccionado');
  const previewSeleccion = document.getElementById('previewSeleccion');
  const checkUsarExpediente = document.getElementById('checkUsarExpediente');
  const checkUsarCSJ = document.getElementById('checkUsarCSJ');

  // Burbuja Flotante de IA
  const floatingAiBubble = document.getElementById('floatingAiBubble');
  const btnBubbleMejorar = document.getElementById('btnBubbleMejorar');
  const btnBubbleFundamentar = document.getElementById('btnBubbleFundamentar');
  const btnBubblePulir = document.getElementById('btnBubblePulir') || document.getElementById('btnBubblePolir');

  // Modal Guardar
  const btnGuardarEnExpediente = document.getElementById('btnGuardarEnExpediente');
  const modalGuardarCaso = document.getElementById('modalGuardarCaso');
  const btnCerrarModalGuardar = document.getElementById('btnCerrarModalGuardar');
  const btnCancelarGuardar = document.getElementById('btnCancelarGuardar');
  const selectGuardarExpediente = document.getElementById('selectGuardarExpediente');
  const inputNombreEscrito = document.getElementById('inputNombreEscrito');
  const btnConfirmarGuardarCaso = document.getElementById('btnConfirmarGuardarCaso');
  const btnDescargarDocx = document.getElementById('btnDescargarDocx');

  // Barra de Búsqueda
  const loFindbar = document.getElementById('loFindbar');
  const btnCloseFindbar = document.getElementById('btnCloseFindbar');
  const findInput = document.getElementById('findInput');
  const replaceInput = document.getElementById('replaceInput');
  const btnFindNext = document.getElementById('btnFindNext');
  const btnFindPrev = document.getElementById('btnFindPrev');
  const btnReplaceOne = document.getElementById('btnReplaceOne');
  const btnReplaceAll = document.getElementById('btnReplaceAll');

  // Métricas y Zoom
  const statusPaginas = document.getElementById('statusPaginas');
  const statusPalabras = document.getElementById('statusPalabras');
  const sliderZoom = document.getElementById('sliderZoom');
  const labelZoom = document.getElementById('labelZoom');

  let expedientesCargados = [];
  let expedienteActivo = null;
  let ultimaSeleccionTexto = '';
  let ultimoRange = null;
  let accionIAPendiente = 'redactar';

  // Configuración de párrafo estándar para edición fluida
  try {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  } catch (_) {}

  // =========================================================================
  // 1. GESTIÓN FLUIDA DEL LIENZO A4: CLIC Y ESCRITURA INMEDIATA
  // =========================================================================
  function asegurarParrafoInicial() {
    if (!hoja) return;
    const hijosValidos = Array.from(hoja.children).filter(
      (c) => !c.classList.contains('lo-corner-bl') && !c.classList.contains('lo-corner-br') && !c.classList.contains('lo-guide-box')
    );
    if (hijosValidos.length === 0) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      hoja.appendChild(p);
      return p;
    }
    return hijosValidos[hijosValidos.length - 1];
  }

  if (hoja) {
    // Si el usuario hace clic en el área blanca de la foja o al fondo,
    // garantizar que el cursor se posicione inmediatamente para escribir
    hoja.addEventListener('click', (e) => {
      if (e.target === hoja) {
        const p = asegurarParrafoInicial();
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(p);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
    });

    // Clic en el scroller o fondo del lienzo enfoca el editor automáticamente
    if (canvasScroller) {
      canvasScroller.addEventListener('click', (e) => {
        if (e.target === canvasScroller || e.target === docContainer) {
          hoja.focus();
          const p = asegurarParrafoInicial();
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(p);
            range.collapse(false);
            sel.removeAllRanges();
            sel.addRange(range);
          }
        }
      });
    }

    // Guardar selección de texto al tipear o seleccionar con el mouse
    const actualizarRango = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        ultimoRange = sel.getRangeAt(0);
        const txt = sel.toString().trim();
        ultimaSeleccionTexto = txt;

        if (txt.length > 3) {
          // Mostrar indicador en sidebar y burbuja flotante
          if (boxTextoSeleccionado && previewSeleccion) {
            boxTextoSeleccionado.style.display = 'block';
            previewSeleccion.textContent = txt.length > 70 ? txt.slice(0, 70) + '...' : txt;
          }
          mostrarBurbujaFlotante(sel);
        } else {
          if (boxTextoSeleccionado) boxTextoSeleccionado.style.display = 'none';
          ocultarBurbujaFlotante();
        }
      }
    };

    hoja.addEventListener('keyup', actualizarRango);
    hoja.addEventListener('mouseup', actualizarRango);
  }

  function mostrarBurbujaFlotante(sel) {
    if (!floatingAiBubble || !sel || !sel.rangeCount) return;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      ocultarBurbujaFlotante();
      return;
    }
    floatingAiBubble.style.top = `${window.scrollY + rect.top - 40}px`;
    floatingAiBubble.style.left = `${window.scrollX + rect.left + rect.width / 2 - 120}px`;
    floatingAiBubble.classList.add('show');
  }

  function ocultarBurbujaFlotante() {
    if (floatingAiBubble) floatingAiBubble.classList.remove('show');
  }

  // Ocultar burbuja si se hace clic fuera
  document.addEventListener('mousedown', (e) => {
    if (floatingAiBubble && !floatingAiBubble.contains(e.target) && !hoja.contains(e.target)) {
      ocultarBurbujaFlotante();
    }
  });

  // =========================================================================
  // 2. CARGA Y VINCULACIÓN DE EXPEDIENTES DEL CLIENTE
  // =========================================================================
  async function cargarExpedientes() {
    try {
      const res = await apiFetch('/expedientes');
      expedientesCargados = Array.isArray(res) ? res : (res.data || []);

      const poblarSelectorExpedientes = (select) => {
        if (!select) return;

        select.textContent = '';
        const opcionVacia = document.createElement('option');
        opcionVacia.value = '';
        opcionVacia.textContent = '— Sin expediente vinculado —';
        select.appendChild(opcionVacia);

        expedientesCargados.forEach((expediente) => {
          const opcion = document.createElement('option');
          opcion.value = String(expediente?._id || '');
          opcion.textContent = `Exp. ${String(expediente?.caratula || '').slice(0, 50)}`;
          select.appendChild(opcion);
        });
      };

      poblarSelectorExpedientes(selectExpediente);
      poblarSelectorExpedientes(selectGuardarExpediente);

      // Parámetro en URL (?expedienteId=...)
      const params = new URLSearchParams(window.location.search);
      const expId = params.get('expedienteId');
      if (expId) {
        if (selectExpediente) selectExpediente.value = expId;
        if (selectGuardarExpediente) selectGuardarExpediente.value = expId;
        vincularExpediente(expId);
      }
    } catch (err) {
      console.warn('[Editor] Error cargando expedientes:', err.message);
    }
  }

  function vincularExpediente(id) {
    expedienteActivo = expedientesCargados.find((e) => e._id === id) || null;
    const infoCausa = document.getElementById('infoCausaDetalle');

    if (expedienteActivo) {
      badgeExpediente.textContent = `Causa: ${expedienteActivo.caratula.slice(0, 32)}...`;
      badgeExpediente.className = 'badge badge-success';
      tituloDocInput.value = `Escrito - ${expedienteActivo.caratula.slice(0, 35)}`;
      inputNombreEscrito.value = `Escrito_${expedienteActivo.numeroCSJ || expedienteActivo.numero || 'Judicial'}.html`;

      if (infoCausa) {
        const clienteNom = expedienteActivo.cliente?.nombreCompleto || 'Cliente Registrado';
        const clienteCI = expedienteActivo.cliente?.cedula || expedienteActivo.cliente?.ruc || 'S/D';
        infoCausa.innerHTML = `
          <div style="background:var(--bg-hover); padding:10px; border-radius:6px; border:1px solid var(--border-color); font-size:0.8rem; display:flex; flex-direction:column; gap:6px;">
            <div><strong>Carátula:</strong> ${escapeHtml(expedienteActivo.caratula)}</div>
            <div><strong>Juzgado:</strong> ${escapeHtml(expedienteActivo.juzgado || 'Juzgado de 1ra Instancia')}</div>
            <div><strong>Fuero:</strong> ${escapeHtml(expedienteActivo.fuero || 'Civil y Comercial')}</div>
            <div><strong>Cliente:</strong> ${escapeHtml(clienteNom)} (CI: ${escapeHtml(clienteCI)})</div>
            <button class="boton btn-primario btn-sm" id="btnAutocompletarPartes" style="margin-top:8px; justify-content:center; font-size:0.75rem;">
              📥 Autocompletar Comparecencia en la Foja
            </button>
          </div>
        `;

        document.getElementById('btnAutocompletarPartes')?.addEventListener('click', () => {
          autocompletarComparecencia();
        });
      }
    } else {
      badgeExpediente.textContent = 'Sin expediente vinculado';
      badgeExpediente.className = 'badge badge-info';
      if (infoCausa) {
        infoCausa.innerHTML = `
          <p style="font-size: 0.8rem; color: var(--text-muted); text-align: center; padding: 20px 0;">
            Vincula un expediente en el selector superior para ver partes y antecedentes.
          </p>`;
      }
    }
  }

  function esMatriculaPlaceholder(m) {
    if (!m) return true;
    const limpia = String(m).replace(/[\s\.\-_]/g, '').trim();
    if (!limpia) return true;
    if (/^(9{3,}|0+|12345+|1234)$/i.test(limpia)) return true;
    if (/^(test|demo|placeholder|ficticia|ninguna|null|undefined)$/i.test(limpia)) return true;
    return false;
  }

  function autocompletarComparecencia(plantilla = null) {
    const sesion = obtenerSesion();
    const u = sesion?.usuario || {};
    const abgNombre = u.nombreCompleto || u.nombre || 'Abg. del Estudio';
    const matricula = esMatriculaPlaceholder(u.matriculaCSJ) ? '[MATRÍCULA CSJ]' : u.matriculaCSJ;
    const cedula = u.cedula || '[CÉDULA]';
    const domicilioFijo = 'Edificio BIJ, Av. Camilo Recalde c/ Capitán Miranda, Microcentro, Ciudad del Este';

    const caratula = expedienteActivo?.caratula || 'CAUSA JUDICIAL';
    const juzgado = expedienteActivo?.juzgado || 'PRIMERA INSTANCIA EN LO CIVIL Y COMERCIAL';
    const turno = expedienteActivo?.turno ? ` DEL ${expedienteActivo.turno.toUpperCase()}` : '';
    const juezGenero = expedienteActivo?.juezGenero === 'F' ? 'SEÑORA JUEZA' : 'SEÑOR JUEZ';
    const juezNombreStr = expedienteActivo?.juezNombre ? `, DRA./DR. ${expedienteActivo.juezNombre.toUpperCase()}` : '';
    const clienteNom = expedienteActivo?.cliente?.nombreCompleto || '[PARTE PATROCINADA]';
    const clienteCI = expedienteActivo?.cliente?.cedula || expedienteActivo?.cliente?.ruc || '[C.I.]';

    let objetoTexto = `OBJETO: PROMOVER ACCIÓN JUDICIAL.-`;
    let petitorioTexto = `<p>1. Tenerme por presentado en el carácter invocado y por constituido el domicilio procesal en el lugar indicado.</p><p>2. Tener por deducida la presente acción judicial y correr traslado a la contraria en los términos de ley.</p><p>3. Oportunamente, dictar Sentencia Definitiva haciendo lugar a la pretensión con costas.</p>`;
    let cuerpoTexto = `<p><strong>I. HECHOS:</strong></p><p>Que, vengo por el presente escrito a deducir la acción de referencia, fundada en los siguientes antecedentes fácticos que paso a exponer detalladamente a V.S.: ...</p><p>&nbsp;</p><p><strong>II. DERECHO:</strong></p><p>Fundo la presente acción en las disposiciones de la Constitución Nacional de 1992, el Código Civil Paraguayo (Ley N° 1183/85) y las reglas adjetivas del Código Procesal Civil (Ley N° 1337/88).-</p><p>&nbsp;</p><p><strong>III. PRUEBAS:</strong></p><p>A los efectos de acreditar los extremos invocados, ofrezco los siguientes medios probatorios: Documental, Testimonial y Pericial.-</p>`;

    if (plantilla === 'contestacion') {
      objetoTexto = `OBJETO: OPONER EXCEPCIONES PREVIAS Y CONTESTAR DEMANDA.-`;
      cuerpoTexto = `
        <p><strong>I. EXCEPCIÓN PREVIA DE DEFECTO LEGAL / FALTA DE PERSONERÍA / PRESCRIPCIÓN:</strong></p>
        <p>En forma previa y de especial pronunciamiento, conforme al Art. 224 del Código Procesal Civil, vengo a oponer formal excepción en contra de las pretensiones de la parte actora, por concurrir causa extintiva e inhabilidad manifiesta del título accionado...</p>
        <p>&nbsp;</p>
        <p><strong>II. CONTESTACIÓN DE DEMANDA EN SUBSIDIO:</strong></p>
        <p>Negativa de los hechos: Niego categóricamente todos y cada uno de los hechos que no sean expresamente reconocidos en este responde. En particular niego que mi representado adeude suma alguna a la actora...</p>
        <p>&nbsp;</p>
        <p><strong>III. DERECHO:</strong></p>
        <p>Fundo la defensa en los Arts. 224, 235 y concordantes del Código Procesal Civil y Código Civil Paraguayo.</p>
        <p>&nbsp;</p>
        <p><strong>IV. PRUEBAS:</strong></p>
        <p>Ofrezco constancias documentales adjuntas y pericial contable en caso de desconocimiento.</p>
      `;
      petitorioTexto = `<p>1. Tenerme por presentado y por constituido el domicilio procesal.</p><p>2. Tener por opuestas las excepciones previas y por contestada la demanda en tiempo y forma oportunos.</p><p>3. En su hora, dictar resolución rechazando la demanda en todos sus términos, con expresa imposición de costas a la actora.</p>`;
    } else if (plantilla === 'laboral') {
      const qp = new URLSearchParams(window.location.search);
      const trab = qp.get('trabajador') || clienteNom;
      const emp = qp.get('empleador') || '[PATRONAL DEMANDADA]';
      const tot = qp.get('total') ? formatoGs(qp.get('total')) : '...';
      const pre = qp.get('preaviso') ? formatoGs(qp.get('preaviso')) : '...';
      const ind = qp.get('indemnizacion') ? formatoGs(qp.get('indemnizacion')) : '...';
      const agui = qp.get('aguinaldo') ? formatoGs(qp.get('aguinaldo')) : '...';
      const vac = qp.get('vacaciones') ? formatoGs(qp.get('vacaciones')) : '...';
      const cargoTrab = qp.get('cargo') || '[CARGO]';
      const fi = qp.get('ingreso') || '[FECHA INGRESO]';
      const fs = qp.get('salida') || '[FECHA DESPIDO]';

      objetoTexto = `OBJETO: PROMOVER DEMANDA LABORAL POR DESPIDO INJUSTIFICADO Y COBRO DE GUARANÍES.-`;
      cuerpoTexto = `
        <p><strong>I. RELACIÓN LABORAL Y ANTECEDENTES FÁCTICOS:</strong></p>
        <p>El trabajador <strong>${escapeHtml(trab)}</strong> ingresó a prestar servicios bajo subordinación de la patronal <strong>${escapeHtml(emp)}</strong> en fecha ${escapeHtml(fi)}, desempeñándose como ${escapeHtml(cargoTrab)}. En fecha ${escapeHtml(fs)}, se produjo el despido injustificado sin que mediara preaviso legal ni el pago de las indemnizaciones establecidas de orden público en el Código del Trabajo...</p>
        <p>&nbsp;</p>
        <p><strong>II. LIQUIDACIÓN DE RUBROS DEMANDADOS (CÁLCULO OFICIAL MTESS):</strong></p>
        <p>1. Indemnización por despido injustificado (Art. 91 CT): Gs. <strong>${escapeHtml(ind)}</strong></p>
        <p>2. Falta de Preaviso legal (Art. 92 CT): Gs. <strong>${escapeHtml(pre)}</strong></p>
        <p>3. Aguinaldo proporcional devengado (Art. 243 CT): Gs. <strong>${escapeHtml(agui)}</strong></p>
        <p>4. Vacaciones proporcionales causadas (Art. 218 CT): Gs. <strong>${escapeHtml(vac)}</strong></p>
        <p><strong>MONTO TOTAL RECLAMADO: GS. ${escapeHtml(tot)}.-</strong> (más intereses moratorios y costas)</p>
        <p>&nbsp;</p>
        <p><strong>III. DERECHO:</strong></p>
        <p>Fundo esta acción en los Arts. 86 a 100 de la Constitución Nacional de 1992, Arts. 79, 91, 92, 218, 243 y concs. del Código del Trabajo (Ley 213/93 y modif. Ley 496/95), y el Código Procesal del Trabajo.</p>
        <p>&nbsp;</p>
        <p><strong>IV. PRUEBAS:</strong></p>
        <p>Se adjuntan liquidación pericial oficial MTESS, comprobantes y constancias laborales.</p>
      `;
      petitorioTexto = `<p>1. Tenerme por presentado y por constituido el domicilio procesal indicado.</p><p>2. Tener por promovida la demanda laboral en contra de ${escapeHtml(emp)} y correr traslado por el plazo de ley.</p><p>3. Oportunamente, dictar Sentencia condenando a la demandada al pago íntegro de la suma de Gs. ${escapeHtml(tot)} con más intereses y costas.</p>`;
    } else if (plantilla === 'penal') {
      objetoTexto = `OBJETO: SOLICITAR REVISIÓN DE MEDIDAS CAUTELARES Y SUSTITUCIÓN POR MEDIDAS ALTERNATIVAS A LA PRISIÓN.-`;
      cuerpoTexto = `
        <p><strong>I. PROCEDENCIA DE LA REVISIÓN (ART. 250 CPP):</strong></p>
        <p>Que habiendo variado las circunstancias fácticas tenidas en cuenta al momento de decretar la medida cautelar privativa de libertad, concurren los presupuestos legales para ordenar su sustitución o revocación, habida cuenta de que el peligro de fuga y de obstrucción han quedado desvirtuados fehacientemente...</p>
        <p>&nbsp;</p>
        <p><strong>II. ACREDITACIÓN DE ARRAIGO Y FIANZA:</strong></p>
        <p>Se adjunta constancia de domicilio real fehaciente (arraigo domiciliario), contrato laboral vigente (arraigo laboral) y fianza personal y real prestada por fiador de solvencia acreditada...</p>
        <p>&nbsp;</p>
        <p><strong>III. DERECHO:</strong></p>
        <p>Fundo esta petición en los Arts. 19 de la Constitución Nacional, Arts. 245, 246, 250, 252 y concs. del Código Procesal Penal (Ley 1286/98 y modif.).</p>
      `;
      petitorioTexto = `<p>1. Tenerme por presentado y por constituido el domicilio procesal.</p><p>2. Fijar fecha de audiencia de revisión de medidas cautelares a la mayor brevedad.</p><p>3. Disponer la libertad del imputado bajo las reglas de conducta y medidas alternativas solicitadas.</p>`;
    } else if (plantilla === 'urgimiento') {
      objetoTexto = `OBJETO: URGIR DESPACHO Y PROVIDENCIA JUDICIAL - IMPULSO DE AUTOS (EVITAR CADUCIDAD ART. 172 CPC).-`;
      cuerpoTexto = `
        <p><strong>I. MANIFESTACIONES:</strong></p>
        <p>Que encontrándose pendientes de proveimiento las presentaciones y traslados de autos, vengo muy respetuosamente a urgir el dictado de la resolución correspondiente que impulse el procedimiento hacia su culminación natural, manifestando expreso e inequívoco interés de esta parte en la prosecución del juicio, interrumpiendo cualquier eventual cómputo de inactividad a los términos del Art. 172 del Código Procesal Civil...</p>
        <p>&nbsp;</p>
        <p><strong>II. DERECHO:</strong></p>
        <p>Art. 172 y concordantes de la Ley N° 1337/88 (Código Procesal Civil Paraguayo).</p>
      `;
      petitorioTexto = `<p>1. Tener por urgida la causa y por manifestado el formal impulso procesal de autos.</p><p>2. Dictar la providencia de trámite de rigor.</p>`;
    } else if (plantilla === 'telegrama') {
      objetoTexto = `TELEGRAMA COLACIONADO JUDICIAL - INTIMACIÓN FORMAL PREJUDICIAL.-`;
      cuerpoTexto = `
        <p>POR EL PRESENTE MEDIO INTIMO A USTED EN SU CARÁCTER DE [DEUDOR/PATRONAL] A QUE EN EL PLAZO PERENTORIO DE 48 HORAS DE RECIBIDO ESTE TELEGRAMA PROCEDA AL PAGO ÍNTEGRO DE LA SUMA DE GS. [MONTO] EN CONCEPTO DE [CONCEPTO RECLAMADO], BAJO EXPRESO APERCIBIMIENTO DE INICIAR EN CASO DE INCUMPLIMIENTO LAS ACCIONES LEGALES ANTE LOS TRIBUNALES COMPETENTES, CON MÁS INTERESES, DAÑOS Y COSTAS JUDICIALES.- QUEDA USTED DEBIDAMENTE NOTIFICADO.-</p>
      `;
      petitorioTexto = `<p>REMITENTE: ABG. ${escapeHtml(abgNombre)} - DOMICILIO: ${escapeHtml(domicilioFijo)}</p>`;
    }

    const textoCompleto = `
      <p style="text-align: right; margin-bottom: 2rem;"><strong>${objetoTexto}</strong></p>
      <p><strong>${juezGenero} DE ${escapeHtml(juzgado.toUpperCase())}${escapeHtml(turno)}${escapeHtml(juezNombreStr)}:</strong></p>
      <p>&nbsp;</p>
      <p><strong>ABG. ${escapeHtml(abgNombre.toUpperCase())}</strong>, con Matrícula CSJ N° ${escapeHtml(matricula)}, C.I. N° ${escapeHtml(cedula)}, en representación de <strong>${escapeHtml(clienteNom)}</strong> (C.I./RUC: ${escapeHtml(clienteCI)}), constituyendo domicilio procesal en <strong>${escapeHtml(domicilioFijo)}</strong>, en los autos caratulados: <em>"${escapeHtml(caratula)}"</em>, a V.S. respetuosamente digo:</p>
      <p>&nbsp;</p>
      ${cuerpoTexto}
      <p>&nbsp;</p>
      <p><strong>PETITORIO:</strong></p>
      ${petitorioTexto}
      <p>&nbsp;</p>
      <p style="text-align: right; margin-top: 3.5rem;"><strong>PROVEER DE CONFORMIDAD Y SERÁ JUSTICIA.-</strong></p>
      <p>&nbsp;</p>
      <p style="text-align: center; margin-top: 2rem;">
        __________________________________<br>
        <strong>ABG. ${escapeHtml(abgNombre.toUpperCase())}</strong><br>
        Matrícula CSJ N° ${escapeHtml(matricula)}
      </p>
    `;

    hoja.innerHTML = textoCompleto;
    hoja.focus();
    actualizarMetricas();
  }

  selectExpediente?.addEventListener('change', (e) => vincularExpediente(e.target.value));

  // =========================================================================
  // 3. BARRA DE MENÚS DESPLEGABLES LIBREOFFICE WRITER
  // =========================================================================
  document.querySelectorAll('.lo-menu-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const menuId = 'menu' + btn.dataset.menu.charAt(0).toUpperCase() + btn.dataset.menu.slice(1);
      const menu = document.getElementById(menuId);

      // Cerrar otros menús abiertos
      document.querySelectorAll('.lo-dropdown-menu').forEach((m) => {
        if (m !== menu) m.classList.remove('show');
      });
      document.querySelectorAll('.lo-menu-btn').forEach((b) => {
        if (b !== btn) b.classList.remove('active');
      });

      if (menu) {
        menu.classList.toggle('show');
        btn.classList.toggle('active');
      }
    });
  });

  document.addEventListener('click', () => {
    document.querySelectorAll('.lo-dropdown-menu').forEach((m) => m.classList.remove('show'));
    document.querySelectorAll('.lo-menu-btn').forEach((b) => b.classList.remove('active'));
  });

  // Acciones de Menú
  document.getElementById('menuItemNuevo')?.addEventListener('click', () => {
    if (confirm('¿Deseas iniciar un nuevo escrito? Se limpiará el contenido actual.')) {
      hoja.innerHTML = '<p>&nbsp;</p>';
      hoja.focus();
      actualizarMetricas();
    }
  });
  document.getElementById('btnToolbarNuevo')?.addEventListener('click', () => {
    document.getElementById('menuItemNuevo')?.click();
  });

  document.getElementById('menuItemGuardar')?.addEventListener('click', () => {
    abrirModalGuardar();
  });
  document.getElementById('btnToolbarGuardar')?.addEventListener('click', () => {
    abrirModalGuardar();
  });
  btnGuardarEnExpediente?.addEventListener('click', () => {
    abrirModalGuardar();
  });

  document.getElementById('menuItemSaltoPagina')?.addEventListener('click', () => {
    insertarSaltoDePagina();
  });
  document.getElementById('btnInsertarSaltoPagina')?.addEventListener('click', () => {
    insertarSaltoDePagina();
  });

  function insertarSaltoDePagina() {
    const separador = '<div style="page-break-after: always; height: 1px; border-bottom: 2px dashed #94a3b8; margin: 2rem 0; text-align: center; color: #94a3b8; font-size: 10px;" contenteditable="false">— SALTO DE FOJA JUDICIAL —</div><p>&nbsp;</p>';
    document.execCommand('insertHTML', false, separador);
    hoja.focus();
    actualizarMetricas();
  }

  // =========================================================================
  // 4. BARRAS DE HERRAMIENTAS: COMANDOS DE FORMATO EJECUTABLES
  // =========================================================================
  document.querySelectorAll('[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const cmd = btn.dataset.cmd;
      document.execCommand(cmd, false, null);
      hoja.focus();
      actualizarMetricas();
    });
  });

  // Estilo de texto (Párrafo, Título 1, etc.)
  document.getElementById('selectEstiloTexto')?.addEventListener('change', (e) => {
    document.execCommand('formatBlock', false, `<${e.target.value}>`);
    hoja.focus();
  });

  // Tipografía
  document.getElementById('selectFuente')?.addEventListener('change', (e) => {
    document.execCommand('fontName', false, e.target.value);
    hoja.focus();
  });

  // Tamaño de Fuente (Stepper estilo Google Docs e input numérico)
  const inputTamano = document.getElementById('inputTamanoFuente');
  const btnDisminuir = document.getElementById('btnDisminuirTamano');
  const btnAumentar = document.getElementById('btnAumentarTamano');
  const selectTamano = document.getElementById('selectTamano');

  function aplicarTamanoFuente(pt) {
    let numPt = parseInt(pt, 10);
    if (isNaN(numPt) || numPt < 6) numPt = 6;
    if (numPt > 72) numPt = 72;
    if (inputTamano) inputTamano.value = numPt;

    let fontSizeLevel = 3;
    if (numPt <= 10) fontSizeLevel = 2;
    else if (numPt <= 12) fontSizeLevel = 3;
    else if (numPt <= 14) fontSizeLevel = 4;
    else if (numPt <= 16) fontSizeLevel = 5;
    else if (numPt <= 20) fontSizeLevel = 6;
    else fontSizeLevel = 7;

    document.execCommand('fontSize', false, fontSizeLevel);
    if (selectTamano) selectTamano.value = String(fontSizeLevel);
    hoja.focus();
    actualizarMetricas();
  }

  btnDisminuir?.addEventListener('click', (e) => {
    e.preventDefault();
    let cur = parseInt(inputTamano?.value || '12', 10);
    aplicarTamanoFuente(cur - 1);
  });

  btnAumentar?.addEventListener('click', (e) => {
    e.preventDefault();
    let cur = parseInt(inputTamano?.value || '12', 10);
    aplicarTamanoFuente(cur + 1);
  });

  inputTamano?.addEventListener('change', (e) => {
    aplicarTamanoFuente(e.target.value);
  });

  selectTamano?.addEventListener('change', (e) => {
    document.execCommand('fontSize', false, e.target.value);
    hoja.focus();
  });

  // Color de texto y Resaltado
  document.getElementById('inputColorTexto')?.addEventListener('input', (e) => {
    document.execCommand('foreColor', false, e.target.value);
    hoja.focus();
  });
  document.getElementById('inputColorResaltado')?.addEventListener('input', (e) => {
    document.execCommand('hiliteColor', false, e.target.value);
    hoja.focus();
  });

  // Interlineado
  document.getElementById('selectInterlineado')?.addEventListener('change', (e) => {
    hoja.style.lineHeight = e.target.value;
  });

  // =========================================================================
  // 5. FÓRMULAS FORENSES CSJ (Inserción Ordenada con Espaciado Judicial)
  // =========================================================================
  const selectFormulasCSJ = document.getElementById('selectFormulasCSJ');
  if (selectFormulasCSJ) {
    selectFormulasCSJ.addEventListener('change', (e) => {
      const valor = e.target.value;
      if (!valor) return;
      insertarFormulaJudicial(valor);
      selectFormulasCSJ.value = '';
    });
  }

  function insertarFormulaJudicial(tipo) {
    let html = '';
    switch (tipo) {
      case 'objeto':
        html = '<p style="text-align: right; margin-bottom: 1.8rem;"><strong>OBJETO: PROMOVER DEMANDA ORDINARIA.-</strong></p><p>&nbsp;</p>';
        break;
      case 'juez':
        html = '<p><strong>SEÑOR JUEZ DE PRIMERA INSTANCIA EN LO CIVIL Y COMERCIAL:</strong></p><p>&nbsp;</p>';
        break;
      case 'abogado':
        html = '<p><strong>ABG. [NOMBRE DEL PROFESIONAL]</strong>, con Matrícula CSJ N° [MATRÍCULA], fijando domicilio procesal en la calle [DIRECCIÓN], a V.S. respetuosamente digo:</p><p>&nbsp;</p>';
        break;
      case 'derecho':
        html = '<p><strong>DERECHO:</strong> Fundo la presente acción en las prescripciones de la Ley Nº 1183/85 (Código Civil) y las reglas de procedimiento de la Ley Nº 1337/88 (Código Procesal Civil).-</p><p>&nbsp;</p>';
        break;
      case 'petitorio':
        html = '<p><strong>PETITORIO:</strong></p><p>1. Tenerme por presentado y por constituido el domicilio procesal indicado.</p><p>2. Tener por promovida la presente demanda en tiempo y forma, corriendo traslado a la parte contraria.</p><p>3. Oportunamente, dictar Sentencia Definitiva haciendo lugar a la pretensión con costas.-</p><p>&nbsp;</p>';
        break;
      case 'justicia':
        html = '<p style="text-align: right; margin-top: 3rem;"><strong>SERÁ JUSTICIA.-</strong></p><p>&nbsp;</p>';
        break;
      case 'otrosi':
        html = '<p><strong>OTROSÍ DIGO:</strong> A los efectos legales pertinentes, manifiesto que dejo expresa reserva de articular las demás defensas y recursos que a mi derecho correspondan.-</p><p>&nbsp;</p>';
        break;
      case 'firma':
        html = '<div style="margin-top: 4rem; text-align: center; width: 260px; margin-left: auto; margin-right: 0;"><div style="border-top: 1px solid #000; padding-top: 4px;"><strong>ABG. [NOMBRE DEL PROFESIONAL]</strong><br>Matrícula CSJ N° [MATRÍCULA]</div></div><p>&nbsp;</p>';
        break;
      case 'fecha':
        const hoy = new Date();
        const opciones = { year: 'numeric', month: 'long', day: 'numeric' };
        const fechaStr = hoy.toLocaleDateString('es-PY', opciones);
        html = `<p style="text-align: right; margin-bottom: 1.5rem;">Asunción, ${fechaStr}.-</p><p>&nbsp;</p>`;
        break;
    }

    if (html) {
      document.execCommand('insertHTML', false, html);
      hoja.focus();
      actualizarMetricas();
    }
  }

  // Atajos de menú para fórmulas
  document.getElementById('menuInsertObjeto')?.addEventListener('click', () => insertarFormulaJudicial('objeto'));
  document.getElementById('menuInsertJuez')?.addEventListener('click', () => insertarFormulaJudicial('juez'));
  document.getElementById('menuInsertDerecho')?.addEventListener('click', () => insertarFormulaJudicial('derecho'));
  document.getElementById('menuInsertPetitorio')?.addEventListener('click', () => insertarFormulaJudicial('petitorio'));
  document.getElementById('menuInsertJusticia')?.addEventListener('click', () => insertarFormulaJudicial('justicia'));
  document.getElementById('menuInsertFirma')?.addEventListener('click', () => insertarFormulaJudicial('firma'));
  document.getElementById('menuInsertFecha')?.addEventListener('click', () => insertarFormulaJudicial('fecha'));

  // =========================================================================
  // 6. MÁRGENES PROCESALES CSJ & GUÍAS VISUALES
  // =========================================================================
  const selectMargenes = document.getElementById('selectMargenes');
  if (selectMargenes) {
    selectMargenes.addEventListener('change', (e) => {
      hoja.classList.remove('margen-estandar', 'margen-estrecho', 'margen-amplio');
      const val = e.target.value;
      if (val === 'estandar') hoja.classList.add('margen-estandar');
      else if (val === 'estrecho') hoja.classList.add('margen-estrecho');
      else if (val === 'amplio') hoja.classList.add('margen-amplio');
      actualizarRuler(val);
    });
  }

  const btnToggleGuias = document.getElementById('btnToggleGuias');
  if (btnToggleGuias) {
    btnToggleGuias.addEventListener('click', () => {
      hoja.classList.toggle('mostrar-guias');
      btnToggleGuias.classList.toggle('active');
    });
  }

  const btnToggleRegla = document.getElementById('btnToggleRegla');
  const rulerContainer = document.getElementById('rulerContainer');
  if (btnToggleRegla && rulerContainer) {
    btnToggleRegla.addEventListener('click', () => {
      const visible = rulerContainer.style.display !== 'none';
      rulerContainer.style.display = visible ? 'none' : 'flex';
      btnToggleRegla.classList.toggle('active', !visible);
    });
  }

  function actualizarRuler(tipoMargen) {
    const ml = document.querySelector('.lo-ruler-margin-left');
    const mr = document.querySelector('.lo-ruler-margin-right');
    if (!ml || !mr) return;

    if (tipoMargen === 'estandar') {
      ml.style.width = '98px';
      ml.textContent = '2.5 cm';
      mr.style.width = '98px';
      mr.textContent = '2.5 cm';
    } else if (tipoMargen === 'estrecho') {
      ml.style.width = '58px';
      ml.textContent = '1.5 cm';
      mr.style.width = '58px';
      mr.textContent = '1.5 cm';
    } else if (tipoMargen === 'amplio') {
      ml.style.width = '175px';
      ml.textContent = '4.5 cm';
      mr.style.width = '98px';
      mr.textContent = '2.5 cm';
    } else {
      // Judicial CSJ oficial
      ml.style.width = '155px';
      ml.textContent = '4.0 cm (Cosido)';
      mr.style.width = '78px';
      mr.textContent = '2.0 cm';
    }
  }

  // =========================================================================
  // 7. ZOOM Y AJUSTE AL ANCHO
  // =========================================================================
  function aplicarZoom(val) {
    if (!docContainer) return;
    if (val === 'auto') {
      const anchoDisp = (canvasScroller ? canvasScroller.clientWidth : window.innerWidth - 400) - 60;
      const factor = Math.min(Math.max(anchoDisp / 816, 0.65), 1.0);
      docContainer.style.transform = `scale(${factor})`;
      if (sliderZoom) sliderZoom.value = Math.round(factor * 100);
      if (labelZoom) labelZoom.textContent = `${Math.round(factor * 100)}%`;
    } else {
      const n = parseFloat(val) || 1;
      docContainer.style.transform = n === 1 ? 'none' : `scale(${n})`;
      if (sliderZoom) sliderZoom.value = Math.round(n * 100);
      if (labelZoom) labelZoom.textContent = `${Math.round(n * 100)}%`;
    }
  }

  document.getElementById('selectZoomHoja')?.addEventListener('change', (e) => aplicarZoom(e.target.value));
  sliderZoom?.addEventListener('input', (e) => aplicarZoom(e.target.value / 100));

  // =========================================================================
  // 8. ASISTENTE IA ULTRARRÁPIDO Y OPTIMIZADO (Bajo Consumo de Tokens)
  // =========================================================================
  let isGenerating = false;
  let isApplying = false;
  let modoAplicacionPendiente = null;
  let rangoSeleccionPendiente = null;

  function obtenerTextoLimpioEditor() {
    if (!hoja) return '';
    const clone = hoja.cloneNode(true);
    clone.querySelectorAll('.lo-corner-bl, .lo-corner-br, .lo-guide-box').forEach((el) => el.remove());
    return clone.innerText.trim();
  }

  function esPlantillaInicial(texto) {
    if (!texto) return true;
    const t = texto.toLowerCase();
    return (
      t.includes('[nombre del profesional]') ||
      t.includes('[matricula]') ||
      t.includes('[describe aquí los hechos') ||
      t.includes('describe aqui los hechos') ||
      t.includes('[parte demandada]')
    );
  }

  /**
   * Extrae de forma limpia el texto judicial, removiendo envoltorios JSON rotos,
   * etiquetas <<<ESCRITO>>> o delimitadores residuales.
   */
  function desempacarTextoEscritoLimpio(rawTexto) {
    if (!rawTexto) return '';
    let str = String(rawTexto).trim();

    // 1. Extraer entre delimitadores <<<ESCRITO>>> y <<<FIN_ESCRITO>>>
    if (str.includes('<<<ESCRITO>>>')) {
      const match = str.match(/<<<ESCRITO>>>([\s\S]*?)(?:<<<FIN_ESCRITO>>>|$)/i);
      if (match && match[1].trim()) {
        str = match[1].trim();
      }
    }

    // 2. Si vino con JSON crudo que contiene "textoEscrito"
    if (str.startsWith('{') && str.includes('"textoEscrito"')) {
      try {
        const parsed = JSON.parse(str);
        if (parsed.textoEscrito) str = String(parsed.textoEscrito).trim();
      } catch (_) {
        const match = str.match(/"textoEscrito"\s*:\s*"([\s\S]*?)(?:"\s*,\s*"estrategia"|"\s*,\s*"basesNormativas"|"\s*}\s*$|$)/i);
        if (match && match[1]) {
          str = match[1]
            .replace(/\\n/g, '\n')
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, '\\')
            .trim();
        }
      }
    }

    // 3. Remover bloques de código markdown o delimitadores residuales
    str = str
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .replace(/<<<FIN_ESCRITO>>>/g, '')
      .replace(/<<<META_JSON>>>[\s\S]*?<<<FIN_META_JSON>>>/g, '')
      .trim();

    return str;
  }

  /**
   * Reemplaza de forma atómica y completa el escrito de la foja,
   * eliminando cualquier plantilla inicial residual, texto previo o párrafos viejos,
   * preservando únicamente los marcadores visuales (.lo-corner-*, .lo-guide-box).
   */
  function aplicarEscritoCompletoAFoja(contenidoTextoOHtml) {
    const elFoja = document.getElementById('hojaEditor') ||
                   document.getElementById('editor-content') ||
                   document.querySelector('.hoja-pagina-lo') ||
                   document.querySelector('.lo-page');
    if (!elFoja) return;

    // Escudo: si el texto viene con JSON o delimitadores, desempacarlo
    const textoLimpio = desempacarTextoEscritoLimpio(contenidoTextoOHtml);

    let htmlInsertar = textoLimpio;
    if (!textoLimpio.includes('<p>') && !textoLimpio.includes('<div')) {
      htmlInsertar = textoLimpio
        .split(/\n\s*\n/)
        .filter((p) => p.trim())
        .map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`)
        .join('');
    }

    // 1. Identificar y resguardar marcadores visuales (.lo-corner-*, .lo-guide-box)
    const marcadores = Array.from(
      elFoja.querySelectorAll('.lo-corner-bl, .lo-corner-br, .lo-guide-box')
    );

    // 2. Eliminar de raíz todos los nodos hijos previos (párrafos, textos, plantillas residuales)
    while (elFoja.firstChild) {
      elFoja.removeChild(elFoja.firstChild);
    }

    // 3. Reinsertar los marcadores visuales limpios de LibreOffice
    if (marcadores.length > 0) {
      marcadores.forEach((m) => elFoja.appendChild(m));
    } else {
      const cbl = document.createElement('div');
      cbl.className = 'lo-corner-bl';
      cbl.contentEditable = 'false';
      const cbr = document.createElement('div');
      cbr.className = 'lo-corner-br';
      cbr.contentEditable = 'false';
      const gbox = document.createElement('div');
      gbox.className = 'lo-guide-box';
      gbox.contentEditable = 'false';
      elFoja.appendChild(cbl);
      elFoja.appendChild(cbr);
      elFoja.appendChild(gbox);
    }

    // 4. Insertar los nuevos párrafos limpios generados (sin append ni prepend sobre texto previo)
    const contenedor = document.createElement('div');
    contenedor.innerHTML = htmlInsertar || '<p>&nbsp;</p>';
    while (contenedor.firstChild) {
      elFoja.appendChild(contenedor.firstChild);
    }

    elFoja.focus();
    actualizarMetricas();
  }

  // Chips de acción rápida
  document.querySelectorAll('.btn-chip[data-action]').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (isGenerating) return;
      document.querySelectorAll('.btn-chip[data-action]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      accionIAPendiente = chip.dataset.action;

      if (accionIAPendiente === 'mejorar' || accionIAPendiente === 'pulir' || accionIAPendiente === 'polir') {
        if (!ultimaSeleccionTexto || ultimaSeleccionTexto.length < 4) {
          accionIAPendiente = 'mejorar_todo';
        }
      }
      ejecutarAsistenteIA(accionIAPendiente);
    });
  });

  // Acciones desde burbuja flotante
  btnBubbleMejorar?.addEventListener('click', () => {
    ocultarBurbujaFlotante();
    abrirSidebarTab('tabCopilot');
    ejecutarAsistenteIA('mejorar');
  });
  btnBubbleFundamentar?.addEventListener('click', () => {
    ocultarBurbujaFlotante();
    abrirSidebarTab('tabCopilot');
    ejecutarAsistenteIA('fundamentar_csj');
  });
  btnBubblePulir?.addEventListener('click', () => {
    ocultarBurbujaFlotante();
    abrirSidebarTab('tabCopilot');
    ejecutarAsistenteIA('pulir');
  });

  // Botón Principal de Generación
  btnGenerarCopilot?.addEventListener('click', () => {
    if (isGenerating) return;
    ejecutarAsistenteIA(accionIAPendiente || 'redactar');
  });

  async function ejecutarAsistenteIA(accion) {
    if (isGenerating) return;
    const instrucciones = promptInput ? promptInput.value.trim() : '';

    // No inyectar expediente si el selector está en "Sin expediente vinculado"
    const expId = (selectExpediente && selectExpediente.value && selectExpediente.value !== 'sin_vincular')
      ? selectExpediente.value
      : null;

    const textoEditorCompleto = obtenerTextoLimpioEditor();
    const esPlantillaMuestra = esPlantillaInicial(textoEditorCompleto);

    const esAccionMejora =
      accion === 'mejorar_todo' ||
      accion === 'mejorar' ||
      accion === 'pulir' ||
      accion === 'polir' ||
      accion === 'corregir' ||
      /mejora|mejorar|pulir|polir|corregir/i.test(instrucciones);

    // Solo se considera mejora de todo el documento si hay texto real del usuario y no es solo la plantilla inicial
    const tieneTextoReal = Boolean(textoEditorCompleto) && !esPlantillaMuestra;
    const esMejoraTodo =
      accion === 'mejorar_todo' ||
      (esAccionMejora && !ultimaSeleccionTexto && tieneTextoReal) ||
      (/todo\s+el\s+(texto|escrito)|completo/i.test(instrucciones) && tieneTextoReal);

    if (accion === 'mejorar_todo' && !tieneTextoReal) {
      mostrarToast('La foja de trabajo contiene la plantilla inicial de muestra. Escribe o pega tu escrito antes de usar "Mejorar Todo", o ingresa una instrucción para redactar un escrito nuevo.');
      return;
    }

    isGenerating = true;
    btnGenerarCopilot.disabled = true;
    btnGenerarCopilot.textContent = '⚡ Techapyrã IA razonando...';
    if (resultadoBox) resultadoBox.style.display = 'block';
    if (textoGeneradoDiv) textoGeneradoDiv.textContent = 'Consultando acervo normativo de OtelaxWisdom y estructurando razonamiento dividido...';

    // Determinar modo de aplicación previo a la llamada
    modoAplicacionPendiente = (ultimaSeleccionTexto && !esMejoraTodo) ? 'seleccion' : 'todo';
    rangoSeleccionPendiente = (modoAplicacionPendiente === 'seleccion') ? ultimoRange : null;

    try {
      const res = await apiFetch('/api/v1/editor/razonamiento', {
        method: 'POST',
        body: {
          instruccion: instrucciones,
          accion: accion,
          textoCompleto: esMejoraTodo ? textoEditorCompleto : '',
          textoSeleccionado: (modoAplicacionPendiente === 'seleccion') ? (ultimaSeleccionTexto || '') : '',
          expedienteId: expId,
        },
      });

      const datos = res.datos || {};
      const textoLimpio = desempacarTextoEscritoLimpio(datos.textoEscrito || '');

      // PARTE A: Texto limpio del escrito judicial
      if (textoGeneradoDiv) {
        textoGeneradoDiv.textContent = textoLimpio || 'No se pudo generar el texto judicial.';
      }

      // Actualizar texto del botón de inserción
      if (btnInsertarEnCursor) {
        if (modoAplicacionPendiente === 'seleccion') {
          btnInsertarEnCursor.textContent = '✓ Reemplazar Selección en Foja';
        } else {
          btnInsertarEnCursor.textContent = '✓ Reemplazar Todo el Escrito en Foja';
        }
      }

      // PARTE B: Estrategia, Bases Normativas y Checklist de Riesgos
      const elEstrategia = document.getElementById('copilotEstrategiaTexto');
      if (elEstrategia) {
        elEstrategia.innerHTML = `<p style="margin:0 0 6px;"><strong>Interpretación y estrategia propuesta por IA (requiere revisión profesional):</strong> ${escapeHtml(datos.estrategia || 'No se generó una estrategia.')}</p>`;
      }

      const elBases = document.getElementById('copilotBasesNormativas');
      if (elBases && Array.isArray(datos.basesNormativas) && datos.basesNormativas.length > 0) {
        elBases.innerHTML = datos.basesNormativas.map((b) => `
          <div style="background:var(--bg-hover); padding:4px 8px; border-radius:4px; font-size:0.72rem; border-left:2px solid #3b82f6;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${escapeHtml(b.fuente || 'Fuente jurídica')} ${escapeHtml(b.articulo || '')}</strong>
              <span class="badge" style="font-size:0.65rem; background:#1e3a5f; color:#93c5fd;">Coincidencia en evidencia</span>
            </div>
            <div style="color:var(--texto-muted); margin-top:2px;">${escapeHtml(b.resumen || '')}</div>
            <div style="color:var(--texto-muted); margin-top:2px;">Verificación: ${escapeHtml(b.estadoVerificacion || 'Pendiente')} · Vigencia: ${escapeHtml(b.estadoVigencia || 'No verificada')}</div>
            <div style="color:var(--texto-muted); margin-top:2px;">Fragmento: ${escapeHtml(b.fragmentoId || b.fragmentoHash || 'Identificador no disponible')}</div>
            ${/^https:\/\//i.test(b.procedencia || '') ? `<a href="${escapeHtml(b.procedencia)}" target="_blank" rel="noopener noreferrer">Abrir fuente original</a>` : ''}
          </div>
        `).join('');
      } else if (elBases) {
        elBases.innerHTML = '<span style="font-size:0.72rem; color:var(--texto-muted);">No hay citas respaldadas por evidencia recuperada.</span>';
      }

      const elControlCitas = document.getElementById('copilotControlCitas');
      if (elControlCitas) {
        const control = datos.controlCitas;
        if (!control || !Array.isArray(control.citations) || control.citations.length === 0) {
          elControlCitas.textContent = 'No se detectaron citas jurídicas explícitas para verificar.';
        } else {
          const noVerificadas = (control.unverified || []).length + (control.partiallyIncorrect || []).length;
          elControlCitas.textContent = noVerificadas
            ? `${noVerificadas} cita(s) no respaldada(s) fueron excluidas del texto generado. La coincidencia con evidencia no acredita vigencia.`
            : 'Las citas detectadas coinciden con fragmentos recuperados; esto no acredita por sí solo vigencia normativa.';
        }
      }

      // Referencias jurisprudenciales reales encontradas en el acervo (nunca inventadas)
      renderizarInvestigacionJurisprudencial(datos.investigacionJurisprudencial);

      const elRiesgos = document.getElementById('copilotChecklistRiesgos');
      if (elRiesgos && Array.isArray(datos.checklistRiesgos) && datos.checklistRiesgos.length > 0) {
        elRiesgos.innerHTML = datos.checklistRiesgos.map((r) => `
          <li style="margin-bottom:3px;">${escapeHtml(r)}</li>
        `).join('');
      } else if (elRiesgos) {
        elRiesgos.innerHTML = '<li style="margin-bottom:3px;">Verificar plazos procesales en días hábiles.</li>';
      }
    } catch (err) {
      if (textoGeneradoDiv) textoGeneradoDiv.textContent = `Error generando escrito: ${err.message}`;
    } finally {
      isGenerating = false;
      btnGenerarCopilot.disabled = false;
      btnGenerarCopilot.textContent = '⚡ Generar con Techapyrã IA (Split-Brain)';
    }
  }

  // Insertar/Reemplazar resultado de IA en la foja
  btnInsertarEnCursor?.addEventListener('click', () => {
    if (isApplying) return;
    const rawTexto = textoGeneradoDiv.textContent;
    if (!rawTexto || rawTexto.startsWith('Error generando')) return;
    const texto = desempacarTextoEscritoLimpio(rawTexto);

    isApplying = true;
    btnInsertarEnCursor.disabled = true;

    try {
      // Convertir saltos de línea en párrafos limpios
      const parrafosHtml = texto
        .split(/\n\s*\n/)
        .filter((p) => p.trim())
        .map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`)
        .join('');

      if (modoAplicacionPendiente === 'seleccion' && rangoSeleccionPendiente) {
        // Reemplazar únicamente el fragmento seleccionado
        hoja.focus();
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(rangoSeleccionPendiente);
        document.execCommand('insertHTML', false, parrafosHtml);
      } else {
        // Para cualquier escrito completo ('todo', 'generar', 'mejorar_todo' o sin selección puntual):
        // Reemplazar la foja completa eliminando cualquier plantilla inicial o texto residual
        aplicarEscritoCompletoAFoja(parrafosHtml);
      }

      // Resetear estado de selección
      ultimaSeleccionTexto = '';
      ultimoRange = null;
      modoAplicacionPendiente = null;
      rangoSeleccionPendiente = null;

      if (resultadoBox) resultadoBox.style.display = 'none';
      if (boxTextoSeleccionado) boxTextoSeleccionado.style.display = 'none';
      ocultarBurbujaFlotante();
      actualizarMetricas();
    } finally {
      isApplying = false;
      btnInsertarEnCursor.disabled = false;
    }
  });

  btnCopiarBorrador?.addEventListener('click', () => {
    if (!textoGeneradoDiv) return;
    navigator.clipboard.writeText(textoGeneradoDiv.textContent).then(() => {
      btnCopiarBorrador.textContent = '✓ Copiado';
      setTimeout(() => { btnCopiarBorrador.textContent = '📋 Copiar'; }, 1500);
    });
  });

  btnDescartarBorrador?.addEventListener('click', () => {
    modoAplicacionPendiente = null;
    rangoSeleccionPendiente = null;
    if (resultadoBox) resultadoBox.style.display = 'none';
  });

  // =========================================================================
  // 9. PESTAÑAS DE LA BARRA LATERAL (Expediente, Jurisprudencia, etc.)
  // =========================================================================
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      abrirSidebarTab(btn.dataset.tab);
    });
  });

  function abrirSidebarTab(tabId) {
    if (loSidebar && loSidebar.classList.contains('collapsed')) {
      loSidebar.classList.remove('collapsed');
    }
    tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
    tabPanes.forEach((p) => {
      p.style.display = p.id === tabId ? 'block' : 'none';
    });
    if (tabId === 'tabJurisprudencia') cargarJurisprudenciaCSJ();
  }

  btnToggleSidebar?.addEventListener('click', () => {
    loSidebar?.classList.toggle('collapsed');
  });
  btnCloseSidebar?.addEventListener('click', () => {
    loSidebar?.classList.add('collapsed');
  });

  // -------------------------------------------------------------------------
  // 9.b JURISPRUDENCIA VERIFICABLE (GET /api/jurisprudencia/buscar)
  // Regla: nunca se atribuye una resolución a un tribunal, número o fecha que
  // el acervo no informe. Lo ausente se declara "No disponible".
  // -------------------------------------------------------------------------
  let referenciasJurisprudencia = [];

  function formatearFechaReferencia(iso) {
    if (!iso) return '';
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return '';
    return fecha.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function datoReferencia(valor) {
    const limpio = valor == null ? '' : String(valor).trim();
    return limpio ? escapeHtml(limpio) : '<span style="color:var(--texto-muted);">No disponible</span>';
  }

  function citaLegalDeReferencia(ref) {
    const partes = [];
    const tipo = ref.tipoResolucion || 'Resolución';
    const numero = ref.numeroResolucion ? ` N.º ${ref.numeroResolucion}` : '';
    const fecha = ref.fecha ? ` del ${formatearFechaReferencia(ref.fecha)}` : '';
    partes.push(`${tipo}${numero}${fecha}`.trim());
    if (ref.tribunal) partes.push(ref.tribunal);
    if (ref.sala) partes.push(`Sala ${ref.sala}`);
    partes.push(`«${ref.caratula}»`);
    return partes.filter(Boolean).join(', ');
  }

  function badgeEstadoReferencia(ref) {
    if (ref.verificado) return '<span class="sj-badge sj-badge--ok">Verificada</span>';
    if (ref.origen === 'jurisprudencia') return '<span class="sj-badge sj-badge--neutro">Informativa · sin verificar</span>';
    return '<span class="sj-badge sj-badge--alerta">Sin verificar</span>';
  }

  function tarjetaReferencia(ref, indice) {
    const datos = [
      ['Tribunal', ref.tribunal],
      ['Sala', ref.sala],
      ['Resolución', ref.numeroResolucion],
      ['Fecha', formatearFechaReferencia(ref.fecha)],
      ['Expediente', ref.numeroExpediente],
    ];

    return `
      <article class="sj-referencia ${ref.verificado ? 'sj-referencia--verificada' : (ref.origen === 'jurisprudencia' ? 'sj-referencia--informativa' : 'sj-referencia--pendiente')}">
        <div style="display:flex; justify-content:space-between; gap:6px; align-items:flex-start;">
          <div class="sj-referencia-titulo">${escapeHtml(ref.caratula)}</div>
          ${badgeEstadoReferencia(ref)}
        </div>
        <dl class="sj-referencia-datos">
          ${datos.map(([etiqueta, valor]) => `<dt>${etiqueta}</dt><dd>${datoReferencia(valor)}</dd>`).join('')}
        </dl>
        <div style="color:var(--texto-secundario); line-height:1.45;">${escapeHtml((ref.fundamentoExtracto || '').slice(0, 240))}${ref.fundamentoExtracto && ref.fundamentoExtracto.length > 240 ? '…' : ''}</div>
        ${ref.motivoNoVerificado ? `<div style="color:var(--rojo-texto); line-height:1.4;">⚠ ${escapeHtml(ref.motivoNoVerificado)}</div>` : ''}
        <div class="sj-referencia-acciones">
          <button type="button" class="sj-btn sj-btn--primario sj-btn--sm" ${atributosAccionDelegada('insertarReferenciaJurisprudencial', indice)}>Insertar en la foja</button>
          ${/^https:\/\//i.test(ref.urlFuente || '') ? `<a class="sj-btn sj-btn--sm" href="${escapeHtml(ref.urlFuente)}" target="_blank" rel="noopener noreferrer">Abrir fuente</a>` : ''}
          ${/^https:\/\//i.test(ref.urlPdf || '') ? `<a class="sj-btn sj-btn--sm" href="${escapeHtml(ref.urlPdf)}" target="_blank" rel="noopener noreferrer">PDF</a>` : ''}
        </div>
      </article>
    `;
  }

  async function cargarJurisprudenciaCSJ(termino = '') {
    const lista = document.getElementById('listaJurisprudenciaCSJ');
    const estado = document.getElementById('estadoBusquedaCSJ');
    if (!lista) return;

    const consulta = String(termino || '').trim();
    lista.innerHTML = '<div class="sj-skeleton sj-skeleton--linea"></div><div class="sj-skeleton sj-skeleton--linea"></div>';
    if (estado) estado.textContent = 'Consultando el acervo verificado y el catálogo interno…';

    try {
      const res = await apiFetch(`/jurisprudencia/buscar?q=${encodeURIComponent(consulta)}&limite=6`);
      const datos = res?.datos || res?.data || {};
      referenciasJurisprudencia = Array.isArray(datos.referencias) ? datos.referencias : [];

      if (!referenciasJurisprudencia.length) {
        lista.innerHTML = `
          <div class="sj-vacio">
            <div class="sj-vacio-titulo">Sin referencias disponibles</div>
            <div>No se encontró jurisprudencia registrada para esta consulta. No se generarán citas para no atribuir resoluciones inexistentes.</div>
          </div>`;
        if (estado) {
          estado.textContent = (datos.avisos && datos.avisos[0]) || 'El acervo no devolvió referencias para este término.';
        }
        return;
      }

      lista.innerHTML = referenciasJurisprudencia.map((ref, indice) => tarjetaReferencia(ref, indice)).join('');
      if (estado) {
        const verificadas = referenciasJurisprudencia.filter((r) => r.verificado).length;
        estado.textContent = `${referenciasJurisprudencia.length} referencia(s) encontrada(s) en ${(datos.fuentesConsultadas || []).length} fuente(s) · ${verificadas} con verificación registrada.`;
      }
    } catch (e) {
      lista.innerHTML = `<div class="sj-aviso sj-aviso--error">No se pudo consultar la jurisprudencia: ${escapeHtml(e.message)}</div>`;
      if (estado) estado.textContent = 'Consulta fallida. No se muestran resultados para evitar citas sin respaldo.';
    }
  }


  // Referencias en la foja: estados rojo (pendiente) / verde (aprobada) / gris (informativa)
  // Referencias candidatas devueltas por /editor/razonamiento: se muestran en la
  // PARTE B del copiloto para que el profesional decida si las incorpora.
  function renderizarInvestigacionJurisprudencial(investigacion) {
    const ancla = document.getElementById('copilotBasesNormativas');
    if (!ancla || !ancla.parentElement) return;

    let bloque = document.getElementById('copilotJurisprudencia');
    if (!bloque) {
      bloque = document.createElement('div');
      bloque.id = 'copilotJurisprudencia';
      bloque.style.cssText = 'margin:8px 0; display:flex; flex-direction:column; gap:6px;';
      ancla.parentElement.insertBefore(bloque, ancla.nextSibling);
    }

    const referencias = Array.isArray(investigacion?.referencias) ? investigacion.referencias : [];
    referenciasJurisprudencia = referencias;

    if (!referencias.length) {
      bloque.innerHTML = investigacion?.requerida
        ? '<div class="sj-aviso sj-aviso--aviso">El análisis sugiere respaldo jurisprudencial, pero el acervo no devolvió referencias registradas. No se agregaron citas.</div>'
        : '';
      return;
    }

    bloque.innerHTML = `
      <div class="sj-section-hint" style="font-weight:700; text-transform:uppercase;">Jurisprudencia candidata (${referencias.length})</div>
      <div class="sj-section-hint">${escapeHtml(investigacion?.nota || '')}</div>
      ${referencias.map((ref, indice) => tarjetaReferencia(ref, indice)).join('')}
    `;
  }

  function buscarReferenciaEnFoja(id) {
    return Array.from(hoja.querySelectorAll('.ref-juris')).find((el) => el.dataset.refId === id) || null;
  }

  function datosReferenciaEnFoja(el) {
    try {
      return JSON.parse(el.dataset.refJson || '{}') || {};
    } catch {
      return {};
    }
  }

  function fichaReferenciaHTML(ref, enFoja) {
    const filas = [
      ['Carátula', ref.caratula],
      ['Tribunal', ref.tribunal],
      ['Sala', ref.sala],
      ['N.º de resolución', ref.numeroResolucion],
      ['Tipo', ref.tipoResolucion],
      ['Fecha', formatearFechaReferencia(ref.fecha)],
      ['N.º de expediente', ref.numeroExpediente],
      ['Fuente de origen', ref.fuenteOrigen],
      ['Estado de verificación', ref.estadoVerificacion],
      ['Vigencia', ref.estadoVigencia],
    ];

    return `
      <section class="sj-referencia ${ref.verificado ? 'sj-referencia--verificada' : 'sj-referencia--pendiente'}">
        <div style="display:flex; justify-content:space-between; gap:6px; align-items:flex-start;">
          <div class="sj-referencia-titulo">${escapeHtml(ref.caratula || 'Referencia sin carátula')}</div>
          ${badgeEstadoReferencia(ref)}
        </div>
        <dl class="sj-referencia-datos">
          ${filas.map(([etiqueta, valor]) => `<dt>${etiqueta}</dt><dd>${datoReferencia(valor)}</dd>`).join('')}
        </dl>
        ${ref.fundamentoExtracto ? `<div style="line-height:1.45;"><strong>Fundamento registrado:</strong> ${escapeHtml(ref.fundamentoExtracto)}</div>` : '<div style="color:var(--rojo-texto);">El acervo no expone el texto del fundamento para esta referencia.</div>'}
        ${ref.relacionArgumento ? `<div><strong>Relación con el argumento:</strong> ${escapeHtml(ref.relacionArgumento)}</div>` : ''}
        ${ref.motivoNoVerificado ? `<div style="color:var(--rojo-texto); line-height:1.4;">⚠ ${escapeHtml(ref.motivoNoVerificado)}</div>` : ''}
        ${(ref.camposNoDisponibles || []).length ? `<div style="color:var(--texto-muted);">Datos no informados por la fuente: ${escapeHtml((ref.camposNoDisponibles || []).join(', '))}</div>` : ''}
        <div class="sj-referencia-acciones">
          ${enFoja ? `
            <button type="button" class="sj-btn sj-btn--sm sj-btn--primario" ${atributosAccionDelegada('aprobarReferenciaJurisprudencial', ref.id)}>Aprobar referencia</button>
            <button type="button" class="sj-btn sj-btn--sm" ${atributosAccionDelegada('rechazarReferenciaJurisprudencial', ref.id)}>Rechazar</button>
            <button type="button" class="sj-btn sj-btn--sm" ${atributosAccionDelegada('sustituirReferenciaJurisprudencial', ref.id)}>Sustituir</button>
          ` : `
            <button type="button" class="sj-btn sj-btn--sm sj-btn--primario" ${atributosAccionDelegada('insertarReferenciaJurisprudencialPorId', ref.id)}>Insertar en la foja</button>
          `}
          ${/^https:\/\//i.test(ref.urlFuente || '') ? `<a class="sj-btn sj-btn--sm" href="${escapeHtml(ref.urlFuente)}" target="_blank" rel="noopener noreferrer">Abrir fuente original</a>` : '<span class="sj-btn sj-btn--sm" aria-disabled="true" title="La fuente no informó un enlace verificable">Sin enlace disponible</span>'}
          ${/^https:\/\//i.test(ref.urlPdf || '') ? `<a class="sj-btn sj-btn--sm" href="${escapeHtml(ref.urlPdf)}" target="_blank" rel="noopener noreferrer">Descargar PDF</a>` : ''}
        </div>
      </section>
    `;
  }

  function abrirFichaReferencia(id) {
    const contenedor = document.getElementById('panelReferenciaSeleccionada');
    if (!contenedor) return;

    const el = buscarReferenciaEnFoja(id);
    const desdeAcervo = referenciasJurisprudencia.find((ref) => ref.id === id);
    const ref = el ? datosReferenciaEnFoja(el) : desdeAcervo;
    if (!ref || !ref.id) {
      contenedor.innerHTML = '';
      return;
    }

    const aprobada = Boolean(el && el.dataset.refAprobada === 'true');
    contenedor.innerHTML = fichaReferenciaHTML({ ...ref, verificado: aprobada || Boolean(ref.verificado) }, Boolean(el));
    contenedor.scrollIntoView({ block: 'nearest' });
  }

  window.insertarReferenciaJurisprudencial = function (indice) {
    const ref = referenciasJurisprudencia[indice];
    if (!ref) return;

    const cita = `(${citaLegalDeReferencia(ref)})`;
    const clase = ref.verificado ? 'ref-juris--verificada' : 'ref-juris--pendiente';
    const html = `<span class="ref-juris ${clase}" contenteditable="false" tabindex="0" role="button" data-ref-id="${escapeHtml(ref.id)}" data-ref-verificada="${ref.verificado ? 'true' : 'false'}" data-ref-json="${escapeHtml(JSON.stringify(ref))}" title="${ref.verificado ? 'Referencia verificada en el acervo' : 'Referencia pendiente de verificación profesional'}">${escapeHtml(cita)}</span>&nbsp;`;

    hoja.focus();
    document.execCommand('insertHTML', false, html);
    actualizarMetricas();
    marcarEstadoGuardado('pendiente');
    mostrarToast(
      ref.verificado
        ? 'Referencia verificada insertada en la foja.'
        : 'Referencia insertada en rojo: requiere verificación y aprobación profesional.',
      { tipo: ref.verificado ? 'exito' : 'aviso' }
    );
    abrirFichaReferencia(ref.id);
  };

  window.insertarReferenciaJurisprudencialPorId = function (id) {
    const indice = referenciasJurisprudencia.findIndex((ref) => ref.id === id);
    if (indice >= 0) window.insertarReferenciaJurisprudencial(indice);
  };

  window.aprobarReferenciaJurisprudencial = function (id) {
    const el = buscarReferenciaEnFoja(id);
    if (!el) return;
    el.classList.remove('ref-juris--pendiente', 'ref-juris--informativa');
    el.classList.add('ref-juris--verificada');
    el.dataset.refVerificada = 'true';
    el.dataset.refAprobada = 'true';
    el.title = `Aprobada por el profesional el ${new Date().toLocaleDateString('es-PY')}`;
    marcarEstadoGuardado('pendiente');
    mostrarToast('Referencia aprobada: se muestra en verde en el escrito.', { tipo: 'exito' });
    abrirFichaReferencia(id);
  };

  // Búsqueda: Enter, botón y escritura con retardo (evita ráfagas de peticiones)
  const inputBuscarCSJ = document.getElementById('inputBuscarCSJ');
  const btnBuscarCSJ = document.getElementById('btnBuscarCSJ');
  let timerBusquedaCSJ = null;

  inputBuscarCSJ?.addEventListener('input', (e) => {
    const termino = e.target.value.trim();
    clearTimeout(timerBusquedaCSJ);
    if (termino.length < 3) return;
    timerBusquedaCSJ = setTimeout(() => cargarJurisprudenciaCSJ(termino), 600);
  });

  inputBuscarCSJ?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(timerBusquedaCSJ);
    cargarJurisprudenciaCSJ(e.target.value);
  });

  btnBuscarCSJ?.addEventListener('click', () => {
    clearTimeout(timerBusquedaCSJ);
    cargarJurisprudenciaCSJ(inputBuscarCSJ?.value || '');
  });

  window.rechazarReferenciaJurisprudencial = function (id) {
    const el = buscarReferenciaEnFoja(id);
    if (!el) return;
    // Se conserva el texto del escrito: solo se retira la marca de cita.
    const textoCita = el.textContent || '';
    el.replaceWith(document.createTextNode(textoCita));
    marcarEstadoGuardado('pendiente');
    mostrarToast('Marca de referencia retirada. El texto del escrito se conserva intacto.', { tipo: 'info' });
    const contenedor = document.getElementById('panelReferenciaSeleccionada');
    if (contenedor) contenedor.innerHTML = '';
  };

  window.sustituirReferenciaJurisprudencial = function (id) {
    const el = buscarReferenciaEnFoja(id);
    if (!el) return;
    const entrada = document.getElementById('inputBuscarCSJ');
    const ficha = datosReferenciaEnFoja(el);
    if (entrada) {
      entrada.value = ficha.caratula || '';
      entrada.focus();
      entrada.select();
    }
    mostrarToast('Buscá la referencia de reemplazo y retirá la marca anterior con "Rechazar".', { tipo: 'info' });
  };

  // Al seleccionar una referencia en la foja, el panel de jurisprudencia debe
  // quedar visible: se activa su pestaña y, si el panel está cerrado, se abre.
  function asegurarPanelJurisprudenciaVisible() {
    const botonTab = document.querySelector('.lo-tab-btn[data-tab="tabJurisprudencia"]');
    if (botonTab && !botonTab.classList.contains('active')) botonTab.click();

    const sidebar = document.getElementById('loSidebar');
    const visible = sidebar && sidebar.getBoundingClientRect().width > 0 && getComputedStyle(sidebar).display !== 'none';
    if (!visible) {
      document.getElementById('btnToggleSidebar')?.click();
    }
  }

  // Clic o teclado sobre una referencia del escrito: abre su ficha contextual
  hoja.addEventListener('click', (evento) => {
    const referencia = evento.target.closest('.ref-juris');
    if (!referencia) return;
    evento.preventDefault();
    asegurarPanelJurisprudenciaVisible();
    abrirFichaReferencia(referencia.dataset.refId);
  });

  hoja.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Enter' && evento.key !== ' ') return;
    const referencia = evento.target.closest('.ref-juris');
    if (!referencia) return;
    evento.preventDefault();
    abrirFichaReferencia(referencia.dataset.refId);
  });

  // =========================================================================
  // 10. BARRA DE BÚSQUEDA Y REEMPLAZO (Ctrl+F)
  // =========================================================================
  function alternarFindbar() {
    loFindbar?.classList.toggle('show');
    if (loFindbar?.classList.contains('show')) {
      findInput?.focus();
    }
  }

  document.getElementById('menuItemBuscar')?.addEventListener('click', alternarFindbar);
  document.getElementById('btnToolbarBuscar')?.addEventListener('click', alternarFindbar);
  btnCloseFindbar?.addEventListener('click', () => loFindbar?.classList.remove('show'));

  btnFindNext?.addEventListener('click', () => {
    const q = findInput.value.trim();
    if (q) window.find(q, false, false, true, false, false, false);
  });
  btnFindPrev?.addEventListener('click', () => {
    const q = findInput.value.trim();
    if (q) window.find(q, false, true, true, false, false, false);
  });
  btnReplaceOne?.addEventListener('click', () => {
    const q = findInput.value;
    const r = replaceInput.value;
    if (!q) return;
    const sel = window.getSelection();
    if (sel && sel.toString() === q) {
      document.execCommand('insertText', false, r);
    }
    window.find(q, false, false, true, false, false, false);
    actualizarMetricas();
  });
  btnReplaceAll?.addEventListener('click', () => {
    const q = findInput.value;
    const r = replaceInput.value;
    if (!q) return;
    const reg = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    hoja.innerHTML = hoja.innerHTML.replace(reg, escapeHtml(r));
    actualizarMetricas();
  });

  // Atajos de Teclado Globales (Ctrl+S, Ctrl+F, Ctrl+Enter)
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      abrirModalGuardar();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      alternarFindbar();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      insertarSaltoDePagina();
    }
  });

  // =========================================================================
  // 11. CONTADOR DE PALABRAS, CARACTERES Y FOJAS
  // =========================================================================
  function actualizarMetricas() {
    if (!hoja) return;
    const texto = hoja.innerText || '';
    const caracteres = texto.length;
    const palabras = texto.trim() ? texto.trim().split(/\s+/).length : 0;
    const fojasAprox = Math.max(1, Math.ceil(palabras / 250));

    if (statusPalabras) {
      statusPalabras.textContent = `${palabras} ${palabras === 1 ? 'palabra' : 'palabras'} · ${caracteres} caracteres`;
    }
    if (statusPaginas) {
      statusPaginas.textContent = `Página 1 de ${fojasAprox} (~${fojasAprox} ${fojasAprox === 1 ? 'foja CSJ' : 'fojas CSJ'})`;
    }
  }

  hoja.addEventListener('input', actualizarMetricas);
  setTimeout(actualizarMetricas, 150);

  // =========================================================================
  // 12. GUARDADO EN EXPEDIENTE, VERSIONADO Y DESCARGA DOCX
  // =========================================================================
  let borradorActualId = null;

  // Indicador honesto de estado de guardado en la barra superior.
  // No altera la persistencia: solo refleja lo que ocurrió con la última petición.
  const elEstadoGuardado = document.getElementById('loEstadoGuardado');
  const elEstadoGuardadoTexto = document.getElementById('loEstadoGuardadoTexto');

  function marcarEstadoGuardado(estado) {
    if (!elEstadoGuardado || !elEstadoGuardadoTexto) return;
    const etiquetas = {
      guardado: 'Guardado',
      pendiente: 'Cambios sin guardar',
      guardando: 'Guardando…',
      error: 'No se pudo guardar',
    };
    elEstadoGuardado.dataset.estado = estado;
    if (estado === 'guardado') {
      const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
      elEstadoGuardadoTexto.textContent = `Guardado ${hora}`;
    } else {
      elEstadoGuardadoTexto.textContent = etiquetas[estado] || estado;
    }
    elEstadoGuardado.title = elEstadoGuardadoTexto.textContent;
  }

  async function guardarEscritoEnBackend(forzarModal = false) {
    const expId = expedienteActivo?._id || (selectGuardarExpediente?.value || null);
    if (!expId && forzarModal) {
      abrirModalGuardar();
      return;
    }

    const titulo = (tituloDocInput?.value.trim() || 'Escrito Judicial');
    const contenidoHTML = hoja.innerHTML;

    try {
      marcarEstadoGuardado('guardando');
      const resp = await apiFetch('/v1/editor/guardar', {
        method: 'POST',
        body: {
          borradorId: borradorActualId,
          expedienteId: expId,
          titulo,
          contenidoHtml: contenidoHTML,
        },
      });

      const nuevoId = resp?.borradorId || resp?.data?.borradorId;
      const nuevaVer = resp?.versionActual || resp?.data?.versionActual;
      if (nuevoId) {
        borradorActualId = nuevoId;
      }
      if (nuevaVer) {
        const elVer = document.getElementById('statusVersionDoc');
        if (elVer) elVer.textContent = `v${nuevaVer} · Guardado`;
      }
      marcarEstadoGuardado('guardado');
      return resp;
    } catch (err) {
      console.warn('[Editor] Error al persistir borrador en MongoDB:', err.message);
      marcarEstadoGuardado('error');
    }
  }

  // Auto-guardado inteligente cada 5 segundos al escribir
  let timerAutoGuardado = null;
  hoja.addEventListener('input', () => {
    actualizarMetricas();
    marcarEstadoGuardado('pendiente');
    clearTimeout(timerAutoGuardado);
    timerAutoGuardado = setTimeout(() => {
      guardarEscritoEnBackend(false);
    }, 5000);
  });

  function abrirModalGuardar() {
    if (!modalGuardarCaso) return;
    modalGuardarCaso.classList.remove('oculto');
    if (expedienteActivo && selectGuardarExpediente) {
      selectGuardarExpediente.value = expedienteActivo._id;
    }
  }

  btnCerrarModalGuardar?.addEventListener('click', () => modalGuardarCaso?.classList.add('oculto'));
  btnCancelarGuardar?.addEventListener('click', () => modalGuardarCaso?.classList.add('oculto'));

  btnConfirmarGuardarCaso?.addEventListener('click', async () => {
    const expId = selectGuardarExpediente?.value;
    const nombre = inputNombreEscrito?.value.trim() || 'Escrito_Judicial.html';

    if (!expId) {
      mostrarToast('Por favor selecciona una causa judicial para guardar el escrito.');
      return;
    }

    try {
      btnConfirmarGuardarCaso.disabled = true;
      btnConfirmarGuardarCaso.textContent = 'Guardando...';
      marcarEstadoGuardado('guardando');

      const contenidoHTML = hoja.innerHTML;
      const tituloFinal = tituloDocInput?.value.trim() || nombre;

      const resp = await apiFetch('/v1/editor/guardar', {
        method: 'POST',
        body: {
          borradorId: borradorActualId,
          expedienteId: expId,
          titulo: tituloFinal,
          contenidoHtml: contenidoHTML,
        },
      });

      const nuevoId = resp?.borradorId || resp?.data?.borradorId;
      const nuevaVer = resp?.versionActual || resp?.data?.versionActual || 1;
      if (nuevoId) {
        borradorActualId = nuevoId;
      }

      mostrarToast(`¡Escrito judicial guardado con éxito en el expediente! (Versión v${nuevaVer})`);
      marcarEstadoGuardado('guardado');
      modalGuardarCaso?.classList.add('oculto');
    } catch (e) {
      mostrarToast('Error guardando en el expediente: ' + e.message);
      marcarEstadoGuardado('error');
    } finally {
      btnConfirmarGuardarCaso.disabled = false;
      btnConfirmarGuardarCaso.textContent = 'Guardar en Expediente';
    }
  });

  // Exportación Nativa a .DOCX con librería docx y fallback
  async function descargarComoDocx() {
    const titulo = (tituloDocInput?.value.trim() || 'Escrito_Judicial').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const contenidoHTML = hoja.innerHTML;

    try {
      if (btnDescargarDocx) {
        btnDescargarDocx.disabled = true;
        btnDescargarDocx.textContent = '⏳ Generando DOCX...';
      }

      const response = await fetch('/api/v1/editor/export-docx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('token') || ''}`,
        },
        body: JSON.stringify({
          titulo,
          html: contenidoHTML,
          caratula: expedienteActivo?.caratula || '',
        }),
      });

      if (!response.ok) {
        throw new Error('Servidor no pudo procesar binario DOCX, ejecutando fallback local.');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${titulo}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.warn('[DOCX] Fallback:', err.message);
      // Fallback a HTML DOC compatible
      const blob = new Blob(['\ufeff', contenidoHTML], { type: 'application/msword' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${titulo}.doc`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      if (btnDescargarDocx) {
        btnDescargarDocx.disabled = false;
        btnDescargarDocx.textContent = '📥 .DOC';
      }
    }
  }

  btnDescargarDocx?.addEventListener('click', descargarComoDocx);
  document.getElementById('menuItemDocx')?.addEventListener('click', descargarComoDocx);
  document.getElementById('btnToolbarDocx')?.addEventListener('click', descargarComoDocx);

  // Navegación por Secciones Forenses del Esquema
  window.desplazarASeccion = function(seccion) {
    if (!hoja) return;
    const textos = Array.from(hoja.querySelectorAll('p, h1, h2, h3, strong, em'));
    const target = textos.find((el) => el.textContent.toUpperCase().includes(seccion.toUpperCase()));
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.style.transition = 'background 0.3s';
      const origBg = target.style.background;
      target.style.background = 'rgba(59, 130, 246, 0.25)';
      setTimeout(() => { target.style.background = origBg; }, 1200);
    }
  };

  window.alternarOutline = function() {
    const p = document.getElementById('loOutlinePanel');
    if (p) {
      p.style.display = p.style.display === 'none' ? 'flex' : 'none';
    }
  };

  // Dictado por voz en Copiloto IA
  let dictandoCopilot = false;
  window.alternarMicrofonoCopilot = function() {
    const btn = document.getElementById('btnMicCopilot');
    const input = document.getElementById('copilotPrompt');
    if (!window.voiceAssistant || !window.voiceAssistant.estaSoportadoDictado()) {
      mostrarToast('Tu navegador no admite reconocimiento de voz por micrófono.');
      return;
    }

    if (!dictandoCopilot) {
      dictandoCopilot = true;
      if (btn) btn.style.color = '#ef4444';
      window.voiceAssistant.iniciarDictado({
        onResultado: (txt) => {
          if (input && txt) {
            input.value = (input.value ? input.value + ' ' : '') + txt;
          }
        },
        onFin: () => {
          dictandoCopilot = false;
          if (btn) btn.style.color = '#60a5fa';
        },
        onError: () => {
          dictandoCopilot = false;
          if (btn) btn.style.color = '#60a5fa';
        },
      });
    } else {
      window.voiceAssistant.detenerDictado();
      dictandoCopilot = false;
      if (btn) btn.style.color = '#60a5fa';
    }
  };

  // Lectura de Archivo PDF / Documento de Expediente
  let textoPdfCargado = '';
  let archivoPdfCargado = null;
  window.leerArchivoExpedienteLocal = function(input) {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      mostrarToast('El archivo supera el límite máximo de 12 MB.');
      return;
    }
    const nombreLower = (file.name || '').toLowerCase();
    const esTextoPlano = nombreLower.endsWith('.txt') || nombreLower.endsWith('.md') || file.type.startsWith('text/');
    const reader = new FileReader();
    if (esTextoPlano) {
      reader.onload = (e) => {
        textoPdfCargado = e.target.result || '';
        archivoPdfCargado = null;
        mostrarToast(`Archivo "${file.name}" cargado (${Math.round(file.size / 1024)} KB). Presiona "Analizar Causa".`);
      };
      reader.readAsText(file);
    } else {
      reader.onload = (e) => {
        const dataUrl = String(e.target.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        archivoPdfCargado = {
          nombreArchivo: file.name,
          tipoArchivo: file.type || 'application/pdf',
          bufferBase64: base64,
        };
        textoPdfCargado = '';
        mostrarToast(`Archivo "${file.name}" cargado (${Math.round(file.size / 1024)} KB). Presiona "Analizar Causa".`);
      };
      reader.readAsDataURL(file);
    }
  };

  window.analizarExpedienteConGemini = async function() {
    const resDiv = document.getElementById('resultadoAnalisisPdf');
    const btn = document.getElementById('btnAnalizarPdfGemini');
    if (!textoPdfCargado && !archivoPdfCargado && !expedienteActivo) {
      mostrarToast('Por favor selecciona un archivo PDF o vincula un expediente.');
      return;
    }

    try {
      if (btn) {
        btn.disabled = true;
        btn.textContent = '⚡ Analizando documento...';
      }
      if (resDiv) {
        resDiv.style.display = 'block';
        resDiv.textContent = 'Procesando expediente judicial...';
      }

      const payload = {
        expedienteId: expedienteActivo?._id,
      };
      if (archivoPdfCargado) {
        payload.bufferBase64 = archivoPdfCargado.bufferBase64;
        payload.nombreArchivo = archivoPdfCargado.nombreArchivo;
        payload.tipoArchivo = archivoPdfCargado.tipoArchivo;
      } else {
        payload.textoExtraido =
          textoPdfCargado ||
          `Expediente: ${expedienteActivo?.caratula}. Juzgado: ${expedienteActivo?.juzgado}. Última actuación: ${expedienteActivo?.ultimaActuacionTexto || ''}`;
      }

      const res = await apiFetch('/v1/editor/analizar-pdf', {
        method: 'POST',
        body: payload,
      });

      if (resDiv) {
        resDiv.textContent = res?.analisis || res?.datos?.analisis || res?.data?.analisis || 'Análisis completado sin observaciones.';
      }
    } catch (err) {
      if (resDiv) resDiv.textContent = `Error en análisis: ${err.message}`;
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ Analizar Causa con Gemini 2.5 Pro';
      }
    }
  };

  // Enlazado del panel lateral: sustituye los antiguos atributos onclick/onchange
  // por listeners explícitos, de modo que la vista funcione con CSP estricta.
  document.getElementById('btnMicCopilot')?.addEventListener('click', () => window.alternarMicrofonoCopilot());
  document.getElementById('btnAnalizarPdfGemini')?.addEventListener('click', () => window.analizarExpedienteConGemini());
  document.getElementById('inputPdfExpediente')?.addEventListener('change', (evento) => {
    window.leerArchivoExpedienteLocal(evento.target);
  });

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Inicialización y carga de plantilla desde URL
  await cargarExpedientes();

  const urlParams = new URLSearchParams(window.location.search);
  const plantillaUrl = urlParams.get('plantilla');
  if (plantillaUrl) {
    autocompletarComparecencia(plantillaUrl);
  }

  const fuenteUrl = urlParams.get('fuente');
  if (fuenteUrl && promptInput) {
    promptInput.value = `Fundamentar jurídicamente aplicando la doctrina y jurisprudencia de: ${fuenteUrl}`;
  }

  const insertarTipo = urlParams.get('insertar');
  if (insertarTipo === 'articulo') {
    const artText = localStorage.getItem('sysjuridico_editor_insert_text');
    if (artText && hoja) {
      localStorage.removeItem('sysjuridico_editor_insert_text');
      const p = document.createElement('p');
      p.className = 'parrafo-forense';
      p.style.fontStyle = 'italic';
      p.textContent = `[Transcripción Legal / OtelaxWisdom]:\n${artText}`;
      hoja.appendChild(p);
      actualizarMetricas();
    }
  }

  // Importación de texto desde el Chat de Techapyrã IA
  if (urlParams.get('importar') === '1') {
    const textoImportado = localStorage.getItem('sysjuridico_editor_import_text');
    if (textoImportado && hoja) {
      localStorage.removeItem('sysjuridico_editor_import_text');
      const parrafos = textoImportado
        .split(/\n\s*\n/)
        .map((p) => `<p class="parrafo-forense">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('');
      hoja.innerHTML = parrafos;
      actualizarMetricas();
      guardarEscritoEnBackend(false);
    }
    const expIdImportado = localStorage.getItem('sysjuridico_editor_import_exp');
    if (expIdImportado && selectExpediente) {
      localStorage.removeItem('sysjuridico_editor_import_exp');
      selectExpediente.value = expIdImportado;
      selectExpediente.dispatchEvent(new Event('change'));
    }
  }

  // Funciones de gestión de versiones y restauración (dentro del scope del editor)
  window.abrirModalVersiones = async function () {
    const modal = document.getElementById('modalVersionesBorrador');
    const lista = document.getElementById('listaVersionesEscrito');
    if (!modal || !lista) return;

    modal.classList.remove('oculto');
    lista.innerHTML = '<div style="text-align:center; padding:20px; color:var(--texto-muted);">Cargando historial de versiones...</div>';

    if (!borradorActualId) {
      lista.innerHTML = '<div style="text-align:center; padding:20px; color:var(--texto-muted);">Este escrito es nuevo y aún no tiene versiones previas archivadas. Escribe y guarda para comenzar a generar versiones.</div>';
      return;
    }

    try {
      const resp = await apiFetch(`/v1/editor/borradores/${borradorActualId}`);
      const borrador = resp?.data || resp || {};
      const versiones = borrador.versiones || [];

      if (!versiones.length) {
        lista.innerHTML = `<div style="text-align:center; padding:20px; color:var(--texto-muted);">Versión actual: <strong>v${borrador.versionActual || 1}</strong>. Aún no se han guardado versiones previas.</div>`;
        return;
      }

      const ordenadas = [...versiones].reverse();
      lista.innerHTML = ordenadas
        .map(
          (v) => `
        <div style="background:var(--bg-subtle); border:1px solid var(--borde); border-radius:8px; padding:10px 14px; display:flex; justify-content:space-between; align-items:center;">
          <div>
            <strong style="color:var(--azul-accent); font-size:0.9rem;">Versión v${v.version}</strong>
            <div style="font-size:0.75rem; color:var(--texto-muted); margin-top:2px;">
              ${new Date(v.fecha).toLocaleString('es-PY')} &bull; ${escapeHtml(v.autorNombre || 'Abogado')}
            </div>
            <div style="font-size:0.75rem; color:var(--texto); margin-top:2px;">
              ${escapeHtml(v.titulo || 'Escrito')} &bull; ${(v.contenidoTexto || '').split(/\s+/).filter(Boolean).length} palabras
            </div>
          </div>
          <button class="boton btn-primario btn-sm" ${atributosAccionDelegada('restaurarVersion', v.version)}>
            Restaurar
          </button>
        </div>`
        )
        .join('');
    } catch (err) {
      lista.innerHTML = `<div style="text-align:center; padding:20px; color:var(--rojo);">Error al obtener historial: ${escapeHtml(err.message)}</div>`;
    }
  };

  window.cerrarModalVersiones = function () {
    document.getElementById('modalVersionesBorrador')?.classList.add('oculto');
  };

  window.restaurarVersion = async function (versionNum) {
    if (!borradorActualId) return;
    if (!confirm(`¿Deseas restaurar la versión v${versionNum}? La versión actual se guardará como nuevo resguardo.`)) return;

    try {
      const resp = await apiFetch(`/v1/editor/borradores/${borradorActualId}/restaurar/${versionNum}`, {
        method: 'POST',
      });
      const datos = resp?.data || resp || {};
      if (datos.contenidoHtml && hoja) {
        hoja.innerHTML = datos.contenidoHtml;
      }
      if (datos.titulo && tituloDocInput) {
        tituloDocInput.value = datos.titulo;
      }
      const elVer = document.getElementById('statusVersionDoc');
      if (elVer && datos.versionActual) {
        elVer.textContent = `v${datos.versionActual} · Guardado`;
      }
      actualizarMetricas();
      window.cerrarModalVersiones();
      mostrarToast(`¡Versión v${versionNum} restaurada con éxito! (Ahora activa como v${datos.versionActual})`);
    } catch (err) {
      mostrarToast('Error al restaurar versión: ' + err.message);
    }
  };
});

// Control de paneles laterales (Drawer y Bottom Sheet) en dispositivos móviles (< 768px)
window.alternarCopilotoMovil = function () {
  const sidebar = document.getElementById('loSidebar');
  const outline = document.getElementById('loOutlinePanel');
  const backdrop = document.getElementById('editorDrawerBackdrop');
  if (outline) outline.classList.remove('movil-abierto');
  if (sidebar) {
    const abierto = sidebar.classList.toggle('movil-abierto');
    if (backdrop) backdrop.classList.toggle('activo', abierto);
  }
};

window.alternarEsquemaMovil = function () {
  const outline = document.getElementById('loOutlinePanel');
  const sidebar = document.getElementById('loSidebar');
  const backdrop = document.getElementById('editorDrawerBackdrop');
  if (sidebar) sidebar.classList.remove('movil-abierto');
  if (outline) {
    const abierto = outline.classList.toggle('movil-abierto');
    if (backdrop) backdrop.classList.toggle('activo', abierto);
  }
};

window.cerrarDrawersMovil = function () {
  document.getElementById('loSidebar')?.classList.remove('movil-abierto');
  document.getElementById('loOutlinePanel')?.classList.remove('movil-abierto');
  document.getElementById('editorDrawerBackdrop')?.classList.remove('activo');
};
