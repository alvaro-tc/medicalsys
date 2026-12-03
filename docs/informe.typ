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
  #v(1cm)
  #image("img/ucb.svg", width: 4.2cm)
  #v(1cm)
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
  #block(width: 12cm, {
    set align(left)
    set text(size: 10.5pt)
    grid(columns: (3.4cm, 1fr), row-gutter: 0.55cm,
      text(fill: gris)[Docente], [Mgr. Ing. Lourdes Peredo Quiroga],
      text(fill: gris)[Integrantes], [Nombre Apellido Apellido \ Nombre Apellido Apellido \ Nombre Apellido Apellido],
      text(fill: gris)[Gestión], [II/2026],
    )
  })
  #v(1cm)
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

Este documento describe la reingeniería de seguridad que aplicamos sobre esa base siguiendo el temario de SIS 321. Explicamos qué hace el sistema y qué problemas resuelve, y después los controles que incorporamos: gestión de usuarios y roles desde la propia aplicación, matriz de accesos editable, políticas de contraseña, segregación de funciones, bitácora inmutable, evaluación frente al OWASP Top 10 y un escaneo con OWASP ZAP antes y después de las correcciones.

// ═════════════ 3. NOMBRE Y DESCRIPCIÓN ═════════════
= Nombre y descripción del sistema

MedicalSys es una aplicación web clínica multiorganización. Una sola instalación atiende a varias clínicas o centros médicos y cada uno ve únicamente sus propios datos. Los roles de plataforma trabajan sobre todas las organizaciones, pero sin acceso a información de pacientes.

El sistema cubre el recorrido completo de una consulta. El paciente se registra en recepción y se le agenda una cita con un profesional disponible. El médico abre un encuentro, registra signos vitales, diagnósticos CIE 10 y recetas, y al terminar lo firma. Desde ese momento el encuentro queda inmutable y cualquier corrección se hace con un addendum. Los pacientes tienen un portal propio desde el cual autorizan o revocan el acceso de otros centros a sus datos.

#captura("inicio.png", [Pantalla de inicio del rol Médico.])

// ═════════════ 4. OBJETIVO ═════════════
= Objetivo del sistema

Dar a clínicas y centros médicos pequeños una herramienta única para gestionar la agenda, el registro de pacientes y la historia clínica electrónica, de modo que cada profesional encuentre la información del paciente en un solo lugar y la organización tenga control sobre quién la consulta y la modifica.

// ═════════════ 5. TECNOLOGÍA ═════════════
= Tecnología utilizada

#table(columns: (3.2cm, 1fr),
  table.header([Capa], [Tecnología]),
  [Backend], [Node.js 22 con Fastify 5.],
  [Base de datos], [PostgreSQL.],
  [Validación], [zod 4 para validar todo lo que entra por la API.],
  [Frontend], [React 19 y Vite.],
  [Análisis], [OWASP ZAP 2.17.1.],
)

// ═════════════ 6. PROBLEMAS ═════════════
= Problemas o necesidades que resuelve

- Agenda dispersa. Las citas se llevaban en papel o en hojas de cálculo, con choques de horario y sin control de consultorios ni equipos. El sistema valida la disponibilidad del profesional, sus horarios y ausencias, y los recursos físicos, incluido el tiempo de esterilización.
- Historia clínica fragmentada. Cada médico guardaba sus notas por separado. Ahora hay un expediente único por paciente con alergias, antecedentes, encuentros, diagnósticos, recetas y estudios.
- Registros clínicos editables sin rastro. Un encuentro firmado no se puede modificar, y eso lo impide un _trigger_ en la base de datos, no solo la interfaz.
- Pacientes que se atienden en varios centros. El acceso entre organizaciones requiere el consentimiento del paciente, que lo da desde su portal o dictando un código de seis dígitos.
- Nadie sabe quién vio qué. Toda lectura de datos clínicos, toda escritura y todo acceso denegado queda en una bitácora que no se puede alterar.

// ═════════════ 7. FUNCIONALIDAD ═════════════
= Funcionalidad del sistema

