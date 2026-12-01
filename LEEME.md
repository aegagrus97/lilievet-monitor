# LilieVET Monitor

Revisa cada 5 minutos que funcionen:
- la página: https://lilievet.com
- la app: https://app.lilievet.com
- la base de datos y el login (Supabase)

Si algo falla **2 veces seguidas** (unos 10 minutos), manda un correo a hola@lilievet.com. Cuando se recupera, manda otro.
También tiene una **página de estado** sencilla en la dirección principal del servicio.

## 1. Desplegar en Foundathyon

1. En Foundathyon, abre tu proyecto → **Create → App** → elige el repo `lilievet-monitor`.
2. Abre la app → **Configure deploy**. Deja el puerto en `3000` y pon `/healthz` como *health check path*.
3. En **Environment** agrega estas variables:

| Variable | Valor |
|---|---|
| `CHECK_TOKEN` | Una clave larga inventada (ej. 30 letras y números al azar). Guárdala, la usas en el cron. |
| `RESEND_API_KEY` | Una clave nueva de Resend (Resend → API Keys → Create, permiso *Sending access*). |
| `ALERT_TO` | `hola@lilievet.com` |
| `ALERT_FROM` | `LilieVET Monitor <monitor@lilievet.com>` |
| `SUPABASE_URL` | La URL de tu proyecto de Supabase (Settings → API → Project URL). |
| `SUPABASE_ANON_KEY` | La clave **anon / publishable** de Supabase (la pública, NO la service_role). |

4. **Configure and deploy** y espera a que diga **Live**. Copia la URL del servicio.

## 2. Crear el cron

1. En el mismo proyecto agrega un servicio **Crons** → **Jobs** → crear.
2. URL: `https://TU-URL-DEL-SERVICIO/check`
3. Método: `GET`
4. Header: `x-check-token` = `{{secrets.CHECK_TOKEN}}` (guarda la misma clave como secreto `CHECK_TOKEN` en el cron).
5. Horario: `*/5 * * * *`, zona `America/Mexico_City`.
6. Ejecuciones perdidas: **skip**.
7. Dale **Run now** una vez: debe responder con la lista de servicios y `"up": true`.

## 3. Opcional: status.lilievet.com

En la app de Foundathyon agrega el dominio propio `status.lilievet.com` y crea en Cloudflare el registro DNS que te indique (con la nube gris, *DNS only*).

## Prueba de alerta

Cambia temporalmente en el código la URL de la landing por una que no exista, despliega y espera 10 minutos: debe llegarte el correo de "Caído". Luego regrésala.
