/** tests/ecosistemas.test.ts
 *
 * La declaración de ecosistemas del cliente (client/src/ecosistemas/ecosistemas.ts): a qué ecosistema pertenece
 * una pestaña, un módulo o una dirección, y quién lo ve. Es lo que permite que App.tsx y el menú no nombren a
 * ningún ecosistema. Se prueba con el real (Proveedores) y con uno ficticio: sumar otro es agregarlo a la lista.
 */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { describe, it, expect } from "vitest";

import {
  ECOSISTEMAS,
  ecosistemaDeLaPestana,
  ecosistemaDeLaRuta,
  ecosistemaDeModulo,
  imagenesDeEcosistemas,
  moduloDeLaPestana,
  modulosDeEcosistemas,
  pestaniaTrasladada,
  type DefinicionDeEcosistema,
} from "../client/src/ecosistemas/ecosistemas";

/** Un ecosistema inventado para el test: no existe en el ERP. */
const OTRO: DefinicionDeEcosistema = {
  id: "logistica",
  titulo: "Logística",
  icono: "edificio",
  modulos: ["despachos", "rutas"],
  prefijoDeRuta: "/logistica",
  pestaniaDeEntrada: "despachos",
  submenu: [],
  puedeVer: (u) => !!u && u.modulosPermitidos.some((m) => ["despachos", "rutas"].includes(m)),
};
const CON_OTRO = [...ECOSISTEMAS, OTRO];

