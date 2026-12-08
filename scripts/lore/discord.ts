/**
 * Lee los canales de Discord del autor con el bot de la wiki y los deja en
 * `lore/discord/` (fuera de git). Solo lectura: nunca escribe en Discord.
 *
 *   pnpm --silent discord traer     baja los mensajes en bruto (solo lo nuevo si ya hay)
 *   pnpm --silent discord ordenar   los escribe en markdown, por capítulo y acto
 *   pnpm --silent discord canales   lista categorías y canales del servidor
 *
 * Qué canales se traen lo dice `lore/discord/canales.json`, y quién es cada
 * usuario, `lore/discord/jugadores.json`: el código no nombra nada del lore.
 *
 * Los canales «índice» (títulos de capítulo y acto con el enlace al mensaje
 * donde empieza cada acto) sirven para cortar los narrativos: cada mensaje va
 * al último acto que empezó antes que él en su canal.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RAIZ = "lore/discord";
const CRUDO = join(RAIZ, "crudo");
const API = "https://discord.com/api/v10";
const TOKEN = process.env.DISCORD_BOT_TOKEN;
const SERVIDOR = process.env.DISCORD_SERVIDOR_ID;

// ── Tipos ────────────────────────────────────────────────────────────────────

interface CanalApi {
  id: string;
  name: string;
  type: number;
  parent_id?: string | null;
  position?: number;
}

interface MensajeApi {
  id: string;
  timestamp: string;
  edited_timestamp?: string | null;
  content: string;
  author: { id: string; username: string; global_name?: string | null };
  attachments?: { filename: string; content_type?: string }[];
  embeds?: { type?: string; url?: string; title?: string; description?: string }[];
  sticker_items?: { name: string }[];
  message_reference?: { message_id?: string; channel_id?: string };
  type: number;
}

/** Lo que se guarda de cada mensaje: lo justo para leerlo. */
interface Mensaje {
  id: string;
  fecha: string;
  editado: boolean;
  autor: string;
  texto: string;
  adjuntos: string[];
  embeds: string[];
  responde: string | null;
}

interface Crudo {
  canal: { id: string; nombre: string; categoria: string; grupo: Grupo; hiloDe: string | null };
  traido: string;
  mensajes: Mensaje[];
}

type Grupo = "narrativos" | "indices" | "worldbuilding";

interface Config {
  narrativos: string[];
  indices: string[];
  worldbuilding: { excepto: string[] };
}

