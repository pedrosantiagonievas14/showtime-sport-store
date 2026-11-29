# Pedidos USA de Showtime

La tienda tiene dos orígenes independientes. La hoja ZAPATILLAS y el panel actual siguen gestionando el stock de los locales. El proceso Nike descarga la categoría de básquet de Estados Unidos, recorre los enlaces de paginación que devuelve el sitio y agrupa sus fichas por código de modelo y color. Se conserva una copia en `data/nike-usa.json`. El cliente lee esa copia. Nunca se usan sus visitas para consultar Nike.

## Operación publicada antes de conectar el panel Google

En Administración, **Pedidos USA · dólar y plazo** abre el editor protegido de GitHub. En `data/usa-settings.json`, cambiar `dollar` o `days` y guardar en la rama main. El historial de ese archivo guarda fecha, valor y autor. Cada pantalla y el carrito comparten los mismos valores. **Actualizar Nike ahora** abre el flujo Nike USA. Elegir **Run workflow** en main. La tarea también se ejecuta cada día a las 05:17 de Argentina, sujeta a la cola de GitHub. La tienda lee los resultados del repositorio, incluso si GitHub Pages todavía conserva la versión del despliegue anterior. Se puede ver el resultado y la última revisión completa por separado.

**Importación manual USA** abre `data/usa-manual.json` con el acceso de edición del repositorio. Agregar fichas verificadas dentro de `products`, siguiendo los campos de una variante del catálogo automático. Usar únicamente fotos de la variante real y una fecha de verificación con zona horaria. Escribir `currentUsd: null` si Nike oculta el precio y `promotion: null` si no hay cupón verificado. Nunca copiar un precio ni una fecha de ejemplo. El código SKU identifica el color exacto.

## Activación del panel con la contraseña de Showtime

1. En el proyecto Apps Script que ya sirve la ruta del catálogo, agregar `usa-core.js` de la raíz como archivo de script **UsaCore**, y los archivos `UsaCatalogo.gs`, `UsaNike.gs` y `UsaAdmin.html`. Mantener las funciones existentes de catálogo, acceso y pedidos. En la primera línea del cuerpo de `doGet(e)` agregar:

   ```js
   const usaPage = usaRoute_(e);
   if (usaPage) return usaPage;
   ```

2. Actualizar la implementación existente de aplicación web con una versión nueva, conservando su URL. El responsable debe tener acceso a la base privada `COMMERCE_SHEET_ID` ya utilizada por Comercio. Abrir `?action=usa-admin`, ingresar con la clave habitual y copiar el dólar y el plazo vigentes del archivo de configuración. Verificar que `?action=usa` devuelva `ok: true` y los mismos valores. Durante la preparación, la web sigue usando los valores del repositorio.
3. En `data/usa-settings.json`, reemplazar el contenido por `{"source":"apps-script"}` y guardar en main. Desde ese momento la única configuración activa se guarda en la base privada. La tienda y el enlace de Administración cambian de origen juntos. Las sesiones abiertas comprueban los cambios cada minuto y al recuperar el foco.
4. En **Pedidos USA** cambiar **Dólar pedidos USA** o **Plazo estimado de entrega** y guardar. **Actualizar Nike ahora** ejecuta una consulta de servidor a Nike y guarda las variantes en Drive. El horario diario de GitHub sigue activo. El panel permite cargar una variante por formulario o importar un JSON con el mismo formato que `data/nike-usa.json`. Cada fila debe declarar cuándo se verificó. El usuario del panel verifica que las fotos, el precio, el cupón y el talle correspondan a ese color. Una edición manual antigua nunca reemplaza una observación más reciente.
5. Para confirmar un encargo acordado por WhatsApp, ingresar la referencia única, SKU, talle y cantidad. Revisar el resumen y confirmar. El servidor valida nuevamente precio, disponibilidad, versión del dólar y fecha estimada. Guarda el importe y la llegada en la base privada. Reutilizar la misma referencia recupera el mismo pedido. Los pedidos anteriores al módulo conservan su registro original.

## Vigencia

Una observación vence a las 24 horas. Cada cupón tiene su propio período de validez. Si Nike oculta el precio en el carrito o no se puede verificar una oferta aplicable, se muestra «Consultar precio». Los talles publicados en Nike US son los ofrecidos para ese color. La existencia de cada talle se confirma con el proveedor. Un color ausente en una página o un fallo de conexión nunca se interpreta como agotamiento. El índice puede incluir modelos exclusivos, lanzamientos y personalizables que no se pueden encargar de forma estándar. El importador omite las personalizaciones sin una variante estándar.

La fuente es la página pública de Nike USA y los enlaces que esta devuelve. Si Nike cambia el formato o limita el acceso, el historial permanece y el panel admite importaciones verificadas manualmente.

## Verificación técnica

Ejecutar `node --test tests/usa-core.test.cjs tests/usa-admin.test.cjs`, `node tests/commerce.test.cjs`, `python3 -m unittest discover -s tests -p 'test_nike_sync.py'` y la prueba de navegador `node tests/ui-usa.cjs` con Playwright y Chromium disponibles. `python3 scripts/nike_sync.py` ejecuta una importación real. Un resultado parcial conserva filas existentes y devuelve código 2.
