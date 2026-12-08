import { defineConfig, normalizePath, type Plugin } from "vite";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const dir = path.dirname(fileURLToPath(import.meta.url));
const R = (p: string) => path.resolve(dir, p);

/**
 * The standalone web build reuses the *real* Spicy Lyrics rendering engine
 * (Animator, Applyer, virtualizer, CSS) straight from `src/`. Only the handful
 * of modules that are tightly coupled to the `window.Spicetify` runtime are
 * swapped for browser-friendly shims. This plugin redirects the fully-resolved
 * absolute path of each original module to its shim.
 */
function swapModules(map: Record<string, string>): Plugin {
  const resolved = new Map<string, string>(
    // The shim's id is normalized (forward slashes) so it is the same module
    // the web sources import directly. With Windows' backslashes Rollup saw two
    // different files and bundled each shim twice — one copy holding the state,
    // the engine reading the other.
    Object.entries(map).map(([from, to]) => [R(from), normalizePath(R(to))])
  );
  return {
    name: "spicy-swap-modules",
    enforce: "pre",
    resolveId(source, importer) {
      // Absolute source (rare) — match directly.
      if (path.isAbsolute(source) && resolved.has(source)) {
        return resolved.get(source)!;
      }
      if (!importer) return null;
      if (!source.startsWith(".")) return null;
      const abs = path.resolve(path.dirname(importer), source);
      const hit = resolved.get(abs);
      return hit ?? null;
    },
  };
}

/**
 * The engine's imports were authored on a case-insensitive filesystem (macOS),
 * so some resolve to a differently-cased file (e.g. `./logger` -> `Logger.ts`)
 * and some omit the extension. Rollup on Linux is strict about both. This
 * plugin retries a failed relative resolve case-insensitively across common
 * extensions.
 */
const EXTS = ["", ".ts", ".tsx", ".js", ".mjs", ".json", ".css", ".scss"];
function caseInsensitiveResolve(): Plugin {
  return {
    name: "spicy-ci-resolve",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer || !source.startsWith(".")) return null;
      const base = path.resolve(path.dirname(importer), source);
      for (const e of EXTS) if (fs.existsSync(base + e)) return null; // exact hit
      const dir = path.dirname(base);
      if (!fs.existsSync(dir)) return null;
      const wanted = path.basename(base).toLowerCase();
      const entries = fs.readdirSync(dir);
      for (const e of EXTS) {
        const target = wanted + e;
        const found = entries.find((f) => f.toLowerCase() === target);
        if (found) return path.join(dir, found);
      }
      return null;
    },
  };
}

/**
 * Everything `VITE_*` is inlined into the public bundle. A Spicy Lyrics
 * *secret* key (`sl_sk_…`) there would be published with the site, so refuse
 * to build rather than ship it: it belongs in the proxy's SPICY_API_KEY.
 */
function refuseSecretKey(): Plugin {
  return {
    name: "spicy-refuse-secret-key",
    configResolved(config) {
      for (const [name, value] of Object.entries(config.env)) {
        if (typeof value === "string" && value.trim().startsWith("sl_sk_")) {
          throw new Error(
            `${name} holds a Spicy Lyrics secret key (sl_sk_…), which would be ` +
              "published in the bundle. Put it in the proxy's SPICY_API_KEY " +
              "(web/server/.env) instead."
          );
        }
      }
    },
  };
}

/**
 * AMLL un-blurs every line while the pointer is over its player, with
 * `!important`, so no stylesheet of ours can switch that off. Scope the rule to
 * pages where line interaction is on (Settings → "Lignes interactives").
 */
function amllHoverOptOut(): Plugin {
  const rule = /&:hover (\.\w+_lyricLine), &:hover (\.\w+_lyricLineWrapper) \{/;
  const on = "#SpicyLyricsPage:not(.sl-no-line-interaction) &:hover";
  return {
    name: "spicy-amll-hover-opt-out",
    enforce: "pre",
    transform(code, id) {
      if (!normalizePath(id).includes("@applemusic-like-lyrics/core/dist/style.css")) return null;
      // Fail the build rather than silently lose the setting on an AMLL upgrade.
      if (!rule.test(code)) this.error("AMLL's hover rule has changed; update amllHoverOptOut");
      return code.replace(rule, `${on} $1, ${on} $2 {`);
    },
  };
}

/** Shown in Settings, to tell which version a bug report is about. */
function buildLabel(): string {
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: dir }).toString().trim();
    return `${sha} · ${new Date().toISOString().slice(0, 10)}`;
  } catch {
    return "dev";
  }
}

export default defineConfig({
  root: R("web"),
  define: { __BUILD__: JSON.stringify(buildLabel()) },
  base: "./",
  plugins: [
    swapModules({
      "src/components/Global/SpotifyPlayer.ts": "web/src/shim/SpotifyPlayer.ts",
      "src/components/Global/Platform.ts": "web/src/shim/Platform.ts",
      "src/components/Pages/PageView.ts": "web/src/shim/PageView.ts",
      "src/components/Utils/Fullscreen.ts": "web/src/shim/Fullscreen.ts",
      "src/components/Utils/CompactMode.ts": "web/src/shim/CompactMode.ts",
      "src/components/DynamicBG/dynamicBackground.ts": "web/src/shim/dynamicBackground.ts",
      "src/utils/Lyrics/Applyer/Credits/ApplyIsByCommunity.tsx":
        "web/src/shim/ApplyIsByCommunity.ts",
      // Drop the on-device romanization pipeline (Kuroshiro/franc + CDN loads);
      // the standalone uses API-provided transliterations instead.
      "src/utils/Lyrics/ProcessLyrics.ts": "web/src/shim/ProcessLyrics.ts",
    }),
    caseInsensitiveResolve(),
    amllHoverOptOut(),
    refuseSecretKey(),
  ],
  resolve: {
    alias: [
      // Let reused files import from the repo `src/` tree unchanged.
      { find: "@src", replacement: R("src") },
      // AMLL's unused pixi.js background renderer — see the stub.
      { find: /^@pixi\/.*$/, replacement: R("web/src/shim/pixi-stub.ts") },
    ],
  },
  build: {
    outDir: R("web/dist"),
    emptyOutDir: true,
    target: "es2020",
    sourcemap: false,
  },
});
