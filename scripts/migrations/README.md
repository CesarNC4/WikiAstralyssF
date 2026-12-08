# Migraciones aplicadas

Scripts de **un solo uso** que ya se ejecutaron contra la base de datos de
producción (Supabase). No forman parte del arranque del proyecto: una instalación
nueva se conecta a la base ya migrada y no necesita correr nada de aquí.

Se conservan porque documentan cómo evolucionó el schema, lo que ayuda a entender
datos raros o columnas con nombre extraño. Todos son **idempotentes**: repetirlos
no rompe nada, pero tampoco hace falta.

| Script | Qué hizo |
|---|---|
| `migrate-frente-a.mjs` | Añadió columnas de auditoría (`creado_en`, `actualizado_en`, `eliminado_en`) a las entidades que no las tenían, para que encajaran en el admin genérico (papelera, orden, edición). |
| `migrate-frente-a-search.mjs` | Enganchó los triggers de `search_index_sync` a las entidades nuevas, para que aparezcan en el buscador ⌘K. |
| `migrate-mapa.mjs` | Frente C: creó el tipo `tipo_locacion`, las tablas `regiones` y `locaciones`, añadió geometría a `naciones` y enganchó los triggers de búsqueda y `actualizado_en`. |
| `backfill-media.mjs` | Frente D: creó `media_assets` a partir de las `imagen_url` / `banner_url` existentes y añadió las columnas `*_asset_id`. |
| `migrate-magia-estructurada.mjs` | Pasó la magia del personaje a columnas estructuradas (tipo/variante) parseando el texto `"Tipo (Variante)"`. Aditiva: no borró las columnas de texto. |
| `migrate-lugar-nacimiento.mjs` | Añadió `lugar_nacimiento_nacion_id` / `_region_id` / `_locacion_id` a `personajes`. |
| `migrate-personaje-stats.mjs` | Eliminó `personajes.subtitulo`, añadió `estadisticas.poder_de_combate` y renombró la naturaleza de magia `Hechizo` → `Tecnica`. **Aplicada el 2026-06-26.** |
| `migrate-conectividad.mjs` | Frente E: unificó `personaje_organizacion` dentro de `org_jerarquia`, creó la tabla genérica `vinculo` y añadió **57 claves foráneas** y 36 índices que faltaban (la base pasó de 75 a 130). Comprueba que no haya filas huérfanas antes de escribir nada y aborta si las encuentra. **Aplicada el 2026-08-26.** |
| `migrate-narrativa-admin.mjs` | Frente E: dio estado de publicación y columnas de auditoría a `capitulos`, `actos`, `trama_arcos`, `trama_hojas`, `hilo_narrativo`, `canciones` y `elementos` para que el admin genérico pudiera gestionarlas, y enganchó capítulos y arcos al buscador. **Aplicada el 2026-08-26.** |
| `migrate-selects.mjs` | Frente F: la reforma de los desplegables. Añade **35 columnas**, retira cuatro que sobraban (`bestias.categoria`, `armas_artefactos.propietario_actual`, y las afinidades sueltas de razas y minerales, que se mudan a `entidad_elemento`), convierte `naciones.terreno` en lista, saca `locaciones.tipo` del enum rígido de cuatro valores y migra los valores ya guardados a su forma nueva. **Corre en ensayo por defecto**: sin `--aplicar` hace todo el trabajo dentro de una transacción que revierte al final y te enseña qué cambiaría. |
| `migrate-fechas.ts` | Taller · Fase 1: crea el calendario (`calendario_segmento`, `calendario_dia_semana`), las eras (`era`) y la fecha estructurada polimórfica (`fecha_lore`); siembra 12 meses de 30 días, semana de 7 y las eras del catálogo `era`, y copia a `fecha_lore` las fechas escritas en texto libre (eventos, actos, misiones, lords demonio, fundación de organizaciones) **sin tocar las columnas viejas**. Ensayo por defecto; `--aplicar` para escribir. Es `.ts` porque reutiliza el *parser* de `lib/fechas/`. **Aplicada el 2026-10-11** (50 fechas). |
| `migrate-taller-narrativa.ts` | Taller · Fase 2: `catalogos.meta` (jsonb; `numerado: false` en Prólogo, Interludio y Epílogo), plantillas y fases de estructura, `capitulos.orden` / `plantilla_id`, `actos.fase_id` / `notas_privadas` / `discord_url`, acto de apertura y cierre en los hilos, `timeline_eventos.acto_id`; orden contiguo de actos, nombres de acto sin el "Acto I:" manual, renumeración automática de capítulos, y **elimina `capitulo_personaje`** (estaba vacía: los personajes del capítulo salen de sus actos). Ensayo por defecto. **Aplicada el 2026-10-11.** |
| `migrate-alturas.ts` | Taller · Fase 10: `altura` y `longitud` (metros) y `silueta` en `bestias` y `lord_demonio`, para el comparador de alturas. Aditiva. **Aplicada el 2026-10-11**. |
| `migrate-cronologia.ts` | Taller · Fases 6 y 7, parte aditiva: `timeline_eventos.fecha_lore` deja de ser obligatoria (los eventos nuevos llevan la fecha en `fecha_lore`) y se marcan como importantes las fechas de los eventos Mayor, Crítico o Definitorio. **Aplicada el 2026-10-11** (38 eventos marcados). |
| `migrate-fechas-retirada.ts` | Taller · Fase 6, parte destructiva: copia a `respaldo_fechas_texto` y retira las columnas de fecha en texto (`timeline_eventos.fecha_lore/era/anio_lore`, `capitulos.fecha_lore`, `actos.fecha_inicio_lore/fecha_fin_lore`, `misiones.fecha_lore`, `lord_demonio.era_aparicion/era/anio_lore`, `organizaciones.fundacion`) y el catálogo `era`. Va después del despliegue de las Fases 6 y 7 porque el código anterior leía esas columnas. **Aplicada el 2026-10-11** (64 valores respaldados). |
| `migrate-fragmentos.ts` | Fragmentos y Música · Fase 2: crea `acto_fragmento` (POV, título, enlace y orden de lectura de cada tramo de un acto) con sus claves foráneas a `actos` (on delete cascade) y `personajes` (on delete set null). La fecha de cada fragmento va en `fecha_lore` con `entidad_tipo = 'fragmentos'`. Aditiva: va **antes** del despliegue, porque el taller ya lee la tabla. **Aplicada el 2026-10-24.** |
| `migrate-canciones.ts` | Fragmentos y Música · Fase 3: `letra`, `duracion` (segundos) y `audio_asset_id` (→ `media_assets`, on delete set null) en `canciones`. Los vínculos nuevos de canciones van en `vinculo` y no necesitan migración. Aditiva: va **antes** del despliegue (el panel de canciones ya lee las columnas). **Aplicada el 2026-10-24.** |
| `migrate-visibilidad.ts` | Visibilidad completa (docs/area-ia.md, Fase 4), **aditiva**: columna `oculto` en `vinculo`, `fecha_lore`, las tablas de `TABLAS_REL`, el árbol, los historiales y las habilidades; `personajes.nombre_real`; `censurar_oculto()`; y los triggers del buscador dejan fuera los campos ocultos y los trozos `[[oculto]]`. Va **antes** del despliegue. Ensayo por defecto, con una prueba del buscador. **Aplicada el 2026-11-03.** |
| `migrate-limpieza-prueba.ts` | Limpieza de los datos de prueba (docs/area-ia.md), **destructiva y sin respaldo** por decisión del autor: los personajes se quedan solo con nombre y estado (fuera sus datos, conexiones, miembros, POV, galería), se borra la única canción, se retiran `personaje_narrativa` y `personaje_narrativa_hito`, los textos con HTML (pegado de Word o del editor viejo) pasan a markdown, las viñetas "•" a listas, y se vacía el relleno de SYLVATERRA. Va **después** de desplegar el código que ya no lee `personaje_narrativa`. Ensayo por defecto; deja el detalle en `lore/limpieza-ensayo.md`. **Aplicada el 2026-11-03** (82 personajes vaciados, 24 filas de conexiones y datos propios, 1 canción, 74 textos de HTML a markdown, 37 con viñetas a listas, 12 campos de SYLVATERRA). |
| `migrate-canciones-retirada.ts` | Fragmentos y Música · Fase 6, **destructiva**: copia a `respaldo_canciones` (jsonb) y borra las tres canciones de prueba (Poema, Prueba, Prueba 2) con sus vínculos, retira las tablas `acto_cancion`, `hoja_cancion`, `personaje_cancion` y `capitulo_cancion` y el catálogo `cancion_fuente` (la fuente se deduce sola). Va después de desplegar las Fases 3–5. **Aplicada el 2026-10-24** (3 canciones, 4 tablas vacías y 7 opciones de catálogo, todo respaldado). |
| `migrate-calendario-astralys.ts` | Reconstrucción del lore: configura el calendario definitivo del autor. Doce lunas numeradas de 30 días, los cinco Días de Ceniza, sin semana y cuatro eras contadas hacia delante (Era de Paz, Pre-Ishkoria, de Ishkoria y Post-Ishkoria). No cambia ninguna fecha: recalcula sus claves para el año de 365 días. Ensayo por defecto. **Aplicada el 2026-11-04** (49 fechas). |
| `migrate-taller-actos-publicos.ts` | Taller · Fase 5: los actos entran en el buscador ⌘K. Función `search_index_acto` (URL anidada `/capitulos/<c>/actos/<a>`, rótulo "Acto II · Capítulo 3 — Título" y visibilidad compuesta: público solo si el capítulo también lo es), trigger en `actos` y trigger en `capitulos` que reindexa sus actos al cambiar estado, número, título o papelera. **Aplicada el 2026-10-11** (5 actos indexados). |
| `migrate-discord.ts` | Avisos a Discord con un bot (docs/arquitectura.md §14), **aditiva**: `discord_canal` (el canal por defecto de cada tipo de ficha) y `discord_aviso` (el registro de cada aviso, con su mensaje y la nota del autor). Las dos con RLS y sin acceso para la clave pública. Va antes del despliegue. **Aplicada el 2026-11-10.** |
| `migrate-estrenos.ts` | Los personajes sin publicar vuelven a «nunca publicados»: la importación les puso `publicado_primera_vez_en = 2026-06-05` y por eso no avisaban en Discord al publicarse. Solo toca los no publicados con esa fecha exacta. **Aplicada el 2026-11-10** (118 personajes ocultos). |
| `migrate-rls.ts` | Activa RLS, sin políticas, en toda tabla de `public` que no lo tuviera: con la clave pública de Supabase se podían leer por su API 22 tablas, entre ellas `vinculo`, `fecha_lore` y `regiones`, con sus partes ocultas. La web no lo nota (su conexión no pasa por RLS). No cambia datos. **Aplicada el 2026-11-10** (22 tablas; quedan 75 con RLS y ninguna sin). |
| `migrate-huellas.ts` | El aviso de un cambio dice qué campos cambiaron (docs/arquitectura.md §14.4), **aditiva**: `discord_huella`, la huella por campo de lo visible de cada ficha en su último aviso. Con RLS. Va antes del despliegue. **Aplicada el 2026-11-11.** |
| `migrate-textos-personaje.ts` | Quita el límite de 255 caracteres a seis textos largos del personaje que aún lo tenían en la base (`filosofia`, `circuito_forte`, `essentia`, `zenithra`, `bendicion`, `segundo_despertar`): el formulario y la bandeja los tratan como texto largo, y uno más largo hacía fallar el guardado de la ficha entera. Pasan a `text`; solo amplía, no cambia ningún dato. Ensayo por defecto. **Aplicada el 2026-11-14.** |
| `migrate-interludios.ts` | Interludios y side stories en el taller, **aditiva**: `actos.interludio` (un acto que es un interludio no gasta número) y `actos.rotulo` (el rótulo calculado, como `capitulos.numero`), el tipo de capítulo «Side story» sin número, `search_index_acto` con el rótulo guardado y la numeración conjunta de capítulos y actos. Va **antes** del despliegue. Ensayo por defecto. **Aplicada el 2026-12-07** (13 actos rotulados, ningún número cambió). |
| `sembrar-huellas.ts` | Va después de `migrate-huellas.ts`: guarda la huella de partida de cada ficha ya publicada, para que su primer aviso de un cambio sepa qué cambió. Necesita el código de la web: se ejecuta con el registrador (`--import ./scripts/lore/registrar.mjs`, ver su cabecera). No toca ninguna ficha. **Aplicada el 2026-11-11** (252 fichas). |

