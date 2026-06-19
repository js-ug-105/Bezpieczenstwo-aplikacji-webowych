Jakub Szymankiewicz, grupa 4

# OAuth 2.0 + PKCE Demo

Fullstack JavaScript demo z OAuth 2.0 Authorization Code Flow + PKCE (S256), Keycloak jako authorization server, Express.js backend i vanilla JS frontend.

## Architektura

```
┌─────────────┐    PKCE Flow    ┌─────────────┐
│   Frontend  │ ◄────────────► │  Keycloak   │
│  (nginx:80) │                 │  (:8080)    │
│             │   Bearer JWT    └─────────────┘
│             │ ──────────────► ┌─────────────┐    ┌──────────────┐
│             │                 │   Backend   │ ──► │  PostgreSQL  │
└─────────────┘                 │  (:3001)    │    │  (:5432)     │
                                └─────────────┘    └──────────────┘
```

## Wymagania

- [Docker](https://docs.docker.com/get-docker/) >= 24
- [Docker Compose](https://docs.docker.com/compose/install/) >= 2.20
- Wolne porty: `3000`, `3001`, `5432`, `8080`

## Uruchomienie

```bash
docker compose up --build
```

Po uruchomieniu należy otworzyć: **http://localhost:3000**

## Serwisy

| Serwis | URL | Opis |
|--------|-----|------|
| Frontend | http://localhost:3000 | Aplikacja SPA |
| Backend API | http://localhost:3001 | Express.js REST API |
| Keycloak Admin | http://localhost:8080 | `admin` / `admin123` |
| PostgreSQL | localhost:5432 | `appuser` / `apppassword` |

## Użytkownicy testowi

| Username | Hasło | Role |
|----------|-------|------|
| alice | alice123 | admin, user |
| bob | bob123 | moderator, user |
| charlie | charlie123 | user |

## Endpointy API

### Publiczne (bez tokenu)

| Metoda | Ścieżka | Opis |
|--------|---------|------|
| GET | `/health` | Health check |
| GET | `/api/config` | Konfiguracja OIDC dla frontendu |

### Chronione JWT (każdy zalogowany)

| Metoda | Ścieżka | Opis |
|--------|---------|------|
| GET | `/api/me` | Profil bieżącego użytkownika |
| GET | `/api/products` | Lista produktów |
| GET | `/api/products/:id` | Szczegóły produktu |
| GET | `/api/orders` | Zamówienia (user: swoje; admin: wszystkie) |
| POST | `/api/orders` | Złóż zamówienie |

### Chronione rolą

| Metoda | Ścieżka | Wymagana rola | Opis |
|--------|---------|---------------|------|
| POST | `/api/products` | admin, moderator | Utwórz produkt |
| DELETE | `/api/products/:id` | admin | Usuń produkt |
| GET | `/api/admin/audit` | admin | Logi audytu |
| GET | `/api/admin/users` | admin | Lista użytkowników |

## PKCE

1. **Frontend** generuje `code_verifier` (64 losowe bajty, base64url)
2. Oblicza `code_challenge = BASE64URL(SHA-256(code_verifier))`
3. Przekierowuje do Keycloak z `code_challenge_method=S256`
4. Keycloak zwraca `authorization_code` na `/callback.html`
5. Frontend wymienia kod na tokeny, wysyłając `code_verifier` — Keycloak weryfikuje hash
6. `access_token` (JWT RS256) trafia do nagłówka `Authorization: Bearer` przy każdym żądaniu do backendu
7. Backend weryfikuje token przez JWKS endpoint Keycloak (bez shared secret)

## Zatrzymanie

```bash
docker compose down          # zatrzymaj kontenery
```

## Struktura projektu

```
oauth-project/
├── docker-compose.yml
├── keycloak-config/
│   └── realm-export.json       # realm, klienci, użytkownicy, role
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── db/
│   │   └── init.sql            # schemat bazy + seed
│   └── src/
│       ├── index.js            # Express app, rate limiting, CORS
│       ├── db.js               # PostgreSQL connection pool
│       ├── middleware/
│       │   └── auth.js         # JWT verify (JWKS) + requireRole()
│       └── routes/
│           ├── me.js           # /api/me
│           ├── products.js     # /api/products
│           ├── orders.js       # /api/orders
│           └── admin.js        # /api/admin/*
└── frontend/
    ├── Dockerfile
    ├── nginx.conf
    ├── pkce.js                 # OAuth 2.0 + PKCE client library
    ├── index.html              # SPA (vanilla JS)
    └── callback.html           # OAuth callback handler
```