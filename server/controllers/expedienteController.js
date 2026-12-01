const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const Expediente = require('../models/Expediente');
const Cliente = require('../models/Cliente');
const Credito = require('../models/Credito');
const DocumentoExpediente = require('../models/DocumentoExpediente');
const { generarPlanPagos } = require('../services/creditoService');
const {
  esAdmin,
  construirFiltroExpedientesUsuario,
  obtenerExpedienteAutorizado,
  validarObjectId,
  escaparRegex,
  filtrarCamposPermitidos,
} = require('../services/accessControlService');
const { registrarConsumoArchivo } = require('../services/tokenAccountingService');

const CAMPOS_EDITABLES_EXPEDIENTE = [
  'caratula',
  'fuero',
  'juzgado',
  'turno',
  'secretaria',
  'juezNombre',
  'juezGenero',
  'actuarioNombre',
  'numero',
  'ano',
  'circunscripcion',
  'materia',
  'tipoProceso',
  'fase',
  'montoCuantia',
  'descripcion',
  'enlaceDocumento',
  'fechaInicio',
  'fechaFin',
  'estado',
  'visto',
  'ultimaActuacionTexto',
];

const CAMPOS_EDITABLES_ADMIN_O_TITULAR = [
  ...CAMPOS_EDITABLES_EXPEDIENTE,
  'honorariosTotales',
  'creditoAutomatico',
  'entregaInicial',
  'cantidadCuotas',
  'frecuenciaCuotas',
];

const MAX_ARCHIVO_BYTES = 12 * 1024 * 1024; // 12 MB seguro dentro del límite BSON de 16 MB

// GET /api/expedientes?abogado=&cliente=&estado=&buscar=&juzgado=
const listarExpedientes = asyncHandler(async (req, res) => {
  const { abogado, cliente, estado, buscar, juzgado } = req.query;
  const filtro = {};
  if (abogado && esAdmin(req.usuario)) filtro.abogadoAsignado = abogado;
  if (cliente) filtro.cliente = cliente;
  if (estado && estado !== 'todos') filtro.estado = String(estado);
  if (juzgado) filtro.juzgado = { $regex: escaparRegex(juzgado), $options: 'i' };
  if (buscar) {
    const rx = escaparRegex(buscar);
    filtro.$or = [
      { caratula: { $regex: rx, $options: 'i' } },
      { numero: { $regex: rx, $options: 'i' } },
      { juzgado: { $regex: rx, $options: 'i' } },
      { materia: { $regex: rx, $options: 'i' } },
    ];
  }

  // Aislamiento estricto para cualquier rol distinto de 'admin' (incluye 'abogado' y 'asistente')
  if (!esAdmin(req.usuario)) {
    const condicionUsuario = construirFiltroExpedientesUsuario(req.usuario);
    if (filtro.$or) {
      filtro.$and = [{ $or: filtro.$or }, condicionUsuario];
      delete filtro.$or;
    } else {
      Object.assign(filtro, condicionUsuario);
    }
  }

  const expedientes = await Expediente.find(filtro)
    .populate('cliente', 'nombreCompleto cedula telefono')
    .populate('abogadoAsignado', 'nombre email')
    .populate('compartidoCon', 'nombre email rol')
    .sort({ createdAt: -1 })
    .lean();

  res.json({ success: true, data: expedientes });
});

// GET /api/expedientes/:id
const obtenerExpediente = asyncHandler(async (req, res) => {
  const expediente = await obtenerExpedienteAutorizado(req.params.id, req.usuario, {
    populate: [
      'cliente',
      { path: 'abogadoAsignado', select: 'nombre email rol' },
      { path: 'compartidoCon', select: 'nombre email rol' },
    ],
  });

  res.json({ success: true, data: expediente });
});

