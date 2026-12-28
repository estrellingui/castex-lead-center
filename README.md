# Castex Lead Center — cómo publicarlo

1. Descargá esta carpeta `castex-lead-center` completa.
2. En una terminal, dentro de la carpeta: `npx vercel --prod` (elegí tu equipo y el nombre `castex-lead-center`).
3. En Vercel → proyecto castex-lead-center → Settings → Environment Variables, cargá (tipo Sensitive):
   - `LC_USER` y `LC_PASS`: usuario y clave para entrar al Lead Center.
   - `SRC_TERRALAGOS_USER` / `SRC_TERRALAGOS_PASS`: acceso al dashboard de Terralagos.
   - `SRC_TIGRE_USER` / `SRC_TIGRE_PASS`: el mismo usuario y clave del dashboard de Castex Tigre (sus variables DASH_USER y DASH_PASS).
   - `SRC_BOSQUES_USER` / `SRC_BOSQUES_PASS`: el mismo usuario y clave del dashboard de Bosques (sus DASH_USER y DASH_PASS).
   - `SRC_PILAR_USER` / `SRC_PILAR_PASS`: el mismo usuario y clave del dashboard de Openn Pilar (sus DASH_USER y DASH_PASS).
4. Volvé a publicar (Deployments → Redeploy) para que tome las variables.

Los datos no se copian: cada vez que abrís la app, `api/unidad.js` consulta cada dashboard original.
- Terralagos: lee `mes_en_curso.js` (se regenera cada hora desde HubSpot).
- Castex Tigre y Openn Pilar: llaman a su `/api/vivo`, que lee Tokko en vivo (la primera lectura puede tardar hasta 1-2 minutos; después queda en caché 15 min).
