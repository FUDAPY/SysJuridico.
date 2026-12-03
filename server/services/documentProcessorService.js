const { PDFParse } = require('pdf-parse');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { generarRespuestaIA } = require('./aiProviderService');
const { extraerNormasDeTexto } = require('./agentMemoryService');

/**
 * Servicio de Ingesta & Lectura Multimodal de Documentos
 * Procesa PDFs, escaneados, resoluciones y escritos judiciales adjuntos a un expediente.
 */

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function validarFirmaArchivo(buffer, nombre = '', tipo = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return { valido: false, razon: 'Archivo vacío o inválido' };
  const lower = String(nombre).toLowerCase();
  const mime = String(tipo).toLowerCase();
  const tail = buffer.subarray(Math.max(0, buffer.length - 1024)).toString('latin1');
  const signatures = {
    pdf: buffer.subarray(0, 5).toString('ascii') === '%PDF-' && /%%EOF/.test(tail),
    png: buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && buffer.subarray(Math.max(0, buffer.length - 12)).includes(Buffer.from([73,69,78,68,174,66,96,130])),
    jpg: buffer[0] === 0xff && buffer[1] === 0xd8 && buffer.subarray(Math.max(0, buffer.length - 2)).equals(Buffer.from([255,217])),
  };
  if (/\.pdf$/.test(lower) || mime.includes('pdf')) return signatures.pdf ? { valido: true } : { valido: false, razon: 'Firma PDF inválida' };
  if (/\.png$/.test(lower) || mime.includes('png')) return signatures.png ? { valido: true } : { valido: false, razon: 'Firma PNG inválida' };
  if (/\.jpe?g$/.test(lower) || mime.includes('jpeg') || mime.includes('jpg')) return signatures.jpg ? { valido: true } : { valido: false, razon: 'Firma JPG inválida' };
  if (/\.docx$/.test(lower) || mime.includes('officedocument.wordprocessingml')) {
    const zip = buffer.subarray(0, 4).equals(Buffer.from([80,75,3,4])) || buffer.subarray(0, 4).equals(Buffer.from([80,75,5,6])) || buffer.subarray(0, 4).equals(Buffer.from([80,75,7,8]));
    return zip ? { valido: true } : { valido: false, razon: 'Contenido DOCX/ZIP inválido' };
  }
  if (/\.doc$/.test(lower) || mime.includes('msword')) {
    const ole = buffer.subarray(0, 8).equals(Buffer.from([208,207,17,224,161,177,26,225]));
    return ole ? { valido: true } : { valido: false, razon: 'Firma DOC OLE inválida' };
  }
  if (/\.txt$|\.html$/.test(lower) || mime.includes('text') || mime.includes('html')) {
    const controlRatio = Array.from(buffer.subarray(0, 4096)).filter((byte) => byte < 9 || (byte > 13 && byte < 32)).length / Math.min(buffer.length, 4096);
    return controlRatio < 0.05 ? { valido: true } : { valido: false, razon: 'Contenido texto/HTML inválido o binario' };
  }
  return { valido: false, razon: 'Tipo de archivo no permitido' };
}

function clasificarDocumento(texto, nombre = '') {
  const s = `${nombre || ''}\n${texto || ''}`.toLowerCase();
  if (/sentencia|acuerdo y sentencia|fallo/.test(s)) return 'SENTENCIA';
  if (/demanda|traslado|objeto:/.test(s)) return 'ESCRITO_JUDICIAL';
  if (/contrato|cláusula|clausula/.test(s)) return 'CONTRATO';
  if (/resolución|resolucion|provee|acuse/.test(s)) return 'RESOLUCION';
  if (/notificación|notificacion|cedula/.test(s)) return 'NOTIFICACION';
  if (/poder/.test(s)) return 'PODER';
  return 'OTRO';
}

function extraerMetadatosBasicos(texto) {
  const source = String(texto || '');
  const expediente = source.match(/(?:Expediente|Causa|Autos)\s*(?:N[°ºo.]*)?\s*[:#]?\s*([A-Z0-ZÁÉÍÓÚÑ0-9./-]+)/i)?.[1] || '';
  const fechas = Array.from(new Set(source.match(/\b(?:\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})\b/gi) || [])).slice(0, 20);
  const nombres = [];
  for (const m of source.matchAll(/(?:Sr\.?|Sra\.?|Dr\.?)\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]+){1,3}/g)) {
    nombres.push(m[0].replace(/\s+/g, ' ').trim());
  }
  return { numeroExpediente: expediente, fechas, nombres: [...new Set(nombres)].slice(0, 20) };
}

