// Lee EN VIVO los datos de cada dashboard de leads y los devuelve en un formato común.
// No guarda copias: en cada pedido consulta el dashboard original con su usuario y clave
// (variables de Vercel SRC_<UNIDAD>_USER / SRC_<UNIDAD>_PASS).
//  - Terralagos: lee mes_en_curso.js (lo regenera cada hora la tarea de HubSpot).
//  - Castex Tigre y Openn Pilar: llaman a su /api/vivo, que lee Tokko en vivo.
// Solo devuelve números agregados: ningún dato personal de contactos.
import vm from 'node:vm';

const UNIDADES = {
  terralagos: { nombre: 'Terralagos', base: 'https://terralagos-dashboard.vercel.app', tipo: 'archivo', archivo: 'mes_en_curso.js', historico: ['datos_noviembre.js'], env: 'TERRALAGOS', fuente: 'HubSpot' },
  tigre: { nombre: 'Castex Tigre', base: 'https://proyecto-leads-castex-tigre.vercel.app', tipo: 'tokko', env: 'TIGRE', fuente: 'Tokko', original: '/dashboard.html' },
  // Openn Pilar no es una unidad propia (Castex aporta experiencia e insights): tiene pestaña pero no suma al consolidado.
  // Bosques (Pinamar) tampoco suma al consolidado: dashboard estático, datos.js se regenera con el Excel de Tokko.
  bosques: { nombre: 'Bosques', base: 'https://proyecto-leads-bosques.vercel.app', tipo: 'datos', archivo: 'datos.js', env: 'BOSQUES', fuente: 'Tokko (Excel)', consolidado: false },
  pilar: { nombre: 'Openn Pilar', base: 'https://proyecto-leads-openn-pilar.vercel.app', tipo: 'tokko', env: 'PILAR', fuente: 'Tokko', original: '/dashboard.html', consolidado: false },
};

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CANAL_NOMBRE = { 'Meta / Facebook': 'Meta Ads' };

function mesAR() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return { iso: d.toISOString().slice(0, 7), nombre: MESES[d.getUTCMonth()] };
}

async function pedir(u, path, timeoutMs) {
  const user = process.env[`SRC_${u.env}_USER`], pass = process.env[`SRC_${u.env}_PASS`];
  if (!user || !pass) throw Object.assign(new Error('faltan las variables de acceso'), { code: 'auth' });
  const r = await fetch(u.base + path, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64') },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (r.status === 401) throw Object.assign(new Error('usuario o clave incorrectos'), { code: 'auth' });
  if (!r.ok) {
    let det = ''; try { det = (await r.json()).error || ''; } catch (_) {}
    throw new Error(`el dashboard respondió ${r.status}${det ? ': ' + det : ''}`);
  }
  return r;
}

const pares = (o) => Object.entries(o || {}).filter(([, v]) => typeof v === 'number').map(([n, v]) => ({ n, v })).sort((a, b) => b.v - a.v);
const esPares = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => x && typeof x.n === 'string' && typeof x.v === 'number');
const human = (k) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');

// ---------- Terralagos (HubSpot, archivo regenerado cada hora) ----------
// Extrae el literal { } o [ ] asignado a una constante y lo evalúa aislado (solo datos, sin acceso a nada).
function extraerObjeto(src, nombre) {
  const m = new RegExp(`(?:(?:const|let|var)\\s+|window\\.)${nombre}\\s*=\\s*([\\[{])`).exec(src);
  if (!m) return null;
  const start = m.index + m[0].length - 1;
  let depth = 0, q = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '/' && src[i + 1] === '/') { const n = src.indexOf('\n', i); i = n < 0 ? src.length : n; continue; }
    if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) {
      try {
        const lit = src.slice(start, i + 1);
        return JSON.parse(JSON.stringify(vm.runInNewContext('(' + lit + ')', Object.create(null), { timeout: 300 })));
      } catch (_) { return null; }
    }
  }
  return null;
}