// ── API ──────────────────────────────────────────────────────────────────────

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET a la API de Discord, respetando sus límites de ritmo. */
async function api<T>(ruta: string): Promise<T> {
  for (let intento = 0; intento < 8; intento++) {
    const r = await fetch(`${API}${ruta}`, { headers: { Authorization: `Bot ${TOKEN}` } });
    if (r.status === 429) {
      const cuerpo = (await r.json().catch(() => ({}))) as { retry_after?: number };
      await espera(Math.ceil((cuerpo.retry_after ?? 1) * 1000) + 100);
      continue;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status} en ${ruta.replace(/\d{15,}/g, "…")}: ${(await r.text()).slice(0, 200)}`);
    // Si el cubo se vacía, esperar a que se rellene antes de la siguiente.
    if (r.headers.get("x-ratelimit-remaining") === "0") {
      await espera(Number(r.headers.get("x-ratelimit-reset-after") ?? "1") * 1000 + 50);
    }
    return (await r.json()) as T;
  }
  throw new Error(`Demasiados reintentos en ${ruta}`);
}

function aMensaje(m: MensajeApi): Mensaje {
  return {
    id: m.id,
    fecha: m.timestamp,
    editado: !!m.edited_timestamp,
    autor: m.author.username,
    texto: m.content,
    adjuntos: (m.attachments ?? []).map((a) => a.filename),
    embeds: (m.embeds ?? [])
      .map((e) => (e.type === "gifv" ? "gif" : [e.title, e.description].filter(Boolean).join(" — ") || e.url || ""))
      .filter(Boolean),
    responde: m.type === 19 ? (m.message_reference?.message_id ?? null) : null,
  };
}

/** Todos los mensajes de un canal posteriores a `desde`, del más antiguo al más nuevo. */
async function mensajesDe(canalId: string, desde: string | null): Promise<Mensaje[]> {
  const out: MensajeApi[] = [];
  if (desde) {
    // Hacia delante con `after`: Discord devuelve los 100 siguientes, del más nuevo al más antiguo.
    let tras = desde;
    for (;;) {
      const lote = await api<MensajeApi[]>(`/channels/${canalId}/messages?limit=100&after=${tras}`);
      if (lote.length === 0) break;
      lote.sort((a, b) => cmpId(a.id, b.id));
      out.push(...lote);
      tras = lote[lote.length - 1].id;
      if (lote.length < 100) break;
    }
  } else {
    let antes: string | null = null;
    for (;;) {
      const lote: MensajeApi[] = await api<MensajeApi[]>(`/channels/${canalId}/messages?limit=100${antes ? `&before=${antes}` : ""}`);
      if (lote.length === 0) break;
      out.push(...lote);
      antes = lote[lote.length - 1].id;
      if (lote.length < 100) break;
    }
    out.sort((a, b) => cmpId(a.id, b.id));
  }
  // Fuera los avisos del sistema (fijados, entradas al servidor…): solo mensajes y respuestas.
  return out.filter((m) => m.type === 0 || m.type === 19).map(aMensaje);
}

/** Los ids de Discord crecen con el tiempo: compararlos es ordenar por fecha. */
const cmpId = (a: string, b: string) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);

// ── Selección de canales ─────────────────────────────────────────────────────

function leerJson<T>(ruta: string): T {
  return JSON.parse(readFileSync(ruta, "utf8")) as T;
}

async function canalesDelServidor() {
  const todos = await api<CanalApi[]>(`/guilds/${SERVIDOR}/channels`);
  const categorias = new Map(todos.filter((c) => c.type === 4).map((c) => [c.id, c.name]));
  // Texto (0) y anuncios (5); los foros (15) no se leen como canal.
  return todos
    .filter((c) => c.type === 0 || c.type === 5)
    .map((c) => ({ id: c.id, nombre: c.name, categoria: c.parent_id ? (categorias.get(c.parent_id) ?? "") : "", posicion: c.position ?? 0 }));
}

function grupoDe(c: { nombre: string; categoria: string }, cfg: Config): Grupo | null {
  const casa = (patron: string) => {
    const i = patron.lastIndexOf("/");
    const cat = patron.slice(0, i);
    const nom = patron.slice(i + 1);
    return cat === c.categoria && (nom === "*" || nom === c.nombre);
  };
  if (cfg.narrativos.some(casa)) return "narrativos";
  if (cfg.indices.some(casa)) return "indices";
  if (!cfg.worldbuilding.excepto.includes(c.categoria)) return "worldbuilding";
  return null;
}

const archivoCrudo = (id: string) => join(CRUDO, `${id}.json`);

// ── traer ────────────────────────────────────────────────────────────────────

async function traer() {
  const cfg = leerJson<Config>(join(RAIZ, "canales.json"));
  mkdirSync(CRUDO, { recursive: true });
  const canales = (await canalesDelServidor())
    .map((c) => ({ ...c, grupo: grupoDe(c, cfg) }))
    .filter((c): c is typeof c & { grupo: Grupo } => c.grupo != null);

  // Los hilos de los canales narrativos también son historia.
  const hilos: { id: string; nombre: string; categoria: string; grupo: Grupo; hiloDe: string }[] = [];
  for (const c of canales.filter((x) => x.grupo === "narrativos")) {
    const archivados = await api<{ threads: CanalApi[] }>(`/channels/${c.id}/threads/archived/public?limit=100`).catch(() => ({ threads: [] }));
    for (const h of archivados.threads) hilos.push({ id: h.id, nombre: h.name, categoria: c.categoria, grupo: "narrativos", hiloDe: c.nombre });
  }
  const activos = await api<{ threads: CanalApi[] }>(`/guilds/${SERVIDOR}/threads/active`);
  for (const h of activos.threads) {
    const padre = canales.find((c) => c.id === h.parent_id && c.grupo === "narrativos");
    if (padre && !hilos.some((x) => x.id === h.id)) hilos.push({ id: h.id, nombre: h.name, categoria: padre.categoria, grupo: "narrativos", hiloDe: padre.nombre });
  }

  const lista = [...canales.map((c) => ({ ...c, hiloDe: null as string | null })), ...hilos];
  let total = 0;
  for (const c of lista) {
    const ruta = archivoCrudo(c.id);
    const previo = existsSync(ruta) ? leerJson<Crudo>(ruta) : null;
    const ultimo = previo?.mensajes.at(-1)?.id ?? null;
    let nuevos: Mensaje[];
    try {
      nuevos = await mensajesDe(c.id, ultimo);
    } catch (e) {
      console.log(`  ✗ ${c.categoria}/${c.nombre}: ${(e as Error).message}`);
      continue;
    }
    const mensajes = [...(previo?.mensajes ?? []), ...nuevos];
    const crudo: Crudo = {
      canal: { id: c.id, nombre: c.nombre, categoria: c.categoria, grupo: c.grupo, hiloDe: c.hiloDe },
      traido: new Date().toISOString(),
      mensajes,
    };
    writeFileSync(ruta, JSON.stringify(crudo));
    total += nuevos.length;
    const donde = c.hiloDe ? `${c.categoria}/${c.hiloDe} › hilo «${c.nombre}»` : `${c.categoria}/${c.nombre}`;
    console.log(`  ${c.grupo.padEnd(13)} ${donde}: ${mensajes.length} mensajes${previo ? ` (+${nuevos.length})` : ""}`);
  }
  console.log(`\n${lista.length} canales; ${total} mensajes nuevos. En ${CRUDO}/. Siguiente: pnpm --silent discord ordenar`);
}

// ── ordenar ──────────────────────────────────────────────────────────────────

interface Inicio {
  canalId: string;
  mensajeId: string;
  /** El capítulo (o la historia) del índice: "CAPITULO 1: Abre los ojos…". */
  capitulo: string;
  acto: string;
  indice: string;
}

/** Texto de Discord a texto llano para un título: sin markdown, enlaces ni marcas de hecho. */
function llano(s: string): string {
  return s
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^#+\s*/gm, "")
    .replace(/✅/g, "")
    .replace(/~~|[*_`|]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[\s:·—-]+$/, "")
    .trim();
}

