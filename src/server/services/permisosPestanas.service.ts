import type { PoolClient } from "pg";

import { pool, withTenant } from "../config/database";
import { AppError } from "../shared/middlewares/error.middleware";
import type { UsuarioPayload } from "./auth.service";
import {
  getCachedPermisosPestana,
  invalidateCachedPermisosPestana,
  setCachedPermisosPestana,
} from "../shared/utils/permisos-pestana-cache";

export type NivelNavegacion = "submenu" | "pestana" | "accion";

export interface DefinicionPestana {
  modulo: string;
  pestana: string;
  nombre: string;
  nivel: NivelNavegacion;
  padre: string | null;
}

const pestañasTanques: DefinicionPestana[] = [
  ["importar_excel", "Importar Excel"],
  ["historial_despacho", "Historial de despacho"],
  // Las compras en ruta tienen su propia vista, autónoma de la de despachos:
  // el conductor sube desde ahí el comprobante que no pudo subir al comprar.
  ["historial_compras", "Historial de compras"],
  // El reporte de vales por serie: lo ven el grifero y Lectura, solo para mirar.
  ["talonarios", "Talonarios"],
  ["alertas", "Alertas"],
  ["proveedores", "Proveedores"],
  ["surtidores", "Surtidores"],
  ["precios", "Precios"],
  ["registrar_despacho", "Registrar despacho"],
  ["nuevo_tanque", "Nuevo tanque"],
].map(([id, nombre]) => ({
  modulo: "combustible",
  pestana: `tanques:${id}`,
  nombre,
  nivel: "pestana",
  padre: "tanques",
}));

/** Las seis vistas del selector de Histórico, cada una con su permiso: el
 *  `valor` acá es el mismo que el `<option>` de HistoricoCliente.tsx, para
 *  que el front filtre el selector con la misma clave que el back exige. */
const vistasHistorico: DefinicionPestana[] = [
  ["despachos", "Histórico de despachos (tanque propio)"],
  ["recepciones", "Histórico de recepciones de combustible"],
  ["compras_externas", "Histórico de consumo (grifo externo)"],
  ["por_conductor", "Ranking de consumo por conductor"],
  ["por_vehiculo", "Ranking de consumo por vehículo"],
  ["por_grifo", "Ranking de consumo por origen"],
].map(([id, nombre]) => ({
  modulo: "combustible",
  pestana: `historico:${id}`,
  nombre,
  nivel: "pestana",
  padre: "historico",
}));

const accionesTanque: DefinicionPestana[] = [
  ["eliminar", "Eliminar"],
  ["editar", "Editar"],
  ["kardex", "Kardex"],
  ["registrar_lectura_varilla", "Registrar lectura de varilla"],
  ["historial_varilla", "Historial de varilla"],
  ["ver_tanque", "Ver tanque"],
  ["anular_lectura_varilla", "Anular lectura de varilla"],
  // Regularizar vales que faltan (reporte de Talonarios): solo la oficina.
  ["baja_vales", "Regularizar vales"],
].map(([id, nombre]) => ({
  modulo: "combustible",
  pestana: `tanques:acciones:${id}`,
  nombre,
  nivel: "accion",
  padre: "tanques",
}));

const accionesTanquetas: DefinicionPestana[] = [
  ["nueva", "Nueva tanqueta"],
  ["editar", "Editar tanqueta"],
  // Entregar la tanqueta a una unidad con su vale: también lo hace el grifero,
  // y por eso no cuelga de "editar" (que además permite dar de baja).
  ["asignar", "Asignar tanqueta a una unidad"],
  // Recibir la tanqueta de vuelta con su saldo (0143): lo hace el grifero.
  ["retorno", "Registrar retorno de tanqueta"],
].map(([id, nombre]) => ({
  modulo: "combustible",
  pestana: `tanquetas:${id}`,
  nombre,
  nivel: "accion",
  padre: "tanquetas",
}));

