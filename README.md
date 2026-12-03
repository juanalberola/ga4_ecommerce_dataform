# Modelo en estrella GA4 para Dataform

Proyecto de Dataform que convierte el export de GA4 a BigQuery en un modelo en estrella
(dimensiones, hechos y agregados por hora) para cualquier ecommerce. Todo lo que cambia
de una tienda a otra está en **un solo sitio**: `includes/config.js` (más las fechas de
`workflow_settings.yaml`).

## Estructura

```
workflow_settings.yaml          proyecto / dataset de destino, versión de Dataform y vars de fechas
includes/
  config.js                     CONFIGURACIÓN: propiedades GA4, prefijos, parámetros propios…
  helpers.js                    claves hash, filtros de fecha, zona horaria, desanidado de parámetros
  channel_grouping.js           grupo de canales predeterminado de GA4 (reglas oficiales de Google)
  custom_channel_group.js       HOOK opcional: agrupación de canales propia (vacío por defecto)
  source_categories.js          lista oficial de Google de categorías de fuente (819 fuentes)
  ga4_params.js                 parámetros estándar de GA4 (nativos, UTM, click ids)
  agg_helpers.js                joins comunes de los agregados con las dimensiones de canal
definitions/
  sources/                      declaraciones del export (events_*) y tabla de categorías de fuente
  master/                       MST_GA4_EVENTS: tabla maestra de eventos
  intermediate/                 sesiones, pedidos, líneas de pedido, items de eventos, usuarios
  dim/                          dimensiones
  fct/                          hechos
  agg/                          agregados por hora y vista del embudo
  assertions/                   tests de unicidad, no nulos y relaciones
```

## Tablas

Los nombres son `prefijo de la capa + nombre`; los prefijos (y el dataset de cada capa)
se cambian en `config.js > LAYERS`. Con los valores por defecto:

| Capa | Tabla | Grano | Carga |
|---|---|---|---|
| source | `REF_GA4_SOURCE_CATEGORIES` | fuente | completa |
| master | `MST_GA4_EVENTS` | evento | incremental (ventana) |
| intermediate | `INT_GA4_SESSIONS` | sesión | incremental (ventana) |
| intermediate | `INT_GA4_TRANSACTIONS` | pedido (purchase deduplicado) | incremental (ventana) |
| intermediate | `INT_GA4_TRANSACTION_ITEMS` | línea de pedido | incremental (ventana) |
| intermediate | `INT_GA4_EVENT_ITEMS` | item de evento de ecommerce | incremental (ventana) |
| intermediate | `INT_GA4_USERS_CORE` | navegador × user_id | incremental (merge) |
| dim | `DIM_GA4_DATE` | día | completa |
| dim | `DIM_GA4_SHOP` | stream | completa |
| dim | `DIM_GA4_USER` | navegador por tienda | completa |
| dim | `DIM_GA4_USER_PSEUDO_BRIDGE` | navegador ↔ user_id | completa |
| dim | `DIM_GA4_GEO` | combinación geográfica | incremental (merge) |
| dim | `DIM_GA4_DEVICE` | categoría / SO / navegador | incremental (merge) |
| dim | `DIM_GA4_PAGE` | hostname + path | incremental (merge) |
| dim | `DIM_GA4_PRODUCT` | tienda + item_id | incremental (merge) |
| dim | `DIM_GA4_TRAFFIC_SOURCE` | origen (nuestra atribución) | completa |
| dim | `DIM_GA4_TRAFFIC_SOURCE_GA4` | origen según GA4 | completa |
| fct | `FCT_GA4_SESSIONS`, `FCT_GA4_EVENTS`, `FCT_GA4_TRANSACTIONS`, `FCT_GA4_TRANSACTION_ITEMS`, `FCT_GA4_EVENT_ITEMS` | sesión / evento / pedido / línea / item | incremental (ventana) |
| agg | `AGG_GA4_SESSIONS_HOURLY`, `AGG_GA4_PAGE_VIEWS_HOURLY`, `AGG_GA4_EVENTS_HOURLY`, `AGG_GA4_TRANSACTIONS_HOURLY` | hora local × atributos | incremental (ventana) |
| agg | `AGG_GA4_FUNNEL_HOURLY` | hora × paso del embudo | vista |

