"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Icon } from "@/components/Icon";
import { colorDe, DetallePanel } from "@/components/viz/timelineShared";
import { Cronica, FilaSuceso } from "./Cronica";
import { useModoFecha } from "@/components/fechas/store";
import { cn } from "@/lib/utils";
import type { Suceso } from "@/lib/cronologia";
import {
  anioCorto,
  anioDeClave,
  diasPorAnio,
  fechaEnElAnio,
  formatoAnio,
  numeroEnEra,
  segmentosOrdenados,
  tramoDeAnio,
  tramosDeEras,
  type Calendario,
  type Extremo,
} from "@/lib/fechas";

/**
 * La cronología como calendario (spec §13 y §14). Dos vistas:
 *
 * - **Año**: los meses y bloques de días fuera de mes, con los sucesos en su
 *   día. Lo que no tiene mes o abarca varios años va en la franja "todo el
 *   año"; lo que tiene mes pero no día, en la franja de su mes. Al lado, lo que
 *   empieza o termina ese año, en orden; encima, todos los años con sucesos
 *   agrupados por era.
 * - **Crónica**: todos los sucesos en orden, por era y por año (`Cronica`).
 *
 * `onCrear` (solo en el taller) añade botones para crear un evento en un día,
 * un mes o el año entero.
 */

const MAX_DIAS_POR_SUCESO = 400;

type Vista = "anio" | "cronica";
const VISTAS: { id: Vista; etiqueta: string; icono: string }[] = [
  { id: "anio", etiqueta: "Año", icono: "CalendarDays" },
  { id: "cronica", etiqueta: "Crónica", icono: "ScrollText" },
];

