# CLAUDE.md

Página web para ver los episodios de web series animadas propias (una o varias). Solo pueden verla usuarios con sesión iniciada y autorizados. Los videos se alojan en Google Drive y se embeben; el sitio se publica en Firebase Hosting y el contenido se lee de Firestore.

El diseño completo y las tareas pendientes están en `docs/SPEC.md`. Leelo antes de programar. El modelo de datos nuevo y el panel de administración están en `docs/ADMIN_SPEC.md`, que prevalece donde contradiga a este archivo o a `SPEC.md`.

## Stack

- Angular 22 (componentes standalone, signals)
- Tailwind CSS 4
- Firebase (`firebase`): Authentication (correo y contraseña) y Firestore
- Vitest
- npm

## Comandos

- `npm start`: servidor de desarrollo
- `npm test`: tests
- `npm run test:rules`: tests de `firestore.rules` en el emulador (necesita Java y la CLI de Firebase; usa el proyecto `demo-eternal-eclipse`, nunca el real)
- `npm run build`: build de producción

## Idioma

- Comunicación, documentación y textos visibles de la página: español.
- Código (clases, funciones, variables, archivos, campos, rutas, ramas, commits, comentarios y docstrings): inglés.

## Convenciones

- Usar signals, `input()`, `computed()` y control flow nativo (`@if`, `@for`). No usar `NgModule`, `*ngIf` ni `*ngFor`.
- Seguir el estilo de nombres del proyecto: `app.ts`, `app.html` (sin sufijo `.component`).
- Estilos con utilidades de Tailwind; CSS propio solo si hace falta.
- No agregar dependencias, backend ni otros servicios sin consultarlo.

## Acceso y seguridad

La auditoría, los hallazgos abiertos y la lista de revisión en las consolas están en `docs/SECURITY.md`.

- El contenido no va en el código ni en el bundle. Vive en Firestore: `settings/catalog` (nombre del sitio), `series/{seriesId}` y `series/{seriesId}/seasons/{number}` (ver `docs/SPEC.md`, "Modelo nuevo"). Mientras la colección `series` esté vacía (o no se pueda leer porque las reglas nuevas no están desplegadas), la app lee el documento viejo `content/series`, campo `data` (texto con el JSON de todas las series). No quitar ese respaldo hasta que el contenido esté importado. La app lee después del login, valida todo y lo guarda en memoria y en `sessionStorage` (`ContentCache`, `services/content-cache.ts`): hasta 10 minutos, atado al uid y usado solo cuando Firebase Auth ya confirmó a ese usuario, para que recargar la página no vuelva a leer Firestore. Lo cacheado se valida de nuevo con los mismos parsers. Se borra al cerrar sesión, al perder la sesión, ante cualquier `permission-denied`, si ya no existe `allowedUsers/{uid}` y después de cada escritura del panel. Nunca `localStorage` ni IndexedDB para el contenido. El panel, la importación y la exportación leen siempre de Firestore. El flag `admin` no se cachea.
- Solo los archivos de `src/app/firebase/` usan el SDK de Firebase: `firebase-backend.ts` (lecturas, punto de entrada, carga diferida) y `firestore-writes.ts` (escrituras del panel, que solo importa `firebase-backend.ts`). Los tests usan dobles (`src/app/testing/fakes.ts`) y nunca llaman a Firebase.
- `src/app/firebase/firebase.config.ts` tiene el `firebaseConfig` de la app web (identifica el proyecto, no es secreto). Nunca escribir contraseñas, tokens ni claves de servicio en el código.
- Login solo con correo y contraseña en `/login`, sin registro. Las cuentas se crean en la consola de Firebase, con "Enable create (sign-up)" desactivado en Authentication > Settings > User actions. Todas las demás rutas pasan por `authGuard`.
- `firestore.rules`: `settings/catalog`, `series` y sus `seasons` se leen solo con sesión iniciada y si existe `allowedUsers/{uid}`, y se escriben solo si además `admin == true` (booleano) y los datos son válidos. Cada usuario puede leer solo su propio `allowedUsers/{uid}`; nadie lo escribe. `content/series` se lee igual y nadie lo escribe. Todo lo demás está denegado. No aflojar estas reglas; cualquier cambio va con tests en `tests/rules/` (`npm run test:rules`). Los límites de las reglas son los de `DOC_LIMITS` en `series-content.ts`.
- `firebase.json` envía una CSP estricta y otras cabeceras de seguridad; `src/app/security/hosting-config.spec.ts` las verifica. También fija la caché: `Cache-Control: no-cache` en todas las rutas (las cabeceras se eligen por la ruta pedida, no por el archivo reescrito: `/` y las rutas de la app también son `index.html`) y, en una regla posterior, `public, max-age=31536000, immutable` para los assets con hash (`js`, `css`, `svg`, `woff2`). No volver a limitar `no-cache` a `/index.html`: después de un despliegue, el navegador usaría un `index.html` viejo que pide archivos que ya no existen y la página queda en blanco. Un dominio nuevo (scripts, iframes, APIs) requiere ampliar la CSP a propósito. No agregar scripts inline ni `'unsafe-eval'`.
- `src/app/data/series.example.json` es un ejemplo ficticio para tests y documentación. La app no lo importa. No volver a poner contenido real en el repositorio.

