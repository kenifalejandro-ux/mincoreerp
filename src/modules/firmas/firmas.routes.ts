import { Router, type NextFunction, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { z } from "zod";

import { env } from "../../server/config/env";
import { getRedis } from "../../server/config/redis";
import { validate } from "../../server/middleware/validate";
import { publicarEventoTenant } from "../../server/services/realtimeEvents.service";
import { AppError } from "../../server/shared/middlewares/error.middleware";
import { asyncHandler } from "../../server/shared/utils/asyncHandler";
import { contextoAuditoriaModulo } from "../../server/shared/utils/moduleAudit";
import { getTenantId } from "../../server/shared/utils/request";
import {
  guardarFirmaDibujada,
  listarCredenciales,
  listarFirmas,
  opcionesDeFirma,
  opcionesDeRegistro,
  verificarFirmaWebAuthn,
  verificarRegistro,
} from "./firmas.service";

const router = Router();

const rateLimitStore =
  env.redisUrl || env.redisHost
    ? new RedisStore({
        prefix: "firmas-rate-limit:",
        sendCommand: (command, ...args) => {
          const redis = getRedis();
          if (!redis) throw new Error("Redis no está conectado para limitar intentos de Firmas.");
          return redis.call(command, ...args) as Promise<RedisReply>;
        },
      })
    : undefined;

const limitarFirmas = rateLimit({
  windowMs: env.rateLimitWindowMs,
  limit: () => env.rateLimitMaxRequests,
  keyGenerator: (req) => {
    const ip = req.ip ?? req.socket.remoteAddress;
    if (!ip) throw new Error("No se pudo determinar la IP para limitar intentos de Firmas.");
    return `${ipKeyGenerator(ip)}:${req.path}`;
  },
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Demasiados intentos. Espera un momento antes de volver a enviar." },
  ...(rateLimitStore ? { store: rateLimitStore } : {}),
});

const transporteSchema = z.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);

const respuestaWebAuthnSchema = z
  .object({
    id: z.string().min(1).max(2048),
    rawId: z.string().min(1).max(2048),
    type: z.literal("public-key"),
    response: z
      .object({
        clientDataJSON: z.string().min(1).max(8192),
        attestationObject: z.string().min(1).max(100_000).optional(),
        authenticatorData: z.string().min(1).max(8192).optional(),
        signature: z.string().min(1).max(8192).optional(),
        userHandle: z.string().max(2048).nullable().optional(),
        transports: z.array(transporteSchema).optional(),
      })
      .passthrough(),
    clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
    authenticatorAttachment: z.string().nullable().optional(),
  })
  .passthrough();

const registroWebAuthnSchema = z
  .strictObject({
    desafioId: z.string().uuid(),
    respuesta: respuestaWebAuthnSchema,
  })
  .refine((body) => !!body.respuesta.response.attestationObject, {
    path: ["respuesta", "response", "attestationObject"],
    message: "Falta la evidencia de registro de la credencial.",
  });

const autenticacionWebAuthnSchema = z
  .strictObject({
    desafioId: z.string().uuid(),
    respuesta: respuestaWebAuthnSchema,
  })
  .refine(
    (body) => !!body.respuesta.response.authenticatorData && !!body.respuesta.response.signature,
    {
      path: ["respuesta", "response"],
      message: "Falta la evidencia de autenticación.",
    }
  );

const firmaDibujadaSchema = z.strictObject({
  firmaPng: z.string().min(1).max(200_000),
});

const tipoSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine(
    (value) =>
      !value.includes("/") &&
      !Array.from(value).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      }),
    "Referencia no válida."
  );

function obtenerReferencia(req: Request) {
  const tipo = tipoSchema.safeParse(req.params.tipo);
  const id = idSchema.safeParse(req.params.id);
  if (!tipo.success || !id.success) {
    throw new AppError(400, "La referencia del registro no es válida.");
  }
  return { tipo: tipo.data, id: id.data };
}

function obtenerOrigenWebAuthn(req: Request) {
  const origin = req.get("origin");
  if (!origin) throw new AppError(400, "No se pudo identificar el origen de la solicitud.");

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new AppError(400, "El origen de la solicitud no es válido.");
  }
  if (url.origin !== origin || (url.protocol !== "https:" && env.isProduction)) {
    throw new AppError(403, "El origen no está permitido para registrar firmas.");
  }

  const localhostEnDesarrollo =
    !env.isProduction && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!env.allowedOrigins.has(origin) && !localhostEnDesarrollo) {
    throw new AppError(403, "El origen no está permitido para registrar firmas.");
  }

  return { origin, rpId: url.hostname };
}

function validarOrigen(req: Request, _res: Response, next: NextFunction) {
  try {
    obtenerOrigenWebAuthn(req);
    next();
  } catch (error) {
    next(error);
  }
}

