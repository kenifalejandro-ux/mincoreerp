// client/src/components/iperc/ItemsEditor.tsx
//
// Los peligros de un IPERC o de una línea base, con su evaluación 5×5 y sus controles.
import EvaluacionDeRiesgo from "./EvaluacionDeRiesgo";
import { botonSecundario, campo } from "./formatoIperc";
import { ITEM_VACIO, type ItemForm } from "./itemsDeIperc";

export default function ItemsEditor({
  items,
  setItems,
}: {
  items: ItemForm[];
  setItems: (v: ItemForm[]) => void;
}) {
  const cambiar = (i: number, cambio: Partial<ItemForm>) =>
    setItems(items.map((x, idx) => (idx === i ? { ...x, ...cambio } : x)));

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
        Ítems de riesgo
      </p>
      {items.map((item, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              placeholder="Etapa/actividad"
              required
              className={campo}
              value={item.etapa_actividad}
              onChange={(e) => cambiar(i, { etapa_actividad: e.target.value })}
            />
            <input
              placeholder="Peligro"
              required
              className={campo}
              value={item.peligro}
              onChange={(e) => cambiar(i, { peligro: e.target.value })}
            />
          </div>
          <input
            placeholder="Riesgo"
            required
            className={campo}
            value={item.riesgo}
            onChange={(e) => cambiar(i, { riesgo: e.target.value })}
          />
          <EvaluacionDeRiesgo apilado valor={item} onChange={(v) => cambiar(i, v)} />
          <textarea
            placeholder="Medidas de control"
            required
            className={`${campo} py-2`}
            value={item.medidas_control}
            onChange={(e) => cambiar(i, { medidas_control: e.target.value })}
          />
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => setItems(items.filter((_, idx) => idx !== i))}
              className="min-h-[44px] text-xs font-semibold text-red-700 hover:underline sm:min-h-9"
            >
              Quitar ítem
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => setItems([...items, { ...ITEM_VACIO }])}
        className={botonSecundario}
      >
        + Agregar ítem
      </button>
    </div>
  );
}