const accionesViajes: DefinicionPestana[] = [
  ["nuevo", "Nuevo viaje"],
  // Cerrar, editar y anular: las tres corrigen un viaje ya abierto.
  ["editar", "Editar, cerrar o anular viaje"],
  ["lugares", "Catálogo de lugares"],
  // El ranking de consumo por viaje (antes la vista `historico:por_viaje`, migración 0167).
  ["consumo", "Consumo por viaje"],
  // La pantalla de la gerencia (Control TV): flota, combustible y urea en tiempo real. Admin y
  // Lectura la ven por defecto; el administrador de la empresa la da o quita por persona.
  ["control_tv", "Control TV (pantalla de la gerencia)"],
].map(([id, nombre]) => ({
  modulo: "combustible",
  pestana: `viajes:${id}`,
  nombre,
  nivel: "accion",
  padre: "viajes",
}));

const pestañasUrea: DefinicionPestana[] = [
  ["registrar_vale", "Registrar vale"],
  ["registrar_entrada", "Registrar entrada"],
  // La compra de urea en ruta, con boleta o factura (0119). Aparte del vale:
  // el conductor compra en ruta pero no reparte del almacén.
  ["registrar_compra", "Registrar compra en ruta"],
  // El historial de esas compras, donde se sube la foto después (plazo de 24 h,
  // igual que "tanques:historial_compras" en combustible). Aparte de registrar:
  // registrar crea la compra, esto la consulta y le adjunta el comprobante.
  ["historial_compras", "Historial de compras en ruta"],
  ["registrar_conteo_fisico", "Registrar conteo físico"],
  ["vista", "Vista"],
  ["exportar", "Exportar"],
  // El libro de entradas, vales y conteos con saldo corriente. Consulta pura.
  ["kardex", "Kardex"],
  // La franja de hallazgos abiertos del panel. Es visibilidad de gerencia,
  // igual que "tanques:alertas": ver el reparto por rol más abajo.
  ["hallazgos", "Hallazgos"],
  // El catálogo de precios por proveedor y presentación (0121).
  ["precios", "Precios"],
  // Los litros que trae cada envase (migración 0116). Separado de "vista"
  // porque es la palanca que mueve el stock teórico de todo lo que se
  // cargue después: ver el reparto por rol más abajo.
  ["configuracion", "Configuración"],
  // Corregir los litros de un envase con historial (0130). Reescribe
  // entradas, vales y conteos: nace apagado para TODOS, admin incluido (ver
  // NACEN_APAGADAS).
  ["corregir_litros", "Corregir litros de envases"],
].map(([id, nombre]) => ({
  modulo: "combustible",
  pestana: `urea:${id}`,
  nombre,
  nivel: "pestana",
  padre: "urea",
}));

