# Deploy en AWS EC2

Estado real del servidor, revisado por SSH el 2026-12-03.

## Infraestructura

| | |
|---|---|
| Instancia | EC2 `t3.small` (2 vCPU, 2 GB RAM, disco 19 GB) |
| IP pública | `3.80.83.155` |
| SO | Ubuntu 26.04.1 LTS |
| Acceso | `ssh -i ~/Downloads/medicalsys.pem ubuntu@3.80.83.155` |
| Dominio | `https://medicalsys.los5furiosos.cloud` (registro A → 3.80.83.155) |

## Arquitectura

```
Internet ──443/80──> Caddy (TLS Let's Encrypt automático)
                       └─ reverse_proxy 127.0.0.1:3000
                            └─ medicalsys.service (Node 22 + Fastify)
                                 ├─ /api/*        → API
                                 ├─ /*            → frontend/dist (con @fastify/static)
                                 └─ PostgreSQL 18 en 127.0.0.1:5432 (BD medicalsys)
```

No hay nginx, ni Docker, ni pm2. El `docker-compose.yml` del repo es solo para desarrollo local.
El backend sirve el frontend ya compilado (`backend/src/app.js` registra `../../frontend/dist/` si existe), así que todo funciona en un solo proceso y un solo puerto.

## Componentes

### Aplicación: `/opt/medicalsys`
- Copia del repo **sin git** (el código se sube copiándolo, no con `git pull`). Dueño: usuario de sistema `medicalsys`.
- `backend/` tiene `node_modules` instalado en el servidor (`npm ci`).
- `frontend/` tiene `node_modules` y `dist/` compilado en el servidor (`npm run build`).

### Servicio systemd: `/etc/systemd/system/medicalsys.service`
```ini
[Service]
User=medicalsys
WorkingDirectory=/opt/medicalsys/backend
EnvironmentFile=/etc/medicalsys/env
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true
```
`npm start` ejecuta primero `prestart` → `prisma migrate deploy`. Por eso, **al reiniciar el servicio se aplican las migraciones pendientes**.

### Variables de entorno: `/etc/medicalsys/env`
Permisos `root:medicalsys 640`. Claves: `NODE_ENV`, `PORT` (3000), `DATABASE_URL`. Los valores no van en el repo.

### Base de datos
- PostgreSQL 18 (paquete de Ubuntu, servicio `postgresql@18-main`), escucha solo en localhost.
- BD `medicalsys`, rol `medicalsys`.
- Migraciones aplicadas: `0001_init`, `0002_un_rol_por_persona`, `0003_roles_y_cuenta_osi`, `0004_sin_recepcionista`, `0005_plataforma_sin_organizacion`, `0006_mfa_suscripcion_cuentas`, `0007_osi_sin_organizacion`, `0008_tarifario_de_planes`.

### Proxy / TLS: `/etc/caddy/Caddyfile`
```
medicalsys.los5furiosos.cloud {
	encode gzip
	reverse_proxy 127.0.0.1:3000
}

3.80.83.155.sslip.io {
	redir https://medicalsys.los5furiosos.cloud{uri} permanent
}
```
Caddy obtiene y renueva solo los certificados de Let's Encrypt (en `/var/lib/caddy`). No hay certbot ni cron.

### Firewall
- UFW activo: solo permite `OpenSSH` y `80,443/tcp`.
- Node escucha en `0.0.0.0:3000`, pero UFW lo bloquea desde fuera. Revisa también que el Security Group de AWS no abra el 3000.

## Cómo desplegar una versión nueva

Desde la máquina local, en la raíz del repo:

```bash
# 1. Empaquetar el código (sin node_modules, dist, docs ni credenciales)
tar czf /tmp/medicalsys.tgz --exclude=node_modules --exclude=dist --exclude=docs \
    --exclude=credenciales.md --exclude=.git backend frontend package.json

# 2. Subirlo
scp -i ~/Downloads/medicalsys.pem /tmp/medicalsys.tgz ubuntu@3.80.83.155:~

# 3. En el servidor: respaldo, extracción, dependencias, build y reinicio
ssh -i ~/Downloads/medicalsys.pem ubuntu@3.80.83.155
sudo tar czf ~/backup-prod.tgz -C /opt/medicalsys frontend/dist backend/src   # respaldo rápido
sudo tar xzf ~/medicalsys.tgz -C /opt/medicalsys
sudo chown -R medicalsys:medicalsys /opt/medicalsys
sudo -u medicalsys bash -c 'cd /opt/medicalsys/backend && npm ci'
sudo -u medicalsys bash -c 'cd /opt/medicalsys/frontend && npm ci && npm run build'
sudo systemctl restart medicalsys      # aplica migraciones (prestart) y arranca
```

> `prisma` está en devDependencies y `prestart` lo necesita, así que en el backend hay que instalar también las dependencias de desarrollo (`npm ci`, sin `--omit=dev`).

## Operación

```bash
systemctl status medicalsys caddy postgresql@18-main
sudo journalctl -u medicalsys -f              # logs de la app (JSON de Fastify/pino)
sudo journalctl -u caddy -f
sudo systemctl reload caddy                   # después de editar el Caddyfile
sudo -u postgres psql medicalsys              # consola de la BD
```

### Respaldo de la BD
No hay respaldo automático (no hay cron). Manual:
```bash
sudo -u postgres pg_dump -Fc medicalsys > ~/medicalsys-$(date +%F).dump
```

### Rollback rápido del código
`~/backup-prod.tgz` (home de `ubuntu`) guarda `frontend/dist` y `backend/src` del despliegue anterior:
```bash
sudo tar xzf ~/backup-prod.tgz -C /opt/medicalsys && sudo systemctl restart medicalsys
```
Este rollback no revierte migraciones de la BD.

## Pendientes observados
- Sin backups automáticos de PostgreSQL: agregar un cron con `pg_dump` (o snapshots de EBS).
- El código no está bajo git en el servidor, así que no se sabe qué commit está desplegado. Conviene escribir `git rev-parse HEAD` en un archivo `VERSION` al empaquetar.
