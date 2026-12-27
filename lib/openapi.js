'use strict';
/** OpenAPI 3.0 description of the public /api/v1 surface (served + downloadable). */
const paths = require('./paths');

function spec(store) {
  const host = store ? (store.settings.publicHost || store.settings.domain) : 'app.zirra.ir';
  const peerSchema = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      ip: { type: 'string' },
      ip6: { type: 'string', nullable: true },
      serverId: { type: 'string' },
      enabled: { type: 'boolean' },
      suspended: { type: 'boolean' },
      online: { type: 'boolean' },
      quotaBytes: { type: 'integer', description: '0 = unlimited' },
      usedBytes: { type: 'integer' },
      expiresAt: { type: 'integer', nullable: true, description: 'unix seconds' },
      subscriptionUrl: { type: 'string' },
      lastHandshake: { type: 'integer' },
    },
  };
  const sec = [{ ApiKeyAuth: [] }, { SessionAuth: [] }];
  const idParam = {
    name: 'id',
    in: 'path',
    required: true,
    schema: { type: 'string' },
  };
  return {
    openapi: '3.0.3',
    info: {
      title: 'Portal — WireGuard Panel API',
      version: paths.version,
      description: 'Programmatic access to Portal. Create an API key in the panel (API page) — or a scoped service token (فروش و زیرساخت → توکن‌ها) — and send it as `Authorization: Bearer pk_...` / `pt_...` or `X-API-Key`. Service tokens are limited to their scopes (servers, peers, sales, certbot, metrics, backup, sub).',
    },
    servers: [{ url: `https://${host}/api/v1` }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        SessionAuth: { type: 'apiKey', in: 'cookie', name: 'portal_sid' },
      },
      schemas: { Peer: peerSchema },
    },
    security: sec,
    paths: {
      '/health': { get: { summary: 'Health probe', security: [], responses: { 200: { description: 'OK' } } } },
      '/peers': {
        get: {
          summary: 'List peers',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'online', 'suspended', 'disabled', 'expiring'] } },
            { name: 'tag', in: 'query', schema: { type: 'string' } },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['newest', 'oldest', 'name', 'usage', 'handshake'] } },
          ],
          responses: { 200: { description: 'Peer list', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, peers: { type: 'array', items: peerSchema } } } } } } },
        },
        post: {
          summary: 'Create a peer',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string' },
                    email: { type: 'string' },
                    quota: { type: 'string', description: 'e.g. "50GB" or 0 for unlimited' },
                    days: { type: 'integer', description: 'validity in days' },
                    dnsPreset: { type: 'string', enum: ['cloudflare', 'google', 'samsung', 'amazon', 'quad9', 'adguard', 'opendns', 'custom'] },
                    allowedIps: { type: 'string' },
                    tags: { type: 'array', items: { type: 'string' } },
                    serverId: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { 201: { description: 'Created' } },
        },
      },
      '/sales/plans': {
        get: { summary: 'List sales plans', responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create a plan', responses: { 201: { description: 'Created' } } },
      },
      '/sales/orders': {
        get: { summary: 'List orders (use status=pending)', responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create an order', responses: { 201: { description: 'Created' } } },
      },
      '/sales/orders/{id}/approve': {
        post: { summary: 'Approve a card-to-card order and provision the peer', parameters: [idParam], responses: { 200: { description: 'Approved' }, 409: { description: 'Already decided' } } },
      },
      '/servers/test-wgeasy': {
        post: { summary: 'Probe a wg-easy instance (url + token or password)', responses: { 200: { description: 'Reachable' }, 502: { description: 'Unreachable' } } },
      },
      '/servers/{id}/wgeasy/import': {
        post: { summary: 'Import existing wg-easy clients into the panel', parameters: [idParam], responses: { 200: { description: 'OK' } } },
      },
      '/certbot': {
        get: { summary: 'Certificate status for the panel domain', responses: { 200: { description: 'OK' } } },
        patch: { summary: 'Update certificate settings (domain, method, dns provider)', responses: { 200: { description: 'OK' } } },
      },
      '/certbot/preflight': {
        get: { summary: 'Explain what blocks issuance (DNS, port 80, Cloudflare proxy, certbot)', responses: { 200: { description: 'OK' } } },
      },
      '/certbot/issue': {
        post: { summary: 'Issue a certificate for the panel domain (HTTP-01 or DNS-01)', responses: { 200: { description: 'Issued' }, 502: { description: 'certbot or preflight failed' } } },
      },
      '/tokens': {
        get: { summary: 'List service tokens (hashes never returned)', responses: { 200: { description: 'OK' } } },
        post: { summary: 'Create a scoped service token (returned once)', responses: { 201: { description: 'Created' } } },
      },
      '/v4/status': {
        get: { summary: 'Aggregated v4 status: servers/backends, sales, certificate, tokens', responses: { 200: { description: 'OK' } } },
      },
      '/peers/{id}': {
        get: { summary: 'Peer detail (includes .conf text + subscription URL)', parameters: [idParam], responses: { 200: { description: 'OK' } } },
        patch: { summary: 'Update a peer', parameters: [idParam], responses: { 200: { description: 'OK' } } },
        delete: { summary: 'Delete a peer', parameters: [idParam], responses: { 200: { description: 'OK' } } },
      },
      '/peers/{id}/enable': { post: { summary: 'Enable peer', parameters: [idParam], responses: { 200: { description: 'OK' } } } },
      '/peers/{id}/disable': { post: { summary: 'Disable peer', parameters: [idParam], responses: { 200: { description: 'OK' } } } },
      '/peers/{id}/rotate': { post: { summary: 'Rotate keys', parameters: [idParam], responses: { 200: { description: 'OK' } } } },
      '/peers/{id}/renew': { post: { summary: 'Renew validity / quota', parameters: [idParam], responses: { 200: { description: 'OK' } } } },
      '/peers/{id}/reset-traffic': { post: { summary: 'Reset traffic counters', parameters: [idParam], responses: { 200: { description: 'OK' } } } },
      '/peers/{id}/config': { get: { summary: 'Raw WireGuard .conf (text/plain)', parameters: [idParam], responses: { 200: { description: 'conf' } } } },
      '/peers/{id}/qr.png': { get: { summary: 'QR code PNG', parameters: [idParam], responses: { 200: { description: 'PNG', content: { 'image/png': {} } } } } },
      '/servers': { get: { summary: 'List WireGuard interfaces + status', responses: { 200: { description: 'OK' } } } },
      '/stats': { get: { summary: 'Dashboard snapshot (traffic, host metrics, counters)', responses: { 200: { description: 'OK' } } } },
      '/subscriptions': { get: { summary: 'All subscription links', responses: { 200: { description: 'OK' } } } },
    },
  };
}

module.exports = { spec };
