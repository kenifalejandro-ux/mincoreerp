/** tests/fatiga.test.ts
 *
 * Fatiga y somnolencia (#731, entrega A): el test del conductor antes de conducir (FORM-SIG-SIC-22).
 *  · El servidor calcula el resultado; lo que mande el dispositivo no cuenta.
 *  · «Solo lo suyo»: el conductor ve lo suyo, el líder lo de su gente, SSOMA y el administrador todo.
 *  · Quien lo llena lo firma; la revisión la da un líder (a un conductor) o SSOMA (a un líder), nunca uno mismo.
 *  · Un reintento con el mismo `cliente_uuid` no duplica. Otra empresa no ve nada.
 */
import { randomUUID } from "node:crypto";

import request from "supertest";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { app, crearTenantDePrueba, borrarTenantDePrueba, dniUnico } from "./helpers";
import { MODULOS } from "../src/modules/registry";
import { PREGUNTAS_DE_FATIGA, resultadoDeFatiga } from "../src/modules/fatiga/fatiga.formato";
import { closeDatabase, withTenant } from "../src/server/config/database";
import { env } from "../src/server/config/env";

const BEARER = `Bearer ${env.platformAdminToken}`;
const PASSWORD = "ClaveDePrueba123";
const F = "/api/erp/fatiga";
const ORIGEN = "http://localhost:5173";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jEA0AAAAASUVORK5CYII=";

type Agente = ReturnType<typeof request.agent>;
type Empresa = Awaited<ReturnType<typeof crearTenantDePrueba>>;
type Resp = { respuesta: "si" | "no"; detalle?: string };
type Fila = {
  id: number;
  usuario_id: string;
  resultado: string;
  revisa: string;
  firmada_en: string | null;
  revision: { por_nombre: string } | null;
};

/** Un test sin problemas: descansó (1 = no a «¿has descansado?»… es «sí») y todo lo demás en «no». */
const SANO: Resp[] = [
  { respuesta: "si" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "no" },
  { respuesta: "si", detalle: "Parar y avisar" },
];
const con = (cambios: Record<number, Resp>): Resp[] => SANO.map((r, i) => cambios[i + 1] ?? r);

