# Especificación: Cursed Episodes

"Cursed Episodes" es un nombre provisorio tomado del proyecto. El sitio puede tener varias series. El nombre del sitio (logo y pestaña del inicio) sale del `title` de la raíz del contenido o, si falta, del título de la primera serie; el de cada serie, de su `title`.

## Estructura

```
src/app/
  models/series.model.ts
  data/series.example.json      # ejemplo ficticio: solo tests y documentación
  firebase/firebase.config.ts   # firebaseConfig de la app web
  firebase/firebase-backend.ts  # lecturas y punto de entrada del SDK de Firebase (carga diferida)
  firebase/firestore-writes.ts  # escrituras del panel (transacciones); solo lo importa firebase-backend.ts
  services/auth.service.ts
  services/series.service.ts
  services/content-cache.ts     # caché del contenido en sessionStorage (10 minutos, por uid)
  services/access.service.ts    # si la cuenta es administradora (allowedUsers/{uid}.admin)
  services/admin.service.ts     # lecturas, escrituras, importación y exportación del panel
  services/admin-error.ts       # errores del panel y sus mensajes
  services/series-content.ts    # validación del contenido (y conversión del formato viejo)
  services/content-error.ts
  services/display.ts           # enlaces, textos, imágenes y scroll compartidos por las pantallas
  auth.guards.ts
  pages/login/
  pages/shell/                  # barra lateral (barra superior en el celular)
  pages/home/
  pages/series/                 # serie y temporada seleccionada
  pages/episode/
  pages/not-found/
  pages/admin/                  # panel: inicio, serie (nueva o existente) y editor de temporada
  components/series-card/
  components/episode-thumb/
  components/scroll-row/        # fila horizontal con flechas
  components/media-image/
  components/video-player/
public/images/
  series/
  seasons/
  episodes/
firestore.rules
```

## Datos

El contenido vive en Firestore, documento `content/series`, campo `data`: un texto con este JSON (ver `src/app/data/series.example.json`, ficticio):

```json
{
  "title": "Nombre del sitio",
  "series": [
    {
      "id": "mi-serie",
      "title": "Serie",
      "subtitle": "Web serie animada",
      "synopsis": "",
      "image": "images/series/mi-serie.webp",
      "backdrop": "images/series/mi-serie-fondo.webp",
      "seasons": [
        {
          "number": 2,
          "title": "",
          "image": "images/seasons/s02.webp",
          "episodes": [
            { "number": 16, "title": "", "driveLink": "", "image": "images/episodes/s02e16.webp" }
          ]
        }
      ]
    }
  ]
}
```

- `title` (raíz) es opcional: nombre del sitio, para el logo y la pestaña del inicio. Si falta o está vacío, se usa el `title` de la primera serie de la lista.
- `series[]`: lista con al menos una serie, en el orden en que se muestran.
  - `id` (obligatorio, sin repetir): identifica la serie en la URL (`/series/mi-serie`). Solo minúsculas sin acentos, números y guiones simples (`mi-serie`, `serie-2`). Cambiarlo cambia las URLs de la serie.
  - `title` es obligatorio y es la única fuente del nombre de la serie. `subtitle`, `synopsis` e `image` son opcionales (texto vacío).
  - `image`: imagen de la tarjeta (16:9).
  - `backdrop` (opcional; el campo puede faltar): fondo grande del destacado del inicio y de la página de la serie. Si falta, se usa `image`; si tampoco hay, un degradado. A la inversa, la tarjeta usa `image` y, si falta, `backdrop`.
  - `seasons[]`: `number` (obligatorio, entero positivo, sin repetir dentro de la serie), `title` e `image` (opcionales) y `episodes` (lista; puede estar vacía). Una temporada sin episodios no se muestra; una serie sin episodios tampoco.
  - `seasons[].episodes[]`: `number` (obligatorio, entero positivo, sin repetir dentro de la temporada), `title`, `driveLink` e `image`. No hay campo `code`: el código sale de los números.
- `title` del episodio es opcional. `driveLink` es el enlace completo de Drive; vacío es válido.
- `image` y `backdrop` son una ruta relativa a `public/`, como `images/episodes/s02e16.webp`, una URL `https://` o texto vacío.
- Dos series pueden repetir números de temporada y de episodio.

### Formato viejo (una sola serie)

El formato anterior, `{ "series": { ... }, "seasons": [ ... ] }` (con `series` como objeto), se sigue aceptando: se valida con las mismas reglas y se convierte en una lista con una sola serie. Su `id` sale del título (`Mi Serie Ñandú` → `mi-serie-nandu`; `serie` si no queda nada), salvo que el objeto `series` tenga su propio `id`. Así, desplegar esta versión no rompe el sitio con el contenido actual.

Para pasar al formato nuevo (recomendado: el `id` deja de depender del título), poner el objeto `series` dentro de una lista, agregarle `id` y mover `seasons` adentro:

```json
{ "series": [ { "id": "mi-serie", "title": "…", "subtitle": "…", "synopsis": "…", "image": "…", "seasons": [ … ] } ] }
```

### Modelo nuevo: documentos separados

Detalle y panel de administración en `docs/ADMIN_SPEC.md`. La app lee este modelo y el panel (`/admin`) lo edita; mientras la colección esté vacía, el panel ofrece importar `content/series`.

```
settings/catalog                      title, updatedAt
series/{seriesId}                     title, subtitle, synopsis, image, backdrop,
                                      seasonCount, episodeCount, updatedAt
series/{seriesId}/seasons/{number}    number, title, image, episodes[], updatedAt
allowedUsers/{uid}                    enabled, admin
```

- `episodes[]`: `{ number, title, driveLink, image }`, como en el formato anterior.
- `seriesId`: mismo formato que el `id` de antes, hasta 64 caracteres. Es el id del documento y va en la URL.
- El id de una temporada es su número como texto (`"1"` a `"9999"`, sin ceros a la izquierda) y coincide con `number`.
- `subtitle` se mantiene (ADMIN_SPEC no lo listaba; se agregó para no perder lo que hoy se muestra). `settings/catalog` también lleva `updatedAt`, para el control de cambios del panel. `settings/catalog` puede no existir: el nombre del sitio sale entonces de la primera serie.
- `seasonCount` y `episodeCount` cuentan solo temporadas con episodios. Una serie con `episodeCount` 0 no se muestra fuera del panel.
- `updatedAt` es la hora del servidor (`serverTimestamp()`); el backend la entrega en milisegundos.
- Imágenes: vacías, `images/...` o `https://` (más estricto que en `content/series`).
- Límites: títulos y subtítulos 200 caracteres, sinopsis 2000, imágenes y `driveLink` 500, hasta 500 episodios por temporada, números hasta 9999. Son `DOC_LIMITS` en `series-content.ts` y los mismos de `firestore.rules`.
- `allowedUsers/{uid}`: el acceso depende solo de que exista. `admin` (booleano, `false` si falta) habilita el panel; `enabled` es informativo.
- Las series se ordenan por `id`.

Carga:

- Después del login: `settings/catalog` y la colección `series` (no las temporadas).
- Serie o episodio: antes de abrir la página, `seasonsGuard` (`canActivateChild` del contenedor) lee las temporadas de esa serie una sola vez y las guarda en memoria. Si fallan, se ve el error con "Reintentar"; al ir a otra página el error desaparece.
- Inicio: las temporadas de la serie destacada se leen en segundo plano para que "Ver ahora" abra su primer episodio; mientras tanto, lleva a la página de la serie.
- Respaldo: si la colección `series` está vacía, o no se puede leer (`permission-denied`, porque las reglas nuevas todavía no están desplegadas), se lee `content/series` como antes y todo funciona igual. Otros errores no activan el respaldo.
- Todo se valida al leer (`parseCatalog`, `parseSeasons`): un documento inválido muestra "El contenido tiene un formato inválido." y el detalle va a la consola.

### Nombres derivados

- Código del episodio: `S<temporada>E<episodio>`, con cada número completado a dos dígitos como mínimo (`S02E16`, `S100E123`).
- Nombre del episodio: `<título de su serie> - <código>`, por ejemplo `Serie - S02E16`.
- Nombre de la temporada: su `title` si tiene; si no, `Temporada <número>`.
- Nombre del sitio: el `title` de la raíz; si no, el de la primera serie.

## Modelo

```ts
export interface EpisodeEntry { number: number; title: string; driveLink: string; image: string; }
export interface SeasonEntry { number: number; title: string; image: string; episodes: EpisodeEntry[]; }
export interface SeriesEntry {
  id: string; title: string; subtitle: string; synopsis: string; image: string;
  backdrop?: string;
  seasons: SeasonEntry[];
}
export interface SeriesData { title?: string; series: SeriesEntry[]; }

export interface Episode {
  seriesId: string;
  seasonNumber: number;
  episodeNumber: number;
  code: string;          // "S02E16", derivado de los números
  name: string;          // "<título de la serie> - S02E16"
  title: string;
  driveLink: string;
  image: string;
}

export interface Season {
  seriesId: string;
  number: number;
  title: string;         // nombre ya resuelto
  image: string;
  episodes: Episode[];
}

// Lo que necesita el inicio: sin temporadas, solo sus cantidades.
export interface SeriesSummary {
  id: string; title: string; subtitle: string; synopsis: string; image: string;
  backdrop: string;      // vacío si el contenido no tiene
  seasonCount: number;   // temporadas con episodios
  episodeCount: number;
}
export interface Catalog { title: string; series: SeriesSummary[]; }

export interface Series extends SeriesSummary {
  seasons: Season[];     // solo las que tienen episodios
  firstEpisode: Episode; // menor temporada y, dentro de ella, menor número
  latestEpisode: Episode; // mayor temporada y, dentro de ella, mayor número
}

// Documentos de Firestore (modelo nuevo): CatalogDoc, SeriesDoc, SeasonDoc.
```