export const PESTANAS_CONFIGURABLES: DefinicionPestana[] = [
  {
    modulo: "facturacion",
    pestana: "principal",
    nombre: "Facturación",
    nivel: "submenu",
    padre: null,
  },
  { modulo: "combustible", pestana: "tanques", nombre: "Tanques", nivel: "submenu", padre: null },
  ...pestañasTanques,
  ...accionesTanque,
  {
    modulo: "combustible",
    pestana: "historico",
    nombre: "Histórico",
    nivel: "submenu",
    padre: null,
  },
  ...vistasHistorico,
  // Tanquetas / cubetas (0111): el panel con su saldo. Lectura la ve; dar de
  // alta o editar es una acción aparte que Lectura no recibe.
  {
    modulo: "combustible",
    pestana: "tanquetas",
    nombre: "Tanquetas",
    nivel: "submenu",
    padre: null,
  },
  ...accionesTanquetas,
  // Cisternas: lo que quedó en la cisterna del proveedor, con su historial. Lectura la ve
  // (sin repartir): repartir y pasar al tanque siguen siendo "tanques:registrar_despacho".
  {
    modulo: "combustible",
    pestana: "cisternas",
    nombre: "Cisternas",
    nivel: "submenu",
    padre: null,
  },
  // La recepción vive en Cisternas (0175): registrarla, validarla contra la guía y anularla (el
  // control cruzado -- uno registra, otro valida), y repartir el excedente cuando no cabe en el
  // tanque (solo si el tanque tiene marcada la casilla "dejar decidir"; no nace para el grifero: el
  // Admin decide quién). Antes eran `tanques:registrar_recepcion`, `tanques:gestion_recepciones` y
  // `tanques:decidir_excedente`; la migración copia lo que se había marcado a mano.
  ...[
    ["registrar_recepcion", "Registrar recepción"],
    ["gestion_recepciones", "Validar recepciones"],
    ["decidir_excedente", "Decidir excedente de recepción"],
  ].map(([id, nombre]) => ({
    modulo: "combustible",
    pestana: `cisternas:${id}`,
    nombre,
    nivel: "pestana" as const,
    padre: "cisternas",
  })),
  // Registrar la compra de una cisterna, habilitarla a la cancha y anularla: lo hace la encargada.
  // Nace solo para el admin; el operador no la trae por defecto (ver defaultsDeRol) y se le da
  // persona por persona.
  {
    modulo: "combustible",
    pestana: "cisternas:registrar_compra",
    nombre: "Registrar compras de cisterna",
    nivel: "pestana",
    padre: "cisternas",
  },
  // Viajes (0123): A → B de una unidad. Lectura los ve; crearlos o corregirlos
  // es una acción aparte.
  { modulo: "combustible", pestana: "viajes", nombre: "Viajes", nivel: "submenu", padre: null },
  // "Mi viaje" (0124): el panel del conductor para iniciar y terminar SUS
  // viajes. Nace solo para el conductor de ruta.
  { modulo: "combustible", pestana: "mi_viaje", nombre: "Mi viaje", nivel: "submenu", padre: null },
  ...accionesViajes,
  { modulo: "combustible", pestana: "urea", nombre: "Urea", nivel: "submenu", padre: null },
  ...pestañasUrea,
  {
    modulo: "combustible",
    pestana: "auditoria",
    nombre: "Auditoría",
    nivel: "submenu",
    padre: null,
  },
  { modulo: "combustible", pestana: "bitacora", nombre: "Bitácora", nivel: "submenu", padre: null },
  // Cuentas bancarias de los proveedores (ecosistema «Gestión de proveedores», 0199). A qué cuenta se le
  // paga es el dato que más se defrauda: nace SOLO para el admin (ni el operador la trae por defecto) y se
  // da persona por persona. Tres niveles: ver la lista (con el número enmascarado), ver el número
  // completo y agregar, editar o quitar cuentas. Cada uso de los dos últimos queda en la bitácora.
  // Salida de unidades según el checklist (0209). Autorizar nace solo para el admin; omitir preguntas
  // críticas no nace para nadie (ver NACEN_APAGADAS).
  {
    modulo: "checklists",
    pestana: "salida:autorizar",
    nombre: "Autoriza la salida de unidades",
    nivel: "submenu",
    padre: null,
  },
  {
    modulo: "checklists",
    pestana: "salida:omitir_criticas",
    nombre: "Puede omitir preguntas críticas",
    nivel: "submenu",
    padre: null,
  },
  // Conformidad de una orden de trabajo (0210): probar el equipo y liberar la unidad. No nace para nadie, ni
  // para el admin: se le marca a quien firma (SSOMA).
  {
    modulo: "ordenes_trabajo",
    pestana: "conformidad:dar",
    nombre: "Da la conformidad y libera la unidad",
    nivel: "submenu",
    padre: null,
  },
  {
    modulo: "proveedores",
    pestana: "cuentas",
    nombre: "Cuentas bancarias de proveedores",
    nivel: "submenu",
    padre: null,
  },
  {
    modulo: "proveedores",
    pestana: "cuentas:ver_completa",
    nombre: "Ver el número completo de la cuenta",
    nivel: "accion",
    padre: "cuentas",
  },
  {
    modulo: "proveedores",
    pestana: "cuentas:editar",
    nombre: "Agregar, editar y quitar cuentas",
    nivel: "accion",
    padre: "cuentas",
  },
];

export interface PermisoPestana {
  modulo: string;
  pestana: string;
  permitido: boolean;
}

export interface PermisosPestanasDeUsuario {
  modulo: string;
  pestana: string;
  nombre: string;
  permitido: boolean;
  predeterminado: boolean;
  nivel: NivelNavegacion;
  padre: string | null;
}

export type MapaPermisosPestanas = Record<string, boolean>;

export function claveDePestana(modulo: string, pestana: string): string {
  return `${modulo}:${pestana}`;
}

/** Pestañas que nadie recibe por defecto, ni el admin: se habilitan a mano,
 *  persona por persona. Corregir los litros de un envase reescribe su
 *  historial entero; Kenif (2026-10-13): "la persona encargada tendría que
 *  tener habilitado el check". */
