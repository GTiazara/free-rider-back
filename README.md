# logposemap-back

API backend NestJS de **LogPoseMap** (version `0.3.2`).

## Endpoints

- `GET /health` : état du service, version (`0.3.2`), fournisseur de géocodage et fournisseur de routage configurés.
- `GET /geocoding/search?q=<texte>&limit=<1..10>&lat=<opt>&lon=<opt>&lang=fr` : recherche normalisée d'adresses via `Photon` (par défaut) ou `Nominatim`.
- `GET /routing/route?fromLat=<...>&fromLon=<...>&toLat=<...>&toLon=<...>&profile=car|motorcycle|bicycle|pedestrian&alternatives=0..2&avoidHighways=<true|false>&avoidTolls=<true|false>&avoidFerries=<true|false>&traffic=<true|false>` : calcul d'itinéraires et d'alternatives via `Valhalla` (par défaut), avec options d'évitement des autoroutes, péages et bacs, prise en compte du trafic et étapes de guidage normalisées (`steps`).

Exemple :

```bash
curl "http://localhost:3000/routing/route?fromLat=45.7578&fromLon=4.832&toLat=45.7719&toLon=4.8902&profile=car&alternatives=2&avoidHighways=true&avoidTolls=true&avoidFerries=true&traffic=true"
```

Réponse normalisée :

```json
{
  "routes": [
    {
      "id": "primary",
      "profile": "car",
      "distanceMeters": 17407,
      "durationSeconds": 1565,
      "geometry": [{ "lat": 45.7578, "lon": 4.832 }],
      "steps": [
        {
          "index": 0,
          "instruction": "Conduisez vers le nord sur Rue de la République.",
          "verbalInstruction": "Conduisez vers le nord sur Rue de la République.",
          "distanceMeters": 850,
          "durationSeconds": 95,
          "geometryIndex": 0,
          "endGeometryIndex": 12,
          "streetNames": ["Rue de la République"],
          "maneuverType": 1,
          "roundaboutExitCount": null,
          "lanes": [],
          "speedLimitKmh": 50
        }
      ],
      "speedLimits": [
        { "startGeometryIndex": 0, "endGeometryIndex": 12, "speedLimitKmh": 30 },
        { "startGeometryIndex": 12, "endGeometryIndex": 40, "speedLimitKmh": 50 }
      ]
    }
  ]
}
```

