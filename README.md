# Aula · Organizador académico

Aplicación web instalable (PWA) para organizar el curso: tareas, calendario, plan de estudio, asignaturas, notas con medias ponderadas, simulador, estadísticas y temporizador Pomodoro. Funciona en iPhone, iPad, Android y ordenador, sin App Store, sin cuotas y sin conexión.

- **Sin servidor propio.** Los datos se guardan en el dispositivo (IndexedDB). La sincronización entre dispositivos es opcional y usa tu propio proyecto gratuito de Supabase.
- **Sin IA de pago.** El planificador es un algoritmo propio que se ejecuta en el dispositivo.
- **Sin datos inventados.** La app empieza vacía. Hay datos de ejemplo opcionales que se eliminan con un toque.

## Índice

1. [Qué incluye](#qué-incluye)
2. [Probarla en tu ordenador](#probarla-en-tu-ordenador)
3. [Publicarla gratis](#publicarla-gratis)
4. [Instalarla en iPhone, iPad y Android](#instalarla-en-iphone-ipad-y-android)
5. [Sincronizar el móvil y la tableta](#sincronizar-el-móvil-y-la-tableta)
6. [Notificaciones: qué funciona y qué no](#notificaciones-qué-funciona-y-qué-no)
7. [Copias de seguridad y exportaciones](#copias-de-seguridad-y-exportaciones)
8. [Cómo se calculan las notas](#cómo-se-calculan-las-notas)
9. [Cómo funciona el planificador](#cómo-funciona-el-planificador)
10. [Limitaciones conocidas](#limitaciones-conocidas)
11. [Para quien toque el código](#para-quien-toque-el-código)

## Capturas

| Inicio | Notas | Simulador | Modo oscuro |
| --- | --- | --- | --- |
| ![Inicio](docs/capturas/movil-inicio.png) | ![Notas](docs/capturas/movil-notas.png) | ![Simulador](docs/capturas/movil-simulador.png) | ![Modo oscuro](docs/capturas/movil-oscuro-inicio.png) |

![Planificador en ordenador](docs/capturas/ordenador-planificador.png)

![Calendario en ordenador](docs/capturas/ordenador-calendario.png)

## Qué incluye

| Sección | Funciones |
| --- | --- |
| **Inicio** | Fecha, tareas de hoy, completadas, atrasadas, próximos exámenes con días restantes, estudio planificado, progreso diario y semanal, media académica y accesos rápidos. Se puede elegir qué se ve y en qué orden. |
| **Tareas** | Nombre, descripción, asignatura, fechas, hora, duración, prioridad, estado, subtareas con progreso, recordatorios, enlaces y archivos adjuntos. Repetición, duplicar, posponer, filtros, búsqueda y reordenar arrastrando (también con el dedo). |
| **Calendario** | Vistas de día, semana, mes, año y agenda. Exámenes, entregas, clases, sesiones de estudio, eventos y tareas con el color de su asignatura. Se añade pulsando un día o una hora y se mueve arrastrando. |
| **Planificador** | Reparte el estudio según exámenes, temas, dificultad, disponibilidad, ritmo y nota objetivo. Repasos, ejercicios, simulacro, días de descanso, máximo diario, modo automático o manual y aviso cuando el plan no es realista. |
| **Asignaturas** | Sin límite. Color, icono, profesor, temario con estados, dificultad, objetivo, horario, exámenes, tareas, progreso y media. |
| **Notas** | Curso → asignatura → evaluaciones → categorías → notas. Medias ponderadas, mínimos, recuperaciones, redondeo configurable, nota provisional y definitiva, y simulador («¿qué necesito para un 8?»). |
| **Estadísticas** | Tiempo de estudio por semana, mes y asignatura, planificado frente a real, evolución de notas, comparación entre evaluaciones, tareas completadas y progreso del temario, con filtros. |
| **Temporizador** | Pomodoro 25/5, 50/10 o a medida. Pausa, reanuda, sigue en marcha aunque cambies de pantalla y registra el tiempo real por asignatura. |
| **Ajustes** | Tema claro/oscuro, color, curso y evaluaciones, criterios, disponibilidad, notificaciones, calendario, sincronización, copias, exportaciones e instalación. |

## Probarla en tu ordenador

Hace falta [Node.js](https://nodejs.org) 20 o posterior.

```bash
npm install
npm run dev        # abre http://localhost:5173
```

Otros comandos:

```bash
npm test           # pruebas automáticas (medias, planificador, sincronización, copias…)
npm run build      # genera la app lista para publicar en la carpeta dist/
npm run preview    # sirve dist/ para probar la versión final (instalación y modo sin conexión)
```

## Publicarla gratis

La app son archivos estáticos: sirve cualquier alojamiento gratuito con HTTPS (lo exigen la instalación, el modo sin conexión y las notificaciones). Funciona en cualquier ruta sin configurar nada.

### Opción A · GitHub Pages (ya preparada)

El repositorio incluye el flujo `.github/workflows/deploy.yml`.

1. En GitHub, entra en el repositorio → **Settings → Pages** → en **Source** elige **GitHub Actions**.
2. Ve a **Actions → Publicar en GitHub Pages → Run workflow** para publicar por primera vez. En el móvil, la lista de flujos está escondida: pulsa el icono que hay a la izquierda de «All workflows» para verla.
3. A partir de ahí, cada vez que se suba algo a la rama principal del repositorio, GitHub ejecuta las pruebas, compila y publica solo.
4. La dirección será `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/`.

GitHub Pages es gratis en repositorios públicos. El código es público, pero **tus datos no están en el repositorio**: viven en tu dispositivo.

### Opción B · Netlify, Cloudflare Pages o Vercel

Conecta el repositorio desde su web y usa:

- Comando de compilación: `npm run build`
- Carpeta de salida: `dist`

### Opción C · Sin cuenta de GitHub

Ejecuta `npm run build` y arrastra la carpeta `dist` a [Netlify Drop](https://app.netlify.com/drop).

### Actualizaciones

Al publicar una versión nueva, la app instalada muestra el aviso «Hay una versión nueva» con un botón para actualizar. Los datos se conservan: están en el almacenamiento del dispositivo, no en los archivos de la app.

## Instalarla en iPhone, iPad y Android

Abre en el dispositivo la dirección donde la hayas publicado.

**iPhone y iPad**

1. Abre la dirección en **Safari**.
2. Pulsa **Compartir** (el cuadrado con la flecha).
3. Elige **«Añadir a pantalla de inicio»** y confirma.
4. Ábrela siempre desde su icono.

> En iOS, la app instalada y Safari guardan los datos por separado. Si metiste datos en Safari antes de instalarla, pásalos con una copia de seguridad (Ajustes → Datos y copias) o con la sincronización. Además, Safari puede borrar los datos de una web **no instalada** tras semanas sin usarla; instalada, no ocurre.

**Android**

1. Abre la dirección en **Chrome**.
2. Menú **⋮ → «Instalar aplicación»** (o «Añadir a pantalla de inicio»).

**Ordenador**

- Chrome o Edge: icono de instalar en la barra de direcciones.
- Safari (Mac): Archivo → «Añadir al Dock».

Dentro de la app, **Ajustes → Instalar la app** repite estos pasos y muestra un botón de instalación directa cuando el navegador lo permite.

## Sincronizar el móvil y la tableta

La sincronización es opcional. Usa [Supabase](https://supabase.com), que tiene plan gratuito y no pide tarjeta. Cada persona usa **su propio proyecto**, así que nadie más tiene acceso a los datos.

### Configuración (una sola vez, unos 5 minutos)

1. Crea una cuenta en supabase.com y un proyecto nuevo (elige una región europea).
2. En el proyecto, abre **SQL Editor**, pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**. La app también ofrece ese código en Ajustes → Sincronización → «Copiar el código».
3. Recomendado: en **Authentication → Sign In / Providers → Email**, desactiva **Confirm email**. Así no dependes de los pocos correos por hora que permite el plan gratuito.
4. En **Project Settings → API Keys** (o «Data API») copia la **Project URL** y la clave pública (**publishable** o **anon**). Nunca uses la clave `secret` / `service_role`.
5. En la app: **Ajustes → Sincronización**, pega la URL y la clave, y crea tu cuenta con correo y contraseña.

### En el segundo dispositivo

En el primero, Ajustes → Sincronización muestra un **enlace de configuración**. Ábrelo en el otro dispositivo (o pega allí la URL y la clave) e **inicia sesión** con el mismo correo y contraseña. Los datos se descargan solos.

### Cómo funciona

- Cada cambio se guarda primero en el dispositivo y se sube en segundo plano. Sin conexión todo sigue funcionando; al volver, se sincroniza.
- Si editas el mismo elemento en dos dispositivos, **gana la modificación más reciente de ese elemento** (una tarea, una nota…), sin afectar al resto.
- Los borrados también se propagan.
- La clave pública puede verse sin riesgo: la base de datos solo deja a cada persona leer y escribir sus propias filas (seguridad por filas, definida en `schema.sql`).

### Limitaciones del plan gratuito de Supabase

Datos de finales de 2026; pueden cambiar, consulta [supabase.com/pricing](https://supabase.com/pricing).

- **500 MB de base de datos.** De sobra: un curso completo ocupa menos de 1 MB.
- **El proyecto se pausa tras una semana sin actividad.** No se pierde nada: entra en el panel de Supabase y pulsa «Restore». Mientras tanto la app sigue funcionando en cada dispositivo y sincroniza al reactivarlo.
- **Dos proyectos activos** por cuenta.
- **Pocos correos por hora** (confirmación de cuenta). Por eso se recomienda desactivar «Confirm email».
- **No hay recuperación de contraseña dentro de la app.** Si la olvidas, borra el usuario en el panel de Supabase (Authentication → Users) y vuelve a crear la cuenta desde un dispositivo que tenga los datos: se subirán de nuevo.
- **Los archivos adjuntos de las tareas no se sincronizan** (se guardan solo en el dispositivo donde se añadieron). Los enlaces sí.

### Alternativa sin Supabase

Ajustes → Datos y copias → **Exportar copia** en un dispositivo e **Importar copia** en el otro (modo «Combinar» o «Sustituir»). Es manual, pero no requiere ninguna cuenta.

## Notificaciones: qué funciona y qué no

| Situación | ¿Avisa? |
| --- | --- |
| App abierta o en segundo plano reciente | **Sí**, con notificación del sistema. |
| App cerrada del todo | **No en el momento.** Al abrirla, los avisos perdidos aparecen en la campana como pendientes. |

**Por qué.** Una web solo puede avisar con la app cerrada mediante notificaciones *push*, y esas las tiene que enviar un servidor en el momento exacto. Esta app no tiene servidor (por eso es gratis y privada), así que no puede hacerlo.

**Alternativa incluida, que sí suena con la app cerrada.** Ajustes → Notificaciones → **«Exportar con alarmas (.ics)»** genera un archivo de calendario con tus exámenes, entregas y sesiones **con sus alarmas**. Al abrirlo en el Calendario del iPhone/iPad o en Google Calendar, es el propio sistema quien avisa, siempre. Si vuelves a exportar más adelante, los eventos se actualizan en lugar de duplicarse.

**Requisitos en iPhone y iPad.** iOS/iPadOS 16.4 o posterior y la app **instalada en la pantalla de inicio** (desde Safari sin instalar no hay notificaciones). El permiso se concede en Ajustes → Notificaciones → «Activar».

**Qué haría falta para tener push real.** Un servidor con una tarea programada (por ejemplo una función de Supabase con un cron), claves VAPID, guardar la suscripción de cada dispositivo y enviar el aviso a su hora. Es viable con planes gratuitos, pero añade mantenimiento y obliga a que el servidor conozca tus fechas; por eso no está incluido.

Se pueden configurar avisos para exámenes, tareas y entregas, eventos, sesiones de estudio, repasos, tareas atrasadas y el resumen diario, con varias antelaciones (en el momento, 15 minutos, 1 o 2 horas, 1 o 3 días, 1 semana antes, o una fecha y hora concretas).

## Copias de seguridad y exportaciones

En **Ajustes → Datos y copias**:

- **Exportar copia**: un archivo `.json` con todo (opcionalmente con los adjuntos).
- **Importar copia**: «Combinar» conserva lo más reciente de cada elemento; «Sustituir» deja la app exactamente como la copia.
- **Copias automáticas**: antes de cada importación, restauración o borrado se guarda una copia local que se puede recuperar.
- **Notas en CSV**: para Excel, Numbers o Google Sheets (separador `;` y coma decimal).
- **Calendario en ICS**: para Apple Calendar, Google Calendar u Outlook, eligiendo qué incluir.
- **Almacenamiento persistente**: la app pide al navegador que no borre sus datos automáticamente.

## Cómo se calculan las notas

Cada evaluación reparte el 100 % entre **categorías**. Dentro de cada categoría, las notas valen lo mismo o tienen su propio porcentaje.

Ejemplo (Matemáticas, 1.ª evaluación):

| Categoría | Peso | Notas | Media de la categoría | Aporta |
| --- | --- | --- | --- | --- |
| Exámenes parciales | 30 % | 7 y 9 | 8,00 | 2,40 |
| Examen global | 50 % | 8 | 8,00 | 4,00 |
| Actividades | 20 % | 9 | 9,00 | 1,80 |
| **Nota de la evaluación** | | | | **8,20** |

Cada parcial pesa un 15 % de la evaluación (la mitad del 30 %): el peso de la categoría **no se cuenta dos veces**.

Reglas:

- **Lo pendiente no cuenta como cero.** Una nota sin calificar se excluye; la media se calcula con lo ya puntuado y se marca como **provisional**. Pasa a **definitiva** cuando está todo.
- Si los porcentajes **no suman 100 %**, la app avisa y, mientras tanto, reparte en proporción.
- Admite notas sobre cualquier máximo (un 45/50 equivale a un 9 sobre 10), escala del curso configurable, nota mínima por categoría o por evaluación, recuperaciones (de una nota o de la evaluación, con tope opcional), evaluación continua, pesos por evaluación y varios modos de redondeo.
- El **simulador** responde a «¿qué necesito para aprobar?», «¿y para un 8?», «¿qué pasa si saco un 9?» y «¿cuál es la máxima que puedo alcanzar?», indicando si el objetivo es alcanzable, ya está asegurado o es imposible. Trabaja con notas hipotéticas y nunca modifica las reales.

## Cómo funciona el planificador

Es un algoritmo determinista, sin IA externa:

1. Para cada examen calcula el trabajo pendiente: temas sin estudiar (según su tiempo estimado, la dificultad de la asignatura, tu ritmo y la nota objetivo), repasos, ejercicios, repaso final y simulacro opcional.
2. Calcula el tiempo libre real de cada día: tu disponibilidad semanal, menos clases, eventos, días de descanso y el máximo diario.
3. Reparte las sesiones priorizando lo que vence antes y lo más difícil, intercalando asignaturas y dejando descansos entre sesiones.
4. Si no cabe, **lo dice**: indica cuánto tiempo falta y marca el objetivo como «No es realista».

Al **reorganizar** no se pierde el progreso: las sesiones hechas, las empezadas, las que creaste a mano y las que fijaste con el candado no se tocan; solo se recoloca lo pendiente. En modo **automático** el plan se rehace solo cuando cambian exámenes, temario, disponibilidad o progreso; en modo **manual**, la app avisa de que el plan no está al día y tú decides cuándo reorganizar.

## Limitaciones conocidas

- Sin notificaciones con la app cerrada (ver arriba la alternativa con el archivo `.ics`).
- Los adjuntos no se sincronizan entre dispositivos y tienen un máximo de 15 MB por archivo.
- La sincronización se ha probado contra un servidor simulado y contra las reglas del esquema SQL, no contra todos los estados posibles de un proyecto real; si algo falla, la app muestra el motivo y los datos locales no se ven afectados.
- En iPhone, usa la app **instalada**: en Safari sin instalar, iOS puede borrar los datos tras semanas sin uso.
- No hay cuentas compartidas ni colaboración: es una app personal.

## Para quien toque el código

- **Tecnologías**: Vite, React, TypeScript, Tailwind CSS, Zustand, IndexedDB (`idb`), dnd-kit, date-fns y Workbox (`vite-plugin-pwa`). Todo gratuito y de código abierto.
- **Estructura**:

```
src/
  lib/        Lógica pura y probada: notas (grades), planificador (planner),
              repeticiones, recordatorios, ICS, CSV, copias de seguridad
  state/      Almacén de datos, acciones, plan automático, temporizador, avisos
  db/         IndexedDB: registros, adjuntos, copias automáticas
  sync/       Sincronización con Supabase (cliente por fetch + motor)
  features/   Una carpeta por pantalla
  components/ Componentes de interfaz compartidos
  sw.ts       Service worker (modo sin conexión y avisos)
supabase/schema.sql   Tabla, permisos y función de sincronización
```

- **Pruebas** (`npm test`): medias ponderadas (incluido el caso 8,20), notas pendientes, mínimos, recuperaciones, redondeos y simulador; planificador y reorganización; persistencia tras reiniciar; sincronización entre dos dispositivos simulados (conflictos, borrados, sin conexión); copias de seguridad; ICS, CSV, repeticiones y recordatorios.
- **Datos**: cada cambio pasa por una única función que actualiza la memoria, lo guarda en IndexedDB y lo marca para sincronizar. Los borrados dejan una marca para poder propagarse.
