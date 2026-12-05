# Especificación: Cursed Episodes

"Cursed Episodes" es un nombre provisorio tomado del proyecto. El sitio puede tener varias series. El nombre del sitio (logo y pestaña del inicio) sale del `title` de la raíz del contenido o, si falta, del título de la primera serie; el de cada serie, de su `title`.

## Estructura

```
src/app/
  models/series.model.ts
  data/series.example.json      # ejemplo ficticio: solo tests y documentación
  firebase/firebase.config.ts   # firebaseConfig de la app web
  firebase/firebase-backend.ts  # único uso del SDK de Firebase (carga diferida)
  services/auth.service.ts
  services/series.service.ts
  services/series-content.ts    # validación del contenido
  services/content-error.ts
  services/display.ts           # enlaces y textos compartidos por las pantallas
  auth.guards.ts
  pages/login/
  pages/shell/
  pages/home/
  pages/series/
  pages/season/
  pages/episode/
  pages/not-found/
  components/series-card/
  components/series-hero/
  components/season-carousel/
  components/episode-card/
  components/media-image/
  components/video-player/
public/images/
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
      "image": "",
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
  - `seasons[]`: `number` (obligatorio, entero positivo, sin repetir dentro de la serie), `title` e `image` (opcionales) y `episodes` (lista; puede estar vacía). Una temporada sin episodios no se muestra; una serie sin episodios tampoco.
  - `seasons[].episodes[]`: `number` (obligatorio, entero positivo, sin repetir dentro de la temporada), `title`, `driveLink` e `image`. No hay campo `code`: el código sale de los números.
- `title` del episodio es opcional. `driveLink` es el enlace completo de Drive; vacío es válido.
- `image` (en series, temporadas y episodios) es una ruta relativa a `public/`, como `images/episodes/s02e16.webp`, una URL `https://` o texto vacío.
- Dos series pueden repetir números de temporada y de episodio.

### Migración desde el formato de una sola serie

El formato anterior (`{ "series": { ... }, "seasons": [ ... ] }`) ya no es válido; la página muestra "El contenido tiene un formato inválido." y la consola lo explica. Para migrarlo, poner el objeto `series` dentro de una lista, agregarle `id` y mover `seasons` adentro:

```json
{ "series": [ { "id": "mi-serie", "title": "…", "subtitle": "…", "synopsis": "…", "image": "…", "seasons": [ … ] } ] }
```

Hacerlo en Firestore antes de desplegar esta versión.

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

export interface Series {
  id: string; title: string; subtitle: string; synopsis: string; image: string;
  seasons: Season[];     // solo las que tienen episodios
  firstEpisode: Episode; // menor temporada y, dentro de ella, menor número
  latestEpisode: Episode; // mayor temporada y, dentro de ella, mayor número
}
```

`SeriesService` es el único que maneja el contenido. Lo pide a `SERIES_SOURCE` (por defecto, `firebase-backend.ts`) después del login, lo valida con `parseSeriesContent`, lo guarda solo en memoria (signals) y lo borra al cerrar sesión o perder la sesión. Expone `status` (`idle`, `loading`, `ready`, `error`), `error` (mensaje para el usuario), `siteTitle` y `seriesList` (las series con episodios, en el orden del contenido). Arma códigos y nombres a partir de los números, descarta temporadas y series sin episodios, ordena temporadas y episodios numéricamente y busca series, temporadas y episodios.

`parseSeriesContent` (en el código de la app, con tests) valida el contenido antes de usarlo: que `data` sea texto con JSON válido, campos y tipos de cada bloque, `id` de serie válido y sin repetir, números de temporada y de episodio enteros positivos, números de temporada sin repetir dentro de cada serie y de episodio sin repetir dentro de cada temporada (el fallo indica cuál, por ejemplo `series "mi-serie", season 2` o `series "mi-serie", S02E16`), `driveLink` vacío o válido y rutas de imagen vacías, relativas (sin `/` inicial) o `https://`. Si algo falla, el error lista todos los problemas (en la consola del navegador) y la página muestra un mensaje. Un test verifica que `series.example.json` sea válido.

## Rutas

| Ruta | Pantalla |
|---|---|
| `/login` | Inicio de sesión con correo y contraseña (sin registro) |
| `/` | Tarjetas de las series |
| `/series/:seriesId` | Destacado de la serie con "Ver primer episodio" y carrusel de temporadas, con botón "Volver" |
| `/series/:seriesId/seasons/:seasonNumber` | Episodios de la temporada, con botón "Volver" |
| `/series/:seriesId/seasons/:seasonNumber/episodes/:episodeNumber` | Reproductor del episodio, con su nombre y botón "Volver" |
| `**` | Página no encontrada (también para series, temporadas o episodios inexistentes), con botón "Volver" |

