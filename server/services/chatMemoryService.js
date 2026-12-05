const fs = require('fs');
const path = require('path');

/**
 * Memoria conversacional persistente de Techapyrã IA por expediente.
 *
 * Guarda dos archivos Markdown por causa, dentro del volumen persistente del
 * servidor (nunca dentro de `public/`):
 *   .../estudio_<estudioId>/expediente_<expedienteId>/memoria_ia.md
 *   .../estudio_<estudioId>/expediente_<expedienteId>/chat_historial.md
 *
 * Este módulo es puro (fs + strings): no conoce Mongoose ni Express, de modo que
 * la sanitización de rutas y el armado del contexto de continuidad se puedan
 * probar de forma aislada con `tmpdir`.
 */

const NOMBRE_MEMORIA = 'memoria_ia.md';
const NOMBRE_HISTORIAL = 'chat_historial.md';
const LIMITE_MENSAJES_CONTEXTO = 8;
const TURNOS_PARA_RESUMEN_CONSOLIDADO = 5;
const MAX_LONGITUD_SEGMENTO = 64;
const SEGMENTO_SEGURO = /^[A-Za-z0-9_-]+$/;
const MARCA_INICIO_ULTIMO_PUNTO = '<!-- ULTIMO_PUNTO:INICIO -->';
const MARCA_FIN_ULTIMO_PUNTO = '<!-- ULTIMO_PUNTO:FIN -->';

/**
 * Directorio raíz de memoria. Se puede fijar con CHAT_MEMORY_DIR (tests y
 * despliegues alternativos); por defecto vive en el volumen persistente.
 */
function obtenerDirectorioBase() {
  const configurado = String(process.env.CHAT_MEMORY_DIR || '').trim();
  if (configurado) return path.resolve(configurado);
  if (fs.existsSync('/app/data')) return path.join('/app/data', 'expedientes_memoria');
  return path.resolve(process.cwd(), 'data', 'expedientes_memoria');
}

/**
 * Sanitiza un identificador para usarlo como nombre de carpeta.
 * Rechaza path traversal, separadores, bytes nulos y cadenas vacías.
 */
function sanitizarSegmento(valor, etiqueta = 'ID') {
  const texto = String(valor === undefined || valor === null ? '' : valor).trim();

  if (!texto) throw new Error(`${etiqueta} vacío: no se puede resolver la ruta de memoria.`);
  if (texto.length > MAX_LONGITUD_SEGMENTO) {
    throw new Error(`${etiqueta} excede ${MAX_LONGITUD_SEGMENTO} caracteres.`);
  }
  if (texto.includes('..') || texto.includes('/') || texto.includes('\\') || texto.includes('\0')) {
    throw new Error(`${etiqueta} contiene caracteres de ruta no permitidos.`);
  }
  if (!SEGMENTO_SEGURO.test(texto)) {
    throw new Error(`${etiqueta} solo admite letras, números, guion y guion bajo.`);
  }

  return texto;
}

/** Verifica que la ruta final permanezca dentro del directorio base permitido. */
function asegurarDentroDeBase(baseDir, destino) {
  const relativo = path.relative(baseDir, destino);
  if (!relativo || relativo.startsWith('..') || path.isAbsolute(relativo)) {
    throw new Error('Ruta de memoria fuera del directorio permitido.');
  }
  return destino;
}

/**
 * Resuelve las rutas absolutas y relativas de la memoria de un expediente.
 * Lanza si algún identificador es inválido (path traversal incluido).
 */
function resolverRutasMemoria({ estudioId, expedienteId, baseDir } = {}) {
  const base = path.resolve(baseDir || obtenerDirectorioBase());
  const estudio = sanitizarSegmento(estudioId, 'estudioId');
  const expediente = sanitizarSegmento(expedienteId, 'expedienteId');

  const carpetaEstudio = `estudio_${estudio}`;
  const carpetaExpediente = `expediente_${expediente}`;
  const directorio = path.join(base, carpetaEstudio, carpetaExpediente);
  asegurarDentroDeBase(base, directorio);

  return {
    baseDir: base,
    directorio,
    memoriaMd: path.join(directorio, NOMBRE_MEMORIA),
    historialMd: path.join(directorio, NOMBRE_HISTORIAL),
    rutaRelativaMemoria: path.join(carpetaEstudio, carpetaExpediente, NOMBRE_MEMORIA),
    rutaRelativaHistorial: path.join(carpetaEstudio, carpetaExpediente, NOMBRE_HISTORIAL),
  };
}

