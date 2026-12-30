// client/src/components/iperc/NuevoIperc.tsx
//
// «Nuevo IPERC» de la oficina, continuo o específico según la pestaña desde la que se abre (#860). Sin señal queda en
// la cola del equipo y se envía solo.
import { useState } from "react";

import { botonPrincipal, campo, etiqueta } from "./formatoIperc";
import { ITEM_VACIO, type ItemForm } from "./itemsDeIperc";
import ItemsEditor from "./ItemsEditor";
import { Ventana } from "./PiezasIperc";
import { apiFetch } from "../../services/apiClient";
import { opcionesDeUnidad } from "../comunes/opcionesDeUnidad";
import { SelectorBuscable } from "../comunes/SelectorBuscable";

export type TipoDeIperc = "continuo" | "especifico";

export interface IpercRegistrado {
  id: number;
  area_frente: string;
  peligros: number;
}

export default function NuevoIperc({
  tipo,
  equipos,
  onCerrar,
  onRegistrado,
}: {
  tipo: TipoDeIperc;
  equipos: { id: number; placa_codigo: string }[];
  onCerrar: () => void;
  /** null: quedó en la cola del equipo, sin señal. */
  onRegistrado: (iperc: IpercRegistrado | null) => void;
}) {
  // Se fija al ABRIR la ventana, no al enviar: así un doble toque manda el mismo y el servidor no crea dos.
  const [clienteUuid] = useState(() => crypto.randomUUID());
  const [form, setForm] = useState({
    area_frente: "",
    turno: "",
    equipo_id: "",
    tarea_especifica: "",
  });
  const [items, setItems] = useState<ItemForm[]>([{ ...ITEM_VACIO }]);
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true);
    try {
      const res = await apiFetch("/api/erp/iperc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente_uuid: clienteUuid,
          tipo,
          area_frente: form.area_frente,
          turno: form.turno || undefined,
          equipo_id: form.equipo_id ? Number(form.equipo_id) : undefined,
          tarea_especifica: tipo === "especifico" ? form.tarea_especifica : undefined,
          items,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body.message || "Error al crear el IPERC.");
        return;
      }
      // 202: no había red y quedó en la cola del dispositivo (ver apiFetch); todavía no existe en el servidor.
      if (res.status === 202) {
        alert(
          "Sin conexión: el IPERC quedó guardado en este equipo y se enviará solo cuando vuelva la señal."
        );
        onRegistrado(null);
        return;
      }
      const creado = await res.json().catch(() => null);
      onRegistrado(
        typeof creado?.id === "number"
          ? { id: creado.id, area_frente: form.area_frente, peligros: items.length }
          : null
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Ventana
      titulo={tipo === "especifico" ? "Nuevo IPERC específico" : "Nuevo IPERC continuo"}
      onCerrar={onCerrar}
    >
      <form onSubmit={guardar} className="space-y-4">
        {tipo === "especifico" && (
          <div className="space-y-1">
            <label htmlFor="iperc-tarea-especifica" className={etiqueta}>
              Tarea específica
            </label>
            <input
              id="iperc-tarea-especifica"
              type="text"
              required
              className={campo}
              value={form.tarea_especifica}
              onChange={(e) => setForm({ ...form, tarea_especifica: e.target.value })}
            />
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor="iperc-area-frente" className={etiqueta}>
            Área/frente
          </label>
          <input
            id="iperc-area-frente"
            type="text"
            required
            className={campo}
            value={form.area_frente}
            onChange={(e) => setForm({ ...form, area_frente: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="iperc-equipo" className={etiqueta}>
              Equipo (opcional)
            </label>
            <SelectorBuscable
              id="iperc-equipo"
              opciones={opcionesDeUnidad(equipos, "Ninguno")}
              valor={form.equipo_id}
              onElegir={(v) => setForm((f) => ({ ...f, equipo_id: v }))}
              placeholder="Ninguno"
              etiquetaBuscador="Buscar unidad"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="iperc-turno" className={etiqueta}>
              Turno (opcional)
            </label>
            <input
              id="iperc-turno"
              type="text"
              className={campo}
              value={form.turno}
              onChange={(e) => setForm({ ...form, turno: e.target.value })}
            />
          </div>
        </div>

        <ItemsEditor items={items} setItems={setItems} />

        <div className="flex justify-end border-t border-slate-200 pt-4">
          <button type="submit" disabled={guardando} className={botonPrincipal}>
            {guardando ? "Registrando..." : "Registrar IPERC"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}