/**
 * Lee un canal índice. Hay tres formas de escribirlo y las tres valen:
 *
 * - Un encabezado (#) sin enlace abre un capítulo; varios seguidos y la línea
 *   suelta que los siga (el subtítulo) forman su título.
 * - «Acto I: título <enlace>»: un acto que empieza en ese mensaje.
 * - Un encabezado con enlace («# INTERLUDIO I <enlace>») es una pieza suelta
 *   entre actos: no cambia el capítulo en curso.
 * - Actos listados sin enlace y luego un enlace solo: el enlace marca el
 *   comienzo del capítulo entero (los actos van marcados dentro del texto).
 * - «2.» y en la misma línea o en la siguiente el enlace y «~65 días»: parte 2.
 */
function iniciosDe(indice: Crudo): Inicio[] {
  const out: Inicio[] = [];
  let capitulo = "";
  let enEncabezado = false;
  let actosSinEnlace = 0;
  let numeroPendiente: string | null = null;
  const enlace = /https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/\d+\/(\d+)\/(\d+)/g;
  const empuja = (t: string, cap: string, acto: string) => {
    for (const [, canalId, mensajeId] of t.matchAll(enlace)) out.push({ canalId, mensajeId, capitulo: cap || "(sin capítulo)", acto, indice: indice.canal.nombre });
  };
  for (const m of indice.mensajes) {
    for (const linea of m.texto.split("\n")) {
      const t = linea.trim();
      if (!t) continue;
      const tieneEnlace = new RegExp(enlace.source).test(t);
      const esEncabezado = /^#{1,3}\s/.test(t);

      if (esEncabezado && tieneEnlace) {
        empuja(t, llano(t), "completo");
        enEncabezado = false;
        continue;
      }
      if (esEncabezado) {
        capitulo = enEncabezado ? `${capitulo} — ${llano(t)}` : llano(t);
        enEncabezado = true;
        actosSinEnlace = 0;
        numeroPendiente = null;
        continue;
      }
      const texto = llano(t);
      const numero = /^(\d+)\.\s*(.*)$/.exec(texto);
      if (!tieneEnlace) {
        if (numero && !numero[2]) numeroPendiente = numero[1];
        else if (/^acto\b/i.test(texto)) actosSinEnlace++;
        else if (enEncabezado) capitulo = `${capitulo} — ${texto}`;
        enEncabezado = false;
        continue;
      }
      enEncabezado = false;
      let acto: string;
      if (numero) acto = `Parte ${numero[1]}${numero[2] ? ` (${numero[2]})` : ""}`;
      else if (numeroPendiente) acto = `Parte ${numeroPendiente}${texto ? ` (${texto})` : ""}`;
      else if (texto) acto = texto;
      else acto = actosSinEnlace > 0 ? "capítulo completo" : "(sin título)";
      empuja(t, capitulo, acto);
      numeroPendiente = null;
    }
  }
  return out;
}

