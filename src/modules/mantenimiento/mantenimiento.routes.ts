/** src/modules/mantenimiento/mantenimiento.routes.ts
 *
 * Ecosistema «Gestión de mantenimiento». Equipos (lista, alta, edición, quitar, importar desde Excel), áreas
 * (lista, alta, quitar), el resumen y la actividad del Centro y la configuración (reglas y metas). Los equipos son del maestro
 * de unidades (`equipos`, tabla base de la empresa): ver mantenimiento.service.ts.
 *
 * Sin permiso de pestaña a propósito (igual que Proveedores): el acceso lo da el MÓDULO asignado a cada
 * persona, y el perfil Lectura mira pero no escribe (requireNivelParaEscribir corta los métodos de
 * escritura). Escribir es de admin y operador, salvo la configuración, que solo la cambia el admin. Una pestaña
 * más agrandaría la cookie de sesión, que ya está cerca de su tope.
 *
 * Cada cambio deja quién lo hizo y qué ids toca en la auditoría de la empresa (sin copiar los datos del
 * equipo); quitar un equipo guarda además el motivo.
 */
import { Router, type NextFunction, type Request, type Response } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";

import { withTenant } from "../../server/config/database";
import { validate, validateQuery } from "../../server/middleware/validate";
import {
  actualizarEquipoMantenimientoSchema,
  actualizarAreaMantenimientoSchema,
  crearAreaMantenimientoSchema,
  completarEquiposMantenimientoSchema,
  crearEquipoMantenimientoSchema,
  guardarConfigMantenimientoSchema,
  importarEquiposMantenimientoSchema,
  quitarEquipoMantenimientoSchema,
  type ActualizarEquipoMantenimientoInput,
  type CompletarEquiposMantenimientoInput,
  type ActualizarAreaMantenimientoInput,
  type CrearAreaMantenimientoInput,
  type CrearEquipoMantenimientoInput,
  type GuardarConfigMantenimientoInput,
  type ImportarEquiposMantenimientoInput,
  type QuitarEquipoMantenimientoInput,
} from "../../server/schemas/mantenimiento.schema";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { requireRole } from "../../server/shared/middlewares/roles.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { empresaTieneModulo } from "../../server/shared/utils/modulosEmpresa";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { tieneModulo } from "../../server/shared/utils/modulos";
import { getTenantId } from "../../server/shared/utils/request";
import { esLider, ROLES_DE_LIDER } from "../../server/shared/utils/rolesDeLider";
import { visibilidadDe } from "../../server/services/soloLoSuyo.service";
import { unidadesAsignadasA } from "../../server/services/unidadAsignada.service";
import { actividadReciente } from "./mantenimiento.actividad";
import type { AlcanceDelCentro } from "./mantenimiento.centro";
import { areasDePerfil, cifraVisible, type CifraCentro } from "./mantenimiento.cifras";
import { indicadoresDeMantenimiento } from "./mantenimiento.indicadores";
import { recursosDeAlmacen, recursosDeIperc, resumenDeIperc } from "./mantenimiento.recursos";
import "../../server/services/mantenimientoHistorial.worker";
import "../../server/services/mantenimientoTraspasos.worker";
import lideresRouter from "./mantenimiento.lideres.routes";
import planesRouter from "./mantenimiento.planes.routes";
import preventivoRouter from "./mantenimiento.preventivo.routes";
import { MantenimientoService } from "./mantenimiento.service";

const router = Router();
const service = new MantenimientoService();
const escribe = requireRole("admin", "operador");
/** Las reglas y las metas las decide el administrador; las demás personas con el módulo las miran. */
const soloAdmin = requireRole("admin");

