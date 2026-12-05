# CLAUDE.md

Página web para ver los episodios de una web serie animada propia. Solo pueden verla usuarios con sesión iniciada y autorizados. Los videos se alojan en Google Drive y se embeben; el sitio se publica en Firebase Hosting y el contenido se lee de Firestore.

El diseño completo y las tareas pendientes están en `docs/SPEC.md`. Leelo antes de programar.

## Stack

- Angular 22 (componentes standalone, signals)
- Tailwind CSS 4
- Firebase (`firebase`): Authentication (correo y contraseña) y Firestore
- Vitest
- npm

## Comandos

- `npm start`: servidor de desarrollo
- `npm test`: tests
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

- El contenido no va en el código ni en el bundle. Vive en Firestore, documento `content/series`, campo `data` (texto con el JSON). La app lo lee después del login, lo valida y lo guarda solo en memoria; al cerrar sesión lo borra.
- `src/app/firebase/firebase-backend.ts` es el único archivo que usa el SDK de Firebase y se carga de forma diferida. Los tests usan dobles (`src/app/testing/fakes.ts`) y nunca llaman a Firebase.
- `src/app/firebase/firebase.config.ts` tiene el `firebaseConfig` de la app web (identifica el proyecto, no es secreto). Nunca escribir contraseñas, tokens ni claves de servicio en el código.
- Login solo con correo y contraseña en `/login`, sin registro. Las cuentas se crean en la consola de Firebase, con "Enable create (sign-up)" desactivado en Authentication > Settings > User actions. Todas las demás rutas pasan por `authGuard`.
- `firestore.rules`: `content/series` se puede leer solo con sesión iniciada y si existe `allowedUsers/{uid}`; nadie escribe desde el cliente y todo lo demás está denegado. No aflojar estas reglas.
- `firebase.json` envía una CSP estricta y otras cabeceras de seguridad; `src/app/security/hosting-config.spec.ts` las verifica. Un dominio nuevo (scripts, iframes, APIs) requiere ampliar la CSP a propósito. No agregar scripts inline ni `'unsafe-eval'`.
- `src/app/data/series.example.json` es un ejemplo ficticio para tests y documentación. La app no lo importa. No volver a poner contenido real en el repositorio.

## Reglas del dominio

- El contenido tiene dos bloques: `series` y `seasons`; cada temporada contiene sus `episodes` (ver `docs/SPEC.md`).
- El nombre de la serie se define solo en `series.title` y se usa en toda la página, incluido el título de la pestaña. No escribirlo en `index.html` ni en componentes.
- Cada episodio se identifica por el `number` de su temporada y su propio `number`. El código (`S02E16`) y el nombre visible (`<series.title> - S02E16`) se arman a partir de esos números; no se guardan en el contenido.
- Los números de temporada no se repiten, ni los de episodio dentro de una temporada. Una temporada sin episodios no se muestra.
- Las imágenes van en `public/images/` (o son una URL `https://`) y son opcionales: si faltan o no cargan, se muestra un fondo degradado con el número.
- Agregar un episodio o una temporada debe requerir editar solo el contenido en Firestore (y subir su imagen, si tiene). Nunca hardcodear cantidades, números de temporada, nombres ni enlaces en componentes.

## Cómo dar acceso a alguien

1. En la consola de Firebase, Authentication > Users > Add user: correo y contraseña.
2. Copiar el UID del usuario.
3. En Firestore, crear el documento `allowedUsers/<UID>` (puede no tener campos).

Para quitar el acceso, borrar ese documento (y, si hace falta, deshabilitar el usuario).

## Cómo agregar contenido

1. Subir el video a Drive y compartirlo como "Cualquier persona con el enlace", con rol Lector.
2. Copiar el valor actual del campo `data` de `content/series` en la consola de Firestore a un editor.
3. Agregar el episodio en `episodes` de su temporada, con su `number` (`16`). `title`, `driveLink` e `image` pueden quedar vacíos. Si la temporada no existe, agregarla en `seasons` con su `number`, `title` e `image` (estos dos pueden quedar vacíos) y `episodes`.
4. Pegar en `driveLink` el enlace completo: `https://drive.google.com/file/d/<ID>/view`.
5. Opcional: guardar la imagen en `public/images/episodes/s02e16.webp` y poner `"image": "images/episodes/s02e16.webp"`. Las imágenes de temporada van en `public/images/seasons/`. Si se agregó una imagen, hay que volver a compilar y desplegar.
6. Verificar que el JSON sea válido y pegarlo de nuevo en `data`. Si el contenido no es válido, la página muestra "El contenido tiene un formato inválido." y el detalle sale en la consola del navegador.

Una temporada nueva aparece sola en cuanto tiene su primer episodio.
