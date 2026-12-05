# Base de datos MongoDB — Conexión y preservación de datos

Documento operativo para conectar SysJurídico a la instancia MongoDB del
proyecto en Dokploy **sin afectar los datos existentes del estudio jurídico**.

---

## 1. Identificación de la instancia

| Dato | Valor |
| --- | --- |
| Servidor Dokploy (IP) | **`13.140.32.225`** |
| Usuario | `lingroup` |
| Contraseña | (definida en el panel de Dokploy y en `.env`, no se escribe en este documento) |
| Servicio interno (Dokploy) | `lin-group-lin-group-central-ktwwt2` |
| Puerto interno | `27017` (solo dentro de la red Docker) |
| Puerto publicado | `37017` (mapeado al 27017 interno en `13.140.32.225`) |
| Base de datos correcta | **`sysjuridico`** |
| Autenticación | `authSource=admin` |
| Conexión directa | `directConnection=true` (instancia única, no réplica) |

Estado de red comprobado desde un equipo externo:

| Destino | Resultado |
| --- | --- |
| `lin-group-lin-group-central-ktwwt2:27017` | No resuelve fuera de Docker (esperado) |
| `13.140.32.225:27017` | `ECONNREFUSED` → el puerto interno **no está publicado** |
| `13.140.32.225:37017` | **Abierto** → ruta pública correcta |

> **Advertencia crítica:** la cadena que entrega Dokploy suele venir como
> `.../?authSource=admin` **sin nombre de base**. Si se usa tal cual, Mongoose
> se conecta a la base `test` (vacía) y la aplicación muestra todo en cero:
> los datos no se borran, pero “desaparecen” de la vista. La cadena debe
> incluir `/sysjuridico` antes del `?`.

---

## 2. Cadenas de conexión

### Producción (red interna de Dokploy, recomendada)

```env
DATABASE_URL=mongodb://USUARIO:CLAVE@lin-group-lin-group-central-ktwwt2:27017/sysjuridico?authSource=admin&directConnection=true
```

Ventajas: el tráfico no sale a internet, no depende del puerto publicado y
sobrevive a cambios de IP pública.

### Desarrollo local (fuera de la red Docker)

```env
DATABASE_URL=mongodb://USUARIO:CLAVE@13.140.32.225:37017/sysjuridico?authSource=admin&directConnection=true
```

El host interno `lin-group-lin-group-central-ktwwt2` **solo resuelve dentro de
la red de contenedores** y el puerto `27017` no está publicado a internet:
desde una laptop hay que usar la IP del servidor Dokploy con el puerto
publicado `37017`.

En `.env` la cadena interna está activa (Ruta A) y la pública queda en
`DATABASE_URL_RESPALDO` (Ruta B). El servidor intenta primero la interna y, si
el host no resuelve o no responde, cae automáticamente a la de respaldo: así
producción usa la red privada y el equipo local sigue trabajando sin editar
nada. Si se usa el respaldo, el log lo advierte con `[DB] AVISO: se usó
DATABASE_URL_RESPALDO`.

### Cuadro resumen de rutas

| Entorno | Host | Puerto | Cadena |
| --- | --- | --- | --- |
| Contenedor de la app en Dokploy | `lin-group-lin-group-central-ktwwt2` | `27017` | Ruta A (interna) |
| Equipo de desarrollo / scripts locales | `13.140.32.225` | `37017` | Ruta B (publicada) |
| Cualquier otro host | — | — | No disponible: `27017` no está expuesto |

**Seguridad:** mantener `27017` sin publicar es lo correcto. Si en el futuro se
expone, limitar el origen por firewall y usar un usuario con permisos mínimos.
La ruta interna evita además que el tráfico de la base salga a internet.

En `.env` la cadena interna está activa y la pública queda comentada como
respaldo, para no editar credenciales cada vez que se alterna de entorno.

---

## 3. Inventario verificado de datos existentes

Estado real de la base `sysjuridico` al momento de la verificación (solo
lectura):

