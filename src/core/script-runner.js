import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { CommandError } from "./moderation.js";

const runner = `let source="";for await(const chunk of process.stdin)source+=chunk;
const lines=[];const reply=value=>{if(lines.length<10)lines.push(String(value).slice(0,1000));};
const m={reply};try{const result=await eval(source);if(result!==undefined)reply(typeof result==="object"?JSON.stringify(result):result);console.log(lines.join("\\n")||"Script completed.");}catch{console.log("Script failed.");}`;

export async function runScript(source, signal, execute = execFile) {
  if (process.env.ENABLE_SCRIPT_EXEC !== "true")
    throw new CommandError(
      "Script execution is disabled. The owner must configure ENABLE_SCRIPT_EXEC=true and an isolated Docker runner on the host.",
    );
  if (!source.trim() || source.length > 8000)
    throw new CommandError("Provide JavaScript up to 8,000 characters.");
  const name = `nayra-exec-${randomUUID()}`;
  const image = "node:24-alpine";
  const call = (args, input, timeout) =>
    new Promise((resolve, reject) => {
      const child = execute(
        "docker",
        args,
        { windowsHide: true, timeout, maxBuffer: 16_384, signal },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      );
      if (input !== undefined) child.stdin.end(input);
    });
  try {
    await call(["image", "inspect", image], undefined, 2500);
    return String(
      await call(
        [
          "run",
          "--rm",
          "--pull=never",
          "--name",
          name,
          "--network=none",
          "--read-only",
          "--cap-drop=ALL",
          "--security-opt=no-new-privileges",
          "--memory=96m",
          "--memory-swap=96m",
          "--cpus=0.5",
          "--pids-limit=32",
          "--user=65534:65534",
          "-i",
          image,
          "node",
          "--input-type=module",
          "-e",
          runner,
        ],
        source,
        6000,
      ),
    )
      .trim()
      .slice(0, 3500);
  } catch {
    signal.throwIfAborted();
    throw new CommandError(
      "The isolated script runner failed or timed out. Check Docker and the locally installed node:24-alpine image.",
    );
  } finally {
    await new Promise((resolve) =>
      execute(
        "docker",
        ["rm", "--force", name],
        { windowsHide: true, timeout: 2000, maxBuffer: 1024 },
        () => resolve(),
      ),
    );
  }
}
