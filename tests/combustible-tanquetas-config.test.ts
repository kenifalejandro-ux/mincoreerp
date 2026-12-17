/** tests/combustible-tanquetas-config.test.ts
 *
 * Quién usa tanquetas, por empresa y por perfil (migración 0229).
 * Cushuro: conductor de ruta apagado (carga en grifos), conductor de mina y operario encendidos.
 * Aquí solo se prueba la configuración (leer, guardar, validar, quién puede, aislamiento y bitácora);
 * aplicarla a las rutas y a las pantallas del conductor va en las entregas siguientes.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { TANQUETAS_POR_DEFECTO, usaTanquetas } from "../src/modules/combustible/tanquetasPorPerfil";

const RUTA = "/api/erp/combustible/config/tanquetas";
const POR_DEFECTO = { conductor_ruta: false, conductor_mina: true, operario: true };

describe("combustible: quién usa tanquetas (0229)", () => {
  const password = "ClaveDePrueba123";
  const admin = request.agent(app);
  const adminB = request.agent(app);
  let tenantId: string;
  let slug: string;
  let tenantB: string;

  async function entrarComo(rol: string) {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: `Persona ${rol}`, dni, password, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const agente = request.agent(app);
    const login = await agente
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return agente;
  }

  const auditoria = () =>
    withTenant(tenantId, (c) =>
      c.query(
        `SELECT detalle FROM platform_audit_log
          WHERE tenant_id = $1 AND accion = 'combustible.tanquetas_por_perfil_actualizar'
          ORDER BY id DESC`,
        [tenantId]
      )
    );

  beforeAll(async () => {
    const a = await crearTenantDePrueba(password);
    tenantId = a.tenant.id;
    slug = a.tenant.slug;
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: a.usuario.email, password });
    const b = await crearTenantDePrueba(password);
    tenantB = b.tenant.id;
    await adminB
      .post("/api/auth/login")
      .send({ tenantSlug: b.tenant.slug, email: b.usuario.email, password });
  });

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await borrarTenantDePrueba(tenantB);
    await closeDatabase();
  });

  it("una empresa que nunca lo tocó recibe los valores por defecto, sin 404", async () => {
    const r = await admin.get(RUTA);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(POR_DEFECTO);
    expect(TANQUETAS_POR_DEFECTO).toEqual(POR_DEFECTO);
  });

  it("guarda los tres y la siguiente lectura los devuelve", async () => {
    const r = await admin
      .put(RUTA)
      .send({ conductor_ruta: true, conductor_mina: false, operario: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ conductor_ruta: true, conductor_mina: false, operario: true });
    const g = await admin.get(RUTA);
    expect(g.body).toEqual({ conductor_ruta: true, conductor_mina: false, operario: true });
  });

  it("guardarlos no toca el resto de la configuración de Combustible", async () => {
    const antes = (await admin.get("/api/erp/combustible/config")).body;
    await admin.put(RUTA).send(POR_DEFECTO);
    const despues = (await admin.get("/api/erp/combustible/config")).body;
    // Cambia el «quién y cuándo» de la fila; lo demás de la configuración tiene que quedar igual.
    const sinFecha = (config: Record<string, unknown>) => {
      const copia = { ...config };
      delete copia.actualizado_en;
      delete copia.actualizado_por;
      return copia;
    };
    expect(sinFecha(despues)).toEqual(sinFecha(antes));
  });

  it("guardar la configuración general NO reinicia los interruptores", async () => {
    await admin.put(RUTA).send({ conductor_ruta: true, conductor_mina: true, operario: false });
    const config = (await admin.get("/api/erp/combustible/config")).body;
    const general = await admin.put("/api/erp/combustible/config").send(config);
    expect(general.status, JSON.stringify(general.body)).toBe(200);
    expect((await admin.get(RUTA)).body).toEqual({
      conductor_ruta: true,
      conductor_mina: true,
      operario: false,
    });
    await admin.put(RUTA).send(POR_DEFECTO);
  });

  it.each([
    ["falta un perfil", { conductor_ruta: true, conductor_mina: true }],
    ["sobra un campo", { ...POR_DEFECTO, grifero: true }],
    ["no es booleano", { ...POR_DEFECTO, operario: "si" }],
    ["viene vacío", {}],
  ])("rechaza con 400 si %s y no cambia nada", async (_motivo, cuerpo) => {
    await admin.put(RUTA).send(POR_DEFECTO);
    const r = await admin.put(RUTA).send(cuerpo);
    expect(r.status).toBe(400);
    expect((await admin.get(RUTA)).body).toEqual(POR_DEFECTO);
  });

  it("solo el administrador puede leer y cambiar", async () => {
    for (const rol of ["operador", "conductor_ruta", "conductor_mina", "grifero"]) {
      const agente = await entrarComo(rol);
      expect((await agente.get(RUTA)).status, `GET ${rol}`).toBe(403);
      expect((await agente.put(RUTA).send(POR_DEFECTO)).status, `PUT ${rol}`).toBe(403);
    }
    expect((await admin.get(RUTA)).body).toEqual(POR_DEFECTO);
  });

  it("sin sesión responde 401", async () => {
    expect((await request(app).get(RUTA)).status).toBe(401);
    expect((await request(app).put(RUTA).send(POR_DEFECTO)).status).toBe(401);
  });

  it("lo de una empresa no se ve ni se cambia desde otra", async () => {
    await admin.put(RUTA).send({ conductor_ruta: true, conductor_mina: false, operario: false });
    expect((await adminB.get(RUTA)).body).toEqual(POR_DEFECTO);
    await adminB.put(RUTA).send({ conductor_ruta: false, conductor_mina: true, operario: false });
    expect((await admin.get(RUTA)).body).toEqual({
      conductor_ruta: true,
      conductor_mina: false,
      operario: false,
    });
    await admin.put(RUTA).send(POR_DEFECTO);
  });

  it("cada cambio queda en la bitácora con lo que había y lo que quedó", async () => {
    const antes = (await auditoria()).rowCount ?? 0;
    await admin.put(RUTA).send({ conductor_ruta: true, conductor_mina: true, operario: true });
    const filas = await auditoria();
    expect(filas.rowCount).toBe(antes + 1);
    const ultima = filas.rows[0].detalle;
    expect(ultima.antes).toEqual(POR_DEFECTO);
    expect(ultima.despues).toEqual({ conductor_ruta: true, conductor_mina: true, operario: true });
    await admin.put(RUTA).send(POR_DEFECTO);
  });

  it("usaTanquetas solo decide para los tres perfiles de conductor", () => {
    const todos = { conductor_ruta: true, conductor_mina: true, operario: true };
    expect(usaTanquetas(todos, "conductor_ruta")).toBe(true);
    expect(usaTanquetas(POR_DEFECTO, "conductor_ruta")).toBe(false);
    expect(usaTanquetas(POR_DEFECTO, "conductor_mina")).toBe(true);
    expect(usaTanquetas(POR_DEFECTO, "operario")).toBe(true);
    for (const otro of ["admin", "grifero", "leader_mina", "mecanico", "lectura"]) {
      expect(usaTanquetas(todos, otro), otro).toBe(false);
    }
  });
});
