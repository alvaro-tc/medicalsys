// Informe final SIS-321 · MedicalSys
// Compilar desde la carpeta docs:  typst compile --font-path fonts informe.typ

#let azul = rgb("#16325C")
#let oro = rgb("#B4893A")
#let tinta = rgb("#1B1F27")
#let gris = rgb("#5F6672")
#let borde = rgb("#D5D9E0")
#let fondo = rgb("#F5F6F8")
#let repo = "https://github.com/alvaro-tc/medicalsys"

#let sans = ("IBM Plex Sans", "Segoe UI")
#let serif = ("IBM Plex Serif", "Georgia")
#let mono = ("IBM Plex Mono", "Consolas")
#import "@preview/tiaoma:0.3.0": qrcode

#set document(title: "MedicalSys: reingeniería de seguridad", author: "Equipo MedicalSys")
#set text(font: serif, size: 10.5pt, fill: tinta, lang: "es", hyphenate: false)
#set par(justify: true, leading: 0.8em, spacing: 1.25em)
#show strong: it => it.body
#show raw: set text(font: mono, size: 8.6pt)
#show raw.where(block: true): block.with(fill: fondo, inset: (x: 12pt, y: 10pt), width: 100%, breakable: false)
#show link: set text(fill: azul)
#set list(marker: text(fill: gris, sym.bullet), indent: 0.3em, body-indent: 0.6em)
#set enum(indent: 0.3em, body-indent: 0.6em)

// Títulos: solo número y nombre
#set heading(numbering: "1.1")
#show heading: set text(fill: azul, weight: "regular")
#show heading.where(level: 1): it => block(sticky: true, above: 2.6em, below: 1.2em,
  text(font: serif, size: 18pt, [#counter(heading).display(). #h(0.3em) #it.body]))
#show heading.where(level: 2): it => block(sticky: true, above: 1.8em, below: 0.9em,
  text(font: serif, size: 13pt, [#counter(heading).display() #h(0.4em) #it.body]))
#show heading.where(level: 3): it => block(sticky: true, above: 1.4em, below: 0.7em,
  text(font: serif, size: 11pt, style: "italic", it.body))

#let captura(archivo, pie) = figure(
  box(stroke: 0.5pt + borde, image("img/" + archivo, width: 100%)),
  caption: pie,
)
#show figure: set block(breakable: false, above: 1.6em, below: 1.6em)
// Nombre de un principio o categoría enlazado a las líneas del repositorio donde se aplica
#let enlace(t, ruta, lineas) = link(repo + "/blob/main/" + ruta + "#L" + lineas.replace("-", "-L"), text(fill: azul, t))
#show figure.caption: set text(font: sans, size: 8.5pt, fill: gris)
#set figure(gap: 0.9em)

#set table(
  stroke: (_, y) => (
    top: if y == 0 { 0.8pt + azul } else if y == 1 { 0.5pt + azul } else { 0.3pt + borde },
    bottom: 0.8pt + azul,
  ),
  inset: (x: 6pt, y: 6.5pt),
)
#show table.cell.where(y: 0): set text(font: sans, size: 8.5pt, fill: azul)
#show table: set text(size: 9.2pt)
#show table: set par(justify: false, leading: 0.65em)

// ═════════════ 1. CARÁTULA ═════════════
#page(margin: (x: 2.5cm, y: 2.4cm), numbering: none, footer: none)[
  #set align(center)
  #set par(justify: false)
  #text(font: sans, size: 12pt, fill: azul, tracking: 1.5pt)[UNIVERSIDAD CATÓLICA BOLIVIANA "SAN PABLO"]
  #v(0.2cm)
  #text(size: 11pt, fill: gris)[Unidad Académica La Paz \ Carrera de Ingeniería de Sistemas]
  #v(0.7cm)
  #image("img/ucb.svg", width: 3.4cm)
  #v(0.7cm)
  #text(font: sans, size: 10pt, fill: gris, tracking: 1pt)[SIS 321 · SEGURIDAD DE SISTEMAS]
  #v(0.5cm)
  #text(size: 36pt, fill: azul)[MedicalSys]
  #v(0.3cm)
  #line(length: 2.4cm, stroke: 0.6pt + oro)
  #v(0.3cm)
  #text(size: 13.5pt, style: "italic")[Reingeniería de seguridad de un \ sistema clínico multiorganización]
  #v(0.4cm)
  #text(size: 10.5pt, fill: gris)[Evaluación final basada en proyectos]
  #v(1fr)
  #v(0.6cm)
  #block(width: 12cm, {
    set align(left)
    set text(size: 10.5pt)
    grid(columns: (3.4cm, 1fr), row-gutter: 0.4cm,
      text(fill: gris)[Docente], [Mgr. Ing. Lourdes Peredo Quiroga],
      text(fill: gris)[Integrantes], [Álvaro Ariel Torrez Calle \ Jose Antonio Favian Yujra Yana \ Franco Jhoel Parra Aguilar \ Juan José Claros Suntura \ Camila Nicole Rodas Miranda],
      text(fill: gris)[Grupo], [Los 6 Siniestros],
      text(fill: gris)[Asignatura], [Seguridad de Sistemas [SIS-321]],
      text(fill: gris)[Gestión], [II/2026],
    )
  })
  #v(0.6cm)
  #text(size: 10pt, fill: gris)[La Paz, Bolivia \ Diciembre de 2026]
]

#set page(
  paper: "a4",
  margin: (x: 2.5cm, top: 2.5cm, bottom: 2.5cm),
  footer: context align(center, text(font: sans, size: 8.5pt, fill: gris, counter(page).display("1"))),
)
#counter(page).update(1)

#page[
  #v(0.6cm)
  #text(size: 18pt, fill: azul)[Contenido]
  #v(0.8cm)
  #set outline.entry(fill: box(width: 1fr, repeat(text(fill: borde, "."), gap: 0.3em)))
  #show outline.entry.where(level: 1): it => { v(0.6em); it }
  #set text(size: 10pt)
  #outline(title: none, depth: 2, indent: 1.6em)
]

// ═════════════ 2. INTRODUCCIÓN ═════════════
#counter(heading).update(1)
= Introducción

Un consultorio o una clínica pequeña en Bolivia suele llevar la agenda en un cuaderno, las historias clínicas en carpetas y las cuentas del sistema, cuando hay sistema, compartidas entre varias personas. Ese escenario funciona hasta que alguien pregunta quién vio la historia de un paciente o quién cambió una cita, y nadie puede responder.

MedicalSys es un sistema clínico que cubre agenda, pacientes, historia clínica, estudios y tarifario para varias organizaciones en una misma instalación. En una aplicación así la prioridad natural es que el flujo clínico funcione, y la seguridad suele quedar reducida a un administrador con acceso a todo, permisos escritos dentro del código y ningún registro de quién hizo qué.

