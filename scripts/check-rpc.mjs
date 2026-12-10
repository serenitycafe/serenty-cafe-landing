#!/usr/bin/env node
/**
 * Panel ↔ veritabanı sözleşme denetimi.
 *
 * src/ altındaki her
 *   - rpc("ad", {...}) / supabase.rpc("ad", {...}) çağrısını,
 *   - supabase.from("tablo") kullanımını (select / insert / update sütunlarıyla),
 *   - useCrud("tablo", …) + CrudSection toDb alanlarını,
 *   - saveRow("tablo", {...}) çağrısını,
 *   - invokeFn("edge-fn") çağrısını
 * supabase/migrations/*.sql ve supabase/functions ile karşılaştırır:
 *   fonksiyon var mı, verilen her parametre imzada var mı, varsayılanı olmayan parametreler
 *   verilmiş mi, tablo ve sütunlar var mı.
 *
 * Kullanım:  node scripts/check-rpc.mjs            (varsayılan: ../serentycafe-app/supabase)
 *            SUPABASE_DIR=/yol/supabase node scripts/check-rpc.mjs
 * Çıkış kodu: sorun varsa 1.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "panel", "src");
const SUPA = resolve(process.env.SUPABASE_DIR || join(ROOT, "..", "serentycafe-app", "supabase"));
const MIG = join(SUPA, "migrations");
const FNS = join(SUPA, "functions");

if (!existsSync(MIG)) {
  console.error(`Migrations klasörü bulunamadı: ${MIG}\nSUPABASE_DIR ortam değişkeniyle yolu ver.`);
  process.exit(2);
}

// ---------------------------------------------------------------- yardımcılar
const walk = (dir, exts) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p, exts) : exts.some((e) => n.endsWith(e)) ? [p] : [];
  });

/** s[i] açılış parantezi/süslüsü iken eşleşen kapanışın indeksini döndürür (dize ve şablonları atlar). */
function matchClose(s, i) {
  const open = s[i];
  const close = { "(": ")", "{": "}", "[": "]" }[open];
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'" || c === "`") {
      k = skipString(s, k);
      continue;
    }
    if (c === "/" && s[k + 1] === "/") {
      k = s.indexOf("\n", k);
      if (k < 0) return -1;
      continue;
    }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return k;
  }
  return -1;
}

function skipString(s, k) {
  const q = s[k];
  for (let j = k + 1; j < s.length; j++) {
    if (s[j] === "\\") {
      j++;
      continue;
    }
    if (q === "`" && s[j] === "$" && s[j + 1] === "{") {
      j = matchClose(s, j + 1);
      continue;
    }
    if (s[j] === q) return j;
  }
  return s.length;
}

/** Nesne değişmezinin (süslüler dahil) en üst düzey anahtarları; ...(x ? {a} : {}) yayılımlarındaki anahtarlar da. */
function objectKeys(obj) {
  const body = obj.trim().replace(/^\{/, "").replace(/\}$/, "");
  const keys = [];
  let depth = 0;
  let start = 0;
  const parts = [];
  for (let k = 0; k < body.length; k++) {
    const c = body[k];
    if (c === '"' || c === "'" || c === "`") {
      k = skipString(body, k);
      continue;
    }
    if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      parts.push(body.slice(start, k));
      start = k + 1;
    }
  }
  parts.push(body.slice(start));
  for (let p of parts) {
    p = p.trim();
    if (!p) continue;
    if (/^\.\.\.[A-Za-z_$][\w$]*$/.test(p)) {
      keys.push(p); // ...ident — çağıran çözer
      continue;
    }
    if (p.startsWith("...")) {
      // ...(isNew ? { id: … } : {})  → iç nesnelerin anahtarları
      for (let k = 0; k < p.length; k++) {
        if (p[k] === "{") {
          const e = matchClose(p, k);
          if (e > k + 1) keys.push(...objectKeys(p.slice(k, e + 1)));
          k = e;
        }
      }
      continue;
    }
    const m = p.match(/^["']?([A-Za-z_$][\w$]*)["']?\s*(:|$)/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

function resolveObject(src, ident) {
  const m = src.match(new RegExp(`const\\s+${ident}\\s*=\\s*\\{`));
  if (!m) return null;
  const at = m.index + m[0].length - 1;
  return objectKeys(src.slice(at, matchClose(src, at) + 1)).filter((k) => !k.startsWith("..."));
}

const lineOf = (s, idx) => s.slice(0, idx).split("\n").length;

// ---------------------------------------------------------------- şema
const sql = walk(MIG, [".sql"])
  .sort()
  .map((f) => readFileSync(f, "utf8"))
  .join("\n")
  .replace(/--[^\n]*/g, "");

/** fonksiyonlar: ad → [{ params:[{name, hasDefault}] }] (aşırı yükleme olabilir) */
const functions = new Map();
for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)\s*\(/gi)) {
  const open = m.index + m[0].length - 1;
  const close = matchClose(sql, open);
  const inner = sql.slice(open + 1, close);
  const params = [];
  let depth = 0;
  let start = 0;
  const raw = [];
  for (let k = 0; k < inner.length; k++) {
    const c = inner[k];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      raw.push(inner.slice(start, k));
      start = k + 1;
    }
  }
  raw.push(inner.slice(start));
  for (const r of raw.map((x) => x.trim()).filter(Boolean)) {
    const mm = r.match(/^(?:in\s+|out\s+|inout\s+)?(\w+)\s+/i);
    if (!mm) continue;
    if (/^out\s/i.test(r)) continue;
    params.push({ name: mm[1], hasDefault: /\s(default\s|=)/i.test(r) });
  }
  const list = functions.get(m[1]) || [];
  list.push({ params });
  functions.set(m[1], list);
}

