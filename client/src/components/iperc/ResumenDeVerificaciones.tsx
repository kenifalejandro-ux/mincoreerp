// client/src/components/iperc/ResumenDeVerificaciones.tsx
//
// Lo respondido, en pocas líneas: los riesgos y el EPP que aplican y, resaltado, todo lo que quedó en No. Para
// revisar antes de enviar.
import { gruposAResponder, type OtrosTextos, type Verificacion } from "./formatoSic013";
import { indicacionDelGrupo, losQueAplican } from "./llenadoPorBloques";

export default function ResumenDeVerificaciones({
  verificacion,
  requierePetar,
  otros,
}: {
  verificacion: Verificacion;
  requierePetar: boolean | null;
  otros: OtrosTextos;
}) {
  return (
    <>
      {gruposAResponder(requierePetar).map((g) => {
        const nombre = (c: { texto: string; abierto?: boolean }) =>
          c.abierto ? `Otros (${(otros[g.id] ?? "").trim()})` : c.texto;
        if (indicacionDelGrupo(g.id) || g.id === "petar") {
          return (
            <p key={g.id} className="text-sm text-slate-600">
              {g.titulo}:{" "}
              {losQueAplican(verificacion, g).map(nombre).join(", ") || "ninguno aplica"}
            </p>
          );
        }
        const enNo = g.conceptos.filter((c) => verificacion[g.id]?.[c.id] === false);
        if (enNo.length === 0) {
          return (
            <p key={g.id} className="text-sm text-slate-600">
              {g.titulo}: todo en Sí
            </p>
          );
        }
        return enNo.map((c) => (
          <p key={`${g.id}-${c.id}`} className="text-sm font-semibold text-amber-700">
            {g.titulo}: {nombre(c)} · No
          </p>
        ));
      })}
    </>
  );
}
