/** tests/iperc-firmantes.test.ts
 *
 * Los compañeros firman el IPERC desde su propio celular (#771, PR 3b):
 *  · Quien llenó el IPERC (o el administrador) elige de la lista a quiénes deben firmarlo; nadie más.
 *  · Cada elegido lo ve en «Por firmar», lo abre (detalle y PDF) aunque no sea de su gente, y deja de verlo al firmar.
 *  · Solo se elige personal de campo activo de la misma empresa, sin repetir y sin el propio autor; hasta 19.
 *  · «La firma lo cierra»: aprobado o rechazado, la lista no cambia. Quien ya firmó no se quita.
 *  · El PDF imprime en los renglones 2 a 20 solo a quienes firmaron.
 */
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { cabeceraDelCelular } from "./iperc-cabecera-fixture";
import { MODULOS } from "../src/modules/registry";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const I = "/api/erp/iperc";
const ORIGEN = "http://localhost:5173";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;
interface Persona {
  ag: Agente;
  id: string;
}

describe("Los compañeros firman el IPERC", () => {
  let tenantId: string;
  let slug: string;
  let admin: Agente;
  let autor: Persona;
  let c2: Persona;
  let c3: Persona;
  let extraño: Persona;
  let lider: Persona;
  let ssoma: Persona;
  let otraEmpresaId: string;
  let ajenoId: string;
  let baseId: number;
  let itemIds: number[];

  const persona = async (rol: string, nombre: string): Promise<Persona> => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: alta.body.id as string };
  };
  const llenar = async (quien: Agente) => {
    const r = await quien.post(I).send({
      origen: "celular",
      area_frente: "Cantera",
      ...cabeceraDelCelular(),
      linea_base_id: baseId,
      items: itemIds.map((id) => ({ linea_base_item_id: id, comprendido: true })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as number;
  };
  const firmar = (quien: Agente, id: number) =>
    quien
      .post(`/api/erp/firmas/registros/iperc/${id}/dibujada`)
      .set("Origin", ORIGEN)
      .send({ firmaPng: PNG });
  const elegir = (quien: Agente, id: number, ids: string[]) =>
    quien.put(`${I}/${id}/firmantes`).send({ usuario_ids: ids });
  const porFirmar = async (quien: Agente) => {
    const r = await quien.get(`${I}/por-firmar`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.data as { id: number }[]).map((x) => x.id);
  };
  /** Las imágenes que trae el PDF (cada firma dibujada es una). */
  const imagenesDelPdf = async (quien: Agente, id: number) => {
    const r = await quien
      .get(`${I}/${id}/pdf`)
      .buffer(true)
      .parse((res, cb) => {
        const trozos: Buffer[] = [];
        res.on("data", (t: Buffer) => trozos.push(t));
        res.on("end", () => cb(null, Buffer.concat(trozos)));
      });
    expect(r.status).toBe(200);
    return (r.body as Buffer).toString("latin1").match(/\/Subtype \/Image/g)?.length ?? 0;
  };

  beforeAll(async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    tenantId = e.tenant.id;
    slug = e.tenant.slug;
    const r = await request(app)
      .put(`/api/platform/tenants/${tenantId}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["iperc", "firmas", "mantenimiento"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    admin = request.agent(app);
    const login = await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);

    autor = await persona("conductor_mina", "Autor Uno");
    c2 = await persona("conductor_mina", "Conductor Dos");
    c3 = await persona("conductor_mina", "Conductor Tres");
    extraño = await persona("conductor_mina", "Conductor Cuatro");
    lider = await persona("leader_mina", "Líder Uno");
    ssoma = await persona("supervisor_ssoma", "Ing. SSOMA");

    // Otra empresa: su gente nunca se puede elegir.
    const otra = await crearTenantDePrueba(PASSWORD);
    otraEmpresaId = otra.tenant.id;
    const adminOtra = request.agent(app);
    await adminOtra
      .post("/api/auth/login")
      .send({ tenantSlug: otra.tenant.slug, email: otra.usuario.email, password: PASSWORD });
    const ajeno = await adminOtra
      .post("/api/erp/usuarios")
      .send({ nombre: "Ajeno", dni: dniUnico(), password: PASSWORD, rol: "conductor_mina" });
    expect(ajeno.status, JSON.stringify(ajeno.body)).toBe(201);
    ajenoId = ajeno.body.id as string;

    const base = await admin.post(`${I}/lineas-base`).send({
      proceso_actividad: "Carguío",
      area_frente: "Cantera",
      items: [
        {
          etapa_actividad: "Carguío",
          peligro: "Caída de rocas",
          riesgo: "Golpe",
          prob_inicial: "B",
          sev_inicial: 3,
          prob_residual: "D",
          sev_residual: 4,
          medidas_control: "Casco",
        },
      ],
    });
    expect(base.status, JSON.stringify(base.body)).toBe(201);
    baseId = base.body.id;
    expect(
      (await admin.patch(`${I}/lineas-base/${baseId}/estado`).send({ estado: "aprobado" })).status
    ).toBe(200);
    itemIds = ((await admin.get(`${I}/lineas-base/${baseId}`)).body.items as { id: number }[]).map(
      (i) => i.id
    );
  }, 240_000);

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await borrarTenantDePrueba(otraEmpresaId);
    await closeDatabase();
  }, 60_000);

  it("la lista de compañeros trae al personal de campo, sin quien consulta ni a otras empresas", async () => {
    const r = await autor.ag.get(`${I}/firmantes-posibles`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const ids = (r.body.data as { id: string }[]).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([c2.id, c3.id, extraño.id, lider.id]));
    expect(ids).not.toContain(autor.id);
    expect(ids).not.toContain(ssoma.id);
    expect(ids).not.toContain(ajenoId);
  });

  it("solo quien lo llenó elige quién firma; el resto, ni se entera de que existe", async () => {
    const id = await llenar(autor.ag);
    expect((await elegir(c2.ag, id, [c3.id])).status).toBe(404);
    expect((await elegir(lider.ag, id, [c3.id])).status).toBe(404);
    expect((await elegir(ssoma.ag, id, [c3.id])).status).toBe(403);
    const ok = await elegir(autor.ag, id, [c2.id, c3.id]);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((ok.body.data as unknown[]).length).toBe(2);
    // El administrador también puede (contingencia).
    expect((await elegir(admin, id, [c2.id])).status).toBe(200);
  });

  it("cada elegido lo ve en «Por firmar», lo abre y deja de verlo al firmar; el que no está, no ve nada", async () => {
    const id = await llenar(autor.ag);
    expect((await elegir(autor.ag, id, [c2.id, c3.id])).status).toBe(200);

    expect(await porFirmar(c2.ag)).toContain(id);
    expect(await porFirmar(c3.ag)).toContain(id);
    expect(await porFirmar(extraño.ag)).not.toContain(id);

    // El elegido abre el detalle y el PDF; quien no está elegido no.
    expect((await c2.ag.get(`${I}/${id}`)).status).toBe(200);
    expect((await c2.ag.get(`${I}/${id}/pdf`)).status).toBe(200);
    expect((await extraño.ag.get(`${I}/${id}`)).status).toBe(404);
    expect((await extraño.ag.get(`${I}/${id}/pdf`)).status).toBe(404);
    // No aparece mezclado en su lista «Mis IPERC».
    const suyos = await c2.ag.get(`${I}?pageSize=50`);
    expect((suyos.body.data as { id: number }[]).map((x) => x.id)).not.toContain(id);

    expect((await firmar(c2.ag, id)).status).toBeLessThan(300);
    expect(await porFirmar(c2.ag)).not.toContain(id);
    expect(await porFirmar(c3.ag)).toContain(id);

    // Quien llenó el IPERC ve quién ya firmó.
    const detalle = await autor.ag.get(`${I}/${id}`);
    const firmantes = detalle.body.firmantes as { usuario_id: string; firmada_en: string | null }[];
    expect(firmantes.find((f) => f.usuario_id === c2.id)?.firmada_en).toBeTruthy();
    expect(firmantes.find((f) => f.usuario_id === c3.id)?.firmada_en).toBeNull();
  });

  it("solo se eligen personas de campo de la empresa, sin repetir, y el autor no se cuenta", async () => {
    const id = await llenar(autor.ag);
    // Otra empresa, SSOMA (no es personal de campo) y un usuario inexistente: se rechaza todo.
    expect((await elegir(autor.ag, id, [ajenoId])).status).toBe(400);
    expect((await elegir(autor.ag, id, [ssoma.id])).status).toBe(400);
    expect((await elegir(autor.ag, id, ["00000000-0000-4000-8000-0000000000aa"])).status).toBe(400);
    expect((await elegir(autor.ag, id, ["no-es-un-id"])).status).toBe(400);
    // Repetidos y el propio autor se ignoran.
    const ok = await elegir(autor.ag, id, [c2.id, c2.id, autor.id]);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((ok.body.data as unknown[]).length).toBe(1);
    // Máximo 19 (renglones 2 a 20).
    const veinte = Array.from(
      { length: 20 },
      (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
    );
    expect((await elegir(autor.ag, id, veinte)).status).toBe(400);
  });

  it("quien ya firmó no se quita de la lista; el que no firmó sí", async () => {
    const id = await llenar(autor.ag);
    expect((await elegir(autor.ag, id, [c2.id, c3.id])).status).toBe(200);
    expect((await firmar(c2.ag, id)).status).toBeLessThan(300);

    const r = await elegir(autor.ag, id, []);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const quedan = (r.body.data as { usuario_id: string }[]).map((f) => f.usuario_id);
    expect(quedan).toEqual([c2.id]);
    expect(await porFirmar(c3.ag)).not.toContain(id);
  });

  it("«la firma lo cierra»: aprobado, ya no se cambia quién firma ni aparece en «Por firmar»", async () => {
    const id = await llenar(autor.ag);
    expect((await elegir(autor.ag, id, [c2.id])).status).toBe(200);
    expect((await firmar(autor.ag, id)).status).toBeLessThan(300);
    expect((await firmar(admin, id)).status).toBeLessThan(300);
    const ap = await admin.patch(`${I}/${id}/estado`).send({ estado: "aprobado" });
    expect(ap.status, JSON.stringify(ap.body)).toBe(200);

    const tarde = await elegir(autor.ag, id, [c2.id, c3.id]);
    expect(tarde.status).toBe(409);
    // El que no alcanzó a firmar ya no tiene nada pendiente en un IPERC cerrado.
    expect(await porFirmar(c2.ag)).not.toContain(id);
  });

  it("el PDF imprime a quienes firmaron, no a quienes solo fueron elegidos", async () => {
    const id = await llenar(autor.ag);
    expect((await firmar(autor.ag, id)).status).toBeLessThan(300);
    const base = await imagenesDelPdf(admin, id);

    expect((await elegir(autor.ag, id, [c2.id, c3.id])).status).toBe(200);
    // Elegidos que todavía no firmaron: el PDF no cambia.
    expect(await imagenesDelPdf(admin, id)).toBe(base);

    expect((await firmar(c2.ag, id)).status).toBeLessThan(300);
    const conUno = await imagenesDelPdf(admin, id);
    expect(conUno).toBeGreaterThan(base);
    expect((await firmar(c3.ag, id)).status).toBeLessThan(300);
    expect(await imagenesDelPdf(admin, id)).toBeGreaterThan(conUno);
  });

  it("al eliminar el IPERC en borrador se va también su lista de firmantes", async () => {
    const id = await llenar(autor.ag);
    expect((await elegir(autor.ag, id, [c2.id])).status).toBe(200);
    expect((await admin.delete(`${I}/${id}`)).status).toBe(200);
    expect(await porFirmar(c2.ag)).not.toContain(id);
  });

  // Va al final: restaurar reemplaza los datos de la otra empresa.
  it("al clonar el respaldo, los firmantes apuntan al IPERC y a las personas copiadas", async () => {
    const id = await llenar(autor.ag);
    expect((await elegir(autor.ag, id, [c2.id, c3.id])).status).toBe(200);
    const firmantes = async (empresa: string) => {
      const r = await withTenant(empresa, (c) =>
        c.query<{ iperc_id: number; nombre: string }>(
          `SELECT fm.iperc_id, u.nombre FROM iperc_firmantes fm
             JOIN ipercs i ON i.id = fm.iperc_id AND i.tenant_id = fm.tenant_id
             JOIN usuarios u ON u.id = fm.usuario_id AND u.tenant_id = fm.tenant_id
            WHERE fm.tenant_id = $1 ORDER BY fm.iperc_id, u.nombre`,
          [empresa]
        )
      );
      return r.rows;
    };
    const originales = await firmantes(tenantId);
    expect(originales.filter((f) => f.iperc_id === id).map((f) => f.nombre)).toEqual([
      "Conductor Dos",
      "Conductor Tres",
    ]);

    const backup = await request(app)
      .post(`/api/platform/tenants/${tenantId}/backups`)
      .set("Authorization", BEARER);
    expect(backup.status, JSON.stringify(backup.body)).toBe(201);
    const restaurado = await request(app)
      .post(`/api/platform/backups/${backup.body.backup.id}/restaurar`)
      .set("Authorization", BEARER)
      .send({ targetTenantId: otraEmpresaId, confirmar: true });
    expect(restaurado.status, JSON.stringify(restaurado.body)).toBe(200);

    const copiados = await firmantes(otraEmpresaId);
    expect(copiados.map((f) => f.nombre).sort()).toEqual(originales.map((f) => f.nombre).sort());
    expect(copiados.map((f) => f.iperc_id)).not.toContain(id);
    // Lo que se le dijo al conductor (#803) también se copia: es una lista de textos.
    const salidas = async (empresa: string) =>
      (
        await withTenant(empresa, (c) =>
          c.query(
            `SELECT salida, salida_motivos FROM ipercs WHERE tenant_id = $1 AND salida IS NOT NULL ORDER BY id`,
            [empresa]
          )
        )
      ).rows;
    const antes = await salidas(tenantId);
    expect(antes[0].salida_motivos).toContain("Trabajos en altura");
    expect(await salidas(otraEmpresaId)).toEqual(antes);
  });
});