| Colección | Documentos | Módulo |
| --- | --- | --- |
| `users` | 2 | Usuarios y perfiles forenses |
| `clientes` | 14 | Cartera de clientes |
| `expedientes` | 25 | Cartera procesal |
| `movimientofinancieros` | 19 | Cuenta corriente / movimientos |
| `creditos` | 13 | SysCréditos |
| `eventoagendas` | 8 | Agenda judicial |
| `requisitos_tramites` | 19 | Requisitos y trámites |
| `documentos_expedientes` | 3 | Fojas y anexos |
| `sesiones_chat` | 39 | Techapyrã IA |
| `borradores_editor` | 6 | Editor judicial |
| `memoriaagentes` | 7 | Memoria de agentes |
| `aprendizajes_sistema` | 33 | Auto-aprendizaje |
| `base_legal` | 7.347 | Acervo OtelaxWisdom |
| `jurisprudencia` | 53 | Fallos y acordadas |
| `lexpy_fuentes_cache` | 38 | Caché de fuentes externas |
| `ubicacion_archivos` | 128 | Índice de documentos |
| `consumo_global_ia` | 2 | Control de tokens |
| **Total** | **7.756** | |

Los modelos de Mongoose ya declaran explícitamente estos nombres de colección
(`users`, `creditos`, `documentos_expedientes`, `requisitos_tramites`,
`base_legal`, etc.), por lo que al apuntar a `sysjuridico` la aplicación lee
exactamente esos datos, sin migraciones ni reimportaciones.

---

## 4. Verificación obligatoria

Antes de desplegar y después de cualquier cambio de credenciales o host:

```bash
npm run verificar:mongo
```

El script (`scripts/verificar-mongo.js`) es de **solo lectura**: lista bases,
colecciones y cantidades, y además:

- muestra el host sin credenciales (seguro para logs),
- avisa si la cadena no tiene base explícita,
- marca en rojo lógico las colecciones clave con datos,
- termina con código `2` si la base activa está vacía (señal de `DATABASE_URL`
  mal apuntada).

También acepta una cadena puntual sin tocar el `.env`:

```bash
npm run verificar:mongo -- "mongodb://usuario:clave@host:27017/sysjuridico?authSource=admin"
```

Comprobación rápida del servicio ya desplegado:

```bash
curl -s https://TU-DOMINIO/api/health
# {"success":true,...,"baseDeDatos":{"conectado":true,"nombreDB":"sysjuridico"}}
```

Si `nombreDB` devuelve `test`, la cadena está incompleta.

### Prueba de punta a punta (local, sin tocar datos)

```bash
npm run e2e:validacion
```

Arranca el servidor en un puerto aislado (4070), verifica `/api/health`, hace
login con el admin del `.env`, cuenta expedientes, clientes, agenda, créditos y
requisitos, muestra el dashboard y detiene el proceso. Es solo lectura.


---

## 5. Reglas para no perder datos

1. **Nunca cambiar el nombre de base en `DATABASE_URL`** a `test`, `admin` o una
   base nueva: la aplicación crearía colecciones vacías en paralelo.
2. **No ejecutar scripts de migración/carga masiva** sobre producción sin
   respaldo previo. En el repositorio existen scripts que escriben o
   reemplazan contenido:
   - `scripts/migrate-firestore-to-mongo.js` → usa `deleteMany` por `firestoreId`
     (borra y reinserta los documentos migrados de un mismo lote).
   - `scripts/seed-otelax-wisdom.js`, `scripts/ingest-otelaxwisdom-to-mongo.js`,
     `scripts/ingest-otelax-hybrid.js` → recargan el acervo normativo.
   - `server/services/otelaxIngestionService.js` → `deleteMany` **acotado a un
     documento** antes de reindexar sus fragmentos (no global).
3. **El seed de administrador es idempotente**: `server/server.js` y
   `scripts/seed-admin.js` solo crean el usuario si el email no existe. Es seguro
   reiniciar el servicio las veces necesarias.
