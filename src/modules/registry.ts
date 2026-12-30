/** src/modules/registry.ts
 *
 * Fuente única de verdad para "qué módulos tiene el ERP" — ver
 * docs/adr/0002-contrato-de-modulo.md. Antes de este archivo, un módulo se
 * registraba a mano en 5 lugares que nadie sincronizaba (enum de Postgres,
 * MODULOS_ERP en platform.schema.ts, routes/index.ts, Sidebar.tsx,
 * App.tsx) — así fue como Equipos/Checklists/IPERC terminaron con backend
 * completo pero invisibles en el cliente.
 *
 * De acá se derivan: MODULOS_ERP (platform.schema.ts), el montaje de
 * rutas (routes/index.ts) y la lista de tablas de backup/restore
 * (platformBackup.service.ts). El enum `modulo_erp` de Postgres sigue
 * existiendo aparte (da un CHECK real a nivel de base de datos que este
 * archivo no puede dar) — tests/module-registry.test.ts falla si alguna
 * vez este array y el enum divergen.
 *
 * Agregar un módulo nuevo: ver el checklist en el ADR. En resumen, un
 * `ModuloDefinicion` acá + una migración que sume el valor al enum
 * `modulo_erp` (y le dé RLS a sus tablas) son los dos únicos lugares que
 * hace falta tocar a mano.
 *
 * ── Orden del array: importa, no es solo estético ────────────────────────
 * `platformBackup.service.ts` concatena las `tablas` de todos los módulos
 * EN ESTE ORDEN para el INSERT de un restore -- padres antes que hijos
 * (ver ADR sección 2), y `restaurarTablas()` NO usa
 * `SET CONSTRAINTS ALL DEFERRED` -- el orden real importa, no es solo una
 * guía de lectura. Encadenado hoy: `equipos` antes que `combustible`
 * (combustible_despachos.equipo_id, Fase B, migrations/0062) e `iperc`
 * antes que `ordenes_trabajo` (FK a ambos), `ordenes_trabajo` antes que
 * `repuestos` (repuestos_movimientos.orden_trabajo_id) y antes que
 * `documentos` (documentos.orden_trabajo_id). `mantenimiento` va DESPUÉS de
 * `ordenes_trabajo` porque sus servicios programados apuntan a una orden
 * (mantenimiento_programaciones.orden_trabajo_id, 0213). `repuestos` se movió de la
 * posición 1 a después de `ordenes_trabajo`, y `equipos` de después de
 * `combustible` a antes, cada uno en el PR que agregó el vínculo que lo
 * exigía -- nada más depende de que estén temprano, así que no rompió nada.
 */
import dashboardRoutes from "./dashboard/dashboard.routes";
import repuestosRoutes from "./repuestos/repuestos.routes";
import combustibleRoutes from "./combustible/combustible.routes";
import documentosRoutes from "./documentos/documentos.routes";
import equiposRoutes from "./equipos/equipos.routes";
import viajesRoutes from "./viajes/viajes.routes";
import checklistsRoutes from "./checklists/checklists.routes";
import ipercRoutes from "./iperc/iperc.routes";
import ordenesTrabajoRoutes from "./ordenes_trabajo/ordenes_trabajo.routes";
import mantenimientoRoutes from "./mantenimiento/mantenimiento.routes";
import fatigaRoutes from "./fatiga/fatiga.routes";
import firmasRoutes from "./firmas/firmas.routes";
import proveedoresRoutes from "./proveedores/proveedores.routes";
import type { ModuloDefinicion } from "./types";

