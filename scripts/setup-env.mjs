// Creates .env with new secrets. Never touches an existing one.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env', import.meta.url);
if (existsSync(target)) {
  console.log('.env already exists; nothing changed.');
  process.exit(0);
}
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const secrets = {
  JWT_PRIVATE_KEY_B64: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
  OTP_PEPPER: randomBytes(32).toString('hex'),
};
let text = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
for (const [name, value] of Object.entries(secrets)) text = text.replace(new RegExp(`^${name}=$`, 'm'), `${name}=${value}`);
writeFileSync(target, text, { mode: 0o600 });
console.log('Created .env with new secrets.');