/** Para el admin no es parte de su «acceso total»: se le muestra como está y se la puede quitar. Sin esto, al
 *  guardar sus permisos la pantalla la mandaría marcada y quedaría eximido sin que nadie lo decidiera. */
const OPCIONALES_TAMBIEN_PARA_ADMIN: ReadonlySet<string> = new Set([
  "salida:omitir_criticas",
  "conformidad:dar",
]);

const NACEN_APAGADAS: ReadonlySet<string> = new Set([
  "urea:corregir_litros",
  ...OPCIONALES_TAMBIEN_PARA_ADMIN,
]);

export function pestanaPermitida(
  usuario: Pick<UsuarioPayload, "rol" | "permisosPestanas">,
  modulo: string,
  pestana: string
): boolean {
  // El admin ve todo, MENOS lo que nace apagado para todos: eso también se
  // lo tienen que habilitar a él, persona por persona.
  if (usuario.rol === "admin" && !NACEN_APAGADAS.has(pestana)) return true;
  const clave = claveDePestana(modulo, pestana);
  const definition = PESTANAS_CONFIGURABLES.find(
    (item) => item.modulo === modulo && item.pestana === pestana
  );
  if (definition?.padre && !pestanaPermitida(usuario, modulo, definition.padre)) return false;
  const override = usuario.permisosPestanas?.[clave];
  if (override !== undefined) return override;

  // Facturación es exclusiva de Admin (confirmado por Kenif, 2026-10-01):
  // ningún otro rol la ve por defecto, ni siquiera Lectura.
  if (modulo === "facturacion") return false;
  const defaults = defaultsDeRol(usuario.rol);
  if (defaults.has(pestana)) return true;

  // Un submenú apagado por defecto se abre si el admin habilitó algo ADENTRO.
  // Es el caso de las vistas del Histórico para los perfiles de cancha ("el
  // Admin decide si les da acceso a consultar", filas 24-29 de la matriz):
  // sin esto, marcarle una vista a un conductor no serviría de nada, porque
  // el corte por padre de arriba se la bloquearía igual.
  if (definition?.nivel === "submenu") {
    return PESTANAS_CONFIGURABLES.some(
      (hijo) =>
        hijo.modulo === modulo &&
        hijo.padre === pestana &&
        usuario.permisosPestanas?.[claveDePestana(modulo, hijo.pestana)] === true
    );
  }
  return false;
}

/** Matriz robusta de visibilidad por perfil (profile_user.xlsx, hoja "Matriz
 *  robusta", actualizada 2026-10-01). Esto es el DEFAULT -- "configuración
 *  predeterminada para ahorrarle la configuración a las empresas" (Kenif) --
 *  no el límite: cada tenant recorta o amplía desde Administración →
 *  Configuración, y esos overrides ganan sobre lo de acá.
 *
 *  Las tres incoherencias que el propio Excel documenta (Grifero/Combustible,
 *  Encargado/Urea, Conductor/despacho: el submenú padre dice "No visible"
 *  pero sus hijos dicen "Visible") se resuelven habilitando el submenú como
 *  entrada -- sin él, `pestanaPermitida` cortaría por el padre y el rol no
 *  podría llegar a lo único que la matriz sí le concede. */