Este documento describe la reingeniería de seguridad que aplicamos sobre esa base siguiendo el temario de SIS 321. Explicamos qué hace el sistema y qué problemas resuelve, y después los controles que incorporamos: gestión de usuarios y roles desde la propia aplicación, matriz de accesos editable, políticas de contraseña, doble factor de autenticación obligatorio, control de suscripciones por organización, segregación de funciones, bitácora inmutable, evaluación frente al OWASP Top 10 y un escaneo con OWASP ZAP antes y después de las correcciones.

// ═════════════ 3. NOMBRE Y DESCRIPCIÓN ═════════════
= Nombre y descripción del sistema

MedicalSys es una aplicación web clínica multiorganización. Una sola instalación atiende a varias clínicas o centros médicos y cada uno ve únicamente sus propios datos. Los roles de plataforma trabajan sobre todas las organizaciones, pero sin acceso a información de pacientes.

El sistema cubre el recorrido completo de una consulta. El paciente se registra en recepción y se le agenda una cita con un profesional disponible. El médico abre un encuentro, registra signos vitales, diagnósticos CIE 10 y recetas, y al terminar lo firma. Desde ese momento el encuentro queda inmutable y cualquier corrección se hace con un addendum. Los pacientes tienen un portal propio desde el cual autorizan o revocan el acceso de otros centros a sus datos.

#captura("inicio.png", [Pantalla de inicio del rol Médico.])

// ═════════════ 4. OBJETIVO ═════════════
= Objetivos

== Objetivo general

Desarrollar un prototipo de software como servicio (SaaS) que permita a clínicas y centros médicos gestionar su organización: citas, agenda, médicos y pacientes.

== Objetivos específicos

- Gestionar a los médicos y demás profesionales con sus especialidades y horarios.
- Gestionar el registro de pacientes y su historia clínica.
- Gestionar la agenda y las citas de cada profesional.
- Gestionar los datos de la organización, sus sucursales y su tarifario.
- Gestionar las organizaciones cliente y sus suscripciones desde la plataforma.

// ═════════════ 5. TECNOLOGÍA ═════════════
= Tecnología utilizada

#table(columns: (3.2cm, 1fr),
  table.header([Capa], [Tecnología]),
  [Backend], [Node.js 22 con Fastify 5.],
  [Base de datos], [PostgreSQL.],
  [Validación], [zod 4.],
  [Frontend], [React 19 y Vite.],
  [Análisis], [OWASP ZAP 2.17.1.],
)

// ═════════════ 6. PROBLEMAS ═════════════
= Problemas o necesidades que resuelve

- Agenda dispersa. Las citas se llevaban en papel o en hojas de cálculo, con choques de horario y sin control de consultorios ni equipos. El sistema valida la disponibilidad del profesional, sus horarios y ausencias, y los recursos físicos, incluido el tiempo de esterilización.
- Historia clínica fragmentada. Cada médico guardaba sus notas por separado. Ahora hay un expediente único por paciente con alergias, antecedentes, encuentros, diagnósticos, recetas y estudios.
- Registros clínicos editables sin rastro. Un encuentro firmado no se puede modificar, y eso lo impide un _trigger_ en la base de datos, no solo la interfaz.
- Varios centros en una sola instalación. Cada clínica es un cliente del servicio con su propia suscripción. Sus datos están aislados de los demás centros y, si la suscripción se cancela o vence, su personal deja de ver la información y recibe un aviso para contactar con su organización.
- Contraseñas robadas. Una contraseña filtrada ya no basta para entrar: cada ingreso exige además un código de seis dígitos que cambia cada 30 segundos en el teléfono del titular.
- Nadie sabe quién vio qué. Toda lectura de datos clínicos, toda escritura y todo acceso denegado queda en una bitácora que no se puede alterar.

// ═════════════ 7. FUNCIONALIDAD ═════════════
= Funcionalidad del sistema

#table(columns: (3.1cm, 1fr),
  table.header([Módulo], [Funciones principales]),
  [Acceso], [Inicio de sesión con correo y contraseña más doble factor obligatorio (código TOTP de una aplicación autenticadora), con enrolamiento mediante código QR.],
  [Organización], [Datos de la organización y sucursales con una sola casa matriz, y el tarifario con el precio mensual de cada plan de suscripción (los gestiona el administrador de plataforma); prestaciones de la organización con su duración y precio, y consulta de la suscripción y del consumo del plan (administrador de la organización).],
  [Plataforma], [Alta de organizaciones, alta y edición de planes, y gestión de suscripciones: plan contratado, fecha de vigencia, cancelación y reactivación. El administrador de plataforma y el OSI no pertenecen a ningún centro médico.],
  [Usuarios], [Alta, edición, baja, reactivación, desbloqueo y reinicio de acceso.],
  [Roles], [Alta y edición de roles, matriz de permisos, comparación y un único rol por persona, con vigencia, que se cambia desde la edición de la persona. Esta sección solo la ve el OSI ("Roles y matriz" en la matriz de roles).],
  [Pacientes], [Registro, búsqueda y detección de duplicados.],
  [Portal], [El paciente autoriza o revoca accesos a sus datos.],
  [Agenda], [Calendario, citas, reprogramación, estados, horarios, ausencias y recursos.],
  [Historia clínica], [Expediente, encuentros, signos vitales, diagnósticos CIE 10, recetas, firma, anulación y addendum.],
  [Estudios], [Órdenes de laboratorio e imagen, avance de estado y resultados.],
  [Profesionales], [Registro de profesionales, especialidades y sucursales.],
  [Auditoría], [Consulta de la bitácora con filtros, resumen, verificación de integridad y exportación CSV.],
)

// ═════════════ 8. ALCANCE ═════════════
= Alcance de la reingeniería

Esta sección enumera los aspectos de seguridad que el sistema no tenía al inicio, o que no estaban bien implementados, y lo que se añadió o corrigió en cada uno.

#let item(t) = text(fill: azul, t)

// Captura del sistema anterior y del actual, lado a lado
#let lado-a-lado(a, b, pie) = figure(
  grid(columns: (1fr, 1fr), column-gutter: 8pt, align: horizon,
    box(stroke: 0.5pt + borde, image("img/" + a, width: 100%)),
    box(stroke: 0.5pt + borde, image("img/" + b, width: 100%)),
  ),
  caption: pie,
)
#let antes-despues(antes, despues, pie) = figure(
  grid(columns: (1fr, 1fr), column-gutter: 8pt, row-gutter: 6pt,
    box(stroke: 0.5pt + borde, image("img/" + antes, width: 100%)),
    box(stroke: 0.5pt + borde, image("img/" + despues, width: 100%)),
    text(font: sans, size: 8pt, fill: gris)[Antes],
    text(font: sans, size: 8pt, fill: gris)[Después],
  ),
  caption: pie,
)

+ #item[Roles.] Antes el sistema contaba con pocos roles fijos y no había gestión de roles: la plataforma no permitía crear roles nuevos ni asignarles permisos, y cualquier cambio obligaba a tocar el código. Ahora los roles se crean y editan desde la aplicación, y ningún rol accede a todo.

  #antes-despues("antes-roles.png", "roles.png", [Roles fijos frente a roles editables desde la aplicación.])

