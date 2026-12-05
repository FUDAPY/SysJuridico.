# ETAPA 10 — Modernización UX/UI 3.0, Accesibilidad y PWA

## Objetivo

Elevar la interfaz de SysJurídico a un estándar 3.0 (mobile-first, accesible y
tolerante a fallos de red) **sin alterar el flujo operativo ni la identidad
institucional blanca** que usan los estudios jurídicos en producción.

Principios aplicados:

1. **Sin regresiones funcionales:** todos los cambios son aditivos o corrigen
   defectos puntuales; la suite completa (`npm test`) sigue en verde.
2. **Tema claro institucional como predeterminado:** el modo oscuro es *opt-in*
   explícito, nunca automático por `prefers-color-scheme`.
3. **Compatibilidad CSP estricta:** nada de `onclick` inline ni `unsafe-inline`
   para JavaScript; toda interacción usa delegación de acciones de `api.js`.
4. **Progressive enhancement:** si el navegador no soporta PWA, voz o toasts,
   la aplicación degrada a un comportamiento equivalente sin romperse.

---

## 1. Sistema de diseño (design tokens)

`public/css/styles.css` incorpora una capa final “SysJurídico 3.0” con tokens
centralizados:

| Grupo | Tokens |
| --- | --- |
| Espaciado | `--space-1` … `--space-8` (4 px → 48 px) |
| Tipografía fluida | `--texto-xs` … `--texto-2xl` con `clamp()` |
| Capas | `--z-sticky`, `--z-drawer`, `--z-modal`, `--z-toast` |
| Interacción | `--touch-min: 44px`, `--foco-anillo`, `--trans-rapida/media/lenta` |

Ventajas: consistencia visual, menos valores mágicos en el HTML y ajuste
automático del tamaño de texto entre 320 px y 1440 px.

---

## 2. Modo oscuro opt-in

| Aspecto | Implementación |
| --- | --- |
| Activación | `document.documentElement[data-theme="dark"]` |
| Persistencia | `localStorage["sysjuridico_theme"]` |
| Alternancia | Botones `[data-tema-toggle]` en barra lateral y drawer móvil |
| API pública | `obtenerTemaActual()`, `aplicarTema()`, `alternarTema()`, `actualizarBotonesTema()` |
| Estado accesible | `aria-pressed` + `title` descriptivo en cada botón |
| Barra de estado móvil | `meta[name="theme-color"]` se sincroniza (`#FFFFFF` / `#0F1A2B`) |
| Anti-parpadeo | El tema guardado se aplica antes del primer pintado |

Además, se neutralizan los colores claros históricos escritos en atributos
`style="..."` mediante selectores `[data-theme="dark"] [style*="..."]`, de modo
que el tema oscuro cubre tarjetas, badges y tablas sin reescribir cada página.

---

## 3. Accesibilidad

- **Enlace “Saltar al contenido principal”** inyectado automáticamente en
  todas las páginas; aparece solo al enfocar con teclado y apunta al contenedor
  `.contenido` (con `tabindex="-1"` para transferir el foco).
- **Foco visible global** mediante `:focus-visible` con anillo de 3 px, sin
  afectar el clic con mouse.
- **Objetivos táctiles** de al menos 44 px en controles móviles (`--touch-min`).
- **Regiones anunciadas:** los toasts usan `role="status"` / `aria-live="polite"`
  y `role="alert"` cuando la notificación es un error.
- Botones de acción con `aria-label` cuando el contenido es solo un ícono.

---

## 4. Notificaciones no bloqueantes (toasts)

`api.js` expone:

```js
mostrarToast(mensaje, { tipo: 'info'|'exito'|'aviso'|'error', duracion });
cerrarToast(elemento);
```

- Contenedor único `#regionToasts` creado bajo demanda.
- Cierre automático (4,2 s por defecto) y manual mediante botón `×`.
- `inferirTipoToast()` deduce la severidad cuando el llamador no la indica,
  para que los mensajes heredados se vean correctos sin reescribirlos.