4. **Respaldos**: antes de una recarga masiva del acervo, exportar con
   `mongodump` (o snapshot del volumen en Dokploy). Como mínimo respaldar
   `expedientes`, `clientes`, `movimientofinancieros`, `creditos`,
   `eventoagendas`, `users`, `documentos_expedientes`.
5. **No usar `db.dropDatabase()`** ni `docker compose down -v` sobre el volumen
   de MongoDB: eso sí elimina los datos de forma definitiva.
6. **La aplicación avisa sola** si la base activa es `test`, `admin`, `local` o
   `config`: `server/config/db.js` imprime
   `[DB] ERROR: base activa "test" no es una base de la aplicación` y explica
   cómo corregir la cadena. Es imposible apuntar a la base equivocada sin verlo
   en el log.
7. **`DATABASE_URL_RESPALDO` es solo para desarrollo local.** En Dokploy conviene
   definir únicamente `DATABASE_URL` (ruta interna): si se define el respaldo, un
   fallo de red interno haría que el tráfico de base saliera por internet.

---

## 6. Checklist de despliegue en Dokploy

1. En el servicio de la aplicación, cargar las variables de entorno:
   - `DATABASE_URL` con la cadena **interna** y la base `/sysjuridico`
     (`lin-group-lin-group-central-ktwwt2:27017`).
   - `JWT_SECRET`, `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`, claves de IA y
     `CORS_ORIGINS` según el dominio real.
   - No definir `DATABASE_URL_RESPALDO` en producción (solo para trabajo local).
2. Verificar que la aplicación y el servicio MongoDB estén **en el mismo
   proyecto/red** de Dokploy (si no, el host interno no resuelve).
3. Desplegar y revisar los logs de arranque; debe aparecer:
   ```
   [DB] Conectado a MongoDB -> "sysjuridico" (mongodb://<host>/sysjuridico)
   [SEED] Ya existe un usuario admin con el email ...  (o "creado" la primera vez)
   [SERVER] SysJuridico escuchando en http://0.0.0.0:4000
   ```
4. Consultar `/api/health` y confirmar `"nombreDB":"sysjuridico"`.
5. Iniciar sesión con el usuario existente y comprobar que la cartera muestra
   los expedientes y clientes (no una pantalla vacía).
6. Recién después de esto, si corresponde, ejecutar tareas de carga del acervo
   normativo (`npm run ingest:otelax-staging` con respaldo previo).

---

## 7. Solución de problemas

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `Encountered an error (ENOTFOUND)` con el host interno | La app no está en la red de Dokploy | Usar la IP pública o unir ambos servicios al mismo proyecto |
| La aplicación muestra todo en cero | Cadena sin `/sysjuridico` → base `test` | Agregar la base y reiniciar; los datos siguen en `sysjuridico` |
| `Authentication failed` | Usuario/clave incorrectos o `authSource` ausente | Verificar credenciales y `authSource=admin` |
| `connect ETIMEDOUT` / `ECONNREFUSED` desde local | Se está usando el puerto interno `27017` con la IP del servidor | Usar `13.140.32.225:37017` (puerto publicado) |
| `ENOTFOUND lin-group-...` desde local | Host interno de Docker | Usar la IP del servidor Dokploy con el puerto `37017` |
| Login responde “Credenciales inválidas” | El usuario existe en otra base (p. ej. `test`) | Corregir `DATABASE_URL`; no crear usuarios duplicados |
| Los expedientes cargan pero sin fojas | Archivos en GridFS/carpeta del volumen | Revisar el volumen de documentos y `documentos_expedientes` |

---

## 8. Resumen

- Servidor Dokploy: **`13.140.32.225`**.
- Servicio MongoDB: **`lin-group-lin-group-central-ktwwt2:27017`** (interno).
- Acceso externo: **`13.140.32.225:37017`** (el `27017` no está publicado).
- Base a usar: **`sysjuridico`** (7.756 documentos verificados).
- `.env` local ya apunta a la red interna con la base explícita; la pública
  queda como respaldo comentado.
- `npm run verificar:mongo` permite auditar en segundos, sin riesgo, que la
  aplicación ve los datos existentes.