`SeriesService` es el único que maneja el contenido. Lo pide a `SERIES_SOURCE` (por defecto, `firebase-backend.ts`: `loadCatalog`, `loadSeasons` y `loadLegacy`) después del login, lo valida (`parseCatalog`, `parseSeasons` o `parseSeriesContent`), lo guarda en memoria (signals) y en la caché de sesión (ver "Caché del contenido"), y lo borra al cerrar sesión o perder la sesión. El contenido de `content/series` se convierte al mismo catálogo (`catalogFromContent`), así que las pantallas no saben de dónde vino. Expone `status` (`idle`, `loading`, `ready`, `error`), `error` (mensaje para el usuario), `siteTitle`, `seriesList` (las series con episodios, en el orden del catálogo), `loadSeasons(id)` (en segundo plano) y `ensureSeasons(id)` (para `seasonsGuard`, que muestra el error). `getSummary` devuelve una serie listada; `getSeries` y las demás búsquedas, solo cuando sus temporadas están cargadas. Arma códigos y nombres a partir de los números, descarta temporadas y series sin episodios, ordena temporadas y episodios numéricamente y busca series, temporadas y episodios. `invalidate()` (lo llama el panel después de cada escritura) borra la caché de sesión y hace que la próxima navegación vuelva a leer el catálogo, sin mostrar "Cargando…" (el contenido anterior sigue en pantalla mientras tanto), y olvida las temporadas leídas.

`parseSeriesContent` (en el código de la app, con tests) valida el contenido antes de usarlo: que `data` sea texto con JSON válido, campos y tipos de cada bloque, `id` de serie válido y sin repetir, números de temporada y de episodio enteros positivos, números de temporada sin repetir dentro de cada serie y de episodio sin repetir dentro de cada temporada (el fallo indica cuál, por ejemplo `series "mi-serie", season 2` o `series "mi-serie", S02E16`), `driveLink` vacío o válido y rutas de imagen (`image`, `backdrop`) vacías, relativas (sin `/` inicial) o `https://`. Convierte el formato viejo al nuevo. Si algo falla, el error lista todos los problemas (en la consola del navegador) y la página muestra un mensaje. Un test verifica que `series.example.json` sea válido.

## Rutas

| Ruta | Pantalla |
|---|---|
| `/login` | Inicio de sesión con correo y contraseña (sin registro) |
| `/` | Destacado de una serie y fila "Series" |
| `/series/:seriesId` | Página de la serie, con la temporada de menor número (la 1, si tiene episodios) seleccionada |
| `/series/:seriesId/seasons/:seasonNumber` | La misma página, con esa temporada seleccionada |
| `/series/:seriesId/seasons/:seasonNumber/episodes/:episodeNumber` | Reproductor del episodio, con su nombre, "Volver", "Anterior" y "Siguiente", y la lista de episodios de la serie debajo |
| `/admin` | Panel: nombre del sitio, lista de series, exportar e importar |
| `/admin/series/new` | Panel: nueva serie |
| `/admin/series/:id` | Panel: editar una serie y sus temporadas, borrar la serie |
| `**` | Página no encontrada (también para series, temporadas o episodios inexistentes), con botón "Volver" |

Todas las rutas salvo `/login` son hijas de `shell` y pasan por `authGuard` y `seasonsGuard` (temporadas de la serie de la URL), que corren en cada navegación. Las rutas de `/admin` pasan además por `adminGuard` y se cargan aparte (`loadChildren`); sin `admin == true`, `adminGuard` lleva al inicio. Usan `:id` (no `:seriesId`), así `seasonsGuard` no lee temporadas para ellas. Usar `withComponentInputBinding()` y carga diferida con `loadComponent`. Los enlaces se arman con `services/display.ts`.

La serie y la serie con temporada son **una sola ruta** (`seriesPageMatcher` en `app.routes.ts`): así, cambiar de temporada reutiliza la página y su fondo en lugar de crearla de nuevo.

### Navegación

- Todo ocurre en la misma ventana con el router de Angular, sin recargar. No usar `target="_blank"` ni `history.back()`.
- "Volver": del episodio a su temporada (`/series/<id>/seasons/<n>`, con esa temporada seleccionada) y de la página no encontrada al inicio. Desde la serie, el inicio está en la barra lateral ("Inicio") y en el logo.
- "Anterior" y "Siguiente" (en el reproductor) y las tarjetas de la lista de episodios cambian de episodio con el router: la página se reutiliza, el reproductor se crea de nuevo con el video nuevo y el scroll vuelve arriba.
- Elegir una temporada reemplaza la URL (`replaceUrl`) y no mueve el scroll (`scroll="manual"`).
- En los demás cambios de pantalla, el scroll vuelve arriba.

### Título de la pestaña

Se arma en tiempo de ejecución a partir del contenido:

- Inicio: `<nombre del sitio>`.
- Serie: `<título de la serie>`.
- Serie con temporada en la URL: `<nombre de la temporada> · <título de la serie>`.
- Episodio: `<título de la serie> - S02E16`.
- No encontrada: `Página no encontrada · <nombre del sitio>`.
- Inicio de sesión: `Iniciar sesión`.
- Panel: `Administrar`, `Nueva serie · Administrar` y `Editar serie · Administrar`.
- Si el contenido no se pudo cargar: `No se pudo cargar el contenido`.

`index.html` no contiene el nombre del sitio ni de las series.

## Acceso

- Firebase Authentication con correo y contraseña. No hay registro en la página: las cuentas se crean en la consola. En Authentication > Settings > User actions, desactivar "Enable create (sign-up)".
- `authGuard`: espera a conocer la sesión; sin sesión, lleva a `/login?redirect=<ruta>` (sin `redirect` si la ruta es `/`). Con sesión, carga el contenido (una sola vez) y deja pasar aunque falle, para mostrar el error.
- `guestGuard`: con sesión, `/login` lleva al inicio.
- `adminGuard`: deja pasar solo si `allowedUsers/{uid}.admin` es el booleano `true` (`AccessService`, que lee el documento propio una vez por sesión, no guarda el resultado si falla y lo borra al cerrar sesión). Las reglas exigen lo mismo para escribir: el guard solo oculta el panel.
- Después del login se abre `redirect` si es una ruta interna (`/...`, no `//...` ni `/login`); si no, `/`.
- Mientras se resuelve la sesión o se carga el contenido, `App` muestra "Cargando…".
- Al cerrar sesión (o si se pierde la sesión) se borra el contenido de memoria y se va a `/login`. Una carga que termina después de cerrar sesión se descarta.
- Firestore usa caché solo en memoria con recolección inmediata y la lectura se hace siempre del servidor (`getDocFromServer`, `getDocsFromServer`). El único lugar donde el contenido queda en el dispositivo es la caché de sesión de la app (abajo).

### Caché del contenido (`ContentCache`)

Para que recargar la página no vuelva a leer Firestore:

- Se guarda lo que entrega el backend (el catálogo, o `content/series` mientras se use el respaldo, y las temporadas de cada serie) en `sessionStorage`, con claves `ee.content.*`. Nunca en `localStorage` ni IndexedDB. `sessionStorage` es por pestaña y se borra al cerrarla.
- Cada entrada tiene el uid del usuario y la hora en que se guardó. Vence a los 10 minutos (`CONTENT_CACHE_TTL_MS`). Una entrada de otro usuario, vencida, de otra versión o ilegible se ignora y se borra.
- Se usa (y se llena) solo cuando Firebase Auth ya confirmó al usuario (`AuthService.user()` con ese uid); antes, se lee Firestore.
- Lo cacheado se valida con los mismos parsers que los datos de Firestore (`parseCatalog`, `parseSeasons`, `parseSeriesContent`). Si no es válido, se descarta y se lee Firestore. Solo se guarda lo que pasó la validación.
- Se borra: al cerrar sesión, al perder la sesión o cambiar de usuario, ante cualquier error `permission-denied` (contenido, panel o `allowedUsers`), cuando `allowedUsers/{uid}` ya no existe y después de cada escritura del panel (`invalidate()`).
- Si el almacenamiento no está disponible o está lleno, la app sigue funcionando con lo que tiene en memoria.
- El panel, la importación y la exportación no usan la caché: leen siempre de Firestore. El flag `admin` (`AccessService`) tampoco se cachea: se lee de nuevo en cada carga de la app.
- Errores al cargar, con botón "Reintentar": sin permiso ("Tu cuenta no tiene acceso al contenido."), documento inexistente ("No se encontró el contenido."), formato inválido ("El contenido tiene un formato inválido.") y otros ("No se pudo cargar el contenido. Revisá tu conexión e intentá de nuevo.").
- Errores del login: credenciales incorrectas, demasiados intentos, sin conexión y genérico. Campos vacíos se avisan sin llamar a Firebase.

### Reglas de Firestore (`firestore.rules`)

- `isAllowed()`: sesión iniciada y existe `allowedUsers/{uid}`. `isAdmin()`: además, `admin == true` (booleano).
- `settings/catalog`, `series/{seriesId}` y `series/{seriesId}/seasons/{number}`: lectura con `isAllowed()`; escritura solo con `isAdmin()` y datos válidos (campos permitidos, tipos, longitudes, formato del id, `number` igual al id, hasta 500 episodios, `updatedAt == request.time`, la serie de una temporada tiene que existir).
- `allowedUsers/{uid}`: solo `get` del propio documento; nadie lista ni escribe.
- `content/series` (temporal, hasta importar): lectura con `isAllowed()`; nadie escribe.
- Todo lo demás, denegado. Detalle en `docs/SECURITY.md` (S-04).
- `allowedUsers` y `admin` se editan solo desde la consola de Firebase.
- Tests con el emulador: `npm run test:rules` (necesita Java y la CLI de Firebase; el proyecto `demo-eternal-eclipse` no toca el real). `tests/rules/admin-writes.spec.ts` ejecuta las escrituras reales del panel (`firestore-writes.ts`) contra las reglas.

