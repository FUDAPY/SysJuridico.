const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const {
  listarUsuarios,
  listarUsuariosCompartibles,
  crearUsuario,
  actualizarUsuario,
  eliminarUsuario,
} = require('../controllers/usuarioController');

const router = express.Router();

router.use(protect);

// Lista mínima de usuarios activos para compartir expedientes (cualquier usuario autenticado)
router.get('/compartibles', listarUsuariosCompartibles);

// Gestión de usuarios y roles: exclusiva del rol 'admin'
router.use(authorize('admin'));

router.get('/', listarUsuarios);
router.post('/', crearUsuario);
router.put('/:id', actualizarUsuario);
router.delete('/:id', eliminarUsuario);

module.exports = router;
