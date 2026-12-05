const express = require('express');
const { protect } = require('../middleware/auth');
const { buscar } = require('../controllers/jurisprudenciaController');

const router = express.Router();

// Lectura autenticada del acervo jurisprudencial verificable.
router.get('/buscar', protect, buscar);

module.exports = router;