describe("ecosistemas: el declarado hoy", () => {
  it("Mantenimiento es el segundo ecosistema, con su módulo propio", () => {
    const m = ECOSISTEMAS.find((e) => e.id === "mantenimiento")!;
    expect(m.titulo).toBe("Gestión de mantenimiento");
    expect(m.modulos).toEqual(["mantenimiento"]);
    expect(m.prefijoDeRuta).toBe("/mantenimiento");
    expect(m.pestaniaDeEntrada).toBe("mantenimiento:centro");
    expect(m.puedeVer({ modulosPermitidos: ["mantenimiento"] })).toBe(true);
    // Autónomo: tener Checklists u Órdenes de trabajo NO alcanza para verlo (son módulos aparte).
    expect(m.puedeVer({ modulosPermitidos: ["checklists", "ordenes_trabajo"] })).toBe(false);
    expect(m.puedeVer(null)).toBe(false);
  });

  it("Proveedores sigue con sus datos de siempre", () => {
    expect(ECOSISTEMAS.map((e) => e.id)).toEqual(["proveedores", "mantenimiento", "operaciones"]);
    const [p] = ECOSISTEMAS;
    expect(p.titulo).toBe("Gestión de proveedores");
    expect(p.icono).toBe("edificio");
    expect(p.modulos).toEqual(["proveedores"]);
    expect(p.prefijoDeRuta).toBe("/proveedores");
    expect(p.pestaniaDeEntrada).toBe("proveedores:centro");
    expect(p.submenu.map((s) => s.tab)).toEqual(["proveedores:centro"]);
  });

  it("Operaciones es de la oficina: administrador, operador y Lectura con Flota, Viajes o Combustible", () => {
    const o = ECOSISTEMAS.find((e) => e.id === "operaciones")!;
    expect(o.prefijoDeRuta).toBe("/operaciones");
    expect(o.pestaniaDeEntrada).toBe("operaciones:centro");
    for (const rol of ["admin", "operador", "lectura"]) {
      for (const modulo of ["flota", "viajes", "combustible"]) {
        expect(o.puedeVer({ rol, modulosPermitidos: [modulo] }), `${rol} ${modulo}`).toBe(true);
      }
      expect(o.puedeVer({ rol, modulosPermitidos: ["mantenimiento", "proveedores"] }), rol).toBe(
        false
      );
    }
    expect(o.puedeVer(null)).toBe(false);
  });

  it("Operaciones no lo ven los perfiles de campo ni los de los demás equipos", () => {
    const o = ECOSISTEMAS.find((e) => e.id === "operaciones")!;
    const todos = ["flota", "viajes", "combustible"];
    for (const rol of [
      "grifero",
      "conductor_ruta",
      "conductor_mina",
      "operario",
      "encargado_urea",
      "mecanico",
      "leader_mina",
      "leader_mina2",
      "supervisor_ssoma",
      "jefe_mantenimiento",
    ]) {
      expect(o.puedeVer({ rol, modulosPermitidos: todos }), rol).toBe(false);
    }
  });

  it("Operaciones no se lleva las pestañas de Flota ni de Combustible", () => {
    for (const tab of ["flota", "flota:viajes", "combustible", "combustible:urea"]) {
      expect(ecosistemaDeLaPestana(tab), tab).toBeUndefined();
    }
  });

  it("lo trasladado a Operaciones sale del menú solo a quien lo ve allá", () => {
    const todos = ["flota", "viajes", "combustible"];
    for (const rol of ["admin", "operador", "lectura"]) {
      for (const tab of [
        "combustible:historico",
        "combustible:auditoria",
        "combustible:bitacora",
        "combustible:precios",
        "combustible:cisternas",
        "combustible",
        "combustible:tanquetas",
        "combustible:urea",
        "combustible:compra_ruta",
      ]) {
        expect(pestaniaTrasladada(tab, { rol, modulosPermitidos: todos }), `${rol} ${tab}`).toBe(
          true
        );
      }
    }
    // Campo lo conserva en su menú de siempre (lo tenga o no por permiso).
    for (const rol of ["grifero", "conductor_ruta", "encargado_urea", "operario"]) {
      expect(
        pestaniaTrasladada("combustible:historico", { rol, modulosPermitidos: todos }),
        rol
      ).toBe(false);
    }
    // Lo que todavía no se trasladó sigue en el menú para todos.
    expect(
      pestaniaTrasladada("combustible:proveedores", { rol: "admin", modulosPermitidos: todos })
    ).toBe(false);
    // El conductor de ruta, que es quien compra en el camino, la sigue teniendo en su menú.
    expect(
      pestaniaTrasladada("combustible:compra_ruta", {
        rol: "conductor_ruta",
        modulosPermitidos: todos,
      })
    ).toBe(false);
  });

  it("cada módulo declarado existe en el registro del cliente y su pestaña de entrada es suya", () => {
    // El registro del cliente es un .tsx con React: se lee como texto para no cargarlo aquí.
    const texto = readFileSync(resolve(__dirname, "../client/src/modules/registry.tsx"), "utf8");
    const registro = [...texto.matchAll(/^\s+id: "([a-z_]+)",/gm)].map((m) => m[1]);
    for (const e of ECOSISTEMAS) {
      for (const modulo of e.modulos) expect(registro, `${e.id}: ${modulo}`).toContain(modulo);
      expect(e.modulos).toContain(moduloDeLaPestana(e.pestaniaDeEntrada));
      for (const s of e.submenu) expect(e.modulos).toContain(moduloDeLaPestana(s.tab));
    }
  });

  it("ningún módulo vive en dos ecosistemas", () => {
    const todos = modulosDeEcosistemas(CON_OTRO);
    expect(new Set(todos).size).toBe(todos.length);
  });

  it("lo ve quien tiene el módulo; sin sesión o sin el módulo, no", () => {
    const [p] = ECOSISTEMAS;
    expect(p.puedeVer({ modulosPermitidos: ["combustible", "proveedores"] })).toBe(true);
    expect(p.puedeVer({ modulosPermitidos: ["combustible"] })).toBe(false);
    expect(p.puedeVer(null)).toBe(false);
    expect(p.puedeVer(undefined)).toBe(false);
  });
});

describe("ecosistemaDeLaPestana / ecosistemaDeModulo", () => {
  it("una pestaña o un módulo de un ecosistema devuelven ese ecosistema", () => {
    expect(ecosistemaDeLaPestana("proveedores:centro")?.id).toBe("proveedores");
    expect(ecosistemaDeLaPestana("proveedores")?.id).toBe("proveedores");
    expect(ecosistemaDeModulo("proveedores")?.id).toBe("proveedores");
  });

  it("lo que no es de un ecosistema no devuelve nada (ni siquiera lo que se le parece)", () => {
    for (const tab of ["dashboard", "combustible", "combustible:proveedores", "flota:viajes", ""]) {
      expect(ecosistemaDeLaPestana(tab), tab).toBeUndefined();
    }
    expect(ecosistemaDeModulo("combustible")).toBeUndefined();
  });

  it("con un segundo ecosistema, cada pestaña cae en el suyo", () => {
    expect(ecosistemaDeLaPestana("despachos", CON_OTRO)?.id).toBe("logistica");
    expect(ecosistemaDeLaPestana("rutas", CON_OTRO)?.id).toBe("logistica");
    expect(ecosistemaDeLaPestana("proveedores:directorio", CON_OTRO)?.id).toBe("proveedores");
    expect(ecosistemaDeLaPestana("iperc", CON_OTRO)).toBeUndefined();
    // Sin pasarlo, solo existe el de hoy: lo ficticio no se cuela.
    expect(ecosistemaDeLaPestana("despachos")).toBeUndefined();
  });
});