// POST /api/expedientes
const crearExpediente = asyncHandler(async (req, res) => {
  let {
    caratula,
    cliente,
    abogadoAsignado,
    fuero,
    juzgado,
    numero,
    ano,
    circunscripcion,
    materia,
    tipoProceso,
    fase,
    montoCuantia,
    descripcion,
    enlaceDocumento,
    fechaInicio,
    fechaFin,
    estado = 'activo',
    honorariosTotales = 0,
    creditoAutomatico = true,
    entregaInicial = 0,
    cantidadCuotas = 3,
    frecuenciaCuotas = 'mensual',
  } = req.body;

  if (!caratula || typeof caratula !== 'string' || !caratula.trim()) {
    throw new ApiError(400, 'La carátula del expediente es obligatoria.');
  }

  // Solo un admin puede asignar a otro abogado al crear
  if (!abogadoAsignado || !esAdmin(req.usuario)) {
    abogadoAsignado = req.usuario?._id;
  }

  // Si no se seleccionó cliente, asignamos el primer cliente existente o creamos uno de cortesía
  if (!cliente) {
    let clienteExiste = await Cliente.findOne();
    if (!clienteExiste) {
      clienteExiste = await Cliente.create({
        nombreCompleto: 'Cliente Titular / Causa Judicial',
        cedula: `S/C-${Date.now().toString().slice(-6)}`,
        telefono: '0981000000',
        creadoPor: req.usuario?._id,
      });
    }
    cliente = clienteExiste._id;
  }

  // Normalizar honorarios y cuantía
  const montoNumerico = Number(montoCuantia) || Number(honorariosTotales) || 0;
  if (montoNumerico > 0 && !honorariosTotales) {
    honorariosTotales = montoNumerico;
  }

  const cuotasNum = Number(cantidadCuotas);
  const cantidadCuotasFinal = Number.isFinite(cuotasNum) && cuotasNum >= 0 ? cuotasNum : 1;

  const datosExpediente = {
    caratula: caratula.trim(),
    cliente,
    abogadoAsignado,
    fuero: fuero || materia || '',
    juzgado: juzgado || '',
    numero: numero || '',
    ano: Number(ano) || new Date().getFullYear(),
    circunscripcion: circunscripcion || 'Capital',
    materia: materia || fuero || 'Civil y Comercial',
    tipoProceso: tipoProceso || '',
    fase: fase || 'Inicio',
    montoCuantia: montoNumerico,
    descripcion: descripcion || '',
    enlaceDocumento: enlaceDocumento || '',
    fechaInicio: fechaInicio || new Date(),
    fechaFin,
    estado,
    honorariosTotales,
    creditoAutomatico: Boolean(creditoAutomatico),
    entregaInicial: Number(entregaInicial) || 0,
    cantidadCuotas: cantidadCuotasFinal,
    frecuenciaCuotas: frecuenciaCuotas || 'mensual',
    visto: false,
    ultimaActuacionTexto: 'Causa iniciada en el sistema',
    creadoPor: req.usuario?._id,
  };

  if (creditoAutomatico && honorariosTotales > 0 && cantidadCuotasFinal > 0) {
    const { planPagos, saldoPendiente } = generarPlanPagos({
      honorariosTotales,
      entregaInicial: datosExpediente.entregaInicial,
      cantidadCuotas: datosExpediente.cantidadCuotas,
      frecuenciaCuotas: datosExpediente.frecuenciaCuotas,
      fechaInicio: datosExpediente.fechaInicio,
    });
    datosExpediente.planPagos = planPagos;
    datosExpediente.saldoPendiente = saldoPendiente;
  } else {
    datosExpediente.saldoPendiente = Math.max(0, honorariosTotales - (Number(entregaInicial) || 0));
  }

  const expediente = await Expediente.create(datosExpediente);

  // Crear crédito automático en la cartera de cobranzas si corresponde
  if (creditoAutomatico && honorariosTotales > 0) {
    const clienteDoc = await Cliente.findById(cliente).lean();
    await Credito.create({
      cliente,
      clienteNombre: clienteDoc ? clienteDoc.nombreCompleto : 'Cliente Titular',
      expediente: expediente._id,
      concepto: `Honorarios s/ ${caratula.slice(0, 50)}`,
      montoTotal: honorariosTotales,
      saldoPendiente: expediente.saldoPendiente,
    }).catch((err) => console.warn('[Expedientes] Error al registrar crédito automático:', err.message));
  }

  res.status(201).json({ success: true, data: expediente });
});

