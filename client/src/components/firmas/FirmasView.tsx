import { Fingerprint, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { llamarFirmas, type CredencialPersonal } from "./firmasApi";
import {
  opcionesNativasDeRegistro,
  respuestaDeRegistro,
  type OpcionesRegistroWebAuthn,
} from "./firmasWebAuthn";

interface RespuestaCredenciales {
  credenciales: CredencialPersonal[];
}

interface RespuestaOpcionesRegistro {
  desafioId: string;
  options: OpcionesRegistroWebAuthn;
}

export default function FirmasView() {
  const [credenciales, setCredenciales] = useState<CredencialPersonal[]>([]);
  const [cargando, setCargando] = useState(true);
  const [registrando, setRegistrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const accionEnCurso = useRef(false);

  const actualizarCredenciales = useCallback(async () => {
    const resultado = await llamarFirmas<RespuestaCredenciales>("/credenciales");
    setCredenciales(resultado.credenciales);
  }, []);

  useEffect(() => {
    let activa = true;
    llamarFirmas<RespuestaCredenciales>("/credenciales")
      .then((resultado) => {
        if (activa) setCredenciales(resultado.credenciales);
      })
      .catch((err: unknown) => {
        if (activa)
          setError(err instanceof Error ? err.message : "No se pudieron cargar las credenciales.");
      })
      .finally(() => {
        if (activa) setCargando(false);
      });
    return () => {
      activa = false;
    };
  }, []);

  const registrar = async () => {
    if (accionEnCurso.current) return;
    accionEnCurso.current = true;
    setRegistrando(true);
    setError(null);
    setMensaje(null);

    try {
      if (!window.isSecureContext || !navigator.credentials?.create) {
        throw new Error(
          "El registro requiere un navegador compatible y una conexión segura HTTPS."
        );
      }

      const { desafioId, options } = await llamarFirmas<RespuestaOpcionesRegistro>(
        "/credenciales/registro/opciones",
        { method: "POST" }
      );
      const credential = await navigator.credentials.create({
        publicKey: opcionesNativasDeRegistro(options),
      });
      if (!(credential instanceof PublicKeyCredential)) {
        throw new Error("No se completó el registro en este dispositivo.");
      }

      await llamarFirmas("/credenciales/registro/verificar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ desafioId, respuesta: respuestaDeRegistro(credential) }),
      });
      await actualizarCredenciales();
      setMensaje("La confirmación de este dispositivo quedó registrada.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar la credencial.");
    } finally {
      accionEnCurso.current = false;
      setRegistrando(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-8 sm:py-10">
      <section className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-start gap-4">
          <div className="rounded-xl bg-blue-100 p-3 text-blue-800">
            <ShieldCheck aria-hidden="true" size={26} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Firmas digitales</h1>
            <p className="mt-1 text-sm text-slate-600">
              Registra la confirmación segura de tu dispositivo para usarla al firmar.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex items-start gap-3">
            <Fingerprint className="mt-1 shrink-0 text-blue-700" aria-hidden="true" size={24} />
            <div>
              <h2 className="font-semibold text-slate-900">Confirmación de este dispositivo</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                El navegador pedirá la verificación disponible en tu celular o computadora, como
                huella, rostro o el bloqueo del dispositivo. Esta credencial queda vinculada a tu
                perfil y a esta empresa.
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </p>
          )}
          {mensaje && (
            <p
              role="status"
              className="mt-5 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              {mensaje}
            </p>
          )}

          {cargando ? (
            <p className="mt-6 text-sm text-slate-500">Cargando tus credenciales...</p>
          ) : credenciales.length > 0 ? (
            <div className="mt-6 space-y-3">
              {credenciales.map((credencial) => (
                <div
                  key={credencial.id}
                  className="flex flex-col gap-1 rounded-lg border border-green-200 bg-green-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="font-medium text-green-900">Dispositivo registrado</span>
                  <span className="text-green-800">
                    {new Date(credencial.creado_en).toLocaleDateString()}
                    {credencial.credential_backed_up ? " · sincronizado" : ""}
                  </span>
                </div>
              ))}
              <p className="text-xs leading-5 text-slate-500">
                Para registrar otro dispositivo, abre esta pantalla desde ese dispositivo.
              </p>
            </div>
          ) : (
            <p className="mt-6 rounded-lg bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
              Todavía no tienes un dispositivo registrado. Las firmas dibujadas seguirán disponibles
              como respaldo cuando una pantalla solicite una firma.
            </p>
          )}

          <button
            type="button"
            onClick={registrar}
            disabled={cargando || registrando}
            className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-3 font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <Fingerprint aria-hidden="true" size={19} />
            {registrando
              ? "Esperando confirmación..."
              : credenciales.length > 0
                ? "Registrar otro dispositivo"
                : "Registrar este dispositivo"}
          </button>
        </div>
      </section>
    </main>
  );
}
