"use client";

import { useMemo } from "react";
import { Icon } from "@/components/Icon";
import { colorDe } from "@/components/viz/timelineShared";
import { FechaTexto } from "@/components/fechas/Lectura";
import { useModoFecha } from "@/components/fechas/store";
import { metaTipoSuceso, type Suceso } from "@/lib/cronologia";
import { anioCorto, anioDeClave, tramoDeAnio, type Calendario } from "@/lib/fechas";

/**
 * La crónica: todos los sucesos en orden, agrupados por era y por el año en que
 * empiezan. Es la vista de conjunto del calendario: desde cada año se abre ese
 * año en el calendario.
 */
export function Cronica({
  sucesos,
  cal,
  onAnio,
  onSuceso,
}: {
  sucesos: Suceso[];
  cal: Calendario;
  onAnio: (anio: number) => void;
  onSuceso: (s: Suceso) => void;
}) {
  const modo = useModoFecha();

  // Los sucesos llegan ordenados por día: basta con cortar cuando cambia la era o el año.
  const eras = useMemo(() => {
    const out: { id: number | null; nombre: string | null; anios: { anio: number; sucesos: Suceso[] }[] }[] = [];
    for (const s of sucesos) {
      const anio = anioDeClave(cal, s.claveIni);
      const era = tramoDeAnio(cal, anio)?.era ?? null;
      let g = out[out.length - 1];
      if (!g || g.id !== (era?.id ?? null)) {
        g = { id: era?.id ?? null, nombre: era?.nombre ?? null, anios: [] };
        out.push(g);
      }
      let a = g.anios[g.anios.length - 1];
      if (!a || a.anio !== anio) {
        a = { anio, sucesos: [] };
        g.anios.push(a);
      }
      a.sucesos.push(s);
    }
    return out;
  }, [sucesos, cal]);

  if (sucesos.length === 0) return <p className="py-16 text-center text-sm text-fg-muted">Ningún suceso coincide con estos filtros.</p>;

  return (
    <div className="space-y-10">
      {eras.map((g) => (
        <section key={g.id ?? "sin-era"}>
          <h2 className="mb-4 flex items-baseline gap-3 font-display text-2xl text-fg">
            {g.nombre ?? "Sin era"}
            <span className="font-sans text-xs text-fg-muted">
              {g.anios.reduce((n, a) => n + a.sucesos.length, 0)} sucesos
            </span>
          </h2>
          <ol className="relative space-y-5 border-l border-border-glow/50 pl-5">
            {g.anios.map(({ anio, sucesos: delAnio }) => (
              <li key={anio} className="relative">
                <span className="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full border border-border-glow bg-deep" />
                <button
                  type="button"
                  onClick={() => onAnio(anio)}
                  title="Ver este año en el calendario"
                  className="group mb-2 inline-flex items-center gap-1.5 font-mono text-sm text-secondary hover:text-fg"
                >
                  {anioCorto(cal, anio, modo)}
                  <Icon name="CalendarDays" size={13} className="opacity-60 group-hover:opacity-100" />
                </button>
                <ul className="space-y-1">
                  {delAnio.map((s) => (
                    <li key={s.clave}>
                      <FilaSuceso s={s} onClick={() => onSuceso(s)} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/**
 * Un suceso en una lista: su fecha, su título y su tipo. `fecha` sustituye a la
 * fecha corta (que solo lleva años), p. ej. por el día y el mes dentro de un año.
 */
export function FilaSuceso({
  s,
  onClick,
  compacta = false,
  fecha,
}: {
  s: Suceso;
  onClick: () => void;
  compacta?: boolean;
  fecha?: string | null;
}) {
  const color = colorDe(s);
  const tipo = metaTipoSuceso(s.tipo);
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-2.5 rounded-xl border border-transparent px-2.5 py-1.5 text-left transition-colors hover:border-border-base hover:bg-surface/40"
    >
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[11px] text-fg-muted">
          {fecha ?? <FechaTexto t={s.cortos} />}
        </span>
        <span className={compacta ? "block truncate text-sm text-fg" : "block text-sm text-fg"}>
          {s.titulo}
          {s.importante && <Icon name="Star" size={11} className="ml-1.5 inline align-[-1px] text-accent" />}
        </span>
      </span>
      {!compacta && (
        <span className="mt-1 hidden shrink-0 items-center gap-1 text-[11px] text-fg-muted sm:inline-flex">
          <Icon name={tipo.icono} size={11} style={{ color: tipo.color }} /> {s.categoria ?? tipo.etiqueta}
        </span>
      )}
    </button>
  );
}