+ #item[Segregación de funciones.] Antes una misma persona podía administrar accesos y además auditar o ver historias clínicas. Ahora cada rol se planifica antes y cada persona tiene un solo rol a la vez, de modo que nadie acumula funciones sumando roles. Además, el servidor rechaza cualquier rol cuyos permisos mezclen funciones incompatibles.

  #antes-despues("antes-segregacion.png", "despues-segregacion.png", [Antes se aceptaba combinar administración y auditoría; ahora el servidor rechaza un rol que mezcle ambas funciones y explica el conflicto.])

+ #item[Delegación.] Antes cualquier administrador podía asignar cualquier rol, incluso a sí mismo. Ahora cada rol tiene una lista de roles que puede asignar y nadie gestiona sus propios roles.

  #antes-despues("antes-delegacion.png", "despues-delegacion.png", [El administrador podía asignarse roles a sí mismo; ahora nadie gestiona sus propios roles.])

+ #item[Asignaciones con vigencia.] Antes los accesos quedaban activos para siempre. Ahora cada asignación tiene fecha de inicio, fecha de fin y revocación.

  #antes-despues("antes-vigencia.png", "despues-vigencia.png", [Asignación sin fechas frente a asignación con vigencia.])

+ #item[Código de usuario.] Antes los identificadores eran libres y poco uniformes. Ahora cada cuenta recibe un código estándar `USR-00000` en el alta.

  #antes-despues("antes-codigo.png", "usuarios.png", [Identificadores libres frente al código estándar de usuario.])

+ #item[Contraseñas.] Antes se aceptaban contraseñas débiles, sin vencimiento y que podían repetirse. Según lo avanzado en la materia, ahora toda contraseña, ya sea al crear un usuario, al reiniciar su acceso o al cambiarla, debe cumplir tres condiciones: una longitud mínima de 12 caracteres; una complejidad que exige mayúscula, minúscula, número y carácter especial; y un tiempo de vida útil de 3 meses (90 días), pasado el cual el sistema obliga a cambiarla. A esto se suma el historial de contraseñas: una contraseña no puede reutilizarse durante 5 ciclos de cambio, es decir, la nueva no puede coincidir con ninguna de las 5 últimas. En conjunto, estas medidas evitan que las contraseñas puedan ser vulneradas por adivinación, ataques de diccionario o fuerza bruta, y limitan el tiempo durante el cual una contraseña filtrada sigue siendo útil. La validación puede revisarse en el código: #link(repo + "/blob/main/backend/src/db.js#L33")[`backend/src/db.js`] (longitud y complejidad) y #link(repo + "/blob/main/backend/src/app.js#L81-L83")[`backend/src/app.js`] (vida útil e historial).

  #antes-despues("antes-clave.png", "despues-clave.png", [Se aceptaba la contraseña "1234"; ahora se rechaza cualquier contraseña que no cumpla la política.])

+ #item[Doble factor de autenticación.] Antes bastaba con el correo y la contraseña para entrar. Ahora el doble factor es obligatorio para todas las cuentas: después de la contraseña, el sistema pide el código de seis dígitos que genera una aplicación autenticadora (Google Authenticator o Microsoft Authenticator) en el teléfono del titular. La primera vez, la persona debe escanear un código QR antes de poder iniciar sesión; sin ese paso la sesión no se abre. Un código incorrecto cuenta como intento fallido, igual que una contraseña errónea (#link(repo + "/blob/main/backend/src/app.js#L87-L118")[ver en el repositorio]).

+ #item[Suscripciones.] Antes una organización suspendida veía solo "Correo o contraseña incorrectos", sin saber por qué, y no existía la vigencia del plan. Ahora cada organización tiene una suscripción con fecha de vigencia que gestiona el administrador de plataforma. Si la cancela o la fecha vence, el personal recibe el mensaje "Su organización ya no tiene un plan activo. Contacte con el administrador de su organización" y no puede ver ningún dato (#link(repo + "/blob/main/backend/src/app.js#L24-L31")[ver en el repositorio]).

+ #item[Bloqueo de cuenta.] Antes no había límite de intentos en el inicio de sesión. Ahora la cuenta se bloquea al tercer intento fallido y el desbloqueo o reinicio exige verificar la identidad.

  #antes-despues("antes-bloqueo.png", "despues-bloqueo.png", [Intentos ilimitados frente al bloqueo de la cuenta al tercer intento fallido.])

+ #item[Autorización en el servidor.] Antes bastaba ocultar un botón, pero la API podía llamarse directamente. Ahora cada ruta del backend exige su permiso y cada consulta se aísla por organización.
+ #item[Auditoría.] Antes no quedaba evidencia de quién vio o cambió un dato. Ahora existe un registro de auditoría para que un auditor pueda ver todos los cambios: quién los hizo, cuándo, sobre qué dato y con qué valor anterior y nuevo. El registro no se puede modificar ni borrar e incluye también los accesos denegados.

  #antes-despues("antes-auditoria.png", "auditoria.png", [Sin módulo de auditoría frente al registro de auditoría actual.])

+ #item[Validación de entrada.] Antes había riesgo de inyección SQL y de datos malformados en la base. Ahora todas las rutas validan su entrada con esquemas zod y las consultas son parametrizadas.

// ═════════════ 9. ESQUEMA DE SEGURIDAD ═════════════
= Esquema de seguridad

== Suscripciones de las organizaciones

MedicalSys funciona como un servicio (SaaS): cada clínica o centro médico es una organización cliente con un plan contratado y una suscripción. Cada usuario y cada paciente pertenecen a una sola organización, y todo lo que ven depende de que la suscripción de esa organización esté vigente. Los únicos que no pertenecen a ninguna son el administrador de plataforma, que gestiona organizaciones, planes y suscripciones, y el OSI, que gestiona las cuentas y roles de todas; al crear una cuenta, el OSI elige a qué organización pertenece, y sus acciones quedan en la bitácora de esa organización.

#table(columns: (3.6cm, 1fr),
  table.header([Quién], [Qué puede hacer con la suscripción]),
  [Admin. de plataforma], [Da de alta organizaciones con su plan y su vigencia, cambia el plan (sin bajar de lo que la organización ya consume), renueva la fecha de vigencia, cancela y reactiva la suscripción. Cada operación queda en la bitácora (`crear_organizacion`, `cambiar_plan`, `cancelar_suscripcion`, `reactivar_suscripcion`).],
  [Admin. de organización], [Consulta su suscripción: plan contratado, estado (vigente, vencida o cancelada), fecha de vigencia y consumo de usuarios, sucursales y almacenamiento. No puede modificarla.],
  [Resto del personal y pacientes], [Usan el sistema solo mientras la suscripción de su organización esté vigente.],
)

Una suscripción está vigente si no fue cancelada y su fecha de vigencia no pasó. La regla se comprueba en el servidor en cada petición, no solo al iniciar sesión:

- Cancelación. El administrador de plataforma cancela la suscripción y el sistema cierra en ese momento todas las sesiones abiertas de la organización.
- Vencimiento. Cuando pasa la fecha de vigencia, la suscripción vence sola, sin que nadie intervenga, y la siguiente acción de cualquier usuario de esa organización se rechaza.
- Personal y pacientes. Al ingresar, o en la siguiente acción si ya estaban dentro, ven el mensaje "Su organización ya no tiene un plan activo. Contacte con el administrador de su organización." y no pueden ver ningún dato: pacientes, agenda, historia clínica ni reportes. El mensaje solo aparece después de validar la contraseña y el doble factor, de modo que no revela a un tercero qué organización tiene la suscripción cancelada.
- Administrador de la organización. Puede ingresar, pero solo ve el estado de su suscripción (cancelada o vencida) y el aviso de que debe contactar con el administrador de la plataforma para renovarla.
- Otras organizaciones. No se ven afectadas.
- Renovación. Al reactivar la suscripción o fijar una nueva vigencia, el acceso vuelve de inmediato.

#lado-a-lado("plataforma-suscripciones.png", "suscripcion-org.png", [A la izquierda, el administrador de plataforma ve cada organización con su plan, consumo y suscripción, y puede cambiar el plan y la vigencia o cancelarla; a la derecha, la administradora del Centro Médico Norte consulta su suscripción vigente.])

#lado-a-lado("plan-inactivo-personal.png", "plan-inactivo-admin.png", [Suscripción cancelada. A la izquierda, el personal del Centro Médico Norte recibe el mensaje de plan inactivo y no entra al sistema; a la derecha, su administradora solo ve el estado de la suscripción y el aviso para renovarla.])

Esta lógica la verifica una prueba automática que cancela la suscripción del Centro Médico Norte, comprueba que su personal no puede ingresar y recibe el mensaje, que su administrador solo ve la suscripción, que la Clínica San Gabriel sigue funcionando, y repite lo mismo con una suscripción vencida por fecha (#link(repo + "/blob/main/backend/test/org.test.js")[ver en el repositorio]).

== Gestión de usuarios

El módulo Usuarios permite el alta, la modificación, la baja lógica y la reactivación de cuentas. La baja nunca borra el registro: la cuenta queda inactiva, sus sesiones se cierran en el acto y el historial se conserva para auditoría.

- Alta. Se registra nombre, correo, documento, teléfono y el rol inicial con su vigencia. El sistema asigna el código de usuario y genera una contraseña temporal aleatoria de 12 caracteres, que se muestra una sola vez y debe cambiarse en el primer ingreso. También controla el límite de usuarios del plan contratado.
- Modificación. La bitácora guarda el valor anterior y el nuevo de cada campo.
- Baja y reactivación. Cambian el estado de la cuenta; la baja elimina las sesiones abiertas.
- Restricción. Un operador solo gestiona cuentas cuyos roles él puede asignar, y nunca la suya.

=== Formato del código de usuario

Cada cuenta recibe un código con el formato `USR-NNNNN`, cinco dígitos con ceros a la izquierda tomados del identificador interno, por ejemplo `USR-00006`. El código es único, no cambia durante la vida de la cuenta y aparece en el listado y en la ficha. El correo electrónico sigue siendo la credencial de acceso, de modo que el código puede mostrarse en reportes sin revelar el dato con el que se inicia sesión.

=== Formato de las cuentas

Las cuentas son personales y siguen el estándar `nombre.apellido@medicalsys.bo`, por ejemplo `camila.rodas@medicalsys.bo` o `franco.parra@medicalsys.bo`. Ninguna cuenta lleva el nombre de un rol, como `admin@` u `osi@`: el rol es una asignación que puede cambiar, mientras que la cuenta identifica siempre a la misma persona y así la bitácora registra quién hizo cada acción.

#captura("usuarios.png", [Listado de usuarios visto por el OSI, con el código de cada cuenta.])

#captura("usuario-detalle.png", [Ficha de una cuenta: código, rol, intentos fallidos, último cambio de contraseña y acciones de edición, reinicio y baja.])

#captura("usuario-editar.png", [Edición de una persona: sus datos y su único rol en el mismo formulario. Al elegir otro rol, el sistema avisa que el anterior se revocará y quedará en el historial.])

== Gestión de roles y matriz de accesos

La gestión de roles es un módulo más de la aplicación. Desde ella se crean, editan y eliminan roles, salvo los roles base del sistema, y se marcan sus permisos en una matriz. Nada de esto requiere tocar el código ni la base de datos.

#captura("roles.png", [Listado de roles.])

#captura("matriz.png", [Matriz de roles editable vista por el OSI, con la misma estructura que la plantilla. Las filas deshabilitadas son los roles propios del operador o roles que él no gestiona.])

=== Plantilla de la matriz de accesos

#figure(
  box(stroke: 0.5pt + borde, image("img/matriz-roles.png", width: 100%)),
  caption: [Plantilla de la matriz de roles y accesos ("Matriz de Roles.xlsx").],
)

La matriz define 11 roles y 30 permisos agrupados en diez sistemas o recursos: Plataforma, Organización, Identidad, Pacientes, Agenda, Historia clínica, Estudios, Profesionales, Auditoría y Portal. La última columna indica el modelo de control de acceso de cada rol (MAC o DAC); un rol que se cree después desde la aplicación se considera RBAC. No hay roles repetidos: cada función la cubre un solo rol, y cada rol tiene al menos una cuenta en el sistema.

Cada rol entra exactamente a lo que marca la plantilla. Lo comprobamos de tres formas: una prueba automática compara la matriz del sistema con la plantilla casilla por casilla; otra inicia sesión con una cuenta de cada rol y verifica que el servidor responda 200 en los módulos de sus permisos y 403 en todos los demás; y en el servidor de producción se ingresó con cada cuenta (contraseña y doble factor) para confirmar sus permisos.

La matriz que el OSI edita en la aplicación tiene la misma estructura que esta plantilla: los roles aparecen en el mismo orden y numerados del 1 al 11, y los permisos, con los mismos nombres y agrupados en los mismos sistemas o recursos. El botón "Descargar Excel" genera la planilla con este mismo formato a partir de los permisos vigentes, de modo que la plantilla y el sistema no se apartan. Una prueba automática compara la matriz del sistema con la plantilla casilla por casilla.

#table(columns: (0.8cm, 4.2cm, 1fr, 1.4cm),
  table.header([N.º], [Rol], [Qué puede hacer], [Modelo]),
  [1], [Admin. de plataforma], [Alta de organizaciones, organización y sucursales, tarifario de los planes, suscripciones y planes, consulta de usuarios. No pertenece a ningún centro médico ni ve datos de pacientes.], [MAC],
  [2], [OSI], [Consulta, altas y bajas, cambio de perfil, roles y matriz.], [MAC],
  [3], [Auditor interno], [Registro, verificación de integridad y exportación de la auditoría.], [MAC],
  [4], [Auditor externo], [Registro de auditoría.], [DAC],
  [5], [Admin. de organización], [Consulta de su suscripción y plan, consulta, altas y bajas y cambio de perfil de usuarios, pacientes, agenda y profesionales.], [MAC],
  [6], [Médico], [Ficha y registro de pacientes, citas propias, toda la historia clínica, solicitud y órdenes de estudio, consulta de profesionales.], [MAC],
  [7], [Pasante de medicina], [Ficha del paciente, expediente clínico, signos vitales, alergias y antecedentes.], [DAC],
  [8], [Enfermería], [Ficha y registro de pacientes, citas de la organización, expediente, signos vitales, órdenes y resultados de estudios, consulta de profesionales.], [MAC],
  [9], [Laboratorio], [Ficha del paciente, órdenes de estudio y resultados.], [MAC],
  [10], [Recepción], [Ficha y registro de pacientes, citas, reservas y recursos, consulta de profesionales.], [MAC],
  [11], [Paciente], [Accesos a sus propios datos desde el portal.], [DAC],
)

