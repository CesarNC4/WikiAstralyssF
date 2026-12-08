"use client";

import type { Suceso } from "@/lib/cronologia";
import type { Calendario } from "@/lib/fechas";
import { CalendarioAnual } from "./CalendarioAnual";
import { BarraFiltros, useFiltros } from "./Filtros";

/** La cronología pública: el calendario (por año o en crónica) con sus filtros. */
export function CalendarioPublico({ sucesos, cal }: { sucesos: Suceso[]; cal: Calendario }) {
  const { f, setF, filtrados, ocultos } = useFiltros(sucesos);
  return (
    <div>
      <BarraFiltros sucesos={sucesos} f={f} setF={setF} mostrados={filtrados.length} ocultos={ocultos} />
      <CalendarioAnual sucesos={filtrados} cal={cal} />
    </div>
  );
}
