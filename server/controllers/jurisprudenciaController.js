const asyncHandler = require('../utils/asyncHandler');
const { buscarReferenciasJurisprudenciales } = require('../services/jurisprudenciaService');

/**
 * GET /api/jurisprudencia/buscar?q=&materia=&limite=
 * Devuelve referencias jurisprudenciales con metadatos auditables.
 * Solo lectura: no altera la base de datos.
 */
const buscar = asyncHandler(async (req, res) => {
  const { q = '', materia = '', limite = '5' } = req.query;

  const resultado = await buscarReferenciasJurisprudenciales({
    consulta: q,
    materia: materia || null,
    usuarioId: req.usuario?._id || null,
    estudioId: req.usuario?.estudioId || null,
    rol: req.usuario?.rol || 'abogado',
    limite: Number(limite),
  });

  res.json({
    ok: true,
    success: true,
    datos: {
      ...resultado,
      consultadoEn: new Date().toISOString(),
      advertencia:
        'Las referencias marcadas como no verificadas requieren cotejo del profesional con la fuente oficial antes de citarse en un escrito.',
    },
  });
});

module.exports = { buscar };
