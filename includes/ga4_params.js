// =====================================================================
// Parámetros estándar de GA4 (iguales en cualquier implementación).
// Los propios de cada tienda se configuran en includes/config.js.
// =====================================================================

// Parámetros de evento nativos / recomendados de GA4 que se extraen al
// struct event_params de la tabla maestra. [nombre, tipo]
const NATIVE_EVENT_PARAMS = [
  ["ignore_referrer", "string"], ["ga_session_id", "int"], ["ga_session_number", "int"],
  ["batch_page_id", "int"], ["batch_ordering_id", "int"], ["synthetic_bundle", "int"],
  ["engagement_time_msec", "int"], ["engaged_session_event", "int"], ["entrances", "int"],
  ["session_engaged", "string"], ["content_group", "string"], ["content_id", "string"],
  ["content_type", "string"], ["page_location", "string"], ["page_referrer", "string"],
  ["page_title", "string"], ["content", "string"], ["medium", "string"],
  ["campaign", "string"], ["source", "string"], ["term", "string"],
  ["gclid", "string"], ["dclid", "string"], ["srsltid", "string"],
  ["aclid", "string"], ["cp1", "string"], ["anid", "string"],
  ["click_timestamp", "string"], ["campaign_info_source", "string"], ["coupon", "string"],
  ["currency", "string"], ["shipping", "decimal"], ["shipping_tier", "string"],
  ["payment_type", "string"], ["tax", "decimal"], ["transaction_id", "string"],
  ["value", "decimal"], ["item_list_id", "string"], ["item_list_name", "string"],
  ["creative_name", "string"], ["creative_slot", "string"], ["promotion_id", "string"],
  ["promotion_name", "string"], ["item_name", "string"], ["link_classes", "string"],
  ["link_domain", "string"], ["link_id", "string"], ["link_text", "string"],
  ["link_url", "string"], ["outbound", "string"], ["ad_unit_code", "string"],
  ["ad_event_id", "string"], ["exposure_time", "string"], ["reward_type", "string"],
  ["reward_value", "decimal"], ["video_current_time", "decimal"], ["video_duration", "decimal"],
  ["video_percent", "int"], ["video_provider", "string"], ["video_title", "string"],
  ["video_url", "string"], ["method", "string"], ["app_version", "string"],
  ["cancellation_reason", "string"], ["fatal", "string"], ["timestamp", "int"],
  ["firebase_error", "string"], ["firebase_error_value", "string"], ["firebase_screen", "string"],
  ["firebase_screen_class", "string"], ["firebase_screen_id", "string"], ["firebase_previous_screen", "string"],
  ["firebase_previous_class", "string"], ["firebase_previous_id", "string"], ["free_trial", "string"],
  ["message_device_time", "int"], ["message_id", "string"], ["message_name", "string"],
  ["message_time", "int"], ["message_type", "string"], ["topic", "string"],
  ["label", "string"], ["previous_app_version", "string"], ["previous_first_open_count", "int"],
  ["previous_os_version", "string"], ["subscription", "string"], ["updated_with_analytics", "int"],
  ["achievement_id", "string"], ["character", "string"], ["level", "string"],
  ["level_name", "string"], ["score", "decimal"], ["virtual_currency_name", "string"],
  ["success", "string"], ["visible", "string"], ["screen_resolution", "string"],
  ["system_app", "string"], ["system_app_update", "string"], ["product_id", "string"],
  ["price", "decimal"], ["quantity", "decimal"], ["renewal_count", "string"],
  ["previous_gmp_app_id", "string"], ["deferred_analytics_collection", "string"], ["reset_analytics_cause", "string"],
  ["introductory_price", "decimal"], ["file_extension", "string"], ["file_name", "string"],
  ["form_destination", "string"], ["form_id", "string"], ["form_name", "string"],
  ["form_submit_text", "string"], ["group_id", "string"], ["language", "string"],
  ["percent_scrolled", "int"], ["search_term", "string"], ["unconvert_lead_reason", "string"],
  ["disqualified_lead_reason", "string"], ["lead_source", "string"], ["lead_status", "string"],
  ["gclsrc", "string"], ["debug_mode", "string"], ["gad_source", "string"],
  ["gad_campaignid", "string"],
];

// Parámetros de evento que se proyectan fuera de event_params (page.*,
// batch.*) y se quitan del struct en la tabla maestra para no duplicarlos.
const EVENT_PARAMS_PROJECTED = ["batch_ordering_id", "batch_page_id", "page_location", "page_referrer", "page_title"];

// Parámetros de campaña estándar que se leen de la URL (page_location)
const URL_PARAMS = [
  "utm_marketing_tactic", "utm_source_platform", "utm_term", "utm_content", "utm_source",
  "utm_medium", "utm_campaign", "utm_id", "utm_creative_format", "_gl", "gtm_debug",
];

// Identificadores de clic de las plataformas publicitarias
const CLICK_IDS = ["gclid", "dclid", "srsltid", "gbraid", "wbraid", "msclkid"];

// Click ids que GA4 también guarda en collected_traffic_source / event_params
const CLICK_IDS_COLLECTED = ["gclid", "dclid", "srsltid"];

module.exports = {
  NATIVE_EVENT_PARAMS,
  EVENT_PARAMS_PROJECTED,
  URL_PARAMS,
  CLICK_IDS,
  CLICK_IDS_COLLECTED,
};