async function ocrImagenBuffer(buffer, nombre = 'imagen') {
  let worker = null;
  try {
    const sharp = require('sharp');
    const normalized = await sharp(buffer)
      .rotate()
      .grayscale()
      .normalize()
      .toBuffer();
    const { createWorker } = require('tesseract.js');
    worker = await createWorker('spa');
    const ret = await worker.recognize(normalized);
    const text = String(ret?.data?.text || '').replace(/\s+/g, ' ').trim();
    const confidence = Number(ret?.data?.confidence);
    return {
      texto: text,
      confianza: Number.isFinite(confidence) ? Math.round(confidence) : null,
      metodo: 'Tesseract.js local + Sharp rotación EXIF/preprocesamiento',
    };
  } catch (error) {
    return { texto: '', confianza: null, metodo: 'OCR local fallido', errorExtraccion: error.message };
  } finally {
    if (worker && typeof worker.terminate === 'function') await worker.terminate().catch(() => {});
  }
}

async function extraerTextoDeBuffer({ buffer, tipo = '', nombre = '' }) {
  if (!buffer || !Buffer.isBuffer(buffer)) {
    return { texto: '', esEscaneado: false, paginas: 1 };
  }

  const nombreLower = String(nombre || '').toLowerCase();
  const tipoLower = String(tipo || '').toLowerCase();
  const firma = validarFirmaArchivo(buffer, nombre, tipo);
  const bufferSha = sha256(buffer);
  if (!firma.valido) {
    return { texto: '', esEscaneado: false, paginas: 0, ilegible: true, errorExtraccion: firma.razon, metodoExtraccion: 'RECHAZADO', sha256: bufferSha };
  }

  // 1. Archivo PDF digital o escaneado
  if (tipoLower.includes('pdf') || nombreLower.endsWith('.pdf')) {
    let parser = null;
    try {
      parser = new PDFParse({ data: buffer });
      const data = await parser.getText();
      const paginasDetectadas = Array.isArray(data?.pages) ? data.pages : [];
      const paginas = Number(data?.total) || paginasDetectadas.length || 1;
      const textoLimpio = String(data?.text || '').replace(/\s+/g, ' ').trim();
      const paginasVacias = [];
      const trazabilidadPaginas = paginasDetectadas.map((page, index) => {
        const textoPagina = String(page?.text || '').replace(/\s+/g, ' ').trim();
        if (!textoPagina) paginasVacias.push(index + 1);
        return { page: index + 1, texto: textoPagina, confianza: textoPagina ? 100 : 0, metodo: 'pdf-parse text layer', vacia: !textoPagina, ilegible: false };
      });

      if (textoLimpio.length >= 20) {
        const metadatos = extraerMetadatosBasicos(textoLimpio);
        return {
          texto: textoLimpio,
          esEscaneado: paginasVacias.length > 0,
          paginas,
          paginasProcesadas: trazabilidadPaginas.length,
          paginasVacias,
          paginasIlegibles: [],
          trazabilidadPaginas,
          calidadOCR: trazabilidadPaginas.length ? 100 : null,
          metodoExtraccion: 'Capa de texto PDF (pdf-parse)',
          clasificacionDocumental: clasificarDocumento(textoLimpio, nombre),
          metadatosExtraidos: metadatos,
          sha256: sha256(buffer),
        };
      }

      // PDF sin texto: OCR local por páginas si poppler está disponible.
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sysjuridico-pdf-'));
      const pdfPath = path.join(tempDir, 'documento.pdf');
      fs.writeFileSync(pdfPath, buffer);
      const tempPrefix = path.join(tempDir, 'page');
      const candidates = ['/usr/bin/pdftoppm', '/usr/local/bin/pdftoppm'];
      const pdftoppm = candidates.find((candidate) => fs.existsSync(candidate));
      const ocrPages = [];
      const vacias = [];
      const ilegibles = [];

      if (pdftoppm) {
        try {
          execFileSync(pdftoppm, ['-jpeg', '-r', '150', pdfPath, tempPrefix], { timeout: 120000, stdio: 'ignore' });
          const images = fs.readdirSync(tempDir).filter((file) => /^page-.*\.jpg$/i.test(file)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          for (let i = 0; i < images.length; i += 1) {
            const imageBuffer = fs.readFileSync(path.join(tempDir, images[i]));
            const ocr = await ocrImagenBuffer(imageBuffer, `${nombre} página ${i + 1}`);
            const text = String(ocr.texto || '').trim();
            if (!text) vacias.push(i + 1);
            else if (text.length < 10 || (ocr.confianza !== null && ocr.confianza < 45)) ilegibles.push(i + 1);
            ocrPages.push({ page: i + 1, texto: text, confianza: ocr.confianza, metodo: ocr.metodo, vacia: !text, ilegible: text.length < 10 || (ocr.confianza !== null && ocr.confianza < 45) });
          }
        } catch (ocrError) {
          return { texto: '', esEscaneado: true, paginas, paginasProcesadas: 0, paginasVacias: [], paginasIlegibles: [], trazabilidadPaginas: [], calidadOCR: null, metodoExtraccion: 'OCR PDF no disponible', clasificacionDocumental: 'OTRO', metadatosExtraidos: {}, sha256: sha256(buffer), errorExtraccion: ocrError.message };
        } finally {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      }

      const text = ocrPages.map((page) => page.texto).filter(Boolean).join('\n\n');
      const confidenceValues = ocrPages.map((page) => page.confianza).filter((value) => value !== null);
      const quality = confidenceValues.length ? Math.round(confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length) : null;
      const metadatos = extraerMetadatosBasicos(text);
      return {
        texto: text,
        esEscaneado: true,
        paginas: ocrPages.length || paginas,
        paginasProcesadas: ocrPages.length,
        paginasVacias: vacias,
        paginasIlegibles: ilegibles,
        trazabilidadPaginas: ocrPages,
        calidadOCR: quality,
        metodoExtraccion: pdftoppm ? 'OCR local Tesseract por página' : 'PDF escaneado sin motor de conversión disponible',
        clasificacionDocumental: clasificarDocumento(text, nombre),
        metadatosExtraidos: metadatos,
        sha256: sha256(buffer),
      };
    } catch (err) {
      console.warn('[DocProcessor] Error extrayendo texto de PDF:', err.message);
      return { texto: '', esEscaneado: true, paginas: 1, paginasProcesadas: 0, paginasVacias: [], paginasIlegibles: [1], trazabilidadPaginas: [], calidadOCR: null, metodoExtraccion: 'PDF escaneado', clasificacionDocumental: 'OTRO', metadatosExtraidos: {}, sha256: sha256(buffer), errorExtraccion: err.message };
    } finally {
      if (parser && typeof parser.destroy === 'function') await parser.destroy().catch(() => {});
    }
  }

  // 2. Archivo Word / DOCX
  if (tipoLower.includes('word') || tipoLower.includes('docx') || nombreLower.endsWith('.docx') || nombreLower.endsWith('.doc')) {
    try {
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ buffer });
      const textoLimpio = (result.value || '').replace(/\s+/g, ' ').trim();
      return {
        texto: textoLimpio || `[Documento Word "${nombre}" sin contenido de texto legible]`,
        esEscaneado: false,
        paginas: 1,
        sha256: bufferSha,
      };
    } catch (err) {
      console.warn('[DocProcessor] Error extrayendo texto de Word:', err.message);
      return {
        texto: `[Documento Word "${nombre}" en formato heredado o dañado: conviértalo a .docx o .pdf para lectura completa]`,
        esEscaneado: false,
        paginas: 1,
        sha256: bufferSha,
        errorExtraccion: err.message,
      };
    }
  }

  // 3. Imágenes con OCR local Tesseract y normalización Sharp
  if (tipoLower.includes('image') || /\.(png|jpe?g|bmp|tiff?)$/i.test(nombreLower)) {
    const ocr = await ocrImagenBuffer(buffer, nombre);
    const text = String(ocr.texto || '').trim();
    const illegible = !text || text.length < 10 || (ocr.confianza !== null && ocr.confianza < 45);
    const metadatos = extraerMetadatosBasicos(text);
    return {
      texto: text,
      esEscaneado: true,
      paginas: 1,
      paginasProcesadas: 1,
      paginasVacias: text ? [] : [1],
      paginasIlegibles: illegible ? [1] : [],
      trazabilidadPaginas: [{ page: 1, texto: text, confianza: ocr.confianza, metodo: ocr.metodo, vacia: !text, ilegible }],
      calidadOCR: ocr.confianza,
      metodoExtraccion: ocr.metodo,
      clasificacionDocumental: clasificarDocumento(text, nombre),
      metadatosExtraidos: metadatos,
      sha256: sha256(buffer),
      errorExtraccion: ocr.errorExtraccion,
    };
  }

  // 4. Archivo HTML o Texto Plano
  if (tipoLower.includes('text') || tipoLower.includes('html') || nombreLower.endsWith('.html') || nombreLower.endsWith('.txt')) {
    const texto = buffer.toString('utf8').replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
    return { texto, esEscaneado: false, paginas: 1, sha256: bufferSha };
  }

  // Fallback genérico
  const fallbackTexto = buffer.toString('utf8').slice(0, 2000).replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ').trim();
  return { texto: fallbackTexto, esEscaneado: false, paginas: 1, sha256: bufferSha };
}