async function terralagos(u) {
  const txt = await (await pedir(u, '/' + u.archivo, 15000)).text();
  const nombreVar = (/(?:const|let|var)\s+(DATA_[A-Z]+)\s*=/.exec(txt) || [])[1] || 'DATA_DIC';
  const d = extraerObjeto(txt, nombreVar);
  if (!d || typeof d.total !== 'number') throw new Error('no se reconoció el formato de mes_en_curso.js');
  const kpis = [{ k: 'Leads', v: d.total }];
  if (typeof d.reservas === 'number') kpis.push({ k: 'Reservas', v: d.reservas });
  if (typeof d.ventas === 'number') kpis.push({ k: 'Ventas', v: d.ventas });
  if (d.reuniones && typeof d.reuniones.realizadas === 'number') kpis.push({ k: 'Reuniones realizadas', v: d.reuniones.realizadas });
  if (typeof d.sinMedio === 'number') kpis.push({ k: 'Sin medio', v: d.sinMedio });
  const listas = [];
  const usados = new Set(['canales', 'asesores']);
  for (const [k, v] of Object.entries(d)) {
    if (usados.has(k)) continue;
    if (esPares(v)) listas.push({ k: k === 'meta' ? 'Campañas Meta' : human(k), items: v });
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) if (esPares(v2)) listas.push({ k: human(k) + ' · ' + human(k2), items: v2 });
    }
  }
  const campanas = esPares(d.meta) ? d.meta.map((x) => ({ n: x.n, canal: 'Meta', leads: x.v, inv: null, fuente: 'HubSpot · mes en curso' })) : [];
  const historial = [];
  for (const f of u.historico || []) {
    try {
      const t = await (await pedir(u, '/' + f, 10000)).text();
      const nv = (/(?:const|let|var)\s+([A-Z_]+)\s*=\s*\{/.exec(t) || [])[1];
      const h = nv && extraerObjeto(t, nv);
      if (h && typeof h.total === 'number') historial.push({ mes: h.mes || f.replace(/^datos_|\.js$/g, ''), total: h.total });
    } catch (_) { /* el histórico es opcional */ }
  }
  historial.push({ mes: d.mes, total: d.total, enCurso: true, dias: typeof d.dias === 'number' ? d.dias : null });
  return {
    mes: d.mes, actualizado: d.actualizado || [d.fecha, d.hora].filter(Boolean).join(' '),
    total: d.total, reservas: d.reservas ?? null, ventas: d.ventas ?? null, reuniones: d.reuniones?.realizadas ?? null,
    canales: esPares(d.canales) ? d.canales : [], asesores: esPares(d.asesores) ? d.asesores : [], kpis, listas, campanas, historial,
    fuentes: [{ n: 'HubSpot', d: 'mes en curso, se actualiza cada hora de 8 a 20' }],
  };
}