/** Nombre de archivo seguro y legible. */
function slug(s: string, max = 60): string {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max)
      .replace(/-+$/, "") || "sin-titulo"
  );
}

const fechaCorta = (iso: string) => iso.slice(0, 16).replace("T", " ");

function ordenar() {
  const jugadores = existsSync(join(RAIZ, "jugadores.json")) ? leerJson<Record<string, string>>(join(RAIZ, "jugadores.json")) : {};
  const crudos = existsSync(CRUDO)
    ? readdirSync(CRUDO)
        .filter((f) => f.endsWith(".json"))
        .map((f) => leerJson<Crudo>(join(CRUDO, f)))
    : [];
  if (crudos.length === 0) throw new Error("No hay nada en lore/discord/crudo/: primero `pnpm --silent discord traer`.");
  const porId = new Map(crudos.map((c) => [c.canal.id, c]));
  const nombreCanal = (id: string) => porId.get(id)?.canal.nombre ?? id;

  // Lo ordenado se rehace entero cada vez; lo crudo y la configuración no se tocan.
  for (const d of ["narrativos", "indices", "worldbuilding"]) rmSync(join(RAIZ, d), { recursive: true, force: true });

  const inicios = crudos.filter((c) => c.canal.grupo === "indices").flatMap(iniciosDe);

  const autorDe = (u: string) => (jugadores[u] ? `${u} (${jugadores[u]})` : u);
  const bloque = (m: Mensaje, ids: Map<string, Mensaje>) => {
    const cab = `**${autorDe(m.autor)}** · ${fechaCorta(m.fecha)}${m.editado ? " · editado" : ""}`;
    const resp = m.responde ? ids.get(m.responde) : null;
    const extra = [
      resp ? `> ↪ responde a ${resp.autor}: «${llano(resp.texto).slice(0, 80)}${llano(resp.texto).length > 80 ? "…" : ""}»` : "",
      m.texto ? limpiarMenciones(m.texto, nombreCanal) : "",
      ...m.adjuntos.map((a) => `[imagen: ${a}]`),
      ...m.embeds.map((e) => (e === "gif" ? "[gif]" : `[enlace: ${e}]`)),
    ].filter(Boolean);
    return `${cab}\n\n${extra.join("\n\n")}\n`;
  };

  const resumen: string[] = [];
  const escribir = (ruta: string, titulo: string, msgs: Mensaje[], ids: Map<string, Mensaje>, nota = "") => {
    mkdirSync(join(ruta, ".."), { recursive: true });
    const rango = msgs.length ? `${msgs[0].fecha.slice(0, 10)} a ${msgs[msgs.length - 1].fecha.slice(0, 10)}` : "vacío";
    const cuerpo = msgs.map((m) => bloque(m, ids)).join("\n---\n\n");
    writeFileSync(ruta, `# ${titulo}\n\n> ${msgs.length} mensajes · ${rango}${nota ? ` · ${nota}` : ""}\n\n${cuerpo}`);
    resumen.push(`- [${titulo}](${ruta.slice(RAIZ.length + 1).replace(/\\/g, "/")}) — ${msgs.length} mensajes · ${rango}`);
  };

  for (const c of crudos.sort((a, b) => a.canal.grupo.localeCompare(b.canal.grupo) || a.canal.categoria.localeCompare(b.canal.categoria) || a.canal.nombre.localeCompare(b.canal.nombre))) {
    const ids = new Map(c.mensajes.map((m) => [m.id, m]));
    const base = c.canal.hiloDe ? `${slug(c.canal.hiloDe)}--hilo-${slug(c.canal.nombre, 40)}` : slug(c.canal.nombre);
    const titulo = c.canal.hiloDe ? `#${c.canal.hiloDe} › ${c.canal.nombre}` : `#${c.canal.nombre}`;

    if (c.canal.grupo === "worldbuilding") {
      escribir(join(RAIZ, "worldbuilding", slug(c.canal.categoria || "sin-categoria"), `${base}.md`), `${titulo} (${c.canal.categoria})`, c.mensajes, ids);
      continue;
    }
    if (c.canal.grupo === "indices") {
      escribir(join(RAIZ, "indices", `${base}.md`), titulo, c.mensajes, ids);
      continue;
    }

    // Narrativo: cortar por los inicios de acto que apuntan a este canal.
    const propios = inicios.filter((i) => i.canalId === c.canal.id).sort((a, b) => cmpId(a.mensajeId, b.mensajeId));
    const carpeta = join(RAIZ, "narrativos", base);
    if (propios.length === 0) {
      escribir(join(carpeta, "todo.md"), titulo, c.mensajes, ids, "sin índice");
      continue;
    }
    const tramos = new Map<number, Mensaje[]>();
    for (const m of c.mensajes) {
      let k = -1;
      for (let i = 0; i < propios.length && cmpId(propios[i].mensajeId, m.id) <= 0; i++) k = i;
      (tramos.get(k) ?? tramos.set(k, []).get(k)!).push(m);
    }
    // Numerar capítulos en el orden en que empiezan.
    const capitulos: string[] = [];
    for (const p of propios) if (!capitulos.includes(p.capitulo)) capitulos.push(p.capitulo);
    const antes = tramos.get(-1);
    if (antes?.length) escribir(join(carpeta, "00-antes-del-indice.md"), `${titulo} · antes del primer acto del índice`, antes, ids);
    propios.forEach((p, i) => {
      const msgs = tramos.get(i) ?? [];
      const nc = String(capitulos.indexOf(p.capitulo) + 1).padStart(2, "0");
      const na = String(propios.filter((x, j) => j <= i && x.capitulo === p.capitulo).length).padStart(2, "0");
      escribir(
        join(carpeta, `${nc}-${slug(p.capitulo, 50)}`, `${na}-${slug(p.acto, 50)}.md`),
        `${p.capitulo} · ${p.acto}`,
        msgs,
        ids,
        `índice: #${p.indice}`,
      );
    });
    const faltan = inicios.filter((i) => i.canalId === c.canal.id && !ids.has(i.mensajeId)).length;
    if (faltan) console.log(`  aviso: ${faltan} enlaces del índice a #${c.canal.nombre} apuntan a mensajes que ya no están`);
  }

  // Enlaces del índice a canales que no se han traído.
  const fuera = new Map<string, number>();
  for (const i of inicios) if (!porId.has(i.canalId)) fuera.set(i.canalId, (fuera.get(i.canalId) ?? 0) + 1);
  for (const [id, n] of fuera) console.log(`  aviso: ${n} actos del índice apuntan a un canal no traído (${id})`);

  writeFileSync(
    join(RAIZ, "indice.md"),
    `# Discord, ordenado\n\n> Generado por \`pnpm --silent discord ordenar\` el ${new Date().toISOString().slice(0, 10)}. No editar a mano: se rehace.\n\n${resumen.join("\n")}\n`,
  );
  console.log(`${resumen.length} archivos. Índice en ${RAIZ}/indice.md`);
}