const perfilesConArea = new Set(["jefe_mantenimiento", ...ROLES_DE_LIDER, "supervisor_ssoma"]);
const cifrasDeOrdenes: CifraCentro[] = [
  "ordenes_abiertas",
  "ordenes_sin_mecanico",
  "ordenes_por_conformar",
  "ordenes_del_mes",
  "carga_por_mecanico",
  "disponibilidad",
  "mttr",
  "mtbf",
  "horas_perdidas",
  "unidades_con_mas_fallas",
  "correctivo_vs_preventivo",
  "ordenes_de_checklist",
];
const cifrasDeChecklists: CifraCentro[] = [
  "checklists_hechos_hoy",
  "checklists_sin_hoy",
  "unidad_no_apta_estado",
  "unidad_no_apta_motivo",
  "salidas_por_autorizar",
  "checklists_sin_visto_bueno",
];
const cifrasDeFatiga: CifraCentro[] = ["fatiga_no_conducen", "fatiga_sin_revision"];
const areasPermitidasDe = (rol: string | undefined) =>
  perfilesConArea.has(rol ?? "") ? areasDePerfil(rol) : undefined;
const visiblePara = (
  cifra: CifraCentro,
  areas: ReturnType<typeof areasDePerfil>,
  areasPorCifra: Parameters<typeof cifraVisible>[1]
) => cifraVisible(cifra, areasPorCifra, areas);

async function fuentesSegunPerfil(
  client: PoolClient,
  tenantId: string,
  rol: string | undefined,
  areas: ReturnType<typeof areasDePerfil>,
  areasPorCifra: Parameters<typeof cifraVisible>[1]
) {
  if (!perfilesConArea.has(rol ?? "")) return null;
  const necesitaOrdenes =
    areas === null || cifrasDeOrdenes.some((c) => visiblePara(c, areas, areasPorCifra));
  const necesitaChecklists =
    areas === null ||
    cifrasDeChecklists.some((c) => visiblePara(c, areas, areasPorCifra)) ||
    visiblePara("estado_unidades", areas, areasPorCifra);
  const necesitaFatiga =
    areas === null || cifrasDeFatiga.some((c) => visiblePara(c, areas, areasPorCifra));
  const [conOrdenes, conChecklists, conFatiga] = await Promise.all([
    necesitaOrdenes ? empresaTieneModulo(client, tenantId, "ordenes_trabajo") : false,
    necesitaChecklists ? empresaTieneModulo(client, tenantId, "checklists") : false,
    necesitaFatiga ? empresaTieneModulo(client, tenantId, "fatiga") : false,
  ]);
  return { conOrdenes, conChecklists, conFatiga };
}

// Los perfiles de consulta no obtienen lecturas generales del ecosistema. El supervisor SSOMA lee además el estado
// del IPERC de las órdenes (es de su área; esa lectura no trae costos ni precios).
const LECTURAS_DE_SSOMA = [
  "/resumen",
  "/indicadores",
  "/recursos/iperc",
  "/recursos/iperc/resumen",
];
router.use((req: Request, _res: Response, next: NextFunction) => {
  const rol = req.usuario?.rol;
  const lecturasPermitidas =
    rol === "supervisor_ssoma" ? LECTURAS_DE_SSOMA : ["/resumen", "/indicadores"];
  if (
    (esLider(rol) || rol === "supervisor_ssoma") &&
    (req.method !== "GET" || !lecturasPermitidas.includes(req.path))
  ) {
    return next(new AppError(403, "Solo puedes consultar el Centro y los Indicadores de tu área"));
  }
  if (
    (rol === "mecanico" || rol === "conductor_mina") &&
    req.method === "GET" &&
    ["/resumen", "/indicadores"].includes(req.path)
  ) {
    return next(new AppError(403, "Tu perfil no tiene acceso al Centro ni a los Indicadores"));
  }
  next();
});

const filtrosEquiposSchema = z.object({
  q: z.string().trim().max(80).optional(),
  tipo: z.string().trim().max(60).optional(),
  area: z
    .string()
    .trim()
    .regex(/^(\d{1,12}|sin_area)$/)
    .optional(),
});

