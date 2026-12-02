/**
 * Genera el plan de pagos (cuotas) a partir de los honorarios totales y la entrega inicial.
 * Se usa cuando el expediente tiene creditoAutomatico = true.
 */
function generarPlanPagos({ honorariosTotales, entregaInicial, cantidadCuotas, frecuenciaCuotas, fechaInicio }) {
  const honorarios = Number.isFinite(Number(honorariosTotales)) ? Math.max(0, Number(honorariosTotales)) : 0;
  const entrega = Number.isFinite(Number(entregaInicial)) ? Math.max(0, Number(entregaInicial)) : 0;
  const saldoAFinanciar = Math.max(0, honorarios - entrega);
  const cuotasInput = Number(cantidadCuotas);
  const numCuotas = Number.isFinite(cuotasInput) && cuotasInput >= 1 ? Math.floor(cuotasInput) : 1;
  const montoPorCuota = Math.round((saldoAFinanciar / numCuotas) * 100) / 100;

  const diasPorFrecuencia = {
    semanal: 7,
    quincenal: 15,
    mensual: 30,
  };
  const incrementoDias = diasPorFrecuencia[frecuenciaCuotas] || 30;

  const parsedBase = fechaInicio ? new Date(fechaInicio) : new Date();
  const base = Number.isNaN(parsedBase.getTime()) ? new Date() : parsedBase;
  const cuotas = [];

  for (let i = 1; i <= numCuotas; i += 1) {
    const fechaVencimiento = new Date(base);
    fechaVencimiento.setDate(fechaVencimiento.getDate() + incrementoDias * i);

    const esUltima = i === numCuotas;
    const montoEsperado = esUltima
      ? Math.round((saldoAFinanciar - montoPorCuota * (numCuotas - 1)) * 100) / 100
      : montoPorCuota;

    cuotas.push({
      numero: i,
      montoEsperado,
      fechaVencimiento,
      montoPagado: 0,
      pagada: false,
      fechaPago: null,
    });
  }

  return { planPagos: cuotas, saldoPendiente: saldoAFinanciar };
}

module.exports = { generarPlanPagos };