function defaultsDeRol(rol: UsuarioPayload["rol"]): Set<string> {
  const admin = PESTANAS_CONFIGURABLES.map((item) => item.pestana).filter(
    (pestana) => !NACEN_APAGADAS.has(pestana)
  );
  // Todo menos Facturación (admin-only por defecto, ver pestanaPermitida):
  // Operador ve y opera cualquier módulo -- incluye crear/editar/eliminar en
  // Combustible (ver requireRole en combustible.routes.ts).
  // "Mi viaje" es del conductor: el operador programa y cierra desde Viajes.
  const amplio = admin.filter(
    (item) =>
      item !== "principal" &&
      item !== "mi_viaje" &&
      item !== "cisternas:registrar_compra" &&
      item !== "viajes:control_tv" &&
      // Cuentas bancarias de proveedores: solo el admin, el resto se lo da a mano (ver arriba).
      item !== "cuentas" &&
      item !== "cuentas:ver_completa" &&
      item !== "cuentas:editar" &&
      item !== "salida:autorizar"
  );
  // Lectura: solo lo informativo. Ni "Registrar X", ni Alertas/Proveedores/
  // Surtidores/Precios/Nuevo tanque, ni las acciones de escritura del panel
  // ("No visible / acción bloqueada" en la matriz, distinto de "Solo
  // consulta"). Ve las seis vistas del Histórico.
  const lectura = [
    "tanques",
    "tanques:importar_excel",
    "tanques:historial_despacho",
    "tanques:historial_compras",
    "tanques:talonarios",
    "tanques:acciones:kardex",
    "tanques:acciones:historial_varilla",
    "tanques:acciones:ver_tanque",
    "tanquetas",
    "cisternas",
    "viajes",
    "viajes:consumo",
    "viajes:control_tv",
    "historico",
    ...vistasHistorico.map((item) => item.pestana),
    "urea",
    "urea:vista",
    "urea:exportar",
    "urea:kardex",
    "auditoria",
    "bitacora",
  ];
  // Encargado de Urea: solo Urea, nada de Tanques ni Histórico. El catálogo
  // de presentaciones queda AFUERA: cambiar los litros de la caja corre el
  // stock teórico de todo lo que se cargue después, y el encargado es la
  // misma persona que recibe, reparte y cuenta (cero segregación, ver
  // combustible.routes.ts). Darle también el número contra el que se compara
  // su propio conteo sería cerrarle el círculo. El admin se lo puede
  // habilitar a mano si decide lo contrario.
  //
  // Los HALLAZGOS también quedan afuera, por el mismo motivo que el grifero no
  // ve las alertas de combustible: son las alertas sobre el trabajo de la
  // propia persona. Que el controlado vea en tiempo real qué disparó una
  // alerta le enseña exactamente qué no repetir.
  //
  // Y el catálogo de PRECIOS (0121): es la referencia contra la que se compara
  // la boleta de cada compra en ruta. Cargarlo también el encargado sería,
  // otra vez, darle el número contra el que se lo controla.
  const fueraDelEncargado = new Set(["urea:configuracion", "urea:hallazgos", "urea:precios"]);
  const urea = [
    "urea",
    ...pestañasUrea
      .filter((item) => !fueraDelEncargado.has(item.pestana) && !NACEN_APAGADAS.has(item.pestana))
      .map((item) => item.pestana),
  ];
  // Grifero: lo de cancha. Anular su propia varilla mal tipeada entra, con
  // motivo obligatorio y dejando alerta (nota de la fila 21 de la matriz).
  const grifero = [
    "tanques",
    "cisternas:registrar_recepcion",
    "tanques:registrar_despacho",
    "tanques:talonarios",
    "tanques:acciones:registrar_lectura_varilla",
    "tanques:acciones:anular_lectura_varilla",
    "tanques:acciones:historial_varilla",
    "tanques:acciones:ver_tanque",
    "tanquetas",
    "tanquetas:asignar",
    "tanquetas:retorno",
    "cisternas",
  ];
  // Conductor: solo el despacho externo. Las vistas del Histórico nacen
  // apagadas para los tres perfiles de cancha -- "el Admin decide si les da
  // acceso a consultar", nota de las filas 24-29.
  //
  // 0119: también la compra de urea en ruta -- Kenif: "igual que combustible".
  // Solo eso de Urea: ni el reparto del almacén, ni los listados, ni el stock.
  const conductor = [
    "tanques",
    "tanques:registrar_despacho",
    // Sus compras, para subir el comprobante después (solo las suyas, y sin
    // anular). El historial de DESPACHOS es del grifero.
    "tanques:historial_compras",
    "urea",
    "urea:registrar_compra",
    "urea:historial_compras",
    "mi_viaje",
  ];
  switch (rol) {
    case "admin":
      return new Set(admin);
    case "operador":
      return new Set(amplio);
    case "lectura":
      return new Set(lectura);
    case "grifero":
      return new Set(grifero);
    case "conductor_ruta":
      return new Set(conductor);
    case "encargado_urea":
      return new Set(urea);
    // Mantenimiento (0202) y flujo de mina (0218): ninguno tiene pestañas de Combustible. Sus pestañas llegan
    // con la entrega que les abra un módulo.
    case "mecanico":
    case "supervisor_ssoma":
      return new Set<string>();
    // El conductor de mina y el operario (0229) solo entran a Combustible por sus tanquetas: cargan desde la
    // tanqueta que les asignaron. Que la pestaña esté a la vista lo decide el interruptor de su empresa.
    case "operario":
    case "conductor_mina":
      return new Set(["tanques", "tanques:registrar_despacho"]);
    // El jefe de mantenimiento da la conformidad de las reparaciones (F3).
    case "jefe_mantenimiento":
      return new Set(["conformidad:dar"]);
    // El líder autoriza la salida de las unidades de su gente (F2b-2b); lo demás no trae pestañas.
    case "leader_mina":
    case "leader_mina2":
      return new Set(["salida:autorizar"]);
  }
}