function leerArchivo(ruta) {
  try {
    if (!fs.existsSync(ruta)) return '';
    return fs.readFileSync(ruta, 'utf8');
  } catch (error) {
    console.warn('[ChatMemory] No se pudo leer el archivo de memoria:', error.message);
    return '';
  }
}

function leerMemoriaExpediente(opciones) {
  return leerArchivo(resolverRutasMemoria(opciones).memoriaMd);
}

function leerHistorialExpediente(opciones) {
  return leerArchivo(resolverRutasMemoria(opciones).historialMd);
}

function existeMemoriaExpediente(opciones) {
  return fs.existsSync(resolverRutasMemoria(opciones).memoriaMd);
}

function existeHistorialExpediente(opciones) {
  return fs.existsSync(resolverRutasMemoria(opciones).historialMd);
}

function escribirArchivo(ruta, contenido) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, contenido, 'utf8');
}

function fechaIso(fecha) {
  const valor = fecha ? new Date(fecha) : new Date();
  return Number.isNaN(valor.getTime()) ? new Date().toISOString() : valor.toISOString();
}

function formatearFechaHora(fecha) {
  const valor = fecha ? new Date(fecha) : new Date();
  const util = Number.isNaN(valor.getTime()) ? new Date() : valor;
  const pad = (n) => String(n).padStart(2, '0');
  return `${util.getFullYear()}-${pad(util.getMonth() + 1)}-${pad(util.getDate())} ${pad(util.getHours())}:${pad(util.getMinutes())}`;
}

/** Limpia un texto para frontmatter YAML de una línea. */
function unaLinea(texto, maximo = 300) {
  return String(texto === undefined || texto === null ? '' : texto)
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maximo);
}

/**
 * Genera el Markdown estructurado y vivo de la causa (`memoria_ia.md`).
 */
function construirResumenEstructurado({
  expediente = {},
  estudioId = '',
  numero = '',
  caratula = '',
  juzgado = '',
  fuero = '',
  cliente = '',
  hechos = '',
  estrategia = '',
  estadoProcesal = '',
  pendientes = '',
  ultimoPunto = '',
  totalTurnos = 0,
  fecha,
} = {}) {
  const actualizado = fechaIso(fecha);
  const caratulaFinal = caratula || expediente.caratula || 'Causa sin carátula';
  const numeroFinal = numero || expediente.numero || 'S/N';
  const juzgadoFinal = juzgado || expediente.juzgado || 'S/D';
  const fueroFinal = fuero || expediente.fuero || expediente.materia || 'S/D';

  return `---
expediente_id: "${unaLinea(expediente._id || expediente.expedienteId || '', 64)}"
estudio_id: "${unaLinea(estudioId, 64)}"
caratula: "${unaLinea(caratulaFinal)}"
numero: "${unaLinea(numeroFinal, 40)}"
juzgado: "${unaLinea(juzgadoFinal)}"
fuero: "${unaLinea(fueroFinal)}"
total_turnos: ${Number(totalTurnos) || 0}
actualizado: "${actualizado}"
---

# MEMORIA DEL CASO — Techapyrã IA

## 1. Carátula y datos procesales

- **Carátula:** ${unaLinea(caratulaFinal)}
- **Expediente N°:** ${unaLinea(numeroFinal, 40)}
- **Juzgado / Fuero:** ${unaLinea(juzgadoFinal)} · ${unaLinea(fueroFinal)}
- **Cliente:** ${unaLinea(cliente || expediente.cliente || 'S/D')}
- **Estado:** ${unaLinea(expediente.estado || 'activo', 40)}

## 2. Hechos clave

${hechos ? unaLinea(hechos, 4000) : '_Sin hechos consolidados todavía. Se completan a medida que avanza la conversación._'}

## 3. Estrategia y líneas de defensa

${estrategia ? unaLinea(estrategia, 4000) : '_Sin estrategia consolidada todavía._'}

## 4. Estado procesal actual

${estadoProcesal ? unaLinea(estadoProcesal, 2000) : '_Sin actuaciones procesales registradas en la memoria de la causa._'}

## 5. Pendientes y próximos pasos

${pendientes ? unaLinea(pendientes, 2000) : '_Sin pendientes registrados._'}

## 6. Último punto tratado

${MARCA_INICIO_ULTIMO_PUNTO}
${ultimoPunto ? unaLinea(ultimoPunto, 1200) : '_Aún no hay consultas registradas con Techapyrã IA._'}
${MARCA_FIN_ULTIMO_PUNTO}

_Actualizado: ${actualizado}_
`;
}