#table(columns: (3.1cm, 1fr),
  table.header([Módulo], [Funciones principales]),
  [Organización], [Datos de la organización, sucursales con una sola casa matriz, tarifario de prestaciones, plan y consumo.],
  [Plataforma], [Alta de organizaciones, cambio de plan, activación y suspensión.],
  [Usuarios], [Alta, edición, baja, reactivación, desbloqueo y reinicio de acceso.],
  [Roles], [Alta y edición de roles, matriz de permisos, comparación, asignación con vigencia y revocación.],
  [Pacientes], [Registro, búsqueda, detección de duplicados y acceso entre centros.],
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

+ #item[Roles.] Antes el sistema contaba con pocos roles fijos y no había gestión de roles: la plataforma no permitía crear roles nuevos ni asignarles permisos, y cualquier cambio obligaba a tocar el código. Ahora los roles se crean y editan desde la aplicación sobre 31 permisos granulares de la forma `area.funcion`, y ningún rol accede a todo.
+ #item[Segregación de funciones.] Antes una misma persona podía administrar accesos y además auditar o ver historias clínicas. Ahora se configuran roles incompatibles y conflictos a nivel de permiso, que el servidor valida en cada asignación y en cada cambio de un rol.
+ #item[Delegación.] Antes cualquier administrador podía asignar cualquier rol, incluso a sí mismo. Ahora cada rol tiene una lista de roles que puede asignar y nadie gestiona sus propios roles.
+ #item[Asignaciones con vigencia.] Antes los accesos quedaban activos para siempre. Ahora cada asignación tiene fecha de inicio, fecha de fin, revocación y nivel de información protegida de 0 a 3.
+ #item[Código de usuario.] Antes los identificadores eran libres y poco uniformes. Ahora cada cuenta recibe un código estándar `USR-00000` en el alta.
+ #item[Contraseñas.] Antes se aceptaban contraseñas débiles, sin vencimiento y que podían repetirse. Según lo avanzado en la materia, ahora toda contraseña, ya sea al crear un usuario, al reiniciar su acceso o al cambiarla, debe cumplir tres condiciones: una longitud mínima de 12 caracteres; una complejidad que exige mayúscula, minúscula, número y carácter especial; y un tiempo de vida útil de 3 meses (90 días), pasado el cual el sistema obliga a cambiarla. A esto se suma el historial de contraseñas: una contraseña no puede reutilizarse durante 5 ciclos de cambio, es decir, la nueva no puede coincidir con ninguna de las 5 últimas. En conjunto, estas medidas evitan que las contraseñas puedan ser vulneradas por adivinación, ataques de diccionario o fuerza bruta, y limitan el tiempo durante el cual una contraseña filtrada sigue siendo útil. La validación puede revisarse en el código: #link(repo + "/blob/main/backend/src/db.js#L27")[`backend/src/db.js`] (longitud y complejidad) y #link(repo + "/blob/main/backend/src/app.js#L56-L57")[`backend/src/app.js`] (vida útil e historial).
+ #item[Bloqueo de cuenta.] Antes no había límite de intentos en el inicio de sesión. Ahora la cuenta se bloquea al tercer intento fallido y el desbloqueo o reinicio exige verificar la identidad.
+ #item[Autorización en el servidor.] Antes bastaba ocultar un botón, pero la API podía llamarse directamente. Ahora cada ruta del backend exige su permiso y cada consulta se aísla por organización.
+ #item[Auditoría.] Antes no quedaba evidencia de quién vio o cambió un dato. Ahora existe un registro de auditoría para que un auditor pueda ver todos los cambios: quién los hizo, cuándo, sobre qué dato y con qué valor anterior y nuevo. El registro no se puede modificar ni borrar e incluye también los accesos denegados.
+ #item[Validación de entrada.] Antes había riesgo de inyección SQL y de datos malformados en la base. Ahora todas las rutas validan su entrada con esquemas zod y las consultas son parametrizadas.

// ═════════════ 9. ESQUEMA DE SEGURIDAD ═════════════
= Esquema de seguridad

