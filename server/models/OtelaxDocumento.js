const mongoose = require('mongoose');

const TIPOS_INSTRUMENTO = [
  'CONSTITUCION',
  'CODIGO',
  'LEY',
  'DECRETO',
  'ACORDADA',
  'RESOLUCION',
  'JURISPRUDENCIA',
  'DOCTRINA',
  'TRATADO_INTERNACIONAL',
  'PROTOCOLO',
  'ESCRITO_MODELO',
  'OTRO',
];

const ESTADOS_VERIFICACION = [
  'PENDIENTE_REVISION',
  'VERIFICADO_HUMANO',
  'APROBADO',
  'OBSERVADO',
  'RECHAZADO',
];

const ESTADOS_VIGENCIA = [
  'NO_VERIFICADA',
  'VIGENTE_VERIFICADA',
  'MODIFICADA_PARCIALMENTE',
  'DEROGADA',
  'EN_VACATIO_LEGIS',
];

const VISIBILIDADES = ['PUBLICO_ACERVO', 'PRIVADO_ESTUDIO', 'PRIVADO_USUARIO'];

const NATURALEZAS_CONTENIDO = [
  'TEXTO_NORMATIVO',
  'JURISPRUDENCIA',
  'INTERPRETACION_DOCTRINARIA',
  'PRACTICA_ESTUDIO',
];

const versionDocumentoSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    contentHash: { type: String, required: true },
    fecha: { type: Date, default: Date.now },
    autor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null },
    autorNombre: { type: String, default: '' },
    notaCambio: { type: String, default: '' },
    cantidadFragmentos: { type: Number, default: 0 },
  },
  { _id: false }
);

const otelaxDocumentoSchema = new mongoose.Schema(
  {
    // Clave canónica estable para versionado e idempotencia (ej. ruta relativa o slug normalizado)
    claveCanon: { type: String, required: true, trim: true, unique: true },
    titulo: { type: String, required: true, trim: true },
    contentHash: { type: String, required: true, index: true },

    // ---- 14 Metadatos Jurídicos Obligatorios ----
    tipoInstrumento: {
      type: String,
      enum: TIPOS_INSTRUMENTO,
      default: 'OTRO',
      index: true,
    },
    numeroNorma: { type: String, trim: true, default: '', index: true },
    anioNorma: { type: Number, default: null, index: true },
    institucionEmisora: { type: String, trim: true, default: '' },
    fechaPromulgacion: { type: Date, default: null },
    fechaPublicacion: { type: Date, default: null },
    articulosIncluidos: { type: [String], default: [] },
    materiaJuridica: { type: String, trim: true, default: 'GENERAL', index: true },
    jurisdiccion: { type: String, trim: true, default: 'Paraguay', index: true },
    fuenteOriginal: { type: String, trim: true, default: 'OtelaxWisdom' },
    urlProcedencia: { type: String, trim: true, default: '' },
    fechaConsulta: { type: Date, default: Date.now },
    estadoVerificacion: {
      type: String,
      enum: ESTADOS_VERIFICACION,
      default: 'PENDIENTE_REVISION',
      index: true,
    },
    estadoVigencia: {
      type: String,
      enum: ESTADOS_VIGENCIA,
      default: 'NO_VERIFICADA',
      index: true,
    },
    observacionesVigencia: { type: String, trim: true, default: '' },
    evidenciaRecuperacion: {
      estadoFuente: { type: String, enum: ['OFICIAL_RECUPERADA', 'OFICIAL_PENDIENTE_VERIFICACION', 'HISTORICA', 'NO_DISPONIBLE'], default: 'OFICIAL_PENDIENTE_VERIFICACION' },
      httpStatus: { type: Number, default: null },
      hashTexto: { type: String, trim: true, default: '' },
      recuperadoEn: { type: Date, default: null },
      ultimaVerificacion: { type: Date, default: null },
      errorRecuperacion: { type: String, trim: true, default: '' },
      desactualizadoPosible: { type: Boolean, default: false },
    },
    relacionesNormativas: {
      modificaA: { type: [String], default: [] },
      modificadoPor: { type: [String], default: [] },
      derogaA: { type: [String], default: [] },
      derogadoPor: { type: [String], default: [] },
      concordancias: { type: [String], default: [] },
      jurisprudenciaRelacionada: { type: [String], default: [] },
    },

    // ---- Clasificación y Trazabilidad ----
    naturalezaContenido: {
      type: String,
      enum: NATURALEZAS_CONTENIDO,
      default: 'TEXTO_NORMATIVO',
    },
    rutaArchivo: { type: String, trim: true, default: '' },
    origen: { type: String, trim: true, default: 'MANUAL' },

    // ---- Seguridad y Aislamiento Multi-Estudio ----
    visibilidad: {
      type: String,
      enum: VISIBILIDADES,
      default: 'PUBLICO_ACERVO',
      index: true,
    },
    estudioId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EstudioJuridico',
      default: null,
      index: true,
    },
    usuarioPropietario: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Usuario',
      default: null,
      index: true,
    },
    usuariosAutorizados: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' }],
    esFichaExpediente: { type: Boolean, default: false, index: true },

    // ---- Control de Versiones ----
    versionActual: { type: Number, default: 1 },
    historialVersiones: { type: [versionDocumentoSchema], default: [] },
    cantidadFragmentos: { type: Number, default: 0 },
    verificadoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null },
    verificadoEn: { type: Date, default: null },
  },
  { timestamps: true }
);

otelaxDocumentoSchema.index({ visibilidad: 1, estudioId: 1, estadoVerificacion: 1, esFichaExpediente: 1 });
otelaxDocumentoSchema.index({ tipoInstrumento: 1, materiaJuridica: 1, estadoVigencia: 1 });
otelaxDocumentoSchema.index({ titulo: 'text', numeroNorma: 'text', institucionEmisora: 'text' });

const OtelaxDocumento = mongoose.model('OtelaxDocumento', otelaxDocumentoSchema, 'otelax_documentos');

module.exports = OtelaxDocumento;
module.exports.TIPOS_INSTRUMENTO = TIPOS_INSTRUMENTO;
module.exports.ESTADOS_VERIFICACION = ESTADOS_VERIFICACION;
module.exports.ESTADOS_VIGENCIA = ESTADOS_VIGENCIA;
module.exports.VISIBILIDADES = VISIBILIDADES;
module.exports.NATURALEZAS_CONTENIDO = NATURALEZAS_CONTENIDO;