/**
 * Analiza el documento con DeepSeek para generar un resumen ejecutivo forense y entidades.
 */
async function analizarYResumirDocumento({
  texto,
  nombre,
  caratulaExpediente = '',
  usuarioId = null,
  rol = 'abogado',
}) {
  if (!texto || texto.trim().length < 30) {
    return {
      resumenIA: `Documento "${nombre}" adjunto a la causa.`,
      entidadesClave: [],
    };
  }

  const normas = extraerNormasDeTexto(texto);

  try {
    if (usuarioId) {
      const { verificarDisponibilidadTokens } = require('./tokenAccountingService');
      const disp = await verificarDisponibilidadTokens(usuarioId, 600, rol);
      if (!disp.permitido) {
        return {
          resumenIA: `Documento adjunto: ${nombre} (resumen IA omitido por límite de cuota).`,
          entidadesClave: normas.slice(0, 8),
        };
      }
    }

    const prompt =
      `Analiza el siguiente texto de un documento judicial paraguayo perteneciente a la causa: "${caratulaExpediente}".\n\n` +
      `NOMBRE DEL ARCHIVO: ${nombre}\n` +
      `TEXTO DEL DOCUMENTO (muestra):\n${texto.slice(0, 3500)}\n\n` +
      `Genera un resumen conciso en 2 oraciones indicando:\n` +
      `1) Qué tipo de escrito o resolución es.\n` +
      `2) Partes intervinientes, pretensión o decisión judicial principal.\n` +
      `Menciona montos o plazos si aparecen.`;

    const resumenIA = await generarRespuestaIA({
      prompt,
      contexto: null,
      system: 'Sos un analista jurídico forense paraguayo. Sé conciso y directo.',
      usuarioId,
      rol,
      origen: 'documento_resumen',
      tarea: 'ANALISIS_PROFUNDO',
    });

    const entidades = Array.from(new Set([...normas]));

    return {
      resumenIA: resumenIA || `Documento procesado: ${nombre}`,
      entidadesClave: entidades.slice(0, 8),
    };
  } catch (err) {
    console.warn('[DocProcessor] Error resumiendo documento:', err.message);
    return {
      resumenIA: `Documento adjunto: ${nombre}`,
      entidadesClave: normas,
    };
  }
}

