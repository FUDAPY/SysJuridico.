const { consultarEcosistemaJuridico } = require('./paraguayConnectorsService');

/**
 * Consulta únicamente el ecosistema paraguayo oficial conectado.
 * Los portales generales no verificados quedan fuera para evitar procedencia ambigua.
 */
async function buscarEnFuentesExternas(consulta) {
  try {
    const ecoOficial = await consultarEcosistemaJuridico(consulta);
    if (ecoOficial && ecoOficial.resultado) return ecoOficial;
  } catch (err) {
    console.warn('[LexPY] Ecosistema oficial PY advertencia:', err.message);
  }
  return null;
}

module.exports = { buscarEnFuentesExternas };

