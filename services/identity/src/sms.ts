import type { Logger } from 'pino';
import type { Config } from './config.js';

export type SendSms = (phone: string, message: string) => Promise<void>;

export function createSms(config: Config, log: Logger): SendSms {
  if (config.SMS_PROVIDER === 'console') {
    return async (phone, message) => log.warn({ phone, message }, 'SMS (console provider, not delivered)');
  }
  const url = `https://api.twilio.com/2010-04-01/Accounts/${config.TWILIO_ACCOUNT_SID}/Messages.json`;
  const auth = Buffer.from(`${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`).toString('base64');
  return async (phone, message) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Basic ${auth}` },
      body: new URLSearchParams({ To: phone, From: config.TWILIO_FROM, Body: message }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`Twilio responded ${res.status}`);
  };
}
