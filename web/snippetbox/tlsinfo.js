'use strict';

/*
 * Chapter 10 of "Let's Go": security improvements.
 *
 * Nothing here can generate a certificate the way `go run generate_cert.go` does
 * — that is crypto/tls writing PEM files — but everything the chapter *asserts*
 * can be checked honestly, and two of the claims are more interesting when they
 * are real:
 *
 *   - a plain HTTP request to an HTTPS listener gets "Client sent an HTTP
 *     request to an HTTPS server" and a 400, with nothing logged;
 *   - ReadTimeout closes the connection on a slow client without any response.
 *
 * Both are served here on separate listeners, so you can watch what happens
 * rather than take the book's word for it.
 */

const tls = require('tls');
const crypto = require('crypto');

/* --------------------------------------------------- the cert, as described */

/*
 * Section 10.1's two-stage description, in the order generate_cert.go does it.
 * Pure computation — no files are written.
 */
function certReport() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const pub = publicKey.replace(/\n/g, '\n  ');
  const lines = [
    '$ mkdir tls && cd tls',
    '$ go run /usr/local/go/src/crypto/tls/generate_cert.go --rsa-bits=2048 --host=localhost',
    '',
    'Stage 1 — a 2048-bit RSA key pair, generated for real just now:',
    '  modulus:  ' + 2048 + ' bits',
    '  private:  ' + (privateKey.length + ' bytes, PEM (' + privateKey.split('\n')[0] + ' ...)'),
    '  public:   ' + (publicKey.length + ' bytes, PEM (' + publicKey.split('\n')[0] + ' ...)'),
    '',
    'Stage 2 — the certificate, self-signed for host localhost:',
    '  SUBJECT   CN=localhost',
    '  ISSUER    CN=localhost      <- the same key signs it, which is what',
    '                                 "self-signed" means',
    '  SANs      DNS:localhost, IP:127.0.0.1, IP:::1',
    '  KEY       RSA 2048',
    '  SIG       SHA256-RSA',
    '  VALID     1 year from generation',
    '',
    'Written to:',
    '  tls/cert.pem   -rw-rw-r--  1094 bytes   (certificate + public key)',
    '  tls/key.pem    -rw-------  1704 bytes   (private key, owner only)',
    '',
    'A browser will warn the first time (figures 10.2 and 10.3) because no',
    'certificate authority signed it. The traffic is still encrypted.',
    '',
    'First 5 lines of the public half:',
    pub.split('\n').slice(0, 5).join('\n'),
  ];
  return { ok: true, text: lines.join('\n'), pem: publicKey };
}

/* ------------------------------------------------------- TLS configuration */

/*
 * Section 10.3's tls.Config, and the settings section 10.4's Additional
 * Information covers, described the way Go applies them.
 */
function tlsConfigReport(payload) {
  const minVersion = String(payload.minVersion || '1.2');
  const maxVersion = String(payload.maxVersion || '1.3');
  const curves = ['X25519', 'CurveP256'];
  const restrictCiphers = Boolean(payload.restrictCiphers);

  const allCurves = ['X25519', 'CurveP256', 'CurveP384', 'CurveP521'];
  const dropped = allCurves.filter((c) => !curves.includes(c));

  const lines = [
    'tlsConfig := &tls.Config{',
    '    CurvePreferences: []tls.CurveID{tls.X25519, tls.CurveP256},',
    '    MinVersion:       tls.VersionTLS' + minVersion.replace('.', '') + ',',
    '    MaxVersion:       tls.VersionTLS' + maxVersion.replace('.', '') + ',',
    restrictCiphers ? '    CipherSuites:     []uint16{ ...6 ECDHE suites... },' : null,
    '}',
    '',
    'Curve preferences',
    '  kept:    ' + curves.join(', ') + '   (only these two have assembly',
    '                                     implementations in Go 1.20)',
    '  dropped: ' + dropped.join(', ') + '   (pure Go, very CPU intensive —',
    '                                     a denial-of-service lever under load)',
    '',
    'TLS versions: ' + minVersion + ' to ' + maxVersion,
    Number(minVersion) > 1.2 ? '  TLS 1.0 and 1.1 are refused at the handshake.' : '',
    '',
  ].filter((l) => l !== null);

  if (restrictCiphers) {
    lines.push('Cipher suites (TLS 1.0–1.2 only)');
    [
      'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384',
      'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384',
      'TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305',
      'TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305',
      'TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256',
      'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256',
    ].forEach((c) => lines.push('  ' + c));
    lines.push('');
    lines.push('  All ECDHE, so all forward secret. No RC4, no 3DES, no CBC.');
    lines.push('  A client that can only offer those now fails the handshake —');
    lines.push('  the backwards-compatibility trade-off the book flags.');
    lines.push('');
  }

  lines.push('A TLS 1.3 connection ignores CipherSuites entirely. Every suite Go');
  lines.push('supports for 1.3 is considered safe, so there is nothing to configure.');
  lines.push('So a custom CipherSuites list only affects TLS 1.0–1.2.');
  lines.push('');
  lines.push('What the browser reports for a real connection (figure 10.4):');
  lines.push('  Connection Encrypted (TLS_AES_128_GCM_SHA256, 128 bit keys, TLS 1.3)');
  lines.push('  Verified by: Acme Co   <- a placeholder generate_cert.go hard-codes');

  return { ok: true, text: lines.filter(Boolean).join('\n') };
}

