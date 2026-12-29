// Next's static router normally asks the host for HEAD /accounts, the route
// tree and individual .txt segments. A stalled response in a WebView leaves
// the previous screen interactive, but navigation never commits. All these
// responses already exist at build time. Keep them with this build's JS.
//
// This is an external, same-origin script. No inline code or changes to CSP.
// There are no user records in the export. They live behind the vault gate.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function useLocalRoutes(routes, pages) {
  const network = window.fetch.bind(window);
  const screens = new Set(pages);
  window.fetch = function (input, init) {
    // Limit this to Next's local navigation requests. Never handle writes,
    // third-party hosts, files picked by the user or requests from plugins.
    if (!(input instanceof URL)) return network(input, init);
    const method = init?.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") return network(input, init);
    if (method === "GET" && !init?.headers) return network(input, init);
    const url = new URL(input, location.href);
    if (url.origin !== location.origin) return network(input, init);
    const head = method === "HEAD";
    const local = head
      ? screens.has(url.pathname)
      : Object.hasOwn(routes, url.pathname) && new Headers(init?.headers).get("RSC") === "1";
    if (!local) return network(input, init);
    if (init?.signal?.aborted) return Promise.reject(init.signal.reason);
    const response = new Response(head ? null : routes[url.pathname], {
      headers: { "Content-Type": head ? "text/html" : "text/plain;charset=utf-8" }
    });
    Object.defineProperty(response, "url", { value: url.href });
    return Promise.resolve(response);
  };
}

const root = "out";
const buildId = readFileSync(".next/BUILD_ID", "utf8").trim();
if (!/^[\w-]+$/.test(buildId)) throw new Error("Missing Next build ID");
const script = "routes-" + buildId + ".js";
const routes = {};
const pages = [];
const decoder = new TextDecoder("utf-8", { fatal: true });
function add(path, key = path) {
  routes["/" + key] = decoder.decode(readFileSync(join(root, path)));
}

// Paths in the export are URL paths, including on the Windows runner.
for (const source of readdirSync("app", { recursive: true })) {
  const relative = source.replaceAll("\\", "/");
  if (relative !== "page.tsx" && !relative.endsWith("/page.tsx")) continue;
  const home = relative === "page.tsx";
  const page = home ? "index" : relative.slice(0, -"/page.tsx".length);
  pages.push(home ? "/" : "/" + page);
  add(page + ".txt");
  const prefix = home ? "" : page + "/";
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const file = entry.name;
    if (!file.startsWith("__next.")) continue;
    if (file.endsWith(".txt")) add(prefix + file);
    else if (entry.isDirectory()) {
      // Windows export emits __next.accounts/__PAGE__.txt while Next
      // requests __next.accounts.__PAGE__.txt on every platform.
      for (const child of readdirSync(join(root, prefix, file), { recursive: true })) {
        if (!child.endsWith(".txt")) continue;
        const segment = child.replaceAll("\\", "/");
        add(prefix + file + "/" + segment, prefix + file + "." + segment.replaceAll("/", "."));
      }
    }
  }
}
if (!routes["/index.txt"] || !routes["/transactions.txt"]) throw new Error("Incomplete export");
writeFileSync(
  join(root, script),
  `(${useLocalRoutes})(${JSON.stringify(routes)},${JSON.stringify(pages)});\n`
);
for (const page of pages) {
  const file = join(root, page === "/" ? "index.html" : page.slice(1) + ".html");
  const html = readFileSync(file, "utf8");
  if (!html.includes("<head>")) throw new Error("No head in " + file);
  const tag = `<script src="/${script}"></script>`;
  if (!html.includes(tag)) writeFileSync(file, html.replace("<head>", "<head>" + tag));
}
console.log("Packed local navigation for", pages.length, "screens");
