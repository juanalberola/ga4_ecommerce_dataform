// =====================================================================
// CONFIGURACIÓN ÚNICA DEL PROYECTO
// ---------------------------------------------------------------------
// Todo lo que cambia de un ecommerce a otro está aquí (y las fechas en
// workflow_settings.yaml > vars). Los modelos de definitions/ no tienen
// ningún nombre de tienda, propiedad ni parámetro propio escrito a mano.
//
// Para adaptarlo a otra tienda: ver README.md, apartado
// "Cómo adaptarlo a otro ecommerce".
// =====================================================================

const vars = (dataform.projectConfig && dataform.projectConfig.vars) || {};

// ---------------------------------------------------------------------
// 1. Propiedades GA4
// ---------------------------------------------------------------------
// Una entrada por propiedad. Cada una genera una rama UNION ALL en la
// tabla maestra de eventos y una fila por stream en la dimensión de tienda.
//   propertyId:    ID de la propiedad GA4 (texto).
//   shopName:      nombre corto de la tienda (se guarda en shop_name).
//   brand:         marca (atributo de la dimensión de tienda).
//   timezone:      zona horaria de la propiedad en GA4 (Administrar >
//                  Configuración de la propiedad). Es la de event_date y
//                  la que se usa para la hora local de hechos y agregados.
//   sourceProject: proyecto de BigQuery donde está el export.
//   sourceDataset: dataset del export (normalmente analytics_<propertyId>).
const PROPERTIES = [
  {
    propertyId: "123456789",
    shopName: "MY_SHOP",
    brand: "My Shop",
    timezone: "UTC",          // sustituir por la de la propiedad, p. ej. "America/New_York"
    sourceProject: "my-gcp-project",
    sourceDataset: "analytics_123456789",
  },
  // { propertyId: "987654321", shopName: "OTHER_SHOP", brand: "Other Shop",
  //   timezone: "UTC", sourceProject: "my-gcp-project",
  //   sourceDataset: "analytics_987654321" },
];

// ---------------------------------------------------------------------
// 2. Fechas y ventana incremental
// ---------------------------------------------------------------------
const START_DATE = String(vars.start_date || "20250101"); // YYYYMMDD
const INCREMENTAL_DAYS = Number(vars.incremental_days || 3);
const LOOKBACK_DAYS = Number(vars.lookback_days || 90);

// ---------------------------------------------------------------------
// 3. Nombres de tablas: dataset y prefijo por capa
// ---------------------------------------------------------------------
// schema null = defaultDataset de workflow_settings.yaml.
const LAYERS = {
  source: { schema: null, prefix: "REF_GA4_" },
  master: { schema: null, prefix: "MST_GA4_" },
  intermediate: { schema: null, prefix: "INT_GA4_" },
  dim: { schema: null, prefix: "DIM_GA4_" },
  fct: { schema: null, prefix: "FCT_GA4_" },
  agg: { schema: null, prefix: "AGG_GA4_" },
};

// Nombre lógico → [capa, sufijo]. El nombre físico es prefijo + sufijo.
const TABLE_DEFS = {
  sourceCategories: ["source", "SOURCE_CATEGORIES"],
  events: ["master", "EVENTS"],
  sessions: ["intermediate", "SESSIONS"],
  transactions: ["intermediate", "TRANSACTIONS"],
  transactionItems: ["intermediate", "TRANSACTION_ITEMS"],
  eventItems: ["intermediate", "EVENT_ITEMS"],
  usersCore: ["intermediate", "USERS_CORE"],
  dimDate: ["dim", "DATE"],
  dimShop: ["dim", "SHOP"],
  dimUser: ["dim", "USER"],
  userBridge: ["dim", "USER_PSEUDO_BRIDGE"],
  dimGeo: ["dim", "GEO"],
  dimDevice: ["dim", "DEVICE"],
  dimPage: ["dim", "PAGE"],
  dimProduct: ["dim", "PRODUCT"],
  dimTrafficSource: ["dim", "TRAFFIC_SOURCE"],
  dimTrafficSourceGa4: ["dim", "TRAFFIC_SOURCE_GA4"],
  fctSessions: ["fct", "SESSIONS"],
  fctEvents: ["fct", "EVENTS"],
  fctTransactions: ["fct", "TRANSACTIONS"],
  fctTransactionItems: ["fct", "TRANSACTION_ITEMS"],
  fctEventItems: ["fct", "EVENT_ITEMS"],
  aggSessionsHourly: ["agg", "SESSIONS_HOURLY"],
  aggPageViewsHourly: ["agg", "PAGE_VIEWS_HOURLY"],
  aggEventsHourly: ["agg", "EVENTS_HOURLY"],
  aggTransactionsHourly: ["agg", "TRANSACTIONS_HOURLY"],
  aggFunnelHourly: ["agg", "FUNNEL_HOURLY"],
};

const tables = {};
const schemas = {};
for (const [key, [layer, suffix]] of Object.entries(TABLE_DEFS)) {
  tables[key] = LAYERS[layer].prefix + suffix;
  schemas[key] = LAYERS[layer].schema || dataform.projectConfig.defaultSchema;
}

// ---------------------------------------------------------------------
// 4. Parámetros personalizados de la implementación
// ---------------------------------------------------------------------
// Tipos admitidos: "string", "int", "double", "decimal" (numeric).
//
// customEventParams: parámetros de evento propios (los nativos de GA4 están
//   en includes/ga4_params.js). Se guardan en el struct event_params_custom
//   de la tabla maestra y como columnas sueltas en FCT_GA4_EVENTS.
//   Sus nombres no pueden coincidir con columnas fijas de FCT_GA4_EVENTS
//   (la compilación falla y dice cuál).
const CUSTOM_EVENT_PARAMS = [
  // { name: "content_section", type: "string" },
  // { name: "interaction_type", type: "string" },
];

