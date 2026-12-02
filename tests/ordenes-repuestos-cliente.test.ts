/** tests/ordenes-repuestos-cliente.test.ts
 *
 * E5-11 PR 3: la lógica de la sección «Repuestos» de la orden, sin pantalla
 * (client/src/components/mantenimiento/repuestosDeOrden.ts): costos en centavos, textos y el formulario.
 */
import { describe, expect, it } from "vitest";

import {
  costoDeLaOrden,
  cuerpoDelRepuesto,
  formularioDeRepuesto,
  problemaDelRepuesto,
  sePuedeQuitar,
  soles,
  subtotalDe,
  textoDelCierre,
  textoDelCosto,
  type EstadoDeLinea,
  type FormularioDeRepuesto,
} from "../client/src/components/mantenimiento/repuestosDeOrden";

const linea = (precio: number | null, cantidad = 1, estado: EstadoDeLinea = "descontado") => ({
  precio_unitario: precio,
  cantidad,
  estado,
});
const form = (extra: Partial<FormularioDeRepuesto> = {}): FormularioDeRepuesto => ({
  ...formularioDeRepuesto(true),
  repuestoId: "7",
  ...extra,
});

describe("Repuestos de la orden: costos", () => {
  it("suma en centavos enteros: 0.1 + 0.2 por 3 unidades no ensucia el total", () => {
    expect(costoDeLaOrden([linea(0.1, 3), linea(0.2, 3)]).total).toBe(0.9);
    expect(subtotalDe(linea(19.99, 3))).toBe(59.97);
    expect(subtotalDe(linea(null, 3))).toBeNull();
  });

  it("las anuladas no cuentan; las sin precio se cuentan aparte", () => {
    expect(
      costoDeLaOrden([linea(10, 2), linea(null), linea(5, 1, "anulado"), linea(null, 1, "anulado")])
    ).toEqual({
      total: 20,
      conPrecio: 1,
      sinPrecio: 1,
    });
  });

  it("el texto: completo, parcial, o nada si ninguno tiene precio", () => {
    expect(textoDelCosto(costoDeLaOrden([linea(620, 2)]))).toBe("Costo de repuestos: S/ 1,240.00");
    expect(textoDelCosto(costoDeLaOrden([linea(800), linea(null), linea(null)]))).toBe(
      "Costo parcial: S/ 800.00 (2 sin precio)"
    );
    expect(textoDelCosto(costoDeLaOrden([linea(null), linea(null)]))).toBeNull();
    expect(textoDelCosto(costoDeLaOrden([]))).toBeNull();
  });

  it("un precio escrito de 0 es un precio (no «sin precio»)", () => {
    expect(textoDelCosto(costoDeLaOrden([linea(0)]))).toBe("Costo de repuestos: S/ 0.00");
  });

  it("los soles llevan miles y dos decimales", () => {
    expect(soles(1234.5)).toBe("S/ 1,234.50");
    expect(soles(0)).toBe("S/ 0.00");
  });

  it("solo se quitan las líneas que todavía no tocaron el stock", () => {
    expect(
      (["anotado", "texto_libre", "descontado", "sin_stock", "anulado"] as const).map((estado) =>
        sePuedeQuitar({ estado })
      )
    ).toEqual([true, true, false, false, false]);
  });
});

describe("Repuestos de la orden: el aviso al cerrar", () => {
  const base = {
    descontados: 0,
    sin_stock: 0,
    texto_libre: 0,
    sin_precio: 0,
    anuladas: 0,
    error: false,
  };
  it("dice qué salió del stock y qué quedó pendiente", () => {
    expect(textoDelCierre({ ...base, descontados: 2, sin_stock: 1 })).toBe(
      "Se descontó del stock 2 repuestos. 1 se usó sin stock disponible: queda pendiente de conciliar con el almacén."
    );
    expect(textoDelCierre({ ...base, descontados: 1 })).toBe("Se descontó del stock 1 repuesto.");
    expect(textoDelCierre({ ...base, sin_stock: 3 })).toContain("3 se usaron sin stock disponible");
    expect(textoDelCierre({ ...base, anuladas: 2 })).toBe("Se anularon 2 repuestos.");
  });
  it("el error se dice claro, y sin nada que contar no hay aviso", () => {
    expect(textoDelCierre({ ...base, error: true })).toContain("no se pudo aplicar el stock");
    expect(textoDelCierre({ ...base, texto_libre: 2 })).toBeNull();
    expect(textoDelCierre(null)).toBeNull();
  });
});