/**
 * Escribe (o refresca) `memoria_ia.md` para el expediente indicado.
 */
function guardarMemoriaExpediente({ estudioId, expedienteId, contenido, baseDir } = {}) {
  const rutas = resolverRutasMemoria({ estudioId, expedienteId, baseDir });
  escribirArchivo(rutas.memoriaMd, String(contenido || ''));
  return rutas;
}

/**
 * Reemplaza únicamente la sección "Último punto tratado" de `memoria_ia.md`.
 * Si el archivo no existe o no tiene marcas, agrega la sección al final.
 */
function actualizarUltimoPuntoTratado({ estudioId, expedienteId, ultimoPunto, baseDir, fecha } = {}) {
  const rutas = resolverRutasMemoria({ estudioId, expedienteId, baseDir });
  const contenidoActual = leerArchivo(rutas.memoriaMd);
  const punto = ultimoPunto ? unaLinea(ultimoPunto, 1200) : '_Sin consultas registradas._';
  const bloque = `${MARCA_INICIO_ULTIMO_PUNTO}\n${punto}\n${MARCA_FIN_ULTIMO_PUNTO}`;

  const inicio = contenidoActual.indexOf(MARCA_INICIO_ULTIMO_PUNTO);
  const fin = contenidoActual.indexOf(MARCA_FIN_ULTIMO_PUNTO);
  let nuevoContenido;

  if (inicio !== -1 && fin !== -1 && fin > inicio) {
    nuevoContenido =
      contenidoActual.slice(0, inicio) +
      bloque +
      contenidoActual.slice(fin + MARCA_FIN_ULTIMO_PUNTO.length);
  } else if (contenidoActual.trim()) {
    nuevoContenido = `${contenidoActual.trimEnd()}\n\n## 6. Último punto tratado\n\n${bloque}\n`;
  } else {
    nuevoContenido = construirResumenEstructurado({
      expediente: { _id: expedienteId },
      estudioId,
      ultimoPunto: punto,
      fecha,
    });
  }

  if (fecha) {
    const nuevoIso = fechaIso(fecha);
    nuevoContenido = nuevoContenido.replace(/^actualizado: ".*"$/m, `actualizado: "${nuevoIso}"`);
  }

  escribirArchivo(rutas.memoriaMd, nuevoContenido);
  return rutas;
}

/**
 * Agrega un turno (consulta + respuesta) al final de `chat_historial.md`.
 * Se escribe en una sola llamada para que el append sea atómico a nivel app.
 */
function anexarTurnoHistorial({
  estudioId,
  expedienteId,
  pregunta = '',
  respuesta = '',
  usuarioNombre = 'Abogado',
  fuenteRespuesta = '',
  fecha,
  baseDir,
} = {}) {
  const rutas = resolverRutasMemoria({ estudioId, expedienteId, baseDir });
  fs.mkdirSync(rutas.directorio, { recursive: true });

  const yaExiste = fs.existsSync(rutas.historialMd);
  const cabecera = yaExiste
    ? ''
    : '# Historial de consultas — Techapyrã IA\n\nTranscripción cronológica de la memoria conversacional del expediente.\n\n';
  const bloque =
    `\n## [${formatearFechaHora(fecha)}] ${unaLinea(usuarioNombre, 80)}\n\n` +
    `**Consulta:** ${unaLinea(pregunta, 4000)}\n\n` +
    `**Respuesta${fuenteRespuesta ? ` (fuente: ${unaLinea(fuenteRespuesta, 60)})` : ''}:**\n\n` +
    `${String(respuesta || '').trim()}\n\n---\n`;

  fs.appendFileSync(rutas.historialMd, `${cabecera}${bloque}`, 'utf8');
  return rutas;
}

