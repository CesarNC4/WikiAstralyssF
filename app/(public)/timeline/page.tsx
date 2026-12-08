import type { Metadata } from "next";
import { CalendarioPublico } from "@/components/cronologia/CalendarioPublico";
import { getSucesos } from "@/lib/queries/cronologia";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Cronología",
  description:
    "El calendario de Astralys: eventos, nacimientos, fundaciones, capítulos y actos, año por año o en una crónica de todas las eras.",
};

export default async function TimelinePage() {
  const datos = await getSucesos({ publico: true }).catch((e) => {
    console.error("[timeline]", e);
    return null;
  });
  if (!datos || datos.sucesos.length === 0) return <p className="text-fg-muted">No hay sucesos en la cronología.</p>;
  return <CalendarioPublico sucesos={datos.sucesos} cal={datos.cal} />;
}
