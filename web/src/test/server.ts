import { CATEGORIES, ITEMS, near, quote, STORES } from './data.ts';

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Record<string, string>;
}
type Reply = object | string | null | ((call: Call) => unknown);
class Refusal {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly message: string,
  ) {}
}

let routes: { method: string; pattern: RegExp; reply: Reply }[] = [];
/** Every request since the test began. */
export let calls: Call[] = [];
export const callsTo = (route: string) => calls.filter((c) => `${c.method} ${c.path}` === route);

/** Answers a route such as 'GET /commerce/orders/:id'. The latest answer for a route wins. */
export function on(route: string, reply: Reply) {
  const [method, path] = route.split(' ') as [string, string];
  routes.unshift({ method, pattern: new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`), reply });
}
export const refuse = (status: number, message: string, code = 'REFUSED') => new Refusal(status, code, message);

/** Refuses once and then goes on as before, for 'Try again'. */
export function failOnce(route: string, message = 'The server is resting.') {
  const [method, path] = route.split(' ') as [string, string];
  const usual = routes.find((r) => r.method === method && r.pattern.test(path))?.reply ?? null;
  let failed = false;
  on(route, (call) => {
    if (failed) return typeof usual === 'function' ? usual(call) : usual;
    failed = true;
    return refuse(500, message);
  });
}

/** Keeps a route waiting, as on a slow line. Returns what lets the usual answer through. */
export function hold(route: string) {
  const [method, path] = route.split(' ') as [string, string];
  const usual = routes.find((r) => r.method === method && r.pattern.test(path))?.reply ?? null;
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  on(route, async (call) => {
    await released;
    return typeof usual === 'function' ? usual(call) : usual;
  });
  return release;
}

export async function serve(url: string, init: RequestInit): Promise<Response> {
  const { pathname, searchParams } = new URL(url, 'http://test');
  const call: Call = {
    method: init.method ?? 'GET',
    path: pathname.replace(/^\/api/, ''),
    query: searchParams,
    body: init.body ? JSON.parse(String(init.body)) : undefined,
    headers: init.headers as Record<string, string>,
  };
  calls.push(call);
  const route = routes.find((r) => r.method === call.method && r.pattern.test(call.path));
  if (!route) throw new Error(`The test server has no answer for ${call.method} ${call.path}`);
  const answer = await (typeof route.reply === 'function' ? route.reply(call) : route.reply);
  if (answer instanceof Refusal) {
    return new Response(JSON.stringify({ code: answer.code, message: answer.message }), { status: answer.status });
  }
  return new Response(answer === null || answer === undefined ? '' : JSON.stringify(answer));
}

export function resetServer() {
  routes = [];
  calls = [];
  on('GET /commerce/stores', STORES);
  on('GET /commerce/stores/near', near());
  on('GET /commerce/stores/nearest', { store: STORES[0], etaMinutes: 8 });
  on('GET /commerce/categories', CATEGORIES);
  on('GET /commerce/stores/:id/home', [{ categoryId: 'dairy', items: ITEMS }, { categoryId: 'secret', items: [] }]);
  on('GET /commerce/stores/:id/products', { items: ITEMS, hasMore: false });
  on('GET /commerce/stores/:id/products/:product', (call: Call) => ITEMS.find((i) => call.path.endsWith(i.id)));
  on('POST /commerce/quotes', (call: Call) => quote(call.body.items, call.body.couponCode));
  on('GET /commerce/places', [{ name: 'West Patel Nagar', area: 'Delhi', lat: 28.6519, lng: 77.1629 }]);
}