## Pantallas

### Inicio de sesión

- Panel centrado con "Iniciar sesión", campos Correo y Contraseña, el error si lo hay y el botón rojo "Ingresar" ("Ingresando…" y desactivado mientras espera).

### Contenedor (`shell`)

- Desde `lg`: barra lateral angosta y fija a la izquierda, con el logo arriba (nombre del sitio en Oswald, en mayúsculas, que lleva al inicio), "Inicio" debajo (y "Administrar", solo para administradores) y "Cerrar sesión" abajo de todo.
- En el celular: barra superior fija con el logo, "Inicio", "Administrar" (solo administradores) y "Cerrar sesión".
- "Administrar" marca la página actual igual que "Inicio", en `/admin` y sus subrutas.
- "Inicio" marca la página actual (`aria-current="page"`) con una barra roja (a la izquierda en la barra lateral, abajo en la barra superior), solo en `/`.
- El logo no se muestra si el contenido no se cargó.
- A la derecha (o debajo), la pantalla de la ruta o, si el contenido no se pudo cargar, el error con "Reintentar". El panel se muestra aunque el contenido público no se haya podido cargar (para poder corregirlo).

### Panel de administración (`pages/admin/`)

Solo para administradores. Lee siempre del servidor y no usa el contenido en memoria de `SeriesService` ni la caché de sesión; los documentos inválidos se muestran marcados para poder corregirlos.

- Inicio (`/admin`): nombre del sitio (`settings/catalog`, puede quedar vacío), lista de series por `id` con sus cantidades ("Inválida" si el documento no es válido, "No se muestra" si no tiene episodios), "Nueva serie" y "Exportar".
- Importar: solo con la colección `series` vacía. "Revisar importación" lee `content/series` (formato nuevo o viejo), lo valida con las reglas del modelo nuevo (más estrictas: por ejemplo, imágenes `images/...`) y muestra cuántas series, temporadas y episodios se copiarán, o los problemas. "Confirmar importación" escribe todo en una sola transacción, solo si la colección sigue vacía y si son hasta 500 documentos. `content/series` no se modifica.
- Exportar: descarga `catalogo-AAAA-MM-DD.json` en el formato de `content/series` (varias series), con todas las series y temporadas; con la colección vacía, exporta `content/series`. Ese archivo se puede pegar en `content/series` o volver a importar.
- Serie: `id` (solo al crear; no se puede cambiar), `title`, `subtitle`, `synopsis`, `image` y `backdrop`, con vista previa de las imágenes. Debajo, un editor por temporada (número fijo; título, imagen y episodios con número, título, enlace de Drive e imagen) y "Agregar temporada". Cada temporada se guarda por separado.
- Borrar una serie: borra la serie y todas sus temporadas; pide escribir el `id` para confirmar. Borrar una temporada o quitar un episodio pide confirmación.
- Todo se valida antes de escribir con las mismas funciones que la lectura (`validateCatalogDoc`, `validateSeriesDoc`, `validateSeasonDoc`), y los campos muestran el error.
- Cada escritura es una transacción con `updatedAt = serverTimestamp()`. Guardar o borrar una temporada actualiza `seasonCount` y `episodeCount` de la serie en la misma transacción. El `updatedAt` de la serie (y el de `settings/catalog` para el nombre del sitio) funciona como control de cambios: si cambió desde que se abrió la página, no se guarda, se avisa y se recargan los datos.
- Cambios sin guardar: al salir del panel por el router se pide confirmación, y el navegador avisa al cerrar o recargar la pestaña.
- Después de cada escritura, `SeriesService.invalidate()`: las páginas públicas muestran los cambios en la próxima navegación.

### Inicio

- Destacado grande con una serie: fondo (`backdrop`, si no `image`, si no degradado) con degradados desde la izquierda y desde abajo, subtítulo, título grande en mayúsculas, sinopsis (máximo 3 líneas) y el botón rojo "Ver ahora", que abre el primer episodio de esa serie (con el modelo nuevo, la página de la serie hasta que sus temporadas se cargan en segundo plano).
- Con varias series, el destacado es un carrusel (`aria-roledescription="carrusel"`) que empieza en la primera serie y no rota solo. Se cambia de serie con:
  - Flechas grandes a los dos lados, centradas en vertical, también en el celular: círculos oscuros semitransparentes de 48 px (56 px desde `sm`), rojos al pasar el cursor o con el foco. Se llaman "Serie anterior: <serie>" y "Serie siguiente: <serie>". El texto del destacado deja lugar a los costados para que las flechas no lo tapen.
  - Los puntos abajo a la derecha (botones con "Mostrar <serie>" y `aria-pressed`).
  - Las teclas ← y → mientras el foco está dentro del destacado (sin modificadores).
  - Un deslizamiento horizontal con el dedo o un lápiz (al menos 50 px y más horizontal que vertical): hacia la izquierda, la siguiente; hacia la derecha, la anterior. El scroll vertical y el zoom con dos dedos siguen funcionando; arrastrar con el mouse no cambia la serie.