// PUT /api/expedientes/:id (ACL + Whitelist anti-Mass Assignment)
const actualizarExpediente = asyncHandler(async (req, res) => {
  const expediente = await obtenerExpedienteAutorizado(req.params.id, req.usuario);

  const esAdminOTitular =
    esAdmin(req.usuario) ||
    String(expediente.abogadoAsignado) === String(req.usuario._id) ||
    String(expediente.creadoPor) === String(req.usuario._id);

  const camposPermitidos = esAdmin(req.usuario)
    ? [...CAMPOS_EDITABLES_ADMIN_O_TITULAR, 'abogadoAsignado', 'cliente']
    : esAdminOTitular
      ? CAMPOS_EDITABLES_ADMIN_O_TITULAR
      : CAMPOS_EDITABLES_EXPEDIENTE;

  const cambiosSeguros = filtrarCamposPermitidos(req.body, camposPermitidos);

  const camposFinancierosCambiaron =
    ['honorariosTotales', 'entregaInicial', 'cantidadCuotas', 'frecuenciaCuotas', 'creditoAutomatico'].some(
      (campo) => campo in cambiosSeguros
    );

  Object.assign(expediente, cambiosSeguros);

  if (camposFinancierosCambiaron && expediente.creditoAutomatico && expediente.honorariosTotales > 0 && expediente.cantidadCuotas > 0) {
    const { planPagos, saldoPendiente } = generarPlanPagos({
      honorariosTotales: expediente.honorariosTotales,
      entregaInicial: expediente.entregaInicial,
      cantidadCuotas: expediente.cantidadCuotas,
      frecuenciaCuotas: expediente.frecuenciaCuotas,
      fechaInicio: expediente.fechaInicio,
    });
    expediente.planPagos = planPagos;
    expediente.saldoPendiente = saldoPendiente;
  }

  await expediente.save();
  res.json({ success: true, data: expediente });
});

// DELETE /api/expedientes/:id
const eliminarExpediente = asyncHandler(async (req, res) => {
  const expediente = await obtenerExpedienteAutorizado(req.params.id, req.usuario, { soloTitular: true });

  await DocumentoExpediente.deleteMany({ expediente: expediente._id });
  await expediente.deleteOne();

  res.json({ success: true, message: 'Expediente y sus documentos eliminados correctamente.' });
});

// POST /api/expedientes/:id/documentos  { nombre, tipo, datos/base64 }
const subirDocumento = asyncHandler(async (req, res) => {
  const expediente = await obtenerExpedienteAutorizado(req.params.id, req.usuario);

  const { nombre, tipo } = req.body;
  const contenidoBase64 = req.body.datos || req.body.base64;
  if (!nombre || !contenidoBase64) throw new ApiError(400, 'El nombre del archivo y su contenido son obligatorios.');

  const nombreLimpio = String(nombre).split(/[\\/]/).pop();
  const ext = nombreLimpio.split('.').pop().toLowerCase();
  const permitidas = ['doc', 'docx', 'pdf', 'txt', 'html', 'png', 'jpg', 'jpeg'];
  if (!permitidas.includes(ext)) {
    throw new ApiError(400, 'Solo se permiten archivos .doc, .docx, .pdf, .txt, .html o imágenes .jpg, .png.');
  }

  const buffer = Buffer.from(String(contenidoBase64), 'base64');
  if (buffer.length > MAX_ARCHIVO_BYTES) {
    throw new ApiError(400, 'El archivo supera el tamaño máximo permitido de 12 MB.');
  }

  const { extraerTextoDeBuffer, analizarYResumirDocumento } = require('../services/documentProcessorService');
  const { texto, esEscaneado, paginas } = await extraerTextoDeBuffer({ buffer, tipo, nombre: nombreLimpio });

  const { resumenIA, entidadesClave } = await analizarYResumirDocumento({
    texto,
    nombre: nombreLimpio,
    caratulaExpediente: expediente.caratula,
    usuarioId: req.usuario._id,
    rol: req.usuario.rol || 'abogado',
  });

  const documento = await DocumentoExpediente.create({
    expediente: expediente._id,
    nombre: nombreLimpio,
    tipo: tipo || '',
    tamano: buffer.length,
    datos: buffer,
    subidoPor: req.usuario._id,
    textoExtraido: texto,
    textoExtraidoAt: new Date(),
    resumenIA,
    entidadesClave,
    esEscaneado,
    paginas,
  });

  await registrarConsumoArchivo(req.usuario._id).catch(() => {});

  const datosRespuesta = documento.toObject();
  delete datosRespuesta.datos;
  res.status(201).json({ success: true, data: datosRespuesta });
});

