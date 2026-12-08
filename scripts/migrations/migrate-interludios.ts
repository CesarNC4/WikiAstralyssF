/**
 * Interludios y side stories en el taller (docs/taller-del-autor.md), aditiva:
 *
 *  1. `actos.interludio` (boolean, por defecto no) y `actos.rotulo` (el rótulo
 *     calculado, "Acto II" o "Interludio II", como `capitulos.numero`).
 *  2. El tipo de capítulo «Side story» en `capitulo_tipo`, sin número.
 *  3. `search_index_acto` toma el rótulo guardado (antes contaba la posición).
 *  4. Rotula todos los capítulos y actos con la numeración conjunta: un
 *     interludio puede ser un capítulo o un acto, y se numeran juntos.
 *
 * No cambia ningún dato del lore: ningún acto pasa a ser interludio solo.
 * Va ANTES del despliegue: el código nuevo lee las dos columnas.
 *
 * Uso:
 *     node --env-file=.env.local scripts/migrations/migrate-interludios.ts            (ENSAYO)
 *     node --env-file=.env.local scripts/migrations/migrate-interludios.ts --aplicar
 *
 * Idempotente.
 */
import postgres from "postgres";
import { numerarNarrativa } from "../../lib/narrativa/numeracion.ts";

const APLICAR = process.argv.includes("--aplicar");

const url = process.env.DATABASE_URL ?? "";
if (!url) {
  console.error("❌ DATABASE_URL no definida.");
  process.exit(1);
}
const sql = postgres(url, { prepare: false, connect_timeout: 20, idle_timeout: 20, max: 3, onnotice: () => {} });

type Tx = postgres.TransactionSql;

async function columnas(tx: Tx) {
  await tx.unsafe(`alter table actos add column if not exists interludio boolean not null default false`);
  await tx.unsafe(`alter table actos add column if not exists rotulo varchar`);
  console.log("✅ 1/4 actos.interludio y actos.rotulo.");
}

async function sideStory(tx: Tx) {
  const [ya] = await tx<{ id: number }[]>`select id from catalogos where campo = 'capitulo_tipo' and valor = 'Side story'`;
  if (ya) {
    await tx`update catalogos set meta = coalesce(meta, '{}'::jsonb) || '{"numerado": false}'::jsonb where id = ${ya.id}`;
    console.log("✅ 2/4 «Side story» ya estaba (sin número).");
    return;
  }
  // Justo detrás de Interludio.
  const [inter] = await tx<{ orden: number }[]>`select orden from catalogos where campo = 'capitulo_tipo' and valor = 'Interludio'`;
  const orden = (inter?.orden ?? 0) + 1;
  await tx`update catalogos set orden = orden + 1 where campo = 'capitulo_tipo' and orden >= ${orden}`;
  await tx`insert into catalogos (campo, valor, orden, meta) values ('capitulo_tipo', 'Side story', ${orden}, '{"numerado": false}'::jsonb)`;
  console.log(`✅ 2/4 Tipo de capítulo «Side story» (sin número), en la posición ${orden}.`);
}

async function buscador(tx: Tx) {
  // Igual que la versión en la base (con lo oculto fuera), salvo el rótulo.
  await tx.unsafe(`
    create or replace function public.search_index_acto(p_id integer) returns void
    language plpgsql
    set search_path to 'public', 'pg_catalog'
    as $$
    declare
      a record;
      c record;
      pos integer;
      _sub text;
      _resumen text;
      _estado estado_publicacion;
    begin
      select * into a from actos where id = p_id;
      if not found or a.eliminado_en is not null or a.capitulo_id is null then
        delete from search_index where entidad_tipo = 'actos' and entidad_id = p_id::text;
        return;
      end if;
      select * into c from capitulos where id = a.capitulo_id;
      if not found or c.eliminado_en is not null then
        delete from search_index where entidad_tipo = 'actos' and entidad_id = p_id::text;
        return;
      end if;

      -- El rótulo lo escribe la app (lib/narrativa/numeracion.ts); si aún no lo
      -- tiene, la posición: actos vivos del capítulo por orden y, a igualdad, por id.
      if a.rotulo is null then
        select count(*) into pos from actos x
         where x.capitulo_id = a.capitulo_id and x.eliminado_en is null
           and (coalesce(x.numero_orden, 0) < coalesce(a.numero_orden, 0)
                or (coalesce(x.numero_orden, 0) = coalesce(a.numero_orden, 0) and x.id < a.id));
      end if;

      _sub := coalesce(a.rotulo, 'Acto ' || to_char(pos + 1, 'FMRN')) || ' · ' || c.numero || ' — ' || c.titulo;
      -- Una descripción oculta no entra en el índice; los trozos ocultos, tampoco.
      if exists (select 1 from campo_visibilidad cv
                  where cv.entidad_tipo = 'actos' and cv.entidad_id = p_id
                    and cv.campo = 'descripcion' and cv.visible = false) then
        _resumen := '';
      else
        _resumen := left(censurar_oculto(coalesce(a.descripcion, '')), 200);
      end if;
      _estado := case when a.estado_publicacion = 'publicado' and c.estado_publicacion = 'publicado'
                      then 'publicado' else 'borrador' end;

      insert into search_index
        (entidad_tipo, entidad_id, titulo, subtitulo, resumen, imagen_url, url, estado_publicacion, documento)
      values ('actos', p_id::text, a.nombre, _sub, _resumen, null,
              '/capitulos/' || c.id || '/actos/' || p_id, _estado,
              setweight(to_tsvector('spanish', coalesce(a.nombre, '')), 'A') ||
              setweight(to_tsvector('spanish', coalesce(_sub, '')), 'B') ||
              setweight(to_tsvector('spanish', coalesce(_resumen, '')), 'C'))
      on conflict (entidad_tipo, entidad_id) do update set
        titulo = excluded.titulo, subtitulo = excluded.subtitulo, resumen = excluded.resumen,
        imagen_url = excluded.imagen_url, url = excluded.url,
        estado_publicacion = excluded.estado_publicacion, documento = excluded.documento;
    end;
    $$;
  `);
  console.log("✅ 3/4 search_index_acto usa el rótulo guardado.");
}

