// Acceso corporativo: formulario sin manejadores inline (CSP estricta).
// Reutiliza api.js para la sesión y el endpoint POST /api/auth/login.
(function () {
  'use strict';

  const formulario = document.getElementById('formLogin');
  const campoEmail = document.getElementById('email');
  const campoPassword = document.getElementById('password');
  const mensajeError = document.getElementById('mensajeError');
  const botonIngresar = document.getElementById('btnIngresar');
  const botonToggle = document.getElementById('btnTogglePassword');

  const SVG_OJO_ABIERTO =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.5 12s3.6-6.5 9.5-6.5S21.5 12 21.5 12s-3.6 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  const SVG_OJO_TACHADO =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 4l16 16"/><path d="M9.9 5.8A9.9 9.9 0 0 1 12 5.5c5.9 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3.2 4.1"/><path d="M6.3 7.7A17.6 17.6 0 0 0 2.5 12s3.6 6.5 9.5 6.5a9.6 9.6 0 0 0 3.6-.7"/><path d="M10.1 10.2a2.8 2.8 0 0 0 3.8 3.9"/></svg>';

  function mostrarError(texto) {
    if (!mensajeError) return;
    mensajeError.textContent = texto;
    mensajeError.dataset.visible = 'true';
  }

  function ocultarError() {
    if (!mensajeError) return;
    mensajeError.textContent = '';
    mensajeError.dataset.visible = 'false';
  }

  function alternarVisibilidadPassword() {
    if (!campoPassword || !botonToggle) return;
    const oculta = campoPassword.type === 'password';
    campoPassword.type = oculta ? 'text' : 'password';
    botonToggle.setAttribute('aria-pressed', oculta ? 'true' : 'false');
    botonToggle.setAttribute('aria-label', oculta ? 'Ocultar contraseña' : 'Mostrar contraseña');
    botonToggle.innerHTML = oculta ? SVG_OJO_TACHADO : SVG_OJO_ABIERTO;
    campoPassword.focus();
  }

  async function iniciarSesion() {
    const email = (campoEmail ? campoEmail.value : '').trim();
    const password = campoPassword ? campoPassword.value : '';
    ocultarError();

    if (!email || !password) {
      mostrarError('Ingresá tu correo electrónico y contraseña para continuar.');
      return;
    }

    if (botonIngresar) {
      botonIngresar.disabled = true;
      botonIngresar.textContent = 'Verificando credenciales…';
    }

    try {
      const respuesta = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) {
        throw new Error(json.message || 'Credenciales inválidas.');
      }

      localStorage.setItem('token', json.token);
      localStorage.setItem('usuario', JSON.stringify(json.usuario));
      window.location.href = '/index.html';
    } catch (error) {
      mostrarError(error.message || 'No fue posible iniciar sesión.');
      if (botonIngresar) {
        botonIngresar.disabled = false;
        botonIngresar.textContent = 'Ingresar al despacho';
      }
      if (campoPassword) campoPassword.focus();
    }
  }

  // Compatibilidad con cualquier referencia previa a iniciarSesion().
  window.iniciarSesion = iniciarSesion;

  if (formulario) {
    formulario.addEventListener('submit', (evento) => {
      evento.preventDefault();
      iniciarSesion();
    });
  }

  if (botonToggle) {
    botonToggle.addEventListener('click', alternarVisibilidadPassword);
  }

  [campoEmail, campoPassword].forEach((campo) => {
    if (!campo) return;
    campo.addEventListener('input', ocultarError);
  });

  // Sesión ya iniciada: se evita mostrar el formulario de nuevo.
  try {
    if (localStorage.getItem('token')) {
      window.location.replace('/index.html');
    }
  } catch (error) {
    // Almacenamiento no disponible: se mantiene el formulario visible.
  }
})();
