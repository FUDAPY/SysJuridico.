const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const MovimientoFinanciero = require('../models/MovimientoFinanciero');
const { obtenerExpedienteAutorizado } = require('../services/accessControlService');

// GET /api/movimientos?tipo=&desde=&hasta=&cliente=&expediente=
const listarMovimientos = asyncHandler(async (req, res) => {
  const { tipo, desde, hasta, cliente, expediente, limite = 50 } = req.query;
  const filtro = {};
  if (tipo) filtro.tipo = String(tipo);
  if (cliente) filtro.cliente = cliente;
  if (expediente) filtro.expediente = expediente;
  if (desde || hasta) {
    filtro.fecha = {};
    if (desde) {
      const d = new Date(desde);
      if (Number.isNaN(d.getTime())) throw new ApiError(400, 'Fecha "desde" inválida.');
      filtro.fecha.$gte = d;
    }
    if (hasta) {
      const h = new Date(hasta);
      if (Number.isNaN(h.getTime())) throw new ApiError(400, 'Fecha "hasta" inválida.');
      filtro.fecha.$lte = h;
    }
  }

  const limiteSeguro = Math.min(Math.max(parseInt(limite, 10) || 50, 1), 500);

  const movimientos = await MovimientoFinanciero.find(filtro)
    .populate('cliente', 'nombreCompleto')
    .populate('expediente', 'caratula')
    .sort({ fecha: -1 })
    .limit(limiteSeguro)
    .lean();

  res.json({ success: true, data: movimientos });
});

// POST /api/movimientos  (registro rápido de ingreso/egreso, cliente y expediente opcionales)
const registrarMovimiento = asyncHandler(async (req, res) => {
  const { tipo = 'ingreso', concepto, monto, metodoPago, fecha, cliente, expediente, numeroCuota, notas } = req.body;

  if (!concepto || monto === undefined || monto === null) {
    throw new ApiError(400, 'Concepto y monto son obligatorios.');
  }
  if (!Number.isFinite(Number(monto)) || Number(monto) <= 0) {
    throw new ApiError(400, 'El monto debe ser un número mayor a cero.');
  }

  // Si se vincula a un expediente, exigir que el usuario sea admin o titular del expediente
  let expAutorizado = null;
  if (expediente) {
    expAutorizado = await obtenerExpedienteAutorizado(expediente, req.usuario, { soloTitular: true });
  }

  const movimiento = await MovimientoFinanciero.create({
    tipo,
    concepto,
    monto: Number(monto),
    metodoPago,
    fecha,
    cliente: cliente || null,
    expediente: expAutorizado ? expAutorizado._id : null,
    numeroCuota: numeroCuota || null,
    registradoPor: req.usuario?._id,
    notas,
  });

  // Si el movimiento paga una cuota de un expediente autorizado, actualiza el plan de pagos y el saldo
  if (expAutorizado && tipo === 'ingreso') {
    expAutorizado.saldoPendiente = Math.max(0, expAutorizado.saldoPendiente - Number(monto));

    if (numeroCuota) {
      const cuota = expAutorizado.planPagos.find((c) => c.numero === Number(numeroCuota));
      if (cuota) {
        cuota.montoPagado += Number(monto);
        cuota.fechaPago = new Date();
        cuota.pagada = cuota.montoPagado >= cuota.montoEsperado;
      }
    }
    await expAutorizado.save();
  }

  res.status(201).json({ success: true, data: movimiento });
});

// DELETE /api/movimientos/:id
const eliminarMovimiento = asyncHandler(async (req, res) => {
  const movimiento = await MovimientoFinanciero.findByIdAndDelete(req.params.id);
  if (!movimiento) throw new ApiError(404, 'Movimiento no encontrado.');
  res.json({ success: true, message: 'Movimiento eliminado correctamente.' });
});

module.exports = { listarMovimientos, registrarMovimiento, eliminarMovimiento };