## Reglas del dominio

- El contenido tiene un `title` opcional en la raíz y una lista `series`; cada serie tiene su `id`, un `backdrop` opcional y sus `seasons`, y cada temporada sus `episodes` (ver `docs/SPEC.md`).
- El formato viejo de una sola serie (`{ "series": { ... }, "seasons": [ ... ] }`) se sigue aceptando y se convierte al nuevo; no quitar esa compatibilidad mientras el contenido de Firestore no se haya migrado.
- El nombre del sitio (logo y pestaña del inicio) es el `title` de la raíz o, si falta, el de la primera serie. El nombre de cada serie se define solo en su `title`. No escribirlos en `index.html` ni en componentes.
- Cada serie se identifica por su `id` (minúsculas, números y guiones: `mi-serie`), que va en la URL (`/series/mi-serie`). Los `id` no se repiten. En el formato viejo, el `id` sale del título.
- Cada episodio se identifica por su serie, el `number` de su temporada y su propio `number`. El código (`S02E16`) y el nombre visible (`<título de la serie> - S02E16`) se arman a partir de esos datos; no se guardan en el contenido.
- Dentro de una serie, los números de temporada no se repiten, ni los de episodio dentro de una temporada. Una temporada sin episodios no se muestra, ni una serie sin episodios.
- Las temporadas de una serie se muestran de menor a mayor número (1, 2, 3…). Sin temporada en la URL, se selecciona la de menor número.
- "Ver primer episodio" lleva al primer episodio de la serie (menor temporada y menor número).
- "Anterior" y "Siguiente" en el reproductor siguen el orden de la serie (temporada y número) y pasan de una temporada a la siguiente, nunca a otra serie. En los extremos de la serie quedan desactivados.
- Las imágenes van en `public/images/` (o son una URL `https://`) y son opcionales: si faltan o no cargan, se muestra un fondo degradado con el número.
- Agregar un episodio, una temporada o una serie debe requerir editar solo el contenido en Firestore (y subir su imagen, si tiene). Nunca hardcodear cantidades, series, números de temporada, nombres ni enlaces en componentes.

## Cómo dar acceso a alguien

1. En la consola de Firebase, Authentication > Users > Add user: correo y contraseña.
2. Copiar el UID del usuario.
3. En Firestore, crear el documento `allowedUsers/<UID>` (puede no tener campos).

Para quitar el acceso, borrar ese documento (y, si hace falta, deshabilitar el usuario).

Para que sea administrador (panel de `docs/ADMIN_SPEC.md`), agregar en ese documento el campo `admin` de tipo **boolean** con valor `true`. El texto `"true"` no sirve.

## Cómo agregar contenido

Una vez importado el contenido (en `/admin`, "Revisar importación" y "Confirmar importación", que copia `content/series` a la colección `series` cuando está vacía), se edita desde el panel `/admin`: nombre del sitio, series y temporadas con sus episodios. Antes de cambios grandes, "Exportar" descarga un respaldo en el formato de `content/series`.

Mientras la colección `series` esté vacía, el contenido sigue en `content/series` y se edita así. **No crear documentos en `series` a mano:** con uno solo, la app deja de leer `content/series` y muestra solo lo que haya en la colección.

1. Subir el video a Drive y compartirlo como "Cualquier persona con el enlace", con rol Lector.
2. Copiar el valor actual del campo `data` de `content/series` en la consola de Firestore a un editor.
3. Buscar la serie en `series` (por su `id`) y agregar el episodio en `episodes` de su temporada, con su `number` (`16`). `title`, `driveLink` e `image` pueden quedar vacíos. Si la temporada no existe, agregarla en `seasons` de la serie con su `number`, `title` e `image` (estos dos pueden quedar vacíos) y `episodes`. Si la serie no existe, agregarla en `series` con `id`, `title`, `subtitle`, `synopsis`, `image` (estos tres pueden quedar vacíos), `backdrop` (opcional) y `seasons`.
4. Pegar en `driveLink` el enlace completo: `https://drive.google.com/file/d/<ID>/view`.
5. Opcional: guardar la imagen en `public/images/episodes/s02e16.webp` y poner `"image": "images/episodes/s02e16.webp"`. Las imágenes de temporada van en `public/images/seasons/`. Si se agregó una imagen, hay que volver a compilar y desplegar.
6. Verificar que el JSON sea válido y pegarlo de nuevo en `data`. Si el contenido no es válido, la página muestra "El contenido tiene un formato inválido." y el detalle sale en la consola del navegador.

Una temporada o una serie nueva aparece sola en cuanto tiene su primer episodio. Las imágenes de series (`image`, tarjeta 16:9, y `backdrop`, fondo grande) pueden ir en `public/images/series/`.