- La lista es circular: después de la última serie viene la primera, y antes de la primera, la última.
- Con una sola serie no hay flechas, puntos, teclas ni deslizamiento.
- Debajo, la fila "Series": tarjetas horizontales 16:9 (imagen, título y cantidad de temporadas y episodios, de `seasonCount` y `episodeCount`) que llevan a `/series/<id>`, con flechas para desplazarla.
- Sin episodios en ninguna serie, se muestra el nombre del sitio y "Todavía no hay episodios.".

### Serie

- Fondo a pantalla completa (`backdrop`, si no `image`, si no degradado), oscurecido y fundido hacia el color de fondo.
- A la izquierda: subtítulo, título grande en Oswald condensado y en mayúsculas, cantidad de temporadas y episodios, sinopsis y el botón rojo tipo píldora "Ver primer episodio", que lleva al primer episodio de la serie (menor temporada y menor número).
- A la derecha: lista vertical de temporadas en orden ascendente (1, 2, 3…) de arriba abajo; en el celular, de izquierda a derecha. Sin temporada en la URL se selecciona la de menor número. La seleccionada va grande, en blanco y con una línea corta roja; las demás, más chicas y atenuadas. En el celular la lista es horizontal y se desplaza. Cada temporada es un enlace a `/series/<id>/seasons/<n>`.
- Abajo: el nombre de la temporada seleccionada, su cantidad de episodios y una fila de miniaturas 16:9 de sus episodios, ordenadas, con la etiqueta "EP n" y el título debajo si tiene. Al pasar el cursor o con el foco aparece un ícono de reproducir. Flechas redondas anterior y siguiente.
- No hay botón "Último episodio" ni carrusel de temporadas.

### Fila con flechas (`scroll-row`)

- Lista horizontal con nombre accesible que se desplaza con el dedo, el trackpad o las flechas redondas ("Anterior"/"Siguiente", con textos propios en cada fila).
- Las flechas solo aparecen si la fila no entra completa, se desactivan en los extremos y se ocultan en pantallas chicas (ahí se desplaza con el dedo). Cada clic mueve casi un ancho visible.
- La fila tiene relleno interno (compensado con márgenes negativos) para que una tarjeta elevada y agrandada, con su sombra, no quede recortada.
- Con `prefers-reduced-motion`, el desplazamiento no se anima.

### Episodio

- Primera pantalla, sin hacer scroll: arriba, el nombre del episodio (`Serie - S02E16`) y su título si tiene; al lado (debajo en el celular), "Volver", "Anterior" y "Siguiente". Debajo, el reproductor, lo más grande que entre en 16:9 en el resto de la pantalla (como mínimo 12rem de alto: en un celular apaisado, la pista "Más episodios" puede quedar abajo del borde).
- "Anterior" y "Siguiente" siguen el orden de la serie (temporada y número, de menor a mayor) y pasan de una temporada a la siguiente: del último episodio de la temporada 1 al primero de la 2. No pasan a otra serie. Su nombre accesible incluye el episodio de destino (`Siguiente: Serie - S01E02`). En el primer y el último episodio de la serie, el botón correspondiente queda desactivado (`aria-disabled`, sin `href`) pero sigue siendo el mismo elemento enfocable, para no perder el foco al avanzar con el teclado.
- Si la serie tiene más de un episodio, al pie de la primera pantalla hay una pista discreta "Más episodios" con una flecha hacia abajo (rebota levemente, salvo con `prefers-reduced-motion`). Al activarla, desplaza hasta la lista (sin animación con `prefers-reduced-motion`) y pone el foco en su título.
- Debajo de la primera pantalla, la sección "Episodios": la cantidad de episodios de la temporada mostrada, un selector de temporadas (botones con `aria-pressed`, de menor a mayor; solo si hay más de una) con la temporada del episodio seleccionada, y una grilla adaptable (2 columnas en el celular, hasta 5 en pantallas grandes) con las miniaturas de sus episodios: imagen, "EP n" y título. Elegir otra temporada cambia la grilla sin navegar; al abrir otro episodio, vuelve a seleccionarse su temporada.
- El episodio que se está viendo lleva borde rojo, la etiqueta "Viendo ahora" y `aria-current="page"`. Las miniaturas se elevan levemente al pasar el cursor, como las demás tarjetas.
- Con un solo episodio en la serie no hay lista ni pista.

## Reproductor