/** La firma del IPERC se ve en vivo: quien lo aprueba se entera apenas el conductor firma (#803). La de la fatiga
 *  también: el líder ve que su conductor firmó y SSOMA, que el líder revisó (#776). La del checklist deja de pedirse en
 *  «Mi jornada» en todos los equipos de quien firmó, y la del líder en el checklist de su conductor sale de lo pendiente.
 *  Las de la orden de falla mueven lo que el líder y el conductor tienen por hacer en ella. */
async function avisarFirma(tenantId: string, referencia: { tipo: string; id: string }) {
  if (referencia.tipo === "fatiga" || referencia.tipo === "fatiga_revision") {
    await publicarEventoTenant(tenantId, "fatiga.firmada", { fatigaId: Number(referencia.id) });
    return;
  }
  if (referencia.tipo === "checklist" || referencia.tipo === "checklist_lider") {
    await publicarEventoTenant(tenantId, "checklists.firmado", {
      checklistId: Number(referencia.id),
    });
    return;
  }
  if (referencia.tipo === "ot_recepcion" || referencia.tipo === "ot_confirmacion_conductor") {
    await publicarEventoTenant(tenantId, "ordenes_trabajo.firmada", {
      ordenTrabajoId: Number(referencia.id),
    });
    return;
  }
  if (referencia.tipo !== "iperc") return;
  await publicarEventoTenant(tenantId, "iperc.firmado", { ipercId: Number(referencia.id) });
}

router.get(
  "/credenciales",
  limitarFirmas,
  asyncHandler(async (req, res) => {
    const credenciales = await listarCredenciales(getTenantId(req), req.usuario);
    res.status(200).json({ ok: true, credenciales });
  })
);

router.post(
  "/credenciales/registro/opciones",
  limitarFirmas,
  validarOrigen,
  asyncHandler(async (req, res) => {
    const resultado = await opcionesDeRegistro(
      getTenantId(req),
      req.usuario,
      obtenerOrigenWebAuthn(req)
    );
    res.status(200).json({ ok: true, ...resultado });
  })
);

router.post(
  "/credenciales/registro/verificar",
  limitarFirmas,
  validarOrigen,
  validate(registroWebAuthnSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as z.infer<typeof registroWebAuthnSchema>;
    const resultado = await verificarRegistro(
      getTenantId(req),
      req.usuario,
      body.desafioId,
      body.respuesta as import("@simplewebauthn/server").RegistrationResponseJSON,
      contextoAuditoriaModulo(req)
    );
    res.status(201).json({ ok: true, ...resultado });
  })
);

router.post(
  "/registros/:tipo/:id/desafio",
  limitarFirmas,
  validarOrigen,
  asyncHandler(async (req, res) => {
    const resultado = await opcionesDeFirma(
      getTenantId(req),
      req.usuario,
      obtenerOrigenWebAuthn(req),
      obtenerReferencia(req)
    );
    res.status(200).json({ ok: true, ...resultado });
  })
);

router.post(
  "/registros/:tipo/:id/verificar",
  limitarFirmas,
  validarOrigen,
  validate(autenticacionWebAuthnSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as z.infer<typeof autenticacionWebAuthnSchema>;
    const resultado = await verificarFirmaWebAuthn(
      getTenantId(req),
      req.usuario,
      body.desafioId,
      obtenerReferencia(req),
      body.respuesta as import("@simplewebauthn/server").AuthenticationResponseJSON,
      contextoAuditoriaModulo(req)
    );
    await avisarFirma(getTenantId(req), obtenerReferencia(req));
    res.status(201).json({ ok: true, ...resultado });
  })
);

router.post(
  "/registros/:tipo/:id/dibujada",
  limitarFirmas,
  validarOrigen,
  validate(firmaDibujadaSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as z.infer<typeof firmaDibujadaSchema>;
    const resultado = await guardarFirmaDibujada(
      getTenantId(req),
      req.usuario,
      obtenerReferencia(req),
      body.firmaPng,
      contextoAuditoriaModulo(req)
    );
    await avisarFirma(getTenantId(req), obtenerReferencia(req));
    res.status(201).json({ ok: true, ...resultado });
  })
);

const firmaInmutable = (_req: Request, _res: Response, next: NextFunction) =>
  next(new AppError(409, "Una firma guardada no se puede cambiar ni borrar."));

router.put("/registros/:tipo/:id", limitarFirmas, firmaInmutable);
router.patch("/registros/:tipo/:id", limitarFirmas, firmaInmutable);
router.delete("/registros/:tipo/:id", limitarFirmas, firmaInmutable);

router.get(
  "/registros/:tipo/:id",
  limitarFirmas,
  asyncHandler(async (req, res) => {
    const firmas = await listarFirmas(getTenantId(req), obtenerReferencia(req));
    res.status(200).json({ ok: true, firmas });
  })
);

export default router;
