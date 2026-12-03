// =====================================================================
// ASSERTIONS (tests de datos)
// ---------------------------------------------------------------------
// Unicidad, no nulos y relaciones (FK → dimensión). En las tablas
// particionadas solo se comprueban las particiones recientes (la ventana
// incremental): son las que acaban de cambiar y así el test no lee todo
// el histórico (además, las tablas exigen filtro de partición).
//
// Cada assertion devuelve las filas que incumplen la regla; si devuelve
// alguna, falla. Se ejecutan con: dataform run --tags=ga4_assertions
// (o con --include-deps / tras cada acción si se usa la etiqueta ga4).
// =====================================================================

const h = helpers;
const T = config.tables;
const TAGS = config.tags.concat(["ga4_assertions"]);

// Condición de "partición reciente"
const recent = (col) => (col ? `${col} >= ${h.windowStart()}` : "true");

// Especificación por tabla:
//   date:    columna de partición (null si la tabla no está particionada)
//   unique:  clave única
//   notNull: columnas que no pueden ser NULL
//   rels:    [columna FK, tabla destino, clave destino, columna de fecha del destino (si está particionado)]
const SPECS = {
  events: { date: "event_date", unique: "event_id", notNull: ["event_id", "event_name", "property_id"] },
  sessions: { date: "session_date", unique: "session_id", notNull: ["session_id", "user_pseudo_id"] },
  transactions: { date: "transaction_date", unique: "event_id", notNull: ["event_id"] },
  transactionItems: { date: "transaction_date", unique: "transaction_line_key", notNull: ["transaction_line_key"] },
  eventItems: { date: "event_date", unique: "event_item_key", notNull: ["event_item_key"] },
  usersCore: { date: null, unique: "core_key", notNull: ["core_key", "user_pseudo_id"] },

  dimDate: { date: null, unique: "date", notNull: ["date"] },
  dimShop: { date: null, unique: "stream_id", notNull: ["stream_id", "property_id"] },
  dimUser: { date: null, unique: "pseudo_user_key", notNull: ["pseudo_user_key"] },
  userBridge: { date: null, unique: null, notNull: ["pseudo_user_key", "user_id"] },
  dimGeo: { date: null, unique: "geo_key", notNull: ["geo_key"] },
  dimDevice: { date: null, unique: "device_key", notNull: ["device_key"] },
  dimPage: { date: null, unique: "page_key", notNull: ["page_key"] },
  dimProduct: { date: null, unique: "product_key", notNull: ["product_key", "item_id"] },
  dimTrafficSource: { date: null, unique: "channel_key", notNull: ["channel_key"] },
  dimTrafficSourceGa4: { date: null, unique: "ga4_channel_key", notNull: ["ga4_channel_key"] },

  fctSessions: {
    date: "session_date",
    unique: "session_id",
    notNull: ["session_id", "property_id", "pseudo_user_key"],
    rels: [
      ["session_date", T.dimDate, "date"],
      ["stream_id", T.dimShop, "stream_id"],
      ["pseudo_user_key", T.dimUser, "pseudo_user_key"],
      ["geo_key", T.dimGeo, "geo_key"],
      ["device_key", T.dimDevice, "device_key"],
      ["landing_page_key", T.dimPage, "page_key"],
      ["exit_page_key", T.dimPage, "page_key"],
      ["session_channel_key", T.dimTrafficSource, "channel_key"],
      ["lnd_channel_key", T.dimTrafficSource, "channel_key"],
      ["ga4_channel_key", T.dimTrafficSourceGa4, "ga4_channel_key"],
    ],
  },
  fctEvents: {
    date: "event_date",
    unique: "event_id",
    notNull: ["event_id", "event_name", "property_id"],
    rels: [
      ["event_date", T.dimDate, "date"],
      ["stream_id", T.dimShop, "stream_id"],
      ["pseudo_user_key", T.dimUser, "pseudo_user_key"],
      ["geo_key", T.dimGeo, "geo_key"],
      ["device_key", T.dimDevice, "device_key"],
      ["page_key", T.dimPage, "page_key"],
      ["session_channel_key", T.dimTrafficSource, "channel_key"],
      ["lnd_channel_key", T.dimTrafficSource, "channel_key"],
      ["ga4_channel_key", T.dimTrafficSourceGa4, "ga4_channel_key"],
    ],
  },
  fctTransactions: {
    date: "transaction_date",
    unique: "transaction_key",
    notNull: ["transaction_key", "event_id", "property_id"],
    rels: [
      ["transaction_date", T.dimDate, "date"],
      ["stream_id", T.dimShop, "stream_id"],
      ["pseudo_user_key", T.dimUser, "pseudo_user_key"],
      ["geo_key", T.dimGeo, "geo_key"],
      ["device_key", T.dimDevice, "device_key"],
      ["session_channel_key", T.dimTrafficSource, "channel_key"],
      ["lnd_channel_key", T.dimTrafficSource, "channel_key"],
      ["ga4_channel_key", T.dimTrafficSourceGa4, "ga4_channel_key"],
    ],
  },
  fctTransactionItems: {
    date: "transaction_date",
    unique: "transaction_line_key",
    notNull: ["transaction_line_key", "transaction_key"],
    rels: [
      ["transaction_date", T.dimDate, "date"],
      ["product_key", T.dimProduct, "product_key"],
      ["transaction_key", T.fctTransactions, "transaction_key", "transaction_date"],
    ],
  },
  fctEventItems: {
    date: "event_date",
    unique: "event_item_key",
    notNull: ["event_item_key", "event_id"],
    rels: [
      ["event_date", T.dimDate, "date"],
      ["product_key", T.dimProduct, "product_key"],
      ["event_id", T.fctEvents, "event_id", "event_date"],
    ],
  },
};

for (const [key, spec] of Object.entries(SPECS)) {
  const table = T[key];

  // Unicidad
  if (spec.unique) {
    assert(`assert_${table}_unique_${spec.unique}`, {
      tags: TAGS,
      description: `${spec.unique} es único en ${table}${spec.date ? " (particiones recientes)" : ""}`,
    }).query((ctx) => `
select ${spec.unique}, count(*) as n
from ${ctx.ref(table)}
where ${recent(spec.date)}
group by ${spec.unique}
having count(*) > 1`);
  }

  // No nulos
  if (spec.notNull && spec.notNull.length) {
    assert(`assert_${table}_not_null`, {
      tags: TAGS,
      description: `${spec.notNull.join(", ")} no son NULL en ${table}${spec.date ? " (particiones recientes)" : ""}`,
    }).query((ctx) => `
select *
from ${ctx.ref(table)}
where ${recent(spec.date)}
  and (${spec.notNull.map((c) => `${c} is null`).join(" or ")})`);
  }

  // Relaciones: cada FK no nula existe en la tabla destino
  for (const [fk, toTable, toKey, toDate] of spec.rels || []) {
    assert(`assert_${table}_${fk}_in_${toTable}`, {
      tags: TAGS,
      description: `${table}.${fk} existe en ${toTable}.${toKey}`,
    }).query((ctx) => `
select f.${fk}, count(*) as n
from ${ctx.ref(table)} f
left join (
  select distinct ${toKey}
  from ${ctx.ref(toTable)}
  ${toDate ? `where ${toDate} >= ${h.windowStart(2)}` : ""}
) d
  on d.${toKey} = f.${fk}
where ${recent(spec.date ? "f." + spec.date : null)}
  and f.${fk} is not null
  and d.${toKey} is null
group by f.${fk}`);
  }
}
