// =====================================================================
// Piezas comunes de los agregados por hora: los hechos traen claves hash
// y los agregados las resuelven contra las dimensiones de origen de
// tráfico, dispositivo y geografía para agrupar por sus atributos.
// =====================================================================

// `ref` es la función ref() del .sqlx que llama (los includes no la tienen).
// CTEs con los atributos de canal de las dos dimensiones de origen.
// detailed = true añade source / medium / campaign.
function trafficCtes(ref, detailed) {
  const extra = (src, med, camp) => (detailed ? `,\n    ${src} as source,\n    ${med} as medium,\n    ${camp} as campaign` : "");
  return `traffic_sources as (
  select
    channel_key,
    session_default_channel_grouping as default_channel_grouping,
    session_custom_channel_group as custom_channel_group${extra("session_source", "session_medium", "session_campaign")}
  from ${ref(config.tables.dimTrafficSource)}
),
traffic_sources_ga4 as (
  select
    ga4_channel_key,
    session_default_channel_group_ga4 as default_channel_group,
    session_custom_channel_group_ga4 as custom_channel_group${extra("session_source_ga4", "session_medium_ga4", "session_campaign_ga4")}
  from ${ref(config.tables.dimTrafficSourceGa4)}
)`;
}

// Columnas de canal (tres papeles), dispositivo y país. `f` es el alias del hecho.
function channelColumnNames(detailed) {
  const roles = ["session", "lnd", "ga4"];
  const cols = [];
  for (const r of roles) {
    cols.push(`${r}_default_channel_group${r === "ga4" ? "" : "ing"}`, `${r}_custom_channel_group`);
    if (detailed) cols.push(`${r}_source`, `${r}_medium`, `${r}_campaign`);
  }
  return cols.concat(["device_category", "country"]);
}

function channelColumns(detailed) {
  const lines = [];
  const add = (alias, role, dcgCol, dcgOut) => {
    lines.push(`${alias}.${dcgCol} as ${role}_${dcgOut}`, `${alias}.custom_channel_group as ${role}_custom_channel_group`);
    if (detailed) lines.push(`${alias}.source as ${role}_source`, `${alias}.medium as ${role}_medium`, `${alias}.campaign as ${role}_campaign`);
  };
  add("ts", "session", "default_channel_grouping", "default_channel_grouping");
  add("tl", "lnd", "default_channel_grouping", "default_channel_grouping");
  add("tg", "ga4", "default_channel_group", "default_channel_group");
  lines.push("d.category as device_category", "g.country");
  return lines.join(",\n  ");
}

// Joins del hecho `f` con las dimensiones
function channelJoins(ref, f) {
  return `left join traffic_sources ts
  on ts.channel_key = ${f}.session_channel_key
left join traffic_sources tl
  on tl.channel_key = ${f}.lnd_channel_key
left join traffic_sources_ga4 tg
  on tg.ga4_channel_key = ${f}.ga4_channel_key
left join ${ref(config.tables.dimDevice)} d
  on d.device_key = ${f}.device_key
left join ${ref(config.tables.dimGeo)} g
  on g.geo_key = ${f}.geo_key`;
}

module.exports = { trafficCtes, channelColumnNames, channelColumns, channelJoins };