Todas las rutas salvo `/login` son hijas de `shell` y pasan por `authGuard`, que corre en cada navegación. Usar `withComponentInputBinding()` y carga diferida con `loadComponent`. Los enlaces se arman con `services/display.ts`.

### Navegación

- Todo ocurre en la misma ventana con el router de Angular, sin recargar. No usar `target="_blank"` ni `history.back()`.
- "Volver": del episodio a su temporada, de la temporada a su serie, de la serie al inicio (`/`) y de la página no encontrada al inicio.
- El logo lleva al inicio desde cualquier pantalla.
- Al cambiar de pantalla, el scroll vuelve arriba.

### Título de la pestaña

Se arma en tiempo de ejecución a partir del contenido:

- Inicio: `<nombre del sitio>`.
- Serie: `<título de la serie>`.
- Temporada: `<nombre de la temporada> · <título de la serie>`.
- Episodio: `<título de la serie> - S02E16`.
- No encontrada: `Página no encontrada · <nombre del sitio>`.
- Inicio de sesión: `Iniciar sesión`.
- Si el contenido no se pudo cargar: `No se pudo cargar el contenido`.

`index.html` no contiene el nombre del sitio ni de las series.

## Acceso

- Firebase Authentication con correo y contraseña. No hay registro en la página: las cuentas se crean en la consola. En Authentication > Settings > User actions, desactivar "Enable create (sign-up)".
- `authGuard`: espera a conocer la sesión; sin sesión, lleva a `/login?redirect=<ruta>` (sin `redirect` si la ruta es `/`). Con sesión, carga el contenido (una sola vez) y deja pasar aunque falle, para mostrar el error.
- `guestGuard`: con sesión, `/login` lleva al inicio.
- Después del login se abre `redirect` si es una ruta interna (`/...`, no `//...` ni `/login`); si no, `/`.
- Mientras se resuelve la sesión o se carga el contenido, `App` muestra "Cargando…".
- Al cerrar sesión (o si se pierde la sesión) se borra el contenido de memoria y se va a `/login`. Una carga que termina después de cerrar sesión se descarta.
- Firestore usa caché solo en memoria con recolección inmediata y la lectura se hace siempre del servidor (`getDocFromServer`): el contenido no queda guardado en el dispositivo.
- Errores al cargar, con botón "Reintentar": sin permiso ("Tu cuenta no tiene acceso al contenido."), documento inexistente ("No se encontró el contenido."), formato inválido ("El contenido tiene un formato inválido.") y otros ("No se pudo cargar el contenido. Revisá tu conexión e intentá de nuevo.").
- Errores del login: credenciales incorrectas, demasiados intentos, sin conexión y genérico. Campos vacíos se avisan sin llamar a Firebase.

### Reglas de Firestore (`firestore.rules`)

- `content/series`: lectura solo si `request.auth != null` y existe `allowedUsers/{uid}`. Sin escritura desde el cliente.
- Todo lo demás, incluido `allowedUsers`, denegado.
- El contenido y `allowedUsers` se editan desde la consola de Firebase.

## Pantallas

### Inicio de sesión

- Panel de vidrio centrado con "Iniciar sesión", campos Correo y Contraseña, el error si lo hay y el botón "Ingresar" ("Ingresando…" y desactivado mientras espera).

### Contenedor (`shell`)

- Arriba a la izquierda, el logo: el nombre del sitio en Oswald, en mayúsculas, que lleva al inicio. No se muestra si el contenido no se cargó.
- Arriba a la derecha, botón "Cerrar sesión" en todas las pantallas con sesión.
- Debajo, la pantalla de la ruta o, si el contenido no se pudo cargar, el error con "Reintentar".

### Inicio

- Título "Series" y una grilla de tarjetas (proporción 16:9), una por serie con episodios, en el orden del contenido. Cada tarjeta tiene imagen (la de la serie; si no tiene, la de su primer episodio; si no, degradado), subtítulo, título y la cantidad de temporadas y episodios, y lleva a `/series/<id>`.
- Sin episodios en ninguna serie, se muestra el nombre del sitio y "Todavía no hay episodios." en lugar de la grilla.

### Serie

- Botón "Volver" al inicio.
- Un destacado grande: imagen de fondo (la de la serie; si no tiene, la de su primer episodio; si no, degradado), subtítulo, título, cantidad de temporadas y episodios, sinopsis y el botón principal "Ver primer episodio", que lleva al primer episodio de la serie (menor temporada y menor número). Si el último episodio es otro, al lado va el botón secundario "Último episodio · S02E16".
- Debajo, el carrusel de temporadas de la serie.

### Carrusel de temporadas