/** Agrega una marca de corte al historial al iniciar una conversación nueva. */
function marcarNuevaSesionHistorial({ estudioId, expedienteId, usuarioNombre = 'Abogado', fecha, baseDir } = {}) {
  const rutas = resolverRutasMemoria({ estudioId, expedienteId, baseDir });
  if (!fs.existsSync(rutas.historialMd)) return rutas;
  fs.appendFileSync(
    rutas.historialMd,
    `\n## — Nueva sesión de chat (${formatearFechaHora(fecha)}) · ${unaLinea(usuarioNombre, 80)} —\n`,
    'utf8'
  );
  return rutas;
}

/** Vuelve la memoria a su estado mínimo (borrado explícito solicitado por el usuario). */
function reiniciarMemoriaExpediente({
  estudioId,
  expedienteId,
  expediente = {},
  baseDir,
  fecha,
} = {}) {
  const rutas = resolverRutasMemoria({ estudioId, expedienteId, baseDir });
  escribirArchivo(
    rutas.memoriaMd,
    construirResumenEstructurado({ expediente, estudioId, fecha, totalTurnos: 0 })
  );
  return rutas;
}

/**
 * Normaliza la ventana deslizante de mensajes usada para reanudar el chat.
 */
function normalizarMensajesRecientes(mensajes, limite = LIMITE_MENSAJES_CONTEXTO) {
  if (!Array.isArray(mensajes)) return [];
  const maximo = Number(limite) > 0 ? Number(limite) : LIMITE_MENSAJES_CONTEXTO;
  return mensajes
    .slice(-maximo)
    .map((mensaje) => ({
      rol: mensaje && mensaje.rol === 'usuario' ? 'usuario' : 'asistente',
      contenido: String((mensaje && mensaje.contenido) || '').trim(),
      fuenteRespuesta: (mensaje && mensaje.fuenteRespuesta) || '',
      fecha: mensaje && mensaje.fecha ? new Date(mensaje.fecha).toISOString() : null,
    }))
    .filter((mensaje) => mensaje.contenido);
}

/**
 * Construye el bloque de contexto que se inyecta en el prompt del sistema
 * para que Techapyrã IA retome la conversación sin repetir lo ya explicado.
 * Consume pocos tokens: memoria consolidada + últimos turnos recortados.
 */
function construirContextoContinuidad({
  memoriaMd = '',
  mensajes = [],
  caratula = '',
  limite = LIMITE_MENSAJES_CONTEXTO,
} = {}) {
  const memoria = String(memoriaMd || '').trim();
  const recientes = normalizarMensajesRecientes(mensajes, limite);
  if (!memoria && !recientes.length) return '';

  const partes = [
    '### MEMORIA CONVERSACIONAL DEL EXPEDIENTE (Capa 1 — Memoria Privada del Estudio)',
    'Esta es la continuación de una conversación previa sobre este expediente. Retoma desde el último punto tratado sin repetir explicaciones ya dadas ni volver a pedir datos que ya constan en la memoria.',
  ];

  if (caratula) partes.push(`Causa: ${unaLinea(caratula, 200)}`);
  if (memoria) {
    partes.push(`#### Resumen vivo del caso (memoria_ia.md)\n${memoria.slice(0, 4000)}`);
  }

  if (recientes.length) {
    const turnos = recientes
      .map((mensaje) => {
        const autor = mensaje.rol === 'usuario' ? 'ABOGADO' : 'TECHAPYRÃ IA';
        return `[${autor}] ${mensaje.contenido.slice(0, 900)}`;
      })
      .join('\n\n');
    partes.push(`#### Últimos turnos de la conversación (ventana deslizante)\n${turnos}`);
  }

  return partes.join('\n\n');
}

module.exports = {
  NOMBRE_MEMORIA,
  NOMBRE_HISTORIAL,
  LIMITE_MENSAJES_CONTEXTO,
  TURNOS_PARA_RESUMEN_CONSOLIDADO,
  MARCA_INICIO_ULTIMO_PUNTO,
  MARCA_FIN_ULTIMO_PUNTO,
  obtenerDirectorioBase,
  sanitizarSegmento,
  asegurarDentroDeBase,
  resolverRutasMemoria,
  leerMemoriaExpediente,
  leerHistorialExpediente,
  existeMemoriaExpediente,
  existeHistorialExpediente,
  construirResumenEstructurado,
  guardarMemoriaExpediente,
  actualizarUltimoPuntoTratado,
  anexarTurnoHistorial,
  marcarNuevaSesionHistorial,
  reiniciarMemoriaExpediente,
  normalizarMensajesRecientes,
  construirContextoContinuidad,
};
