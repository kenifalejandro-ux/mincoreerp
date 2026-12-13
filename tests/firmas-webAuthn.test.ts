import { describe, expect, it } from "vitest";

import {
  codificarBase64Url,
  crearGuardiaDeAccion,
  decodificarBase64Url,
  metodosDeFirma,
  opcionesNativasDeAutenticacion,
  opcionesNativasDeRegistro,
} from "../client/src/components/firmas/firmasWebAuthn";

function bytesDe(value: BufferSource): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new Error("Buffer WebAuthn no reconocido.");
}

describe("utilidades WebAuthn de Firmas", () => {
  it("codifica y decodifica bytes en Base64URL sin perder valores", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, indice) => indice);
    const codificado = codificarBase64Url(bytes.buffer);

    expect(codificado).not.toMatch(/[+/=]/);
    expect(new Uint8Array(decodificarBase64Url(codificado))).toEqual(bytes);
  });

  it("convierte los desafíos e identificadores a opciones nativas del navegador", () => {
    const opcionesDeRegistro = opcionesNativasDeRegistro({
      challenge: "AQID",
      rp: { id: "empresa.example", name: "Empresa" },
      user: { id: "BAUG", name: "ana@example.com", displayName: "Ana" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      excludeCredentials: [{ id: "BwgJ", type: "public-key" }],
    });
    const opcionesDeFirma = opcionesNativasDeAutenticacion({
      challenge: "AQID",
      allowCredentials: [{ id: "BwgJ", type: "public-key" }],
    });

    expect(Array.from(bytesDe(opcionesDeRegistro.challenge))).toEqual([1, 2, 3]);
    expect(Array.from(bytesDe(opcionesDeRegistro.user.id))).toEqual([4, 5, 6]);
    expect(
      Array.from(bytesDe(opcionesDeRegistro.excludeCredentials?.[0].id ?? new ArrayBuffer(0)))
    ).toEqual([7, 8, 9]);
    expect(
      Array.from(bytesDe(opcionesDeFirma.allowCredentials?.[0].id ?? new ArrayBuffer(0)))
    ).toEqual([7, 8, 9]);
  });

  it("ofrece firma dibujada cuando no hay credencial y bloquea acciones simultáneas", () => {
    expect(metodosDeFirma(false)).toEqual(["dibujada"]);
    expect(metodosDeFirma(true)).toEqual(["webauthn", "dibujada"]);

    const guardia = crearGuardiaDeAccion();
    expect(guardia.iniciar()).toBe(true);
    expect(guardia.iniciar()).toBe(false);
    guardia.liberar();
    expect(guardia.iniciar()).toBe(true);
  });
});