const filtrosIndicadoresSchema = z.object({
  dias: z.coerce
    .number()
    .int()
    .refine((n) => n === 7 || n === 30 || n === 90, "El periodo es de 7, 30 o 90 días")
    .default(30),
  tipo: z.string().trim().max(60).optional(),
  area: z
    .string()
    .trim()
    .regex(/^(\d{1,12}|sin_area)$/)
    .optional(),
  propiedad: z.enum(["propia", "alquilada"]).optional(),
});

/** Dos personas guardando la misma placa a la vez: la comprobación previa no las ve, el índice único sí. */
async function sinChoques<T>(trabajo: () => Promise<T>, mensaje: string): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new AppError(409, mensaje);
    throw error;
  }
}

const idDe = (req: Request) => Number(req.params.id);

/** Lo de otros módulos se calcula con lo que ESTA persona tiene: sin el módulo no se lee su tabla. */
const fuentesDe = (req: Request) => ({
  conOrdenes: tieneModulo(req.usuario, "ordenes_trabajo"),
  conChecklists: !esLider(req.usuario?.rol) && tieneModulo(req.usuario, "checklists"),
  // La fatiga del equipo del líder la ve él en «Mi jornada»; el Centro es de quien la supervisa.
  conFatiga: !esLider(req.usuario?.rol) && tieneModulo(req.usuario, "fatiga"),
});

type ResumenCentroServidor = Awaited<ReturnType<MantenimientoService["resumen"]>>;

function filtrarResumenCentro(
  resumen: ResumenCentroServidor,
  areas: ReturnType<typeof areasDePerfil> | undefined,
  areasPorCifra: Parameters<typeof cifraVisible>[1],
  vistaLiderResumida: boolean
) {
  if (areas === undefined || areas === null) {
    return { ...resumen, vista_lider_resumida: false };
  }
  const mostrar = (cifra: CifraCentro) => visiblePara(cifra, areas, areasPorCifra);
  const unidadVisible = mostrar("estado_unidades");
  const ordenes = resumen.ordenes
    ? {
        ...resumen.ordenes,
        abiertas: mostrar("ordenes_abiertas") ? resumen.ordenes.abiertas : null,
        urgentes: mostrar("ordenes_abiertas") ? resumen.ordenes.urgentes : null,
        sin_mecanico:
          mostrar("ordenes_sin_mecanico") && !vistaLiderResumida
            ? resumen.ordenes.sin_mecanico
            : null,
        por_conformar:
          mostrar("ordenes_por_conformar") && !vistaLiderResumida
            ? (resumen.ordenes.por_conformar ?? null)
            : null,
        del_mes: mostrar("ordenes_del_mes") ? resumen.ordenes.del_mes : null,
        ordenes_de_checklist:
          mostrar("ordenes_de_checklist") && !vistaLiderResumida
            ? resumen.ordenes.ordenes_de_checklist
            : null,
      }
    : null;
  const checklists = resumen.checklists
    ? {
        hechos_hoy: mostrar("checklists_hechos_hoy") ? resumen.checklists.hechos_hoy : null,
        sin_checklist_hoy: mostrar("checklists_sin_hoy")
          ? resumen.checklists.sin_checklist_hoy
          : null,
        no_aptos_hoy:
          mostrar("unidad_no_apta_estado") || mostrar("unidad_no_apta_motivo")
            ? {
                ...resumen.checklists.no_aptos_hoy,
                casos:
                  mostrar("unidad_no_apta_motivo") && !vistaLiderResumida
                    ? resumen.checklists.no_aptos_hoy.casos
                    : resumen.checklists.no_aptos_hoy.casos.map((caso) => ({
                        ...caso,
                        fallas: null,
                      })),
              }
            : null,
        por_autorizar:
          mostrar("salidas_por_autorizar") && !vistaLiderResumida
            ? resumen.checklists.por_autorizar
            : null,
        sin_visto_bueno:
          mostrar("checklists_sin_visto_bueno") && !vistaLiderResumida
            ? resumen.checklists.sin_visto_bueno
            : null,
      }
    : null;
  const fatiga = resumen.fatiga
    ? {
        no_conducen_hoy:
          mostrar("fatiga_no_conducen") && !vistaLiderResumida
            ? resumen.fatiga.no_conducen_hoy
            : null,
        sin_revision:
          mostrar("fatiga_sin_revision") && !vistaLiderResumida
            ? resumen.fatiga.sin_revision
            : null,
      }
    : null;
  return {
    ...resumen,
    fatiga,
    meta_disponibilidad: mostrar("disponibilidad") ? resumen.meta_disponibilidad : null,
    total: unidadVisible ? resumen.total : null,
    propios: unidadVisible ? resumen.propios : null,
    alquilados: unidadVisible ? resumen.alquilados : null,
    sin_area: unidadVisible ? resumen.sin_area : null,
    areas: unidadVisible && !vistaLiderResumida ? resumen.areas : null,
    por_importar: areas === undefined || areas === null ? resumen.por_importar : null,
    estados: unidadVisible ? resumen.estados : null,
    estado_por_area: unidadVisible && !vistaLiderResumida ? resumen.estado_por_area : null,
    ordenes,
    checklists: vistaLiderResumida ? null : checklists,
    vista_lider_resumida: vistaLiderResumida,
  };
}

