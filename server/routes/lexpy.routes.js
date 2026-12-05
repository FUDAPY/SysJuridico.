const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const { chat, listarSesiones, obtenerSesion, validarAprendizaje, redactar, asistenteEditor, obtenerNorma, diagnosticoIA } = require('../controllers/lexpyController');
const {
  obtenerSesionMemoria,
  nuevaSesionMemoria,
  descargarMemoriaExpediente,
  actualizarResumenMemoria,
} = require('../controllers/lexpyMemoriaController');

const router = express.Router();

// LexPY (Chat IA): requiere autenticación JWT
router.use(protect);

// ---- Memoria conversacional persistente por expediente (bitácora .md) ----
// Declaradas antes de las rutas genéricas para evitar colisiones de parámetros.
router.get('/sesion', obtenerSesionMemoria);
router.post('/sesion/nueva', nuevaSesionMemoria);
router.get('/memoria/:expedienteId/descargar', descargarMemoriaExpediente);
router.post('/memoria/:expedienteId/resumen', actualizarResumenMemoria);

router.post('/chat', chat);
router.post('/editor-ai', asistenteEditor);
router.get('/sesiones', listarSesiones);
router.get('/sesiones/:id', obtenerSesion);
router.post('/validar', authorize('admin'), validarAprendizaje);
router.post('/redactar', redactar);
router.get('/norma/:id', obtenerNorma);
router.get('/diagnostico', authorize('admin'), diagnosticoIA);

module.exports = router;