describe("Fatiga y somnolencia", () => {
  let a: Empresa;
  let b: Empresa;
  let admin: Agente;
  let adminB: Agente;
  let conductor: Agente;
  let otroConductor: Agente;
  let lider: Agente;
  let liderSinAlcance: Agente;
  let ssoma: Agente;
  let jefe: Agente;

  const habilitar = async (e: Empresa) => {
    const r = await request(app)
      .put(`/api/platform/tenants/${e.tenant.id}/modulos`)
      .set("Authorization", BEARER)
      .send({
        configuraciones: MODULOS.map((m) => ({
          modulo: m.id,
          estado: ["fatiga", "firmas", "mantenimiento", "checklists"].includes(m.id)
            ? "habilitado"
            : "deshabilitado",
        })),
      });
    expect(r.status).toBe(200);
  };
  const entrarAdmin = async (e: Empresa) => {
    const ag = request.agent(app);
    const res = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: e.tenant.slug, email: e.usuario.email, password: PASSWORD });
    expect(res.status).toBe(200);
    return ag;
  };
  const persona = async (rol: string, nombre: string) => {
    const dni = dniUnico();
    const alta = await admin
      .post("/api/erp/usuarios")
      .send({ nombre, dni, password: PASSWORD, rol });
    expect(alta.status, JSON.stringify(alta.body)).toBe(201);
    const ag = request.agent(app);
    const login = await ag
      .post("/api/auth/login")
      .send({ tenantSlug: a.tenant.slug, identificador: dni, password: PASSWORD });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    return { ag, id: alta.body.id as string, login: login.body };
  };
  const llenar = (quien: Agente, respuestas: Resp[] = SANO, extra: object = {}) =>
    quien.post(F).send({ licencia: "A-IIb", respuestas, ...extra });
  const firmar = (quien: Agente, tipo: string, id: number) =>
    quien.post(`/api/erp/firmas/registros/${tipo}/${id}/dibujada`).set("Origin", ORIGEN).send({
      firmaPng: PNG,
    });
  const fila = async (quien: Agente, id: number) =>
    ((await quien.get(`${F}/${id}`)).body as Fila) ?? null;
  const ids = async (quien: Agente, consulta = "") =>
    ((await quien.get(`${F}?pageSize=100${consulta}`)).body.data as Fila[]).map((f) => f.id);

  beforeAll(async () => {
    a = await crearTenantDePrueba(PASSWORD);
    b = await crearTenantDePrueba(PASSWORD);
    await habilitar(a);
    await habilitar(b);
    admin = await entrarAdmin(a);
    adminB = await entrarAdmin(b);
    const c1 = await persona("conductor_mina", "Conductor Uno");
    const c2 = await persona("conductor_mina", "Conductor Dos");
    const l1 = await persona("leader_mina", "Líder Uno");
    const l2 = await persona("leader_mina2", "Líder Dos");
    conductor = c1.ag;
    otroConductor = c2.ag;
    lider = l1.ag;
    liderSinAlcance = l2.ag;
    ssoma = (await persona("supervisor_ssoma", "Ing. SSOMA")).ag;
    jefe = (await persona("jefe_mantenimiento", "Jefe")).ag;
    // El líder uno tiene a «Conductor Uno» en su alcance; el dos no tiene a nadie.
    const alcance = await admin
      .put(`/api/erp/mantenimiento/lideres/${l1.id}/alcance`)
      .send({ reglas: [{ tipo: "persona", id: c1.id }] });
    expect(alcance.status, JSON.stringify(alcance.body)).toBe(200);
  }, 180_000);

  afterAll(async () => {
    await borrarTenantDePrueba(a.tenant.id);
    await borrarTenantDePrueba(b.tenant.id);
    await closeDatabase();
  }, 60_000);

  it("el formato trae las 8 preguntas del FORM-SIG-SIC-22", async () => {
    const r = await conductor.get(`${F}/formato`);
    expect(r.status).toBe(200);
    expect(r.body.formato).toBe("FORM-SIG-SIC-22");
    expect(r.body.preguntas).toHaveLength(8);
    expect(r.body.licencias).toContain("A-IIb");
  });

  it("el resultado sale de las respuestas: apto, no conduce o evaluación médica", () => {
    expect(resultadoDeFatiga(SANO)).toBe("apto");
    expect(resultadoDeFatiga(con({ 1: { respuesta: "no" } }))).toBe("no_conduce");
    expect(resultadoDeFatiga(con({ 2: { respuesta: "si" } }))).toBe("no_conduce");
    expect(resultadoDeFatiga(con({ 4: { respuesta: "si" } }))).toBe("no_conduce");
    expect(resultadoDeFatiga(con({ 5: { respuesta: "si" } }))).toBe("no_conduce");
    expect(resultadoDeFatiga(con({ 3: { respuesta: "si", detalle: "Paracetamol" } }))).toBe(
      "evaluacion_medica"
    );
    expect(resultadoDeFatiga(con({ 6: { respuesta: "si", detalle: "Dolor" } }))).toBe(
      "evaluacion_medica"
    );
    // Las preguntas 7 y 8 se registran pero no pesan.
    expect(resultadoDeFatiga(con({ 7: { respuesta: "si" } }))).toBe("apto");
    // Lo que detiene gana a la evaluación médica.
    expect(
      resultadoDeFatiga(con({ 3: { respuesta: "si", detalle: "x" }, 2: { respuesta: "si" } }))
    ).toBe("no_conduce");
    expect(PREGUNTAS_DE_FATIGA).toHaveLength(8);
  });

  it("el conductor llena su test y el servidor decide el resultado, no el dispositivo", async () => {
    const r = await llenar(conductor, SANO, { resultado: "no_conduce" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.resultado).toBe("apto");
    expect(r.body.revisa).toBe("lider");

    const malo = await llenar(conductor, con({ 2: { respuesta: "si" } }), { resultado: "apto" });
    expect(malo.body.resultado).toBe("no_conduce");
    const medica = await llenar(conductor, con({ 3: { respuesta: "si", detalle: "Antigripal" } }));
    expect(medica.body.resultado).toBe("evaluacion_medica");
  });

  it("rechaza lo incompleto: sin las 8 respuestas, sin detalle de medicamentos o con licencia inválida", async () => {
    expect((await llenar(conductor, SANO.slice(0, 7))).status).toBe(400);
    expect((await llenar(conductor, con({ 3: { respuesta: "si" } }))).status).toBe(400);
    expect((await llenar(conductor, con({ 6: { respuesta: "si", detalle: "  " } }))).status).toBe(
      400
    );
    const licencia = await conductor.post(F).send({ licencia: "B", respuestas: SANO });
    expect(licencia.status).toBe(400);
  });

  it("un reintento con el mismo cliente_uuid no duplica", async () => {
    const cliente_uuid = randomUUID();
    const primera = await llenar(conductor, SANO, { cliente_uuid });
    expect(primera.status).toBe(201);
    const reintento = await llenar(conductor, SANO, { cliente_uuid });
    expect(reintento.status).toBe(200);
    expect(reintento.body.id).toBe(primera.body.id);
    const mias = (await ids(conductor)).filter((id) => id === primera.body.id);
    expect(mias).toHaveLength(1);
  });

  it("solo lo suyo: el conductor ve lo suyo; el líder lo de su gente; SSOMA y el administrador, todo", async () => {
    const delConductor = (await llenar(conductor)).body.id as number;
    const delOtro = (await llenar(otroConductor)).body.id as number;

    expect(await ids(conductor)).toContain(delConductor);
    expect(await ids(conductor)).not.toContain(delOtro);
    expect((await conductor.get(`${F}/${delOtro}`)).status).toBe(404);

    expect(await ids(lider)).toContain(delConductor);
    expect(await ids(lider)).not.toContain(delOtro);
    expect(await ids(liderSinAlcance)).not.toContain(delConductor);

    for (const quien of [ssoma, admin]) {
      const todos = await ids(quien);
      expect(todos).toEqual(expect.arrayContaining([delConductor, delOtro]));
    }
  });

  it("sin el módulo no entra, y quien solo consulta no llena", async () => {
    expect((await jefe.get(F)).status).toBe(403);
    expect((await llenar(ssoma)).status).toBe(403);
    expect((await ssoma.get(F)).status).toBe(200);
  });

  it("el conductor firma lo suyo y el líder de su equipo lo revisa", async () => {
    const id = (await llenar(conductor)).body.id as number;
    expect((await fila(conductor, id)).firmada_en).toBeNull();
    expect((await firmar(conductor, "fatiga", id)).status).toBe(201);
    expect((await fila(conductor, id)).firmada_en).not.toBeNull();

    expect(await ids(lider, "&revision=pendiente")).toContain(id);
    expect((await firmar(lider, "fatiga_revision", id)).status).toBe(201);
    expect((await fila(lider, id)).revision?.por_nombre).toBe("Líder Uno");
    expect(await ids(lider, "&revision=pendiente")).not.toContain(id);
  });

  it("la revisión no cuenta si la da quien no corresponde o uno mismo", async () => {
    const id = (await llenar(conductor)).body.id as number;
    for (const quien of [conductor, otroConductor, ssoma, admin]) {
      expect((await firmar(quien, "fatiga_revision", id)).status).toBe(201);
    }
    expect((await fila(admin, id)).revision).toBeNull();
    expect(await ids(ssoma, "&revision=pendiente")).toContain(id);
  });

  it("la fatiga de un líder la revisa SSOMA, no otro líder ni él mismo", async () => {
    const id = (await llenar(lider)).body.id as number;
    expect((await fila(lider, id)).revisa).toBe("ssoma");
    for (const quien of [lider, admin]) {
      expect((await firmar(quien, "fatiga_revision", id)).status).toBe(201);
    }
    // No es de su equipo: a otro líder ni siquiera se le guarda la firma (alcanceDeFirma.service.ts).
    expect((await firmar(liderSinAlcance, "fatiga_revision", id)).status).toBe(404);
    expect((await fila(admin, id)).revision).toBeNull();
    expect((await firmar(ssoma, "fatiga_revision", id)).status).toBe(201);
    expect((await fila(admin, id)).revision?.por_nombre).toBe("Ing. SSOMA");
  });

  it("lo viejo (más de 7 días) no cuenta como pendiente de revisión", async () => {
    const viejo = (await llenar(conductor)).body.id as number;
    const reciente = (await llenar(conductor)).body.id as number;
    await withTenant(a.tenant.id, (c) =>
      c.query(
        `UPDATE fatiga_registros SET creado_en = now() - interval '10 days' WHERE tenant_id = $1 AND id = $2`,
        [a.tenant.id, viejo]
      )
    );
    const pendientes = await ids(admin, "&revision=pendiente");
    expect(pendientes).toContain(reciente);
    expect(pendientes).not.toContain(viejo);
    // Sigue en la lista general.
    expect(await ids(admin)).toContain(viejo);
  });

  it("el conductor y el líder reciben el módulo para operar; SSOMA para consultar", async () => {
    const modulos = async (rol: string) => {
      const p = await persona(rol, `Perfil ${rol}`);
      return p.login.usuario ?? p.login;
    };
    for (const rol of ["conductor_mina", "leader_mina", "leader_mina2"]) {
      const u = await modulos(rol);
      expect(u.modulosPermitidos, rol).toContain("fatiga");
      expect(u.modulosConsulta ?? [], rol).not.toContain("fatiga");
    }
    const s = await modulos("supervisor_ssoma");
    expect(s.modulosPermitidos).toContain("fatiga");
    expect(s.modulosConsulta).toContain("fatiga");
    expect((await modulos("jefe_mantenimiento")).modulosPermitidos).not.toContain("fatiga");
  });

  it("otra empresa no ve nada", async () => {
    const id = (await llenar(conductor)).body.id as number;
    expect(await ids(adminB)).not.toContain(id);
    expect((await adminB.get(`${F}/${id}`)).status).toBe(404);
  });

  it("el filtro «alerta» trae a quien no está apto", async () => {
    const apto = (await llenar(conductor)).body.id as number;
    const parado = (await llenar(conductor, con({ 2: { respuesta: "si" } }))).body.id as number;
    const medica = (
      await llenar(conductor, con({ 6: { respuesta: "si", detalle: "Dolor de muela" } }))
    ).body.id as number;
    const alertas = await ids(admin, "&resultado=alerta");
    expect(alertas).toEqual(expect.arrayContaining([parado, medica]));
    expect(alertas).not.toContain(apto);
    expect((await admin.get(`${F}?resultado=otra`)).status).toBe(400);
  });

  describe("el resumen en PDF (#750)", () => {
    const binario = (
      res: NodeJS.ReadableStream,
      cb: (e: Error | null, b: Buffer) => void
    ): void => {
      const partes: Buffer[] = [];
      res.on("data", (c: Buffer) => partes.push(c));
      res.on("end", () => cb(null, Buffer.concat(partes)));
    };
    const pdf = (quien: Agente, ruta: string) =>
      quien
        .get(`${F}${ruta}`)
        .buffer(true)
        .parse(binario as never);
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
    const rango = `?desde=${hoy}&hasta=${hoy}`;
    const esPdf = (r: { status: number; headers: Record<string, string>; body: unknown }) => {
      expect(r.status).toBe(200);
      expect(r.headers["content-type"]).toContain("application/pdf");
      expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    };

    it("quien llenó el test baja el suyo; el de otro no", async () => {
      const mio = (await llenar(conductor)).body.id as number;
      const ajeno = (await llenar(otroConductor)).body.id as number;
      esPdf(await pdf(conductor, `/${mio}/pdf`));
      expect((await pdf(conductor, `/${ajeno}/pdf`)).status).toBe(404);
    });

    it("el líder baja el de su equipo y SSOMA el de todos; otra empresa, no", async () => {
      const id = (await llenar(conductor)).body.id as number;
      esPdf(await pdf(lider, `/${id}/pdf`));
      esPdf(await pdf(ssoma, `/${id}/pdf`));
      esPdf(await pdf(admin, `/${id}/pdf`));
      expect((await pdf(liderSinAlcance, `/${id}/pdf`)).status).toBe(404);
      expect((await pdf(adminB, `/${id}/pdf`)).status).toBe(404);
    });

    it("el resumen de un rango lo bajan el administrador, SSOMA y los líderes; el conductor no", async () => {
      await llenar(conductor);
      for (const quien of [admin, ssoma, lider, liderSinAlcance]) {
        esPdf(await pdf(quien, `/resumen/pdf${rango}`));
      }
      expect((await pdf(conductor, `/resumen/pdf${rango}`)).status).toBe(403);
    });

    it("el resumen valida el rango", async () => {
      expect((await pdf(admin, `/resumen/pdf?desde=${hoy}`)).status).toBe(400);
      expect((await pdf(admin, `/resumen/pdf?desde=2026-12-10&hasta=2026-12-01`)).status).toBe(400);
      expect((await pdf(admin, `/resumen/pdf?desde=2026-01-01&hasta=2026-12-01`)).status).toBe(400);
    });
  });

  describe("en el Centro de mantenimiento", () => {
    const resumen = async (quien: Agente) =>
      (await quien.get("/api/erp/mantenimiento/resumen")).body as {
        fatiga: {
          no_conducen_hoy: {
            total: number;
            casos: { persona: string; resultado: string }[];
          } | null;
          sin_revision: { total: number; casos: { persona: string }[] } | null;
        } | null;
      };

    it("SSOMA y el administrador ven quién no conduce hoy y las fatigas sin revisar", async () => {
      const nuevo = await persona("conductor_mina", "Conductor Centro");
      const id = (await llenar(nuevo.ag, con({ 2: { respuesta: "si" } }))).body.id as number;
      for (const quien of [ssoma, admin]) {
        const f = (await resumen(quien)).fatiga!;
        const caso = f.no_conducen_hoy!.casos.find((c) => c.persona === "Conductor Centro");
        expect(caso?.resultado).toBe("no_conduce");
        expect(f.sin_revision!.casos.map((c) => c.persona)).toContain("Conductor Centro");
      }
      expect(id).toBeGreaterThan(0);
    });

    it("quien repite el test y sale apto deja de contar como alerta; revisada deja de estar pendiente", async () => {
      const nuevo = await persona("conductor_mina", "Conductor Repite");
      await llenar(nuevo.ag, con({ 2: { respuesta: "si" } }));
      const apto = (await llenar(nuevo.ag)).body.id as number;
      const antes = (await resumen(ssoma)).fatiga!;
      expect(antes.no_conducen_hoy!.casos.map((c) => c.persona)).not.toContain("Conductor Repite");
      expect(antes.sin_revision!.casos.map((c) => c.persona)).toContain("Conductor Repite");

      // Un líder con ese conductor en su alcance la revisa.
      const l = await persona("leader_mina", "Líder Centro");
      const alcance = await admin
        .put(`/api/erp/mantenimiento/lideres/${l.id}/alcance`)
        .send({ reglas: [{ tipo: "persona", id: nuevo.id }] });
      expect(alcance.status).toBe(200);
      expect((await firmar(l.ag, "fatiga_revision", apto)).status).toBe(201);
      const despues = (await resumen(ssoma)).fatiga!;
      expect(despues.sin_revision!.total).toBeLessThan(antes.sin_revision!.total);
    });

    it("el líder y quien no tiene Fatiga no ven este bloque", async () => {
      expect((await resumen(lider)).fatiga ?? null).toBeNull();
      expect((await resumen(jefe)).fatiga ?? null).toBeNull();
    });
  });
});