type IndicadoresServidor = Awaited<ReturnType<typeof indicadoresDeMantenimiento>>;

function filtrarIndicadores(
  datos: IndicadoresServidor,
  areas: ReturnType<typeof areasDePerfil> | undefined,
  areasPorCifra: Parameters<typeof cifraVisible>[1],
  vistaLiderResumida: boolean
) {
  if (areas === undefined || areas === null) {
    return { ...datos, vista_lider_resumida: false };
  }
  const mostrar = (cifra: CifraCentro) => visiblePara(cifra, areas, areasPorCifra);
  const disponibilidad = mostrar("disponibilidad");
  const mttr = mostrar("mttr");
  const mtbf = mostrar("mtbf");
  const cumplimientoMp = mostrar("cumplimiento_mp");
  const tarjetas = datos.tarjetas
    ? {
        disponibilidad: disponibilidad ? datos.tarjetas.disponibilidad : null,
        mttr: mttr ? datos.tarjetas.mttr : null,
        mtbf: mtbf ? datos.tarjetas.mtbf : null,
      }
    : null;
  const indicadoresOrdenes = datos.ordenes
    ? {
        unidades_con_mas_fallas: mostrar("unidades_con_mas_fallas")
          ? datos.ordenes.unidades_con_mas_fallas
          : null,
        correctivo_vs_preventivo: mostrar("correctivo_vs_preventivo")
          ? datos.ordenes.correctivo_vs_preventivo
          : null,
        antiguedad: mostrar("ordenes_abiertas") ? datos.ordenes.antiguedad : null,
        carga_por_mecanico: mostrar("carga_por_mecanico") ? datos.ordenes.carga_por_mecanico : null,
      }
    : null;
  const horasPerdidas = "horas_perdidas" in datos ? datos.horas_perdidas : null;
  return {
    ...datos,
    unidades: mostrar("estado_unidades") ? datos.unidades : null,
    metas: {
      disponibilidad: disponibilidad ? datos.metas.disponibilidad : null,
      preventivo: cumplimientoMp ? datos.metas.preventivo : null,
      mttr_horas: mttr ? datos.metas.mttr_horas : null,
      mtbf_horas: mtbf ? datos.metas.mtbf_horas : null,
    },
    cumplimiento_preventivo: cumplimientoMp ? datos.cumplimiento_preventivo : null,
    cumplimiento_historial: cumplimientoMp ? datos.cumplimiento_historial : null,
    tarjetas,
    horas_perdidas: mostrar("horas_perdidas") ? horasPerdidas : null,
    costos: null,
    barras:
      vistaLiderResumida || !(disponibilidad || mttr || mtbf)
        ? null
        : (datos.barras?.map((barra) => ({
            ...barra,
            disponibilidad: disponibilidad ? barra.disponibilidad : null,
            mttr: mttr ? barra.mttr : null,
            mtbf: mtbf ? barra.mtbf : null,
            fallas: mtbf ? barra.fallas : null,
          })) ?? null),
    disponibilidad_por_area: disponibilidad ? datos.disponibilidad_por_area : null,
    ordenes: vistaLiderResumida ? null : indicadoresOrdenes,
    checklists: !mostrar("unidad_no_apta_motivo") || vistaLiderResumida ? null : datos.checklists,
    supuestos: mtbf ? datos.supuestos : null,
    vista_lider_resumida: vistaLiderResumida,
  };
}

