import { randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import type { PoolClient } from "pg";

import { withTenant } from "../../server/config/database";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { esViolacionUnicidad } from "../../server/shared/utils/pgError";
import { exigirQueSeaDeSuEquipo } from "../../server/services/alcanceDeFirma.service";
import type { UsuarioPayload } from "../../server/services/auth.service";
import { registrarAuditoria } from "../../server/services/platformAudit.service";
import type { ContextoAuditoria } from "../../server/services/platformAudit.service";

const VIGENCIA_DESAFIO_MS = 5 * 60_000;
const MAX_FIRMA_PNG_BYTES = 100_000;
const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const TRANSPORTES_VALIDOS = new Set<string>([
  "ble",
  "cable",
  "hybrid",
  "internal",
  "nfc",
  "smart-card",
  "usb",
]);

interface OrigenWebAuthn {
  origin: string;
  rpId: string;
}

interface DesafioRow {
  usuario_id: string;
  operacion: "registro" | "firma";
  challenge: string;
  rp_id: string;
  origin: string;
  registro_tipo: string | null;
  registro_id: string | null;
  vence_en: Date | string;
}

interface CredencialRow {
  id: string;
  credential_id: string;
  public_key: Buffer;
  sign_count: string | number;
  transports: string[];
}

function filtrarTransportes(transportes: string[]): AuthenticatorTransportFuture[] {
  return transportes.filter((transporte): transporte is AuthenticatorTransportFuture =>
    TRANSPORTES_VALIDOS.has(transporte)
  );
}

export interface ReferenciaFirma {
  tipo: string;
  id: string;
}

function asegurarUsuario(usuario: UsuarioPayload | undefined): UsuarioPayload {
  if (!usuario) throw new AppError(401, "Debes iniciar sesión para usar firmas digitales.");
  return usuario;
}

async function guardarDesafio(
  tenantId: string,
  usuario: UsuarioPayload,
  operacion: "registro" | "firma",
  challenge: string,
  origen: OrigenWebAuthn,
  referencia?: ReferenciaFirma
) {
  const id = randomUUID();
  await withTenant(tenantId, async (client) => {
    await client.query(
      `DELETE FROM firmas_desafios
        WHERE tenant_id = $1
          AND (vence_en <= now() OR (usuario_id = $2 AND operacion = $3))`,
      [tenantId, usuario.id, operacion]
    );
    await client.query(
      `INSERT INTO firmas_desafios
         (id, tenant_id, usuario_id, operacion, challenge, rp_id, origin,
          registro_tipo, registro_id, vence_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + ($10 * interval '1 millisecond'))`,
      [
        id,
        tenantId,
        usuario.id,
        operacion,
        challenge,
        origen.rpId,
        origen.origin,
        referencia?.tipo ?? null,
        referencia?.id ?? null,
        VIGENCIA_DESAFIO_MS,
      ]
    );
  });
  return id;
}

async function consumirDesafio(
  tenantId: string,
  usuarioId: string,
  desafioId: string,
  operacion: "registro" | "firma",
  referencia?: ReferenciaFirma
): Promise<DesafioRow> {
  return withTenant(tenantId, async (client) => {
    const resultado = await client.query<DesafioRow>(
      `SELECT usuario_id, operacion, challenge, rp_id, origin,
              registro_tipo, registro_id, vence_en
         FROM firmas_desafios
        WHERE tenant_id = $1 AND id = $2
        FOR UPDATE`,
      [tenantId, desafioId]
    );
    const desafio = resultado.rows[0];
    if (!desafio) throw new AppError(409, "El desafío ya se usó o venció. Solicita uno nuevo.");
    if (desafio.usuario_id !== usuarioId) {
      throw new AppError(403, "No puedes usar un desafío de otra persona.");
    }
    if (
      desafio.operacion !== operacion ||
      desafio.registro_tipo !== (referencia?.tipo ?? null) ||
      desafio.registro_id !== (referencia?.id ?? null)
    ) {
      throw new AppError(409, "El desafío no corresponde a esta acción.");
    }
    if (new Date(desafio.vence_en).getTime() <= Date.now()) {
      throw new AppError(409, "El desafío venció. Solicita uno nuevo.");
    }

    await client.query("DELETE FROM firmas_desafios WHERE tenant_id = $1 AND id = $2", [
      tenantId,
      desafioId,
    ]);
    return desafio;
  });
}

function errorDeVerificacion(error: unknown, accion: string): never {
  if (error instanceof Error) {
    throw new AppError(401, `No se pudo verificar ${accion}. Vuelve a intentarlo.`);
  }
  throw error;
}

export async function opcionesDeRegistro(
  tenantId: string,
  usuarioInput: UsuarioPayload | undefined,
  origen: OrigenWebAuthn
) {
  const usuario = asegurarUsuario(usuarioInput);
  const credenciales = await withTenant(tenantId, async (client) => {
    const resultado = await client.query<{ credential_id: string; transports: string[] }>(
      `SELECT credential_id, transports
         FROM firmas_credenciales
        WHERE tenant_id = $1 AND usuario_id = $2`,
      [tenantId, usuario.id]
    );
    return resultado.rows;
  });

  const options = await generateRegistrationOptions({
    rpName: "MincoreERP",
    rpID: origen.rpId,
    userID: Buffer.from(usuario.id),
    userName: usuario.email ?? usuario.dni ?? usuario.id,
    userDisplayName: usuario.nombre,
    attestationType: "none",
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      residentKey: "preferred",
      userVerification: "required",
    },
    excludeCredentials: credenciales.map((credencial) => ({
      id: credencial.credential_id,
      transports: filtrarTransportes(credencial.transports),
    })),
  });
  const desafioId = await guardarDesafio(tenantId, usuario, "registro", options.challenge, origen);
  return { desafioId, options };
}