### Decisiones de diseño

- **Claves hash INT64** (`farm_fingerprint` de los valores unidos con `|`, NULL como
  `'(null)'`). La dimensión y el hecho llaman a la misma función de `helpers.js`
  (`geoKey`, `deviceKey`, `channelKey`, `ga4ChannelKey`, `pageKey`, `productKey`,
  `pseudoUserKey`), así que las FK se calculan sin joins.
- **Atribución en tres papeles por sesión**:
  1. *Origen de la sesión* (`session_source`): primer origen no vacío de la sesión.
  2. *Last non-direct* (`last_non_direct_traffic_source`): si la sesión no trae origen,
     el último origen no vacío de las sesiones del mismo navegador y tienda en los
     `lookback_days` anteriores (90 por defecto); si no hay ninguno, `Direct`. En
     incremental, la historia se lee de `INT_GA4_SESSIONS.session_last_source` (último
     origen de cada sesión), no de los eventos.
  3. *Atribución de GA4* tal cual la envía (`session_traffic_source_last_click`), en una
     dimensión aparte con columnas `session_*_ga4`.
  Las columnas de `DIM_GA4_TRAFFIC_SOURCE` llevan el prefijo `session_`.
- **`default_channel_grouping`** sigue las reglas oficiales de Google y el orden del grupo
  predeterminado de GA4 (Direct, Cross-network, Paid Shopping, Paid Search, Paid Social,
  Paid Video, Paid Other, Display, Organic Shopping, Organic Social, Organic Video,
  Organic Search, Email, Affiliates, Referral, Audio, SMS, Mobile Push Notifications,
  AI Assistant; si no, Unassigned). AI Assistant se detecta por la fuente y se excluye de
  Referral. Las categorías de fuente salen de la lista oficial de Google
  (`REF_GA4_SOURCE_CATEGORIES`).
- **Claves de página**: `page_key`, `landing_page_key` y `exit_page_key` son NULL cuando
  falta hostname o path (la dimensión de páginas no tiene esas filas).
- **Compras sin consentimiento**: no tienen `user_pseudo_id`, sesión ni canal, pero sí
  geografía y dispositivo (del evento purchase); `has_consent = false`. Entran en
  `FCT_GA4_TRANSACTIONS` y en `AGG_GA4_TRANSACTIONS_HOURLY`.
- **Agregados medidos** para no multiplicar filas: no van a nivel de URL ni de producto
  por hora. Los distintos (sesiones, usuarios, clientes) llevan además un sketch HLL
  (`hll_count.init`), que sí se puede sumar entre filas con `hll_count.merge`.
- **Coste**: todas las tablas particionadas exigen filtro de partición
  (`requirePartitionFilter`) y todas las lecturas filtran por fecha. Para contar items
  se cuenta un solo campo (`count(i.item_id)`), nunca `array_length(items)`, que lee el
  array entero.

## Configuración

### `workflow_settings.yaml`

- `defaultProject`, `defaultLocation`, `defaultDataset`, `defaultAssertionDataset`:
  dónde se crean las tablas. La ubicación debe ser la del dataset del export.
- `vars` (se pueden sobrescribir con `--vars=clave=valor`):
  - `start_date`: primer día que se carga (`YYYYMMDD`).
  - `incremental_days`: días que se reprocesan en cada ejecución (hoy y los N
    anteriores). GA4 puede seguir actualizando la tabla diaria hasta 72 h después; 3 es el
    mínimo razonable.
  - `lookback_days`: ventana del last non-direct (GA4 usa 90).

### `includes/config.js`