router.get(
  "/equipos",
  validateQuery(filtrosEquiposSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const filtros = req.validatedQuery as z.infer<typeof filtrosEquiposSchema>;
    res.json(
      await withTenant(tenantId, (client) =>
        service.listarEquipos(client, tenantId, filtros, fuentesDe(req))
      )
    );
  })
);

router.post(
  "/equipos",
  escribe,
  validate(crearEquipoMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as CrearEquipoMantenimientoInput;
    const { equipo, creado } = await sinChoques(
      () =>
        withTenant(tenantId, (client) =>
          service.crearEquipo(client, tenantId, req.usuario!.id, data)
        ),
      "Ya hay un equipo con esa placa o código"
    );
    if (creado && equipo) {
      await registrarAuditoria({
        accion: "mantenimiento.equipo_crear",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { equipoId: equipo.id },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    // `equipo` es null solo si el reintento de un alta cuyo equipo ya se quitó: el pedido se cumplió.
    res.status(creado ? 201 : 200).json(equipo ?? { ok: true });
  })
);

// La ruta termina en /bulk: app.ts le amplía el tamaño del cuerpo a las cargas masivas (esRutaDeCargaMasiva).
router.post(
  "/equipos/bulk",
  escribe,
  validate(importarEquiposMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const filas = req.validatedBody as ImportarEquiposMantenimientoInput;
    const resultado = await sinChoques(
      () =>
        withTenant(tenantId, (client) =>
          service.importarEquipos(client, tenantId, req.usuario!.id, filas)
        ),
      "Algún equipo del archivo ya existe: vuelve a intentarlo"
    );
    // Mismo formato de error que `validate` (campo = «fila.columna»): la pantalla de importación ya lo lee.
    if ("errores" in resultado) return res.status(400).json({ errors: resultado.errores });
    await registrarAuditoria({
      accion: "mantenimiento.equipos_importar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { cantidad: resultado.importados, areasCreadas: resultado.areasCreadas.length },
      contexto: contextoAuditoriaModulo(req),
    });
    res.status(201).json(resultado);
  })
);

// «Desde Operaciones»: las unidades que registró Flota y Mantenimiento aún no completó. ANTES de /:id.
router.get(
  "/equipos/pendientes",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json({
      equipos: await withTenant(tenantId, (client) =>
        service.pendientesDeOperaciones(client, tenantId)
      ),
    });
  })
);

