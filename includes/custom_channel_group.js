// =====================================================================
// HOOK OPCIONAL: agrupación de canales propia de cada tienda
// ---------------------------------------------------------------------
// GA4 permite crear grupos de canales personalizados (Administrar >
// Grupos de canales), pero el export de BigQuery no los incluye. Si la
// tienda tiene uno, se replica aquí como un CASE de SQL.
//
// No sustituye a default_channel_grouping: va en columnas aparte
// (custom_channel_group, lnd_custom_channel_group,
// session_custom_channel_group…).
//
// customChannelGroup(f) recibe expresiones SQL:
//   f.source, f.medium, f.campaign: origen de tráfico (pueden ser NULL)
//   f.defaultChannel:               canal por defecto (default_channel_grouping)
//   f.shopName, f.propertyId:       tienda, para reglas distintas por tienda
// y devuelve una expresión SQL de tipo STRING, o null si no hay agrupación
// propia (entonces las columnas quedan a NULL).
// =====================================================================

function customChannelGroup(f) {
  // Sin agrupación propia: columnas a NULL.
  return null;

  // Ejemplo (borrar el return de arriba y adaptar):
  //
  // const src = `lower(coalesce(${f.source}, ''))`;
  // const med = `lower(coalesce(${f.medium}, ''))`;
  // return `case
  //   when ${med} = 'email' then 'CRM'
  //   when ${f.defaultChannel} in ('Paid Search', 'Paid Shopping', 'Cross-network') then 'Search Ads'
  //   when ${f.defaultChannel} = 'Paid Social' then 'Social Ads'
  //   when ${f.defaultChannel} = 'Organic Social' then 'Social'
  //   when ${f.defaultChannel} = 'Direct' then 'Direct'
  //   else 'Other'
  // end`;
  //
  // Reglas distintas por tienda: case ${f.shopName} when 'SHOP_A' then case ... end ... end
}

// Envoltorio que usan los modelos: siempre devuelve una expresión válida
function customChannelGroupSql(f) {
  return customChannelGroup(f) || "cast(null as string)";
}

module.exports = { customChannelGroup, customChannelGroupSql };