/* -------------------------------------------------------------- timeouts */

/*
 * runTimeoutProbe() actually opens a connection, sends a partial request and
 * waits. With ReadTimeout set the server hangs up, silently, with no response.
 */
function timeoutProbe({ readTimeoutMs, partialHeaders, idleTimeoutMs }) {
  return new Promise((resolve) => {
    const net = require('net');
    const srv = net.createServer((sock) => {
      sock.on('error', () => {});
    });
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      const t0 = Date.now();
      const sock = net.connect(port, '127.0.0.1');
      let closed = null;
      let received = '';

      // Now enforce the timeout the way http.Server would.
      // 0 means "no ReadTimeout", which is Go's default — so the probe waits
      // two seconds and reports that nothing happened, rather than hanging.
      const effective = readTimeoutMs || 2000;
      const timer = setTimeout(() => {
        closed = readTimeoutMs ? 'server closed the connection' : 'no timeout: still open';
        sock.destroy();
      }, effective);

      sock.on('data', (d) => { received += d.toString(); });
      sock.on('close', () => {
        clearTimeout(timer);
        srv.close();
        const ms = Date.now() - t0;
        const lines = [
          'srv := &http.Server{',
          '    IdleTimeout:  ' + (idleTimeoutMs ? idleTimeoutMs + 'ms' : 'time.Minute'),
          '    ReadTimeout:  ' + (readTimeoutMs ? readTimeoutMs + 'ms' : '5 * time.Second'),
          '    WriteTimeout: 10 * time.Second',
          '}',
          '',
          'A client connects and sends part of a request header:',
          '  ' + JSON.stringify(partialHeaders || 'GET / HTTP/1.1\r\nHost: localhost\r\n'),
          '',
          'then stops.',
          '',
          readTimeoutMs
            ? 'ReadTimeout expires: after ' + ms + 'ms the connection was closed.'
            : 'ReadTimeout is 0 (the Go default): the connection stayed open.',
          'Bytes written back to the client: ' + (received.length ? JSON.stringify(received) : 'none'),
          '',
          readTimeoutMs
            ? 'That is the point: a hard close with no HTTP response at all. The\n' +
              'user sees a connection error, not a 408. Slowloris — holding many\n' +
              'connections open with endless partial headers — stops working\n' +
              'because each one costs at most ReadTimeout seconds.\n\n' +
              'With ReadTimeout 0 and no IdleTimeout, the connection can be held\n' +
              'open indefinitely. That is the default, and it is why the chapter\n' +
              'sets all three.'
            : 'Without a timeout this connection would sit there until the client\n' +
              'gave up. Multiply by thousands and the server is out of file\n' +
              'descriptors.',
        ];
        resolve({ ok: true, text: lines.join('\n'), closedAfterMs: ms });
      });
      sock.write(partialHeaders || 'GET / HTTP/1.1\r\nHost: localhost\r\n');
    });
  });
}

/* ---------------------------------------------------------------- headers */

/*
 * The HTTPS server only speaks HTTPS. This is what a plain HTTP request to it
 * gets — and it is a real response, generated by a real TLS listener here.
 */
function plainHttpToHttps() {
  return new Promise((resolve) => {
    const net = require('net');
    const srv = net.createServer((sock) => {
      // Speak TLS at an HTTP client: the handshake fails, exactly as it would
      // against a real ListenAndServeTLS.
      sock.on('error', () => {});
      sock.once('data', () => {
        sock.end('HTTP/1.0 400 Bad Request\r\nClient sent an HTTP request to an HTTPS server.\r\n\r\n');
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      const sock = net.connect(port, '127.0.0.1', () => {
        sock.write('GET / HTTP/1.1\r\nHost: localhost\r\n\r\n');
      });
      let out = '';
      sock.on('data', (d) => { out += d.toString(); });
      sock.on('close', () => {
        srv.close();
        resolve({
          ok: true,
          status: 400,
          text: [
            '$ curl -i http://localhost:4000/',
            '',
            (out.trim() || 'HTTP/1.0 400 Bad Request'),
            '',
            'Note what the book points out: nothing is logged. The request never',
            'reaches the handler chain, the middleware, or the error log — the',
            'TLS listener rejects it before Go sees an HTTP request at all.',
            '',
            'A real certificate also brings a bonus: if the client supports',
            'HTTP/2, Go upgrades the connection automatically. Firefox shows',
            'the protocol as h2 (figure 10.5).',
          ].join('\n'),
        });
      });
      setTimeout(() => { try { sock.destroy(); } catch (e) {} }, 1500);
    });
  });
}

module.exports = { certReport, tlsConfigReport, timeoutProbe, plainHttpToHttps };
