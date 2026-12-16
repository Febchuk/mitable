// @vitest-environment node
/**
 * The service worker decides which requests it may answer. RSC payloads and
 * the app shell must never come from its cache: the router then renders an old
 * tree, or an HTML document it cannot parse, and a row tap does nothing.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

type FetchEventLike = { request: RequestLike; respondWith: (r: unknown) => void };
type RequestLike = {
  method: string;
  mode: string;
  url: string;
  headers: { get: (name: string) => string | null };
};

const listeners: Record<string, (event: FetchEventLike) => void> = {};

function request(url: string, mode = "cors", headers: Record<string, string> = {}): RequestLike {
  return {
    method: "GET",
    mode,
    url,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  };
}

/** Returns true when the worker claimed the request. */
function handled(req: RequestLike) {
  const respondWith = vi.fn();
  listeners.fetch({ request: req, respondWith });
  return respondWith.mock.calls.length > 0;
}

beforeAll(() => {
  const source = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
  const cache = { match: async () => undefined, put: async () => {} };
  const scope = {
    addEventListener: (type: string, fn: (event: FetchEventLike) => void) => {
      listeners[type] = fn;
    },
    location: { origin: "https://app.example" },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const run = new Function("self", "caches", "fetch", "Response", "URL", `${source}\nreturn self;`);
  run(
    scope,
    { open: async () => cache, keys: async () => [], delete: async () => true },
    async () => new Response("ok", { status: 200 }),
    Response,
    URL
  );
  // The script registers through `self.addEventListener`.
  scope.addEventListener = scope.addEventListener;
});

describe("service worker fetch policy", () => {
  it("leaves route payloads to the router", () => {
    expect(handled(request("https://app.example/app/reports/abc?_rsc=1xyz"))).toBe(false);
    expect(handled(request("https://app.example/app/reports/abc", "cors", { rsc: "1" }))).toBe(
      false
    );
  });

  it("leaves API calls to the network", () => {
    expect(handled(request("https://app.example/api/v1/reports/abc"))).toBe(false);
  });

  it("still answers app navigations and static assets", () => {
    expect(handled(request("https://app.example/app/reports/abc", "navigate"))).toBe(true);
    expect(handled(request("https://app.example/icons/logo.png"))).toBe(true);
  });
});
