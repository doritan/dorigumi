// Executed only by the authorized runner's verified SSH connection, in an
// isolated process. Configuration arrives via stdin and is never written/logged.
import { pathToFileURL } from "node:url";
let input = "";
for await (const chunk of process.stdin) {
  input += chunk;
  if (Buffer.byteLength(input) > 4096) throw new Error("Invalid diagnostic configuration");
}
const config = JSON.parse(input);
if (!/^\/home\/ubuntu\/dorigumi\/incoming\/age-remote-check-\d+-\d+$/.test(config.root) ||
    !/^http:\/\/127\.0\.0\.1:\d+\/resolve$/.test(config.endpoint) ||
    !/^[a-f0-9]{64}$/.test(config.token)) throw new Error("Invalid diagnostic configuration");
process.env.DORIGUMI_AGE_RESOLVER_URL = config.endpoint;
process.env.DORIGUMI_AGE_RESOLVER_TOKEN = config.token;
const checker = `${config.root}/dist-server/native-playback-check.mjs`;
process.argv = [process.execPath, checker, `${config.root}/results`];
await import(pathToFileURL(checker).href);
