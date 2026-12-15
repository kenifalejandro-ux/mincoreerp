/** tests/mantenimiento-horas-parada.test.ts
 *
 * Las horas perdidas duran lo que dura la parada de la unidad: desde que se crea la orden correctiva hasta que
 * la unidad queda LIBRE. Con la regla de conformidad encendida (y la de liberación del líder), eso no es la
 * fecha de cierre: la unidad sigue parada mientras falte alguno de esos pasos (F5). Sin las reglas, o con los
 * pasos ya dados, cuenta hasta el último de ellos.
 */
import { describe, it, expect, afterAll } from "vitest";
import request from "supertest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, idUnico } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";
import { MODULOS } from "../src/modules/registry";

const PASSWORD = "ClaveDePrueba123";
const MANT = "/api/erp/mantenimiento";

describe("Mantenimiento: horas perdidas hasta que la unidad queda libre (F5)", () => {
  const empresas: string[] = [];

  afterAll(async () => {
    for (const id of empresas) await borrarTenantDePrueba(id);
    await closeDatabase();
  });

  const empresa = async () => {
    const e = await crearTenantDePrueba(PASSWORD);
    empresas.push(e.tenant.id);
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", `Bearer ${env.platformAdminToken}`)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["mantenimiento", "ordenes_trabajo"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(login.status).toBe(200);
    const sql = (texto: string, params: unknown[] = []) =>
      withTenant(e.tenant.id, (c) => c.query(texto, [e.tenant.id, ...params]));
    const placa = idUnico("U").slice(-12).toUpperCase();
    const u = await ag.post(`${MANT}/equipos`).send({ placa_codigo: placa, tipo: "Volquete" });
    expect(u.status, JSON.stringify(u.body)).toBe(201);
    return { ag, sql, usuarioId: e.usuario.id as string, equipoId: Number(u.body.id) };
  };
  type Empresa = Awaited<ReturnType<typeof empresa>>;

  /** Una correctiva completada: creada hace 30 h, cerrada hace 10 h; la conformidad hace `conformidad` h (o sin
   *  darla). */
  const completada = (
    e: Empresa,
    conformidad: number | null,
    requiere = true,
    liberacion?: { cuando: number | null }
  ) =>
    e.sql(
      `INSERT INTO ordenes_trabajo (tenant_id, equipo_id, titulo, tipo, estado, creado_por, creado_en,
                                    fecha_cierre, requiere_conformidad, conformidad_en,
                                    requiere_liberacion, liberada_en)
       VALUES ($1, $2, 'Prueba', 'correctivo', 'completada', $3,
               now() - interval '30 hours', now() - interval '10 hours', $4,
               CASE WHEN $5::int IS NULL THEN NULL ELSE now() - make_interval(hours => $5::int) END,
               $6,
               CASE WHEN $7::int IS NULL THEN NULL ELSE now() - make_interval(hours => $7::int) END)`,
      [e.equipoId, e.usuarioId, requiere, conformidad, !!liberacion, liberacion?.cuando ?? null]
    );
  const regla = async (e: Empresa, cambios: Record<string, boolean>) =>
    expect((await e.ag.put(`${MANT}/config`).send(cambios)).status).toBe(200);
  const horasPerdidas = async (e: Empresa) => {
    const r = await e.ag.get(`${MANT}/indicadores?dias=7`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.horas_perdidas as number;
  };

  it("con la conformidad pendiente la unidad sigue parada: cuenta hasta ahora", async () => {
    const e = await empresa();
    await regla(e, { exige_conformidad: true });
    await completada(e, null);
    expect(await horasPerdidas(e)).toBeCloseTo(30, 0); // no 20 (hasta el cierre)
  });

  it("con la conformidad dada cuenta hasta ese momento, no hasta el cierre", async () => {
    const e = await empresa();
    await regla(e, { exige_conformidad: true });
    await completada(e, 4);
    expect(await horasPerdidas(e)).toBeCloseTo(26, 0);
  });

  it("sin la regla, o apagada después, cuenta hasta el cierre como siempre", async () => {
    const e = await empresa();
    await completada(e, null, false); // nació sin regla
    expect(await horasPerdidas(e)).toBeCloseTo(20, 0);
    await regla(e, { exige_conformidad: true });
    await regla(e, { exige_conformidad: false });
    await completada(e, null); // la regla se apagó: ya no frena
    expect(await horasPerdidas(e)).toBeCloseTo(40, 0);
  });

  it("con la liberación del líder pendiente la unidad sigue parada; dada, cuenta hasta ese momento", async () => {
    const e = await empresa();
    await regla(e, { exige_liberacion: true });
    await completada(e, null, false, { cuando: null });
    expect(await horasPerdidas(e)).toBeCloseTo(30, 0);

    const otra = await empresa();
    await regla(otra, { exige_liberacion: true });
    await completada(otra, null, false, { cuando: 3 });
    expect(await horasPerdidas(otra)).toBeCloseTo(27, 0);
  });

  it("con las dos, cuenta hasta el último paso: la conformidad sola no corta", async () => {
    const e = await empresa();
    await regla(e, { exige_conformidad: true, exige_liberacion: true });
    await completada(e, 6, true, { cuando: null }); // conformidad dada, falta el líder
    expect(await horasPerdidas(e)).toBeCloseTo(30, 0);

    const otra = await empresa();
    await regla(otra, { exige_conformidad: true, exige_liberacion: true });
    await completada(otra, 6, true, { cuando: 2 });
    expect(await horasPerdidas(otra)).toBeCloseTo(28, 0);
  });
});