router.post(
  "/equipos/completar",
  escribe,
  validate(completarEquiposMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as CompletarEquiposMantenimientoInput;
    const resultado = await withTenant(tenantId, (client) =>
      service.completarEquipos(client, tenantId, req.usuario!.id, data)
    );
    // Solo ids y cuántas: no se copian los datos de las unidades.
    if (resultado.completados > 0) {
      await registrarAuditoria({
        accion: "mantenimiento.equipos_completar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { cantidad: resultado.completados, ids: resultado.ids },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    res.json(resultado);
  })
);

router.put(
  "/equipos/:id(\\d+)",
  escribe,
  validate(actualizarEquipoMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const data = req.validatedBody as ActualizarEquipoMantenimientoInput;
    const { equipo, campos } = await sinChoques(
      () =>
        withTenant(tenantId, (client) =>
          service.actualizarEquipo(client, tenantId, req.usuario!.id, idDe(req), data)
        ),
      "Ya hay un equipo con esa placa o código"
    );
    // Solo los NOMBRES de lo que cambió, no los valores.
    await registrarAuditoria({
      accion: "mantenimiento.equipo_actualizar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { equipoId: equipo.id, campos },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json(equipo);
  })
);

router.patch(
  "/equipos/:id(\\d+)/quitar",
  escribe,
  validate(quitarEquipoMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { motivo } = req.validatedBody as QuitarEquipoMantenimientoInput;
    await withTenant(tenantId, (client) => service.quitarEquipo(client, tenantId, idDe(req)));
    await registrarAuditoria({
      accion: "mantenimiento.equipo_quitar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { equipoId: idDe(req), motivo },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ ok: true });
  })
);

/** Lo que el líder cuenta en el Centro y en Indicadores; null = la empresa entera. A un líder le pueden asignar solo
 *  personas: las unidades que ellas tienen a su nombre también son de su equipo. */
async function alcanceDelCentro(
  client: PoolClient,
  tenantId: string,
  usuario: { id: string; rol: string }
): Promise<AlcanceDelCentro | null> {
  if (!esLider(usuario.rol)) return null;
  const visibilidad = await visibilidadDe(client, tenantId, usuario);
  if (!visibilidad) return null;
  const suGente = visibilidad.usuarioIds.filter((id) => id !== usuario.id);
  const deSuGente = await unidadesAsignadasA(client, tenantId, suGente);
  return { ...visibilidad, unidadIds: [...new Set([...visibilidad.equipoIds, ...deSuGente])] };
}

router.get(
  "/resumen",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const rol = req.usuario?.rol;
    const areas = areasPermitidasDe(rol);
    const resultado = await withTenant(tenantId, async (client) => {
      const config = await service.obtenerConfig(client, tenantId);
      const fuentes =
        (await fuentesSegunPerfil(
          client,
          tenantId,
          rol,
          areas ?? null,
          config.centro_areas_por_cifra
        )) ?? fuentesDe(req);
      const alcance = await alcanceDelCentro(client, tenantId, req.usuario!);
      const resumen = await service.resumen(client, tenantId, fuentes, alcance);
      const vistaLiderResumida = esLider(rol) && config.lider_centro_resumido;
      return {
        ...filtrarResumenCentro(resumen, areas, config.centro_areas_por_cifra, vistaLiderResumida),
      };
    });
    res.json(resultado);
  })
);

router.get(
  "/actividad",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) => actividadReciente(client, tenantId, fuentesDe(req)))
    );
  })
);

router.get(
  "/indicadores",
  validateQuery(filtrosIndicadoresSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const filtros = req.validatedQuery as z.infer<typeof filtrosIndicadoresSchema>;
    const rol = req.usuario?.rol;
    const areas = areasPermitidasDe(rol);
    const resultado = await withTenant(tenantId, async (client) => {
      const config = await service.obtenerConfig(client, tenantId);
      const fuentes =
        (await fuentesSegunPerfil(
          client,
          tenantId,
          rol,
          areas ?? null,
          config.centro_areas_por_cifra
        )) ?? fuentesDe(req);
      const alcance = await alcanceDelCentro(client, tenantId, req.usuario!);
      const indicadores = await indicadoresDeMantenimiento(
        client,
        tenantId,
        filtros as Parameters<typeof indicadoresDeMantenimiento>[2],
        fuentes,
        alcance?.unidadIds
      );
      return filtrarIndicadores(
        indicadores,
        areas,
        config.centro_areas_por_cifra,
        esLider(rol) && config.lider_centro_resumido
      );
    });
    res.json(resultado);
  })
);