// pageAttributes: parámetros de customEventParams que describen la página
//   (atributos de DIM_GA4_PAGE y dimensiones de AGG_GA4_PAGE_VIEWS_HOURLY).
const PAGE_ATTRIBUTES = [
  // "content_section",
];

// eventAttributes: parámetros de customEventParams por los que se agrupa
//   AGG_GA4_EVENTS_HOURLY (p. ej. categoría / acción del evento).
//   Ojo con el número de valores distintos: multiplica las filas.
const EVENT_ATTRIBUTES = [
  // "interaction_type",
];

// eventItemIdParam: parámetro de customEventParams con el item_id del
//   evento (FK a DIM_GA4_PRODUCT en FCT_GA4_EVENTS). null = el item_id del
//   array items cuando el evento tiene un único producto distinto.
const EVENT_ITEM_ID_PARAM = null;

// itemParams: parámetros personalizados de item (array item_params).
//   Struct item_params en las tablas de items y columnas en sus hechos.
const ITEM_PARAMS = [
  // { name: "item_color", type: "string" },
];

// userProperties: propiedades de usuario (array user_properties).
//   Struct user_properties en la tabla maestra.
const USER_PROPERTIES = [
  // { name: "customer_type", type: "string" },
];

// customUrlParams: parámetros de la URL (page_location) propios, además
//   de los UTM y click ids estándar. Struct url_params_custom.
const CUSTOM_URL_PARAMS = [
  // "ref",
];

// ---------------------------------------------------------------------
// 5. Reglas de negocio genéricas
// ---------------------------------------------------------------------
// userIdRegex: formato válido de user_id. Cualquier otro valor (rellenos
//   como 'UNKNOWN', 'null'…) se convierte en NULL. null = se aceptan todos
//   los valores no vacíos. Ejemplo para hashes SHA-256: "^[0-9a-f]{64}$".
const USER_ID_REGEX = null;

// Navegadores con al menos este número de user_id distintos se marcan
// como dispositivo compartido en DIM_GA4_USER.
const SHARED_DEVICE_THRESHOLD = 5;

// Eventos de ecommerce de GA4 (sin purchase/refund, que van por
// transacciones). Sus items van a INT_GA4_EVENT_ITEMS.
const ECOMMERCE_EVENTS = [
  "view_item", "select_item", "add_to_cart", "remove_from_cart", "view_cart",
  "begin_checkout", "add_shipping_info", "add_payment_info", "view_item_list",
  "select_promotion", "view_promotion", "add_to_wishlist",
];

// Eventos que no entran en AGG_GA4_EVENTS_HOURLY: los de ecommerce (van a
// los hechos de items y transacciones) y los automáticos de GA4 (cubiertos
// por los agregados de sesiones y páginas).
const AGG_EVENTS_EXCLUDED = [
  "view_item_list", "select_item", "view_item", "add_to_cart", "remove_from_cart",
  "view_cart", "begin_checkout", "add_shipping_info", "add_payment_info", "purchase",
  "refund", "view_promotion", "select_promotion", "add_to_wishlist",
  "page_view", "user_engagement", "session_start", "first_visit", "scroll",
];

// Etiquetas de Dataform (para ejecutar por capas: --tags=ga4_fct)
const TAGS = ["ga4"];

// ---------------------------------------------------------------------
// Validaciones al compilar
// ---------------------------------------------------------------------
(function validate() {
  if (!PROPERTIES.length) throw new Error("config.js: PROPERTIES está vacío");
  if (!/^\d{8}$/.test(START_DATE)) throw new Error(`config.js: start_date '${START_DATE}' no es YYYYMMDD`);
  const custom = new Set(CUSTOM_EVENT_PARAMS.map((p) => p.name));
  for (const a of PAGE_ATTRIBUTES.concat(EVENT_ATTRIBUTES)) {
    if (!custom.has(a)) throw new Error(`config.js: '${a}' no está en CUSTOM_EVENT_PARAMS`);
  }
  if (EVENT_ITEM_ID_PARAM && !custom.has(EVENT_ITEM_ID_PARAM)) {
    throw new Error(`config.js: EVENT_ITEM_ID_PARAM '${EVENT_ITEM_ID_PARAM}' no está en CUSTOM_EVENT_PARAMS`);
  }
  const types = new Set(["string", "int", "double", "decimal"]);
  for (const p of CUSTOM_EVENT_PARAMS.concat(ITEM_PARAMS, USER_PROPERTIES)) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(p.name)) throw new Error(`config.js: nombre de parámetro no válido '${p.name}'`);
    if (!types.has(p.type)) throw new Error(`config.js: tipo '${p.type}' no admitido en '${p.name}'`);
  }
})();

module.exports = {
  properties: PROPERTIES,
  startDate: START_DATE,
  incrementalDays: INCREMENTAL_DAYS,
  lookbackDays: LOOKBACK_DAYS,
  tables,
  schemas,
  customEventParams: CUSTOM_EVENT_PARAMS,
  pageAttributes: PAGE_ATTRIBUTES,
  eventAttributes: EVENT_ATTRIBUTES,
  eventItemIdParam: EVENT_ITEM_ID_PARAM,
  itemParams: ITEM_PARAMS,
  userProperties: USER_PROPERTIES,
  customUrlParams: CUSTOM_URL_PARAMS,
  userIdRegex: USER_ID_REGEX,
  sharedDeviceThreshold: SHARED_DEVICE_THRESHOLD,
  ecommerceEvents: ECOMMERCE_EVENTS,
  aggEventsExcluded: AGG_EVENTS_EXCLUDED,
  tags: TAGS,
};
