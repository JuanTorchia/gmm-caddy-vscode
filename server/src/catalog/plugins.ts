/**
 * Names added by widely used plugins (FrankenPHP and the modules it bundles, crowdsec,
 * rate limiting, …). They are not part of the standard distribution, but a Caddyfile
 * that uses them is written for a build that includes them, so they are not reported
 * as unknown. Their blocks are not checked.
 */
const DIRECTIVES = new Set([
  'php', // github.com/dunglas/frankenphp
  'php_server', // github.com/dunglas/frankenphp
  'mercure', // github.com/dunglas/mercure
  'vulcain', // github.com/dunglas/vulcain
  'crowdsec', // github.com/hslatman/caddy-crowdsec-bouncer
  'appsec', // github.com/hslatman/caddy-crowdsec-bouncer
  'rate_limit', // github.com/mholt/caddy-ratelimit
  'coraza_waf', // github.com/corazawaf/coraza-caddy
  'authenticate', // github.com/greenpau/caddy-security
  'authorize', // github.com/greenpau/caddy-security
  'cache', // github.com/caddyserver/cache-handler
  'replace', // github.com/caddyserver/replace-response
  'forward_proxy', // github.com/caddyserver/forwardproxy
  'webdav', // github.com/mholt/caddy-webdav
  'cgi', // github.com/aksdb/caddy-cgi
]);

const GLOBAL_OPTIONS = new Set([
  'frankenphp', // github.com/dunglas/frankenphp
  'crowdsec', // github.com/hslatman/caddy-crowdsec-bouncer
  'security', // github.com/greenpau/caddy-security
  'cache', // github.com/caddyserver/cache-handler
  'layer4', // github.com/mholt/caddy-l4
  'dynamic_dns', // github.com/mholt/caddy-dynamicdns
]);

/** `<directive> <subdirective>` pairs plugins add to standard directives. */
const SUBDIRECTIVES = new Set([
  'encode br', // github.com/dunglas/caddy-cbrotli, bundled with FrankenPHP
]);

export function isPluginDirective(name: string): boolean {
  return DIRECTIVES.has(name);
}

export function isPluginGlobalOption(name: string): boolean {
  return GLOBAL_OPTIONS.has(name);
}

export function isPluginSubdirective(directive: string, name: string): boolean {
  return SUBDIRECTIVES.has(`${directive} ${name}`);
}