> **Toda tabla nueva nace con RLS** (`alter table … enable row level security`), como en
> `migrate-discord.ts`: si no, la clave pública de Supabase puede leerla.

## Si necesitas ejecutar una

```bash
node --env-file=.env.local scripts/migrations/<script>.mjs
```

Requiere `DATABASE_URL` en `.env.local`. Apuntan a la base **remota**, así que
basta con correrlas una vez desde cualquier equipo.

> ⚠️ `migrate-personaje-stats.mjs` **borra la columna `subtitulo`**. Es una acción
> real sobre producción y poco reversible. Comprueba a qué base apunta tu
> `.env.local` antes de lanzarla.

## Lo que sí sigue vivo

En `scripts/` (un nivel arriba) quedan las utilidades que se usan de forma
recurrente, y esas no son migraciones:

- **`seed-catalogos.ts`** — siembra la tabla `catalogos` y la tabla `elementos`
  desde `lib/catalogos.ts` y `lib/elementos.ts`. **Es aditivo**: inserta lo que
  falta y corrige el orden, pero no borra nada. Antes era un espejo estricto, y
  eso ahora destruiría lo que hayas añadido desde `/admin/catalogos`.
- **`verificar-relaciones.mjs`** — comprueba que el registro de relaciones cuadra
  con las tablas y columnas reales.
- **`verificar-catalogos.mjs`** — comprueba que los catálogos cuadran: que las
  columnas declaradas existan, que ningún desplegable se quede sin opciones y que
  ninguna ficha guarde un valor fuera de su catálogo.
- **`test-db.mjs`** — diagnóstico de conexión a la base (DNS + credenciales).
