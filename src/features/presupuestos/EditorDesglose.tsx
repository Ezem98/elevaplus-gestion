import { useRef, useEffect } from "react";
import { Plus, X } from "lucide-react";
import { Entrada, Etiqueta } from "@/components/ui/Campo";
import { Boton } from "@/components/ui/Boton";

interface EditorDesgloseProps {
  id: string;
  lineas: string[];
  onChange: (lineas: string[]) => void;
}

/**
 * Renglones informativos de un ítem de presupuesto (cómo se hace, qué se usa).
 * No llevan precio: el monto del ítem es el total de todo el servicio.
 */
export function EditorDesglose({ id, lineas, onChange }: EditorDesgloseProps) {
  const ultimaRef = useRef<HTMLInputElement>(null);
  const cantidadPrevia = useRef(lineas.length);

  useEffect(() => {
    if (lineas.length > cantidadPrevia.current) {
      ultimaRef.current?.focus();
    }
    cantidadPrevia.current = lineas.length;
  }, [lineas.length]);

  const cambiar = (idx: number, valor: string) => {
    onChange(lineas.map((l, i) => (i === idx ? valor : l)));
  };

  const quitar = (idx: number) => {
    onChange(lineas.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2">
      <Etiqueta htmlFor={lineas.length > 0 ? `${id}_0` : undefined}>
        Desglose del servicio (opcional, sin precio)
      </Etiqueta>
      {lineas.length > 0 && (
        <p className="text-xs text-tinta-suave">
          Cada renglón sale en el presupuesto sin precio. El monto del ítem es el total de todo el servicio.
        </p>
      )}
      {lineas.map((linea, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <Entrada
            id={`${id}_${idx}`}
            ref={idx === lineas.length - 1 ? ultimaRef : undefined}
            value={linea}
            onChange={(e) => cambiar(idx, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (idx === lineas.length - 1 && linea.trim()) onChange([...lineas, ""]);
              }
            }}
            placeholder={idx === 0 ? "Ej.: Camión plancha con malacate" : "Otro renglón"}
            maxLength={300}
          />
          <button
            type="button"
            onClick={() => quitar(idx)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-tinta-suave hover:text-peligro rounded transition-colors"
            title="Quitar renglón"
            aria-label={`Quitar renglón ${idx + 1}`}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      {lineas.length < 50 && (
        <Boton
          type="button"
          variante="secundario"
          onClick={() => onChange([...lineas, ""])}
          className="gap-1.5"
        >
          <Plus className="size-4" />
          Agregar renglón
        </Boton>
      )}
    </div>
  );
}

