const mongoose = require('mongoose');

// Una cuota individual del plan de pagos / crédito por honorarios
const cuotaSchema = new mongoose.Schema(
  {
    numero: { type: Number, required: true },
    montoEsperado: { type: Number, required: true, min: 0 },
    fechaVencimiento: { type: Date, required: true },
    montoPagado: { type: Number, default: 0, min: 0 },
    pagada: { type: Boolean, default: false },
    fechaPago: { type: Date },
  },
  { _id: false }
);

const expedienteSchema = new mongoose.Schema(
  {
    caratula: {
      type: String,
      required: [true, 'La carátula/caso es obligatoria'],
      trim: true,
    },
    cliente: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Cliente',
      required: [true, 'El cliente es obligatorio'],
    },
    abogadoAsignado: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario',
      required: [true, 'El abogado asignado es obligatorio'],
    },
    fuero: { type: String, trim: true, default: '' },
    juzgado: { type: String, trim: true, default: '' },
    numero: { type: String, trim: true, default: '' },
    ano: { type: Number, default: () => new Date().getFullYear() },
    circunscripcion: { type: String, trim: true, default: 'Capital' },
    materia: { type: String, trim: true, default: 'Civil y Comercial' },
    tipoProceso: { type: String, trim: true, default: '' },
    fase: { type: String, trim: true, default: 'Inicio' },
    montoCuantia: { type: Number, default: 0, min: 0 },
    visto: { type: Boolean, default: false },
    ultimaActuacionTexto: { type: String, trim: true, default: 'Inicio de proceso registrado' },
    descripcion: { type: String, default: '' },
    enlaceDocumento: { type: String, trim: true, default: '' },

    fechaInicio: { type: Date, default: Date.now },
    fechaFin: { type: Date },

    estado: {
      type: String,
      enum: ['activo', 'en_proceso', 'suspendido', 'archivado', 'finalizado'],
      default: 'activo',
    },

    // ---- Campos financieros / honorarios ----
    honorariosTotales: { type: Number, default: 0, min: 0 },
    creditoAutomatico: { type: Boolean, default: false },
    entregaInicial: { type: Number, default: 0, min: 0 },
    cantidadCuotas: { type: Number, default: 0, min: 0 },
    frecuenciaCuotas: {
      type: String,
      enum: ['mensual', 'quincenal', 'semanal'],
      default: 'mensual',
    },
    planPagos: { type: [cuotaSchema], default: [] },
    saldoPendiente: { type: Number, default: 0, min: 0 },

    estudioId: { type: mongoose.Schema.Types.ObjectId, ref: 'EstudioJuridico', default: null, index: true },
    creadoPor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario',
    },

    // Usuarios/abogados con acceso compartido otorgado por un administrador
    compartidoCon: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Usuario',
      },
    ],

    // ---- Campos de Sincronización CSJ (Portal Jurisdiccional) ----
    numeroCSJ: { type: String, trim: true, default: '' },
    anoCSJ: { type: Number, default: null },
    turno: { type: String, trim: true, default: '' },
    juezNombre: { type: String, trim: true, default: '' },
    juezGenero: { type: String, enum: ['M', 'F', ''], default: '' },
    actuarioNombre: { type: String, trim: true, default: '' },
    secretaria: { type: String, trim: true, default: '' },
    origenCSJ: { type: Boolean, default: false },
    ultimaSincronizacionCSJ: { type: Date, default: null },
    cargoElectronico: {
      numeroCargo: { type: String, default: '' },
      fechaPresentacion: { type: Date, default: null },
      hashPresentacion: { type: String, default: '' },
      estado: { type: String, default: '' },
    },
    actuacionesCSJ: [
      {
        fecha: { type: Date, default: Date.now },
        actuacion: { type: String, required: true },
        resolucion: { type: String, default: '' },
        foja: { type: String, default: '' },
      },
    ],

    // ---- Memoria Persistente y Cronología Viva del Expediente ----
    memoriaPersistente: [
      {
        fecha: { type: Date, default: Date.now },
        tipo: {
          type: String,
          enum: ['CONSULTA_CHAT', 'ANALISIS_ARCHIVO', 'ESCRITO_EDITOR', 'ACTUACION_PROCESAL', 'OTRO'],
          default: 'CONSULTA_CHAT',
        },
        titulo: { type: String, default: '' },
        resumenHechosYDecisiones: { type: String, default: '' },
        plazosDetectados: [{ type: String }],
        archivosAsociados: [{ type: String }],
        documentoId: { type: mongoose.Schema.Types.ObjectId, ref: 'DocumentoExpediente', default: null },
        autor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null },
        autorNombre: { type: String, default: '' },
      },
    ],

    // ---- Memoria conversacional persistente de Techapyrã IA (archivos .md) ----
    // Las rutas son relativas al volumen persistente: nunca se exponen como
    // carpeta estática; la descarga pasa siempre por un endpoint autenticado.
    memoriaIA: {
      rutaMemoriaMd: { type: String, default: '' },
      rutaHistorialMd: { type: String, default: '' },
      resumenMd: { type: String, default: '' },
      ultimaActividad: { type: Date, default: null },
      totalTurnos: { type: Number, default: 0, min: 0 },
      actualizadaEn: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

expedienteSchema.index({ caratula: 'text' });
expedienteSchema.index({ abogadoAsignado: 1, updatedAt: -1 });
expedienteSchema.index({ creadoPor: 1 });
expedienteSchema.index({ compartidoCon: 1 });
expedienteSchema.index({ cliente: 1 });
expedienteSchema.index({ estado: 1, updatedAt: -1 });
expedienteSchema.index({ numero: 1, ano: 1 });

module.exports = mongoose.model('Expediente', expedienteSchema);