export function CalendarioAnual({
  sucesos,
  cal,
  onCrear,
}: {
  sucesos: Suceso[];
  cal: Calendario;
  onCrear?: (donde: Extremo, etiqueta: string) => void;
}) {
  const modo = useModoFecha();
  const [anio, setAnio] = useState(0);
  const [texto, setTexto] = useState(() => String(numeroEnEra(cal, 0)));
  const [sel, setSel] = useState<Suceso | null>(null);
  const [vista, setVista] = useState<Vista>("anio");
  // El índice de años es largo: en el móvil empieza plegado para no tapar los meses.
  const indiceRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (indiceRef.current && window.matchMedia("(max-width: 767px)").matches) indiceRef.current.open = false;
  }, [vista]);

  // El año (?anio=, en el eje interno) y la vista (?vista=cronica) viajan en la URL
  // para poder enlazarlos; se leen ya en el navegador.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const v = q.get("anio");
    queueMicrotask(() => {
      if (v && /^-?\d+$/.test(v)) {
        setAnio(Number(v));
        setTexto(String(numeroEnEra(cal, Number(v))));
      }
      if (q.get("vista") === "cronica") setVista("cronica");
    });
  }, [cal]);
  const enUrl = (cambios: Record<string, string | null>) => {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(cambios)) {
      if (v == null) url.searchParams.delete(k);
      else url.searchParams.set(k, v);
    }
    window.history.replaceState(null, "", url);
  };
  const ir = (a: number) => {
    setAnio(a);
    setTexto(String(numeroEnEra(cal, a)));
    setVista("anio");
    enUrl({ anio: String(a), vista: null });
  };
  const cambiarVista = (v: Vista) => {
    setVista(v);
    enUrl({ vista: v === "cronica" ? "cronica" : null });
  };

  // Lo que se teclea es el año dentro de la era en curso.
  const tramo = tramoDeAnio(cal, anio);
  const eras = tramosDeEras(cal).filter((t) => t.inicio != null);
  const tecleado = () => {
    if (!/^-?\d+$/.test(texto.trim())) return null;
    return tramo?.inicio != null && anio >= tramo.inicio ? tramo.inicio + Number(texto) - 1 : Number(texto);
  };

  const D = diasPorAnio(cal);
  const segmentos = segmentosOrdenados(cal);
  const inicio = anio * D;
  const fin = inicio + D - 1;

  const { franja, porMes, porDia } = useMemo(() => {
    const franja: Suceso[] = [];
    const porMes = new Map<number, Suceso[]>();
    const porDia = new Map<number, Suceso[]>();
    const add = <K,>(m: Map<K, Suceso[]>, k: K, s: Suceso) => (m.get(k) ?? m.set(k, []).get(k)!).push(s);

    for (const s of sucesos) {
      if (s.claveIni > fin || s.claveFin < inicio) continue;
      const sinMes = s.fecha.ini.segmentoId == null || (s.fecha.fin != null && s.fecha.fin.segmentoId == null);
      if (sinMes || anioDeClave(cal, s.claveIni) !== anioDeClave(cal, s.claveFin)) {
        franja.push(s);
        continue;
      }
      const conDia = s.fecha.ini.dia != null && (s.fecha.fin == null || s.fecha.fin.dia != null);
      if (conDia && s.claveFin - s.claveIni < MAX_DIAS_POR_SUCESO) {
        for (let k = Math.max(s.claveIni, inicio); k <= Math.min(s.claveFin, fin); k++) add(porDia, k, s);
        continue;
      }
      let desde = inicio;
      for (const seg of segmentos) {
        const hasta = desde + seg.dias - 1;
        if (s.claveIni <= hasta && s.claveFin >= desde) add(porMes, seg.id, s);
        desde += seg.dias;
      }
    }
    return { franja, porMes, porDia };
  }, [sucesos, cal, segmentos, inicio, fin]);

  // Lo que empieza o termina este año, en orden (lo que solo lo atraviesa queda en la franja).
  const delAnio = useMemo(
    () => sucesos.filter((s) => anioDeClave(cal, s.claveIni) === anio || anioDeClave(cal, s.claveFin) === anio),
    [sucesos, cal, anio],
  );

  // Todos los años en que algo empieza o termina, por era, para saltar sin teclear.
  const indice = useMemo(() => {
    const cuenta = new Map<number, number>();
    for (const s of sucesos) {
      const a = anioDeClave(cal, s.claveIni);
      const b = anioDeClave(cal, s.claveFin);
      cuenta.set(a, (cuenta.get(a) ?? 0) + 1);
      if (b !== a) cuenta.set(b, (cuenta.get(b) ?? 0) + 1);
    }
    const out: { id: number | null; nombre: string; anios: { anio: number; n: number }[] }[] = [];
    for (const [a, n] of [...cuenta].sort((x, y) => x[0] - y[0])) {
      const era = tramoDeAnio(cal, a)?.era ?? null;
      let g = out[out.length - 1];
      if (!g || g.id !== (era?.id ?? null)) {
        g = { id: era?.id ?? null, nombre: era?.nombre ?? "Sin era", anios: [] };
        out.push(g);
      }
      g.anios.push({ anio: a, n });
    }
    return out;
  }, [sucesos, cal]);

  // Primer día absoluto de cada segmento en este año.
  const inicios = segmentos.reduce<number[]>((acc, seg, i) => {
    acc.push(i === 0 ? inicio : acc[i - 1] + segmentos[i - 1].dias);
    return acc;
  }, []);

  const n = cal.diasSemana.length;
  const lecturaAnio = formatoAnio(cal, anio, modo);
  const delAnioTexto = formatoAnio(cal, anio, "eras").replace(/^Año/, "año");

  return (
    <div>
      {/* ── Vista y selector de año ─────────────────────────────── */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Vista" className="inline-flex rounded-full border border-border-base bg-surface/40 p-1">
          {VISTAS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={vista === v.id}
              onClick={() => cambiarVista(v.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition-colors",
                vista === v.id ? "bg-surface text-fg" : "text-fg-muted hover:text-fg",
              )}
            >
              <Icon name={v.icono} size={14} /> {v.etiqueta}
            </button>
          ))}
        </div>
        {vista === "anio" && (
        <>
        <div className="flex items-center gap-1 rounded-full border border-border-base bg-surface/50 p-1">
          <button type="button" onClick={() => ir(anio - 1)} aria-label="Año anterior" className="grid h-8 w-8 place-items-center rounded-full text-fg-secondary hover:bg-surface hover:text-fg">
            <Icon name="ChevronLeft" size={16} />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const a = tecleado();
              if (a != null) ir(a);
            }}
          >
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value.replace(/[^\d-]/g, ""))}
              onBlur={() => {
                const a = tecleado();
                if (a != null && a !== anio) ir(a);
              }}
              inputMode="numeric"
              aria-label="Año dentro de la era"
              className="w-20 bg-transparent text-center font-mono text-sm text-fg outline-none"
            />
          </form>
          <button type="button" onClick={() => ir(anio + 1)} aria-label="Año siguiente" className="grid h-8 w-8 place-items-center rounded-full text-fg-secondary hover:bg-surface hover:text-fg">
            <Icon name="ChevronRight" size={16} />
          </button>
        </div>
        {eras.length > 0 && (
          <select
            value={tramo?.era.id ?? ""}
            onChange={(e) => {
              const t = eras.find((x) => String(x.era.id) === e.target.value);
              if (t?.inicio != null) ir(t.inicio);
            }}
            aria-label="Era del año mostrado"
            className="rounded-full border border-border-base bg-surface/50 px-3 py-1.5 text-sm text-fg outline-none"
          >
            {eras.map((t) => (
              <option key={t.era.id} value={t.era.id}>
                {t.era.nombre}
              </option>
            ))}
          </select>
        )}
        <p className="font-display text-xl text-fg">{lecturaAnio}</p>
        <p className="text-xs text-fg-muted">{formatoAnio(cal, anio, modo === "eras" ? "relativo" : "eras")}</p>
        </>
        )}
      </div>

      {vista === "cronica" ? (
        <Cronica sucesos={sucesos} cal={cal} onAnio={ir} onSuceso={setSel} />
      ) : (
      <>
      {/* ── Años con sucesos, por era ───────────────────────────── */}
      {indice.length > 0 && (
        <details ref={indiceRef} open className="mb-6 rounded-2xl border border-border-base bg-surface/20 px-3 py-2">
          <summary className="cursor-pointer select-none py-1 text-xs uppercase tracking-wider text-fg-muted marker:text-fg-muted">
            Años con sucesos
          </summary>
          <div className="mt-2 space-y-2 pb-1">
            {indice.map((g) => (
              <div key={g.id ?? "sin-era"} className="flex flex-col gap-1.5 sm:flex-row sm:items-start">
                <span className="shrink-0 pt-0.5 text-xs text-fg-secondary sm:w-36">{g.nombre}</span>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {g.anios.map(({ anio: a, n: cuantos }) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => ir(a)}
                      title={`${formatoAnio(cal, a, modo)} · ${cuantos} ${cuantos === 1 ? "suceso" : "sucesos"}`}
                      aria-current={a === anio ? "true" : undefined}
                      className={cn(
                        "inline-flex items-baseline gap-1 rounded-full border px-2.5 py-0.5 font-mono transition-colors",
                        a === anio ? "border-accent text-accent" : "border-border-base text-fg-muted hover:border-border-glow hover:text-fg",
                      )}
                    >
                      {anioCorto(cal, a, modo)}
                      {cuantos > 1 && <span className="text-[10px] opacity-70">·{cuantos}</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      {/* ── Este año, en orden ──────────────────────────────────── */}
      <aside className="self-start rounded-2xl border border-border-base bg-deep/40 p-2 lg:sticky lg:top-48 lg:order-last lg:max-h-[calc(100vh-13rem)] lg:overflow-y-auto">
        <h2 className="px-2.5 pb-1 pt-1 text-xs uppercase tracking-wider text-fg-muted">Este año, en orden</h2>
        {delAnio.length === 0 ? (
          <p className="px-2.5 pb-2 text-xs italic text-fg-muted">Nada empieza ni termina este año.</p>
        ) : (
          <ol>
            {delAnio.map((s) => (
              <li key={s.clave}>
                <FilaSuceso s={s} onClick={() => setSel(s)} compacta fecha={fechaEnElAnio(cal, s.fecha, anio)} />
              </li>
            ))}
          </ol>
        )}
      </aside>

      <div className="min-w-0">
      {/* ── Todo el año ─────────────────────────────────────────── */}
      <section className="mb-6 rounded-2xl border border-border-glow/60 bg-deep/40 p-3">
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-xs uppercase tracking-wider text-fg-muted">Todo el año</h2>
          {onCrear && (
            <BotonCrear onClick={() => onCrear({ anio, segmentoId: null, dia: null }, `el ${delAnioTexto}`)} titulo="Evento en este año" />
          )}
        </div>
        {franja.length === 0 ? (
          <p className="text-xs italic text-fg-muted">Nada que abarque el año entero.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {franja.map((s) => (
              <ChipSuceso key={s.clave} s={s} onClick={() => setSel(s)} />
            ))}
          </div>
        )}
      </section>

      {segmentos.length === 0 && <p className="text-sm text-fg-muted">El calendario aún no tiene meses configurados.</p>}

      {/* ── Meses ───────────────────────────────────────────────── */}
      <div className="grid gap-4 md:grid-cols-2">
        {segmentos.map((seg, si) => {
          const primero = inicios[si];
          const vacio = n ? ((primero % n) + n) % n : 0;
          const delMes = porMes.get(seg.id) ?? [];
          return (
            <section
              key={seg.id}
              className={cn(
                "rounded-2xl border bg-surface/30 p-3",
                seg.tipo === "intercalar" ? "border-dashed border-border-glow/60" : "border-border-base",
              )}
            >
              <div className="mb-2 flex items-center gap-2">
                <h3 className="font-display text-base text-fg first-letter:uppercase">{seg.nombre.replace(/^(la|el|los|las)\s+/i, "")}</h3>
                {seg.tipo === "intercalar" && <span className="text-[10px] uppercase tracking-wider text-fg-muted">fuera de mes</span>}
                {onCrear && (
                  <BotonCrear
                    onClick={() => onCrear({ anio, segmentoId: seg.id, dia: null }, `${seg.nombre} del ${delAnioTexto}`)}
                    titulo="Evento en este mes, sin día"
                  />
                )}
              </div>
              {delMes.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {delMes.map((s) => (
                    <ChipSuceso key={s.clave} s={s} onClick={() => setSel(s)} />
                  ))}
                </div>
              )}
              <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${Math.max(1, n || 7)}, minmax(0, 1fr))` }}>
                {cal.diasSemana.map((d, i) => (
                  <span key={i} title={d} className="truncate pb-1 text-center text-[10px] uppercase text-fg-muted">
                    {d.slice(0, 2)}
                  </span>
                ))}
                {Array.from({ length: vacio }, (_, i) => (
                  <span key={`v${i}`} />
                ))}
                {Array.from({ length: seg.dias }, (_, i) => {
                  const clave = primero + i;
                  const delDia = porDia.get(clave) ?? [];
                  return (
                    <div
                      key={i}
                      className={cn(
                        "group relative min-h-12 rounded-md border p-0.5 text-[10px]",
                        delDia.length ? "border-border-glow/70 bg-deep/60" : "border-border-base/50",
                      )}
                    >
                      <span className="block px-0.5 text-fg-muted">{i + 1}</span>
                      {delDia.slice(0, 2).map((s) => (
                        <button
                          key={s.clave}
                          type="button"
                          onClick={() => setSel(s)}
                          title={s.titulo}
                          className="block w-full truncate rounded px-0.5 text-left leading-tight text-fg hover:bg-surface"
                          style={{ borderLeft: `2px solid ${colorDe(s)}` }}
                        >
                          {s.titulo}
                        </button>
                      ))}
                      {delDia.length > 2 && (
                        <button type="button" onClick={() => setSel(delDia[2])} className="px-0.5 text-fg-muted hover:text-fg">
                          +{delDia.length - 2}
                        </button>
                      )}
                      {onCrear && (
                        <button
                          type="button"
                          onClick={() => onCrear({ anio, segmentoId: seg.id, dia: i + 1 }, `el ${i + 1} de ${seg.nombre} del ${delAnioTexto}`)}
                          aria-label={`Crear evento el ${i + 1} de ${seg.nombre}`}
                          className="absolute right-0.5 top-0.5 hidden h-4 w-4 place-items-center rounded bg-primary text-void group-hover:grid"
                        >
                          <Icon name="Plus" size={10} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      </div>
      </div>
      </>
      )}

      <AnimatePresence>{sel && <DetallePanel ev={sel} onClose={() => setSel(null)} />}</AnimatePresence>
    </div>
  );
}

function ChipSuceso({ s, onClick }: { s: Suceso; onClick: () => void }) {
  const color = colorDe(s);
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-0.5 text-xs text-fg hover:bg-surface"
      style={{ borderColor: `${color}88` }}
      title={s.titulo}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{s.titulo}</span>
    </button>
  );
}

function BotonCrear({ onClick, titulo }: { onClick: () => void; titulo: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titulo}
      aria-label={titulo}
      className="ml-auto grid h-6 w-6 place-items-center rounded-full border border-border-base text-fg-muted hover:border-border-glow hover:text-fg"
    >
      <Icon name="Plus" size={12} />
    </button>
  );
}