- `profile` vaut `car` par défaut (`auto` côté Valhalla) ; `motorcycle`, `bicycle` et `pedestrian` sont également pris en charge.
- `alternatives` vaut `2` par défaut (bornes `0..2`) ; les alternatives portent les identifiants `alternate-1`, `alternate-2`.
- `avoidHighways`, `avoidTolls`, `avoidFerries` et `traffic` sont des booléens stricts (`true`/`false`, insensibles à la casse) valant `false` par défaut ; toute autre valeur (`1`, `0`, `yes`, vide…) produit `400`. L'adaptateur Valhalla transmet `costing_options` selon le profil : `use_highways`, `use_tolls` et `use_ferry` à `0` pour Voiture et Moto ; `use_ferry` à `0` uniquement pour Vélo et Piéton (les options non pertinentes sont ignorées).
- `traffic=true` n'affecte que les profils motorisés (`car`, `motorcycle`) : l'adaptateur ajoute `date_time: { "type": 1, "value": "AAAA-MM-JJTHH:mm" }` à l'heure locale du serveur (horloge injectable). Le paramètre est ignoré pour `bicycle` et `pedestrian` (aucun `date_time` envoyé).
- `steps` est dérivée des `maneuvers` Valhalla (`turn_lanes: true`, multi-segments) : `index`, `instruction`, `verbalInstruction`, `distanceMeters`, `durationSeconds`, `geometryIndex`, `endGeometryIndex`, `streetNames`, `maneuverType`, `roundaboutExitCount`, `lanes` (`directions`, `valid`, `active`) et `speedLimitKmh` (limite agrégée de l'étape, repli). Les manœuvres absentes ou malformées sont ignorées sans invalider l'itinéraire ; `steps` peut être vide.
- `speedLimits` (optionnel, `0.3.2`) expose les portions homogènes de limitation de vitesse extraites des arêtes `trace_attributes` Valhalla (`{ startGeometryIndex, endGeometryIndex, speedLimitKmh }` en indices globaux de la géométrie, arêtes contiguës de même limite fusionnées, trous conservés, limites valides `0 < speed_limit ≤ 300`, omis si vide). La limite d'étape `speedLimitKmh` reste fournie comme repli.
- La version `0.4.0` de LogPoseMap est une version purement frontend : le backend reste en `0.3.2`, sans nouvelle route ni changement de logique métier. Côté backend, la version applicative est portée par une seule variable, `APP_VERSION` (`src/config/appVersion.ts`), indépendante de la version du frontend : la variable d'environnement `APP_VERSION` est prioritaire, sinon la version de `package.json` du backend est utilisée. Elle alimente à la fois `GET /health` et le User-Agent par défaut (`LogPoseMap/<version> (https://logposemap.local)`). Les variables `GEOCODING_USER_AGENT`/`ROUTING_USER_AGENT` restent des surcharges optionnelles (laisser vide pour utiliser le défaut ; `.env.production.example` fixe le domaine public de contact). Les fichiers audio du lecteur de musique restent sur l'appareil et ne transitent jamais par l'API.
- Erreurs : `400` pour des paramètres invalides, `422` lorsqu'aucun itinéraire n'est calculable, `502` si le fournisseur est indisponible ou renvoie une réponse inexploitable, `504` en cas de dépassement de `ROUTING_TIMEOUT_MS`. Les réponses ne contiennent jamais de trace technique interne.
- Le fournisseur est isolé derrière le contrat `RoutingProvider` (`src/routing/routing.types.ts`) et l'adaptateur `ValhallaRoutingAdapter` (`src/routing/adapters/valhalla-routing.adapter.ts`) : le contrôleur, le DTO et le service ne dépendent pas de Valhalla.

En production derrière Traefik, l'API est publiée sous le préfixe `/api` (par exemple `https://logposemapback.skippylab.com/api/health` ou `/api/routing/route`) : le middleware `stripPrefix` retire `/api` avant de transmettre la requête au conteneur, qui continue d'exposer `/health`, `/geocoding/search` et `/routing/route`.

## Sources des données

Le backend ne stocke aucune donnée de lieux ni de cartes : il relaie en direct les fournisseurs externes configurés (aucune base PostgreSQL/PostGIS ni Valkey utilisée pour ces données ; le cache est en mémoire).

| Donnée | Fournisseur et lien | Configuration par défaut |
| --- | --- | --- |
| Stations-service, adresses et lieux | [Photon](https://photon.komoot.io) (géocodeur OpenStreetMap, [projet](https://github.com/komoot/photon)) ou [Nominatim](https://nominatim.openstreetmap.org) ([politique d'usage](https://operations.osmfoundation.org/policies/nominatim/)) — données © [contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright) | `GEOCODING_PROVIDER=photon`, `GEOCODING_BASE_URL=https://photon.komoot.io` |
| Itinéraires, manœuvres, options d'évitement, limitations de vitesse (`trace_attributes`) et trafic estimé (`date_time`) | [Valhalla](https://valhalla1.openstreetmap.de) ([projet](https://valhalla.github.io/valhalla/), données © [contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright)) | `ROUTING_PROVIDER=valhalla`, `ROUTING_BASE_URL=https://valhalla1.openstreetmap.de` |

Les fonds de carte (OpenFreeMap / OpenMapTiles / OpenStreetMap) sont chargés directement par le frontend ; voir le [README racine](../README.md#sources-des-données) pour le tableau complet des sources et des liens.

## Variables d'environnement

Copier `.env.example` vers `.env` pour le développement local et adapter si besoin :

- `PORT` (défaut `3000`)
- `APP_VERSION` (version applicative du backend, indépendante du frontend ; vide = version de `package.json`)
- `CORS_ORIGIN` (liste séparée par des virgules)
- `GEOCODING_PROVIDER` (`photon` ou `nominatim`)
- `GEOCODING_BASE_URL` (URL de base du fournisseur de géocodage)
- `GEOCODING_USER_AGENT` (requis pour respecter la politique d'usage OSM/Nominatim)
- `GEOCODING_TIMEOUT_MS` (défaut `5000`)
- `ROUTING_PROVIDER` (`valhalla`, valeur par défaut ; toute valeur inconnue retombe sur Valhalla)
- `ROUTING_BASE_URL` (défaut `https://valhalla1.openstreetmap.de`, configurable pour une instance auto-hébergée)
- `ROUTING_USER_AGENT` (en-tête envoyé à Valhalla)
- `ROUTING_TIMEOUT_MS` (défaut `8000`)
- `GEOCODING_CACHE_TTL_MS` (défaut `60000`, `0` désactive le cache) et `GEOCODING_CACHE_MAX_ENTRIES` (défaut `500`)
- `ROUTING_CACHE_TTL_MS` (défaut `30000`, `0` désactive le cache) et `ROUTING_CACHE_MAX_ENTRIES` (défaut `200`)

**Cache mémoire (0.3.2)** : `RoutingService` et `GeocodingService` sont décorés par un `TtlCache` optionnel injecté par leurs modules (`src/common/cache/ttl-cache.ts`, succès uniquement, clé canonique, taille bornée, erreurs jamais mises en cache). Le cache est local au processus et se vide au redémarrage ; les contrats HTTP restent inchangés.

`VALKEY_URL` est défini dans le déploiement Compose sur `redis://valkey:6379` et le conteneur rejoint le réseau partagé `infrastructure_internal`. Valkey étant compatible avec le protocole Redis, l'URL utilise le schéma `redis://`. Le cache applicatif actuel reste en mémoire (Valkey n'est pas encore utilisé pour le cache).

## Commandes

```bash
npm install
npm run start:dev
npm run build
npm test
npm run test:e2e
```

## Déploiement en production (Docker Compose + Traefik)

Le fichier `docker-compose.yml` déploie l'image `logposemap-back:prod` sur le serveur personnel derrière Traefik :

- réseau Docker externe `proxy` partagé avec Traefik ;
- routeurs HTTPS (`websecure`, TLS via `myresolver`) et HTTP (`web` avec redirection permanente vers HTTPS) sur `BACKEND_HOST` et le préfixe `/api` ;
- conteneur non-root (utilisateur `node`), système de fichiers en lecture seule, `cap_drop: ALL`, `no-new-privileges`, `init: true` et `stop_grace_period: 15s` ;
- healthcheck interne sur `http://127.0.0.1:3000/health` ;
- service stateless : aucun volume ni base de données n'est requis pour le moment.

Prérequis :

- réseau Docker externe `proxy` existant et partagé avec Traefik ;
- DNS `logposemapback.skippylab.com` pointant vers le serveur Traefik ;
- entrypoints `web` / `websecure` et résolveur de certificats `myresolver` identiques à ceux de l'installation Traefik (sinon adapter les labels du compose).

Déploiement :

```bash
cp .env.production.example .env.production
# Adapter BACKEND_HOST, CORS_ORIGIN et les options de géocodage/routage dans .env.production
docker compose --env-file .env.production up -d --build
```

L'option `--env-file .env.production` est indispensable : en plus de l'injecter dans le conteneur via `env_file`, elle fournit à Compose les variables interpolées `${BACKEND_HOST}` et `${CORS_ORIGIN}` marquées comme obligatoires.

Vérifications :

```bash
docker compose --env-file .env.production ps
curl -fsS https://logposemapback.skippylab.com/api/health
```

Validation locale de la configuration du compose sans déployer :

```bash
docker compose --env-file .env.production.example config
```

Côté frontend GitHub Pages, configurer la variable Actions `VITE_API_BASE_URL` avec l'URL publique de l'API suivie de `/api` : `https://logposemapback.skippylab.com/api`. Le préfixe `/api` est obligatoire, car le frontend appelle ensuite `/geocoding/search` et `/routing/route`.
