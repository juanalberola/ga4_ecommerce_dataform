// =====================================================================
// FUENTES: export de GA4 a BigQuery
// ---------------------------------------------------------------------
// Una declaración por propiedad de config.properties: la tabla comodín
// events_* del dataset analytics_<property_id> (incluye las tablas
// diarias events_YYYYMMDD y las intradía events_intraday_YYYYMMDD).
// La tabla maestra (definitions/master/mst_events.sqlx) las lee con
// ref({database, schema, name: "events_*"}) y filtra por _table_suffix.
// =====================================================================

for (const p of config.properties) {
  declare({
    database: p.sourceProject,
    schema: p.sourceDataset,
    name: "events_*",
    description: `Export de GA4 de la propiedad ${p.propertyId} (${p.shopName})`,
  });
}
