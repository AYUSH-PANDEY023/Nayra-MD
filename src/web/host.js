import { createServer } from "node:net";

// A server usually doesn't own its public IP or domain name (on AWS they belong
// to the network in front of it), so nothing can listen there. The dashboard
// then stays on this machine, and the bot runs all the same.
export async function listenHost(host) {
  const probe = createServer();
  try {
    await new Promise((resolve, reject) => {
      probe.once("error", reject);
      probe.listen(0, host, resolve);
    });
    return host;
  } catch {
    return "127.0.0.1";
  } finally {
    probe.close();
  }
}

// Where programs on this machine, like the CLI, reach the dashboard.
export async function localHost(host) {
  const address = await listenHost(host);
  return ["0.0.0.0", "::"].includes(address) ? "127.0.0.1" : address;
}