/** tablolar: ad → Set(sütunlar) */
const tables = new Map();
for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)\s*\(/gi)) {
  const open = m.index + m[0].length - 1;
  const close = matchClose(sql, open);
  const inner = sql.slice(open + 1, close);
  const cols = new Set();
  let depth = 0;
  let start = 0;
  const parts = [];
  for (let k = 0; k < inner.length; k++) {
    const c = inner[k];
    if (c === "'") {
      k = inner.indexOf("'", k + 1);
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      parts.push(inner.slice(start, k));
      start = k + 1;
    }
  }
  parts.push(inner.slice(start));
  for (const p of parts) {
    const mm = p.trim().match(/^"?(\w+)"?\s+/);
    if (mm && !/^(primary|unique|check|constraint|foreign|exclude)$/i.test(mm[1])) cols.add(mm[1]);
  }
  tables.set(m[1], cols);
}
for (const m of sql.matchAll(/alter\s+table\s+(?:only\s+)?public\.(\w+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?(\w+)/gi)) {
  tables.get(m[1])?.add(m[2]);
}
const views = new Set([...sql.matchAll(/create\s+(?:or\s+replace\s+)?view\s+public\.(\w+)/gi)].map((m) => m[1]));
const edgeFns = existsSync(FNS) ? new Set(readdirSync(FNS).filter((n) => !n.startsWith("_") && statSync(join(FNS, n)).isDirectory())) : new Set();

// ---------------------------------------------------------------- kaynak tarama
const problems = [];
const stats = { rpc: 0, rpcNames: new Set(), from: 0, tables: new Set(), crud: 0, fns: new Set(), columns: 0 };
const report = (file, line, msg) => problems.push(`${relative(ROOT, file)}:${line}  ${msg}`);

function checkColumns(file, line, table, cols, what) {
  const known = tables.get(table);
  if (!known) return;
  const src = readFileSync(file, "utf8");
  cols = cols.flatMap((c) => (c.startsWith("...") ? resolveObject(src, c.slice(3)) || [] : [c]));
  for (const c of cols) {
    stats.columns++;
    if (!known.has(c)) report(file, line, `${table}: ${what} sütunu yok → ${c}`);
  }
}

function selectColumns(spec) {
  // "id, name, profile:profiles(first_name)" → { cols:[id,name], embeds:[profiles] }
  const cols = [];
  const embeds = [];
  let depth = 0;
  let start = 0;
  const parts = [];
  for (let k = 0; k < spec.length; k++) {
    if (spec[k] === "(") depth++;
    else if (spec[k] === ")") depth--;
    else if (spec[k] === "," && depth === 0) {
      parts.push(spec.slice(start, k));
      start = k + 1;
    }
  }
  parts.push(spec.slice(start));
  for (let p of parts.map((x) => x.trim()).filter(Boolean)) {
    if (p === "*") continue;
    p = p.replace(/^\w+:/, "");
    const em = p.match(/^(\w+)(?:!\w+)?\s*\(/);
    if (em) embeds.push(em[1]);
    else cols.push(p.replace(/::\w+$/, "").replace(/->.*$/, ""));
  }
  return { cols, embeds };
}

function stringConst(src, ident) {
  const m = src.match(new RegExp(`const\\s+${ident}\\s*=\\s*((?:"[^"]*"\\s*\\+?\\s*)+)`));
  return m ? [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1]).join("") : null;
}

for (const file of walk(SRC, [".js", ".jsx"])) {
  const src = readFileSync(file, "utf8");

  // rpc("ad", {...})
  for (const m of src.matchAll(/(?:\.rpc|\brpc)\(\s*["'](\w+)["']\s*(,\s*)?/g)) {
    stats.rpc++;
    stats.rpcNames.add(m[1]);
    const line = lineOf(src, m.index);
    const defs = functions.get(m[1]);
    if (!defs) {
      report(file, line, `RPC yok: ${m[1]}`);
      continue;
    }
    let passed = [];
    let dynamic = false;
    if (m[2]) {
      const at = m.index + m[0].length;
      if (src[at] === "{") passed = objectKeys(src.slice(at, matchClose(src, at) + 1));
      else {
        const id = src.slice(at).match(/^[A-Za-z_$][\w$]*/)?.[0];
        passed = id ? [`...${id}`] : [];
        if (!id) dynamic = true;
      }
      // ...ident yayılımlarını aynı dosyadaki "const ident = { … }" ile çöz
      passed = passed.flatMap((k) => {
        if (!k.startsWith("...")) return [k];
        const r = resolveObject(src, k.slice(3));
        if (r) return r;
        dynamic = true;
        return [];
      });
    }
    const ok = defs.some((d) => {
      const names = new Set(d.params.map((p) => p.name));
      if (passed.some((p) => !names.has(p))) return false;
      if (dynamic) return true;
      return d.params.every((p) => p.hasDefault || passed.includes(p.name));
    });
    if (!ok) {
      const sig = defs.map((d) => `${m[1]}(${d.params.map((p) => p.name + (p.hasDefault ? "?" : "")).join(", ")})`).join(" | ");
      report(file, line, `RPC parametreleri uyuşmuyor: ${m[1]}({${passed.join(", ")}}) ≠ ${sig}`);
    }
  }

  // supabase.from("tablo")… (storage.from hariç)
  for (const m of src.matchAll(/\bsupabase\s*\.from\(\s*([^)]*?)\s*\)/g)) {
    const arg = m[1];
    const line = lineOf(src, m.index);
    const lit = arg.match(/^["'](\w+)["']$/);
    if (!lit) {
      if (!/^\w+\.table$|^table$/.test(arg)) report(file, line, `Dinamik tablo adı denetlenemedi: from(${arg})`);
      continue;
    }
    const t = lit[1];
    stats.from++;
    stats.tables.add(t);
    if (!tables.has(t) && !views.has(t)) {
      report(file, line, `Tablo yok: ${t}`);
      continue;
    }
    // zincirdeki ilk select/insert/update/eq/order (aynı ifade içinde, ~400 karakter)
    const tail = src.slice(m.index + m[0].length, m.index + m[0].length + 600);
    const chainEnd = tail.search(/;|\n\s*\n|\)\)\s*\|\|/);
    const chain = chainEnd > 0 ? tail.slice(0, chainEnd) : tail;
    for (const sm of chain.matchAll(/\.select\(\s*(?:"([^"]*)"|(\w+))/g)) {
      const spec = sm[1] ?? stringConst(src, sm[2]);
      if (spec == null) continue;
      const { cols, embeds } = selectColumns(spec);
      checkColumns(file, line, t, cols, "select");
      for (const e of embeds) if (!tables.has(e)) report(file, line, `Gömülü tablo yok: ${e}`);
    }
    for (const fm of chain.matchAll(/\.(eq|neq|lt|lte|gt|gte|order|not|is|ilike|in)\(\s*"(\w+)"/g)) checkColumns(file, line, t, [fm[2]], fm[1]);
    for (const wm of chain.matchAll(/\.(insert|update|upsert)\(\s*\{/g)) {
      const at = chain.indexOf("{", wm.index);
      checkColumns(file, line, t, objectKeys(chain.slice(at, matchClose(chain, at) + 1)), wm[1]);
    }
  }

  // tablo: "x" (ör. DEEP_LINK_KINDS)
  for (const m of src.matchAll(/\btable:\s*"(\w+)"/g)) {
    if (!tables.has(m[1])) report(file, lineOf(src, m.index), `Tablo yok: ${m[1]}`);
    else stats.tables.add(m[1]);
  }

  // useCrud("tablo", { key, order }) + CrudSection toDb
  const crudVars = new Map();
  for (const m of src.matchAll(/const\s+(\w+)\s*=\s*useCrud\(\s*"(\w+)"\s*(,\s*\{[^;]*?\})?\s*\)/g)) {
    stats.crud++;
    const t = m[2];
    const line = lineOf(src, m.index);
    stats.tables.add(t);
    if (!tables.has(t)) {
      report(file, line, `Tablo yok: ${t}`);
      continue;
    }
    crudVars.set(m[1], t);
    const opts = m[3] || "";
    const key = opts.match(/key:\s*"(\w+)"/);
    if (key) checkColumns(file, line, t, [key[1]], "anahtar");
    else checkColumns(file, line, t, ["id"], "anahtar");
    const order = opts.match(/order:\s*\[(.*)\]/);
    if (order) checkColumns(file, line, t, [...order[1].matchAll(/\[\s*"(\w+)"/g)].map((x) => x[1]), "sıralama");
    else checkColumns(file, line, t, ["sort"], "sıralama");
  }
  for (const m of src.matchAll(/<CrudSection\b/g)) {
    const end = src.indexOf("/>\n", m.index);
    const block = src.slice(m.index, end > 0 ? end : undefined);
    const cv = block.match(/crud=\{(\w+)\}/);
    const t = cv && crudVars.get(cv[1]);
    if (!t) continue;
    const kf = block.match(/keyField="(\w+)"/);
    if (kf) checkColumns(file, lineOf(src, m.index), t, [kf[1]], "keyField");
    const td = block.search(/toDb=\{/);
    if (td >= 0) {
      const arrow = block.indexOf("=> (", td);
      const at = block.indexOf("{", arrow);
      if (arrow > 0 && at > 0) checkColumns(file, lineOf(src, m.index + at), t, objectKeys(block.slice(at, matchClose(block, at) + 1)), "toDb");
    }
  }

  // saveRow("tablo", {...})
  for (const m of src.matchAll(/saveRow\(\s*"(\w+)"\s*,\s*/g)) {
    const t = m[1];
    stats.tables.add(t);
    if (!tables.has(t)) {
      report(file, lineOf(src, m.index), `Tablo yok: ${t}`);
      continue;
    }
    const at = m.index + m[0].length;
    if (src[at] === "{") checkColumns(file, lineOf(src, m.index), t, objectKeys(src.slice(at, matchClose(src, at) + 1)), "saveRow");
  }

  // invokeFn("edge-fn") / functions.invoke("edge-fn")
  for (const m of src.matchAll(/(?:invokeFn|functions\.invoke)\(\s*["']([\w-]+)["']/g)) {
    stats.fns.add(m[1]);
    if (!edgeFns.has(m[1])) report(file, lineOf(src, m.index), `Edge function yok: ${m[1]}`);
  }
}

// ---------------------------------------------------------------- sonuç
console.log(`Şema: ${functions.size} fonksiyon, ${tables.size} tablo, ${edgeFns.size} edge function (${relative(ROOT, SUPA) || SUPA})`);
console.log(
  `Panel: ${stats.rpc} rpc çağrısı (${stats.rpcNames.size} farklı), ${stats.from} from() + ${stats.crud} useCrud, ${stats.tables.size} tablo, ${stats.columns} sütun denetimi, edge: ${[...stats.fns].join(", ") || "—"}`,
);
if (problems.length) {
  console.log(`\n${problems.length} sorun:`);
  for (const p of problems) console.log("  ✗ " + p);
  process.exit(1);
}
console.log("✓ Tüm RPC, tablo, sütun ve edge function başvuruları şemayla uyumlu.");
