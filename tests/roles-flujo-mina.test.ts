/** Perfiles del flujo de mina (migrations/0218): «Conductor de mina», «Líder de mina», «Supervisor SSOMA» y
 *  «Jefe de mantenimiento».
 *
 *  Nacen sin ningún módulo, igual que mecánico y operario (0202): las rutas de Checklists, IPERC y Órdenes de
 *  trabajo hoy solo aceptan admin/operador, y asignarles el módulo sin el permiso los dejaría viendo pantallas
 *  que dan 403. Lo que se prueba acá es que el alta con cada rol nuevo funciona, que el perfil NO hereda módulos
 *  de la empresa (ni Combustible, que es lo que recibe cualquier otro rol de cancha por defecto), que el cambio
 *  de perfil de una persona existente funciona y que los demás perfiles no cambiaron. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { closeDatabase } from "../src/server/config/database";

const ROLES_DE_MINA = ["conductor_mina", "leader_mina", "supervisor_ssoma", "jefe_mantenimiento"];

describe("roles del flujo de mina (0218)", () => {
  const password = "ClaveDePrueba123";
  const admin = request.agent(app);
  let tenantId: string;
  let slug: string;

  async function darDeAlta(rol: string) {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: `P ${rol}`, dni, password, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    expect(alta.body.rol).toBe(rol);
    return { dni, id: alta.body.id as string };
  }

  async function entrar(rol: string) {
    const { dni } = await darDeAlta(rol);
    const agente = request.agent(app);
    const login = await agente
      .post("/api/auth/login")
      .send({ tenantSlug: slug, identificador: dni, password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { agente, usuario: login.body.usuario ?? login.body };
  }

  beforeAll(async () => {
    const c = await crearTenantDePrueba(password);
    tenantId = c.tenant.id;
    slug = c.tenant.slug;
    await admin
      .post("/api/auth/login")
      .send({ tenantSlug: slug, email: c.usuario.email, password });
  });

  afterAll(async () => {
    await borrarTenantDePrueba(tenantId);
    await closeDatabase();
  });

  for (const rol of ROLES_DE_MINA) {
    it(`${rol}: se da de alta, entra y no recibe ningún módulo`, async () => {
      const { usuario } = await entrar(rol);
      expect(usuario.rol).toBe(rol);
      expect(usuario.modulosPermitidos).toEqual([]);
    });

    it(`${rol}: no puede tocar Combustible ni Equipos aunque la empresa los tenga`, async () => {
      const { agente } = await entrar(rol);
      const combustible = await agente.get("/api/erp/combustible");
      const equipos = await agente.get("/api/erp/equipos");
      expect([401, 403]).toContain(combustible.status);
      expect([401, 403]).toContain(equipos.status);
    });

    it(`${rol}: un usuario existente puede pasar a este perfil y queda sin módulos`, async () => {
      const { id } = await darDeAlta("operador");
      const cambio = await admin.put(`/api/erp/usuarios/${id}/permisos`).send({ rol, modulos: [] });
      expect(cambio.status, JSON.stringify(cambio.body)).toBe(200);
      const permisos = await admin.get(`/api/erp/usuarios/${id}/permisos`);
      expect(permisos.status).toBe(200);
      expect(permisos.body.rol).toBe(rol);
    });
  }

  it("el alta rechaza un rol inventado", async () => {
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre: "X", dni: dniUnico(), password, rol: "lider" });
    expect(alta.status).toBe(400);
  });

  it("los perfiles que ya existían no cambiaron: el encargado de urea sigue entrando a Combustible", async () => {
    const { usuario } = await entrar("encargado_urea");
    expect(usuario.modulosPermitidos).toEqual(["combustible"]);
  });
});
