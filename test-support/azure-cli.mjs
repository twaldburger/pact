/*
 * Azure CLI stand-ins for the test suite: a successful token document, a
 * missing CLI, and helpers to build the other failure shapes. Tests inject
 * these as `azRunner`, so no case ever runs the real CLI.
 */
export const TEST_TOKEN = "pact-test-token-0123456789abcdefghijKL";

export function tokenRunner(token, settings) {
  const options = settings || {};
  const calls = [];
  const runner = async function (args) {
    calls.push(Array.from(args || []));
    if (typeof options.reply === "function") return options.reply(args, calls.length);
    const now = typeof options.now === "function" ? options.now() : Date.now();
    const seconds = options.expiresInSeconds === undefined ? 3600 : options.expiresInSeconds;
    const payload = {
      accessToken: token,
      expires_on: Math.floor(now / 1000) + seconds
    };
    if (options.expiresOn !== undefined) payload.expiresOn = options.expiresOn;
    return { error: null, code: 0, stdout: JSON.stringify(payload), stderr: "" };
  };
  runner.calls = calls;
  return runner;
}

export function failingRunner(reply) {
  const calls = [];
  const runner = async function (args) {
    calls.push(Array.from(args || []));
    return typeof reply === "function" ? reply(args) : reply;
  };
  runner.calls = calls;
  return runner;
}

export function missingCliOutcome() {
  return {
    error: Object.assign(new Error("spawn az ENOENT"), { code: "ENOENT" }),
    stdout: "",
    stderr: ""
  };
}

export function missingCliRunner() {
  return failingRunner(missingCliOutcome);
}
