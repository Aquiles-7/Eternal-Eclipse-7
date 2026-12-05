# Especificación: datos separados y panel de administración

Este documento reemplaza, solo en lo que contradiga, a `CLAUDE.md` y `docs/SPEC.md`. Autoriza escrituras desde el cliente **únicamente para administradores** y únicamente en las rutas descritas acá.

## Objetivo

Reemplazar el documento único `content/series` por documentos separados y agregar un panel para ver, crear, editar y borrar series, temporadas y episodios.

## Modelo en Firestore

```
settings/catalog                      title
series/{seriesId}                     title, synopsis, image, backdrop,
                                      seasonCount, episodeCount, updatedAt
series/{seriesId}/seasons/{number}    number, title, image, episodes[], updatedAt
allowedUsers/{uid}                    enabled, admin
```

- `episodes[]`: `{ number, title, driveLink, image }`.
- `seriesId`: `^[a-z0-9]+(-[a-z0-9]+)*$`. No se puede cambiar después de creado.
- El ID de una temporada es su número como texto (`"1"`). Para cambiar el número hay que crear otra temporada.
- Números de temporada y de episodio: enteros positivos, sin repetir. Se ordenan de menor a mayor.
- `seasonCount` y `episodeCount` cuentan solo temporadas con episodios y se actualizan en la misma operación atómica que cambia las temporadas.
- `admin` es booleano. Si falta, es `false`. Solo se cambia desde la consola de Firebase.
- El acceso sigue dependiendo de que exista `allowedUsers/{uid}`.

## Reglas de seguridad

Punto de partida; ajustar y probar:

```
function isAllowed() {
  return request.auth != null
    && exists(/databases/$(database)/documents/allowedUsers/$(request.auth.uid));
}
function isAdmin() {
  return isAllowed()
    && get(/databases/$(database)/documents/allowedUsers/$(request.auth.uid)).data.get('admin', false) == true;
}
```

| Ruta | Leer | Escribir |
|---|---|---|
| `allowedUsers/{uid}` | solo `get` del propio usuario | nadie |
| `settings/catalog` | `isAllowed()` | `isAdmin()` |
| `series/{seriesId}` | `isAllowed()` | `isAdmin()` |
| `series/{seriesId}/seasons/{number}` | `isAllowed()` | `isAdmin()` |
| `content/series` (temporal) | `isAllowed()` | nadie |
| resto | nadie | nadie |

- Validar en las reglas: campos permitidos (`hasOnly`), tipos, longitudes máximas, formato del ID, que `number` coincida con el ID y tamaño máximo de `episodes`.
- `updatedAt` debe ser igual a `request.time`.
- Las reglas no pueden revisar cada elemento de `episodes`: validarlo en el cliente al guardar y también al leer.
- Ocultar el menú o proteger la ruta no es seguridad: la protección real son las reglas.

## Carga de datos

- Inicio: leer solo `settings/catalog` y la colección `series`.
- Ficha o reproductor: leer las temporadas de esa serie y guardarlas en memoria.
- Al cerrar sesión, borrar todo de memoria.
- Series con `episodeCount` 0 no se muestran fuera del panel.
- Mientras `series` esté vacía, seguir leyendo `content/series` para no romper el sitio publicado.

## Panel de administración

- La barra lateral muestra **"Administrar"** solo si el usuario es administrador (también en celular).
- Rutas protegidas por `authGuard` y `adminGuard`, cargadas de forma diferida:

| Ruta | Pantalla |
|---|---|
| `/admin` | Lista de series, "Nueva serie", nombre del catálogo, importar y exportar |
| `/admin/series/new` | Alta de serie |
| `/admin/series/:seriesId` | Datos de la serie, temporadas y episodios |

- Formularios reactivos con validación y mensajes en español.
- Imágenes: vacías, `images/...` o `https://`. `driveLink`: vacío o enlace de archivo de Drive válido.
- Vista previa de las imágenes.
- Borrar pide confirmación escribiendo el `id` (series) o confirmando (temporadas y episodios). Al borrar una serie, borrar también sus temporadas.
- Si el documento cambió desde que se abrió (`updatedAt`), no sobrescribir: avisar y recargar.
- Mostrar estados de guardando, guardado y error. Avisar antes de salir con cambios sin guardar.
- Sin gestión de usuarios ni subida de archivos.

## Importar y exportar

- **Importar:** copia `content/series` al modelo nuevo. Solo si `series` está vacía; valida todo antes de escribir; muestra un resumen y pide confirmación.
- **Exportar:** descarga todo el catálogo como JSON, para respaldo.

## Implementación

Dos pull requests, sin merge automático:

1. Modelo, reglas y lectura (con respaldo en `content/series`).
2. Panel, importar y exportar.

- Sin dependencias nuevas de la app. Para probar reglas se autoriza `@firebase/rules-unit-testing` como dependencia de desarrollo, si el emulador de Firestore funciona en esta máquina (requiere Java). Si no, entregar una lista de pruebas manuales.
- No relajar la CSP.
- Datos de prueba ficticios.
- Actualizar `CLAUDE.md`, `docs/SPEC.md` y `docs/SECURITY.md`.
- `npm test` y `npm run build` tienen que pasar.
- No desplegar reglas: lo hace el usuario.

## Pruebas obligatorias

- Sin sesión: no lee ni escribe nada.
- Usuario fuera de `allowedUsers`: no lee ni escribe.
- Usuario sin `admin`: lee, no escribe y no entra a `/admin`.
- Usuario con `admin: "true"` (texto): no es administrador.
- Nadie puede escribir en `allowedUsers` ni leer el documento de otro usuario.
- Administrador: crea, edita y borra; los datos inválidos se rechazan.

## Atención

La vista previa de un pull request usa **el mismo Firestore que producción**: lo que se guarde o borre ahí es real. Exportar antes de probar.
