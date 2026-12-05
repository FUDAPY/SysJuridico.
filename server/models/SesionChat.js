const mongoose = require('mongoose');

const mensajeSchema = new mongoose.Schema(
  {
    rol: { type: String, enum: ['usuario', 'asistente'], required: true },
    contenido: { type: String, required: true },
    fuenteRespuesta: {
      type: String,
      default: 'otelaxwisdom',
    },
    fuentes: { type: [String], default: [] },
    fecha: { type: Date, default: Date.now },
  },
  { _id: false }
);

// Historial de conversaciones del chat de IA LexPY, usado también para retroalimentar el aprendizaje
const sesionChatSchema = new mongoose.Schema(
  {
    usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
    estudioId: { type: mongoose.Schema.Types.ObjectId, ref: 'EstudioJuridico', default: null, index: true },
    titulo: { type: String, default: 'Nueva conversación' },
    cliente: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente', default: null },
    expediente: { type: mongoose.Schema.Types.ObjectId, ref: 'Expediente', default: null },
    mensajes: { type: [mensajeSchema], default: [] },
    firestoreId: { type: String, default: null, index: true },

    // ---- Memoria conversacional persistente (bitácora .md por expediente) ----
    resumenMemoriaMd: { type: String, default: '' },
    rutaMemoriaMd: { type: String, default: '' },
    rutaHistorialMd: { type: String, default: '' },
    ultimaActividad: { type: Date, default: Date.now, index: true },
    totalTurnos: { type: Number, default: 0, min: 0 },
    archivadaEn: { type: Date, default: null },
  },
  { timestamps: true }
);

sesionChatSchema.index({ usuario: 1, updatedAt: -1 });
sesionChatSchema.index({ usuario: 1, expediente: 1, updatedAt: -1 });
sesionChatSchema.index({ estudioId: 1, expediente: 1, updatedAt: -1 });

module.exports = mongoose.model('SesionChat', sesionChatSchema, 'sesiones_chat');
