// Scoped, read-only DNS/routing/firewall/TLS evidence. Never print resolved IPs or environment values.
import { lookup, Resolver } from "node:dns/promises";
import { readFile, access, mkdir, writeFile } from "node:fs/promises";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import https from "node:https";
import { isIP, createConnection } from "node:net";
import { resolve } from "node:path";
import { X509Certificate, createHash } from "node:crypto";
import { homedir } from "node:os";

const execute = promisify(execFile);
const systemChecks = process.argv[2] !== "--network-only";
const output = resolve(process.argv[systemChecks ? 2 : 3]);
const hosts = ["xcdn.khfed.com", "jx.wuzhoupai.com"];
const report = { checkedAt: new Date().toISOString(), systemChecks, dns: [], tls: [], system: {} };
async function command(program, args) {
  try { const task = execute(program, args, { timeout: 8000, maxBuffer: 512 * 1024 }); task.child.stdin.end();
    const { stdout, stderr } = await task; return { ok: true, stdout, stderr }; }
  catch (error) { return { ok: false, code: typeof error.code === "number" ? error.code : error.code || error.name, stdout: error.stdout || "", stderr: error.stderr || "" }; }
}
function publicIp(address) {
  if (typeof address !== "string" || isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  return a >= 1 && a <= 223 && a !== 10 && a !== 127 && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || (b === 0 && [0, 2].includes(c)))) &&
    !(a === 100 && b >= 64 && b <= 127) && !(a === 198 && ([18, 19].includes(b) || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}
async function tlsProbe(host, port, address, dnsSource) {
  const start = Date.now();
  const row = { origin: `https://${host}${port === 443 ? "" : `:${port}`}`, dnsSource };
  if (!publicIp(address)) return { ...row, error: "non_public_dns_answer" };
  await new Promise(done => {
    const request = https.request({ hostname: host, port, path: "/", method: "HEAD", servername: host,
      signal: AbortSignal.timeout(8000),
      lookup: (_host, options, callback) => options.all ? callback(null, [{ address, family: 4 }]) : callback(null, address, 4),
    }, response => { row.status = response.statusCode; response.destroy(); done(); });
    request.on("socket", socket => {
      socket.on("connect", () => { row.tcpMs = Date.now() - start; });
      socket.on("secureConnect", () => { row.tlsMs = Date.now() - start; row.authorized = socket.authorized; });
    });
    request.on("error", error => {
      row.error = error.code || error.name;
      if (error.cert) row.certificate = { validFrom: error.cert.valid_from, validTo: error.cert.valid_to,
        hostnameMatches: !error.reason?.includes("not in the cert") };
      done();
    });
    request.end();
  });
  row.totalMs = Date.now() - start;
  return row;
}

async function tcpPath(host, port, address) {
  const row = { host, port };
  if (!publicIp(address)) return { ...row, error: "non_public_dns_answer" };
  // Existing system tools only. No firewall, route, package or proxy changes.
  const trace = await command("sudo", ["-n", "timeout", "7", "traceroute", "-n", "-T",
    "-p", String(port), "-q", "1", "-N", "20", "-w", "0.2", "-m", "20", address]);
  const hops = trace.stdout.split("\n").map(line => line.match(/^\s*(\d+)\s+(.*)$/)).filter(Boolean);
  row.trace = { available: hops.length > 0, ...(trace.ok ? {} : { exit: trace.code }),
    hops: hops.map(match => ({ hop: Number(match[1]), replied: !/^\*\s*$/.test(match[2]),
      destination: match[2].trim().split(/\s+/)[0] === address,
      unreachable: /![A-Z]/.test(match[2]) })) };
  const capture = spawn("sudo", ["-n", "timeout", "--signal=INT", "9", "tcpdump", "-n", "-l",
    "-i", "any", "-s", "80", `host ${address} and tcp port ${port}`], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  const completed = new Promise(done => {
    capture.on("error", () => done({ started: false }));
    capture.on("close", code => done({ started: /listening on/.test(stderr), code }));
  });
  capture.stdout.on("data", chunk => { if (stdout.length < 32768) stdout += chunk.toString(); });
  capture.stderr.on("data", chunk => { if (stderr.length < 4096) stderr += chunk.toString(); });
  await new Promise(done => setTimeout(done, 250));
  const start = Date.now();
  await new Promise(done => {
    const socket = createConnection({ host: address, port, timeout: 6000 });
    let finished = false;
    const finish = () => { if (finished) return; finished = true; socket.destroy(); done(); };
    socket.on("connect", () => { row.connected = true; row.tcpMs = Date.now() - start; finish(); });
    socket.on("timeout", () => { row.error = "tcp_timeout"; finish(); });
    socket.on("error", error => { row.error = error.code || error.name; finish(); });
  });
  const captured = await completed;
  const lines = stdout.split("\n");
  const sent = lines.filter(line => line.includes(`> ${address}.${port}:`));
  const received = lines.filter(line => line.includes(`${address}.${port} >`));
  row.capture = { started: captured.started,
    outboundSyn: sent.filter(line => /Flags \[S\]/.test(line)).length,
    inboundSynAck: received.filter(line => /Flags \[S\.\]/.test(line)).length,
    inboundRst: received.filter(line => /Flags \[R\.?\]/.test(line)).length };
  return row;
}

const addresses = new Map();
for (const host of hosts) {
  const lookups = await Promise.all(["system", "cloudflare", "google", "cloudflare_https", "google_https"].map(async source => {
    const start = Date.now();
    try {
      let values;
      if (source === "system") values = (await lookup(host, { all: true })).filter(a => a.family === 4).map(a => a.address);
      else if (source.endsWith("_https")) {
        const url = new URL(source === "cloudflare_https" ? "https://cloudflare-dns.com/dns-query" : "https://dns.google/resolve");
        url.searchParams.set("name", host); url.searchParams.set("type", "A");
        const payload = await new Promise((done, fail) => {
          const request = https.get(url, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(6000) }, response => {
            if (response.statusCode !== 200) { response.destroy(); fail(Object.assign(new Error(), { code: `dns_https_status_${response.statusCode}` })); return; }
            const chunks = []; let size = 0;
            response.on("data", chunk => { size += chunk.length; if (size > 65536) response.destroy(new Error("dns_response_too_large")); else chunks.push(chunk); });
            response.on("error", fail);
            response.on("end", () => { try { done(JSON.parse(Buffer.concat(chunks).toString())); } catch (error) { fail(error); } });
          });
          request.on("error", fail);
        });
        if (payload.Status !== 0) throw Object.assign(new Error(), { code: `dns_response_status_${payload.Status}` });
        values = (payload.Answer || []).filter(answer => answer.type === 1 && isIP(answer.data) === 4).map(answer => answer.data);
      }
      else { const resolver = new Resolver({ timeout: 3000, tries: 1 }); resolver.setServers([source === "cloudflare" ? "1.1.1.1" : "8.8.8.8"]); values = await resolver.resolve4(host); }
      return { source, values: [...new Set(values)].sort(), durationMs: Date.now() - start };
    } catch (error) { return { source, values: [], error: error.code || error.name, durationMs: Date.now() - start }; }
  }));
  const system = lookups[0].values;
  addresses.set(host, system);
  const unique = new Set();
  for (const view of lookups) {
    report.dns.push({ host, source: view.source, durationMs: view.durationMs, error: view.error,
      addressCount: view.values.length, allPublic: view.values.length > 0 && view.values.every(publicIp),
      answerFingerprint: createHash("sha256").update(view.values.join(",")).digest("hex").slice(0, 16),
      matchesSystem: JSON.stringify(view.values) === JSON.stringify(system) });
    for (const address of view.values.slice(0, 2)) {
      if (unique.has(address)) continue; unique.add(address);
      const ports = host === "xcdn.khfed.com" ? [443, 8443] : [8443];
      report.tls.push(...await Promise.all(ports.map(port => tlsProbe(host, port, address, view.source))));
    }
  }
}

let pathChecks;
if (systemChecks) {
  pathChecks = Promise.all([
    ["jx.wuzhoupai.com", 8443, addresses.get("jx.wuzhoupai.com")?.find(publicIp)],
    ["xcdn.khfed.com", 443, addresses.get("xcdn.khfed.com")?.find(publicIp)],
    ["dmbus.cc", 443, (await lookup("dmbus.cc", { all: true }).catch(() => [])).find(a => a.family === 4 && publicIp(a.address))?.address],
  ].map(([host, port, address]) => tcpPath(host, port, address)));
  const checks = await Promise.all([
    readFile("/etc/hosts", "utf8").catch(() => ""),
    readFile("/etc/resolv.conf", "utf8").catch(() => ""),
    command("sudo", ["-n", "ufw", "status", "verbose"]),
    command("sudo", ["-n", "iptables-save"]),
    command("sudo", ["-n", "nft", "-j", "list", "ruleset"]),
    command("systemctl", ["show", "dorigumi", "-p", "PrivateNetwork", "-p", "IPAddressDeny", "-p", "RestrictAddressFamilies"]),
    command("timedatectl", ["show", "-p", "NTPSynchronized"]),
  ]);
  report.system.hostsOverrides = hosts.map(host => ({ host, present: checks[0].split("\n").some(line =>
    line.split("#")[0].trim().split(/\s+/).slice(1).includes(host)) }));
  const nameservers = [...checks[1].matchAll(/^nameserver\s+(\S+)/gm)].map(m => m[1]);
  report.system.resolver = { count: nameservers.length, localStub: nameservers.some(a => a.startsWith("127.")),
    publicServerCount: nameservers.filter(publicIp).length };
  const ufw = checks[2];
  report.system.ufw = ufw.ok ? { active: /Status: active/.test(ufw.stdout), defaultPolicy: ufw.stdout.match(/^Default: (.*)$/m)?.[1] } : { unavailable: ufw.code };
  const iptables = checks[3];
  if (iptables.ok) {
    const lines = iptables.stdout.split("\n");
    const chains = new Set(["OUTPUT"]);
    for (let pass = 0; pass < 10; pass++) for (const line of lines) {
      const match = line.match(/^-A (\S+).*? -(?:j|g) (\S+)/);
      if (match && chains.has(match[1]) && !["ACCEPT", "DROP", "REJECT", "RETURN", "LOG", "MARK"].includes(match[2])) chains.add(match[2]);
    }
    report.system.iptables = { outputPolicies: lines.filter(l => l.startsWith(":OUTPUT ")).map(l => l.split(" ")[1]),
      reachableDenyRules: lines.filter(l => { const chain = l.match(/^-A (\S+)/)?.[1]; return chains.has(chain) && / -j (DROP|REJECT)( |$)/.test(l); }).length };
  } else report.system.iptables = { unavailable: iptables.code };
  const nft = checks[4];
  if (nft.ok) {
    try { const entries = JSON.parse(nft.stdout).nftables || [];
      report.system.nft = { outputPolicies: entries.filter(e => e.chain?.hook === "output").map(e => e.chain.policy),
        denyRules: entries.filter(e => e.rule?.expr?.some(x => "drop" in x || "reject" in x)).length };
    } catch { report.system.nft = { error: "invalid_json" }; }
  } else report.system.nft = { unavailable: nft.code };
  report.system.service = checks[5].ok ? Object.fromEntries(checks[5].stdout.trim().split("\n").map(line => {
    const split = line.indexOf("="); const key = line.slice(0, split); const value = line.slice(split + 1);
    return [key, key === "IPAddressDeny" ? Boolean(value) : value];
  })) : { unavailable: checks[5].code };
  report.system.ntpSynchronized = checks[6].ok ? /NTPSynchronized=yes/.test(checks[6].stdout) : null;
  report.system.proxyPresent = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"].some(name => Boolean(process.env[name]));
  report.system.routes = [];
  for (const host of hosts) {
    const address = addresses.get(host)?.find(publicIp); if (!address) continue;
    const route = await command("ip", ["-j", "route", "get", address]);
    try { const data = JSON.parse(route.stdout)[0]; report.system.routes.push({ host, type: data.type || "unicast", device: data.dev, gatewayPresent: Boolean(data.gateway) }); }
    catch { report.system.routes.push({ host, error: route.code || "invalid_route" }); }
  }
  const authority = await Promise.all([
    command("cloud-id", []), command("sh", ["-c", "command -v tccli"]),
    access(`${homedir()}/.tccli/default.credential`).then(() => true, () => false),
  ]);
  report.system.cloudAdministration = {
    provider: authority[0].ok && /^[a-z0-9_-]+\s*$/i.test(authority[0].stdout) ? authority[0].stdout.trim() : "unavailable",
    tencentCliInstalled: authority[1].ok,
    defaultTencentProfilePresent: authority[2],
    tencentCredentialVariablesPresent: ["TENCENTCLOUD_SECRET_ID", "TENCENTCLOUD_SECRET_KEY"].every(name => Boolean(process.env[name])),
  };
}
report.certificateChecks = await Promise.all(hosts.map(async host => {
  // Fail closed on an invalid chain or hostname; no application request is made after verification fails.
  const result = await command("openssl", ["s_client", "-connect", `${host}:8443`, "-servername", host,
    "-verify_return_error", "-verify_hostname", host, "-showcerts"]);
  const row = { origin: `https://${host}:8443`, verified: result.ok,
    verificationErrors: [...result.stderr.matchAll(/verify error:num=(\d+):([^\n]+)/g)].map(m => ({ code: Number(m[1]), reason: m[2] })) };
  const pem = result.stdout.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0];
  if (pem) {
    try { const certificate = new X509Certificate(pem);
      row.certificate = { hostnameMatches: Boolean(certificate.checkHost(host)), selfSigned: certificate.checkIssued(certificate),
        validFrom: certificate.validFrom, validTo: certificate.validTo,
        cloudflareOriginCA: /CloudFlare Origin SSL Certificate|CloudFlare Origin Certificate|Cloudflare Origin/i.test(certificate.issuer) };
    } catch { row.certificate = { error: "certificate_parse_failed" }; }
  }
  if (!result.ok && row.verificationErrors.length === 0) row.error = result.code;
  return row;
}));
report.curl = await Promise.all(hosts.map(async host => {
  const port = 8443;
  const url = `https://${host}:${port}/`;
  const result = await command("curl", ["--head", "--silent", "--max-time", "6", "--output", "/dev/null", "--write-out", "%{http_code} %{time_connect} %{time_appconnect} %{ssl_verify_result}", url]);
  return { origin: url.slice(0, -1), ...(result.ok ? { metrics: result.stdout } : { error: result.code }) };
}));
if (pathChecks) report.paths = await pathChecks;
await mkdir(output, { recursive: true });
await writeFile(`${output}/network.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