/** «Recursos conectados» (M12): solo se abre a quien TIENE ese módulo. La pantalla ni siquiera dibuja la entrada
 *  sin él; esto cubre la llamada directa. */
const soloConModulo = (modulo: string) => (req: Request, _res: Response, next: NextFunction) =>
  tieneModulo(req.usuario, modulo)
    ? next()
    : next(new AppError(403, "Tu usuario no tiene acceso a este módulo"));

router.get(
  "/recursos/almacen",
  soloConModulo("repuestos"),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) =>
        recursosDeAlmacen(client, tenantId, { conOrdenes: fuentesDe(req).conOrdenes })
      )
    );
  })
);

router.get(
  "/recursos/iperc",
  soloConModulo("iperc"),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) =>
        recursosDeIperc(client, tenantId, { conOrdenes: fuentesDe(req).conOrdenes })
      )
    );
  })
);

router.get(
  "/recursos/iperc/resumen",
  soloConModulo("iperc"),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(
      await withTenant(tenantId, (client) =>
        resumenDeIperc(client, tenantId, { conOrdenes: fuentesDe(req).conOrdenes })
      )
    );
  })
);

router.get(
  "/config",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => service.obtenerConfig(client, tenantId)));
  })
);

router.put(
  "/config",
  soloAdmin,
  validate(guardarConfigMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const cambios = req.validatedBody as GuardarConfigMantenimientoInput;
    const { config, campos } = await withTenant(tenantId, (client) =>
      service.guardarConfig(client, tenantId, req.usuario!.id, cambios)
    );
    // Solo los NOMBRES de lo que cambió. Guardar lo mismo no deja rastro: no cambió nada.
    if (campos.length > 0) {
      await registrarAuditoria({
        accion: "mantenimiento.config_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { campos },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    res.json(config);
  })
);

router.get(
  "/areas",
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    res.json(await withTenant(tenantId, (client) => service.listarAreas(client, tenantId)));
  })
);

router.post(
  "/areas",
  escribe,
  validate(crearAreaMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const { nombre } = req.validatedBody as CrearAreaMantenimientoInput;
    const area = await sinChoques(
      () =>
        withTenant(tenantId, (client) =>
          service.crearArea(client, tenantId, req.usuario!.id, nombre)
        ),
      `Ya hay un área llamada «${nombre}»`
    );
    await registrarAuditoria({
      accion: "mantenimiento.area_crear",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { areaId: area.id },
      contexto: contextoAuditoriaModulo(req),
    });
    res.status(201).json(area);
  })
);

router.patch(
  "/areas/:id(\\d+)",
  escribe,
  validate(actualizarAreaMantenimientoSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    const cambios = req.validatedBody as ActualizarAreaMantenimientoInput;
    const { area, campos } = await sinChoques(
      () =>
        withTenant(tenantId, (client) =>
          service.actualizarArea(client, tenantId, idDe(req), cambios)
        ),
      `Ya hay un área llamada «${cambios.nombre}»`
    );
    // Solo los NOMBRES de lo que cambió; guardar lo mismo no deja rastro.
    if (campos.length > 0) {
      await registrarAuditoria({
        accion: "mantenimiento.area_actualizar",
        tenantId,
        usuarioId: req.usuario!.id,
        detalle: { areaId: area.id, campos },
        contexto: contextoAuditoriaModulo(req),
      });
    }
    res.json(area);
  })
);

router.delete(
  "/areas/:id(\\d+)",
  escribe,
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = getTenantId(req);
    await withTenant(tenantId, (client) => service.quitarArea(client, tenantId, idDe(req)));
    await registrarAuditoria({
      accion: "mantenimiento.area_quitar",
      tenantId,
      usuarioId: req.usuario!.id,
      detalle: { areaId: idDe(req) },
      contexto: contextoAuditoriaModulo(req),
    });
    res.json({ ok: true });
  })
);

router.use(lideresRouter);
router.use("/planes", planesRouter);
router.use("/preventivo", preventivoRouter);

export default router;