// ---------- Castex Tigre / Openn Pilar (Tokko en vivo vía /api/vivo) ----------
async function tokko(u) {
  const mes = mesAR();
  const [vivo, html] = await Promise.all([
    pedir(u, '/api/vivo?mes=' + mes.iso, 110000).then((r) => r.json()).catch((e) => ({ _error: e })),
    pedir(u, '/dashboard.html', 15000).then((r) => r.text()).catch(() => ''),
  ]);
  // Lo guardado en el dashboard (meses anteriores y campañas con inversión de Looker) se lee del HTML publicado.
  const DATA = html ? extraerObjeto(html, 'DATA') : null;
  // Si Tokko no responde, se usa el mes en curso guardado en el dashboard (última actualización por commit).
  let j = vivo, respaldo = false;
  if (vivo._error) {
    if (vivo._error.code === 'auth') throw vivo._error;
    const ks = DATA ? Object.keys(DATA) : [];
    const ult = ks.length ? DATA[ks[ks.length - 1]] : null;
    if (!ult || ks[ks.length - 1] !== mes.nombre) throw vivo._error;
    const ASES = extraerObjeto(html, 'ASES');
    j = { generado: ASES?.generado || new Date().toISOString(), dia: null, bloque: ult, agentes: ASES?.agentes || {} };
    respaldo = true;
    console.log(JSON.stringify({ unidad: u.env, aviso: 'Tokko sin respuesta, se usa el dato guardado', detalle: vivo._error.message }));
  }
  const historial = [];
  if (DATA) { const ks = Object.keys(DATA); ks.slice(0, -1).forEach((k) => { if (typeof DATA[k]?.total === 'number') historial.push({ mes: k, total: DATA[k].total }); }); }
  const campanas = [];
  const META = html ? extraerObjeto(html, 'META_CAMPS') : null;
  const GOOG = html ? extraerObjeto(html, 'GOOGLE_NOV') : null;
  const PER = (html && extraerObjeto(html, 'CAMP_PER')) || {};
  if (Array.isArray(META)) for (const c of META) campanas.push({ n: c.n, canal: c.tipo === 'WA' ? 'Meta WhatsApp' : 'Meta', leads: (c.leads || 0) + (c.wa || 0), inv: c.inv ?? null, fuente: 'Looker · ' + (PER.meta || '') });
  if (GOOG && Array.isArray(GOOG.campanas)) for (const c of GOOG.campanas) campanas.push({ n: c.n, canal: 'Google', leads: c.leads || 0, inv: c.inv ?? null, fuente: 'Looker · ' + (PER.google || '') });
  const b = j.bloque || {};
  const estados = {};
  const canales = [];
  for (const [c, o] of Object.entries(b.canales || {})) {
    canales.push({ n: CANAL_NOMBRE[c] || c, v: o.total || 0 });
    for (const [e, v] of Object.entries(o.estados || {})) estados[e] = (estados[e] || 0) + v;
  }
  const otros = Object.entries(b.otros || {}).map(([n, o]) => ({ n, v: o.total || 0 })).sort((a, b2) => b2.v - a.v);
  const otrosTot = otros.reduce((a, x) => a + x.v, 0);
  if (otrosTot) canales.push({ n: 'Otros medios', v: otrosTot });
  const asesores = Object.entries(j.agentes || {}).map(([n, m]) => ({ n, v: (m[mes.iso] && m[mes.iso].total) || 0 })).filter((x) => x.v > 0).sort((a, b2) => b2.v - a.v);
  const reservas = estados['Reservó'] || 0;
  // Calificados: leads que avanzaron (interés, acción, reserva o cliente)
  const calificados = ['Interés Alto', 'Interés Medio', 'Tomar Acción', 'Reservó', 'Clientes'].reduce((a, k) => a + (estados[k] || 0), 0);
  const kpis = [
    { k: 'Leads', v: b.total || 0 },
    { k: 'Calificados', v: calificados },
    { k: 'Reservó', v: reservas },
    { k: 'Clientes', v: estados['Clientes'] || 0 },
    { k: 'Interés alto', v: estados['Interés Alto'] || 0 },
  ];
  const listas = [{ k: 'Estados de los leads', items: pares(estados) }];
  if (b.campanas && Object.keys(b.campanas).length) {
    listas.push({ k: 'Campañas Meta (Tokko, mes en curso)', items: pares(b.campanas) });
    if (!campanas.length) for (const x of pares(b.campanas)) campanas.push({ n: x.n, canal: 'Meta', leads: x.v, inv: null, fuente: 'Tokko · mes en curso' });
  }
  if (otros.length) listas.push({ k: 'Otros medios', items: otros });
  const d = new Date(new Date(j.generado || Date.now()).getTime() - 3 * 3600 * 1000).toISOString();
  return {
    mes: mes.nombre, actualizado: `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`,
    respaldo, total: b.total || 0, calificados, reservas, ventas: null, reuniones: null, canales, asesores, kpis, listas, campanas,
    fuentes: [{ n: 'Tokko', d: respaldo ? 'Tokko no respondió: dato guardado en el dashboard' : 'leads, estados y asesores en vivo' }].concat(campanas.some((c) => c.inv != null) ? [{ n: 'Looker', d: 'inversión por campaña · ' + [PER.meta && 'Meta ' + PER.meta, PER.google && 'Google ' + PER.google].filter(Boolean).join(' · ') }] : []),
    historial: historial.concat([{ mes: mes.nombre, total: b.total || 0, enCurso: true, dias: Number(j.dia) || null }]),
  };
}