== Gestión de usuarios

El módulo Usuarios permite el alta, la modificación, la baja lógica y la reactivación de cuentas. La baja nunca borra el registro: la cuenta queda inactiva, sus sesiones se cierran en el acto y el historial se conserva para auditoría.

- Alta. Se registra nombre, correo, documento, teléfono y el rol inicial con su vigencia. El sistema asigna el código de usuario y genera una contraseña temporal aleatoria de 12 caracteres, que se muestra una sola vez y debe cambiarse en el primer ingreso. También controla el límite de usuarios del plan contratado.
- Modificación. La bitácora guarda el valor anterior y el nuevo de cada campo.
- Baja y reactivación. Cambian el estado de la cuenta; la baja elimina las sesiones abiertas.
- Restricción. Un operador solo gestiona cuentas cuyos roles él puede asignar, y nunca la suya.

=== Formato del código de usuario

Cada cuenta recibe un código con el formato `USR-NNNNN`, cinco dígitos con ceros a la izquierda tomados del identificador interno, por ejemplo `USR-00006`. El código es único, no cambia durante la vida de la cuenta y aparece en el listado y en la ficha. El correo electrónico sigue siendo la credencial de acceso, de modo que el código puede mostrarse en reportes sin revelar el dato con el que se inicia sesión.

#captura("usuarios.png", [Listado de usuarios visto por el Oficial de Seguridad, con el código de cada cuenta.])

#captura("usuario-detalle.png", [Ficha de una cuenta: código, intentos fallidos, último cambio de contraseña y acciones de edición, reinicio y baja.])

== Gestión de roles y matriz de accesos

La gestión de roles es un módulo más de la aplicación. Un usuario con el permiso `roles.manage` crea, edita y elimina roles, salvo los roles base del sistema, y marca sus permisos en una matriz. Nada de esto requiere tocar el código ni la base de datos.

Cada funcionalidad del backend exige un permiso propio. Registrar signos vitales (`clinical.vitals`) es independiente de escribir diagnósticos (`clinical.write`) y de firmar (`clinical.sign`). Así Enfermería registra signos vitales sin poder firmar un encuentro, y un Pasante consulta el expediente sin poder recetar.

#captura("roles.png", [Listado de roles. Los roles globales trabajan sobre todas las organizaciones.])

#captura("matriz.png", [Matriz de roles editable. Las filas deshabilitadas son los roles propios del operador o roles que él no gestiona.])

=== Reglas que la matriz hace cumplir

+ Delegación sin niveles. La tabla `role_assignable` indica qué roles puede asignar cada rol. El Oficial de Seguridad asigna roles de la organización; el Administrador de organización solo asigna roles clínicos y de recepción. Ninguno puede tocar sus propios roles.
+ Roles incompatibles. La tabla `role_conflicts` impide combinar, por ejemplo, Auditor interno con Oficial de Seguridad, o Paciente con Médico.
+ Conflictos de permisos. Aunque alguien arme un rol nuevo a medida, el servidor rechaza cualquier combinación que junte administración de accesos con auditoría o con historia clínica, o plataforma con datos de pacientes. La validación corre al guardar la matriz y revisa también a cada persona que ya tiene el rol.
+ Vigencia. Cada asignación tiene fecha de inicio y de fin. Las programadas todavía no dan permisos y las vencidas dejan de darlos sin intervención manual.

=== Plantilla de la matriz de accesos

La plantilla de la matriz de roles y accesos se mantiene en Excel (`Matriz de Roles.xlsx`). Cada fila es un rol del sistema, cada columna un recurso agrupado por módulo y la última columna indica el modelo de control de acceso que sigue el rol: MAC, DAC o RBAC.

#figure(
  box(stroke: 0.5pt + borde, image("img/matriz-roles.png", width: 100%)),
  caption: [Plantilla de la matriz de roles y accesos.],
)

== Gestión de contraseñas

