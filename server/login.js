'use strict';

// One-time Steam login, done in the server's terminal.
// Stores only a refresh token (data/token.json). The password never goes through the app or to disk.
//
//   npm run login       username + password + Steam Guard
//   npm run login:qr    QR code, approved in the Steam mobile app

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const {
  LoginSession,
  EAuthTokenPlatformType,
  EAuthSessionGuardType,
} = require('steam-session');
const qrcode = require('qrcode-terminal');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const TOKEN_FILE = path.join(DATA_DIR, 'token.json');

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function askHidden(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  process.stdout.write(question);
  rl.stdoutMuted = true;
  rl._writeToOutput = () => {}; // hide what you type
  return new Promise((resolve) => {
    rl.question('', (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

function steamIdFromToken(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return payload.sub || null;
  } catch {
    return null;
  }
}

async function main() {
  const useQr = process.argv[2] === 'qr';
  const session = new LoginSession(EAuthTokenPlatformType.SteamClient);

  const authenticated = new Promise((resolve, reject) => {
    session.on('authenticated', resolve);
    session.on('timeout', () => reject(new Error('Timed out.')));
    session.on('error', reject);
  });
  authenticated.catch(() => {}); // avoids an unhandled rejection warning before the await

  let accountName = null;

  if (useQr) {
    const r = await session.startWithQR();
    console.log('\nOpen the Steam mobile app, go to Steam Guard and scan this QR code:\n');
    qrcode.generate(r.qrChallengeUrl, { small: true });
    console.log(`\n(or open this link on your phone: ${r.qrChallengeUrl})\n`);
  } else {
    accountName = (await ask('Steam username: ')).trim();
    const password = await askHidden('Password: ');
    const r = await session.startWithCredentials({ accountName, password });

    if (r.actionRequired) {
      const types = (r.validActions || []).map((a) => a.type);
      const canCode =
        types.includes(EAuthSessionGuardType.DeviceCode) || types.includes(EAuthSessionGuardType.EmailCode);
      const canConfirm =
        types.includes(EAuthSessionGuardType.DeviceConfirmation) ||
        types.includes(EAuthSessionGuardType.EmailConfirmation);

      if (canConfirm) console.log('You can approve the request in the Steam mobile app.');
      if (canCode) {
        const code = (await ask('Steam Guard code (or Enter if you approved in the app): ')).trim();
        if (code) await session.submitSteamGuardCode(code);
      } else if (canConfirm) {
        console.log('Waiting for approval...');
      }
    }
  }

  await authenticated;

  const refreshToken = session.refreshToken;
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    TOKEN_FILE,
    JSON.stringify(
      {
        refreshToken,
        accountName: session.accountName || accountName,
        steamId: steamIdFromToken(refreshToken),
        createdAt: new Date().toISOString(),
      },
      null,
      2
    ),
    { mode: 0o600 }
  );

  console.log(`\nDone. Token saved to ${TOKEN_FILE}. Restart the server to use it.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(`\nFailed: ${err.message}`);
  process.exit(1);
});