export async function verificarRegistro(
  tenantId: string,
  usuarioInput: UsuarioPayload | undefined,
  desafioId: string,
  response: RegistrationResponseJSON,
  contexto: ContextoAuditoria
) {
  const usuario = asegurarUsuario(usuarioInput);
  const desafio = await consumirDesafio(tenantId, usuario.id, desafioId, "registro");
  let verificacion;
  try {
    verificacion = await verifyRegistrationResponse({
      response,
      expectedChallenge: desafio.challenge,
      expectedOrigin: desafio.origin,
      expectedRPID: desafio.rp_id,
      requireUserVerification: true,
    });
  } catch (error) {
    errorDeVerificacion(error, "el registro de la credencial");
  }
  if (!verificacion.verified) {
    throw new AppError(401, "No se pudo verificar el registro de la credencial.");
  }

  const credencial = verificacion.registrationInfo.credential;
  try {
    await withTenant(tenantId, async (client) => {
      await client.query(
        `INSERT INTO firmas_credenciales
           (tenant_id, usuario_id, credential_id, public_key, sign_count, transports,
            credential_device_type, credential_backed_up)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          tenantId,
          usuario.id,
          credencial.id,
          Buffer.from(credencial.publicKey),
          credencial.counter,
          credencial.transports ?? [],
          verificacion.registrationInfo.credentialDeviceType,
          verificacion.registrationInfo.credentialBackedUp,
        ]
      );
      await registrarAuditoria({
        accion: "firmas.credencial_registrar",
        tenantId,
        usuarioId: usuario.id,
        detalle: { credencialId: credencial.id },
        contexto,
        estricto: true,
        client,
      });
    });
  } catch (error) {
    if (esViolacionUnicidad(error)) {
      throw new AppError(409, "Esta credencial ya está registrada en la empresa.");
    }
    throw error;
  }
  return { registrada: true };
}

export async function opcionesDeFirma(
  tenantId: string,
  usuarioInput: UsuarioPayload | undefined,
  origen: OrigenWebAuthn,
  referencia: ReferenciaFirma
) {
  const usuario = asegurarUsuario(usuarioInput);
  const credenciales = await withTenant(tenantId, async (client) => {
    const resultado = await client.query<{ credential_id: string; transports: string[] }>(
      `SELECT credential_id, transports
         FROM firmas_credenciales
        WHERE tenant_id = $1 AND usuario_id = $2`,
      [tenantId, usuario.id]
    );
    return resultado.rows;
  });
  if (credenciales.length === 0) {
    throw new AppError(409, "Primero registra una credencial en este dispositivo.");
  }

  const options = await generateAuthenticationOptions({
    rpID: origen.rpId,
    userVerification: "required",
    allowCredentials: credenciales.map((credencial) => ({
      id: credencial.credential_id,
      transports: filtrarTransportes(credencial.transports),
    })),
  });
  const desafioId = await guardarDesafio(
    tenantId,
    usuario,
    "firma",
    options.challenge,
    origen,
    referencia
  );
  return { desafioId, options };
}

export async function verificarFirmaWebAuthn(
  tenantId: string,
  usuarioInput: UsuarioPayload | undefined,
  desafioId: string,
  referencia: ReferenciaFirma,
  response: AuthenticationResponseJSON,
  contexto: ContextoAuditoria
) {
  const usuario = asegurarUsuario(usuarioInput);
  const desafio = await consumirDesafio(tenantId, usuario.id, desafioId, "firma", referencia);

  try {
    await withTenant(tenantId, async (client) => {
      const resultado = await client.query<CredencialRow & { usuario_id: string }>(
        `SELECT id, usuario_id, credential_id, public_key, sign_count, transports
           FROM firmas_credenciales
          WHERE tenant_id = $1 AND credential_id = $2
          FOR UPDATE`,
        [tenantId, response.id]
      );
      const credencial = resultado.rows[0];
      if (!credencial || credencial.usuario_id !== usuario.id) {
        throw new AppError(403, "No puedes firmar en nombre de otra persona.");
      }

      let verificacion;
      try {
        verificacion = await verifyAuthenticationResponse({
          response,
          expectedChallenge: desafio.challenge,
          expectedOrigin: desafio.origin,
          expectedRPID: desafio.rp_id,
          requireUserVerification: true,
          credential: {
            id: credencial.credential_id,
            publicKey: Buffer.from(credencial.public_key),
            counter: Number(credencial.sign_count),
            transports: filtrarTransportes(credencial.transports),
          },
        });
      } catch (error) {
        errorDeVerificacion(error, "la firma");
      }
      if (!verificacion.verified) {
        throw new AppError(401, "No se pudo verificar la firma.");
      }

      await guardarFirma(client, {
        tenantId,
        usuario,
        referencia,
        metodo: "webauthn",
        credentialId: credencial.credential_id,
        evidencia: {
          response,
          challenge: desafio.challenge,
          origin: desafio.origin,
          rpId: desafio.rp_id,
        },
        contexto,
      });
      await client.query(
        `UPDATE firmas_credenciales
            SET sign_count = $1,
                credential_device_type = $2,
                credential_backed_up = $3
          WHERE tenant_id = $4 AND id = $5`,
        [
          verificacion.authenticationInfo.newCounter,
          verificacion.authenticationInfo.credentialDeviceType,
          verificacion.authenticationInfo.credentialBackedUp,
          tenantId,
          credencial.id,
        ]
      );
    });
  } catch (error) {
    if (esViolacionUnicidad(error)) {
      throw new AppError(409, "Ya existe una firma de esta persona para este registro.");
    }
    throw error;
  }
  return { firmada: true };
}

function verificarPng(dataUrl: string): Buffer {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new AppError(400, "La firma debe ser una imagen PNG válida.");
  const png = Buffer.from(match[1], "base64");
  if (
    png.length < PNG_HEADER.length ||
    png.length > MAX_FIRMA_PNG_BYTES ||
    !png.subarray(0, PNG_HEADER.length).equals(PNG_HEADER)
  ) {
    throw new AppError(400, "La imagen de la firma está vacía o supera el tamaño permitido.");
  }
  return png;
}

export async function guardarFirmaDibujada(
  tenantId: string,
  usuarioInput: UsuarioPayload | undefined,
  referencia: ReferenciaFirma,
  firmaPng: string,
  contexto: ContextoAuditoria
) {
  const usuario = asegurarUsuario(usuarioInput);
  verificarPng(firmaPng);
  try {
    await withTenant(tenantId, async (client) => {
      await guardarFirma(client, {
        tenantId,
        usuario,
        referencia,
        metodo: "dibujada",
        evidencia: { firmaPng },
        contexto,
      });
    });
  } catch (error) {
    if (esViolacionUnicidad(error)) {
      throw new AppError(409, "Ya existe una firma de esta persona para este registro.");
    }
    throw error;
  }
  return { firmada: true };
}

async function guardarFirma(
  client: PoolClient,
  input: {
    tenantId: string;
    usuario: UsuarioPayload;
    referencia: ReferenciaFirma;
    metodo: "webauthn" | "dibujada";
    credentialId?: string;
    evidencia: Record<string, unknown>;
    contexto: ContextoAuditoria;
  }
) {
  await exigirQueSeaDeSuEquipo(client, input.tenantId, input.usuario, input.referencia);
  await client.query(
    `INSERT INTO firmas_registros
       (tenant_id, registro_tipo, registro_id, usuario_id, usuario_nombre,
        usuario_email, metodo, credential_id, evidencia)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      input.tenantId,
      input.referencia.tipo,
      input.referencia.id,
      input.usuario.id,
      input.usuario.nombre,
      input.usuario.email,
      input.metodo,
      input.credentialId ?? null,
      JSON.stringify(input.evidencia),
    ]
  );
  await registrarAuditoria({
    accion: "firmas.registro_firmar",
    tenantId: input.tenantId,
    usuarioId: input.usuario.id,
    detalle: {
      registroTipo: input.referencia.tipo,
      registroId: input.referencia.id,
      metodo: input.metodo,
    },
    contexto: input.contexto,
    estricto: true,
    client,
  });
}

export async function listarCredenciales(
  tenantId: string,
  usuarioInput: UsuarioPayload | undefined
) {
  const usuario = asegurarUsuario(usuarioInput);
  const resultado = await withTenant(tenantId, (client) =>
    client.query(
      `SELECT id, credential_device_type, credential_backed_up, creado_en
         FROM firmas_credenciales
        WHERE tenant_id = $1 AND usuario_id = $2
        ORDER BY creado_en`,
      [tenantId, usuario.id]
    )
  );
  return resultado.rows;
}

export async function listarFirmas(tenantId: string, referencia: ReferenciaFirma) {
  const resultado = await withTenant(tenantId, (client) =>
    client.query(
      `SELECT registro_tipo, registro_id, usuario_id, usuario_nombre, usuario_email,
              firmado_en, metodo, evidencia
         FROM firmas_registros
        WHERE tenant_id = $1 AND registro_tipo = $2 AND registro_id = $3
        ORDER BY firmado_en`,
      [tenantId, referencia.tipo, referencia.id]
    )
  );
  return resultado.rows;
}
