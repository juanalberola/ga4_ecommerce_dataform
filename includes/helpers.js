// =====================================================================
// Funciones SQL reutilizables.
// Devuelven texto SQL para interpolar en los .sqlx con ${...}.
// Usan `config` (includes/config.js) en el momento de la llamada.
// =====================================================================

// ---------------------------------------------------------------------
// Claves subrogadas
// ---------------------------------------------------------------------

// hashKey(cols): clave INT64 para dimensiones y sus FK en los hechos.
//  - Usar SIEMPRE la misma lista de columnas y en el mismo orden en la
//    dimensión y en el hecho: así la FK se calcula sin join.
//  - NULL se convierte en '(null)' antes del hash (CONCAT con un NULL
//    devolvería NULL y se perderían filas en los joins).
//  - '|' separa los valores para que ('ab','c') y ('a','bc') no colisionen.
function hashKey(cols) {
  const parts = cols.map((c) => `ifnull(cast(${c} as string), '(null)')`);
  return `farm_fingerprint(concat(${parts.join(", '|', ")}))`;
}

// Una función por dimensión: la dimensión y los hechos llaman a la misma,
// así la clave se calcula siempre igual. `prefix` es la ruta del struct
// en la tabla de origen (p. ej. 'geo.'), o '' si las columnas están sueltas.

// Geografía (struct geo de GA4)
function geoKey(prefix = "") {
  return hashKey(["continent", "sub_continent", "country", "region", "city", "metro"].map((c) => prefix + c));
}

// Dispositivo (struct device de GA4; browser está dentro de web_info)
function deviceKey(prefix = "") {
  return hashKey(["category", "operating_system", "web_info.browser"].map((c) => prefix + c));
}

// Origen de tráfico (nuestra atribución). Incluye property_id porque la
// agrupación propia (custom_channel_group) puede ser distinta por tienda.
// Sin term (demasiados valores) ni creative_format.
//   origen de sesión: channelKey('session_source.')
//   last non-direct:  channelKey('last_non_direct_traffic_source.')
function channelKey(prefix = "", propertyCol = "property_id") {
  return hashKey([propertyCol].concat(
    ["source", "medium", "campaign", "campaign_id", "content", "source_platform",
      "marketing_tactic", "default_channel_grouping"].map((c) => prefix + c)
  ));
}

// Atribución de la sesión según GA4 (session_traffic_source_last_click)
function ga4ChannelKey(prefix = "session_traffic_source_last_click.", propertyCol = "property_id") {
  return hashKey([propertyCol].concat([
    "cross_channel_campaign.source",
    "cross_channel_campaign.medium",
    "cross_channel_campaign.campaign_name",
    "cross_channel_campaign.campaign_id",
    "cross_channel_campaign.source_platform",
    "cross_channel_campaign.default_channel_group",
    "cross_channel_campaign.primary_channel_group",
    "google_ads_campaign.campaign_id",
    "google_ads_campaign.campaign_name",
    "google_ads_campaign.ad_group_id",
    "google_ads_campaign.ad_group_name",
  ].map((c) => prefix + c)));
}

// Producto por propiedad: un mismo item_id en dos tiendas son dos filas
function productKey(itemCol = "item_id", propertyCol = "property_id") {
  return hashKey([propertyCol, itemCol]);
}

// Página = hostname + path (sin query string)
function pageKey(hostnameCol = "hostname", pathCol = "path") {
  return hashKey([hostnameCol, pathCol]);
}

// Igual que pageKey pero NULL cuando falta hostname o path (la dimensión
// de páginas no tiene esas filas; así la FK no apunta a nada inexistente)
function pageKeyOrNull(hostnameCol, pathCol) {
  return `if(${hostnameCol} is null or ${pathCol} is null, null, ${pageKey(hostnameCol, pathCol)})`;
}

// Navegador por tienda (property_id + user_pseudo_id)
function pseudoUserKey(prefix = "") {
  return hashKey([prefix + "property_id", prefix + "user_pseudo_id"]);
}

// ---------------------------------------------------------------------
// Fechas y ventana incremental
// ---------------------------------------------------------------------

// Fecha de inicio (config) como literal DATE
function startDateSql() {
  const d = config.startDate;
  return `date '${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}'`;
}

// Primer día de la ventana que se reprocesa: hoy y los N días anteriores
function windowStart(extraDays = 0) {
  return `date_sub(current_date(), interval ${config.incrementalDays + extraDays} day)`;
}

// Filtro de fechas estándar: col >= start_date y, si es incremental,
// col dentro de la ventana. Cumple require_partition_filter.
function dateFilter(col, isIncremental) {
  return `${col} >= ${startDateSql()}` + (isIncremental ? ` and ${col} >= ${windowStart()}` : "");
}

// Borrado de la ventana antes de insertar (Dataform no tiene
// insert_overwrite): se usa en pre_operations solo cuando incremental().
function deleteWindow(selfTable, dateCol) {
  return `delete from ${selfTable} where ${dateCol} >= ${windowStart()}`;
}

// Zona horaria de cada propiedad (la de event_date en GA4)
function propertyTimezone(propertyCol = "property_id") {
  const whens = config.properties.map((p) => `when '${p.propertyId}' then '${p.timezone}'`);
  return `(case ${propertyCol} ${whens.join(" ")} end)`;
}

