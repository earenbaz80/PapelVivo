# Declaraciones de «Contenido de la app» en Play Console

Estado cargado en la consola el **27 de noviembre de 2026**, verificado leyendo
cada declaración (no deducido del código). Sirve para responder sin abrir la
consola y para detectar cuándo una cambió.

Todas están completadas: la sección «Requiere atención» de *Contenido de la app*
está vacía y en «Completadas» figuran las diez con última modificación del
27 nov 2026. Lo que falta no es una declaración: hay que enviarlas a revisión
junto con la ficha y la versión.

| # | Declaración | Respuesta cargada |
|---|---|---|
| 1 | ID de publicidad | **No**, la app no usa ID de publicidad |
| 2 | Clasificación del contenido (IARC) | **Cuestionario enviado**: categoría «El resto de los tipos de app», sin descriptores |
| 3 | Seguridad de los datos | **No se recopila ni se comparte ningún dato** |
| 4 | Público objetivo y contenido | **13-15, 16-17 y mayores de 18**; ningún grupo infantil |
| 5 | Apps de salud | **Ninguna función de salud** |
| 6 | Anuncios | **No, mi app no contiene anuncios** |
| 7 | Detalles de acceso | **La app no está restringida**: todo disponible sin acceso especial |
| 8 | Política de privacidad | `https://earenbaz80.github.io/PapelVivo/privacidad/` |
| 9 | Funciones financieras | **Mi app no ofrece ninguna función financiera** |
| 10 | Apps gubernamentales | **No**: ni un gobierno ni alguien en su nombre desarrolló la app |

## Detalle de las que no conviene improvisar

**1. ID de publicidad.** Se declaró «No» después de comprobar que el AAB no
lleva `com.google.android.gms.permission.AD_ID` y que no hay SDK de anuncios en
las dependencias. Si algún día se agrega AdMob u otro SDK publicitario, hay que
cambiar la declaración *antes* de publicar la versión: Play bloquea las
versiones orientadas a Android 13+ que declaran usar el ID y no traen el
permiso.

**2. Clasificación de contenido.** La emite la IARC a partir de un cuestionario
que Play **no expone respuesta por respuesta**, solo el certificado. Con lo
cargado quedó: ClassInd *todas las edades*, ESRB *Todos*, PEGI 3, USK *todas las
edades*, IARC genérico y Rusia *mayores de 3*, Corea del Sur *mayores de 3*, sin
descriptores de contenido. Enviado el 27 nov 2026 a las 17:13.

La app tiene un navegador integrado que puede abrir cualquier URL (en la build
de tienda arranca sin accesos precargados y sin los portales de descarga, pero
el navegador funciona). Si se quiere declarar explícitamente la navegación web
sin restricciones, se hace con «Enviar un cuestionario nuevo»; eso reinicia el
certificado IARC y puede agregar el descriptor de acceso web. No bloquea la
publicación.

**3. Seguridad de los datos.** «No recopila» es porque nada sale del
dispositivo hacia el desarrollador: biblioteca, progreso, notas, ajustes,
estadísticas y diccionarios viven en localStorage e IndexedDB, sin cuentas ni
analítica. Lo que se abre en el navegador integrado va directo del dispositivo
al sitio visitado, sin pasar por servidores propios.

**4. Público objetivo.** Se marcaron 13-15, 16-17 y mayores de 18. Al no incluir
menores de 13 no aplica la Política de Familias ni los requisitos de anuncios
aptos para niños. Si se quisiera apuntar a menores habría que rehacer esta
declaración y la de anuncios.

**7. Detalles de acceso.** «Sin restricciones» es correcto mientras no haya
cuentas, compras ni códigos: todo se usa al abrir la app. Si se agrega login o
pago, el revisor necesita credenciales y hay que declararlo.

## Cuándo hay que revisarlas

- Se agregan **cuentas, sincronización o servidores** → 3 (Seguridad de los
  datos), 7 (Detalles de acceso) y la política de privacidad.
- Se agregan **anuncios o compras** → 1, 6 y 9, más la etiqueta de la ficha.
- Se apunta a **menores de 13** → 4 y 6.
- Se suman **funciones de salud o financieras** → 5 y 9.
- La app cambia de **contenido sensible** (violencia, sexualidad, lenguaje) → 2.

## Dónde está cada una en la consola

*Contenido de la app* (`/app-content/overview`) → pestaña **Completadas** →
**Administrar** en cada fila. Las rutas directas son
`/app-content/ad-id-declaration`, `/app-content/content-rating-overview`,
`/app-content/data-privacy-security`, `/app-content/target-audience-content`,
`/app-content/health`, `/app-content/ads-declaration`,
`/app-content/testing-credentials`, `/app-content/privacy-policy`,
`/app-content/finance` y `/app-content/government-apps`.