describe("ecosistemaDeLaRuta", () => {
  it("reconoce el prefijo y lo que cuelga de él", () => {
    for (const ruta of ["/proveedores", "/proveedores/", "/proveedores/directorio/3/cuentas"]) {
      expect(ecosistemaDeLaRuta(ruta)?.id, ruta).toBe("proveedores");
    }
  });

  it("el prefijo es un tramo completo: /proveedoresX y otras no son suyas", () => {
    for (const ruta of ["/", "/proveedoresX", "/plataforma", "/control-tv", "/logistica"]) {
      expect(ecosistemaDeLaRuta(ruta), ruta).toBeUndefined();
    }
  });

  it("con un segundo ecosistema, cada dirección va al suyo", () => {
    expect(ecosistemaDeLaRuta("/logistica/ordenes", CON_OTRO)?.id).toBe("logistica");
    expect(ecosistemaDeLaRuta("/proveedores/precios", CON_OTRO)?.id).toBe("proveedores");
    expect(ecosistemaDeLaRuta("/logisticaX", CON_OTRO)).toBeUndefined();
  });
});

describe("guardián: App.tsx no nombra ningún ecosistema", () => {
  const app = readFileSync(resolve(__dirname, "../client/src/App.tsx"), "utf8");

  it("no compara con el id de un ecosistema ni importa de su carpeta", () => {
    for (const e of ECOSISTEMAS) {
      for (const modulo of e.modulos) {
        expect(app, `compara con «${modulo}»`).not.toMatch(
          new RegExp(`(===|!==)\\s*"${modulo}"|"${modulo}"\\s*(===|!==)`)
        );
      }
      expect(app, `pestaña de entrada de ${e.id}`).not.toContain(`"${e.pestaniaDeEntrada}"`);
      expect(app, `importa de la carpeta de ${e.id}`).not.toMatch(
        new RegExp(`from\\s+"[./]*components/${e.id}/`)
      );
    }
  });

  it("decide por la declaración", () => {
    expect(app).toContain('from "./ecosistemas/ecosistemas"');
    expect(app).toContain("ecosistemaDeLaPestana");
    expect(app).toContain("ecosistemaDeLaRuta");
  });
});

describe("imágenes de los ecosistemas", () => {
  it("cada una existe, es WebP y pesa poco: la pantalla de carga dura segundos", () => {
    for (const { id, imagen } of ECOSISTEMAS) {
      if (!imagen) continue;
      expect(imagen, id).toMatch(/\.webp$/);
      expect(statSync(resolve("client/public", `.${imagen}`)).size, id).toBeLessThan(300 * 1024);
    }
  });

  it("cada una trae su miniatura escrita en el código, para pintar algo al instante", () => {
    for (const { id, imagen, vistaPrevia } of ECOSISTEMAS) {
      if (!imagen) continue;
      expect(vistaPrevia, id).toMatch(/^data:image\/webp;base64,/);
      expect(vistaPrevia!.length, id).toBeLessThan(2500);
    }
  });

  it("se adelantan solo las de los ecosistemas que la persona puede abrir", () => {
    const admin = { rol: "admin", modulosPermitidos: ["combustible"] };
    expect(imagenesDeEcosistemas(admin)).toContain("/ecosistemas/ecosistema_operaciones.webp");
    expect(imagenesDeEcosistemas({ rol: "grifero", modulosPermitidos: ["combustible"] })).toEqual(
      []
    );
    expect(imagenesDeEcosistemas(null)).toEqual([]);
  });
});
