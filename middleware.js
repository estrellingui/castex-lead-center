// Login del Castex Lead Center (Basic Auth). Usuario y clave en las variables
// LC_USER y LC_PASS del proyecto en Vercel.
export const config = { matcher: '/((?!favicon\\.ico$).*)' };

export default function middleware(req) {
  const U = process.env.LC_USER, P = process.env.LC_PASS;
  const auth = req.headers.get('authorization');
  if (U && P && auth) {
    const [scheme, encoded] = auth.split(' ');
    if (scheme === 'Basic') {
      const decoded = atob(encoded || '');
      const i = decoded.indexOf(':');
      if (decoded.slice(0, i) === U && decoded.slice(i + 1) === P) return;
    }
  }
  return new Response('Acceso restringido', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Castex Lead Center", charset="UTF-8"', 'Cache-Control': 'no-store' },
  });
}