describe("Repuestos de la orden: el formulario", () => {
  it("abre en el catálogo con Almacén y escrito sin él", () => {
    expect(formularioDeRepuesto(true)).toMatchObject({
      modo: "catalogo",
      cantidad: "1",
      precio: "",
    });
    expect(formularioDeRepuesto(false).modo).toBe("libre");
  });

  it("un formulario bueno no tiene problema", () => {
    expect(problemaDelRepuesto(form())).toBeNull();
    expect(
      problemaDelRepuesto(form({ modo: "libre", repuestoId: "", descripcion: "Perno" }))
    ).toBeNull();
  });

  it.each([
    ["sin elegir del catálogo", { repuestoId: "" }, "Elige un repuesto del catálogo."],
    ["texto vacío", { modo: "libre" as const, descripcion: "  " }, "Escribe qué repuesto es."],
    [
      "texto larguísimo",
      { modo: "libre" as const, descripcion: "x".repeat(201) },
      "El nombre del repuesto pasa de 200 letras.",
    ],
    ["cantidad 0", { cantidad: "0" }, "La cantidad es un número entero de 1 a 100,000."],
    ["cantidad decimal", { cantidad: "1.5" }, "La cantidad es un número entero de 1 a 100,000."],
    ["cantidad enorme", { cantidad: "100001" }, "La cantidad es un número entero de 1 a 100,000."],
    ["cantidad vacía", { cantidad: "" }, "La cantidad es un número entero de 1 a 100,000."],
    ["precio negativo", { precio: "-5" }, "El precio no puede ser negativo."],
    [
      "precio con coma decimal",
      { precio: "12,5" },
      "Escribe el precio así: 12.50 o 1,250.50 (los decimales van con punto).",
    ],
    [
      "precio con texto",
      { precio: "caro" },
      "Escribe el precio así: 12.50 o 1,250.50 (los decimales van con punto).",
    ],
    ["precio enorme", { precio: "10000000" }, "El precio es demasiado grande."],
  ])("%s", (_n, cambio, texto) => {
    expect(problemaDelRepuesto(form(cambio))).toBe(texto);
  });

  it("los límites valen: 100,000 unidades, 200 letras y el precio máximo", () => {
    expect(problemaDelRepuesto(form({ cantidad: "100000" }))).toBeNull();
    expect(
      problemaDelRepuesto(form({ modo: "libre", repuestoId: "", descripcion: "x".repeat(200) }))
    ).toBeNull();
    expect(problemaDelRepuesto(form({ precio: "9,999,999.99" }))).toBeNull();
    expect(problemaDelRepuesto(form({ precio: "0" }))).toBeNull();
  });

  it("lo que se envía: el catálogo manda el id, lo escrito manda el texto, y el precio solo si se puso", () => {
    expect(cuerpoDelRepuesto("c1", form({ cantidad: "3" }))).toEqual({
      cliente_uuid: "c1",
      cantidad: 3,
      repuesto_id: 7,
    });
    expect(
      cuerpoDelRepuesto(
        "c2",
        form({ modo: "libre", repuestoId: "7", descripcion: "  Perno  ", precio: "1,250.50" })
      )
    ).toEqual({ cliente_uuid: "c2", cantidad: 1, descripcion: "Perno", precio_unitario: 1250.5 });
    expect(cuerpoDelRepuesto("c3", form({ precio: "0" })).precio_unitario).toBe(0);
    expect("precio_unitario" in cuerpoDelRepuesto("c4", form())).toBe(false);
  });
});
