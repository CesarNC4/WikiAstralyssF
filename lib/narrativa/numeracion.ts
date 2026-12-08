/**
 * Numeración automática de capítulos y actos (spec del taller §3 y §4).
 * Pura y sin dependencias: la usan el servidor y la migración, que Node ejecuta
 * como .ts directamente.
 *
 * - Los capítulos se numeran por su posición **dentro de su libro**, y el
 *   contador se reinicia en cada libro.
 * - Los tipos marcados como "no numerados" en el catálogo `capitulo_tipo`
 *   (Prólogo, Interludio…) no consumen número: se rotulan con el nombre de su
 *   tipo y, si ese tipo se repite en el libro, con un ordinal romano
 *   ("Interludio I", "Interludio II").
 * - Los actos se numeran en romanos por su posición dentro del capítulo.
 */

export interface CapituloNumerable {
  id: number;
  libro: string | null;
  tipo: string | null;
  orden: number;
}

const ROMANOS: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

export function romano(n: number): string {
  if (!Number.isInteger(n) || n < 1) return String(n);
  let resto = n;
  let out = "";
  for (const [valor, letras] of ROMANOS) {
    while (resto >= valor) {
      out += letras;
      resto -= valor;
    }
  }
  return out;
}

/** Rótulo de un acto por su posición (0, 1, 2…): "Acto I", "Acto II"… */
export function etiquetaActo(posicion: number): string {
  return `Acto ${romano(posicion + 1)}`;
}

/**
 * Quita el número que antes se escribía a mano dentro del nombre del acto:
 * "Acto I: Despertar de Aqua" → "Despertar de Aqua". Si el nombre es solo el
 * número ("Acto II"), lo deja tal cual para no dejar un acto sin nombre.
 */
export function quitarPrefijoActo(nombre: string): string {
  const limpio = nombre.replace(/^\s*acto\s+(?:[ivxlcdm]+|\d+)\s*[:.\-–—]\s*/i, "").trim();
  return limpio || nombre.trim();
}

/**
 * El rótulo de cada capítulo ("Capítulo 3", "Prólogo", "Interludio II").
 * `noNumerados` son los valores de `capitulo_tipo` que no consumen número.
 */
export function numerarCapitulos(caps: CapituloNumerable[], noNumerados: Set<string>): Map<number, string> {
  const porLibro = new Map<string, CapituloNumerable[]>();
  for (const c of caps) {
    const k = c.libro ?? "";
    if (!porLibro.has(k)) porLibro.set(k, []);
    porLibro.get(k)!.push(c);
  }

  const out = new Map<number, string>();
  for (const lista of porLibro.values()) {
    lista.sort((a, b) => a.orden - b.orden || a.id - b.id);
    // Cuántos hay de cada tipo sin número, para saber si hace falta el ordinal.
    const total = new Map<string, number>();
    for (const c of lista) if (c.tipo && noNumerados.has(c.tipo)) total.set(c.tipo, (total.get(c.tipo) ?? 0) + 1);

    let n = 0;
    const visto = new Map<string, number>();
    for (const c of lista) {
      if (c.tipo && noNumerados.has(c.tipo)) {
        const i = (visto.get(c.tipo) ?? 0) + 1;
        visto.set(c.tipo, i);
        out.set(c.id, total.get(c.tipo)! > 1 ? `${c.tipo} ${romano(i)}` : c.tipo);
      } else {
        out.set(c.id, `Capítulo ${++n}`);
      }
    }
  }
  return out;
}

/** El tipo de los actos que son un interludio: se cuentan con los capítulos de ese tipo. */
export const TIPO_INTERLUDIO = "Interludio";

export interface ActoNumerable {
  id: number;
  capituloId: number | null;
  numeroOrden: number | null;
  interludio: boolean;
}

/**
 * Rótulos de capítulos y actos a la vez. Un interludio puede ser un capítulo
 * (entre dos capítulos) o un acto (dentro de uno): los dos se numeran juntos,
 * en orden de lectura dentro del libro ("Interludio I" el capítulo, "Interludio
 * II" el acto del capítulo siguiente). El acto interludio no gasta número de
 * acto: "Acto I, Acto II, Interludio II, Acto III".
 */
export function numerarNarrativa(
  caps: CapituloNumerable[],
  actos: ActoNumerable[],
  noNumerados: Set<string>,
): { capitulos: Map<number, string>; actos: Map<number, string> } {
  const actosDe = new Map<number, ActoNumerable[]>();
  for (const a of actos) {
    if (a.capituloId == null) continue;
    if (!actosDe.has(a.capituloId)) actosDe.set(a.capituloId, []);
    actosDe.get(a.capituloId)!.push(a);
  }
  for (const lista of actosDe.values()) lista.sort((a, b) => (a.numeroOrden ?? 0) - (b.numeroOrden ?? 0) || a.id - b.id);

  const porLibro = new Map<string, CapituloNumerable[]>();
  for (const c of caps) {
    const k = c.libro ?? "";
    if (!porLibro.has(k)) porLibro.set(k, []);
    porLibro.get(k)!.push(c);
  }

  const outCaps = new Map<number, string>();
  const outActos = new Map<number, string>();
  for (const lista of porLibro.values()) {
    lista.sort((a, b) => a.orden - b.orden || a.id - b.id);
    // La secuencia de lectura del libro: cada capítulo y, tras él, sus actos interludio.
    const sinNumero: { tipo: string; capitulo?: number; acto?: number }[] = [];
    let n = 0;
    for (const c of lista) {
      if (c.tipo && noNumerados.has(c.tipo)) sinNumero.push({ tipo: c.tipo, capitulo: c.id });
      else outCaps.set(c.id, `Capítulo ${++n}`);
      let numerados = 0;
      for (const a of actosDe.get(c.id) ?? []) {
        if (a.interludio) sinNumero.push({ tipo: TIPO_INTERLUDIO, acto: a.id });
        else outActos.set(a.id, etiquetaActo(numerados++));
      }
    }
    // Ordinal solo si el tipo se repite en el libro.
    const total = new Map<string, number>();
    for (const x of sinNumero) total.set(x.tipo, (total.get(x.tipo) ?? 0) + 1);
    const visto = new Map<string, number>();
    for (const x of sinNumero) {
      const i = (visto.get(x.tipo) ?? 0) + 1;
      visto.set(x.tipo, i);
      const rotulo = total.get(x.tipo)! > 1 ? `${x.tipo} ${romano(i)}` : x.tipo;
      if (x.capitulo != null) outCaps.set(x.capitulo, rotulo);
      else outActos.set(x.acto!, rotulo);
    }
  }
  // Los actos sin capítulo se numeran solos.
  const sueltos = actos.filter((a) => a.capituloId == null || !caps.some((c) => c.id === a.capituloId));
  for (const a of sueltos) if (!outActos.has(a.id)) outActos.set(a.id, a.interludio ? TIPO_INTERLUDIO : etiquetaActo(0));
  return { capitulos: outCaps, actos: outActos };
}
