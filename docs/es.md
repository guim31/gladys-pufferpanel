# PufferPanel

Sus servidores de juego de un [PufferPanel](https://www.pufferpanel.com/) en Gladys: su estado,
CPU, memoria y jugadores, un interruptor para arrancarlos y detenerlos, eventos de escena cuando un
servidor arranca o se detiene inesperadamente, acciones de escena y un widget del panel de control.
En casa o en un servidor alquilado: la API es la misma.

Probada con un PufferPanel 3.0.9 real (arranque, parada, reinicio, parada forzada, consola, un
fallo real, los jugadores de un servidor Minecraft simulado por un juego falso, no uno real). Sus comentarios son bienvenidos en
[GitHub](https://github.com/guim31/gladys-pufferpanel/issues).

## Requisitos

- Gladys Assistant 5.1 o posterior.
- **PufferPanel 3** accesible desde Gladys (PufferPanel 2 usa otras rutas y no está soportado).
- Un **cliente OAuth2** de su cuenta: en el panel, **Cuenta → Clientes OAuth2 → Crear**. Anote el
  **ID de cliente** y el **secreto**: el secreto solo se muestra una vez. El cliente actúa como su
  cuenta: ve sus servidores y los compartidos con usted, con sus permisos en cada uno (ver, estado,
  estadísticas, arrancar, detener, forzar, consola).

## Configuración

### Panel y cliente

- **Dirección del panel**: la dirección que abre en su navegador, con el puerto, p. ej.
  `http://192.168.1.20:8080` o `https://panel.example.com`.
- **ID de cliente** y **Secreto del cliente**: el cliente OAuth2 creado arriba.
- **Aceptar un certificado autofirmado**: solo para un panel en HTTPS sin certificado público.

Guarde: cada servidor de su cuenta aparece en la pestaña **Descubrimiento**, listo para añadirse.
**Probar la conexión** lista sus servidores y su estado.

### Control

Arrancar, detener y reiniciar siempre están permitidos, como en el panel. Dos órdenes arriesgadas
están desactivadas por defecto:

- **Permitir forzar la detención**: mata el proceso al instante, el juego pierde lo que no haya
  guardado.
- **Permitir comandos de consola**: una escena puede entonces escribir cualquier comando en la
  consola de un servidor, como un administrador.

### Lecturas

- **Intervalo de lectura**: 30 segundos por defecto. Cada lectura pide al panel la lista de
  servidores y, para cada uno, su estado; para un servidor en marcha, también su CPU y su memoria,
  las líneas nuevas de su consola y sus jugadores. PufferPanel no fija límite de solicitudes; el
  token del cliente se renueva cada hora.
- **Idioma de los nombres**: de las funciones de los dispositivos y de los textos que escribe la
  integración.

## Dispositivos

Un dispositivo por servidor, con:

- **Encendido**: un interruptor. Encendido mientras el servidor funciona o arranca; encenderlo
  arranca el servidor, apagarlo lo detiene limpiamente (el comando de parada de su plantilla, nunca
  una parada forzada). Tras una orden, el interruptor y el estado la muestran al instante, hasta que
  el panel la confirma.
- **Estado**: En marcha, Arrancando, Deteniéndose, Detenido, Instalando, Inaccesible (el panel o el
  nodo del servidor no responde).
- **CPU**: como la cuenta el panel, 100 % es un núcleo, mostrada hasta 400 %.
- **Memoria**: la memoria del proceso del servidor, en megabytes.
- **Jugadores**: solo para un servidor cuyos jugadores el panel puede consultar (un servidor
  Minecraft con su dirección y su puerto); 0 cuando está detenido.

La CPU y la memoria se envían a Gladys como mucho una vez por minuto, y al instante en un arranque
o una parada. El identificador del servidor, su nodo y su plantilla están en los parámetros del
dispositivo. La insignia del dispositivo distingue un panel en casa de un panel en Internet, y
muestra un punto rojo cuando el panel o el nodo no responde.

## Widget del panel de control

**Servidores de juego**: sin servidor elegido, una casilla con los servidores en marcha y una lista
de sus servidores con su estado, CPU, memoria y jugadores (nueve, luego un recuento). Con un
servidor elegido en la configuración del widget: su estado, CPU, memoria y jugadores, los nombres
de los jugadores y los botones adecuados a su estado: **Arrancar**, o **Reiniciar** y **Detener**
(con confirmación). **Forzar** aparece cuando está permitido en la configuración y una parada tarda.
Dos ajustes ocultan los botones (una tableta solo de visualización) y los nombres de los jugadores.

## Disparadores de escena

Cada uno puede limitarse a un servidor, y da el nombre del servidor, su nodo y su dispositivo.

- **Un servidor de juego ha arrancado**: está en marcha, tras un arranque, un reinicio o un fallo.
- **Un servidor de juego se ha detenido inesperadamente**: su proceso terminó sin ninguna orden de
  parada (un fallo), aunque el panel lo haya reiniciado al instante (reinicio automático tras un
  fallo). El reinicio activa entonces también **Un servidor de juego ha arrancado**.

Cómo se reconoce: el panel escribe en la consola del servidor cada arranque, cada final y cada
orden (parada, parada forzada, reinicio), sea quien sea el autor: Gladys, el panel, una tarea
programada. Una ejecución que termina sin orden desde su arranque es inesperada. Un comando de
parada escrito en la consola (`stop`, `quit`, `exit`…) cuenta como orden; un juego detenido desde
dentro (un administrador en el juego, un plugin) cuenta como inesperado. Sin el permiso de leer la
consola, una parada cuenta como inesperada salvo si la ordenó Gladys: **Probar la conexión** indica
su caso.

## Acciones de escena

- **Arrancar un servidor de juego**, **Detener un servidor de juego** (parada limpia), **Reiniciar
  un servidor de juego**.
- **Forzar la detención de un servidor**: solo si está permitido en la configuración.
- **Enviar un comando de consola**: solo si está permitido en la configuración, a un servidor en
  marcha, p. ej. `say ¡A comer!`.
- **Leer un servidor de juego**: lo lee ahora y da a los pasos siguientes si está en marcha, su
  estado, CPU, memoria y jugadores, p. ej. para un mensaje o un «Continuar solo si» sobre En marcha.

Una orden rechazada (servidor desconocido, detenido, opción desactivada, panel inaccesible) muestra
su motivo en rojo.

## Ejemplos de escenas

- **El servidor de los niños a la hora de dormir**: a las 21 h los días de colegio, **Enviar un
  comando de consola** `say ¡El servidor se detiene en 5 minutos!`, esperar 5 minutos, **Detener un
  servidor de juego**.
- **Aviso de fallo**: disparador **Un servidor de juego se ha detenido inesperadamente** → enviarme
  un mensaje con el nombre del servidor.
- **Listo para jugar**: un botón del panel de control arranca el servidor; disparador **Un servidor
  de juego ha arrancado** → poner en verde las luces del escritorio y enviar un mensaje con el
  nombre del servidor.

## Solución de problemas

- **«ID de cliente o secreto rechazado»**: el cliente fue eliminado, o el secreto se copió mal: cree
  un nuevo cliente en **Cuenta → Clientes OAuth2**.
- **«panel inaccesible»**: compruebe la dirección y el puerto (8080 por defecto) desde la máquina de
  Gladys; un panel detrás de una página de inicio de sesión no se puede leer.
- **«fallo HTTPS»**: un panel en HTTP simple (por defecto) necesita una dirección en `http://`; un
  panel en HTTPS sin certificado público necesita **Aceptar un certificado autofirmado**.
- **«no encontrado en el panel (se necesita PufferPanel 3)»**: un PufferPanel 2, o un servidor
  eliminado.
- **Estado «Inaccesible»**: el panel responde pero no alcanza el nodo del servidor.
- **Ningún servidor en la pestaña Descubrimiento**: su cuenta no ve ningún servidor.
- PufferPanel a veces ignora un arranque, o el arranque de un reinicio, enviado mientras termina aún
  la ejecución anterior: la integración lo envía de nuevo una vez, unos segundos después. Si el
  servidor sigue sin arrancar, el estado vuelve a **Detenido** a los 90 segundos.
- Los registros de la integración (Integraciones → PufferPanel → Registros) dicen qué falló;
  `LOG_LEVEL=debug` muestra cada lectura.

## Límites

- Lecturas cada 30 segundos como mínimo: los eventos llegan en la lectura siguiente.
- Jugadores solo donde el panel puede consultarlos (Minecraft); los nombres son la muestra que da el
  juego (12 como máximo).
- Hasta 500 servidores por cliente.
- Ni archivos, ni copias de seguridad, ni tareas programadas, ni usuarios: de eso se encarga el
  panel.
- Sin relación con PufferPanel.

## Créditos

PufferPanel es obra del equipo de PufferPanel (Apache 2.0). La API se leyó en su código fuente y se
comprobó con un panel real. Código bajo licencia Apache 2.0, en el
[repositorio de la integración](https://github.com/guim31/gladys-pufferpanel).
