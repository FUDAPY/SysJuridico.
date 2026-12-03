const mongoose = require('mongoose');

// Archivos adjuntos de un expediente (.doc/.docx/.pdf/.png/.jpg). Se almacenan en MongoDB (Buffer).
const documentoSchema = new mongoose.Schema(
  {
    expediente: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Expediente',
      required: true,
      index: true,
    },
    nombre: { type: String, required: true, trim: true },
    tipo: { type: String, default: '' },
    tamano: { type: Number, default: 0 },
    datos: { type: Buffer, required: false, select: false },
    subidoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', default: null },
    estudioId: { type: mongoose.Schema.Types.ObjectId, ref: 'EstudioJuridico', default: null, index: true },
    sha256: { type: String, trim: true, default: '', index: true },
    storageType: { type: String, enum: ['MONGO_BUFFER', 'GRIDFS'], default: 'MONGO_BUFFER', index: true },
    gridfsFileId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    visibilidad: { type: String, enum: ['PRIVADO_ESTUDIO', 'PRIVADO_USUARIO'], default: 'PRIVADO_ESTUDIO', index: true },

    // ---- Campos de Inteligencia Documental & RAG ----
    textoExtraido: { type: String, default: '', trim: true },
    textoExtraidoAt: { type: Date, default: null },
    resumenIA: { type: String, default: '', trim: true },
    entidadesClave: [{ type: String, trim: true }],
    esEscaneado: { type: Boolean, default: false },
    paginas: { type: Number, default: 1 },
    paginasProcesadas: { type: Number, default: 0 },
    paginasVacias: { type: [Number], default: [] },
    paginasIlegibles: { type: [Number], default: [] },
    trazabilidadPaginas: { type: [{ page: Number, texto: String, confianza: Number, metodo: String, vacia: Boolean, ilegible: Boolean }], default: [] },
    calidadOCR: { type: Number, default: null },
    metodoExtraccion: { type: String, default: '', trim: true },
    clasificacionDocumental: { type: String, default: 'OTRO', trim: true },
    metadatosExtraidos: {
      numeroExpediente: { type: String, default: '', trim: true },
      fechas: { type: [String], default: [] },
      nombres: { type: [String], default: [] },
    },
    esEscritoEditor: { type: Boolean, default: false },
    version: { type: Number, default: 1 },
    versiones: [
      {
        version: { type: Number, default: 1 },
        fecha: { type: Date, default: Date.now },
        autor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
        autorNombre: { type: String, default: '' },
        texto: { type: String, default: '' },
        titulo: { type: String, default: '' },
      },
    ],
  },
  { timestamps: true }
);

documentoSchema.index({ expediente: 1, createdAt: -1 });
documentoSchema.index({ nombre: 'text', textoExtraido: 'text', resumenIA: 'text' });

module.exports = mongoose.model('DocumentoExpediente', documentoSchema, 'documentos_expedientes');