// Hora local (0-23) de un timestamp UTC en la zona de la propiedad
function localHour(tsCol, propertyCol = "property_id") {
  return `extract(hour from datetime(${tsCol}, ${propertyTimezone(propertyCol)}))`;
}

// ---------------------------------------------------------------------
// Agregados y structs
// ---------------------------------------------------------------------

// Primer / último valor de una expresión dentro de un GROUP BY
function firstValueBy(expr, orderBy = "time.event_timestamp_utc", ignoreNulls = true) {
  return `array_agg(${expr}${ignoreNulls ? " ignore nulls" : ""} order by ${orderBy} asc limit 1)[safe_offset(0)]`;
}
function lastValueBy(expr, orderBy = "time.event_timestamp_utc", ignoreNulls = true) {
  return `array_agg(${expr}${ignoreNulls ? " ignore nulls" : ""} order by ${orderBy} desc limit 1)[safe_offset(0)]`;
}

// El struct de origen de tráfico, o NULL si no trae ningún dato. Sirve para
// que first/lastValueBy(..., ignore nulls) salten eventos sin origen.
function trafficSourceOrNull(ts) {
  return `if(coalesce(${ts}.campaign_id, ${ts}.campaign, ${ts}.source, ${ts}.medium, ${ts}.term, ${ts}.content) is null, null, ${ts})`;
}
function clickIdsOrNull(c) {
  return `if(coalesce(${ga4_params.CLICK_IDS.map((k) => `${c}.${k}`).join(", ")}) is null, null, ${c})`;
}

// Valor de una clave de un array key/value de GA4 (event_params,
// user_properties, item_params) con el tipo indicado.
function unnestKey(col, key, type = "string", alias = key) {
  const sub = (v) => `(select ${v} from unnest(${col}) where key = '${key}')`;
  let expr;
  switch (type) {
    case "string":
      expr = sub(`coalesce(value.string_value, cast(value.int_value as string), cast(value.float_value as string), cast(value.double_value as string))`);
      break;
    case "int":
      expr = sub("value.int_value");
      break;
    case "double":
      expr = sub("coalesce(value.double_value, value.float_value, cast(value.int_value as float64))");
      break;
    case "decimal":
      expr = sub("coalesce(safe_cast(value.int_value as numeric), safe_cast(value.double_value as numeric), safe_cast(value.float_value as numeric))");
      break;
    default:
      throw new Error(`unnestKey: tipo '${type}' no admitido`);
  }
  return `${expr} as ${alias}`;
}

// struct(...) con una lista de parámetros [{name, type}] o [[name, type]].
// Devuelve null si la lista está vacía (BigQuery no admite structs vacíos
// en tablas): el llamador omite la columna.
function paramsStruct(col, params) {
  if (!params.length) return null;
  const fields = params.map((p) => (Array.isArray(p) ? unnestKey(col, p[0], p[1]) : unnestKey(col, p.name, p.type)));
  return `struct(\n      ${fields.join(",\n      ")}\n    )`;
}

// Columna opcional: ", <expr> as <alias>" o "" si expr es null
function optionalColumn(expr, alias) {
  return expr ? `,\n  ${expr} as ${alias}` : "";
}

// Struct con parámetros leídos de una URL (?param=valor)
function urlParamsStruct(urlCol, params) {
  const fields = params.map((p) => `regexp_extract(${urlCol}, r"^[^#]*[?&]${p}=([^&#]+)") as ${p}`);
  return `struct(\n    ${fields.join(",\n    ")}\n  )`;
}

// user_id limpio: solo si cumple config.userIdRegex (o no está vacío)
function cleanUserId(col) {
  if (config.userIdRegex) return `if(regexp_contains(${col}, r'${config.userIdRegex}'), ${col}, null)`;
  return `nullif(nullif(trim(${col}), ''), '(not set)')`;
}

// Lista SQL de literales: ('a', 'b')
function sqlList(values) {
  return `(${values.map((v) => `'${v}'`).join(", ")})`;
}

// Columnas sueltas a partir de un struct: "s.a as a, s.b as b"
// (con coma inicial; "" si no hay columnas)
function flattenColumns(structPath, names, aliasPrefix = "") {
  return names.map((n) => `,\n  ${structPath}.${n} as ${aliasPrefix}${n}`).join("");
}

// Comprueba que los parámetros personalizados no choquen con columnas fijas
function assertNoCollision(tableName, fixedColumns, extraColumns) {
  const fixed = new Set(fixedColumns);
  const clash = extraColumns.filter((c) => fixed.has(c));
  if (clash.length) {
    throw new Error(`${tableName}: los parámetros personalizados ${clash.join(", ")} chocan con columnas fijas; renómbralos en config.js`);
  }
}

module.exports = {
  hashKey,
  geoKey,
  deviceKey,
  channelKey,
  ga4ChannelKey,
  productKey,
  pageKey,
  pageKeyOrNull,
  pseudoUserKey,
  startDateSql,
  windowStart,
  dateFilter,
  deleteWindow,
  propertyTimezone,
  localHour,
  firstValueBy,
  lastValueBy,
  trafficSourceOrNull,
  clickIdsOrNull,
  unnestKey,
  paramsStruct,
  optionalColumn,
  urlParamsStruct,
  cleanUserId,
  sqlList,
  flattenColumns,
  assertNoCollision,
};