- Tipo coverflow: tarjetas verticales (proporción 2:3) con imagen. La central es grande y está al frente; las laterales son más chicas, están inclinadas hacia el centro (rotación en Y) y van detrás, más oscuras.
- La tarjeta central siempre se dibuja adelante y se ve completa, incluido su título, también durante las transiciones y los arrastres. La perspectiva va en la lista de tarjetas y no se usa `transform-style: preserve-3d`: así cada tarjeta se proyecta por separado y el orden lo decide solo `z-index` (la más cercana al centro queda arriba). Con `preserve-3d` el navegador ordena por profundidad, ignora `z-index` y una lateral puede cortar a la central.
- El nombre de la temporada va sobre la parte inferior de cada tarjeta, con un degradado oscuro para que se lea.
- Clic o toque en una tarjeta lateral: solo la lleva al centro, sin entrar. Clic o toque en la tarjeta central: lleva a `/series/<id>/seasons/<n>`.
- Arrastre con el mouse o el dedo: las tarjetas siguen al puntero (sin transición) y al soltar se acomodan en la más cercana al centro. Un arrastre de al menos 40 px mueve como mínimo una tarjeta; pasado el primer o el último elemento se estira un poco y vuelve. Un movimiento de 6 px o más ya es arrastre y no cuenta como clic, aunque vuelva al punto de partida. El desplazamiento vertical de la página sigue funcionando en el celular.
- Flechas anterior y siguiente, y teclado cuando el carrusel tiene el foco: flechas izquierda y derecha, Inicio y Fin para moverse, y Enter para entrar a la temporada central.
- Con 1 temporada se muestra una sola tarjeta centrada, sin flechas. Con 2, la segunda queda a un costado. Con muchas, se ven hasta dos tarjetas por lado y el resto se oculta.
- Las flechas se desactivan en los extremos (sin vuelta circular).
- Accesible: región con `aria-roledescription="carrusel"`, tarjetas como enlaces con nombre accesible y las tarjetas ocultas fuera del orden de tabulación.

### Temporada

- Encabezado con el título de la serie, el nombre de la temporada, la cantidad de episodios y el botón "Volver" (a la serie).
- Episodios ordenados en una grilla de tarjetas pequeñas (proporción 16:9) con imagen, número (`Episodio 16`) y título si tiene.

### Episodio

- Nombre del episodio (`Serie - S02E16`), título si tiene, botón "Volver" y el reproductor.

## Reproductor

- Extraer el ID de `driveLink` con `/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)(?:[/?]|$)/`.
- `iframe` grande, ocupando el mayor espacio posible en 16:9, con `https://drive.google.com/file/d/<ID>/preview`, `allow="autoplay; fullscreen"`, `allowfullscreen` y `title` descriptivo.
- Usar `bypassSecurityTrustResourceUrl` solo con un ID extraído así, y solo en `video-player`.
- Si el enlace está vacío o es inválido, mostrar "Episodio no disponible".
- Mantener el reproductor aislado para poder cambiar de Drive a otro proveedor.
- No agregar controles de reproducción propios: solo los del reproductor embebido.

## Imágenes

- `media-image` muestra una imagen opcional. Si la ruta está vacía o la imagen no carga, muestra un fondo degradado con el número (de temporada o de episodio) en grande; las series muestran solo el degradado.
- Usar `loading="lazy"` salvo en el destacado, `alt` vacío cuando el texto ya está al lado, y `object-fit: cover`.

## Diseño visual

Las referencias visuales son diseños de terceros y no se incluyen en este repositorio (`docs/*.png` está en `.gitignore`). Se toma solo la estética: no copiar sus imágenes, nombres, logos ni textos, ni ponerlas en `public/`.

No incluir buscador, precios, perfil, barra lateral ni controles de reproducción falsos.

### Estética

Tema oscuro azulado, fondo difuminado, paneles translúcidos tipo vidrio, bordes redondeados y acento celeste.

### Paleta (`@theme` en `src/styles.css`)

| Token | Color | Uso |
|---|---|---|
| `--color-night` | `#0b1220` | Fondo base |
| `--color-deep` | `#111a2e` | Paneles sólidos y degradados |
| `--color-glass` | `rgb(255 255 255 / 0.06)` | Paneles de vidrio |
| `--color-line` | `rgb(255 255 255 / 0.12)` | Bordes de los paneles |
| `--color-text` | `#e8eefc` | Texto principal |
| `--color-muted` | `#9aa8c7` | Texto secundario |
| `--color-accent` | `#38bdf8` | Acento celeste: botones, foco, temporada activa |

### Tipografía

Nunito (Google Fonts) para el texto, en 400, 600 y 800. Oswald (Google Fonts, 500 y 700, utilidad `font-display`) para el logo y los títulos grandes (series, temporadas, episodios y secciones). Las dos fuentes se cargan desde Google Fonts, que la CSP ya permite.

