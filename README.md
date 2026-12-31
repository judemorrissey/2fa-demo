# 2fa-demo

Interactive demo of how 2FA (TOTP) works, using a real authenticator app.

Scan the QR code with Google Authenticator (or similar), type in the code from your phone, and watch the page work out the same code from the shared secret and the time.

This shows the mechanism only. It is not real protection: the secret and the check both live in the browser, whereas a real site keeps them on a server.

For how it works in code, and what a real server needs to add, see [the technical details](https://judemorrissey.com/2fa-demo/technical.html).

## Run it

Plain HTML, CSS and JS with no build step. It uses ES modules, so serve the folder rather than opening the file directly:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Test it

Checks the TOTP code against the RFC 6238 SHA-1 test vectors. Needs a recent version of Node.

```bash
node --test
```

## Credits

QR codes are drawn by [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), bundled in `vendor/qrcode-generator`.