export async function mapaPermisosPestanas(
  usuarioId: string,
  tenantId: string,
  db: PoolClient | typeof pool = pool
): Promise<MapaPermisosPestanas> {
  const result = await db.query(
    `SELECT modulo, pestana, permitido
       FROM usuario_permisos_pestana
      WHERE usuario_id = $1 AND tenant_id = $2`,
    [usuarioId, tenantId]
  );
  return Object.fromEntries(
    result.rows.map((fila) => [claveDePestana(fila.modulo, fila.pestana), fila.permitido])
  );
}

/** Cuántas personas pueden usar hoy una casilla que se marca a mano: activas, admin u operador, con la casilla
 *  y con su módulo en «Operar» (en «Consultas» o sin el módulo la ruta las rechaza). Vive aquí porque lee las
 *  tablas de permisos: un módulo no las consulta por su cuenta. Va dentro de `withTenant`. */
export async function cuantosOperanConCasilla(
  client: PoolClient,
  tenantId: string,
  modulo: string,
  pestana: string
): Promise<number> {
  // El jefe de mantenimiento puede traer la casilla de fábrica: cuenta salvo que se la hayan quitado a mano.
  const jefeLaTrae = defaultsDeRol("jefe_mantenimiento").has(pestana);
  const r = await client.query<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM usuarios u
       JOIN usuario_modulos um
         ON um.usuario_id = u.id AND um.modulo::text = $2 AND um.nivel = 'operar'
       LEFT JOIN usuario_permisos_pestana p
         ON p.usuario_id = u.id AND p.tenant_id = u.tenant_id AND p.modulo = $2 AND p.pestana = $3
      WHERE u.tenant_id = $1 AND u.activo
        AND ((p.permitido AND u.rol IN ('admin', 'operador', 'jefe_mantenimiento'))
             OR ($4::boolean AND u.rol = 'jefe_mantenimiento' AND p.permitido IS NULL))`,
    [tenantId, modulo, pestana, jefeLaTrae]
  );
  return r.rows[0].total;
}

/** Los permisos de pestaña puestos a mano de una persona, para armar `req.usuario` en cada request: del
 *  cache de 60 s o, si falta, de la base (y se vuelve a guardar). */
export async function permisosPestanasDe(
  usuarioId: string,
  tenantId: string
): Promise<MapaPermisosPestanas> {
  const guardado = await getCachedPermisosPestana(usuarioId);
  if (guardado) return guardado;
  const mapa = await withTenant(tenantId, (client) =>
    mapaPermisosPestanas(usuarioId, tenantId, client)
  );
  await setCachedPermisosPestana(usuarioId, mapa);
  return mapa;
}

export async function listarPermisosPestanasService(
  tenantId: string,
  usuarioId: string
): Promise<PermisosPestanasDeUsuario[]> {
  return withTenant(tenantId, (client) =>
    listarPermisosPestanasEnTransaccion(client, tenantId, usuarioId)
  );
}

export async function listarPermisosPestanasEnTransaccion(
  client: PoolClient,
  tenantId: string,
  usuarioId: string
): Promise<PermisosPestanasDeUsuario[]> {
  const roleResult = await client.query<{ rol: UsuarioPayload["rol"] }>(
    `SELECT rol FROM usuarios WHERE id = $1 AND tenant_id = $2`,
    [usuarioId, tenantId]
  );
  if (!roleResult.rowCount) throw new AppError(404, "Usuario no encontrado");
  const rol = roleResult.rows[0].rol;
  const rows = await client.query(
    `SELECT modulo, pestana, permitido FROM usuario_permisos_pestana
      WHERE tenant_id = $1 AND usuario_id = $2 ORDER BY modulo, pestana`,
    [tenantId, usuarioId]
  );
  const overrides = new Map(
    rows.rows.map((fila) => [claveDePestana(fila.modulo, fila.pestana), fila.permitido as boolean])
  );
  return PESTANAS_CONFIGURABLES.map(({ modulo, pestana, nombre, nivel, padre }) => {
    const defaultUser = { rol } as Pick<UsuarioPayload, "rol"> & {
      permisosPestanas: Record<string, boolean>;
    };
    const predeterminado = pestanaPermitida(defaultUser, modulo, pestana);
    const padreDefinicion = padre
      ? PESTANAS_CONFIGURABLES.find((item) => item.modulo === modulo && item.pestana === padre)
      : undefined;
    const padrePermitido = padreDefinicion
      ? (overrides.get(claveDePestana(modulo, padreDefinicion.pestana)) ??
        pestanaPermitida(defaultUser, modulo, padreDefinicion.pestana))
      : true;
    const permitidoDirecto = overrides.get(claveDePestana(modulo, pestana)) ?? predeterminado;
    return {
      modulo,
      pestana,
      nombre,
      permitido:
        rol === "admin" && !OPCIONALES_TAMBIEN_PARA_ADMIN.has(pestana)
          ? true
          : padrePermitido && permitidoDirecto,
      predeterminado,
      nivel,
      padre,
    };
  });
}

export async function guardarPermisosPestanas(
  client: PoolClient,
  tenantId: string,
  usuarioId: string,
  permisos: PermisoPestana[]
): Promise<void> {
  const validas = new Set(PESTANAS_CONFIGURABLES.map((p) => claveDePestana(p.modulo, p.pestana)));
  if (permisos.some((p) => !validas.has(claveDePestana(p.modulo, p.pestana)))) {
    throw new AppError(400, "Hay una pestaña que no se puede configurar");
  }
  const usuario = await client.query<{ rol: UsuarioPayload["rol"] }>(
    `SELECT rol FROM usuarios WHERE id = $1 AND tenant_id = $2`,
    [usuarioId, tenantId]
  );
  if (!usuario.rowCount) throw new AppError(404, "Usuario no encontrado");
  const rol = usuario.rows[0].rol;
  if (
    rol === "admin" &&
    permisos.some((p) => !p.permitido && !OPCIONALES_TAMBIEN_PARA_ADMIN.has(p.pestana))
  ) {
    throw new AppError(400, "El perfil Admin conserva acceso total a todos los módulos y pestañas");
  }

  await client.query(
    `DELETE FROM usuario_permisos_pestana WHERE tenant_id = $1 AND usuario_id = $2`,
    [tenantId, usuarioId]
  );
  for (const permiso of permisos) {
    const predeterminado = pestanaPermitida(
      { rol, permisosPestanas: {} },
      permiso.modulo,
      permiso.pestana
    );
    if (permiso.permitido === predeterminado) continue;
    await client.query(
      `INSERT INTO usuario_permisos_pestana (tenant_id, usuario_id, modulo, pestana, permitido)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, usuarioId, permiso.modulo, permiso.pestana, permiso.permitido]
    );
  }
}

export async function actualizarPermisosPestanasTenantService(
  tenantId: string,
  usuarioId: string,
  permisos: PermisoPestana[]
): Promise<{ pestanas: PermisosPestanasDeUsuario[]; recorta: boolean }> {
  const antes = await listarPermisosPestanasService(tenantId, usuarioId);
  await withTenant(tenantId, async (client) => {
    await guardarPermisosPestanas(client, tenantId, usuarioId, permisos);
  });
  // Ya confirmado el cambio: el siguiente request de esa persona lee lo nuevo, no el cache.
  await invalidateCachedPermisosPestana(usuarioId);
  const despues = await listarPermisosPestanasService(tenantId, usuarioId);
  const antesPorClave = new Map(
    antes.map((p) => [claveDePestana(p.modulo, p.pestana), p.permitido])
  );
  const recorta = despues.some(
    (p) => antesPorClave.get(claveDePestana(p.modulo, p.pestana)) === true && !p.permitido
  );
  return { pestanas: despues, recorta };
}
