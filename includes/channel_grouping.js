// =====================================================================
// defaultChannelGrouping(ts, category)
// ---------------------------------------------------------------------
// Réplica del "Grupo de canales predeterminado" de GA4 para el tráfico
// etiquetado a mano (UTM / parámetros de campaña / referrer).
//
// Fuentes:
//   - Reglas: https://support.google.com/analytics/answer/9756891
//     (apartado de tráfico manual).
//   - Orden: el del grupo predeterminado tal como aparece en la propiedad
//     (Administrar > Grupos de canales), que difiere de la página de ayuda
//     en dos puntos: Paid Other va antes que Display (el medio cpm cae en
//     Paid Other) y AI Assistant es el último.
//
// Parámetros:
//   ts:       ruta de un struct con source, medium, campaign, term, content,
//             campaign_id (valores ya en minúsculas).
//   category: expresión con la categoría de la fuente (SOURCE_CATEGORY_SEARCH /
//             SHOPPING / SOCIAL / VIDEO) de la tabla de categorías de fuente.
//
// Gana la primera regla que se cumple. Las regex no distinguen mayúsculas.
// Solo reglas de Google (sin añadidos propios); la única adaptación es la
// detección de AI Assistant por la fuente (ver abajo). Para agrupaciones
// propias de cada tienda está includes/custom_channel_group.js.
//
// Lo que no se puede replicar: la clasificación de Google Ads por tipo de
// red / campaña (Performance Max → Cross-network, campañas Shopping →
// Paid Shopping…). Ese dato no llega al export de eventos; para Google Ads
// la referencia es la atribución de GA4 (DIM_GA4_TRAFFIC_SOURCE_GA4).
//
// AI Assistant: GA4 reescribe el medio a 'ai-assistant' cuando el referrer
// es un asistente de IA. Aquí se detecta por la fuente (AI_ASSISTANT_SOURCE_REGEX)
// y esas fuentes se excluyen de Referral, para que el resultado sea el mismo
// aunque AI Assistant se evalúe el último.
// =====================================================================

const AI_ASSISTANT_SOURCE_REGEX =
  ".*(chatgpt|chat-gpt|chat.openai|chatgpt.com|openai|platform.openai|api.openai|openai.com|copilot|copilot.microsoft.com|githubcopilot|edgepilot|edgeservices|edgeservices.bing.co|grok.x.ai|gemini|gemini.google.com|bard|bard.google.com|gpt|gpt-?4|gpt-?3.5|claude|claude.ai|anthropic|iask.ai|nimble.ai|neeva|neeva.com|neevamind.ai|writesonic|writesonic.com|aitastic.app|copy.ai|chat-gpt.org|bnngpt|you.com|poe.com|phind.com|pi.ai|huggingface|huggingface.co|meta.ai|runwayml.com|elevenlabs.io|midjourney.com|replicate.com|stable-diffusion.com|dall-e.com|deepseek|deepseek.com|quillbot|blackbox|jasper|mistral|mistral.ai|perplexity|perplexity.ai|outrider.ai).*";

function defaultChannelGrouping(ts, category) {
  const src = `coalesce(${ts}.source, '')`;
  const med = `coalesce(${ts}.medium, '')`;
  const camp = `coalesce(${ts}.campaign, '')`;
  const cat = `coalesce(${category}, '')`;
  const paidMedium = `regexp_contains(${med}, r'(?i)^(.*cp.*|ppc|retargeting|paid.*)$')`;
  const shopCampaign = `regexp_contains(${camp}, r'(?i)^(.*(([^a-df-z]|^)shop|shopping).*)$')`;
  const aiSource = `regexp_contains(${src}, r'(?i)^(?:${AI_ASSISTANT_SOURCE_REGEX})$')`;

  return `case
    -- 1. Direct: (direct) / (none) | (not set). El tráfico directo llega
    --    sin ningún dato de origen (equivale a (direct)).
    when coalesce(${ts}.source, ${ts}.medium, ${ts}.campaign,
                  ${ts}.term, ${ts}.content, ${ts}.campaign_id) is null
      or (lower(${src}) = '(direct)' and lower(${med}) in ('(none)', '(not set)'))
        then 'Direct'

    -- 2. Cross-network: campaña contiene "cross-network"
    when strpos(lower(${camp}), 'cross-network') > 0
        then 'Cross-network'

    -- 3. Paid Shopping: (fuente de shopping o campaña de shopping) y medio de pago
    when (${cat} = 'SOURCE_CATEGORY_SHOPPING' or ${shopCampaign})
     and ${paidMedium}
        then 'Paid Shopping'

    -- 4. Paid Search: fuente de búsqueda y medio de pago
    when ${cat} = 'SOURCE_CATEGORY_SEARCH' and ${paidMedium}
        then 'Paid Search'

    -- 5. Paid Social: fuente social y medio de pago
    when ${cat} = 'SOURCE_CATEGORY_SOCIAL' and ${paidMedium}
        then 'Paid Social'

    -- 6. Paid Video: fuente de vídeo y medio de pago
    when ${cat} = 'SOURCE_CATEGORY_VIDEO' and ${paidMedium}
        then 'Paid Video'

    -- 7. Paid Other: medio de pago que no encaja en los anteriores
    when ${paidMedium}
        then 'Paid Other'

    -- 8. Display
    when lower(${med}) in ('display', 'banner', 'expandable', 'interstitial', 'cpm')
        then 'Display'

    -- 9. Organic Shopping: fuente de shopping o campaña de shopping
    when ${cat} = 'SOURCE_CATEGORY_SHOPPING' or ${shopCampaign}
        then 'Organic Shopping'

    -- 10. Organic Social
    when ${cat} = 'SOURCE_CATEGORY_SOCIAL'
      or lower(${med}) in ('social', 'social-network', 'social-media', 'sm', 'social network', 'social media')
        then 'Organic Social'

    -- 11. Organic Video
    when ${cat} = 'SOURCE_CATEGORY_VIDEO'
      or regexp_contains(${med}, r'(?i)^(.*video.*)$')
        then 'Organic Video'

    -- 12. Organic Search
    when ${cat} = 'SOURCE_CATEGORY_SEARCH' or lower(${med}) = 'organic'
        then 'Organic Search'

    -- 13. Email: fuente o medio exactamente email / e-mail / e_mail / e mail
    when lower(${src}) in ('email', 'e-mail', 'e_mail', 'e mail')
      or lower(${med}) in ('email', 'e-mail', 'e_mail', 'e mail')
        then 'Email'

    -- 14. Affiliates
    when lower(${med}) = 'affiliate'
        then 'Affiliates'

    -- 15. Referral (sin los asistentes de IA: ver AI Assistant)
    when lower(${med}) in ('referral', 'app', 'link') and not ${aiSource}
        then 'Referral'

    -- 16. Audio
    when lower(${med}) = 'audio'
        then 'Audio'

    -- 17. SMS
    when lower(${src}) = 'sms' or lower(${med}) = 'sms'
        then 'SMS'

    -- 18. Mobile Push Notifications
    when regexp_contains(${med}, r'(?i)(push$|mobile|notification)')
      or lower(${src}) = 'firebase'
        then 'Mobile Push Notifications'

    -- 19. AI Assistant: medio ai-assistant o referrer de un asistente de IA
    when lower(${med}) = 'ai-assistant' or ${aiSource}
        then 'AI Assistant'

    else 'Unassigned'
  end`;
}

module.exports = { AI_ASSISTANT_SOURCE_REGEX, defaultChannelGrouping };