#table(columns: (3.4cm, 1fr),
  table.header([Política], [Implementación]),
  [Complejidad y longitud], [Mínimo 12 caracteres con al menos una mayúscula, una minúscula, un número y un carácter especial. Se valida en el servidor al guardar cualquier contraseña, por lo que aplica al crear usuarios, al reiniciar el acceso y al cambiarla (#link(repo + "/blob/main/backend/src/db.js#L25-L33")[ver en el repositorio]).],
  [Tiempo de vida útil], [3 meses (90 días). Al iniciar sesión con una contraseña más antigua, el sistema marca la cuenta para cambio obligatorio y registra el evento `contraseña_vencida` (#link(repo + "/blob/main/backend/src/app.js#L56-L68")[ver en el repositorio]).],
  [Historial de contraseñas], [No se puede reutilizar una contraseña durante 5 ciclos de cambio: la nueva no puede coincidir con ninguna de las 5 últimas. Los hashes anteriores se guardan en la tabla `password_history` y el intento rechazado queda registrado (#link(repo + "/blob/main/backend/src/app.js#L95-L110")[ver en el repositorio]).],
  [Bloqueo], [Al tercer intento fallido consecutivo la cuenta se bloquea y se registra un evento crítico. Un ingreso correcto reinicia el contador.],
  [Desbloqueo], [Solo un operador con `users.manage` que gestione los roles de la persona. Debe verificar la identidad con el documento o el correo registrado; un fallo de verificación también queda en la bitácora.],
  [Reinicio], [Genera una nueva contraseña temporal, desbloquea la cuenta, pone a cero los intentos y cierra todas sus sesiones.],
  [Contraseña temporal], [Aleatoria, de 12 caracteres, generada con `crypto.randomInt`. Mientras no se cambie, la API solo responde a las rutas de cambio de contraseña y cierre de sesión.],
  [Cifrado], [scrypt (N = 16384, r = 8, p = 1, salida de 32 bytes) con sal aleatoria de 16 bytes por usuario. Se almacena `sal:hash` en hexadecimal y se compara en tiempo constante con `timingSafeEqual`.],
  [Gestor de contraseñas], [Las contraseñas temporales que entrega el sistema se guardan en Bitwarden, en una colección del equipo de seguridad, hasta entregarlas al titular, y se eliminan cuando este define la suya.],
)

#captura("cambio-clave.png", [Usuario con contraseña temporal: el sistema obliga a cambiarla antes de mostrar cualquier otra pantalla.])

== Usuario con rol de OSI

El rol Oficial de Seguridad (`security_officer`) es global y tiene solo cuatro permisos: `users.read`, `users.manage`, `roles.assign` y `roles.manage`. Administra cuentas y roles de todas las organizaciones, pero no ve la bitácora, que corresponde a los auditores, ni la historia clínica. Esa separación la impone el servidor, de modo que ni siquiera editando la matriz se le pueden sumar permisos de auditoría.

#table(columns: (4cm, 1fr),
  table.header([Dato], [Valor]),
  [Usuario (correo)], [`seguridad@medicalsys.bo`],
  [Contraseña], [`Medical2026!`],
  [Código de usuario], [`USR-00002`],
  [Nombre], [Raúl Seguridad],
)

Estas credenciales corresponden a la base de demostración. En el despliegue público se cambian en el primer ingreso y se guardan en el gestor de contraseñas del equipo.

#captura("login.png", [Pantalla de ingreso. El acceso es por correo electrónico.])

// ═════════════ 10. PRINCIPIOS ═════════════
= Principios de diseño seguro y reglas de oro

#table(columns: (3.4cm, 1fr),
  table.header([Principio], [Cómo se aplica en MedicalSys]),
  [Segregación de roles], [Administrar accesos, auditar y atender pacientes son funciones separadas. El servidor lo valida al asignar un rol y al editar la matriz.],
  [Mínimo privilegio], [31 permisos granulares. Cada rol recibe solo lo necesario: Laboratorio ve pacientes y estudios, nada más. El nivel de información protegida limita además qué datos clínicos ve cada asignación.],
  [Menor asombro], [El menú muestra solo lo que el usuario puede hacer. Los mensajes de error están en español y dicen la causa, por ejemplo "Sus roles no le permiten asignar el rol Médico", sin revelar datos internos.],
  [Mecanismo menos común], [Cada usuario tiene su propia sesión con un token aleatorio de 256 bits. No hay cuentas compartidas ni credenciales comunes entre módulos.],
  [Seguridad por defecto], [Una cuenta nueva nace con contraseña temporal y cambio obligatorio. Una ruta nueva exige sesión salvo que se marque como pública. Un rol nuevo nace sin permisos.],
  [Mediación completa], [Un _hook_ global valida la sesión en cada petición a la API y los permisos se recalculan desde la base en cada una. No se confía en lo que la interfaz oculta.],
  [Economía del mecanismo], [Una sola función para autorizar, una para registrar en la bitácora y una para aislar por organización.],
)

Reglas de oro de OWASP aplicadas: validar toda entrada en el servidor, no confiar en el cliente, usar consultas parametrizadas, guardar contraseñas con un algoritmo lento y con sal, registrar los eventos de seguridad, fallar de forma segura (los errores internos devuelven "Error interno" y el detalle queda solo en el registro del servidor) y mantener las sesiones en cookies `HttpOnly`.

// ═════════════ 11. OWASP TOP TEN ═════════════
= Evaluación OWASP Top 10

Evaluamos el sistema contra el OWASP Top 10 de 2021. Para no repetir lo que ya cubren los puntos de usuarios, roles y contraseñas, las dos correcciones que presentamos en esta sección son A03 Inyección y A01 Control de acceso roto, en su variante de acceso a registros de otra organización.

#table(columns: (4.2cm, 1fr, 2.1cm),
  table.header([Categoría], [Situación en MedicalSys], [Estado]),
  [A01 Control de acceso roto], [Permiso por ruta y filtro por organización en cada consulta. Un usuario de otra organización recibe 404.], [Corregido],
  [A02 Fallas criptográficas], [scrypt con sal; HSTS para forzar HTTPS en el despliegue.], [Mitigado],
  [A03 Inyección], [SQL parametrizado, validación zod, neutralización de fórmulas en el CSV exportado.], [Corregido],
  [A04 Diseño inseguro], [Reglas críticas en la base de datos y segregación de funciones.], [Mitigado],
  [A05 Configuración incorrecta], [Cabeceras de seguridad HTTP; ver secciones 12 y 13.], [Corregido],
  [A06 Componentes vulnerables], [Pocas dependencias directas; `npm audit` sin hallazgos.], [Mitigado],
  [A07 Fallas de autenticación], [Ver sección 9.3.], [Corregido],
  [A08 Integridad de datos], [Bitácora encadenada por hash y verificable.], [Mitigado],
  [A09 Registro y monitoreo], [Ver sección 14.], [Corregido],
  [A10 SSRF], [El servidor no hace peticiones salientes a direcciones que indique el usuario.], [No aplica],
)

== A03 Inyección

Vulnerabilidad. Si una búsqueda arma el SQL concatenando el texto del usuario, una entrada como `' OR 1=1 --` devuelve pacientes de otras organizaciones. Y si la bitácora se exporta a CSV sin escapar, un detalle que empiece con `=` se ejecuta como fórmula al abrir el archivo en Excel, lo que se conoce como _CSV injection_.

Corrección. El acceso a datos pasa por Prisma, que envía cada valor como parámetro y nunca dentro del texto SQL; los reportes con SQL propio usan `$queryRawUnsafe` con parámetros posicionales. Los únicos valores que se interpolan son números convertidos con `Number()` y fechas generadas por el propio servidor. Los cuerpos de petición pasan por esquemas zod. En la exportación cada celda va entre comillas y las que empiezan con `=`, `+`, `-` o `@` reciben un apóstrofo delante.

```js
// audit.js: exportación CSV
const cell = v => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;        // neutraliza fórmulas
  return `"${s.replace(/"/g, '""')}"`;
};
// patients.js: búsqueda parametrizada (Prisma envía el valor aparte del SQL)
await all(`SELECT ... FROM patients p WHERE ${orgScope(req,'p')} AND p.doc_number ILIKE ?`, `%${q}%`);
```

== A01 Acceso a registros de otra organización

Vulnerabilidad. Si una ruta como `/api/patients/:id` busca el registro solo por su identificador, un recepcionista del Centro Médico Norte puede cambiar el número en la dirección y leer pacientes de la Clínica San Gabriel.

Corrección. Las consultas de listado incluyen siempre el filtro de la organización del usuario, y las lecturas por identificador pasan por `owned(req, tabla, id)`, que responde 404 si el registro pertenece a otra organización. Responder 404 en lugar de 403 evita confirmar que el registro existe. Para atender a un paciente de otro centro hacen falta el permiso `patients.cross` y el consentimiento del paciente.

```js
export async function owned(req, table, id) {
  const row = await db()[table].findUnique({ where: { id: idOf(id) } });
  if (!row || (!req.user.global && row.org_id !== undefined
               && row.org_id !== req.user.org_id)) fail(404, 'No encontrado');
  return row;
}
```

Ambos casos están cubiertos por la batería `backend/test/security.test.js`.

// ═════════════ 12. ESCANEO ═════════════
= Escaneo de vulnerabilidades con OWASP ZAP

Usamos OWASP ZAP 2.17.1 en su imagen oficial de Docker, con el escaneo base (_baseline_): un recorrido automático del sitio seguido de un análisis pasivo de cada respuesta. El objetivo fue la versión de producción del sistema, es decir, el frontend compilado servido por el propio backend.

```bash
docker run --rm -v "$PWD/docs/zap:/zap/wrk:rw" -t ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py -t http://host.docker.internal:3000 -r zap-antes.html -J zap-antes.json
```

El primer escaneo no encontró vulnerabilidades de riesgo alto. Encontró tres de riesgo medio, cinco de riesgo bajo y tres informativas, todas relacionadas con la configuración de las respuestas HTTP. El reporte completo está en `docs/zap/zap-antes.html`.

#table(columns: (1fr, 2cm, 2.2cm),
  table.header([Alerta], [Riesgo], [Instancias]),
  [Content Security Policy (CSP) Header Not Set], [Medio], [3],
  [Missing Anti-clickjacking Header], [Medio], [1],
  [Sub Resource Integrity Attribute Missing], [Medio], [3],
  [Cross-Origin-Embedder-Policy Header Missing or Invalid], [Bajo], [3],
  [Cross-Origin-Opener-Policy Header Missing or Invalid], [Bajo], [3],
  [Cross-Origin-Resource-Policy Header Missing or Invalid], [Bajo], [5],
  [Permissions Policy Header Not Set], [Bajo], [4],
  [X-Content-Type-Options Header Missing], [Bajo], [5],
  [Information Disclosure, Suspicious Comments], [Informativo], [1],
  [Modern Web Application], [Informativo], [3],
  [Storable but Non-Cacheable Content], [Informativo], [5],
)

#captura("zap-antes.png", [Resumen del primer reporte de OWASP ZAP.])

// ═════════════ 13. CONTROLES ═════════════
= Controles aplicados y nuevo escaneo

Corregimos todas las alertas de riesgo medio y bajo con dos cambios.

El primero agrega las cabeceras de seguridad a todas las respuestas desde un único _hook_ de Fastify, sin dependencias nuevas. La política de contenido solo permite recursos del propio origen y prohíbe que la aplicación se muestre dentro de un marco ajeno.

```js
// app.js
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; " +
    "img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; " +
    "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};