### Elementos

- Fondo: color base con manchas de color azul, violeta y celeste muy difuminadas (`radial-gradient` con `blur`), fijo detrás del contenido.
- Paneles de vidrio: fondo `--color-glass`, `backdrop-filter: blur(...)`, borde `--color-line` y bordes redondeados (`rounded-2xl` o `rounded-3xl`). Si el navegador no soporta `backdrop-filter`, usar `--color-deep` con opacidad.
- Botón principal ("Ver primer episodio"): relleno celeste con texto oscuro, redondeado. Botón secundario ("Volver"): vidrio con borde. Foco visible con anillo celeste.
- Tarjetas: redondeadas, con imagen y sombra suave; al pasar el cursor o enfocar, se elevan levemente y el borde se vuelve celeste.

### Requisitos

- Mobile first, grilla adaptable y navegable con teclado, con buen contraste.
- Respetar `prefers-reduced-motion`: sin animaciones ni transiciones de movimiento (el carrusel cambia de tarjeta sin animar).

## Firebase

- `firebase.json`: `firestore.rules` = `firestore.rules`; en Hosting, `public` = `dist/cursedEpisodes/browser` y rewrite de `**` a `/index.html`.
- El ID del proyecto de Firebase y el `firebaseConfig` los indica el usuario. No desplegar sin pedir confirmación.
- Sin contraseñas, tokens ni claves de servicio en el código.
- Cabeceras de seguridad en todas las rutas, incluida una CSP que solo permite el propio sitio, Firebase Authentication, Firestore, Drive (iframe) y Google Fonts. El build de producción no incrusta CSS crítico, porque eso agrega un script inline. Detalle y hallazgos en `docs/SECURITY.md`.
- Los workflows fijan las acciones por SHA y declaran permisos mínimos.

## Tareas

- [x] Modelo, datos de ejemplo y servicio con tests
- [x] Rutas y páginas
- [x] Componentes y reproductor, con tests de la extracción del ID
- [x] Reemplazar el contenido inicial de `app.html` y actualizar `app.spec.ts`
- [x] En `index.html`: `lang="es"`
- [x] Configurar Firebase Hosting
- [x] Migrar `series.json` a la estructura `series` / `seasons`, con los episodios dentro de cada temporada y el código derivado de los números, con modelo, servicio y tests
- [ ] Navegación en la misma ventana, ruta `/seasons/:seasonNumber` y título de la pestaña desde `series.title`
- [ ] Imagen opcional con degradado de respaldo
- [ ] Estilo general: tema oscuro azulado con vidrio, Nunito y acento celeste (reemplaza la estética de mármol)
- [ ] Inicio con destacado y carrusel de temporadas tipo coverflow
- [ ] Pantalla de temporada con tarjetas de episodios
- [x] Login con Firebase Authentication, guard en las rutas y botón "Cerrar sesión"
- [x] Contenido leído de Firestore (`content/series`, campo `data`) después del login, validado, con carga y errores, y borrado al cerrar sesión
- [x] Reemplazar `series.json` por `series.example.json` ficticio, que la app no importa
- [x] `firestore.rules` y su entrada en `firebase.json`
- [x] Varias series: lista `series` con `id`, `title` opcional en la raíz para el logo y la pestaña del inicio, rutas `/series/:seriesId/...`, inicio con tarjetas de series, página de la serie con "Ver primer episodio", logo en Oswald
- [ ] Migrar `content/series` en Firestore al formato de varias series (ver "Migración")
- [ ] Completar `firebase.config.ts` con el `firebaseConfig` del proyecto
- [ ] En la consola: crear usuarios, documentos `allowedUsers/{uid}` y `content/series`, y desactivar el registro

## Terminado cuando

- `npm test` y `npm run build` pasan.
- Sin sesión, cualquier ruta lleva a `/login` y el contenido no se pide ni está en el bundle.
- Un usuario sin `allowedUsers/{uid}` ve "Tu cuenta no tiene acceso al contenido.".
- Al cerrar sesión se vuelve a `/login` y el contenido se borra de memoria.
- Agregar en `content/series` una temporada nueva con un episodio la muestra en el carrusel sin tocar archivos; una serie nueva con un episodio aparece en el inicio.
- Cambiar el `title` de una serie cambia su nombre en sus páginas y en la pestaña; cambiar el `title` de la raíz cambia el logo y la pestaña del inicio.
- Una imagen faltante o rota muestra el degradado con el número.
- Desde un episodio, "Volver" lleva a su temporada; desde una temporada, a su serie; desde una serie, al inicio.
- "Ver primer episodio" abre el primer episodio de la serie.
- Recargar la página de una serie, de una temporada o de un episodio funciona.
