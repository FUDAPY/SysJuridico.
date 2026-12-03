const crypto = require('crypto');
const mongoose = require('mongoose');

function calcularSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function encontrarDuplicado({ DocumentoExpediente, expedienteId, sha256, nombre = '' }) {
  if (!sha256) return null;
  const exact = await DocumentoExpediente.findOne({ expediente: expedienteId, sha256 }).select('_id nombre sha256 tamano createdAt').lean();
  return exact;
}

async function guardarGridFS({ buffer, nombre, metadata = {}, DocumentExpedienteId = null }) {
  if (!mongoose.connection.readyState || !mongoose.connection.db) {
    throw new Error('MongoDB no está disponible para almacenamiento GridFS');
  }
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'documentos_expedientes' });
  const sha256 = calcularSha256(buffer);
  return new Promise((resolve, reject) => {
    const upload = bucket.openUploadStream(nombre, {
      contentType: metadata.tipo || 'application/octet-stream',
      metadata: { ...metadata, sha256, documentoId: DocumentExpedienteId ? String(DocumentExpedienteId) : null },
    });
    upload.on('error', reject);
    upload.on('finish', () => resolve({ gridfsFileId: upload.id, sha256, storageType: 'GRIDFS' }));
    upload.end(buffer);
  });
}

async function leerGridFS(gridfsFileId) {
  if (!mongoose.connection.readyState || !mongoose.connection.db) throw new Error('MongoDB no disponible');
  if (!mongoose.Types.ObjectId.isValid(String(gridfsFileId))) throw new Error('ID GridFS inválido');
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'documentos_expedientes' });
  return new Promise((resolve, reject) => {
    const chunks = [];
    bucket.openDownloadStream(new mongoose.Types.ObjectId(String(gridfsFileId)))
      .on('error', reject)
      .on('data', (chunk) => chunks.push(chunk))
      .on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function eliminarGridFS(gridfsFileId) {
  if (!mongoose.connection.readyState || !mongoose.connection.db) return;
  if (!mongoose.Types.ObjectId.isValid(String(gridfsFileId))) return;
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'documentos_expedientes' });
  await bucket.delete(new mongoose.Types.ObjectId(String(gridfsFileId))).catch((error) => {
    if (error?.message !== 'File not found') throw error;
  });
}

module.exports = { calcularSha256, encontrarDuplicado, guardarGridFS, leerGridFS, eliminarGridFS };