/** Menciones de Discord a texto: <#id> → #canal, <:emoji:id> → :emoji:, <@id> → @usuario. */
function limpiarMenciones(s: string, nombreCanal: (id: string) => string): string {
  return s
    .replace(/<#(\d+)>/g, (_, id: string) => `#${nombreCanal(id)}`)
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<@!?(\d+)>/g, "@usuario")
    .replace(/<@&(\d+)>/g, "@rol");
}

// ── canales ──────────────────────────────────────────────────────────────────

async function listar() {
  const cs = await canalesDelServidor();
  const porCat = new Map<string, string[]>();
  for (const c of cs.sort((a, b) => a.posicion - b.posicion)) (porCat.get(c.categoria) ?? porCat.set(c.categoria, []).get(c.categoria)!).push(c.nombre);
  for (const [cat, l] of porCat) console.log(`[${cat || "sin categoría"}] ${l.join(", ")}`);
}

// ── main ─────────────────────────────────────────────────────────────────────

const orden = process.argv[2];
if (orden !== "ordenar" && (!TOKEN || !SERVIDOR)) throw new Error("Faltan DISCORD_BOT_TOKEN o DISCORD_SERVIDOR_ID en .env.local");
if (orden === "traer") await traer();
else if (orden === "ordenar") ordenar();
else if (orden === "canales") await listar();
else console.log("Órdenes: traer · ordenar · canales");
