import express from 'express';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { IncomingMessage, RequestOptions } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  createFirestoreProxyRouter,
  isAllowedFirestoreProxyPath,
  type HttpsRequestFn,
} from '../../routes/firestore-proxy.js';

describe('firestore-proxy route', () => {
  it('validates allowed Firestore paths strictly', () => {
    expect(isAllowedFirestoreProxyPath('/google.firestore.v1.Firestore/Listen/channel?VER=8&RID=1')).toBe(true);
    expect(isAllowedFirestoreProxyPath('/google.firestore.v1.Firestore/Write/channel?VER=8')).toBe(true);
    expect(
      isAllowedFirestoreProxyPath('/v1/projects/my-proj/databases/my-db/documents:batchGet?key=abc'),
    ).toBe(true);

    expect(isAllowedFirestoreProxyPath('/v1/chat/completions')).toBe(false);
    expect(isAllowedFirestoreProxyPath('/v1/projects/my-proj/secrets')).toBe(false);
    expect(isAllowedFirestoreProxyPath('/../../etc/passwd')).toBe(false);
    expect(isAllowedFirestoreProxyPath('/google.firestore.v1.Firestore/Other/channel')).toBe(false);
  });

  it('serves /_firestore/health and rejects disallowed methods or paths', async () => {
    const app = express();
    app.use('/_firestore', createFirestoreProxyRouter());
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
      const base = `http://127.0.0.1:${addr.port}/_firestore`;

      const healthRes = await fetch(`${base}/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ ok: true });

      const blockedPathRes = await fetch(`${base}/v1/projects/foo/other`);
      expect(blockedPathRes.status).toBe(404);

      const blockedMethodRes = await fetch(
        `${base}/google.firestore.v1.Firestore/Listen/channel?VER=8`,
        { method: 'DELETE' },
      );
      expect(blockedMethodRes.status).toBe(405);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('strips sensitive browser headers and streams WebChannel responses from upstream', async () => {
    let capturedOptions: RequestOptions | null = null;
    let capturedBody = '';

    const mockRequestFn: HttpsRequestFn = (options, callback) => {
      capturedOptions = options;
      const reqStream = new PassThrough() as PassThrough & {
        setTimeout: (ms: number) => void;
        destroy: (err?: Error) => void;
      };
      reqStream.setTimeout = () => {};

      const origEnd = reqStream.end.bind(reqStream);
      reqStream.on('data', (chunk) => {
        capturedBody += Buffer.from(chunk).toString('utf8');
      });

      const origDestroy = reqStream.destroy.bind(reqStream);
      reqStream.destroy = ((err?: Error) => origDestroy(err)) as typeof reqStream.destroy;

      const emitter = new EventEmitter();
      reqStream.end = ((chunk?: unknown, ...rest: unknown[]) => {
        if (chunk) {
          capturedBody += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        }
        const upstreamRes = new PassThrough() as PassThrough & IncomingMessage;
        upstreamRes.statusCode = 200;
        upstreamRes.headers = {
          'content-type': 'text/plain; charset=utf-8',
          'x-http-session-id': 'gsid-test',
          'set-cookie': 'secret=do-not-forward',
        };
        callback(upstreamRes);
        upstreamRes.end('[[0,["c","SID_OK","",8,15,30000]]]');
        return (origEnd as (...args: unknown[]) => PassThrough)(...rest);
      }) as typeof reqStream.end;

      void emitter;
      return reqStream as unknown as ReturnType<HttpsRequestFn>;
    };

    const app = express();
    app.use('/_firestore', createFirestoreProxyRouter({ requestFn: mockRequestFn }));
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected TCP port');
      const res = await fetch(
        `http://127.0.0.1:${addr.port}/_firestore/google.firestore.v1.Firestore/Listen/channel?VER=8&RID=1`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: 'session=local-secret',
            Origin: 'https://evil.example',
            'X-Goog-Api-Client': 'gl-js/ fire/13.5.0',
          },
          body: 'count=0',
        },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('x-http-session-id')).toBe('gsid-test');
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(await res.text()).toContain('["c","SID_OK"');

      expect(capturedOptions).not.toBeNull();
      const opts = capturedOptions!;
      expect(opts.hostname).toBe('firestore.googleapis.com');
      expect(opts.path).toBe('/google.firestore.v1.Firestore/Listen/channel?VER=8&RID=1');
      const fwdHeaders = opts.headers as Record<string, string>;
      expect(fwdHeaders.host).toBe('firestore.googleapis.com');
      expect(fwdHeaders['accept-encoding']).toBe('identity');
      expect(fwdHeaders['x-goog-api-client']).toBe('gl-js/ fire/13.5.0');
      expect(fwdHeaders.cookie).toBeUndefined();
      expect(fwdHeaders.origin).toBeUndefined();
      expect(capturedBody).toBe('count=0');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
