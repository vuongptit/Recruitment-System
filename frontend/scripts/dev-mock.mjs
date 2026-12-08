import { spawn } from "node:child_process";
import { resolve } from "node:path";

process.env.MOCK_API = "true";
process.env.NEXT_PUBLIC_MOCK_API = "true";
process.env.API_INTERNAL_BASE_URL = "http://127.0.0.1:8080";

const nextCli = resolve("node_modules/next/dist/bin/next");
const child = spawn(process.execPath, [nextCli, "dev", "-p", process.env.PORT || "3000"], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit",
});
child.on("exit", (code, signal) => {
  process.exitCode = signal ? 1 : (code ?? 1);
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