app.addHook('onSend', async (req, reply) => { reply.headers(SECURITY_HEADERS); });
```

El segundo cambio elimina las peticiones a terceros. Las fuentes tipográficas se cargaban desde Google Fonts sin atributo de integridad, lo que originaba la alerta de SRI. Ahora se sirven desde `frontend/public/fonts`. El pequeño script que aplica el tema claro u oscuro pasó de estar dentro del HTML a un archivo propio (`theme.js`), lo que permite una CSP sin `unsafe-inline`.

Después de los cambios volvimos a correr el mismo escaneo sobre una instancia con la versión corregida, levantada en el puerto 3001. Verificamos además en el navegador que ninguna pantalla genera errores de CSP y que las 36 pruebas automáticas siguen pasando.

#table(columns: (1fr, 1.8cm, 1.8cm, 2.2cm),
  table.header([Alerta], [Riesgo], [Antes], [Después]),
  [Content Security Policy (CSP) Header Not Set], [Medio], [3], [Resuelta],
  [Missing Anti-clickjacking Header], [Medio], [1], [Resuelta],
  [Sub Resource Integrity Attribute Missing], [Medio], [3], [Resuelta],
  [Cross-Origin-Embedder-Policy], [Bajo], [3], [Resuelta],
  [Cross-Origin-Opener-Policy], [Bajo], [3], [Resuelta],
  [Cross-Origin-Resource-Policy], [Bajo], [5], [Resuelta],
  [Permissions Policy Header Not Set], [Bajo], [4], [Resuelta],
  [X-Content-Type-Options Header Missing], [Bajo], [5], [Resuelta],
)

El segundo escaneo terminó sin alertas de riesgo alto, medio ni bajo, con 65 reglas superadas frente a 59 del primero. Solo quedan las tres alertas informativas, que no representan una vulnerabilidad: un comentario dentro del JavaScript compilado de React, el aviso de que el sitio es una aplicación de una sola página y una sugerencia sobre caché. El reporte completo está en `docs/zap/zap-despues.html`.

#captura("zap-despues.png", [Resumen del segundo reporte de OWASP ZAP, después de aplicar los controles.])

// ═════════════ 14. LOGS ═════════════
= Logs

Todos los eventos se guardan en la tabla `audit_log`, que funciona como bitácora encadenada: cada fila guarda el hash SHA 256 de la fila anterior junto con sus propios campos. Un _trigger_ de PostgreSQL impide `UPDATE` y `DELETE`, y el módulo de Auditoría recorre la cadena para detectar cualquier alteración hecha por fuera de la aplicación.

Cada evento registra fecha y hora, usuario, organización, paciente si corresponde, área, acción, resultado (`ok`, `denied` o `error`), severidad (`info`, `warning` o `critical`), detalle y dirección IP. El campo `area` separa los dos tipos de registro que pide el proyecto.

=== Log de aplicación

Áreas `clinical`, `agenda`, `patients`, `studies`, `org`, `portal` y `sistema`. Registra la creación, firma, anulación y addendum de encuentros; la lectura del expediente de un paciente; recetas y órdenes de estudio; alta y reprogramación de citas; cambios en el tarifario y en la organización; y los errores internos, con severidad crítica.

=== Log de usuario y seguridad

Áreas `auth`, `seguridad` y `acceso`. Registra inicio y cierre de sesión, intentos fallidos con su número, bloqueo de cuenta con severidad crítica, desbloqueo y reinicio de acceso, cambios de contraseña y contraseñas repetidas rechazadas, contraseñas vencidas, alta, baja, asignación y revocación de roles, y todo acceso denegado.

```js
// app.js: bloqueo al tercer intento
if (n >= MAX_FAILED) await audit(req, { area: 'auth', action: 'bloqueo', result: 'denied',
  severity: 'critical', username, org_id: u.org_id, detail: `${n} intentos fallidos` });
```

#captura("auditoria.png", [Módulo de Auditoría con el rol Auditor interno: filtros, resumen, verificación de integridad y exportación.])

Además, Fastify escribe un registro técnico del servidor, con nivel configurable mediante `LOG_LEVEL`, donde quedan las trazas de los errores internos. Esas trazas nunca se envían al cliente.

// ═════════════ 15. ENLACES ═════════════
= Enlaces

#table(columns: (4cm, 1fr),
  table.header([Recurso], [Enlace]),
  [Código fuente], [#link(repo)],
  [Sistema en línea], [https://medicalsys.ejemplo.com],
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
