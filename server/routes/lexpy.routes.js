const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const { chat, listarSesiones, obtenerSesion, validarAprendizaje, redactar, asistenteEditor, obtenerNorma, diagnosticoIA } = require('../controllers/lexpyController');

const router = express.Router();

// LexPY (Chat IA): requiere autenticación JWT
router.use(protect);

router.post('/chat', chat);
router.post('/editor-ai', asistenteEditor);
router.get('/sesiones', listarSesiones);
router.get('/sesiones/:id', obtenerSesion);
router.post('/validar', authorize('admin'), validarAprendizaje);
router.post('/redactar', redactar);
router.get('/norma/:id', obtenerNorma);
router.get('/diagnostico', authorize('admin'), diagnosticoIA);

module.exports = router;