- **Se migraron 77 llamadas `alert()`** de `editor.js`, `expedientes.js`,
  `lexpy.js`, `liquidacion.js`, `otelaxwisdom.js`, `requisitos.js`,
  `usuarios.js`, `dashboard.js`, `creditos.js`, `clientes.js`, `archivos.js` y
  `agenda.js`.

Se conservan únicamente los `confirm()` de operaciones destructivas y dos
`prompt()` de selección rápida, que requieren una decisión explícita del
usuario (candidatos a un modal propio en la próxima etapa).


---

## 5. PWA endurecida

| Archivo | Cambio |
| --- | --- |
| `public/manifest.json` | `id`, `scope`, `start_url`, `lang`/`dir`, `display_override`, `categories`, iconos `any`/`maskable` y 3 accesos directos (Expedientes, Agenda, Techapyrã IA) |
| `public/sw.js` | Shell `sysjuridico-shell-v3`, precache de `offline.html`, fallback de navegación en cascada y mensaje `SKIP_WAITING` |
| `public/offline.html` | Pantalla de contingencia sin dependencias, con acciones de reintento |
| `public/js/api.js` | Registro del SW con aviso de nueva versión y activación inmediata |

Flujo offline:

1. Red primero para HTML y JS (nunca se sirve código viejo con la red activa).
2. Si falla la red: se intenta la copia en caché del recurso solicitado.
3. Si no existe y es navegación: `offline.html` y, en su defecto, el shell.

---

## 6. Correcciones de seguridad y de lógica

- **XSS reflejado/almacenado:** se escaparon con `escapeHtml()` las carátulas,
  conceptos, clientes, juzgados, números de expediente, permisos y datos de
  tickets impresos en `dashboard.js`, `expedientes.js`, `creditos.js`,
  `clientes.js` y `archivos.js`. `escapeHtml()` ahora cubre también `'`.
- **Comillas y entidades:** el escape de apóstrofes evita romper atributos
  `title` y `data-action-args`.
- **Calendario judicial:** la grilla filtraba eventos solo por número de día,
  mostrando audiencias de otros meses con el mismo día. Ahora compara
  `año`, `mes` y `día`.
- **Encabezado de seguridad:** se mantiene la CSP con hashes por página; los
  cambios de UI no agregan scripts inline ni handlers inline.

---

## 7. Validación

```
npm test
# tests 107
# pass 107
# fail 0
```

Ajustes de pruebas derivados de los nuevos artefactos (documentados e
intencionales):

- `t8-content-security-policy.test.js` (T8.4): 13 → 14 páginas HTML por la
  incorporación de `offline.html`.
- `t11-production-chat-fixes.test.js` (T11.1 y T11.4): 13 → 14 páginas y
  `CACHE_NAME` `sysjuridico-shell-v2` → `sysjuridico-shell-v3`.

---

## 8. Despliegue

1. Publicar la nueva carpeta `public/` completa (incluye `offline.html`).
2. Tras el despliegue, el SW detecta la versión nueva y avisa por toast; el
   usuario recarga una vez y queda en `sysjuridico-shell-v3`.
3. No hay migraciones de base de datos ni cambios de contrato de API.
4. Si se requiere invalidación inmediata en todos los clientes, reiniciar el
   servicio y verificar `CACHE_NAME` en `public/sw.js`.

---

## 9. Limitaciones conocidas

- `confirm()` y `prompt()` nativos permanecen en operaciones destructivas y en
  dos selectores rápidos; unificarlos en un modal accesible es trabajo de la
  próxima etapa.
- El modo oscuro no reinterpreta imágenes/logos rasterizados de marca.
- El Service Worker se registra en todos los entornos; en desarrollo conviene
  desregistrarlo desde DevTools para evitar caché del shell.