| Constante | Qué es |
|---|---|
| `PROPERTIES` | Propiedades GA4: `propertyId`, `shopName`, `brand`, `timezone` (la de la propiedad en GA4, la de `event_date`), `sourceProject` y `sourceDataset` del export. Una rama UNION ALL por propiedad. |
| `LAYERS` | Dataset (`schema`, `null` = el de por defecto) y prefijo de nombre por capa. |
| `CUSTOM_EVENT_PARAMS` | Parámetros de evento propios `{name, type}` (`string`, `int`, `double`, `decimal`). Van al struct `event_params_custom` de la maestra y como columnas en `FCT_GA4_EVENTS`. |
| `PAGE_ATTRIBUTES` | Parámetros propios que describen la página: atributos de `DIM_GA4_PAGE` y dimensiones de `AGG_GA4_PAGE_VIEWS_HOURLY`. |
| `EVENT_ATTRIBUTES` | Parámetros propios por los que se agrupa `AGG_GA4_EVENTS_HOURLY` (ojo con la cardinalidad). |
| `EVENT_ITEM_ID_PARAM` | Parámetro propio con el producto del evento. `null` = el `item_id` del array `items` cuando el evento tiene un único producto. |
| `ITEM_PARAMS` | Parámetros de item propios (`item_params`): struct en las tablas de items y columnas en sus hechos. |
| `USER_PROPERTIES` | Propiedades de usuario: struct `user_properties` en la maestra. |
| `CUSTOM_URL_PARAMS` | Parámetros de URL propios: struct `url_params_custom`. |
| `USER_ID_REGEX` | Formato válido de `user_id`; el resto pasa a NULL. `null` = cualquier valor no vacío. |
| `SHARED_DEVICE_THRESHOLD` | Nº de `user_id` a partir del cual un navegador es "compartido". |
| `ECOMMERCE_EVENTS`, `AGG_EVENTS_EXCLUDED` | Listas estándar de GA4; normalmente no hay que tocarlas. |

La compilación falla con un mensaje claro si un atributo no está en
`CUSTOM_EVENT_PARAMS`, si un tipo no es válido o si un parámetro propio choca con una
columna fija de un hecho.

### Agrupación de canales propia (`includes/custom_channel_group.js`)

GA4 permite grupos de canales personalizados, pero el export no los trae. Si la tienda
tiene uno, se escribe como un `CASE` en `customChannelGroup()` (hay un ejemplo comentado;
admite reglas distintas por tienda con `shopName`). Sale en `custom_channel_group`,
`lnd_custom_channel_group`, `session_custom_channel_group(_ga4)` y en los agregados. Por
defecto devuelve `null` y esas columnas quedan a NULL.

## Orden de carga

Dataform resuelve el orden con las dependencias (`ref`), pero conviene conocerlo:

1. **sources**: declaraciones del export y `REF_GA4_SOURCE_CATEGORIES`.
2. **master**: `MST_GA4_EVENTS`.
3. **intermediate**: `INT_GA4_SESSIONS` (necesita la maestra y las categorías de fuente) →
   `INT_GA4_TRANSACTIONS` → `INT_GA4_TRANSACTION_ITEMS`; `INT_GA4_EVENT_ITEMS` e
   `INT_GA4_USERS_CORE` desde la maestra.
4. **dim**: fecha, tienda (de sesiones), usuario y puente (de `USERS_CORE` y pedidos),
   geo / dispositivo / página (de la maestra), producto (de items de eventos y líneas de
   pedido), orígenes de tráfico (de sesiones).
5. **fct**: sesiones, eventos y pedidos; después líneas de pedido (usa las claves de
   `FCT_GA4_TRANSACTIONS`) e items de eventos (usa las de `FCT_GA4_EVENTS`).
6. **agg**: agregados por hora (hechos + dimensiones de canal, dispositivo y geo) y la
   vista del embudo sobre el de sesiones.
7. **assertions**.

Etiquetas para ejecutar por capas: `ga4` (todo), `ga4_source`, `ga4_master`,
`ga4_intermediate`, `ga4_dim`, `ga4_fct`, `ga4_agg`, `ga4_assertions`.

