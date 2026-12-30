# 🎮 ¡Basta! — Juego multijugador

Cada jugador usa su propio móvil; no hay pantalla común.

## Variables de entorno

El servidor no arranca si falta alguna de las obligatorias.

| Variable | Para qué |
|---|---|
| `ADMIN_USER`, `ADMIN_PASSWORD` | Acceso del admin (obligatorias) |
| `SOLO_PASSWORD` | Contraseña para jugar solo (obligatoria) |
| `JWT_SECRET` | Firma de las sesiones (obligatoria): `openssl rand -hex 32` |
| `ANTHROPIC_API_KEY` | Validación y preguntas con IA |
| `DB_PATH` | Ruta de la base de datos; en Railway, dentro del volumen (`/data/basta.db`) |

En local, copia `server/.env.example` como `server/.env`.

## Arrancar en local

```bash
npm install                  # instala servidor y cliente, y compila el cliente
cd server && npm start       # http://localhost:3001
npm test                     # pruebas (no gastan llamadas a la IA)
```

## Cómo funciona

1. El **admin** entra con usuario y contraseña y **abre la puerta**.
2. Los jugadores entran solo con su **nombre**.
3. Si alguien se desconecta, admin incluido, la partida sigue y al volver recupera su pantalla.
4. Si el admin no está, cualquiera puede pasar de ronda. Si no vuelve en 4 horas, la sala se cierra.
5. La partida termina con el botón **Salir** del admin.

Desplegar reinicia el servidor: se corta la partida que haya en curso.
