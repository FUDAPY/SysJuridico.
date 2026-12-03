const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const LiquidacionLaboral = require('../models/LiquidacionLaboral');
const { calcularLiquidacion } = require('../services/liquidacionLaboralService');

const TIPOS_VALIDOS = ['despido_injustificado', 'renuncia_voluntaria', 'despido_justificado', 'fin_contrato_jubilacion'];

function validarDatos({ tipoLiquidacion, fechaIngreso, fechaSalida, salarioMensual, salarioDiario, tipoTrabajador }) {
  if (!TIPOS_VALIDOS.includes(tipoLiquidacion)) {
    throw new ApiError(400, 'Tipo de liquidación inválido.');
  }
  if (!fechaIngreso || !fechaSalida) {
    throw new ApiError(400, 'Fecha de ingreso y fecha de salida son obligatorias.');
  }
  if (new Date(fechaSalida) <= new Date(fechaIngreso)) {
    throw new ApiError(400, 'La fecha de salida debe ser posterior a la fecha de ingreso.');
  }
  const esJornal = String(tipoTrabajador || 'MENSUAL').toUpperCase() === 'JORNAL';
  const montoValido = esJornal
    ? Number(salarioDiario) > 0 || Number(salarioMensual) > 0
    : Number(salarioMensual) > 0 || Number(salarioDiario) > 0;
  if (!montoValido) {
    throw new ApiError(400, 'Debe indicar el salario mensual (o el salario diario si es jornal).');
  }
}

// POST /api/liquidaciones/calcular  (solo calcula, no persiste)
const calcular = asyncHandler(async (req, res) => {
  validarDatos(req.body);
  const resultado = calcularLiquidacion(req.body);
  res.json({ success: true, data: resultado });
});

const { esAdmin, obtenerExpedienteAutorizado, validarObjectId } = require('../services/accessControlService');

// POST /api/liquidaciones  (calcula y guarda, opcionalmente asociada a cliente/expediente)
const guardar = asyncHandler(async (req, res) => {
  validarDatos(req.body);
  const { cliente, expediente } = req.body;
  if (expediente) {
    await obtenerExpedienteAutorizado(expediente, req.usuario);
  }
  const resultado = calcularLiquidacion(req.body);

  const liquidacion = await LiquidacionLaboral.create({
    ...req.body,
    ...resultado,
    cliente: cliente || null,
    expediente: expediente || null,
    calculadoPor: req.usuario?._id,
  });

  res.status(201).json({ success: true, data: liquidacion });
});

// GET /api/liquidaciones?cliente=&expediente=
const listar = asyncHandler(async (req, res) => {
  const { cliente, expediente } = req.query;
  const filtro = {};
  if (cliente) filtro.cliente = cliente;
  if (expediente) filtro.expediente = expediente;

  // Todo rol distinto de 'admin' solo puede ver liquidaciones propias
  if (!esAdmin(req.usuario)) {
    filtro.calculadoPor = req.usuario._id;
  }

  const liquidaciones = await LiquidacionLaboral.find(filtro)
    .populate('cliente', 'nombreCompleto cedula')
    .populate('expediente', 'caratula')
    .sort({ createdAt: -1 })
    .lean();

  res.json({ success: true, data: liquidaciones });
});

// GET /api/liquidaciones/:id
const obtener = asyncHandler(async (req, res) => {
  validarObjectId(req.params.id, 'ID de liquidación');
  const liquidacion = await LiquidacionLaboral.findById(req.params.id)
    .populate('cliente')
    .populate('expediente', 'caratula abogadoAsignado')
    .lean();
  if (!liquidacion) throw new ApiError(404, 'Liquidación no encontrada.');
  if (!esAdmin(req.usuario) && String(liquidacion.calculadoPor) !== String(req.usuario._id)) {
    throw new ApiError(403, 'No tiene permisos para ver esta liquidación.');
  }
  res.json({ success: true, data: liquidacion });
});

module.exports = { calcular, guardar, listar, obtener };
