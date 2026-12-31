# logposemap-back

API backend NestJS de **LogPoseMap** (version `0.1.0`).

## Endpoints

- `GET /health` : état du service, version et fournisseur de géocodage configuré.
- `GET /geocoding/search?q=<texte>&limit=<1..10>&lat=<opt>&lon=<opt>&lang=fr` : recherche normalisée d'adresses via `Photon` (par défaut) ou `Nominatim`.

En production derrière Traefik, l'API est publiée sous le préfixe `/api` (par exemple `https://api.logposemap.skippylab.com/api/health`) : le middleware `stripPrefix` retire `/api` avant de transmettre la requête au conteneur, qui continue d'exposer `/health` et `/geocoding/search`.

## Variables d'environnement

Copier `.env.example` vers `.env` pour le développement local et adapter si besoin :

- `PORT` (défaut `3000`)
- `CORS_ORIGIN` (liste séparée par des virgules)
- `GEOCODING_PROVIDER` (`photon` ou `nominatim`)
- `GEOCODING_BASE_URL` (URL de base du fournisseur)
- `GEOCODING_USER_AGENT` (requis pour respecter la politique d'usage OSM/Nominatim)
- `GEOCODING_TIMEOUT_MS` (défaut `5000`)

Les variables `DATABASE_URL` et `REDIS_URL` sont présentes dans `.env.example` pour les phases futures ; elles ne sont pas encore utilisées par le backend.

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
- DNS `api.logposemap.skippylab.com` pointant vers le serveur Traefik ;
- entrypoints `web` / `websecure` et résolveur de certificats `myresolver` identiques à ceux de l'installation Traefik (sinon adapter les labels du compose).

Déploiement :

```bash
cp .env.production.example .env.production
# Adapter BACKEND_HOST, CORS_ORIGIN et les options de géocodage dans .env.production
docker compose --env-file .env.production up -d --build
```

L'option `--env-file .env.production` est indispensable : en plus de l'injecter dans le conteneur via `env_file`, elle fournit à Compose les variables interpolées `${BACKEND_HOST}` et `${CORS_ORIGIN}` marquées comme obligatoires.

Vérifications :

```bash
docker compose --env-file .env.production ps
curl -fsS https://api.logposemap.skippylab.com/api/health
```

Validation locale de la configuration du compose sans déployer :

```bash
docker compose --env-file .env.production.example config
```

Côté frontend GitHub Pages, configurer la variable Actions `VITE_API_BASE_URL` avec l'URL publique de l'API suivie de `/api` : `https://api.logposemap.skippylab.com/api`. Le préfixe `/api` est obligatoire, car le frontend appelle ensuite `/geocoding/search`.