async function rotular(tx: Tx) {
  const tipos = await tx<{ valor: string }[]>`
    select valor from catalogos where campo = 'capitulo_tipo' and (meta->>'numerado')::boolean = false`;
  const caps = await tx<{ id: number; libro: string | null; tipo: string | null; orden: number; numero: string; titulo: string }[]>`
    select id, libro, tipo, orden, numero, titulo from capitulos where eliminado_en is null`;
  const actos = await tx<{ id: number; capituloId: number | null; numeroOrden: number | null; interludio: boolean; rotulo: string | null; nombre: string }[]>`
    select id, capitulo_id as "capituloId", numero_orden as "numeroOrden", interludio, rotulo, nombre from actos where eliminado_en is null`;
  const r = numerarNarrativa(caps, actos, new Set(tipos.map((t) => t.valor)));
  let nc = 0;
  for (const c of caps) {
    const nuevo = r.capitulos.get(c.id)!;
    if (nuevo !== c.numero) {
      await tx`update capitulos set numero = ${nuevo} where id = ${c.id}`;
      console.log(`   · capítulo «${c.titulo}»: «${c.numero}» → «${nuevo}»`);
      nc++;
    }
  }
  let na = 0;
  for (const a of actos) {
    const nuevo = r.actos.get(a.id) ?? null;
    if (nuevo !== a.rotulo) {
      // El trigger de actos reindexa el acto en el buscador con su rótulo.
      await tx`update actos set rotulo = ${nuevo} where id = ${a.id}`;
      na++;
    }
  }
  console.log(`✅ 4/4 Rótulos: ${nc} capítulos cambian; ${na} actos rotulados.`);
  // Lo que queda, para comprobarlo de un vistazo.
  const porCap = new Map<number, string[]>();
  for (const a of [...actos].sort((x, y) => (x.numeroOrden ?? 0) - (y.numeroOrden ?? 0) || x.id - y.id))
    if (a.capituloId != null) (porCap.get(a.capituloId) ?? porCap.set(a.capituloId, []).get(a.capituloId)!).push(`${r.actos.get(a.id)}`);
  for (const c of [...caps].sort((x, y) => (x.libro ?? "").localeCompare(y.libro ?? "") || x.orden - y.orden))
    console.log(`   ${r.capitulos.get(c.id)}: ${(porCap.get(c.id) ?? []).join(", ") || "sin actos"}`);
}

async function trabajo(tx: Tx) {
  await columnas(tx);
  await sideStory(tx);
  await buscador(tx);
  await rotular(tx);
}

try {
  console.log(APLICAR ? "⚙️  APLICANDO cambios a la base…\n" : "🔍 ENSAYO (no se escribe nada; todo se revierte al final)\n");
  if (APLICAR) {
    await sql.begin(trabajo);
  } else {
    const CENTINELA = "__ensayo_terminado__";
    try {
      await sql.begin(async (tx) => {
        await trabajo(tx);
        throw new Error(CENTINELA);
      });
    } catch (e) {
      if ((e as Error)?.message !== CENTINELA) throw e;
    }
  }
  console.log(
    APLICAR ? "\n✅ Aplicado." : "\n✅ Ensayo terminado y revertido. La base está intacta.\n   Para aplicarlo de verdad: añade --aplicar",
  );
} finally {
  await sql.end();
}
