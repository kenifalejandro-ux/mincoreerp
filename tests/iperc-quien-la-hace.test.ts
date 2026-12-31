/** tests/iperc-quien-la-hace.test.ts
 *
 * «Asignado a» (#832): cada perfil recibe solo sus tareas, el servidor rechaza las ajenas, y lo llenado sin señal
 * con la lista anterior no se pierde. Sin marcar a nadie, la ven todos.
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";
import { aspectoDelArea, aspectoDelPerfil } from "../client/src/components/iperc/aspectoDeChips";
import {
  PERFILES_DE_TAREA as EN_PANTALLA,
  asignados,
} from "../client/src/components/iperc/quienLaHace";
import {
  PERFILES_DE_TAREA,
  puedeLlenarLaTarea,
} from "../src/server/shared/utils/perfilesAsignados";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";

type Agente = ReturnType<typeof request.agent>;
interface Tarea {
  id: number;
  proceso_actividad: string;
  perfiles_en: string | null;
  items: { id: number }[];
}

describe("la regla", () => {
  const cambio = new Date("2026-12-30T15:00:00.500Z");
  const deMecanico = { perfiles: ["mecanico"], perfiles_en: cambio };

  it("la pantalla y el servidor tienen la misma lista", () => {
    expect(EN_PANTALLA.map((p) => p.id)).toEqual([...PERFILES_DE_TAREA]);
    expect(asignados([]).map((p) => p.texto)).toEqual(["Todos"]);
    expect(asignados(["leader_mina", "conductor_mina"]).map((p) => p.texto)).toEqual([
      "Conductor de mina",
      "Líder de mina",
    ]);
  });

  it("cada área y cada perfil lleva su ícono; un área que no se reconoce, el de lugar", () => {
    const areas = [
      "Cantera",
      "Personal mina",
      "Transporte de carga",
      "Ruta",
      "Producción",
      "Taller",
    ];
    expect(new Set(areas.map((a) => aspectoDelArea(a).icono)).size).toBe(areas.length);
    expect(new Set(areas.map((a) => aspectoDelArea(a).color)).size).toBe(areas.length);
    expect(aspectoDelArea("PRODUCCION").icono).toBe(aspectoDelArea("Producción").icono);
    expect(aspectoDelArea("Zona 4")).toEqual(aspectoDelArea(null));
    const perfiles = ["todos", ...PERFILES_DE_TAREA];
    expect(new Set(perfiles.map((p) => aspectoDelPerfil(p).icono)).size).toBe(perfiles.length);
    expect(new Set(perfiles.map((p) => aspectoDelPerfil(p).color)).size).toBe(perfiles.length);
  });

  it("los dos líderes son uno, y la oficina no tiene límite", () => {
    const deLider = { perfiles: ["leader_mina"], perfiles_en: null };
    expect(puedeLlenarLaTarea("leader_mina2", deLider, null)).toBe(true);
    expect(puedeLlenarLaTarea("conductor_mina", deLider, null)).toBe(false);
    expect(puedeLlenarLaTarea("admin", deLider, undefined)).toBe(true);
    expect(puedeLlenarLaTarea("conductor_mina", { perfiles: [], perfiles_en: cambio }, null)).toBe(
      true
    );
  });

  it("solo pasa una ajena si el teléfono tenía la lista de antes del cambio", () => {
    const con = (vista?: string | null) => puedeLlenarLaTarea("conductor_mina", deMecanico, vista);
    expect(con(null)).toBe(true);
    expect(con("2026-12-29T10:00:00.000Z")).toBe(true);
    expect(con(cambio.toISOString())).toBe(false);
    expect(con("2027-01-05T10:00:00.000Z")).toBe(false);
    expect(con(undefined)).toBe(false);
  });
});

describe("la copia guardada en un teléfono compartido", () => {
  it("no se usa si es de otro perfil; una anterior al cambio sí", async () => {
    vi.resetModules();
    let cuerpo: object = {};
    vi.doMock("../client/src/services/apiClient", () => ({
      apiFetch: async () => new Response(JSON.stringify(cuerpo)),
    }));
    const { leerTareasParaLlenar } = await import("../client/src/components/iperc/ipercCelular");
    cuerpo = { data: [], perfil: "leader_mina" };
    expect(await leerTareasParaLlenar("conductor_mina")).toBeNull();
    expect(await leerTareasParaLlenar("leader_mina2")).toEqual([]);
    cuerpo = { data: [] };
    expect(await leerTareasParaLlenar("conductor_mina")).toEqual([]);
    vi.doUnmock("../client/src/services/apiClient");
  });
});

describe("contra la base", () => {
  const tenants: string[] = [];
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let otraEmpresa: Agente;
  let conductor: Agente;
  let lider: Agente;
  let ssoma: Agente;
  let deTodos: number;
  let deConductor: number;

  const empresa = async (...modulos: string[]) => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenants.push(e.tenant.id);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["iperc", ...modulos].includes(m.id) ? "habilitado" : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    return { e, ag };
  };
  const persona = async (rol: string) => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: `Persona ${rol}`, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status).toBe(200);
    return ag;
  };
  const crearTarea = (nombre: string, extra: object = {}) =>
    admin.post(`${I}/lineas-base`).send({
      proceso_actividad: nombre,
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Transporte",
          peligro: "Talud",
          riesgo: "Golpe",
          prob_inicial: "A",
          sev_inicial: 1,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco",
        },
      ],
      ...extra,
    });
  const aprobada = async (nombre: string, extra: object = {}) => {
    const r = await crearTarea(nombre, extra);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const ok = await admin
      .patch(`${I}/lineas-base/${r.body.id}/estado`)
      .send({ estado: "aprobado" });
    expect(ok.status).toBe(200);
    return r.body.id as number;
  };
  const elegir = (quien: Agente, id: number, perfiles: unknown) =>
    quien.patch(`${I}/lineas-base/${id}/quien-la-hace`).send({ perfiles });
  const tareas = async (quien: Agente) =>
    (await quien.get(`${I}/para-llenar`)).body.data as Tarea[];
  const ids = async (quien: Agente) => (await tareas(quien)).map((t) => t.id).sort((a, b) => a - b);
  /** `vista`: la tarea tal como la tenía el teléfono. */
  const llenar = (quien: Agente, vista: Tarea, extra: object = {}) =>
    quien.post(I).send({
      ...cabeceraDelCelular(),
      origen: "celular",
      area_frente: "Cantera",
      linea_base_id: vista.id,
      perfiles_vistos_en: vista.perfiles_en,
      items: vista.items.map((i) => ({ linea_base_item_id: i.id, comprendido: true })),
      ...extra,
    });

  beforeAll(async () => {
    const propia = await empresa("mantenimiento");
    tenantId = propia.e.tenant.id;
    slug = propia.e.tenant.slug;
    admin = propia.ag;
    otraEmpresa = (await empresa()).ag;
    conductor = await persona("conductor_mina");
    lider = await persona("leader_mina2");
    ssoma = await persona("supervisor_ssoma");
    deTodos = await aprobada("A de todos");
    deConductor = await aprobada("B del conductor", { perfiles: ["conductor_mina"] });
  }, 240_000);

  afterAll(async () => {
    for (const id of tenants) await borrarTenantDePrueba(id);
    await closeDatabase();
  }, 60_000);

  it("cada uno recibe las suyas y las de todos; la oficina y SSOMA, todas", async () => {
    expect(await ids(conductor)).toEqual([deTodos, deConductor]);
    expect(await ids(lider)).toEqual([deTodos]);
    expect(await ids(ssoma)).toEqual([deTodos, deConductor]);
    expect((await conductor.get(`${I}/para-llenar`)).body.perfil).toBe("conductor_mina");
    expect((await lider.get(`${I}/para-llenar`)).body.perfil).toBe("leader_mina");
    const lista = (await admin.get(`${I}/lineas-base`)).body.data as {
      id: number;
      perfiles: string[];
    }[];
    expect(lista.find((l) => l.id === deTodos)?.perfiles).toEqual([]);
    expect(lista.find((l) => l.id === deConductor)?.perfiles).toEqual(["conductor_mina"]);
  });

  it("el servidor rechaza un IPERC de una tarea ajena y no guarda nada", async () => {
    const ajena = (await tareas(conductor)).find((t) => t.id === deConductor)!;
    const antes = (await lider.get(I)).body.data.length;
    const r = await llenar(lider, ajena);
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(r.body.message).toContain("no está asignada a tu perfil");
    expect((await lider.get(I)).body.data).toHaveLength(antes);
    expect((await llenar(conductor, ajena)).status).toBe(201);
  });

  it("lo cambian SSOMA y el administrador; el conductor no, ni otra empresa, ni con un perfil que no existe", async () => {
    expect((await elegir(conductor, deTodos, ["operario"])).status).toBe(403);
    expect((await elegir(otraEmpresa, deTodos, ["operario"])).status).toBe(404);
    expect((await elegir(ssoma, deTodos, ["gerente"])).status).toBe(400);
    expect((await crearTarea("Mala", { perfiles: ["gerente"] })).status).toBe(400);
    const r = await elegir(ssoma, deTodos, ["leader_mina", "conductor_mina", "leader_mina"]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.perfiles).toEqual(["conductor_mina", "leader_mina"]);
    const { rows } = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'iperc.linea_base_quien_la_hace'`,
        [tenantId]
      )
    );
    expect(rows.length).toBeGreaterThan(0);
    // Guardar lo mismo en otro orden no cuenta como un cambio.
    const antes = (await tareas(lider))[0].perfiles_en;
    expect(antes).toEqual(expect.any(String));
    await elegir(admin, deTodos, ["leader_mina", "conductor_mina"]);
    expect((await tareas(lider))[0].perfiles_en).toBe(antes);
  });

  it("lo que se llenó sin señal antes del cambio se guarda; después, ya no", async () => {
    const vieja = (await tareas(conductor)).find((t) => t.id === deConductor)!;
    expect((await elegir(ssoma, deConductor, ["mecanico"])).status).toBe(200);
    expect(await ids(conductor)).toEqual([deTodos]);
    expect((await llenar(conductor, vieja)).status).toBe(201);
    const deAhora = (await tareas(ssoma)).find((t) => t.id === deConductor)!;
    expect((await llenar(conductor, deAhora)).status).toBe(403);
    expect((await llenar(conductor, vieja, { perfiles_vistos_en: undefined })).status).toBe(403);
    // De vuelta a «Todos», la ve y la llena cualquiera.
    await elegir(admin, deConductor, []);
    expect(await ids(lider)).toEqual([deTodos, deConductor]);
  });

  it("las áreas para elegir son las de Mantenimiento; sin ese módulo no hay lista", async () => {
    const vecina = (await empresa("mantenimiento")).ag;
    const crear = async (quien: Agente, nombre: string) => {
      const a = await quien.post("/api/erp/mantenimiento/areas").send({ nombre });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
    };
    await crear(vecina, "Ajena");
    await crear(admin, "Taller");
    await crear(admin, "Cantera");
    const lista = { con_mantenimiento: true, areas: ["Cantera", "Taller"] };
    expect((await admin.get(`${I}/areas`)).body).toEqual(lista);
    expect((await ssoma.get(`${I}/areas`)).body).toEqual(lista);
    expect((await vecina.get(`${I}/areas`)).body.areas).toEqual(["Ajena"]);
    expect((await conductor.get(`${I}/areas`)).status).toBe(403);
    expect((await otraEmpresa.get(`${I}/areas`)).body).toEqual({
      con_mantenimiento: false,
      areas: [],
    });
  });

  it("se corrige el nombre y el área: sigue aprobada y los IPERC ya llenados no cambian", async () => {
    const id = await aprobada("Cargio");
    const corregir = (quien: Agente, datos: object) =>
      quien.patch(`${I}/lineas-base/${id}/datos`).send(datos);
    const laTarea = async () => (await tareas(conductor)).find((t) => t.id === id)!;
    const nombreEn = async (ipercId: number) =>
      (await conductor.get(`${I}/${ipercId}`)).body.linea_base_proceso;
    const deAntes = (await llenar(conductor, await laTarea())).body.id as number;
    const viejo = (await llenar(conductor, await laTarea())).body.id as number;
    // Como los que ya existen en producción: sin el nombre guardado.
    await withTenant(tenantId, (c) =>
      c.query(`UPDATE ipercs SET linea_base_proceso = NULL WHERE tenant_id = $1 AND id = $2`, [
        tenantId,
        viejo,
      ])
    );
    expect(await nombreEn(viejo)).toBe("Cargio");

    const bien = { proceso_actividad: " Carguío ", area_frente: "Cantera Sur" };
    expect((await corregir(conductor, bien)).status).toBe(403);
    expect((await corregir(otraEmpresa, bien)).status).toBe(404);
    expect((await corregir(ssoma, { proceso_actividad: "  " })).status).toBe(400);
    const r = await corregir(ssoma, bien);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // Sigue saliendo para llenar: no volvió a borrador.
    expect(await laTarea()).toMatchObject({
      proceso_actividad: "Carguío",
      area_frente: "Cantera Sur",
    });
    expect(await nombreEn(deAntes)).toBe("Cargio");
    expect(await nombreEn(viejo)).toBe("Cargio");
    const nuevo = (await llenar(conductor, await laTarea())).body.id as number;
    expect(await nombreEn(nuevo)).toBe("Carguío");
    // Sin área también vale.
    expect(
      (await corregir(admin, { proceso_actividad: "Carguío", area_frente: "" })).body.area_frente
    ).toBeNull();
    const { rows } = await withTenant(tenantId, (c) =>
      c.query(
        `SELECT 1 FROM eventos_tiempo_real WHERE tenant_id = $1 AND tipo = 'iperc.linea_base_corregida'`,
        [tenantId]
      )
    );
    expect(rows.length).toBeGreaterThan(0);
  });
});
