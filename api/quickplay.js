// API Drama V2 host confirmed by the supplied Postman collection.
const BASE = (process.env.QUICKPLAY_API_BASE || 'https://api.vorta.tech').replace(/\/+$/, '');

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      return res.status(405).json({
        success: false,
        error: 'Method not allowed'
      });
    }

    const url = new URL(req.url, 'https://vercel.local');
    const path = url.searchParams.get('path');

    const allowed = [
      '/api/v2/discover',
      '/api/v2/search',
      '/api/v2/detail',
      '/api/v2/video'
    ];

    if (!allowed.includes(path)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid API path'
      });
    }

    const upstream = new URL(BASE + path);

    for (const [k, v] of url.searchParams.entries()) {
      if (k !== 'path') {
        upstream.searchParams.set(k, v);
      }
    }

    // The Postman collection confirms HMAC-SHA256 signing.
    // Keep the existing env name for compatibility with Vercel settings.
    const key = process.env.QUICKPLAY_API_KEY;

    if (!key) {
      return res.status(500).json({
        success: false,
        error: 'QUICKPLAY_API_KEY belum dikonfigurasi'
      });
    }

    const ts = Date.now().toString();
    const fullPath = upstream.pathname + (upstream.search || '');
    const crypto = await import('crypto');

    const signature = crypto
      .createHmac('sha256', key)
      .update(`GET:${fullPath}:${ts}`)
      .digest('hex');

    let response;
    try {
      response = await fetch(upstream.toString(), {
        method: 'GET',
        headers: {
          'X-Timestamp': ts,
          'X-Signature': signature,
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(20000)
      });
    } catch (error) {
      const cause = error.cause || {};
      console.error('QuickPlay upstream fetch failed', {
        host: upstream.host,
        name: error.name,
        message: error.message,
        causeCode: cause.code,
        causeMessage: cause.message
      });
      return res.status(502).json({
        success: false,
        stage: 'upstream_fetch',
        upstreamHost: upstream.host,
        error: 'Vercel gagal menghubungi server API provider',
        reason: cause.code || cause.message || error.message || 'Unknown fetch error'
      });
    }

    const responseText = await response.text();

    res.setHeader(
      'Cache-Control',
      's-maxage=60, stale-while-revalidate=300'
    );
    res.setHeader(
      'Content-Type',
      response.headers.get('content-type') || 'application/json'
    );

    return res.status(response.status).send(responseText);
  } catch (error) {
    console.error('QuickPlay proxy error', error);
    return res.status(500).json({
      success: false,
      stage: 'proxy',
      error: error.message || 'Internal proxy error'
    });
  }
}