// ---------- Bosques (datos.js con filas agregadas por año, mes, canal, sucursal, estado, motivo y campaña) ----------
async function bosques(u) {
  const txt = await (await pedir(u, '/' + u.archivo, 15000)).text();
  const d = extraerObjeto(txt, 'DATOS');
  if (!d || !Array.isArray(d.filas)) throw new Error('no se reconoció el formato de datos.js');
  const anio = Math.max(...(d.anios || [new Date().getFullYear()]));
  const mi = (d.mesCorte || 12) - 1;
  const filas = d.filas.filter((f) => f.a === anio);
  const delMes = filas.filter((f) => f.m === mi);
  const suma = (arr, k) => { const o = {}; for (const f of arr) if (f[k]) o[f[k]] = (o[f[k]] || 0) + (f.n || 0); return pares(o); };
  const total = delMes.reduce((a, f) => a + (f.n || 0), 0);
  const estados = suma(delMes, 'e');
  const est = (n) => estados.find((x) => x.n === n)?.v || 0;
  const calificados = ['Interés Alto', 'Interés Medio', 'Tomar Acción', 'Reservó', 'Clientes / propietarios', 'Clientes'].reduce((a, k) => a + est(k), 0);
  const historial = [];
  for (let m = 0; m <= mi; m++) {
    const t = filas.filter((f) => f.m === m).reduce((a, f) => a + (f.n || 0), 0);
    historial.push(m === mi && d.enCurso ? { mes: MESES[m], total: t, enCurso: true, dias: Number(String(d.corte || '').slice(0, 2)) || null } : { mes: MESES[m], total: t });
  }
  const campMes = suma(delMes, 'ca');
  const campAnio = suma(filas, 'ca');
  const listas = [{ k: 'Estados de los leads', items: estados }, { k: 'Sucursales', items: suma(delMes, 's') }];
  const motivos = suma(delMes.filter((f) => f.e === 'Cerrado'), 'mo');
  if (motivos.length) listas.push({ k: 'Motivos de cierre', items: motivos });
  if (campAnio.length) listas.push({ k: 'Campañas Meta · año ' + anio, items: campAnio });
  return {
    mes: MESES[mi], actualizado: d.corte || '', total, calificados, reservas: est('Reservó'), ventas: null, reuniones: null,
    canales: suma(delMes, 'c'), asesores: [],
    kpis: [{ k: 'Leads', v: total }, { k: 'Calificados', v: calificados }, { k: 'Clientes / propietarios', v: est('Clientes / propietarios') }, { k: 'Para volver a derivar', v: est('Para volver a derivar') }, { k: 'Leads en el año', v: filas.reduce((a, f) => a + (f.n || 0), 0) }],
    listas, historial,
    campanas: (campMes.length ? campMes : []).map((x) => ({ n: x.n, canal: 'Meta', leads: x.v, inv: null, fuente: 'Tokko · ' + MESES[mi] })),
    fuentes: [{ n: 'Tokko (Excel)', d: 'exportado y procesado a mano · corte ' + (d.corte || '') }],
  };
}

export default async function handler(req, res) {
  const id = String((req.query && req.query.u) || '').toLowerCase();
  const u = UNIDADES[id];
  res.setHeader('Cache-Control', 'no-store');
  if (!u) return res.status(400).json({ error: 'unidad desconocida', unidades: Object.keys(UNIDADES) });
  const base = { unidad: id, nombre: u.nombre, fuente: u.fuente, url: u.base + (u.original || '/'), consolidado: u.consolidado !== false };
  try {
    const datos = u.tipo === 'tokko' ? await tokko(u) : u.tipo === 'datos' ? await bosques(u) : await terralagos(u);
    console.log(JSON.stringify({ unidad: id, estado: 'ok', total: datos.total, campanas: (datos.campanas || []).length, respaldo: !!datos.respaldo }));
    return res.status(200).json({ ...base, estado: 'ok', leidoEn: new Date().toISOString(), ...datos });
  } catch (e) {
    const estado = e.code === 'auth' ? 'sin_credenciales' : 'error';
    const mensaje = e.name === 'TimeoutError' ? 'el dashboard tardó demasiado en responder' : e.message;
    console.log(JSON.stringify({ unidad: id, estado, mensaje }));
    return res.status(200).json({ ...base, estado, mensaje });
  }
}