- Extraer el ID de `driveLink` con `/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)(?:[/?]|$)/`.
- `iframe` grande, ocupando el mayor espacio posible en 16:9, con `https://drive.google.com/file/d/<ID>/preview`, `allow="autoplay; fullscreen"`, `allowfullscreen` y `title` descriptivo.
- Usar `bypassSecurityTrustResourceUrl` solo con un ID extraído así, y solo en `video-player`.
- Si el enlace está vacío o es inválido, mostrar "Episodio no disponible".
- Mantener el reproductor aislado para poder cambiar de Drive a otro proveedor.
- La página del episodio crea un reproductor nuevo para cada episodio (en lugar de cambiar el `src` del mismo `iframe`, que agregaría una entrada al historial del navegador y haría que "Atrás" no salga del episodio).
- No agregar controles de reproducción propios: solo los del reproductor embebido.

## Imágenes

- `media-image` muestra una imagen opcional. Si la ruta está vacía o la imagen no carga, muestra un degradado oscuro con el número (de temporada o de episodio) en grande; las series muestran solo el degradado.
- Usar `loading="lazy"` salvo en los fondos grandes, `alt` vacío cuando el texto ya está al lado, y `object-fit: cover`.

## Diseño visual

Las referencias visuales son diseños de terceros y no se incluyen en este repositorio (`docs/*.png` está en `.gitignore`). Se toma solo la estética: no copiar sus imágenes, nombres, logos ni textos, ni ponerlas en `public/`.

No incluir buscador, notificaciones, perfil, lista de favoritos ("mi lista"), "me gusta", "seguir viendo", precios ni controles de reproducción falsos.

### Estética

Catálogo de streaming cinematográfico: fondo azul marino casi negro, paneles apenas más claros, títulos blancos, texto secundario gris, un único acento rojo, bordes redondeados e imágenes grandes con degradados oscuros.

### Paleta (`@theme` en `src/styles.css`)

| Token | Color | Uso |
|---|---|---|
| `--color-night` | `#0f1118` | Fondo base y degradados sobre las imágenes |
| `--color-deep` | `#171a23` | Paneles (barra lateral, login, errores) |
| `--color-line` | `rgb(255 255 255 / 0.1)` | Bordes |
| `--color-text` | `#e6e8ee` | Texto principal (los títulos van en blanco) |
| `--color-muted` | `#969cab` | Texto secundario |
| `--color-accent` | `#e03131` | Acento rojo: botón principal, página actual, temporada seleccionada, punto activo |
| `--color-accent-strong` | `#f03e3e` | Botón principal al pasar el cursor |

### Tipografía

Nunito (Google Fonts) para el texto, en 400, 600 y 800. Oswald (Google Fonts, 500 y 700, utilidad `font-display`) para el logo, los títulos grandes en mayúsculas, las temporadas y las etiquetas "EP n". Las dos fuentes se cargan desde Google Fonts, que la CSP ya permite.

### Elementos

- Fondo: color base liso.
- Paneles (`panel`): fondo `--color-deep`, borde `--color-line`, bordes redondeados (`rounded-2xl`).
- Botón principal (`btn btn-primary`): píldora roja con texto blanco. Botón secundario (`btn btn-secondary`: "Volver", "Anterior", "Siguiente"): relleno translúcido con borde. Un botón desactivado (`disabled`, o `aria-disabled="true"` en un enlace) se ve atenuado y no reacciona al cursor. Flechas (`btn btn-round`): redondas, oscuras, rojas al pasar el cursor.
- Foco visible: contorno blanco (se ve también sobre el rojo).
- Tarjetas y miniaturas: redondeadas, con imagen, degradado oscuro abajo y sombra. Al pasar el cursor o con el foco del teclado se elevan 6 px y crecen un 5 % (`translateY(-6px) scale(1.05)`, 200 ms), con una sombra más fuerte y un borde rojo suave, y quedan por encima de sus vecinas. Con `prefers-reduced-motion` no se mueven ni crecen: solo cambian el borde y la sombra.

### Requisitos

- Mobile first, adaptable y navegable con teclado, con buen contraste.
- Respetar `prefers-reduced-motion`: sin animaciones ni transiciones de movimiento.

## Firebase

- `firebase.json`: `firestore.rules` = `firestore.rules`; en Hosting, `public` = `dist/cursedEpisodes/browser` y rewrite de `**` a `/index.html`.
- El ID del proyecto de Firebase y el `firebaseConfig` los indica el usuario. No desplegar sin pedir confirmación.
- Sin contraseñas, tokens ni claves de servicio en el código.
- Cabeceras de seguridad en todas las rutas, incluida una CSP que solo permite el propio sitio, Firebase Authentication, Firestore, Drive (iframe) y Google Fonts. El build de producción no incrusta CSS crítico, porque eso agrega un script inline. Detalle y hallazgos en `docs/SECURITY.md`.
- Los workflows fijan las acciones por SHA y declaran permisos mínimos.
- Caché del navegador: Hosting elige las cabeceras por la ruta pedida, no por el archivo al que reescribe, así que `/`, `/series/...` y las demás rutas de la app también son `index.html`. Por eso `Cache-Control: no-cache` va en `**` (todas las respuestas, el navegador revalida el HTML en cada carga) y la regla siguiente pone `public, max-age=31536000, immutable` a `**/*.@(js|css|svg|woff2)` (archivos con hash en el nombre). Firebase no documenta cómo combina dos reglas que fijan la misma cabecera; se observa que gana la última, por eso la de los assets va después. El HTML queda en `no-cache` en cualquier caso, porque ninguna otra regla coincide con sus rutas. Lo verifica `hosting-config.spec.ts`.

