function sameId(left, right) {
  return Boolean(left && right && String(left) === String(right));
}

function puedeAccederDocumento(usuario, documento) {
  if (!usuario || !documento) return false;
  if (documento.visibilidad === 'PUBLICO_ACERVO') return true;

  const usuarioId = usuario._id || usuario.id;
  const autorizado = (documento.usuariosAutorizados || []).some((id) => sameId(id, usuarioId));
  if (autorizado) return true;

  if (documento.visibilidad === 'PRIVADO_ESTUDIO') {
    return sameId(usuario.estudioId, documento.estudioId);
  }
  if (documento.visibilidad === 'PRIVADO_USUARIO') {
    return sameId(documento.usuarioPropietario, usuarioId);
  }
  return false;
}

module.exports = { puedeAccederDocumento };
