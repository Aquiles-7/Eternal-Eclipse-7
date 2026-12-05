# Auditoría de seguridad

Fecha: 2026-12-05. Alcance: este repositorio (código, reglas de Firestore, configuración de Hosting, workflows de GitHub Actions, dependencias e historial de git) y el sitio publicado en Firebase Hosting. La consola de Firebase, Google Cloud y Google Drive no se revisaron desde acá: lo que depende de ellas está en [Revisión manual](#revisión-manual-en-las-consolas).

Severidades: **Alta**, **Media**, **Baja**, **Info**. Estados: **Corregido** (en este PR), **OK** (revisado, sin cambios), **Abierto** (requiere una decisión), **Verificar** (hay que comprobarlo en una consola), **Aceptado** (riesgo asumido, con motivo).

## Resumen

| ID | Hallazgo | Severidad | Estado |
|---|---|---|---|
| S-01 | Contenido de terceros en el historial público | Alta | Abierto (mitigado en parte) |
| S-02 | Videos de Drive accesibles con el enlace | Alta | Abierto |
| S-03 | Reglas de Firestore no desplegadas por el workflow | Alta | Verificar |
| S-04 | Reglas de Firestore (modelo nuevo, con tests en el emulador) | Info | OK |
| S-05 | Guard, cierre de sesión y datos del contenido | Info | OK |
| S-06 | La sesión persiste al cerrar el navegador | Baja | Abierto |
| S-07 | XSS: `bypassSecurityTrustResourceUrl` y URLs de Firestore | Info | OK |
| S-08 | Imágenes desde cualquier dominio `https://` | Baja | Aceptado |
| S-09 | Faltaban cabeceras de seguridad y CSP | Media | Corregido |
| S-10 | Script inline del CSS crítico | Baja | Corregido |
| S-11 | Auth cargaba el soporte de popup/redirect sin usarlo | Baja | Corregido |
| S-12 | Secretos en archivos e historial | Info | OK |
| S-13 | `.gitignore` sin patrones de credenciales | Baja | Corregido |
| S-14 | `npm audit`: 5 altas en `@grpc/grpc-js` | Baja | Aceptado |
| S-15 | Acciones de GitHub sin fijar y permisos implícitos | Media | Corregido |
| S-16 | Un push a `main` despliega a producción sin revisión | Media | Abierto |
| S-17 | Permisos de la cuenta de servicio de despliegue | Media | Verificar |
| S-18 | `actions/checkout@v4` corre sobre Node 20 (deprecado) | Info | Abierto |
| S-19 | Los administradores escriben el contenido desde el cliente | Media | Aceptado |
| S-20 | Contenido en `sessionStorage` durante 10 minutos | Baja | Aceptado |

## Hallazgos

### S-01. Contenido de terceros en el historial público (Alta, Abierto)

Un commit anterior contenía nombres, portadas y enlaces de Drive de terceros. Se reescribió `main` para que tenga un único commit limpio. GitHub todavía sirve el commit anterior si se pide por su identificador, aunque no esté en ninguna rama.

Acción: pedir a GitHub Support que purgue los commits huérfanos y las vistas en caché del repositorio, o borrar el repositorio y crearlo de nuevo. Borrar también la rama local de respaldo cuando ya no haga falta.

### S-02. Videos de Drive accesibles con el enlace (Alta, Abierto)

Los videos se comparten como "Cualquier persona con el enlace". El login protege la lista de episodios, pero no los videos: quien tenga un enlace los puede ver. Los enlaces que estuvieron publicados (S-01) siguen funcionando.

Acción: pasar a "Restringido" o volver a subir los videos que estuvieron publicados, para que cambien sus identificadores. Para restringir todos, se pueden compartir solo con las cuentas de Google de los usuarios autorizados, pero entonces cada usuario tiene que haber iniciado sesión en Google para ver el reproductor.

### S-03. Reglas de Firestore no desplegadas por el workflow (Alta, Verificar)

El workflow de `main` despliega solo Hosting. `firestore.rules` se despliega a mano (`firebase deploy --only firestore:rules`). Si la base se creó en "modo de prueba" y las reglas nunca se desplegaron, cualquiera puede leer y escribir.

Acción: desplegar las reglas y comprobar en la consola que las activas son las de este repositorio.

Las reglas del modelo nuevo (S-04) también se despliegan a mano. El orden no rompe el sitio: con las reglas viejas, la app no puede leer `series`, lo trata como colección vacía y lee `content/series`.

### S-04. Reglas de Firestore (Info, OK)

`isAllowed()`: sesión iniciada y existe `allowedUsers/{uid}`. `isAdmin()`: además, `admin` es el booleano `true` (si falta, o si es el texto `"true"`, no es administrador).

| Ruta | Leer | Escribir |
|---|---|---|
| `allowedUsers/{uid}` | solo `get` del propio documento | nadie (ni listar) |
| `settings/catalog` | `isAllowed()` | `isAdmin()` |
| `series/{seriesId}` | `isAllowed()` | `isAdmin()` |
| `series/{seriesId}/seasons/{number}` | `isAllowed()` | `isAdmin()` |
| `content/series` (temporal) | `isAllowed()` | nadie |
| resto | nadie | nadie |

Al crear o modificar, las reglas exigen exactamente los campos permitidos (`hasAll` y `hasOnly`), tipos, longitudes máximas (títulos 200, sinopsis 2000, imágenes 500), imágenes vacías, `images/...` o `https://`, contadores enteros de 0 a 100000, `seriesId` con el formato de la URL (máximo 64), id de temporada `"1"` a `"9999"` igual a `number`, a lo sumo 500 episodios, `updatedAt == request.time` y que la serie de una temporada exista (`existsAfter`, así se puede crear en el mismo lote). Los límites son los mismos que `DOC_LIMITS` en `series-content.ts`.

Las reglas no pueden revisar cada elemento de `episodes`: la app los valida al leer y el panel, antes de guardar. Un administrador podría guardar episodios inválidos con otra herramienta; la app los rechaza al leer y muestra "El contenido tiene un formato inválido.".

Probadas con el emulador (`npm run test:rules`, `tests/rules/firestore.rules.spec.ts`, 86 casos): sin sesión, fuera de `allowedUsers`, sin `admin`, con `admin: "true"`, administrador válido y datos inválidos. Se verificó que los tests fallan si se afloja `isAdmin()`, el `get` de `allowedUsers` o el límite de episodios.

### S-05. Guard, cierre de sesión y datos del contenido (Info, OK)

- `authGuard` protege todas las rutas salvo `/login` y se vuelve a ejecutar en cada navegación (`runGuardsAndResolvers: 'always'`).
- Sin sesión no se pide el contenido. El redirect después del login solo acepta rutas internas (no `//...`, `/\...` ni URLs absolutas).
- Al cerrar sesión, o si la sesión se pierde o cambia de usuario, `SeriesService.clear()` borra el contenido (en memoria y en `sessionStorage`) y se vuelve a `/login`. Una carga en curso que termina después se descarta. Si `signOut` falla, la sesión local igual se cierra.
- Firestore usa caché en memoria con recolección inmediata y lectura desde el servidor. El contenido queda en el dispositivo solo en la caché de sesión de la app (S-20).
- Los mensajes de error del login no distinguen si el correo existe.
- Límite: el contenido descargado se puede ver con las herramientas del navegador mientras la sesión está abierta. Es inevitable en una app web.

### S-06. La sesión persiste al cerrar el navegador (Baja, Abierto)

La sesión de Firebase se guarda en IndexedDB y dura hasta cerrar sesión. En un equipo compartido, otra persona podría entrar con esa sesión.

Opción: usar `browserSessionPersistence` (la sesión termina al cerrar la pestaña). Cambia la experiencia de uso, por eso queda a decisión.

### S-07. XSS (Info, OK)

- `bypassSecurityTrustResourceUrl` se usa solo en `video-player`, con un ID extraído por `^https://drive\.google\.com/file/d/([A-Za-z0-9_-]+)`. El ID no puede cambiar el dominio ni la ruta. Los casos maliciosos tienen tests.
- El contenido de Firestore se valida antes de usarse (`parseSeriesContent`): tipos y campos esperados, `driveLink` vacío o de Drive, e imágenes vacías, relativas o `https://` (sin `javascript:`, `data:` ni `http:`).
- Los textos se muestran con interpolación de Angular (escapados). No hay `innerHTML`, `eval` ni otros `bypassSecurityTrust*`.
- Además, la CSP (S-09) bloquea scripts inline y de otros dominios.

### S-08. Imágenes desde cualquier dominio `https://` (Baja, Aceptado)

El contenido permite imágenes con URL `https://` de cualquier dominio (`img-src 'self' https:`). Ese servidor ve la IP de quien mira la página. Solo usuarios autorizados pueden editar el contenido, desde la consola. Si se quiere cerrar, se puede limitar a imágenes en `public/images/` y quitar `https:` de la CSP.

### S-09. Cabeceras de seguridad y CSP (Media, Corregido)

Antes solo había `Cache-Control` y la HSTS que agrega Firebase. Ahora `firebase.json` envía en todas las rutas:

| Cabecera | Valor |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https:; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com; frame-src https://drive.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |

- `style-src 'unsafe-inline'` hace falta porque el build incrusta las `@font-face` de Google Fonts en un `<style>`. Los scripts no tienen `'unsafe-inline'` ni `'unsafe-eval'`.
- `src/app/security/hosting-config.spec.ts` falla si la CSP se afloja.
- Verificado: se sirvió el build con estas cabeceras y se abrió en Chrome headless. La ruta protegida lleva al login y no hubo violaciones de CSP. Un control con `script-src 'none'` sí registró la violación, así que la prueba las detecta.
- Falta verificar en la vista previa del PR: iniciar sesión, cargar el contenido y reproducir un video. Esas llamadas no se pudieron probar sin credenciales.
- Si se activa reCAPTCHA, App Check u otro proveedor de login, hay que ampliar la CSP.
- Caché: `no-cache` antes se aplicaba solo a `/index.html`, pero Hosting elige las cabeceras por la ruta pedida, así que `/` y las rutas de la app (reescritas a `index.html`) no lo recibían. Después de un despliegue, el navegador podía usar un `index.html` viejo que pide archivos con hash que ya no existen, y la página quedaba en blanco. Ahora `no-cache` va en todas las rutas y los assets con hash siguen con `public, max-age=31536000, immutable` (regla posterior). La CSP y las demás cabeceras no cambiaron. Verificar en la vista previa con `curl -I` sobre `/`, una ruta de la app y un `main-*.js` (el emulador de Hosting no aplica las cabeceras de `firebase.json`).

### S-10. Script inline del CSS crítico (Baja, Corregido)

La incrustación de CSS crítico de Angular agregaba un `<script>` inline para activar la hoja de estilos. Con `script-src 'self'` quedaba bloqueado y la página se veía sin estilos. Se desactivó (`inlineCritical: false` en `angular.json`). Las fuentes se siguen incrustando.

### S-11. Auth cargaba el soporte de popup/redirect (Baja, Corregido)

`getAuth()` incluye el soporte de popup y redirect, que puede cargar scripts de `apis.google.com` y un iframe del dominio de auth. El login con correo y contraseña no lo usa. Ahora se usa `initializeAuth` con la misma persistencia y sin ese soporte. El chunk de Firebase bajó unos 12 kB.

### S-12. Secretos (Info, OK)

No hay contraseñas, tokens, claves privadas ni cuentas de servicio en los archivos ni en el historial de `main`. `firebase.config.ts` tiene la configuración web de Firebase. Su `apiKey` identifica el proyecto, no es un secreto, pero conviene restringirla (ver la revisión manual). La cuenta de servicio de despliegue está en los secretos de GitHub Actions, no en el repositorio.

### S-13. `.gitignore` sin patrones de credenciales (Baja, Corregido)

Se agregaron `.env`, `.env.*` y patrones de archivos de cuentas de servicio.

### S-14. `npm audit`: 5 altas en `@grpc/grpc-js` (Baja, Aceptado)

Vienen de `@grpc/grpc-js` 1.9.x, dependencia de `@firebase/firestore` en su versión para Node. La quinta es la misma, por `@firebase/rules-unit-testing` (solo desarrollo, para los tests de reglas contra el emulador local). El build del navegador no la incluye (verificado en `dist/`), y los avisos afectan a servidores gRPC. `npm audit fix --force` bajaría `firebase` a una versión vieja, así que no se aplicó.

Opciones: esperar a que `firebase` actualice la dependencia, o agregar un `overrides` a una versión corregida (no está probado con el SDK).

### S-15. Acciones de GitHub sin fijar y permisos implícitos (Media, Corregido)

- `actions/checkout` y `FirebaseExtended/action-hosting-deploy` usaban tags que se pueden mover. El segundo recibe la cuenta de servicio de despliegue. Ahora están fijadas por SHA de commit, con el tag como comentario.
- El workflow de `main` no declaraba permisos. Ahora declara `contents: read`. El permiso por defecto del repositorio ya era de lectura; así no depende de esa configuración.
- `persist-credentials: false` en el checkout: el token no queda en `.git/config` mientras corren `npm ci` y los scripts de npm.
- El workflow de PR usa `pull_request` (no `pull_request_target`) y solo corre para ramas de este repositorio, así que los forks no acceden a los secretos. Sus permisos (`checks`, `pull-requests`) son los que necesita para comentar la vista previa.

### S-16. Un push a `main` despliega a producción sin revisión (Media, Abierto)

Cualquiera con permiso de escritura puede publicar en producción con un push directo, incluso un force push.

Acción: en GitHub, proteger `main`: exigir PR, que pase el check del workflow de PR y bloquear force push.

### S-17. Permisos de la cuenta de servicio de despliegue (Media, Verificar)

La cuenta que crea `firebase init hosting:github` suele recibir más roles que los de Hosting, por ejemplo administración de Authentication.

Acción: en IAM, dejarle solo lo necesario para desplegar Hosting (Firebase Hosting Admin y los de lectura que pida la acción).

### S-18. `actions/checkout@v4` sobre Node 20 (Info, Abierto)

GitHub avisa que Node 20 está deprecado para acciones. Conviene actualizar a una versión mayor de `actions/checkout`, fijada por SHA, en un cambio aparte.

### S-19. Los administradores escriben el contenido desde el cliente (Media, Aceptado)

Con el modelo de `docs/ADMIN_SPEC.md`, un usuario con `admin: true` puede crear, modificar y borrar `settings/catalog`, `series` y sus temporadas desde el navegador. Si se roba la sesión o la contraseña de un administrador, se puede alterar o borrar el catálogo.

El panel (`/admin`) está implementado. Solo se ve con `admin == true` (`adminGuard`), pero eso es comodidad: lo que protege son las reglas. Las escrituras reales del panel (`src/app/firebase/firestore-writes.ts`) se prueban en el emulador contra `firestore.rules` (`tests/rules/admin-writes.spec.ts`): control de cambios, contadores, importación (rechazada si la colección no está vacía o si el contenido es inválido, sin escribir nada) y escrituras denegadas para quien no es administrador o tiene `admin: "true"`.

Mitigaciones: las reglas validan cada documento (S-04); `admin` solo se cambia desde la consola; nadie escribe `allowedUsers` ni `content/series` desde el cliente; pocos administradores, con contraseñas fuertes; exportar el catálogo ("Exportar" en el panel) antes de cambios grandes; borrar una serie pide escribir su `id`. La vista previa de cada pull request usa el mismo Firestore que producción: lo que se guarda desde ahí cambia el sitio real.

### S-20. Contenido en `sessionStorage` durante 10 minutos (Baja, Aceptado)

Para que recargar la página no vuelva a leer Firestore, `ContentCache` guarda el contenido (títulos, imágenes y enlaces de Drive) en `sessionStorage` hasta 10 minutos. Detalle en `docs/SPEC.md`, "Caché del contenido".

Riesgos:

- Cualquier script del sitio puede leer `sessionStorage`. Es el mismo contenido que ya está en memoria; la CSP (S-09) y la ausencia de HTML sin sanear (S-07) limitan el XSS.
- Algunos navegadores guardan `sessionStorage` en disco para restaurar pestañas. En un equipo compartido, otra persona podría ver el contenido hasta que venza o se cierre la pestaña.
- Si se quita el acceso a alguien que tiene la pestaña abierta, una recarga puede mostrar el contenido cacheado hasta 10 minutos. Lo acota `AccessService`, que lee `allowedUsers/{uid}` en cada carga de la app y borra la caché si ya no existe; la recarga siguiente lee Firestore y recibe "sin permiso". Para cortar el acceso de inmediato, además deshabilitar el usuario en Authentication.

Mitigaciones: solo `sessionStorage` (nunca `localStorage` ni IndexedDB), por pestaña; entradas atadas al uid, usadas solo después de que Firebase Auth confirma a ese usuario; vencen a los 10 minutos; se validan con los mismos parsers que los datos de Firestore; se borran al cerrar o perder la sesión, ante cualquier `permission-denied` y después de cada escritura del panel. El flag `admin` no se cachea, y el panel lee siempre de Firestore.

## Revisión manual en las consolas

Firebase Authentication:

- [ ] Settings > User actions: "Enable create (sign-up)" desactivado. Sin esto, cualquiera puede crearse una cuenta con la `apiKey`. No vería el contenido (S-04), pero podría usar el servicio.
- [ ] Settings > User actions: "Enable delete" desactivado, si los usuarios no deben borrar sus cuentas.
- [ ] Settings > Email enumeration protection: activada.
- [ ] Settings > Authorized domains: solo los dominios de Hosting (`*.web.app`, `*.firebaseapp.com`) y `localhost` si se usa para desarrollo. Quitar los que sobren.
- [ ] Settings > Password policy: longitud mínima razonable.
- [ ] Sign-in method: solo correo y contraseña habilitado.
- [ ] Users: cada usuario tiene su documento `allowedUsers/{uid}` y no hay usuarios de más.

Firestore:

- [ ] Reglas activas iguales a `firestore.rules` (S-03).
- [ ] Solo existen `allowedUsers/*`, `content/series` y, cuando se use el modelo nuevo, `settings/catalog` y `series/*` (con sus `seasons`).
- [ ] `admin` es el booleano `true` solo en las cuentas que deben administrar (no el texto `"true"`, que no sirve).

Google Cloud > APIs y servicios > Credenciales (API key del navegador):

- [ ] Restricción por sitios web (referrers HTTP): los dominios de Hosting y, si hace falta, `localhost`.
- [ ] Restricción de APIs: Identity Toolkit API, Token Service API y Cloud Firestore API.

App Check:

- [ ] Evaluar App Check con reCAPTCHA Enterprise para Firestore y Authentication. Dificulta el uso de la `apiKey` desde fuera del sitio, pero no reemplaza las reglas. Si se activa, ampliar la CSP (`script-src`, `frame-src` y `connect-src` para los dominios de reCAPTCHA) y probarlo en la vista previa antes de exigirlo.

Google Cloud > IAM:

- [ ] Roles de la cuenta de servicio de despliegue (S-17).

GitHub:

- [ ] Protección de `main` (S-16).
- [ ] Settings > Actions: permisos por defecto del token de solo lectura (hoy está así).
- [ ] Pedido de purga a GitHub Support (S-01).

Google Drive:

- [ ] Videos que estuvieron publicados restringidos o subidos de nuevo (S-02).
