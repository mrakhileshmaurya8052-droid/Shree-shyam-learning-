import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Request, Response } from 'express';

export interface ProxySession {
  token: string;
  origin: string; // Pinned admin-configured origin (e.g. https://www.gbstudys.cc.cd)
  initialPath: string; // e.g. /app/3302d9b8-0608-4cf5-af71-61108f7f61fd
  memberId: string;
  itemId: string;
  blockCommunities: boolean;
  cookieJar: Map<string, string>; // Isolated server-side cookie jar per session
  expiresAt: number;
}

const proxySessions = new Map<string, ProxySession>();
const MAX_SESSIONS = 400;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function pruneSessions() {
  const now = Date.now();
  for (const [key, session] of proxySessions.entries()) {
    if (now > session.expiresAt) {
      proxySessions.delete(key);
    }
  }
  if (proxySessions.size > MAX_SESSIONS) {
    const excess = proxySessions.size - MAX_SESSIONS;
    const keys = proxySessions.keys();
    for (let i = 0; i < excess; i++) {
      const k = keys.next().value;
      if (k) proxySessions.delete(k);
    }
  }
}

export function createProxySession(params: {
  targetUrl: string;
  memberId: string;
  itemId: string;
  blockCommunities: boolean;
}): ProxySession {
  pruneSessions();
  const parsed = new URL(params.targetUrl);
  const token = crypto.randomBytes(20).toString('base64url');
  const session: ProxySession = {
    token,
    origin: parsed.origin,
    initialPath: `${parsed.pathname}${parsed.search}`,
    memberId: params.memberId,
    itemId: params.itemId,
    blockCommunities: params.blockCommunities,
    cookieJar: new Map<string, string>(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  proxySessions.set(token, session);
  return session;
}

export function getProxySession(token: string): ProxySession | null {
  pruneSessions();
  const session = proxySessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    proxySessions.delete(token);
    return null;
  }
  return session;
}

// ---------------------------------------------------------------------------
// Strict SSRF Protection (IP Literal + DNS Resolution Verification)
// ---------------------------------------------------------------------------

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    return isPrivateIpv4(lower.slice(7));
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local
  }
  return false;
}

function isDisallowedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https web links can be proxied.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal')
  ) {
    throw new Error('Target host is not allowed.');
  }
  if (net.isIP(host)) {
    if (isDisallowedIp(host)) {
      throw new Error('Private or internal IP addresses are blocked.');
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve target host.');
  }
  for (const rec of records) {
    if (isDisallowedIp(rec.address)) {
      throw new Error('Resolved target address is blocked.');
    }
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// HTML Rewriting + Community Blocker Shim for SPAs & Any Web Link
// ---------------------------------------------------------------------------

function buildInjectedShim(
  proxyPrefix: string,
  targetOrigin: string,
  initialPath: string,
  blockCommunities: boolean,
): string {
  const safePrefix = JSON.stringify(proxyPrefix);
  const safeOrigin = JSON.stringify(targetOrigin);
  const safeInitialPath = JSON.stringify(initialPath || '/');
  const safeBlock = blockCommunities ? 'true' : 'false';

  return `<script data-ksl-shield="1">(function(){
var P=${safePrefix},O=${safeOrigin},IP=${safeInitialPath},B=${safeBlock};
var AO=location.origin;
var BH=['t.me','telegram.me','telegram.org','web.telegram.org','wa.me','whatsapp.com','chat.whatsapp.com','api.whatsapp.com','discord.gg','discord.com'];
function cleanLocalPath(p){
  if(!p)return '/';
  var s=String(p);
  if(s.indexOf(P)===0)s=s.slice(P.length)||'/';
  if(s.indexOf('//')===0)s='/'+s.replace(/^\\/+/,'');
  return s.charAt(0)==='/'?s:'/'+s;
}
function isBlocked(u){
  if(!B||!u)return false;
  var s=String(u).trim();
  if(/^tg:|^whatsapp:/i.test(s))return true;
  try{
    var url=new URL(s,O);
    var h=url.hostname.toLowerCase();
    for(var i=0;i<BH.length;i++){if(h===BH[i]||h.endsWith('.'+BH[i]))return true;}
    if(h.endsWith('instagram.com')&&url.pathname.toLowerCase().indexOf('/channel/')!==-1)return true;
    if(h.endsWith('facebook.com')&&url.pathname.toLowerCase().indexOf('/groups/')!==-1)return true;
  }catch(e){}
  return false;
}
function rw(u){
  if(!u)return u;
  var s=String(u).trim();
  if(!s||s.indexOf(P)===0||s.indexOf(AO+P)===0)return s;
  if(/^data:|^blob:|^javascript:|^mailto:|^tel:|^#/i.test(s))return s;
  if(s.indexOf('//')===0){
    var proto=O.indexOf('http://')===0?'http:':'https:';
    s=proto+s;
  }
  if(s.charAt(0)==='/'){return P+s;}
  if(s===O||s.indexOf(O+'/')===0||s.indexOf(O+'?')===0){
    var rest=s.slice(O.length);
    return P+(rest?rest:'/');
  }
  if(s===AO||s.indexOf(AO+'/')===0||s.indexOf(AO+'?')===0){
    var arest=s.slice(AO.length)||'/';
    if(arest.indexOf('/api/srv/')===0)return s;
    return P+arest;
  }
  return s;
}
function stripToRoute(u){
  if(typeof u!=='string')return u;
  var s=u.trim();
  if(!s||/^#/i.test(s))return u;
  if(s.indexOf(AO+P)===0)return cleanLocalPath(s.slice(AO.length));
  if(s.indexOf(P)===0)return cleanLocalPath(s);
  if(s===O||s.indexOf(O+'/')===0||s.indexOf(O+'?')===0)return cleanLocalPath(s.slice(O.length)||'/');
  if(s===AO||s.indexOf(AO+'/')===0||s.indexOf(AO+'?')===0)return cleanLocalPath(s.slice(AO.length)||'/');
  return u;
}
var oPush=history.pushState;
var oRep=history.replaceState;
// Restore clean SPA pathname BEFORE module scripts boot so React/Vue/Next routers never 404 on /api/srv/<token>.
try{
  var curPath=location.pathname;
  if(curPath===P||curPath===P+'/'){
    oRep.call(history,history.state,'',cleanLocalPath(IP));
  }else if(curPath.indexOf(P+'/')===0){
    oRep.call(history,history.state,'',cleanLocalPath(curPath+location.search+location.hash));
  }
}catch(e){}
history.pushState=function(st,ti,u){
  if(typeof u==='string')u=stripToRoute(u);
  else if(u&&typeof u.href==='string')u=stripToRoute(u.href);
  return oPush.call(history,st,ti,u);
};
history.replaceState=function(st,ti,u){
  if(typeof u==='string')u=stripToRoute(u);
  else if(u&&typeof u.href==='string')u=stripToRoute(u.href);
  return oRep.call(history,st,ti,u);
};
// Prevent remote sites from registering service workers on our host origin.
try{
  if(navigator.serviceWorker){
    navigator.serviceWorker.register=function(){return Promise.reject(new Error('Disabled in protected viewer'));};
  }
}catch(e){}
var oOpen=window.open;
window.open=function(u,t,f){if(isBlocked(u))return null;return oOpen?oOpen.call(window,rw(u),t,f):null;};
var oFetch=window.fetch;
if(oFetch){window.fetch=function(input,init){
  try{
    if(typeof input==='string'){if(isBlocked(input))return Promise.reject(new Error('Blocked'));input=rw(input);}
    else if(typeof URL!=='undefined'&&input instanceof URL){if(isBlocked(input.href))return Promise.reject(new Error('Blocked'));input=rw(input.href);}
    else if(input&&input.url){if(isBlocked(input.url))return Promise.reject(new Error('Blocked'));var nu=rw(input.url);if(nu!==input.url){input=new Request(nu,input);}}
  }catch(e){}
  return oFetch.call(this,input,init);
};}
var oXhr=XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open=function(m,u){
  var args=Array.prototype.slice.call(arguments);
  if(typeof u==='string'){if(isBlocked(u)){args[1]='about:blank';}else{args[1]=rw(u);}}
  else if(typeof URL!=='undefined'&&u instanceof URL){if(isBlocked(u.href)){args[1]='about:blank';}else{args[1]=rw(u.href);}}
  return oXhr.apply(this,args);
};
var oSetAttr=Element.prototype.setAttribute;
var URL_TAGS={IMG:1,SCRIPT:1,LINK:1,SOURCE:1,VIDEO:1,AUDIO:1,IFRAME:1,FORM:1,OBJECT:1,EMBED:1};
var URL_ATTRS={src:1,href:1,poster:1,action:1,data:1};
function rwSrcset(v){
  return String(v).split(',').map(function(part){
    var m=part.trim().match(/^(\\S+)([\\s\\S]*)$/);
    return m?rw(m[1])+m[2]:part;
  }).join(', ');
}
Element.prototype.setAttribute=function(name,val){
  var lk=String(name).toLowerCase();
  if(typeof val==='string'){
    if(lk==='srcset'&&URL_TAGS[this.tagName]){val=rwSrcset(val);}
    else if(URL_ATTRS[lk]&&URL_TAGS[this.tagName]){
      if(isBlocked(val))val='#';
      else val=rw(val);
    }else if(lk==='href'&&this.tagName==='A'&&isBlocked(val)){
      val='#';
    }
  }
  return oSetAttr.call(this,name,val);
};
function wrapProp(proto,prop){
  if(!proto)return;
  var d=Object.getOwnPropertyDescriptor(proto,prop);
  if(!d||!d.set||!d.configurable)return;
  Object.defineProperty(proto,prop,{
    configurable:true,
    enumerable:d.enumerable,
    get:d.get,
    set:function(v){
      if(typeof v==='string'){v=isBlocked(v)?'#':rw(v);}
      return d.set.call(this,v);
    }
  });
}
try{
  wrapProp(HTMLImageElement.prototype,'src');
  wrapProp(HTMLScriptElement.prototype,'src');
  wrapProp(HTMLLinkElement.prototype,'href');
  wrapProp(HTMLSourceElement.prototype,'src');
  wrapProp(HTMLMediaElement.prototype,'src');
  wrapProp(HTMLVideoElement.prototype,'poster');
  wrapProp(HTMLIFrameElement.prototype,'src');
}catch(e){}
function fixNode(n){
  if(!n||n.nodeType!==1)return;
  if(URL_TAGS[n.tagName]){
    for(var a in URL_ATTRS){
      if(n.hasAttribute&&n.hasAttribute(a)){
        var v=n.getAttribute(a);
        if(v){
          var nv=isBlocked(v)?'#':rw(v);
          if(nv!==v)oSetAttr.call(n,a,nv);
        }
      }
    }
    if(n.hasAttribute&&n.hasAttribute('srcset')){
      var sv=n.getAttribute('srcset');
      if(sv){var nsv=rwSrcset(sv);if(nsv!==sv)oSetAttr.call(n,'srcset',nsv);}
    }
  }
}
try{
  var mo=new MutationObserver(function(muts){
    for(var i=0;i<muts.length;i++){
      var added=muts[i].addedNodes;
      for(var j=0;j<added.length;j++){
        var node=added[j];
        fixNode(node);
        if(node&&node.querySelectorAll){
          var kids=node.querySelectorAll('img[src],script[src],link[href],source[src],video[src],video[poster],audio[src],iframe[src]');
          for(var k=0;k<kids.length;k++)fixNode(kids[k]);
        }
      }
    }
  });
  mo.observe(document.documentElement||document,{childList:true,subtree:true});
}catch(e){}
if(B){
  document.addEventListener('click',function(e){
    var el=e.target&&e.target.closest?e.target.closest('a[href],area[href]'):null;
    if(!el)return;
    var href=el.getAttribute('href')||'';
    if(isBlocked(href)){e.preventDefault();e.stopPropagation();return false;}
  },true);
}
window.addEventListener('click',function(e){
  if(e.defaultPrevented)return;
  var el=e.target&&e.target.closest?e.target.closest('a[href]'):null;
  if(!el)return;
  var href=el.getAttribute('href')||'';
  if(!href||href.charAt(0)==='#'||/^javascript:|^mailto:|^tel:/i.test(href))return;
  if(isBlocked(href)){e.preventDefault();e.stopPropagation();return false;}
  var next=rw(href);
  if(next!==href&&next.indexOf(P)===0&&(!el.target||el.target==='_self')){
    e.preventDefault();
    location.href=next;
  }
},false);
})();</script>`;
}

function rewriteHtmlDocument(
  html: string,
  proxyPrefix: string,
  targetOrigin: string,
  initialPath: string,
  blockCommunities: boolean,
): string {
  // Remove remote CSP meta tags and webmanifest links so proxy shim runs cleanly and doesn't pollute host app.
  let out = html.replace(
    /<meta[^>]+http-equiv=(["'])Content-Security-Policy\1[^>]*>/gi,
    '',
  );
  out = out.replace(/<link[^>]+rel=(["'])manifest\1[^>]*>/gi, '');

  // Rewrite root-relative src/href/action/poster attributes (skip // protocol-relative URLs).
  out = out.replace(
    /\b(href|src|action|poster)=(["'])\/(?!\/)/gi,
    `$1=$2${proxyPrefix}/`,
  );
  // Rewrite root-relative URLs inside srcset attributes.
  out = out.replace(
    /\bsrcset=(["'])([^"']+)\1/gi,
    (_m, q: string, val: string) => {
      const rewritten = val
        .split(',')
        .map((entry) => entry.trim().replace(/^\/(?!\/)/, `${proxyPrefix}/`))
        .join(', ');
      return `srcset=${q}${rewritten}${q}`;
    },
  );
  // Rewrite root-relative url(/...) inside inline styles.
  out = out.replace(/url\((["']?)\/(?!\/)/gi, `url($1${proxyPrefix}/`);
  // Rewrite same-origin absolute links/assets to stay inside our hidden proxy.
  const escapedOrigin = targetOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const originRegex = new RegExp(`\\b(href|src|action|poster)=(["'])${escapedOrigin}(?=\\/|["'])`, 'gi');
  out = out.replace(originRegex, `$1=$2${proxyPrefix}`);

  // Neutralize community protocol schemes
  if (blockCommunities) {
    out = out.replace(
      /(href|src)=(["'])(?:tg|whatsapp):[^"']*\2/gi,
      '$1=$2#$2',
    );
  }

  const shim = buildInjectedShim(proxyPrefix, targetOrigin, initialPath, blockCommunities);
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (match) => `${match}${shim}`);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html[^>]*>/i, (match) => `${match}<head>${shim}</head>`);
  } else {
    out = `${shim}${out}`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Express Handler for /api/srv/:token and /api/srv/:token/*
// ---------------------------------------------------------------------------

const BLOCKED_REQ_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'content-length',
  'accept-encoding',
  'cookie',
  'origin',
  'referer',
  'forwarded',
  'x-real-ip',
  'true-client-ip',
]);

const BLOCKED_RES_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'strict-transport-security',
  'set-cookie',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'cross-origin-embedder-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'referrer-policy',
  'cache-control',
]);

const MAX_COOKIES_PER_SESSION = 60;

function storeSetCookies(jar: Map<string, string>, upstreamHeaders: Headers): void {
  const getSetCookieFn = (upstreamHeaders as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const list =
    typeof getSetCookieFn === 'function'
      ? getSetCookieFn.call(upstreamHeaders)
      : (() => {
          const single = upstreamHeaders.get('set-cookie');
          return single ? [single] : [];
        })();

  for (const raw of list) {
    const parts = raw.split(';').map((s) => s.trim());
    const pair = parts[0];
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();

    let expired = !value;
    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i].toLowerCase();
      if (attr.startsWith('max-age=')) {
        const num = Number(attr.slice(8));
        if (!Number.isNaN(num) && num <= 0) expired = true;
      } else if (attr.startsWith('expires=')) {
        const ts = Date.parse(parts[i].slice(8));
        if (!Number.isNaN(ts) && ts <= Date.now()) expired = true;
      }
    }

    if (expired) {
      jar.delete(name);
    } else {
      if (jar.size >= MAX_COOKIES_PER_SESSION && !jar.has(name)) {
        const firstKey = jar.keys().next().value;
        if (firstKey) jar.delete(firstKey);
      }
      jar.set(name, value);
    }
  }
}

function buildCookieHeader(jar: Map<string, string>): string {
  if (jar.size === 0) return '';
  const parts: string[] = [];
  for (const [k, v] of jar.entries()) {
    parts.push(`${k}=${v}`);
  }
  return parts.join('; ');
}

function readRawRequestBody(req: Request): Promise<Buffer | undefined> {
  return new Promise((resolve) => {
    if (req.readableEnded) {
      resolve(undefined);
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const MAX_BYTES = 10 * 1024 * 1024;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total <= MAX_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      resolve(chunks.length > 0 ? Buffer.concat(chunks) : undefined);
    });
    req.on('error', () => resolve(undefined));
  });
}

export async function handleProxyRequest(
  req: Request,
  res: Response,
  token: string,
  subPathWithQuery: string,
  currentBlockFlag: boolean,
): Promise<void> {
  const session = getProxySession(token);
  if (!session) {
    res.status(410).send(
      '<!doctype html><html><body style="background:#060507;color:#f5efe6;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px;"><div><h2 style="color:#f5b942;margin:0 0 8px;">Server Session Expired</h2><p style="color:#cbbba7;font-size:14px;">Tap the Refresh button above to reconnect securely.</p></div></body></html>',
    );
    return;
  }

  const proxyPrefix = `/api/srv/${token}`;
  const cleanSub = subPathWithQuery && subPathWithQuery !== '/' ? subPathWithQuery : session.initialPath;
  const targetUrl = new URL(cleanSub.startsWith('/') ? cleanSub : `/${cleanSub}`, session.origin);

  // Enforce strict origin pinning to the admin-configured origin!
  if (targetUrl.origin !== session.origin) {
    res.status(403).send('Cross-origin proxy request blocked.');
    return;
  }

  try {
    await assertSafeExternalUrl(targetUrl.toString());
  } catch (err) {
    res.status(403).send(err instanceof Error ? err.message : 'Blocked target.');
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const method = req.method.toUpperCase();
    const headers = new Headers();

    // Forward all safe client headers (including X-*, Authorization, Range, Sec-CH-UA*, etc.)
    for (const [rawKey, rawVal] of Object.entries(req.headers)) {
      const key = rawKey.toLowerCase();
      if (!rawVal) continue;
      if (
        BLOCKED_REQ_HEADERS.has(key) ||
        key.startsWith('proxy-') ||
        key.startsWith('x-forwarded-') ||
        key.startsWith('cf-') ||
        key.startsWith('x-ksl-')
      ) {
        continue;
      }
      if ((method === 'GET' || method === 'HEAD') && key === 'content-type') continue;
      if (
        (key === 'if-none-match' || key === 'if-modified-since') &&
        typeof req.headers.accept === 'string' &&
        req.headers.accept.includes('text/html')
      ) {
        continue;
      }
      const val = Array.isArray(rawVal) ? rawVal.join(', ') : String(rawVal);
      headers.set(key, val);
    }

    // Ensure realistic browser UA & Accept-Language
    if (!headers.has('user-agent')) {
      headers.set(
        'User-Agent',
        'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      );
    }
    if (!headers.has('accept-language')) {
      headers.set('Accept-Language', 'en-US,en;q=0.9');
    }

    // Always present matching Origin / Referer / Sec-Fetch-* to the target site
    const refererPath = session.initialPath.startsWith('/') ? session.initialPath : `/${session.initialPath}`;
    headers.set('Referer', `${session.origin}${refererPath}`);
    if (method !== 'GET' && method !== 'HEAD' || targetUrl.pathname.startsWith('/api/') || req.headers.origin) {
      headers.set('Origin', session.origin);
    }
    headers.set('Sec-Fetch-Site', 'same-origin');

    // Attach isolated server-side session cookies for the remote site
    const cookieHeader = buildCookieHeader(session.cookieJar);
    if (cookieHeader) {
      headers.set('Cookie', cookieHeader);
    }

    const contentType = req.headers['content-type'];
    let body: BodyInit | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      if (typeof req.body === 'string') {
        body = req.body;
      } else if (Buffer.isBuffer(req.body)) {
        body = new Uint8Array(req.body);
      } else if (
        req.body &&
        typeof req.body === 'object' &&
        Object.keys(req.body as Record<string, unknown>).length > 0
      ) {
        if (typeof contentType === 'string' && contentType.includes('application/x-www-form-urlencoded')) {
          const params = new URLSearchParams();
          for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
            if (Array.isArray(v)) {
              for (const item of v) params.append(k, String(item));
            } else if (v !== undefined && v !== null) {
              params.append(k, String(v));
            }
          }
          body = params.toString();
        } else {
          body = JSON.stringify(req.body);
          if (!headers.has('content-type')) headers.set('Content-Type', 'application/json');
        }
      } else {
        const rawBuf = await readRawRequestBody(req);
        if (rawBuf && rawBuf.length > 0) {
          body = new Uint8Array(rawBuf);
        } else if (typeof contentType === 'string' && contentType.includes('application/json')) {
          body = '{}';
        }
      }
    }

    const upstream = await fetch(targetUrl.toString(), {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: controller.signal,
    });

    // Save remote cookies into the isolated server-side session jar (NEVER send to host browser)
    storeSetCookies(session.cookieJar, upstream.headers);

    // Handle 3xx redirects while keeping the browser inside our hidden proxy!
    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      if (loc) {
        const resolved = new URL(loc, targetUrl);
        if (resolved.origin === session.origin) {
          res.redirect(upstream.status, `${proxyPrefix}${resolved.pathname}${resolved.search}`);
          return;
        }
        // Pause cross-origin redirects rather than leaking or bypassing origin pinning
        res.status(200).setHeader('Referrer-Policy', 'no-referrer');
        res.send(
          '<!doctype html><html><body style="background:#060507;color:#f5efe6;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px;"><div><h3 style="color:#f5b942;">External Redirect Paused</h3><p style="color:#cbbba7;font-size:13px;">This page tried to navigate to another domain.</p></div></body></html>',
        );
        return;
      }
    }

    const upstreamType = upstream.headers.get('content-type') || 'application/octet-stream';
    res.status(upstream.status);

    // Forward safe response headers (Accept-Ranges, Content-Range, Content-Disposition, custom X-*, etc.)
    upstream.headers.forEach((value, key) => {
      const lk = key.toLowerCase();
      if (BLOCKED_RES_HEADERS.has(lk)) return;
      try {
        res.setHeader(key, value);
      } catch {
        // Ignore invalid header names/values
      }
    });
    res.setHeader('Content-Type', upstreamType);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store, private');
    // Explicitly do NOT forward X-Frame-Options, CSP, COEP/COOP/CORP, or Set-Cookie!

    if (method === 'HEAD' || upstream.status === 204 || upstream.status === 304) {
      res.end();
      return;
    }

    if (upstreamType.toLowerCase().includes('text/html')) {
      const html = await upstream.text();
      const rewritten = rewriteHtmlDocument(html, proxyPrefix, session.origin, session.initialPath, currentBlockFlag);
      res.send(rewritten);
      return;
    }

    if (upstreamType.toLowerCase().includes('text/css')) {
      const css = await upstream.text();
      const rewrittenCss = css.replace(/url\((["']?)\/(?!\/)/gi, `url($1${proxyPrefix}/`);
      res.send(rewrittenCss);
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    console.error('Hidden proxy fetch failed:', err);
    res.status(502).send(
      '<!doctype html><html><body style="background:#060507;color:#f5efe6;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px;"><div style="max-width:340px;"><h3 style="color:#f5b942;margin:0 0 8px;">Unable to load inside server</h3><p style="color:#cbbba7;font-size:13px;line-height:1.5;">The remote site could not be reached through the hidden proxy right now. Tap Refresh above to try again.</p></div></body></html>',
    );
  } finally {
    clearTimeout(timeout);
  }
}