## Tareas

- [x] Modelo, datos de ejemplo y servicio con tests
- [x] Rutas y páginas
- [x] Componentes y reproductor, con tests de la extracción del ID
- [x] Reemplazar el contenido inicial de `app.html` y actualizar `app.spec.ts`
- [x] En `index.html`: `lang="es"`
- [x] Configurar Firebase Hosting
- [x] Migrar `series.json` a la estructura `series` / `seasons`, con los episodios dentro de cada temporada y el código derivado de los números, con modelo, servicio y tests
- [x] Navegación en la misma ventana y título de la pestaña desde el contenido
- [x] Imagen opcional con degradado de respaldo
- [x] Login con Firebase Authentication, guard en las rutas y botón "Cerrar sesión"
- [x] Contenido leído de Firestore (`content/series`, campo `data`) después del login, validado, con carga y errores, y borrado al cerrar sesión
- [x] Reemplazar `series.json` por `series.example.json` ficticio, que la app no importa
- [x] `firestore.rules` y su entrada en `firebase.json`
- [x] Varias series: lista `series` con `id`, `title` opcional en la raíz para el logo y la pestaña del inicio, rutas `/series/:seriesId/...`, formato viejo aceptado
- [x] Diseño de catálogo de streaming: barra lateral, inicio con destacado y fila "Series", página de la serie con temporadas y fila de episodios, `backdrop` opcional, acento rojo (reemplaza el estilo de vidrio azul)
- [x] Reproductor: "Anterior" y "Siguiente" en el orden de la serie, reproductor del tamaño de la pantalla y lista de episodios con selector de temporadas debajo
- [x] Temporadas en orden ascendente con la de menor número seleccionada, flechas en el destacado del inicio y tarjetas que se elevan y crecen
- [x] Modelo nuevo en Firestore (`settings/catalog`, `series`, `seasons`), reglas con tests en el emulador y lectura con respaldo en `content/series` (`docs/ADMIN_SPEC.md`, PR 1)
- [x] Panel de administración, importar y exportar (`docs/ADMIN_SPEC.md`, PR 2)
- [ ] Importar `content/series` desde el panel en producción (con un respaldo exportado antes)
- [ ] Quitar `content/series` (reglas, respaldo y formato viejo) cuando el contenido esté importado
- [ ] Opcional: pasar `content/series` en Firestore al formato de varias series (ver "Formato viejo")
- [ ] Completar `firebase.config.ts` con el `firebaseConfig` del proyecto
- [ ] En la consola: crear usuarios, documentos `allowedUsers/{uid}` y `content/series`, y desactivar el registro

## Terminado cuando

- `npm test` y `npm run build` pasan (y `npm run test:rules`, si se cambian las reglas).
- Sin sesión, cualquier ruta lleva a `/login` y el contenido no se pide ni está en el bundle.
- Un usuario sin `allowedUsers/{uid}` ve "Tu cuenta no tiene acceso al contenido.".
- Al cerrar sesión se vuelve a `/login` y el contenido se borra de memoria y de `sessionStorage`.
- Recargar la página antes de 10 minutos no vuelve a leer el contenido de Firestore.
- Agregar en `content/series` una temporada nueva con un episodio la muestra en la lista de temporadas sin tocar archivos; una serie nueva con un episodio aparece en el inicio.
- Cambiar el `title` de una serie cambia su nombre en sus páginas y en la pestaña; cambiar el `title` de la raíz cambia el logo y la pestaña del inicio.
- El contenido en el formato viejo sigue funcionando.
- Una imagen faltante o rota muestra el degradado.
- Desde un episodio, "Volver" lleva a su serie con su temporada seleccionada.
- En el reproductor, "Siguiente" en el último episodio de una temporada abre el primero de la siguiente, sin recargar la página y con el scroll arriba; en el primer y el último episodio de la serie, "Anterior" o "Siguiente" está desactivado.
- "Ver primer episodio" y "Ver ahora" abren el primer episodio de la serie.
- En la página de una serie, las temporadas se leen 1, 2, 3… de arriba abajo (de izquierda a derecha en el celular) y, sin temporada en la URL, está seleccionada la 1.
- Con varias series, las flechas, las teclas ← y →, el deslizamiento y los puntos cambian la serie del destacado, en forma circular.
- Recargar la página de una serie, de una temporada o de un episodio funciona.
- Se ve bien en escritorio y en el celular, con 1 y con varias series.