== Gestión de contraseñas

#table(columns: (3.4cm, 1fr),
  table.header([Política], [Implementación]),
  [Complejidad y longitud], [Mínimo 12 caracteres con al menos una mayúscula, una minúscula, un número y un carácter especial. Se valida en el servidor al guardar cualquier contraseña, por lo que aplica al crear usuarios, al reiniciar el acceso y al cambiarla (#link(repo + "/blob/main/backend/src/db.js#L31-L45")[ver en el repositorio]).],
  [Tiempo de vida útil], [3 meses (90 días). Al iniciar sesión con una contraseña más antigua, el sistema marca la cuenta para cambio obligatorio y registra el evento `contraseña_vencida` (#link(repo + "/blob/main/backend/src/app.js#L120-L124")[ver en el repositorio]).],
  [Historial de contraseñas], [No se puede reutilizar una contraseña durante 5 ciclos de cambio: la nueva no puede coincidir con ninguna de las 5 últimas. Los hashes anteriores se guardan en la tabla `password_history` y el intento rechazado queda registrado (#link(repo + "/blob/main/backend/src/app.js#L137-L155")[ver en el repositorio]).],
  [Doble factor (MFA)], [Obligatorio para todas las cuentas. Además de la contraseña se exige un código TOTP de 6 dígitos (RFC 6238: HMAC-SHA1, intervalos de 30 segundos) generado por una aplicación autenticadora. El secreto de 160 bits se entrega una sola vez como código QR, que la persona debe escanear antes de su primer ingreso; sin el código no se abre la sesión (#link(repo + "/blob/main/backend/src/core.js#L109-L123")[ver en el repositorio]).],
  [Bloqueo], [Al tercer intento fallido consecutivo, sea por contraseña o por código de verificación incorrectos, la cuenta se bloquea y se registra un evento crítico. Un ingreso correcto reinicia el contador.],
  [Desbloqueo], [Solo un operador con `users.manage` que gestione los roles de la persona. Debe verificar la identidad con el documento o el correo registrado; un fallo de verificación también queda en la bitácora.],
  [Reinicio], [Genera una nueva contraseña temporal, desbloquea la cuenta, pone a cero los intentos, cierra todas sus sesiones y anula el doble factor anterior, de modo que en el siguiente ingreso la persona escanea un código QR nuevo (por ejemplo, si perdió su teléfono).],
  [Contraseña temporal], [Aleatoria, de 12 caracteres, generada con `crypto.randomInt`. Mientras no se cambie, la API solo responde a las rutas de cambio de contraseña y cierre de sesión.],
  [Cifrado], [scrypt (N = 16384, r = 8, p = 1, salida de 32 bytes) con sal aleatoria de 16 bytes por usuario. Se almacena `sal:hash` en hexadecimal y se compara en tiempo constante con `timingSafeEqual`.],
  [Gestor de contraseñas], [Las contraseñas temporales que entrega el sistema se guardan en Bitwarden, en una colección del equipo de seguridad, hasta entregarlas al titular, y se eliminan cuando este define la suya.],
)

== Usuario con rol de OSI

El rol OSI no pertenece a ninguna organización y administra cuentas y roles de todas ellas, pero no ve la bitácora, que corresponde a los auditores, ni la historia clínica. Esa separación la impone el servidor, de modo que ni siquiera editando la matriz se le pueden sumar permisos de auditoría.

Para iniciar sesión con esta cuenta, la persona debe escanear primero el código QR de doble factor con una aplicación autenticadora (Google Authenticator o Microsoft Authenticator). La aplicación mostrará un código de seis dígitos que cambia cada 30 segundos y que se ingresa después de la contraseña. Sin escanear este código no es posible iniciar sesión.

#grid(columns: (1fr, 4.4cm), column-gutter: 14pt, align: horizon,
  table(columns: (3.6cm, 1fr),
    table.header([Dato], [Valor]),
    [Usuario (correo)], [`camila.rodas@medicalsys.bo`],
    [Contraseña], [`9yf4C+U-GqY_`],
    [Doble factor], [Obligatorio: escanear el código QR antes de iniciar sesión],
    [Clave del doble factor], [#text(size: 7.6pt)[`WBOR CJQC N5OG WNZ7 5HSD I3EE YFBN BKBI`]],
    [Código de usuario], [`USR-00002`],
    [Nombre], [Camila Nicole Rodas Miranda],
  ),
  figure(qrcode("otpauth://totp/MedicalSys:camila.rodas@medicalsys.bo?secret=WBORCJQCN5OGWNZ75HSDI3EEYFBNBKBI&issuer=MedicalSys&digits=6&period=30", width: 4.2cm),
    caption: [Escanear antes de iniciar sesión.]),
)

Pasos para ingresar:
+ Abrir la aplicación autenticadora en el teléfono, elegir "Agregar cuenta" y escanear el código QR. Si no se puede escanear, se ingresa la clave del doble factor a mano.
+ En #link("https://medicalsys.los5furiosos.cloud")[medicalsys.los5furiosos.cloud], escribir el correo y la contraseña.
+ Escribir el código de seis dígitos que muestra la aplicación en ese momento y pulsar "Verificar e ingresar".

#lado-a-lado("mfa-qr.png", "mfa-codigo.png", [A la izquierda, el primer ingreso muestra el código QR que se debe escanear con la aplicación autenticadora; a la derecha, en los ingresos siguientes se pide el código de seis dígitos después de la contraseña.])

#captura("osi-inicio.png", [Ingreso con el rol de OSI.])

// ═════════════ 10. PRINCIPIOS ═════════════
= Principios de diseño seguro y reglas de oro

Los principios de diseño seguro son reglas generales que orientan la construcción de un sistema para que sea seguro desde su concepción y no por parches posteriores. A continuación se explica qué significa cada uno y cómo se refleja en MedicalSys desde el punto de vista de quien lo usa.

+ #enlace([Segregación de funciones.], "backend/src/db.js", "89-110") Este principio indica que las tareas críticas deben repartirse entre distintas personas, de modo que nadie pueda cometer y ocultar un error o un abuso por sí solo. Quien controla algo no debe ser quien lo vigila.

  En MedicalSys, administrar cuentas, auditar y atender pacientes son funciones de personas distintas. Cada persona tiene un único rol a la vez: si se le asigna otro, el anterior se revoca y queda en el historial, por lo que no es posible acumular funciones sumando roles. Además, el sistema no permite crear ni editar un rol que mezcle funciones incompatibles; por ejemplo, si se intenta dar a un mismo rol la administración de accesos y la consulta de la auditoría, la operación se rechaza con un mensaje que explica el conflicto.

  #captura("despues-segregacion.png", [El sistema rechaza un rol que combine administración de cuentas (Adm. de Usuarios: Altas y bajas) y auditoría (Registro de auditoría).])

+ #enlace([Mínimo privilegio.], "backend/src/db.js", "112-131") Cada usuario debe tener solo los permisos indispensables para su trabajo, y nada más. Así, si una cuenta se ve comprometida o se usa mal, el daño posible queda acotado.

  En MedicalSys los permisos están divididos en acciones pequeñas (ver pacientes, registrar resultados, gestionar agenda, etc.) y cada rol recibe únicamente las que necesita. Por ejemplo, el personal de laboratorio puede buscar al paciente, ver las órdenes de estudio y cargar resultados, pero no puede abrir la historia clínica completa, agendar citas ni administrar usuarios. Lo mismo ocurre con la información clínica: cada rol ve solo el nivel de detalle que su función requiere.

  #captura("matriz.png", [Matriz de roles: cada rol tiene marcados solo los permisos que necesita.])

+ #enlace([Menor asombro.], "frontend/src/layout/Shell.jsx", "11-20") El sistema debe comportarse como el usuario espera, sin sorpresas. Lo que se muestra en pantalla debe corresponder a lo que realmente se puede hacer, y los mensajes deben ser claros.

  En MedicalSys cada usuario ve en el menú solo los módulos a los que tiene acceso, de modo que no encuentra opciones que luego le den error. Cuando una acción no se permite, el mensaje está en español y explica la causa con palabras comprensibles, sin mostrar detalles internos del sistema que puedan servir a un atacante.

  #captura("lab-inicio.png", [El personal de laboratorio solo ve en el menú Pacientes y Estudios, que es lo que su rol le permite usar.])

+ #enlace([Mecanismo menos común.], "backend/src/core.js", "82-91") Se deben evitar los recursos compartidos entre usuarios, como cuentas genéricas o contraseñas comunes, porque cada recurso compartido es un camino por el que un problema pasa de una persona a otra y además impide saber quién hizo qué.

  En MedicalSys cada persona tiene su propia cuenta, con el formato `nombre.apellido@medicalsys.bo`, y su propia sesión; no existen cuentas compartidas como "recepción" o "admin". Al iniciar sesión, el sistema entrega a cada usuario una sesión individual e imposible de adivinar, de modo que todo lo que ocurre en el sistema queda asociado a una persona concreta.

+ #enlace([Seguridad por defecto.], "backend/src/app.js", "16-33") La configuración inicial de cualquier elemento debe ser la más segura posible. Si algo no se configura expresamente, debe quedar cerrado y no abierto.

  En MedicalSys una cuenta nueva recibe una contraseña temporal y, en su primer ingreso, el usuario está obligado a cambiarla antes de poder hacer cualquier otra cosa. Un rol recién creado no tiene ningún permiso hasta que el responsable se los asigna. Toda pantalla y operación del sistema exige haber iniciado sesión, salvo las pocas que deben ser públicas, como el propio inicio de sesión.

  #captura("cambio-clave.png", [Primer ingreso con contraseña temporal: el usuario debe cambiarla antes de continuar.])

+ #enlace([Mediación completa.], "backend/src/core.js", "92-107") Cada acceso a un recurso debe verificarse en el momento en que ocurre, sin dar por buena una autorización anterior ni confiar en que la interfaz oculte lo que no corresponde.

  En MedicalSys cada acción que el usuario realiza se comprueba en el servidor: que su sesión siga activa, que su cuenta no haya sido dada de baja y que su rol vigente tenga el permiso necesario. Por eso, si un administrador retira un permiso o desactiva una cuenta, el cambio tiene efecto inmediato, sin esperar a que el usuario cierre sesión. Y aunque alguien intente acceder a una función saltándose el menú, el sistema la rechaza igual.

  #captura("lab-sin-permiso.png", [El usuario de laboratorio escribe directamente la dirección del módulo Usuarios: el sistema le niega el acceso.])

+ #enlace([Economía del mecanismo.], "backend/src/core.js", "1-8") El diseño de la seguridad debe ser tan simple y pequeño como sea posible. Un mecanismo sencillo es más fácil de revisar y tiene menos lugares donde esconder errores.

  En MedicalSys los controles de seguridad no están repetidos en cada pantalla, sino centralizados en unos pocos puntos comunes: uno decide si el usuario tiene permiso, otro registra lo ocurrido en la auditoría y otro asegura que cada organización vea solo sus propios datos. Todos los módulos usan esos mismos controles, de modo que la regla se aplica igual en todo el sistema y basta revisarla en un solo lugar.

// ═════════════ 11. OWASP TOP TEN ═════════════
= Evaluación OWASP Top 10

+ #enlace([A01 Control de acceso roto (corregido).], "backend/src/core.js", "126-140") Ocurre cuando un usuario puede ver o modificar información, o ejecutar acciones, que no le corresponden; por ejemplo, cambiando un número en la dirección del navegador para abrir el registro de otra persona.

  En MedicalSys cada acción se verifica en el servidor según el rol del usuario, aunque la opción no aparezca en su menú. Además, cada organización ve únicamente sus propios datos: si un recepcionista del Centro Médico Norte intenta abrir un paciente de la Clínica San Gabriel cambiando el número en la dirección, el sistema responde que el registro no existe, sin siquiera confirmar que esté allí. Y si la suscripción de una organización se cancela o vence, el servidor rechaza cualquier acceso de su personal a los datos.

  #captura("a01-otra-org.png", [Una recepcionista de la Clínica San Gabriel intenta abrir un paciente del Centro Médico Norte: el sistema responde que no existe.])

+ #enlace([A02 Fallas criptográficas (mitigado).], "backend/src/db.js", "35-50") Se refiere a datos sensibles mal protegidos: contraseñas guardadas en texto legible, información que viaja sin cifrar o claves fáciles de descifrar.

  En MedicalSys las contraseñas nunca se guardan tal cual, sino transformadas con un algoritmo diseñado para resistir intentos de adivinación, de modo que ni siquiera quien accede a la base de datos puede conocerlas. Toda la comunicación entre el navegador y el servidor viaja cifrada por HTTPS, y la sesión del usuario no puede ser leída por otros sitios ni por código ajeno a la aplicación.

+ #enlace([A03 Inyección (corregido).], "backend/src/db.js", "16-24") Sucede cuando un atacante escribe, en un campo de texto, instrucciones que el sistema termina ejecutando como si fueran parte de su propio código. El caso clásico es escribir en un buscador un texto como `' OR 1=1 --` para obtener todos los registros de la base de datos.

  En MedicalSys todo lo que el usuario escribe se trata siempre como dato y nunca como instrucción, por lo que una búsqueda así solo devuelve lo que coincide literalmente con el texto. Además, cada formulario revisa en el servidor que los datos tengan el formato esperado antes de guardarlos. También se protegió la exportación de la auditoría a Excel: un texto que empiece con `=` podría ejecutarse como fórmula al abrir el archivo, así que el sistema lo neutraliza para que se muestre como texto normal.

  #captura("a03-inyeccion.png", [El texto `' OR 1=1 --` en el buscador de pacientes se trata como dato: no devuelve ningún registro.])

+ #enlace([A04 Diseño inseguro (mitigado).], "backend/prisma/migrations/0001_init/migration.sql", "771-799") Agrupa los fallos que no vienen de un error de programación, sino de no haber pensado la seguridad desde el diseño, como permitir que una sola persona controle todo un proceso.

  En MedicalSys las reglas más importantes se pensaron desde el inicio y se protegen en la propia base de datos: un encuentro clínico firmado ya no puede modificarse y la auditoría no puede alterarse ni borrarse, aunque alguien lo intente fuera de la aplicación. A esto se suma la segregación de funciones descrita en la sección anterior.

+ #enlace([A05 Configuración de seguridad incorrecta (corregido).], "backend/src/app.js", "36-55") Ocurre cuando el sistema funciona pero con ajustes inseguros o incompletos, como no indicar al navegador las protecciones que debe aplicar.

  En MedicalSys cada respuesta del servidor incluye las instrucciones de seguridad que los navegadores modernos entienden, por ejemplo impedir que la página se muestre dentro de otro sitio o que cargue contenido de orígenes no autorizados. El escaneo con OWASP ZAP de las secciones 12 y 13 muestra la diferencia antes y después de aplicar estos ajustes.

+ #enlace([A06 Componentes vulnerables y desactualizados (mitigado).], "backend/package.json", "21-31") Se refiere al riesgo de usar librerías de terceros con fallos de seguridad conocidos.

  MedicalSys usa pocas librerías externas, lo que reduce los puntos de riesgo, y todas se revisaron con la herramienta de auditoría de dependencias, que no reportó vulnerabilidades conocidas.

+ #enlace([A07 Fallas de identificación y autenticación (corregido).], "backend/src/app.js", "73-128") Ocurre cuando el inicio de sesión permite adivinar contraseñas, acepta contraseñas débiles o da pistas a un atacante.

  En MedicalSys el inicio de sesión exige dos factores: la contraseña y el código de seis dígitos de la aplicación autenticadora del titular, de modo que una contraseña robada no basta para entrar. La cuenta se bloquea al tercer intento fallido, ya sea por contraseña o por código, y ante un error al ingresar el mensaje no dice si lo incorrecto fue el correo o la contraseña, para no ayudar a quien intenta adivinar. Las contraseñas deben ser robustas, vencen a los 90 días y no pueden repetirse, como se detalla en la sección de gestión de contraseñas.

  #captura("login-error.png", [Ante un error al ingresar, el mensaje no indica si falló el correo o la contraseña.])

+ #enlace([A08 Fallas de integridad de datos (mitigado).], "backend/src/modules/audit.js", "67-84") Se refiere a la posibilidad de que información importante sea alterada sin que nadie lo note.

  En MedicalSys cada registro de la auditoría queda encadenado con el anterior, de forma parecida a un sello: si alguien modificara un registro antiguo, la cadena se rompería. El auditor dispone de una opción para verificar la cadena completa y comprobar que nada fue alterado.

  #captura("a08-verificar.png", [El auditor verifica la integridad de la bitácora: la cadena completa está intacta.])

+ #enlace([A09 Fallas de registro y monitoreo (corregido).], "backend/src/core.js", "58-75") Ocurre cuando el sistema no deja constancia de lo que pasa, de modo que un ataque o un abuso puede pasar inadvertido.

  En MedicalSys todos los eventos de seguridad quedan registrados: inicios de sesión, accesos denegados, bloqueos, cambios de contraseña y cambios de roles, entre otros. Cuando ocurre un error inesperado, el usuario solo ve un mensaje genérico y el detalle técnico queda guardado para el equipo, sin exponerlo. El detalle de los registros está en la sección 14.

+ #item[A10 Falsificación de peticiones del lado del servidor, SSRF (no aplica).] Ocurre cuando un atacante consigue que el servidor visite direcciones que él elige, por ejemplo para alcanzar servicios internos.

  MedicalSys no tiene ninguna función en la que el servidor abra direcciones indicadas por el usuario, por lo que este riesgo no aplica.

// ═════════════ 12. ESCANEO ═════════════
= Escaneo de vulnerabilidades con OWASP ZAP

Para escanear las vulnerabilidades de la página `https://medicalsys.los5furiosos.cloud` elegimos la herramienta OWASP ZAP. El primer escaneo no encontró vulnerabilidades de riesgo alto. Encontró tres de riesgo medio, seis de riesgo bajo y cuatro informativas, todas relacionadas con la configuración de las respuestas HTTP.

#captura("zap-antes.png", [Resumen y alertas del primer reporte de OWASP ZAP.])

// ═════════════ 13. CONTROLES ═════════════
= Controles aplicados y nuevo escaneo

Corregimos todas las alertas de riesgo medio y bajo con dos cambios.

+ #enlace([Cabeceras de seguridad.], "backend/src/app.js", "39-50") Se agregan a todas las respuestas desde un único punto del servidor, sin dependencias nuevas. La política de contenido solo permite recursos del propio origen y prohíbe que la aplicación se muestre dentro de un marco ajeno. Resuelve las alertas de CSP, anti-clickjacking, Cross-Origin-Embedder-Policy, Cross-Origin-Opener-Policy, Cross-Origin-Resource-Policy, Permissions Policy, Strict-Transport-Security y X-Content-Type-Options.

+ #enlace([Sin peticiones a terceros.], "frontend/src/fonts.css", "1-129") Las fuentes tipográficas se cargaban desde Google Fonts sin atributo de integridad, lo que originaba la alerta de SRI; ahora se sirven desde el propio sitio. El script que aplica el tema claro u oscuro pasó de estar dentro del HTML a #enlace([un archivo propio], "frontend/public/theme.js", "1-2"), lo que permite una política de contenido sin `unsafe-inline`.

Después de los cambios desplegamos la versión corregida en el mismo servidor y volvimos a correr el mismo escaneo contra `https://medicalsys.los5furiosos.cloud`.

El segundo escaneo terminó sin alertas de riesgo alto, medio ni bajo: las nueve alertas de riesgo medio y bajo quedaron resueltas.

#captura("zap-despues.png", [Resumen y alertas del segundo reporte de OWASP ZAP, después de aplicar los controles.])

Las cuatro alertas informativas que persisten no representan una vulnerabilidad y quedan mitigadas:

- #item[Information Disclosure - Suspicious Comments (mitigada).] Es un comentario dentro del JavaScript compilado de React; no contiene datos del sistema ni credenciales.
- #item[Modern Web Application (mitigada).] Solo indica que el sitio es una aplicación de una sola página; la política de contenido limita los recursos al propio origen.
- #item[Re-examine Cache-control Directives (mitigada).] Aparece en la página inicial, `robots.txt` y `sitemap.xml`, que no contienen datos de pacientes.
- #item[Storable but Non-Cacheable Content (mitigada).] Afecta solo a archivos estáticos públicos (`favicon.svg`, `theme.js`, `robots.txt`, `sitemap.xml` y la página inicial).

// ═════════════ 14. LOGS ═════════════
= Logs

Todos los eventos quedan en una #enlace([bitácora encadenada], "backend/src/core.js", "64-75"): cada registro guarda una huella del anterior, de modo que no puede modificarse ni borrarse sin que se note. La base de datos #enlace([rechaza cualquier intento de editar o eliminar un registro], "backend/prisma/migrations/0001_init/migration.sql", "772-774"), y el módulo de Auditoría permite #enlace([verificar en cualquier momento que la cadena está íntegra], "backend/src/modules/audit.js", "72-85").

Cada evento registra fecha y hora, usuario, organización, paciente si corresponde, área, acción, resultado (correcto, denegado o error), severidad (información, advertencia o crítico), detalle y dirección IP.

=== Log de aplicación

Registra lo que el personal hace dentro de la aplicación: la atención y firma de consultas, la revisión del expediente de un paciente, las recetas y órdenes de estudio, las citas, los cambios en el tarifario y los errores internos, estos últimos con severidad crítica.

=== Log de usuario y seguridad

Registra inicio y cierre de sesión, #enlace([intentos fallidos con su número, bloqueo de cuenta con severidad crítica], "backend/src/app.js", "97-118"), #enlace([desbloqueo y reinicio de acceso], "backend/src/modules/users.js", "173-195"), cambios de contraseña y contraseñas repetidas rechazadas, contraseñas vencidas, alta y baja de cuentas, cambio de rol y todo acceso denegado.

#captura("auditoria.png", [Módulo de Auditoría con el rol Auditor interno: filtros, resumen, verificación de integridad y exportación.])

=== Ejemplo completo: consulta de la ficha de un paciente

Este es el caso más sencillo de un log de aplicación: un médico abre la ficha de una paciente y la bitácora deja constancia de quién la vio y cuándo.

+ #item[El médico abre la ficha.] El médico Franco Jhoel Parra Aguilar ingresa con su cuenta, entra a Pacientes y abre la ficha de María Quispe Mamani, con sus datos personales, alergias, antecedentes y últimas consultas.

+ #enlace([Se registra la consulta.], "backend/src/modules/patients.js", "76-76") Al mostrar la ficha, el sistema guarda un evento con el usuario, la paciente consultada, la fecha y hora, la dirección IP y el resultado correcto, con severidad de información.

+ #item[El auditor lo revisa.] En el módulo de Auditoría, el auditor filtra por la persona y encuentra el evento; al abrirlo ve todos sus datos y los hashes que lo encadenan con el registro anterior.

#lado-a-lado("log-app-ficha.png", "log-app-detalle.png", [A la izquierda, la ficha de la paciente abierta por el médico; a la derecha, el detalle del evento con el usuario, la paciente, la severidad de información y los hashes que lo encadenan.])

#captura("log-app-bitacora.png", [El evento de consulta de la ficha en la bitácora.])

=== Ejemplo completo: bloqueo de una cuenta

El siguiente ejemplo sigue el bloqueo de la cuenta del pasante de principio a fin, tal como queda en la bitácora.

+ #enlace([Intentos fallidos.], "backend/src/app.js", "99-104") Se ingresa tres veces con una contraseña incorrecta. Los dos primeros intentos responden "Correo o contraseña incorrectos"; al tercero la cuenta se bloquea y el sistema responde "Cuenta bloqueada por intentos fallidos".

+ #item[Cuenta bloqueada.] Aunque después se ingrese la contraseña correcta, el acceso sigue denegado. En la ficha de la cuenta, el OSI ve el estado "Bloqueada" y los intentos fallidos "3 de 3".

+ #enlace([Desbloqueo.], "backend/src/modules/users.js", "173-182") El OSI verifica la identidad del titular con su documento o correo y desbloquea la cuenta, lo que pone a cero los intentos fallidos.

+ #item[Registro en la bitácora.] El auditor encuentra la secuencia completa: los intentos 1 y 2 como advertencia, el bloqueo como evento crítico, el intento 3, el intento con la cuenta ya bloqueada y, por último, el desbloqueo hecho por el OSI, también crítico.

#lado-a-lado("log-bloqueo-login.png", "log-bloqueo-cuenta.png", [A la izquierda, la respuesta al tercer intento fallido; a la derecha, la ficha de la cuenta bloqueada vista por el OSI.])

#lado-a-lado("log-bloqueo-bitacora.png", "log-bloqueo-detalle.png", [A la izquierda, la secuencia del bloqueo en la bitácora, del evento más reciente al más antiguo; a la derecha, el detalle del evento de bloqueo con severidad crítica, "3 intentos fallidos" y los hashes que lo encadenan con el registro anterior.])

// ═════════════ 15. ENLACES ═════════════
= Enlaces

#table(columns: (4cm, 1fr),
  table.header([Recurso], [Enlace]),
  [Código fuente], [#link(repo)],
  [Sistema en línea], [https://medicalsys.los5furiosos.cloud],
  [Video de exposición], [https://youtu.be/enlace],
)

// ═════════════ 16. BIBLIOGRAFÍA ═════════════
= Bibliografía

#{
  set par(hanging-indent: 1.2em, justify: false, spacing: 0.9em)
  set text(size: 10pt)
  [
    Fastify. (2025). _Fastify documentation_ (v5). https://fastify.dev/docs/latest/

    National Institute of Standards and Technology. (2017). _Digital identity guidelines: Authentication and lifecycle management_ (NIST SP 800-63B). https://doi.org/10.6028/NIST.SP.800-63b

    OpenJS Foundation. (2025). _Node.js crypto: scrypt_. https://nodejs.org/api/crypto.html

    OWASP Foundation. (2021). _OWASP Top 10: 2021_. https://owasp.org/Top10/

    OWASP Foundation. (2023). _Password storage cheat sheet_. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

    OWASP Foundation. (2023). _Session management cheat sheet_. https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html

    OWASP Foundation. (2023). _HTTP security response headers cheat sheet_. https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html

    OWASP Foundation. (2024). _CSV injection_. https://owasp.org/www-community/attacks/CSV_Injection

    Percival, C. (2009). _Stronger key derivation via sequential memory-hard functions_. BSDCan'09. https://www.tarsnap.com/scrypt/scrypt.pdf

    Saltzer, J. H., & Schroeder, M. D. (1975). The protection of information in computer systems. _Proceedings of the IEEE, 63_(9), 1278-1308. https://doi.org/10.1109/PROC.1975.9939

    Stallings, W., & Brown, L. (2018). _Computer security: Principles and practice_ (4.#super[a] ed.). Pearson.

    ZAP Dev Team. (2025). _ZAP baseline scan_. https://www.zaproxy.org/docs/docker/baseline-scan/
  ]
}