/**
 * Obtiene el contexto consolidado de todos los documentos adjuntos a un expediente para el RAG.
 */
async function obtenerContextoDocumentosExpediente(expedienteId) {
  const mongoose = require('mongoose');
  if (!expedienteId || !mongoose.Types.ObjectId.isValid(expedienteId)) return null;

  const DocumentoExpediente = require('../models/DocumentoExpediente');
  const docs = await DocumentoExpediente.find({ expediente: expedienteId })
    .select('nombre tipo textoExtraido resumenIA entidadesClave createdAt sha256 clasificacionDocumental calidadOCR trazabilidadPaginas')
    .sort({ createdAt: -1 })
    .limit(6)
    .lean();

  if (!docs.length) return null;

  const bloques = docs.map((d) => {
    const resumen = d.resumenIA ? `Resumen IA: ${d.resumenIA}` : '';
    const extracto = d.textoExtraido ? `Fragmento clave: "${d.textoExtraido.slice(0, 500)}..."` : '(Documento escaneado / sin texto OCR)';
    const entidades = (d.entidadesClave || []).join(', ');
    const paginaRefs = (d.trazabilidadPaginas || []).slice(0, 20).map((p) => `p. ${p.page}${p.texto ? `: ${p.texto.slice(0, 180)}` : ' (sin texto legible)'}`).join(' | ');

    return `[DOCUMENTO DEL CASO: ${d.nombre}]${d.sha256 ? ` [SHA256:${d.sha256}]` : ''}\n` +
      (resumen ? `${resumen}\n` : '') +
      (entidades ? `Normas / Entidades: ${entidades}\n` : '') +
      (d.clasificacionDocumental ? `Clasificación: ${d.clasificacionDocumental}\n` : '') +
      (d.calidadOCR !== null && d.calidadOCR !== undefined ? `Calidad OCR: ${d.calidadOCR}%\n` : '') +
      (paginaRefs ? `Trazabilidad por página: ${paginaRefs}\n` : '') +
      `${extracto}`;
  });

  return `### DOCUMENTACIÓN OFICIAL ADJUNTA AL EXPEDIENTE:\n${bloques.join('\n---\n')}`;
}

module.exports = {
  sha256,
  validarFirmaArchivo,
  clasificarDocumento,
  extraerMetadatosBasicos,
  extraerTextoDeBuffer,
  analizarYResumirDocumento,
  obtenerContextoDocumentosExpediente,
};
