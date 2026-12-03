const mongoose = require('mongoose');
const {
  TIPOS_INSTRUMENTO,
  ESTADOS_VERIFICACION,
  ESTADOS_VIGENCIA,
  VISIBILIDADES,
  NATURALEZAS_CONTENIDO,
} = require('./OtelaxDocumento');

const otelaxFragmentoSchema = new mongoose.Schema(
  {
    documentoId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OtelaxDocumento',
      required: true,
      index: true,
    },
    claveCanonDocumento: { type: String, required: true, trim: true, index: true },
    versionDocumento: { type: Number, required: true, default: 1, index: true },
    orden: { type: Number, required: true, default: 0 },
    fragmentoHash: { type: String, required: true, index: true },

    // ---- Estructura Jurídica del Fragmento ----
    jerarquiaSeccion: { type: String, trim: true, default: '' },
    capitulo: { type: String, trim: true, default: '' },
    articuloNumero: { type: String, trim: true, default: '', index: true },
    articuloEtiqueta: { type: String, trim: true, default: '' },
    incisos: { type: [String], default: [] },
    numerales: { type: [String], default: [] },

    // ---- Contenido y Diferenciación Normativa ----
    texto: { type: String, required: true },
    textoNormalizado: { type: String, default: '' },
    naturalezaContenido: {
      type: String,
      enum: NATURALEZAS_CONTENIDO,
      default: 'TEXTO_NORMATIVO',
      index: true,
    },
    citasDetectadas: { type: [String], default: [] },

    // ---- Metadatos Jurídicos Desnormalizados (trazabilidad sin joins costosos) ----
    tituloDocumento: { type: String, required: true, trim: true },
    tipoInstrumento: { type: String, enum: TIPOS_INSTRUMENTO, default: 'OTRO', index: true },
    numeroNorma: { type: String, trim: true, default: '', index: true },
    anioNorma: { type: Number, default: null },
    institucionEmisora: { type: String, trim: true, default: '' },
    fechaPromulgacion: { type: Date, default: null },
    fechaPublicacion: { type: Date, default: null },
    materiaJuridica: { type: String, trim: true, default: 'GENERAL', index: true },
    jurisdiccion: { type: String, trim: true, default: 'Paraguay' },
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
    estadoFuente: { type: String, enum: ['OFICIAL_RECUPERADA', 'OFICIAL_PENDIENTE_VERIFICACION', 'HISTORICA', 'NO_DISPONIBLE'], default: 'OFICIAL_PENDIENTE_VERIFICACION' },
    hashTextoDocumento: { type: String, trim: true, default: '' },

    // ---- Seguridad y Aislamiento Multi-Estudio (pre-filtrado obligatorio antes de búsqueda vectorial) ----
    visibilidad: { type: String, enum: VISIBILIDADES, default: 'PUBLICO_ACERVO', index: true },
    estudioId: { type: mongoose.Schema.Types.ObjectId, ref: 'EstudioJuridico', default: null, index: true },
    usuarioPropietario: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null, index: true },
    usuariosAutorizados: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' }],
    esFichaExpediente: { type: Boolean, default: false, index: true },

    // ---- Capa Vectorial (compatible MongoDB local y Atlas Vector Search) ----
    embedding: { type: [Number], default: [] },
    embeddingModel: { type: String, default: 'local_semantic_v1' },
    embeddingDim: { type: Number, default: 512 },
  },
  { timestamps: true }
);

// Índices compuestos de seguridad + recuperación léxica
otelaxFragmentoSchema.index({ visibilidad: 1, estudioId: 1, estadoVerificacion: 1, esFichaExpediente: 1 });
otelaxFragmentoSchema.index({ documentoId: 1, versionDocumento: 1, orden: 1 });
otelaxFragmentoSchema.index({ numeroNorma: 1, articuloNumero: 1 });
otelaxFragmentoSchema.index({
  texto: 'text',
  tituloDocumento: 'text',
  articuloEtiqueta: 'text',
  jerarquiaSeccion: 'text',
  numeroNorma: 'text',
});

module.exports = mongoose.model('OtelaxFragmento', otelaxFragmentoSchema, 'otelax_fragmentos');
