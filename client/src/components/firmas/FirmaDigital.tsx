import { Eraser, Fingerprint, PenLine } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import {
  fechaDeFirma,
  llamarFirmas,
  type CredencialPersonal,
  type FirmaGuardada,
} from "./firmasApi";
import {
  crearGuardiaDeAccion,
  metodosDeFirma,
  opcionesNativasDeAutenticacion,
  respuestaDeAutenticacion,
  type OpcionesAutenticacionWebAuthn,
} from "./firmasWebAuthn";
import { useAuth } from "../../context/AuthContext";

interface FirmaDigitalProps {
  registroTipo: string;
  registroId: string;
  onFirmado?: () => void;
}

interface RespuestaFirmas {
  firmas: FirmaGuardada[];
}

interface RespuestaCredenciales {
  credenciales: CredencialPersonal[];
}

interface RespuestaDesafio {
  desafioId: string;
  options: OpcionesAutenticacionWebAuthn;
}

// La firma es tinta oscura: va siempre sobre papel blanco. En hex a propósito, que el tema oscuro no lo cambia.
const PAPEL = "bg-[#fff]";

export default function FirmaDigital({ registroTipo, registroId, onFirmado }: FirmaDigitalProps) {
  const { usuario } = useAuth();
  const [firmas, setFirmas] = useState<FirmaGuardada[]>([]);
  const [tieneCredencial, setTieneCredencial] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [hayFirmaDibujada, setHayFirmaDibujada] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const hayTrazo = useRef(false);
  const guardia = useRef(crearGuardiaDeAccion()).current;
  const rutaRegistro = `/registros/${encodeURIComponent(registroTipo)}/${encodeURIComponent(registroId)}`;
  const miFirma = firmas.some((firma) => firma.usuario_id === usuario?.id);
  const metodosDisponibles = metodosDeFirma(tieneCredencial);

  const cargar = async () => {
    const [resultadoFirmas, resultadoCredenciales] = await Promise.all([
      llamarFirmas<RespuestaFirmas>(rutaRegistro),
      llamarFirmas<RespuestaCredenciales>("/credenciales"),
    ]);
    setFirmas(resultadoFirmas.firmas);
    setTieneCredencial(resultadoCredenciales.credenciales.length > 0);
  };

  useEffect(() => {
    let activa = true;
    Promise.all([
      llamarFirmas<RespuestaFirmas>(rutaRegistro),
      llamarFirmas<RespuestaCredenciales>("/credenciales"),
    ])
      .then(([resultadoFirmas, resultadoCredenciales]) => {
        if (!activa) return;
        setFirmas(resultadoFirmas.firmas);
        setTieneCredencial(resultadoCredenciales.credenciales.length > 0);
      })
      .catch((err: unknown) => {
        if (activa)
          setError(err instanceof Error ? err.message : "No se pudieron cargar las firmas.");
      })
      .finally(() => {
        if (activa) setCargando(false);
      });
    return () => {
      activa = false;
    };
  }, [rutaRegistro]);

  const iniciarAccion = () => {
    if (miFirma || !guardia.iniciar()) return false;
    setOcupado(true);
    setError(null);
    setMensaje(null);
    return true;
  };

  const terminarAccion = () => {
    guardia.liberar();
    setOcupado(false);
  };

  const firmarConDispositivo = async () => {
    if (!iniciarAccion()) return;
    try {
      if (!window.isSecureContext || !navigator.credentials?.get) {
        throw new Error(
          "La confirmación del dispositivo requiere HTTPS y un navegador compatible."
        );
      }

      const { desafioId, options } = await llamarFirmas<RespuestaDesafio>(
        `${rutaRegistro}/desafio`,
        { method: "POST" }
      );
      const credential = await navigator.credentials.get({
        publicKey: opcionesNativasDeAutenticacion(options),
      });
      if (!(credential instanceof PublicKeyCredential)) {
        throw new Error("No se completó la confirmación de este dispositivo.");
      }

      await llamarFirmas(`${rutaRegistro}/verificar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ desafioId, respuesta: respuestaDeAutenticacion(credential) }),
      });
      await cargar();
      setMensaje("La firma quedó guardada.");
      onFirmado?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar la firma.");
    } finally {
      terminarAccion();
    }
  };

  const puntoDelPuntero = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const empezarTrazo = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (ocupado || miFirma) return;
    const canvas = canvasRef.current;
    const point = puntoDelPuntero(event);
    const context = canvas?.getContext("2d");
    if (!canvas || !point || !context) return;
    canvas.setPointerCapture(event.pointerId);
    dibujando.current = true;
    hayTrazo.current = true;
    setHayFirmaDibujada(true);
    context.beginPath();
    context.arc(point.x, point.y, 1.8, 0, Math.PI * 2);
    context.fillStyle = "#0f172a";
    context.fill();
    context.beginPath();
    context.moveTo(point.x, point.y);
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#0f172a";
  };

  const continuarTrazo = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current) return;
    const point = puntoDelPuntero(event);
    const context = canvasRef.current?.getContext("2d");
    if (!point || !context) return;
    context.lineTo(point.x, point.y);
    context.stroke();
  };

  const terminarTrazo = () => {
    dibujando.current = false;
  };

  const limpiarTrazo = () => {
    const canvas = canvasRef.current;
    if (!canvas || ocupado || miFirma) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    hayTrazo.current = false;
    setHayFirmaDibujada(false);
  };

  const guardarDibujada = async () => {
    if (!iniciarAccion()) return;
    try {
      if (!hayTrazo.current || !canvasRef.current) {
        throw new Error("Dibuja tu firma antes de guardarla.");
      }
      await llamarFirmas(`${rutaRegistro}/dibujada`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firmaPng: canvasRef.current.toDataURL("image/png") }),
      });
      await cargar();
      setMensaje("La firma quedó guardada.");
      onFirmado?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la firma.");
    } finally {
      terminarAccion();
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">Firmas</h2>
      {cargando ? (
        <p className="mt-3 text-sm text-slate-500">Cargando...</p>
      ) : (
        <>
          {firmas.length > 0 && (
            <ul className="mt-4 space-y-3">
              {firmas.map((firma, indice) => (
                <li
                  key={`${firma.usuario_id ?? firma.usuario_nombre}-${firma.firmado_en}-${indice}`}
                  className="flex flex-col gap-3 rounded-lg bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-medium text-slate-900">{firma.usuario_nombre}</p>
                    <p className="text-xs text-slate-600">
                      {firma.metodo === "webauthn" ? "Dispositivo verificado" : "Firma dibujada"} ·{" "}
                      {fechaDeFirma(firma.firmado_en)}
                    </p>
                  </div>
                  {firma.evidencia.firmaPng && (
                    <img
                      src={firma.evidencia.firmaPng}
                      alt={`Firma de ${firma.usuario_nombre}`}
                      className={`h-14 max-w-48 self-start rounded-md object-contain p-1 sm:self-auto ${PAPEL}`}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </p>
          )}
          {mensaje && (
            <p
              role="status"
              className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              {mensaje}
            </p>
          )}

          {miFirma ? (
            <p className="mt-4 text-sm text-green-800">Ya firmaste este registro.</p>
          ) : (
            <div className="mt-5 space-y-5">
              {metodosDisponibles.includes("webauthn") && (
                <button
                  type="button"
                  onClick={firmarConDispositivo}
                  disabled={ocupado}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  <Fingerprint aria-hidden="true" size={19} />
                  {ocupado ? "Esperando confirmación..." : "Confirmar con este dispositivo"}
                </button>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <label
                    htmlFor="firma-dibujada"
                    className="flex items-center gap-2 font-medium text-slate-800"
                  >
                    <PenLine aria-hidden="true" size={18} />
                    Firma dibujada
                  </label>
                  <button
                    type="button"
                    onClick={limpiarTrazo}
                    disabled={ocupado || !hayFirmaDibujada}
                    className="inline-flex min-h-10 items-center gap-1 rounded-md px-3 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Eraser aria-hidden="true" size={16} />
                    Borrar
                  </button>
                </div>
                {!tieneCredencial && (
                  <p className="mb-3 text-sm text-slate-600">
                    No hay un dispositivo registrado para este perfil. Puedes firmar dibujando.
                  </p>
                )}
                <canvas
                  id="firma-dibujada"
                  ref={canvasRef}
                  width={720}
                  height={240}
                  aria-label="Área para dibujar la firma"
                  className={`block w-full touch-none rounded-lg border border-slate-300 ${PAPEL}`}
                  onPointerDown={empezarTrazo}
                  onPointerMove={continuarTrazo}
                  onPointerUp={terminarTrazo}
                  onPointerCancel={terminarTrazo}
                  onLostPointerCapture={terminarTrazo}
                />
                <button
                  type="button"
                  onClick={guardarDibujada}
                  disabled={ocupado}
                  className="mt-3 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {ocupado ? "Guardando..." : "Guardar firma dibujada"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