```bash
dataform compile
dataform run --dry-run                       # ver el SQL sin ejecutar
dataform run --full-refresh                  # primera carga (desde start_date)
dataform run                                 # diaria: reprocesa la ventana
dataform run --tags=ga4_fct --include-deps   # una capa con sus dependencias
dataform run --tags=ga4_assertions           # solo los tests
```

### Incremental en Dataform

Dataform no tiene `insert_overwrite`. Las tablas particionadas lo replican así: en
`pre_operations`, solo cuando `incremental()`, se borran las particiones de la ventana
(`fecha >= current_date() - incremental_days`) y la consulta incremental vuelve a insertar
esa ventana. Las filas que desaparecen del origen también desaparecen del destino. El
borrado y la inserción no son atómicos: si la inserción falla, basta con volver a
ejecutar.

Las tablas sin partición que acumulan historia (`INT_GA4_USERS_CORE` y las dimensiones
geo, dispositivo, página y producto) usan `uniqueKey` (MERGE) y combinan lo nuevo con lo
ya guardado (primera / última fecha vista, último valor no nulo de cada atributo).

`INT_GA4_SESSIONS` e `INT_GA4_TRANSACTIONS` leen su propia tabla (`self()`) en incremental
para la historia del last non-direct y de los acumulados por cliente.

Para recargar todo (por ejemplo, tras cambiar `config.js`): `dataform run --full-refresh`.

### Tests (assertions)

`definitions/assertions/ga4_assertions.js` genera, a partir de una tabla de reglas:
unicidad de la clave, no nulos y relaciones de cada FK con su dimensión. En las tablas
particionadas solo se comprueban las particiones de la ventana incremental. Para añadir
reglas basta con editar `SPECS`.

## Cómo adaptarlo a otro ecommerce

1. **Destino**: en `workflow_settings.yaml`, `defaultProject`, `defaultLocation` (la del
   export) y los datasets.
2. **Propiedades**: en `config.js > PROPERTIES`, una entrada por propiedad con su ID,
   nombre de tienda, zona horaria (Administrar > Configuración de la propiedad) y
   proyecto / dataset del export.
3. **Fechas**: `start_date` e `incremental_days` en `workflow_settings.yaml`.
4. **Parámetros propios** (opcional): mirar qué parámetros envía la implementación, por
   ejemplo:
   ```sql
   select ep.key, count(*) as n
   from `proyecto.analytics_XXXX.events_*`, unnest(event_params) ep
   where _table_suffix = format_date('%Y%m%d', date_sub(current_date(), interval 1 day))
   group by 1 order by 2 desc
   ```
   Añadir a `CUSTOM_EVENT_PARAMS` los que no estén en `includes/ga4_params.js`, y elegir
   cuáles son `PAGE_ATTRIBUTES` y `EVENT_ATTRIBUTES`. Igual con `item_params`
   (`ITEM_PARAMS`) y `user_properties` (`USER_PROPERTIES`).
5. **user_id**: si la tienda envía rellenos (`'UNKNOWN'`, `'0'`…), fijar `USER_ID_REGEX`
   con el formato real.
6. **Agrupación de canales propia** (opcional): `custom_channel_group.js`.
7. **Nombres** (opcional): prefijos y datasets por capa en `config.js > LAYERS`.
8. `dataform compile` y, la primera vez, `dataform run --full-refresh`.

## Puesta en producción en Google Cloud

Lo habitual es usar **Dataform en BigQuery** (servicio gestionado de Google Cloud): el
código vive en un repositorio Git, Dataform lo compila a partir de una rama y ejecuta el
flujo con una programación. No hace falta ningún servidor.

En los ejemplos, `PROYECTO` es el proyecto de Google Cloud donde se crean las tablas,
`PROYECTO_EXPORT` el del export de GA4 (puede ser el mismo) y `REGION` la ubicación del
dataset del export (por ejemplo `EU` o `europe-west1`).