export const MODULOS: ModuloDefinicion[] = [
  {
    // Gestión operacional de flota: el módulo central. Hoy lo componen
    // Registro de unidades (lo que antes era "Equipos") y, como módulo propio
    // que cuelga de este, Viajes. Era `equipos` hasta la migración 0165
    // (ALTER TYPE ... RENAME VALUE): las filas de tenant_modulos/usuario_modulos
    // siguen siendo las mismas.
    id: "flota",
    label: "Gestión operacional de flota",
    icono: "🚜",
    version: "v1",
    // Reparte el rollout como Combustible: `viajes` ya lo hace y, sin esto, con
    // un porcentaje parcial alguien vería Viajes sin Flota (y al revés), y la
    // pantalla de Viajes no podría elegir la unidad.
    bucketDe: "combustible",
    // Las rutas de la unidad usan los lugares de Viajes; la sugerencia de consumo y el correo de
    // topes son de Combustible. Sin ellos, Registro de unidades funciona igual.
    opcionales: ["viajes", "combustible"],
    // La URL NO cambia: Combustible, Checklists, Órdenes de Trabajo y la cola
    // offline de los celulares ya llaman a /api/erp/equipos. El id gobierna
    // el acceso (requireModulo, cuotas, enum); la ruta, solo dónde se monta.
    ruta: "equipos",
    router: equiposRoutes,
    // El MAESTRO de unidades (`equipos` y sus lecturas `equipo_lecturas`) y el grifo interno del equipo (0097) NO
    // son de este módulo: son tablas base de la empresa y viven en platformBackup.service.ts, que se restaura
    // antes que cualquier módulo. «Registro de unidades» es una de las puertas al maestro (la otra es «Equipos»
    // de Mantenimiento); aquí quedan solo las tablas propias de Flota, que cuelgan del equipo.
    tablas: [
      // Historial de conductor (0126): cascadea desde el equipo, no necesita raíz.
      {
        nombre: "equipo_conductores",
        pk: "serial",
        fks: { equipo_id: "equipos", usuario_id: "usuarios", cerrado_por: "usuarios" },
      },
    ],
    // El equipo se vacía como tabla base, después de todos los módulos: el historial de conductor cascadea.
    raices: [],
    cuota: { tabla: "equipos", porDefecto: 2_000 },
    // Las lecturas del medidor (0187) crecen con el trabajo de campo, no con el catálogo de unidades:
    // recurso propio (migración 0191). Sin esto, `POST /:id/lecturas` caía en la base `equipos` y se
    // medía contra el conteo de UNIDADES: una empresa al tope de equipos no podía registrar lecturas,
    // y las lecturas no tenían tope propio. (`mover-grifo` y `anular` siguen en la base: no crean nada,
    // pero el middleware mide todo POST que no matchea una ruta de acá.)
    cuotasPorRuta: [
      {
        ruta: "/:id/lecturas",
        metodo: "POST",
        recurso: "equipo_lecturas",
        tabla: "equipo_lecturas",
        porDefecto: 1_500_000,
      },
    ],
    // Solo crear el equipo califica para offline -- ver ADR-0002 §8. Dar de
    // alta un equipo nuevo en cancha, sin señal, es un caso de campo real
    // (mismo criterio que checklists/iperc/ordenes_trabajo). `PUT`/`DELETE`
    // NO están acá a propósito: editar sobreescribe campos existentes y
    // borrar no debe reintentarse a ciegas. Registrar una lectura del medidor (0187) también: se
    // anota en la unidad, a veces sin señal, y el servicio es idempotente por `cliente_uuid`.
    // Anular NO: es una corrección que se hace con red y con motivo.
    offline: {
      escrituras: [
        { metodo: "POST", ruta: "/" },
        { metodo: "POST", ruta: "/:id/lecturas" },
      ],
    },
  },
  {
    // Viajes: programar viajes, seguir el recorrido de la unidad y medir cuánto
    // combustible y urea cargó (lee las cargas de Combustible, no depende de
    // él). Es autónomo: NO exige `flota`; sin el registro de unidades la unidad del viaje se
    // escribe a mano (0193). Sus rutas viven en
    // `src/modules/viajes/viajes.routes.ts`; sus tablas (`combustible_viajes`,
    // `combustible_lugares`, ...) siguen registradas en Combustible, para el
    // respaldo y la restauración.
    id: "viajes",
    label: "Viajes",
    icono: "🧭",
    version: "v1",
    router: viajesRoutes,
    // Las cargas y el consumo de cada viaje salen de Combustible, y la unidad (tipo, medidor,
    // conductor asignado) de Flota: enriquecen, no se necesitan.
    // `proveedores`: el nombre del proveedor de cada compra en ruta sale de `combustible_grifos` (del módulo
    // Proveedores desde el PR6) con un LEFT JOIN: sin proveedor, la fila igual se muestra.
    opcionales: ["combustible", "flota", "proveedores"],
    bucketDe: "combustible",
    tablas: [],
    raices: [],
    // Cuota propia por empresa (recurso `viajes`, migración 0191): cuenta los VIAJES creados, por las
    // dos rutas que crean uno: la de oficina (`POST /`) y la del conductor (`POST /crear-mio`). Va por
    // `cuotasPorRuta` y NO por `cuota` base a propósito: la base mediría los ~25 POST del módulo
    // (iniciar, cerrar, paradas, descansos, relevo...) y, con el tope lleno, bloquearía hasta cerrar un
    // viaje en curso. Sin `cuota` base, el resto de los POST pasa sin medir. Las tablas del viaje están
    // registradas en Combustible (respaldo), pero el conteo es por tabla, no por módulo.
    cuotasPorRuta: [
      {
        ruta: "/",
        metodo: "POST",
        recurso: "viajes",
        tabla: "combustible_viajes",
        porDefecto: 240_000,
      },
      {
        ruta: "/crear-mio",
        metodo: "POST",
        recurso: "viajes",
        tabla: "combustible_viajes",
        porDefecto: 240_000,
      },
    ],
    // "Mi viaje" (0124): el conductor marca salida y llegada en ruta, donde puede
    // no haber señal. Solo se declara acá: Combustible ya no tiene estas rutas
    // (los alias se retiraron). El reintento no duplica porque el service
    // reconoce el cliente_uuid de la marca. Espejo de offlineRegistry.ts del
    // cliente.
    offline: {
      escrituras: [
        // El conductor crea e inicia su propio viaje (0179): el reintento no duplica porque
        // `crear-mio` reconoce el `id_cliente`, que el celular manda también como cliente_uuid.
        { metodo: "POST", ruta: "/crear-mio" },
        // Las marcas de un viaje creado sin señal, por su id_cliente (0179).
        { metodo: "POST", ruta: "/por-cliente/:idCliente/cerrar-mio" },
        { metodo: "POST", ruta: "/por-cliente/:idCliente/llegada-mia" },
        { metodo: "POST", ruta: "/por-cliente/:idCliente/salida-mia" },
        { metodo: "POST", ruta: "/por-cliente/:idCliente/descanso-mio" },
        { metodo: "POST", ruta: "/por-cliente/:idCliente/descanso-mio/terminar" },
        // «El relevo maneja» de un relevo sin cuenta: solo historial (0180).
        { metodo: "POST", ruta: "/por-cliente/:idCliente/maneja-mio" },
        { metodo: "POST", ruta: "/:viajeId/maneja-mio" },
        { metodo: "POST", ruta: "/:viajeId/iniciar-mio" },
        { metodo: "POST", ruta: "/:viajeId/cerrar-mio" },
        { metodo: "POST", ruta: "/:viajeId/llegada-mia" },
        { metodo: "POST", ruta: "/:viajeId/salida-mia" },
        { metodo: "POST", ruta: "/:viajeId/descanso-mio" },
        { metodo: "POST", ruta: "/:viajeId/descanso-mio/terminar" },
        { metodo: "POST", ruta: "/:viajeId/mando/entregar" },
        { metodo: "POST", ruta: "/:viajeId/mando/aceptar" },
        { metodo: "POST", ruta: "/:viajeId/mando/retirar" },
      ],
    },
  },
  {
    // Ecosistema «Gestión de proveedores». Es autónomo: no exige ningún otro módulo. Es DUEÑO de
    // `combustible_grifos` (el catálogo de proveedores, 0063) desde el PR6: va ANTES de Combustible en este
    // array porque Combustible la referencia por FK (el respaldo restaura padres antes que hijos y el
    // vaciado, que invierte el orden, la borra después de todo lo que la usa). La tabla conserva su nombre y
    // existe siempre, tenga o no la empresa este módulo; Combustible la sigue usando (`opcionales`). Lee
    // además tablas de Combustible (precios, compras, recepciones), por eso también lo declara en
    // `opcionales`. Sin cuota. Tablas propias desde el PR3a: la ficha, los contactos (0198) y las cuentas
    // bancarias (0199), que cuelgan de `combustible_grifos`.
    id: "proveedores",
    label: "Gestión de proveedores",
    icono: "🏢",
    version: "v1",
    router: proveedoresRoutes,
    opcionales: ["combustible"],
    tablas: [
      // El catálogo de proveedores (migrations/0063): grifos externos (PRIMAX, VELASQUEZ...) y, desde
      // 0133/0163, también proveedores de urea y el comodín «Otros». Padre de todo lo de abajo y de las
      // tablas de Combustible que lo referencian.
      {
        nombre: "combustible_grifos",
        pk: "serial",
        fks: { usuario_id: "usuarios" },
      },
      {
        nombre: "proveedores_ficha",
        pk: "serial",
        fks: { grifo_id: "combustible_grifos", actualizado_por: "usuarios" },
      },
      {
        nombre: "proveedores_contactos",
        pk: "serial",
        fks: {
          grifo_id: "combustible_grifos",
          creado_por: "usuarios",
          actualizado_por: "usuarios",
          quitado_por: "usuarios",
        },
      },
      // Cuentas bancarias (0199): el número va CIFRADO (`numero_cifrado`); el respaldo lleva el texto
      // cifrado tal cual, no el número.
      {
        nombre: "proveedores_cuentas_bancarias",
        pk: "serial",
        fks: {
          grifo_id: "combustible_grifos",
          creado_por: "usuarios",
          actualizado_por: "usuarios",
          quitado_por: "usuarios",
        },
      },
    ],
    // Sin ON DELETE desde `tenants` (0063): el vaciado de una empresa la borra explícitamente. La ficha, los
    // contactos y las cuentas cascadean desde ella.
    raices: ["combustible_grifos"],
  },
  {
    id: "combustible",
    label: "Combustible",
    icono: "⛽",
    version: "v1",
    router: combustibleRoutes,
    // Combustible es autónomo: NO exige `flota`. Una empresa puede tener solo el grifo (una
    // gasolinera) y la unidad de cada vale se escribe a mano (`unidad_sin_alta`, placa libre).
    // Con Flota o Mantenimiento (los módulos que mantienen unidades) lee la placa y el medidor de la
    // unidad; con Flota, además, el conductor asignado y los viajes. Sin ellos omite esa parte (la lectura
    // mira los módulos de la EMPRESA, no los de la persona: ver modulosEmpresa.ts).
    // Del viaje activo lee la unidad (Compra en ruta) y el último medidor del viaje.
    // `proveedores`: el catálogo de proveedores (`combustible_grifos`) es de ese módulo desde el PR6, pero
    // la tabla existe siempre y Combustible sigue pudiendo leerla y editarla (su pestaña «Proveedores»,
    // las compras en ruta y las recepciones); con el módulo Proveedores solo se concentra la edición allí.
    opcionales: ["flota", "mantenimiento", "viajes", "proveedores"],
    tablas: [
      {
        nombre: "combustible",
        pk: "serial",
        // `nivel_actual` y `fecha_actualizacion` DEJARON de existir en la
        // migración 0059 (el nivel se deriva de las lecturas). Los backups
        // tomados ANTES todavía las traen, y restaurarTablas() arma el
        // INSERT con las claves que vengan en el JSON -- sin esto, restaurar
        // un backup viejo fallaría con "column does not exist". Mismo
        // mecanismo que usa iperc para `nivel_riesgo`.
        // 0099: el totalizador pasó al surtidor (0098). Un backup anterior las
        // trae y restaurarlas fallaría con "column does not exist".
        columnasExcluidasAlRestaurar: [
          "nivel_actual",
          "fecha_actualizacion",
          "usa_totalizador",
          "totalizador_tolerancia",
          "totalizador_actual",
        ],
        // 0097: el grifo interno del tanque. Un backup anterior no la trae y
        // el trigger de asignación por defecto la completa al restaurar.
        fks: { grifo_interno_id: "grifos_internos" },
      },
      // Surtidores (0098): después del tanque y antes de los vales y las
      // varillas, que los referencian. La conexión cascadea desde los dos.
      {
        nombre: "surtidores",
        pk: "serial",
        fks: { grifo_interno_id: "grifos_internos", creado_por: "usuarios" },
      },
      {
        nombre: "surtidor_tanques",
        pk: "serial",
        fks: {
          surtidor_id: "surtidores",
          combustible_id: "combustible",
          conectado_por: "usuarios",
          desconectado_por: "usuarios",
        },
      },
      // Alcance por usuario (0100): después de sedes, grifos (se restauran con
      // usuarios, antes de los módulos) y surtidores. Cascadea desde el
      // usuario y desde lo asignado: no necesita raíz propia.
      {
        nombre: "usuario_accesos_combustible",
        pk: "serial",
        fks: {
          usuario_id: "usuarios",
          sede_id: "sedes",
          grifo_interno_id: "grifos_internos",
          surtidor_id: "surtidores",
        },
      },
      // Permisos de navegación por pestaña (0104): guarda overrides tanto de
      // Combustible como de Facturación (columna `modulo`) -- Facturación no
      // tiene módulo propio en el registry (es infraestructura de cuenta,
      // ver facturacion.ts), así que la tabla cascadea acá, junto a su
      // hermana usuario_accesos_combustible.
      {
        nombre: "usuario_permisos_pestana",
        pk: "serial",
        fks: {
          usuario_id: "usuarios",
        },
      },
      {
        nombre: "combustible_lecturas",
        pk: "serial",
        // 0099: lo que la varilla leyó ahora está en
        // combustible_lectura_totalizadores (0098).
        columnasExcluidasAlRestaurar: ["totalizador_lectura"],
        fks: {
          combustible_id: "combustible",
          usuario_id: "usuarios",
          anulada_por: "usuarios",
          grifo_interno_id: "grifos_internos",
        },
      },
      // Lo que la varilla leyó en cada surtidor (0098).
      {
        nombre: "combustible_lectura_totalizadores",
        pk: "serial",
        fks: { lectura_id: "combustible_lecturas", surtidor_id: "surtidores" },
      },
      // `combustible_grifos` (el catálogo de proveedores, migrations/0063) ya NO se declara acá: es del
      // módulo `proveedores` (PR6), que va ANTES de Combustible en este array. Las tablas de abajo lo
      // referencian por FK, y el restore necesita padres antes que hijos.
      // Presentaciones de urea (0116) -- cuántos litros trae cada envase.
      // Va ANTES de combustible_recepciones y combustible_despachos: los dos
      // la referencian con una FK COMPUESTA (tenant_id, presentacion) y el
      // restore necesita padres antes que hijos. `presentacion` no entra en
      // `fks` a propósito: es el código del envase, no un id que haya que
      // remapear -- viaja tal cual y la FK compuesta lo valida contra la
      // presentación del MISMO tenant.
      {
        nombre: "combustible_urea_presentaciones",
        pk: "serial",
        fks: { actualizado_por: "usuarios" },
      },
      // Catálogo de precios de urea (0121): después de proveedores y de
      // presentaciones (referencia a las dos). grifo_id sin ON DELETE, igual
      // que combustible_precios, así que necesita su entrada en `raices`.
      {
        nombre: "combustible_urea_precios",
        pk: "serial",
        fks: {
          grifo_id: "combustible_grifos",
          usuario_id: "usuarios",
          anulada_por: "usuarios",
        },
      },
      // Precios (migrations/0063) -- historial apilado, nunca se pisa. Sin
      // ON DELETE, mismo motivo que combustible_despachos: necesita su
      // propia entrada en `raices`.
      {
        nombre: "combustible_precios",
        pk: "serial",
        fks: {
          combustible_id: "combustible",
          grifo_id: "combustible_grifos",
          usuario_id: "usuarios",
          anulada_por: "usuarios",
        },
      },
      // La compra de una cisterna, antes de que llegue (0171). Va ANTES de las
      // recepciones: la siguiente migración hará que una recepción la apunte.
      {
        nombre: "combustible_compras_cisterna",
        pk: "serial",
        fks: {
          grifo_id: "combustible_grifos",
          grifo_interno_id: "grifos_internos",
          usuario_id: "usuarios",
          habilitada_por: "usuarios",
          anulada_por: "usuarios",
        },
      },
      // Fase C (migrations/0064) -- cuánto ENTRA al tanque y a qué costo.
      // Mismo criterio que combustible_despachos/combustible_precios: sin
      // ON DELETE, así que necesita su propia entrada en `raices`. A
      // diferencia de aquellas dos, combustible_id y grifo_id son NOT NULL
      // (una recepción sin tanque o sin proveedor no existe).
      {
        nombre: "combustible_recepciones",
        pk: "serial",
        fks: {
          combustible_id: "combustible",
          grifo_id: "combustible_grifos",
          usuario_id: "usuarios",
          anulada_por: "usuarios",
          // Quién validó contra la guía (0088).
          validada_por: "usuarios",
          grifo_interno_id: "grifos_internos",
        },
      },
      // Tanquetas / cubetas (0111). Van ANTES de las líneas del excedente:
      // estas las referencian.
      {
        nombre: "combustible_tanquetas",
        pk: "serial",
        // equipo_asignado_id (0139): la unidad a la que va. Sin declararla, un
        // restore con ids nuevos la dejaría apuntando al id viejo.
        fks: {
          grifo_interno_id: "grifos_internos",
          creado_por: "usuarios",
          equipo_asignado_id: "equipos",
        },
      },
      // Historial de asignaciones de tanqueta a unidad, con su vale (0141).
      {
        nombre: "combustible_tanqueta_asignaciones",
        pk: "serial",
        fks: {
          tanqueta_id: "combustible_tanquetas",
          equipo_id: "equipos",
          usuario_id: "usuarios",
        },
      },
      // Retornos de tanqueta con saldo, con la diferencia que validó el grifero (0143).
      {
        nombre: "combustible_tanqueta_retornos",
        pk: "serial",
        fks: {
          tanqueta_id: "combustible_tanquetas",
          equipo_id: "equipos",
          usuario_id: "usuarios",
          // El tanque que recibe el saldo cuando el destino es el pozo (0145).
          combustible_id: "combustible",
          // La tanqueta que recibe el saldo cuando el destino es otra tanqueta (0146).
          tanqueta_destino_id: "combustible_tanquetas",
        },
      },
      // Reparto del excedente de una recepción (0110): cubeta, unidades o
      // devolución. Cascadea desde la recepción.
      {
        nombre: "combustible_recepcion_excedentes",
        pk: "serial",
        fks: {
          recepcion_id: "combustible_recepciones",
          equipo_id: "equipos",
          tanqueta_id: "combustible_tanquetas",
          // La unidad a la que va la tanqueta de esta línea (0140).
          tanqueta_equipo_id: "equipos",
          decidido_por: "usuarios",
        },
      },
      // Lo que se pasa de la cisterna al tanque (0169). Va DESPUÉS de las líneas
      // del excedente y de `combustible`: las referencia, y el restore inserta
      // en este orden con las FK activas.
      {
        nombre: "combustible_cisterna_traslados",
        pk: "serial",
        fks: {
          linea_id: "combustible_recepcion_excedentes",
          combustible_id: "combustible",
          usuario_id: "usuarios",
        },
      },
      // Fase B (migrations/0062) -- el vale digital. Va DESPUÉS de tanquetas y
      // de las líneas del excedente (0112/0114): las referencia, y el restore
      // inserta en este orden con las FK activas. A diferencia de
      // combustible_lecturas, NO cascadea desde `combustible`:
      // combustible_id es nullable (solo aplica a origen='tanque_propio',
      // ver el CHECK de forma en la migración) y sin ON DELETE, así que
      // necesita su propia entrada en `raices` para el DELETE del wipe de
      // tenant.
      {
        nombre: "combustible_despachos",
        pk: "serial",
        fks: {
          combustible_id: "combustible",
          equipo_id: "equipos",
          grifo_id: "combustible_grifos",
          usuario_id: "usuarios",
          // 0097: dónde ocurrió el vale y dónde estaba el equipo.
          grifo_interno_id: "grifos_internos",
          equipo_grifo_interno_id: "grifos_internos",
          surtidor_id: "surtidores",
          // 0112: el excedente que regulariza y el tanque de su recepción.
          excedente_linea_id: "combustible_recepcion_excedentes",
          tanque_excedente_id: "combustible",
          // 0114: la tanqueta que llena (reserva) o de la que sale (en ruta).
          tanqueta_destino_id: "combustible_tanquetas",
          tanqueta_origen_id: "combustible_tanquetas",
        },
      },
      // 0135: la cabecera de la compra en ruta (una boleta, hasta dos despachos).
      // Referencia a los despachos sin ON DELETE: va DESPUÉS de ellos y necesita
      // su entrada en `raices`.
      {
        nombre: "combustible_compras_ruta",
        pk: "serial",
        fks: {
          grifo_id: "combustible_grifos",
          unidad_equipo_id: "equipos",
          despacho_combustible_id: "combustible_despachos",
          despacho_urea_id: "combustible_despachos",
          usuario_id: "usuarios",
        },
      },
      // Viajes (0123): lugares primero (los viajes los referencian). Los viajes
      // referencian equipos sin ON DELETE y no cascadean desde ninguna tabla
      // del módulo, así que ambas necesitan su entrada en `raices`.
      {
        nombre: "combustible_lugares",
        pk: "serial",
        fks: { creado_por: "usuarios" },
      },
      {
        nombre: "combustible_viajes",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          origen_id: "combustible_lugares",
          destino_id: "combustible_lugares",
          creado_por: "usuarios",
          iniciado_por: "usuarios",
          cerrado_por: "usuarios",
          anulado_por: "usuarios",
        },
      },
      // Paradas de cada viaje (0148): cascadean desde el viaje (ya está en
      // `raices`) y referencian lugares, que van antes.
      {
        nombre: "combustible_viaje_paradas",
        pk: "serial",
        fks: { viaje_id: "combustible_viajes", lugar_id: "combustible_lugares" },
      },
      // Turnos de conducción de cada viaje (0152): cascadean desde el viaje.
      {
        nombre: "combustible_viaje_turnos",
        pk: "serial",
        fks: { viaje_id: "combustible_viajes", corregido_por: "usuarios" },
      },
      // Descansos de cada viaje (0151): cascadean desde el viaje.
      {
        nombre: "combustible_viaje_descansos",
        pk: "serial",
        fks: { viaje_id: "combustible_viajes", creado_por: "usuarios", cerrado_por: "usuarios" },
      },
      // Quién va al volante cuando el relevo no tiene cuenta (0180): cascadea desde el viaje.
      {
        nombre: "combustible_viaje_manejo",
        pk: "serial",
        fks: { viaje_id: "combustible_viajes", creado_por: "usuarios" },
      },
      // Historial de ubicaciones del viaje (0182): cascadea desde el viaje y, si nació de un
      // descanso, desde ese descanso (que va antes).
      {
        nombre: "combustible_viaje_ubicaciones",
        pk: "serial",
        fks: {
          viaje_id: "combustible_viajes",
          lugar_id: "combustible_lugares",
          descanso_id: "combustible_viaje_descansos",
          creado_por: "usuarios",
        },
      },
      // Tramos de vales dados de baja (0185): solo apuntan al usuario que los dio.
      {
        nombre: "combustible_vales_baja",
        pk: "serial",
        fks: { creado_por: "usuarios", anulada_por: "usuarios" },
      },
      // Entregas del mando entre titular y relevo (0153): cascadean desde el viaje.
      {
        nombre: "combustible_viaje_entregas",
        pk: "serial",
        fks: { viaje_id: "combustible_viajes" },
      },
      // Las alertas de un viaje (0188): demorado, detenido y creado por el conductor. Cascadean desde el
      // viaje. Son de Viajes aunque esta tabla se registre acá, con las demás de viaje.
      {
        nombre: "viaje_alertas",
        pk: "serial",
        fks: { viaje_id: "combustible_viajes", grifo_interno_id: "grifos_internos" },
      },
      // Rutas habituales de cada unidad (0126): referencian equipos Y lugares
      // (sin ON DELETE sobre lugares), así que van después de los dos y
      // necesitan su propia raíz para borrarse antes que los lugares.
      {
        nombre: "equipo_rutas",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          origen_id: "combustible_lugares",
          destino_id: "combustible_lugares",
          usuario_id: "usuarios",
          cerrado_por: "usuarios",
        },
      },
      // Renglones de la compra de urea en ruta (0120): "2 cajas + 3 bolsas".
      // Van DESPUÉS de combustible_despachos (la referencian) y cascadean
      // desde ahí, así que no necesitan entrada en `raices`. La presentación
      // es un código, no un id: viaja tal cual (ver la nota de
      // combustible_urea_presentaciones).
      {
        nombre: "combustible_despacho_urea_lineas",
        pk: "serial",
        fks: { despacho_id: "combustible_despachos" },
      },
      // Renglones de la entrada de urea (0131): "20 cajas + 40 bolsas" de una
      // factura. Cascadean desde la recepción (que ya está en `raices`); la
      // presentación es un código y viaja tal cual.
      {
        nombre: "combustible_recepcion_urea_lineas",
        pk: "serial",
        fks: { recepcion_id: "combustible_recepciones" },
      },
      // Precintos numerados (migración 0095). Las tres cascadean desde su
      // padre (el tanque, el punto o la lectura), así que no necesitan
      // entrada en `raices`. Van DESPUÉS de combustible_recepciones y
      // combustible_lecturas: los precintos referencian la recepción que los
      // cambió y las verificaciones la varilla en que se vieron.
      {
        nombre: "combustible_precinto_puntos",
        pk: "serial",
        fks: { combustible_id: "combustible", creado_por: "usuarios" },
      },
      {
        nombre: "combustible_precintos",
        pk: "serial",
        fks: {
          punto_id: "combustible_precinto_puntos",
          colocado_por: "usuarios",
          recepcion_id: "combustible_recepciones",
          grifo_interno_id: "grifos_internos",
        },
      },
      {
        nombre: "combustible_precinto_verificaciones",
        pk: "serial",
        fks: {
          lectura_id: "combustible_lecturas",
          punto_id: "combustible_precinto_puntos",
        },
      },
      // Movimientos de grifo (0097): referencian tanques Y equipos, así que
      // van después de los dos (Equipos es un módulo anterior en este array).
      // Cascadean desde el tanque y el equipo: no necesitan raíz propia.
      {
        nombre: "movimientos_grifo",
        pk: "serial",
        fks: {
          combustible_id: "combustible",
          equipo_id: "equipos",
          surtidor_id: "surtidores",
          grifo_origen_id: "grifos_internos",
          grifo_destino_id: "grifos_internos",
          usuario_id: "usuarios",
        },
      },
      // Urea (migración 0092) -- el conteo físico, la contraparte de la
      // varilla que combustible_lecturas es para el tanque. Va ANTES de
      // combustible_alertas, que la referencia por FK (urea_conteo_id, el
      // ancla de urea_descuadre_conteo) -- padres antes que hijos.
      {
        nombre: "combustible_conteos_urea",
        pk: "serial",
        fks: { usuario_id: "usuarios", anulada_por: "usuarios" },
      },
      // Renglones del conteo (0130): "17 cajas + 32 bolsas". Cascadean desde
      // el conteo; la presentación es un código, viaja tal cual.
      {
        nombre: "combustible_conteo_urea_lineas",
        pk: "serial",
        fks: { conteo_id: "combustible_conteos_urea" },
      },
      // Corrección de litros de un envase (0130). Va ANTES de
      // combustible_alertas, que la referencia (urea_correccion_id, el ancla
      // de urea_litros_corregidos).
      {
        nombre: "combustible_urea_correcciones",
        pk: "serial",
        fks: { usuario_id: "usuarios" },
      },
      // Cada fila que tocó una corrección, con su valor antes y después.
      // `fila_id` apunta a cinco tablas distintas, así que no es una FK que el
      // backup pueda remapear: al clonar a OTRA empresa queda como referencia
      // histórica, y el detalle completo viaja en `antes` / `despues`.
      {
        nombre: "combustible_urea_correccion_filas",
        pk: "serial",
        fks: { correccion_id: "combustible_urea_correcciones" },
      },
      // Fase D (migrations/0068) -- el aviso vivo: hueco de talonario, vale
      // anulado, sobredespacho, despacho tardío. Va ANTES de
      // combustible_anomalias, que la referencia por FK.
      //
      // NO estaba registrada acá cuando se creó la tabla: un backup de
      // tenant no la incluía y un restore la habría perdido en silencio.
      // Lo agarró la exploración de esta entrega, no un test -- ver
      // tests/backup-tablas-registradas.test.ts, agregado para que la
      // próxima tabla no se escape igual.
      {
        nombre: "combustible_alertas",
        pk: "serial",
        // Las anclas van TODAS: al clonar un backup a otro tenant los ids se
        // regeneran, y una FK que no esté acá se queda apuntando a la fila
        // del tenant de ORIGEN. Faltaban `combustible_id` y `recepcion_id`
        // desde 0073 (lo encontró la 5ª auditoría); `lectura_id` es de 0086;
        // `urea_conteo_id` es de 0092.
        fks: {
          despacho_id: "combustible_despachos",
          combustible_id: "combustible",
          recepcion_id: "combustible_recepciones",
          lectura_id: "combustible_lecturas",
          urea_conteo_id: "combustible_conteos_urea",
          urea_correccion_id: "combustible_urea_correcciones",
          tanqueta_retorno_id: "combustible_tanqueta_retornos",
          // 0156: el viaje de las alertas de demora y de detención.
          viaje_id: "combustible_viajes",
          resuelta_por: "usuarios",
          grifo_interno_id: "grifos_internos",
        },
      },
      // Fase D (migrations/0072) -- el hallazgo congelado. Append-only.
      // Va DESPUÉS de combustible_alertas: la referencia por alerta_id, y
      // el restore necesita padres antes que hijos. La relación va en un
      // solo sentido a propósito (no hay anomalia_id en alertas): un
      // puntero de vuelta sería un ciclo de FK y no habría orden de INSERT
      // posible -- ver el comentario en la migración.
      {
        nombre: "combustible_anomalias",
        pk: "serial",
        fks: {
          despacho_id: "combustible_despachos",
          combustible_id: "combustible",
          recepcion_id: "combustible_recepciones",
          lectura_id: "combustible_lecturas",
          urea_conteo_id: "combustible_conteos_urea",
          urea_correccion_id: "combustible_urea_correcciones",
          tanqueta_retorno_id: "combustible_tanqueta_retornos",
          alerta_id: "combustible_alertas",
          grifo_interno_id: "grifos_internos",
        },
      },
      // Fase D (migrations/0071) -- la ventana de gracia por tenant.
      {
        nombre: "combustible_config",
        pk: "serial",
        fks: { actualizado_por: "usuarios" },
      },
    ],
    // combustible_lecturas cascadea desde su padre (ON DELETE CASCADE, ver
    // migrations/0045) -- no necesita DELETE propio. combustible_despachos,
    // combustible_precios y combustible_recepciones sí lo necesitan (ver el comentario de sus entradas
    // en `tablas`). `combustible_grifos` es raíz del módulo `proveedores`: como ese módulo va ANTES, el
    // vaciado (que invierte el orden) lo borra DESPUÉS de todo lo que lo referencia.
    raices: [
      "combustible",
      // 0098: los vales lo referencian sin ON DELETE, así que se borra después
      // de ellos (este orden se invierte al vaciar).
      "surtidores",
      // 0116: cascadea desde `tenants`, no desde ninguna tabla de este
      // módulo, así que el wipe necesita borrarla explícitamente. Va antes de
      // los vales y las recepciones -- la referencian, y RAICES_WIPE invierte
      // este orden para borrar hijos primero.
      "combustible_urea_presentaciones",
      // 0121: referencia a proveedores sin ON DELETE -- se borra antes que
      // ellos (RAICES_WIPE invierte este orden).
      "combustible_urea_precios",
      "combustible_despachos",
      // 0135: referencia a los despachos, se borra antes que ellos.
      "combustible_compras_ruta",
      "combustible_precios",
      // 0171: referencia a proveedores sin ON DELETE -- se borra antes que ellos
      // (RAICES_WIPE invierte este orden). Va antes de las recepciones: la siguiente
      // migración hará que una recepción la apunte.
      "combustible_compras_cisterna",
      "combustible_recepciones",
      // Fase D: las tres cascadean desde `tenants`, no desde ninguna tabla
      // de este módulo, así que el wipe de un tenant (que NO borra la fila
      // del tenant) no las alcanzaría solo. Mismo orden padre→hijo que en
      // `tablas` -- RAICES_WIPE lo invierte para borrar hijos primero.
      "combustible_conteos_urea",
      "combustible_alertas",
      "combustible_anomalias",
      // 0130: referencia a las presentaciones sin ON DELETE, así que se
      // borra antes que ellas (RAICES_WIPE invierte este orden). Sus filas y
      // las alertas que la anclan cascadean.
      "combustible_urea_correcciones",
      "combustible_config",
      // 0123: RAICES_WIPE invierte este orden, así que los viajes se borran
      // antes que los lugares y que los equipos.
      "combustible_lugares",
      "equipo_rutas",
      "combustible_viajes",
    ],
    // Fase A (migrations/0057) le dio a Combustible su propio POST / y
    // POST /bulk que crean el recurso base -- un solo `cuota.tabla`
    // compartido con las lecturas habría dejado esas altas sin límite real,
    // mismo problema que ya resolvió Repuestos (ver el comentario largo en
    // su entrada, más abajo). Se aplica el mismo remedio en vez de inventar
    // uno nuevo: `cuota` vuelve a ser el recurso propio del módulo (los
    // tanques), y el histórico de lecturas pasa a `cuotasPorRuta` como
    // recurso aparte.
    // Un tanque real es configuración de planta (unos pocos por tenant),
    // pero el techo del plan no tiene por qué reflejar ese número exacto --
    // mismo criterio que equipos/repuestos: se fija cómodamente por encima
    // de MAX_FILAS_CARGA_MASIVA_TANQUES (5.000, combustible.schema.ts) para
    // que el límite real de la carga masiva lo ponga la validación de Zod,
    // no la cuota.
    cuota: { tabla: "combustible", porDefecto: 10_000 },
    cuotasPorRuta: [
      {
        ruta: "/lecturas",
        metodo: "POST",
        recurso: "combustible_lecturas",
        tabla: "combustible_lecturas",
        porDefecto: 100_000,
      },
      // Fase B -- recurso propio, mismo criterio que combustible_lecturas
      // arriba: el histórico de despachos crece con el trabajo de campo,
      // no con la configuración de tanques que cuenta `cuota`.
      {
        ruta: "/despachos",
        metodo: "POST",
        recurso: "combustible_despachos",
        tabla: "combustible_despachos",
        porDefecto: 100_000,
      },
      // 0135 -- la compra en ruta crea despachos: cuenta contra el mismo techo.
      {
        ruta: "/compras-ruta",
        metodo: "POST",
        recurso: "combustible_despachos",
        tabla: "combustible_despachos",
        porDefecto: 100_000,
      },
      // Fase C -- recurso propio por el mismo motivo, pero con un techo
      // mucho más bajo a propósito: una recepción es la llegada de una
      // cisterna (semanal o mensual), no un movimiento de cancha. Miles de
      // recepciones en un tenant serían señal de que algo se está usando
      // mal, no de un cliente grande.
      {
        ruta: "/recepciones",
        metodo: "POST",
        recurso: "combustible_recepciones",
        tabla: "combustible_recepciones",
        porDefecto: 10_000,
      },
    ],
    // Solo registrar una lectura o un despacho califica para offline --
    // ver ADR-0002 §8. combustible_id/equipo_id viajan en el body porque
    // rutasOffline.ts solo matchea rutas literales, sin parámetros de URL.
    // Alta/edición/baja de tanques NO están acá a propósito: es
    // configuración de planta, se hace desde la oficina con red (mismo
    // criterio que las plantillas de Checklists). GET /despachos y GET
    // /despachos/huecos tampoco: son lecturas, no escrituras.
    //
    // POST /recepciones (Fase C) SÍ está acá: el grifero registra la llegada
    // de la cisterna en planta, donde puede no haber señal. El servicio la
    // envuelve en idempotentInsert por su cliente_uuid, así que el reintento no
    // duplica. Un excedente que necesita decisión (409) no se puede resolver
    // sin red: eso se ve al sincronizar.
    offline: {
      escrituras: [
        { metodo: "POST", ruta: "/lecturas" },
        { metodo: "POST", ruta: "/despachos" },
        { metodo: "POST", ruta: "/recepciones" },
        // La foto del comprobante de una compra en ruta, apuntada por el uuid
        // del dispositivo (0109). Espejo de offlineRegistry.ts del cliente.
        { metodo: "POST", ruta: "/despachos/por-uuid/:clienteUuid/comprobante" },
        // La foto de la boleta de una compra de UREA en ruta (0119).
        { metodo: "POST", ruta: "/urea/compras/por-uuid/:clienteUuid/comprobante" },
        // La compra en ruta unificada (0135): una boleta con combustible,
        // urea o los dos, y su foto única apuntada por el uuid de la compra.
        { metodo: "POST", ruta: "/compras-ruta" },
        // Pasar lo que queda en la cisterna a un tanque (0169): idempotente por cliente_uuid.
        { metodo: "POST", ruta: "/despachos/cisterna-al-tanque" },
        // La compra de una cisterna (0171): la encargada la registra aunque no haya señal;
        // idempotente por cliente_uuid.
        { metodo: "POST", ruta: "/compras-cisterna" },
        { metodo: "POST", ruta: "/compras-ruta/por-uuid/:clienteUuid/comprobante" },
      ],
    },
  },
  {
    id: "dashboard",
    label: "Dashboard",
    icono: "📊",
    version: "v1",
    router: dashboardRoutes,
    // Solo lee/agrega datos de otros módulos, no tiene tablas propias: cada
    // tarjeta es enriquecimiento de un módulo que la empresa puede no tener.
    opcionales: ["repuestos", "combustible", "documentos"],
    tablas: [],
    raices: [],
  },
  {
    id: "checklists",
    label: "Checklists",
    icono: "✅",
    version: "v1",
    router: checklistsRoutes,
    // La unidad del checklist es opcional (`equipo_id` admite NULL, migración 0189): sin un módulo que
    // mantenga unidades (Flota o Mantenimiento) se identifica por `activo_texto` y no se lee `equipos`.
    // Una falla en un punto crítico abre una orden de trabajo si la empresa tiene ese módulo (la regla
    // «OT desde hallazgo» de Mantenimiento puede apagarlo). Sin él, el checklist queda igual «no apto».
    opcionales: ["flota", "mantenimiento", "ordenes_trabajo"],
    tablas: [
      { nombre: "checklist_plantillas", pk: "serial" },
      {
        nombre: "checklist_plantilla_items",
        pk: "serial",
        fks: { plantilla_id: "checklist_plantillas" },
      },
      {
        nombre: "checklists",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          plantilla_id: "checklist_plantillas",
          usuario_id: "usuarios",
          salida_por: "usuarios",
        },
      },
      { nombre: "checklist_items", pk: "serial", fks: { checklist_id: "checklists" } },
      // Foto de una falla (0223). La imagen vive en el almacenamiento: al clonar a otra empresa no se copia.
      // Sin FK a `checklists` (particionada): por eso también es raíz.
      {
        nombre: "checklist_fotos",
        pk: "serial",
        fks: { checklist_id: "checklists", subido_por: "usuarios" },
        omitirAlClonar: true,
      },
      {
        nombre: "checklist_plantilla_versiones",
        pk: "serial",
        fks: { plantilla_id: "checklist_plantillas", creado_por: "usuarios" },
      },
    ],
    // checklist_plantilla_items, checklist_plantilla_versiones y checklist_items cascadean desde su padre
    // (ON DELETE CASCADE, ver migrations/0006) — no necesitan DELETE propio.
    raices: ["checklist_plantillas", "checklists", "checklist_fotos"],
    // Se cuentan los checklists LLENADOS, no las plantillas: las plantillas
    // son configuración (unas pocas por tenant), los llenados crecen a
    // razón de uno por equipo por turno.
    cuota: { tabla: "checklists", porDefecto: 200_000 },
    // Llenar un checklist es EL flujo de campo: pasa en la cancha, con el
    // equipo delante y muchas veces sin señal. Califica para la cola
    // porque ChecklistsService.crear pasa por idempotentInsert() — un
    // reintento con el mismo cliente_uuid no duplica (migración 0044).
    //
    // Las plantillas NO están acá a propósito: son configuración, se
    // arman desde la oficina con red, y un DELETE encolado a ciegas es
    // justo el tipo de operación que no debe reintentarse sola.
    offline: {
      escrituras: [
        { metodo: "POST", ruta: "/" },
        // La foto de una falla viaja detrás de su checklist.
        { metodo: "POST", ruta: "/por-uuid/:clienteUuid/fotos" },
      ],
    },
  },
  {
    id: "iperc",
    label: "IPERC",
    icono: "⚠️",
    version: "v1",
    router: ipercRoutes,
    // La unidad del IPERC es opcional (`equipo_id` admite NULL). La ofrece Flota o Mantenimiento. De Firmas lee si el
    // trabajador firmó su IPERC del celular (#771); sin ese módulo la firma no se pide.
    opcionales: ["flota", "mantenimiento", "firmas"],
    tablas: [
      {
        nombre: "iperc_lineas_base",
        pk: "serial",
        fks: { aprobado_por: "usuarios", creado_por: "usuarios" },
      },
      {
        nombre: "iperc_linea_base_items",
        pk: "serial",
        columnasExcluidasAlRestaurar: ["nivel_riesgo"],
        fks: { linea_base_id: "iperc_lineas_base" },
      },
      {
        nombre: "ipercs",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          usuario_id: "usuarios",
          aprobado_por: "usuarios",
          linea_base_id: "iperc_lineas_base",
        },
      },
      {
        nombre: "iperc_items",
        pk: "serial",
        columnasExcluidasAlRestaurar: ["nivel_riesgo"],
        fks: { iperc_id: "ipercs", linea_base_item_id: "iperc_linea_base_items" },
      },
      {
        // Sin FK a `ipercs` en la base (está particionada); el respaldo sí la remapea.
        nombre: "iperc_firmantes",
        pk: "serial",
        fks: { iperc_id: "ipercs", usuario_id: "usuarios", agregado_por: "usuarios" },
      },
      {
        // Cuándo el conductor sale, espera o no sale en esta empresa (#817): sin ella, un restore volvería a lo de fábrica.
        nombre: "iperc_reglas_salida",
        pk: "serial",
        fks: { actualizado_por: "usuarios" },
      },
    ],
    // iperc_linea_base_items e iperc_items cascadean desde su padre; iperc_firmantes no, por eso va aquí.
    raices: ["iperc_lineas_base", "ipercs", "iperc_firmantes", "iperc_reglas_salida"],
    // Ídem: se cuentan los IPERC, no las líneas base (que son el catálogo
    // de riesgos aprobado, deliberadamente acotado).
    cuota: { tabla: "ipercs", porDefecto: 200_000 },
    // Solo la creación del IPERC califica para offline -- ver ADR-0002 §8.
    // Aprobar/rechazar y crear línea base quedan fuera a propósito (esos
    // NO deben encolarse: ver fix_race_condition_iperc_estado).
    offline: { escrituras: [{ metodo: "POST", ruta: "/" }] },
  },
  {
    id: "ordenes_trabajo",
    label: "Órdenes de Trabajo",
    icono: "🛠️",
    version: "v1",
    router: ordenesTrabajoRoutes,
    // La orden puede asociar una evaluación de riesgo (sin FK real, se valida en la app).
    // La unidad (`equipo_id`) es opcional (admite NULL, migración 0190): sin un módulo que mantenga
    // unidades (Flota o Mantenimiento) la orden se identifica por `activo_texto` y no se lee `equipos`.
    // De Checklists lee la foto de las fallas que originaron la orden (0223), solo si la empresa lo tiene.
    // De Firmas lee quién firmó los pasos de la OT de falla (0227); sin el módulo no hay pasos.
    opcionales: ["iperc", "flota", "mantenimiento", "repuestos", "checklists", "firmas"],
    tablas: [
      {
        nombre: "ordenes_trabajo",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          iperc_id: "ipercs",
          // Sin FK en la base (checklists está particionada, 0207); el respaldo sí la remapea.
          checklist_id: "checklists",
          creado_por: "usuarios",
          asignado_a: "usuarios",
          conformidad_por: "usuarios",
          pasada_al_jefe_por: "usuarios",
          liberada_por: "usuarios",
          cronometro_por: "usuarios",
        },
      },
      // Cascadea desde su orden (0208): no necesita raíz.
      {
        nombre: "orden_trabajo_tareas",
        pk: "serial",
        fks: { orden_trabajo_id: "ordenes_trabajo" },
      },
      // Qué fallas de checklist cubre cada orden (0209); cascadea desde la orden.
      {
        nombre: "orden_trabajo_hallazgos",
        pk: "serial",
        fks: { orden_trabajo_id: "ordenes_trabajo", checklist_id: "checklists" },
      },
      // Fotos de la orden (0222); cascadean desde la orden. La imagen vive en el almacenamiento, aparte de la
      // base: al clonar a otra empresa no se copian (apuntarían a los archivos de la empresa de origen).
      {
        nombre: "orden_trabajo_fotos",
        pk: "serial",
        fks: { orden_trabajo_id: "ordenes_trabajo", subido_por: "usuarios" },
        omitirAlClonar: true,
      },
      // Horas de taller y servicios externos (0216, M14); cascadean desde la orden.
      {
        nombre: "orden_trabajo_horas",
        pk: "serial",
        fks: {
          orden_trabajo_id: "ordenes_trabajo",
          mecanico_id: "usuarios",
          creado_por: "usuarios",
        },
      },
      {
        nombre: "orden_trabajo_servicios",
        pk: "serial",
        fks: { orden_trabajo_id: "ordenes_trabajo", creado_por: "usuarios" },
      },
    ],
    raices: ["ordenes_trabajo"],
    cuota: { tabla: "ordenes_trabajo", porDefecto: 50_000 },
    // Solo la creación (`POST /`) califica para offline -- es de los casos
    // más claros del ERP para trabajar sin señal (el equipo se rompe en
    // cancha, se abre la OT ahí mismo). `PATCH /:id/estado` (iniciar/
    // completar/cancelar) NO está acá: es una transición de estado, no una
    // creación, mismo motivo que aprobar/rechazar en IPERC (encolarla a
    // ciegas choca con la misma carrera que resolvió
    // fix_race_condition_iperc_estado). `PUT /:id` tampoco: sobreescribe
    // campos existentes, mismo riesgo que tenía Combustible antes de 0045.
    offline: { escrituras: [{ metodo: "POST", ruta: "/" }] },
  },
  {
    // Ecosistema «Gestión de mantenimiento». Es un módulo PROPIO y autónomo: no exige ningún otro y es
    // DUEÑO de lo que guarda (los equipos que la empresa mantiene y sus áreas). Con solo este módulo la
    // empresa registra, importa y ve sus equipos. Checklists, Órdenes de trabajo, Almacén, IPERC y Flota
    // lo enriquecen cuando existen (`opcionales`); sin ellos esa parte se omite, sin 403 ni pantalla rota.
    id: "mantenimiento",
    label: "Gestión de mantenimiento",
    icono: "🛠️",
    version: "v1",
    router: mantenimientoRoutes,
    // De Fatiga lee quién no conduce hoy y qué fatigas esperan revisión (Centro), solo si la empresa lo tiene (#749).
    opcionales: ["checklists", "ordenes_trabajo", "repuestos", "iperc", "flota", "fatiga"],
    tablas: [
      { nombre: "mantenimiento_areas", pk: "serial", fks: { creado_por: "usuarios" } },
      // Qué formato de checklist corresponde a cada área (#770). Cuelga del formato de Checklists (que se restaura antes).
      {
        nombre: "mantenimiento_area_formatos",
        pk: "serial",
        fks: { area_id: "mantenimiento_areas", plantilla_id: "checklist_plantillas" },
      },
      // Lo propio de Mantenimiento sobre cada equipo (área y propiedad). El equipo en sí es del maestro
      // (`equipos`, tabla base): esta tabla cuelga de él y la base no se entera de ella.
      {
        nombre: "mantenimiento_equipo_datos",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          area_id: "mantenimiento_areas",
          actualizado_por: "usuarios",
        },
      },
      // Reglas y metas de la empresa (0205): una fila, o ninguna si nunca guardó.
      { nombre: "mantenimiento_config", pk: "serial", fks: { actualizado_por: "usuarios" } },
      // Planes de mantenimiento preventivo (0211): uno por tipo de equipo.
      {
        nombre: "mantenimiento_planes",
        pk: "serial",
        fks: { creado_por: "usuarios", actualizado_por: "usuarios" },
      },
      // Servicios de preventivo realizados (0212). El equipo y su lectura son de las tablas base.
      {
        nombre: "mantenimiento_servicios",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          lectura_id: "equipo_lecturas",
          creado_por: "usuarios",
          anulado_por: "usuarios",
        },
      },
      // Servicios programados (0213): cuelgan de una orden de trabajo (deuda declarada: la orden es de
      // Órdenes de trabajo; sin ese módulo no se programa y la tabla queda vacía).
      {
        nombre: "mantenimiento_programaciones",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          orden_trabajo_id: "ordenes_trabajo",
          creado_por: "usuarios",
        },
      },
      // Historial diario (0215): una foto por unidad y día. La unidad y el área NO son FK en la base (la foto
      // sobrevive a quitarlas) pero se declaran aquí para remapearlas al clonar.
      {
        nombre: "mantenimiento_historial_diario",
        pk: "serial",
        fks: { equipo_id: "equipos", area_id: "mantenimiento_areas" },
      },
      // Turnos del personal y alcance del líder (0219).
      { nombre: "mantenimiento_turnos", pk: "serial", fks: { creado_por: "usuarios" } },
      {
        nombre: "mantenimiento_usuario_datos",
        pk: "serial",
        fks: {
          usuario_id: "usuarios",
          turno_id: "mantenimiento_turnos",
          actualizado_por: "usuarios",
        },
      },
      {
        nombre: "mantenimiento_leader_alcance",
        pk: "serial",
        fks: {
          leader_id: "usuarios",
          persona_id: "usuarios",
          turno_id: "mantenimiento_turnos",
          equipo_id: "equipos",
          area_id: "mantenimiento_areas",
          creado_por: "usuarios",
        },
      },
      // Historial de traspasos de unidades entre líderes (0234).
      {
        nombre: "mantenimiento_traspasos_unidad",
        pk: "serial",
        fks: {
          equipo_id: "equipos",
          de_leader_id: "usuarios",
          a_leader_id: "usuarios",
          cambiado_por: "usuarios",
        },
      },
    ],
    // Los datos apuntan al área con ON DELETE SET NULL (no cascadea): las dos se vacían explícitamente, y la
    // configuración, que no cuelga de ninguna, también.
    raices: [
      "mantenimiento_areas",
      "mantenimiento_equipo_datos",
      "mantenimiento_config",
      "mantenimiento_planes",
      "mantenimiento_servicios",
      "mantenimiento_programaciones",
      "mantenimiento_historial_diario",
      "mantenimiento_traspasos_unidad",
      "mantenimiento_leader_alcance",
      "mantenimiento_usuario_datos",
      "mantenimiento_turnos",
    ],
    // Los equipos que se registran desde aquí cuentan contra el tope de unidades de la empresa, igual que los
    // de «Registro de unidades»: es la misma tabla. Recurso propio (no el de Flota) para que cada puerta mida con
    // su límite. Sin `cuota` base a propósito: áreas y demás POST no crecen ese recurso. `/equipos/bulk` cuenta
    // una unidad por cada fila del archivo.
    cuotasPorRuta: [
      {
        ruta: "/equipos",
        metodo: "POST",
        recurso: "mantenimiento_equipos",
        tabla: "equipos",
        porDefecto: 2_000,
      },
      {
        ruta: "/equipos/bulk",
        metodo: "POST",
        recurso: "mantenimiento_equipos",
        tabla: "equipos",
        porDefecto: 2_000,
      },
    ],
  },
  {
    // Test de fatiga y somnolencia del conductor (FORM-SIG-SIC-22), #731. Las firmas viven en el módulo Firmas
    // (tipos `fatiga` y `fatiga_revision`); sin él el test se llena igual y solo falta firmarlo.
    // La unidad es opcional (`equipo_id` admite NULL): la ofrece Flota o Mantenimiento.
    id: "fatiga",
    label: "Fatiga y somnolencia",
    icono: "😴",
    version: "v1",
    router: fatigaRoutes,
    opcionales: ["flota", "mantenimiento", "firmas"],
    tablas: [
      {
        nombre: "fatiga_registros",
        pk: "serial",
        fks: { usuario_id: "usuarios", equipo_id: "equipos" },
      },
    ],
    raices: ["fatiga_registros"],
    // El test se llena en la mina, muchas veces sin señal: el POST va a la cola del celular y el reintento no duplica
    // (idempotente por `cliente_uuid`).
    offline: { escrituras: [{ metodo: "POST", ruta: "/" }] },
  },
  {
    // Credenciales personales y constancias de firma. No consume datos de
    // otros módulos: el tipo e id del registro son referencias opacas hasta
    // que Órdenes de trabajo los integre en una fase posterior.
    id: "firmas",
    label: "Firmas digitales",
    icono: "✍️",
    version: "v1",
    router: firmasRoutes,
    tablas: [
      {
        nombre: "firmas_credenciales",
        pk: "serial",
        fks: { usuario_id: "usuarios" },
        omitirAlClonar: true,
      },
      {
        nombre: "firmas_registros",
        pk: "serial",
        fks: { usuario_id: "usuarios" },
        omitirAlClonar: true,
      },
    ],
    raices: ["firmas_credenciales", "firmas_registros"],
  },
  {
    id: "repuestos",
    // Se muestra como «Almacén»; el id interno sigue siendo `repuestos` (cambiarlo exige migración).
    label: "Almacén",
    icono: "🔧",
    version: "v1",
    router: repuestosRoutes,
    // Un movimiento de stock puede asociarse a una orden de trabajo.
    opcionales: ["ordenes_trabajo"],
    tablas: [
      { nombre: "repuestos", pk: "serial" },
      {
        nombre: "repuestos_movimientos",
        pk: "serial",
        // orden_trabajo_id referencia una tabla de OTRO módulo (ver
        // migrations/0050) -- hace falta declararlo para que un clonado a
        // otro tenant remapee bien el id, mismo criterio que
        // documentos.orden_trabajo_id. Es la razón por la que `repuestos`
        // tiene que aparecer DESPUÉS de `ordenes_trabajo` en este array
        // (ver el comentario de arriba sobre el orden).
        fks: {
          repuesto_id: "repuestos",
          usuario_id: "usuarios",
          orden_trabajo_id: "ordenes_trabajo",
        },
      },
      // Los repuestos usados en cada orden de trabajo (0214). El dato es de la ORDEN (se anota aunque la empresa no
      // tenga Almacén, en texto libre) pero se declara aquí por el orden del respaldo: apunta al catálogo y a sus
      // movimientos, que se restauran después de las órdenes, y así el clonado remapea esos ids (deuda declarada).
      {
        nombre: "orden_trabajo_repuestos",
        pk: "serial",
        fks: {
          orden_trabajo_id: "ordenes_trabajo",
          repuesto_id: "repuestos",
          movimiento_id: "repuestos_movimientos",
          creado_por: "usuarios",
        },
      },
    ],
    // repuestos_movimientos cascadea desde su padre (ON DELETE CASCADE, ver
    // migrations/0046) -- no necesita DELETE propio.
    raices: ["repuestos"],
    // `cuota` (el catálogo) NO se mueve a repuestos_movimientos -- a
    // diferencia de lo que hizo Combustible con combustible_lecturas en
    // 0045/PR #73, acá el módulo SÍ tiene POST que crea el recurso base
    // (`POST /`, `POST /bulk`), así que un solo `cuota.tabla` compartido
    // habría dejado esas altas sin límite real. En vez de mover el
    // recurso, se declara uno NUEVO y aparte con `cuotasPorRuta` -- ver el
    // comentario largo en modules/types.ts.
    cuota: { tabla: "repuestos", porDefecto: 50_000 },
    // El histórico de movimientos crece con el trabajo de campo (entradas/
    // salidas), no con el catálogo -- mismo criterio que
    // combustible_lecturas, pero como recurso PROPIO en vez de reemplazar
    // el de catálogo (ver el comentario de `cuota` arriba).
    cuotasPorRuta: [
      {
        ruta: "/movimientos",
        metodo: "POST",
        recurso: "repuestos_movimientos",
        tabla: "repuestos_movimientos",
        porDefecto: 100_000,
      },
    ],
    // Solo registrar un movimiento de stock califica para offline -- ver
    // ADR-0002 §8. `repuesto_id` viaja en el body porque rutasOffline.ts
    // solo matchea rutas literales, sin parámetros de URL. Editar (PUT) y
    // la carga masiva por Excel NO están acá a propósito: editar
    // sobreescribe campos existentes (mismo riesgo que tenía Combustible
    // antes de 0045) y el bulk es un flujo de oficina.
    offline: { escrituras: [{ metodo: "POST", ruta: "/movimientos" }] },
  },
  {
    id: "documentos",
    label: "Documentos",
    icono: "📄",
    version: "v1",
    router: documentosRoutes,
    // Una orden de trabajo puede quedar como evidencia del documento.
    opcionales: ["ordenes_trabajo"],
    tablas: [
      {
        nombre: "documentos",
        pk: "serial",
        // orden_trabajo_id referencia una tabla de OTRO módulo (evidencia
        // del trabajo -- ver migrations/0049) -- hace falta declararlo acá
        // para que un clonado a otro tenant remapee bien el id, mismo
        // criterio que repuestos_movimientos referenciando repuestos/
        // usuarios. Es la razón por la que `ordenes_trabajo` tiene que
        // aparecer ANTES que `documentos` en este array (ver el comentario
        // de arriba sobre el orden).
        fks: { orden_trabajo_id: "ordenes_trabajo" },
      },
      // El archivo adjunto en sí (PDF/imagen) NO viaja en el backup — vive
      // en R2/disco, aparte de Postgres. Lo que se respalda acá es la fila
      // que lo referencia, que es justo lo que hace falta para que una
      // restauración sobre el MISMO tenant vuelva a enlazar los archivos
      // (que nunca se movieron del storage) con sus documentos.
      //
      // `omitirAlClonar` NO es opcional acá: sin él, clonar a otro tenant
      // le daría al destino filas con storage_key apuntando a los archivos
      // del tenant origen. Ver el comentario largo en modules/types.ts.
      {
        nombre: "documentos_versiones",
        pk: "serial",
        fks: { documento_id: "documentos", subido_por: "usuarios" },
        omitirAlClonar: true,
      },
    ],
    raices: ["documentos"],
    cuota: { tabla: "documentos", porDefecto: 20_000 },
    // Crear el registro (metadata) Y subir el archivo adjunto califican
    // para offline -- ver ADR-0002 §8. `/` cubre también pólizas, SOAT,
    // etc.: son `documentos` con otro `nombre_documento`, no un tipo
    // aparte. `/:id/versiones` es la ruta con archivo binario -- el motor
    // offline lo guarda como Blob en IndexedDB, no como JSON (ver
    // client/src/offline/offlineQueue.ts, CampoFormData). Editar y la
    // carga masiva por Excel quedan FUERA a propósito: editar sobreescribe
    // campos existentes, y el bulk es un flujo de oficina con array grande.
    offline: {
      escrituras: [
        { metodo: "POST", ruta: "/" },
        { metodo: "POST", ruta: "/:id/versiones" },
      ],
    },
  },
];

export const MODULOS_ERP = MODULOS.map((m) => m.id);

export function obtenerModulo(id: string): ModuloDefinicion | undefined {
  return MODULOS.find((m) => m.id === id);
}