// GET /api/expedientes/:id/documentos  (solo metadatos, con ACL)
const listarDocumentos = asyncHandler(async (req, res) => {
  await obtenerExpedienteAutorizado(req.params.id, req.usuario);

  const documentos = await DocumentoExpediente.find({ expediente: req.params.id })
    .select('-datos')
    .sort({ createdAt: -1 })
    .lean();
  res.json({ success: true, data: documentos });
});

// GET /api/expedientes/:id/documentos/:docId/descargar -> { base64 } (con ACL)
const descargarDocumento = asyncHandler(async (req, res) => {
  await obtenerExpedienteAutorizado(req.params.id, req.usuario);
  validarObjectId(req.params.docId, 'ID de documento');

  const documento = await DocumentoExpediente.findOne({
    _id: req.params.docId,
    expediente: req.params.id,
  }).select('+datos');
  if (!documento) throw new ApiError(404, 'Documento no encontrado.');
  res.json({
    success: true,
    data: {
      nombre: documento.nombre,
      tipo: documento.tipo,
      base64: documento.datos.toString('base64'),
    },
  });
});

// DELETE /api/expedientes/:id/documentos/:docId (con ACL)
const eliminarDocumento = asyncHandler(async (req, res) => {
  await obtenerExpedienteAutorizado(req.params.id, req.usuario);
  validarObjectId(req.params.docId, 'ID de documento');

  const documento = await DocumentoExpediente.findOne({
    _id: req.params.docId,
    expediente: req.params.id,
  });
  if (!documento) throw new ApiError(404, 'Documento no encontrado.');
  await documento.deleteOne();
  res.json({ success: true, message: 'Documento eliminado.' });
});

// POST /api/expedientes/:id/compartir
const compartirExpediente = asyncHandler(async (req, res) => {
  const expediente = await obtenerExpedienteAutorizado(req.params.id, req.usuario, { soloTitular: true });

  const { usuariosIds, usuarioId } = req.body;
  const idsAAgregar = Array.isArray(usuariosIds) ? usuariosIds : usuarioId ? [usuarioId] : [];

  if (!idsAAgregar.length) {
    throw new ApiError(400, 'Debe especificar al menos un abogado para compartir el expediente.');
  }

  const actuales = (expediente.compartidoCon || []).map((id) => String(id));
  idsAAgregar.forEach((id) => {
    const idStr = validarObjectId(id, 'ID de usuario a compartir');
    if (!actuales.includes(idStr)) {
      actuales.push(idStr);
    }
  });

  expediente.compartidoCon = actuales;
  await expediente.save();

  const expActualizado = await Expediente.findById(expediente._id)
    .populate('cliente', 'nombreCompleto cedula telefono')
    .populate('abogadoAsignado', 'nombre email rol')
    .populate('compartidoCon', 'nombre email rol')
    .lean();

  res.json({
    success: true,
    message: 'Expediente compartido exitosamente.',
    data: expActualizado,
  });
});

// DELETE /api/expedientes/:id/compartir/:usuarioId
const desasociarExpedienteCompartido = asyncHandler(async (req, res) => {
  const expediente = await obtenerExpedienteAutorizado(req.params.id, req.usuario, { soloTitular: true });

  const usuarioIdRevocar = validarObjectId(req.params.usuarioId, 'ID de usuario');
  expediente.compartidoCon = (expediente.compartidoCon || []).filter(
    (u) => String(u._id || u) !== String(usuarioIdRevocar)
  );

  await expediente.save();

  res.json({
    success: true,
    message: 'Acceso compartido revocado exitosamente.',
    data: expediente.compartidoCon,
  });
});

module.exports = {
  listarExpedientes,
  obtenerExpediente,
  crearExpediente,
  actualizarExpediente,
  eliminarExpediente,
  subirDocumento,
  listarDocumentos,
  descargarDocumento,
  eliminarDocumento,
  compartirExpediente,
  desasociarExpedienteCompartido,
};