### 1. Preparar el proyecto

```bash
gcloud config set project PROYECTO
gcloud services enable dataform.googleapis.com bigquery.googleapis.com secretmanager.googleapis.com
```

En `workflow_settings.yaml`, `defaultProject: PROYECTO` y `defaultLocation: REGION`. La
ubicación tiene que ser la misma que la del dataset `analytics_<property_id>`: BigQuery
no permite consultas entre ubicaciones distintas. Dataform crea los datasets de destino
si no existen.

### 2. Cuenta de servicio para las ejecuciones

Conviene que el flujo se ejecute con una cuenta de servicio propia, con los permisos
justos:

```bash
gcloud iam service-accounts create dataform-ga4 --display-name="Dataform GA4"
SA=dataform-ga4@PROYECTO.iam.gserviceaccount.com

# Lanzar trabajos de BigQuery y crear / modificar tablas en el proyecto de destino
gcloud projects add-iam-policy-binding PROYECTO --member="serviceAccount:$SA" --role="roles/bigquery.jobUser"
gcloud projects add-iam-policy-binding PROYECTO --member="serviceAccount:$SA" --role="roles/bigquery.dataEditor"

# Leer el export de GA4 (si está en otro proyecto, en ese proyecto)
gcloud projects add-iam-policy-binding PROYECTO_EXPORT --member="serviceAccount:$SA" --role="roles/bigquery.dataViewer"
```

Para limitar más los permisos, `dataEditor` y `dataViewer` se pueden dar solo sobre los
datasets de destino y del export (BigQuery > dataset > Compartir) en lugar de sobre el
proyecto.

El agente de servicio de Dataform
(`service-NUMERO_PROYECTO@gcp-sa-dataform.iam.gserviceaccount.com`, se crea al activar la
API) necesita poder actuar como esa cuenta:

```bash
NUM=$(gcloud projects describe PROYECTO --format="value(projectNumber)")
gcloud iam service-accounts add-iam-policy-binding $SA \
  --member="serviceAccount:service-$NUM@gcp-sa-dataform.iam.gserviceaccount.com" \
  --role="roles/iam.serviceAccountTokenCreator"
```

Las personas que configuren las programaciones necesitan además
`roles/iam.serviceAccountUser` sobre esa cuenta, y `roles/dataform.editor` (o
`roles/dataform.admin`) en el proyecto.

### 3. Repositorio Git

1. Subir esta carpeta a un repositorio Git (GitHub, GitLab, Bitbucket o Azure DevOps).
2. Guardar un token de acceso del repositorio en Secret Manager:
   ```bash
   printf '%s' 'TOKEN' | gcloud secrets create dataform-git-token --data-file=-
   gcloud secrets add-iam-policy-binding dataform-git-token \
     --member="serviceAccount:service-$NUM@gcp-sa-dataform.iam.gserviceaccount.com" \
     --role="roles/secretmanager.secretAccessor"
   ```
3. En la consola: **BigQuery > Dataform > Crear repositorio**, en la misma `REGION`, con la
   cuenta de servicio `dataform-ga4`. Después, **Configuración > Conectar con Git**: URL
   HTTPS del repositorio, rama por defecto (`main`) y el secreto `dataform-git-token`.

El repositorio también se puede crear con Terraform (`google_dataform_repository`) si el
resto de la infraestructura se gestiona así.

### 4. Desarrollo y producción separados

- **Desarrollo**: cada persona trabaja en un *espacio de trabajo* de Dataform (una rama).
  En la configuración del repositorio, en *Anulaciones de compilación de espacios de
  trabajo*, poner un sufijo de dataset (por ejemplo `_dev`) para que las pruebas escriban
  en `ga4_dw_dev` y no en producción. Con `start_date` reciente en `--vars` las pruebas
  salen baratas.
- **Producción**: lo que esté en la rama `main`.

### 5. Configuración de versión (release)

**Dataform > repositorio > Versiones y programación > Crear configuración de versión**:

- Referencia de Git: `main`.
- Frecuencia de compilación: diaria, un poco antes de la ejecución (por ejemplo
  `0 8 * * *`), para que la ejecución use el código más reciente de `main`.
- Variables de compilación (opcional): las de `workflow_settings.yaml` que cambien en
  producción, por ejemplo `incremental_days`.

### 6. Primera carga

Desde la configuración de versión, **Iniciar ejecución** con todas las acciones y la
opción **Ejecutar con actualización completa** (*full refresh*). Carga todo desde
`start_date`; con muchos meses de datos puede tardar y es la ejecución más cara.
Conviene revisar antes el coste con `dataform run --dry-run` o una ejecución de prueba
con `start_date` reciente.

### 7. Programación diaria (configuración de flujo de trabajo)

**Crear configuración de flujo de trabajo**:

- Configuración de versión: la del paso 5.
- Frecuencia: después de que llegue la tabla diaria del export, que suele estar
  disponible a primera hora del día siguiente en la zona horaria de la propiedad. Por
  ejemplo `0 9 * * *` con la zona horaria de la tienda. Como cada ejecución reprocesa
  `incremental_days` días, un retraso del export se corrige en la ejecución siguiente.
- Acciones: etiqueta `ga4` (incluye las assertions). Para separar la carga de los tests se
  pueden crear dos configuraciones: una con las etiquetas de carga y otra, después, con
  `ga4_assertions`.
- Cuenta de servicio: `dataform-ga4`.
- Sin *full refresh*: las ejecuciones diarias son incrementales.

Para tener datos del día en curso (tablas intradía), se puede añadir una segunda
programación más frecuente, por ejemplo cada hora, con la misma etiqueta. La ventana
incremental incluye el día de hoy.

### 8. Supervisión y alertas

- Cada ejecución aparece en **Dataform > Ejecuciones de flujos de trabajo**, con el SQL y
  el error de cada acción. Si una assertion falla, la ejecución queda como fallida.
- Las ejecuciones se registran en Cloud Logging. Para recibir un aviso cuando una falle,
  crear una alerta basada en registros (Logging > Crear alerta) con un filtro como:
  ```
  resource.type="dataform.googleapis.com/Repository"
  jsonPayload.terminalState="FAILED"
  ```
  y un canal de notificación (correo, Slack…).
  Antes de crear la alerta, comprobar el filtro en el Explorador de registros con una
  ejecución fallida de prueba: los nombres de los campos pueden cambiar.
- Coste: en BigQuery > Historial de trabajos, o en
  `region-REGION.INFORMATION_SCHEMA.JOBS` filtrando por la cuenta de servicio
  `dataform-ga4`.

### 9. Cambios posteriores

- Cambios de lógica: rama → espacio de trabajo de desarrollo → *pull request* → `main`.
  La siguiente compilación de la versión los recoge.
- Si el cambio afecta a columnas de tablas incrementales (añadir un parámetro en
  `config.js`, por ejemplo), la inserción incremental puede fallar porque el esquema de
  la tabla ya existente no coincide. Hay que ejecutar las tablas afectadas, y las que
  dependen de ellas, con *full refresh*, o añadir antes la columna a la tabla con
  `ALTER TABLE … ADD COLUMN`.
- Si la ventana incremental se queda corta (por ejemplo, tras varios días sin ejecutar),
  basta con una ejecución con `incremental_days` mayor en las variables de compilación,
  sin necesidad de *full refresh*.

### Alternativa: CLI en un contenedor

Si no se quiere usar el servicio gestionado, la CLI se puede ejecutar en Cloud Run Jobs,
Cloud Build o Composer, programada con Cloud Scheduler:

```bash
npm install -g @dataform/cli@3.2.0
dataform init-creds        # genera .df-credentials.json (no subirlo al repositorio)
dataform run --tags=ga4
```

La cuenta de servicio del contenedor necesita los mismos roles de BigQuery del paso 2.
