/*
 * Every Azure DevOps operation refuses an invalid address before it acquires an
 * Azure CLI token or makes an outbound request. The browser, the server routes
 * and plan load/save hold the same rule; these cases hold the server's own
 * operation functions to it directly, with spies standing in for the CLI and
 * the network.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  importWorkItem,
  linkExistingAssignment,
  projectStackRanks,
  readInstance,
  readStackRanks,
  saveMapping,
  syncPlan,
  testConnection,
  writeBack
} from "../lib/ado.mjs";

const BAD_MAPPING = {
  organizationUrl: "http://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature"]
};

function spies() {
  const state = { az: 0, fetch: 0 };
  const options = {
    azRunner: async () => { state.az += 1; return { error: null, code: 0, stdout: "{}", stderr: "" }; },
    fetchImpl: async () => { state.fetch += 1; throw new Error("the network was called"); }
  };
  return { state, options };
}

function fakeStore(plan) {
  return { get: () => plan };
}

const BAD_ADDRESSES = [
  ["attacker host", "https://evil.example/example"],
  ["plaintext http", "http://dev.azure.com/example"],
  ["user info", "https://user:pass@dev.azure.com/example"],
  ["a port", "https://dev.azure.com:8443/example"],
  ["a query string", "https://dev.azure.com/example?x=1"],
  ["a fragment", "https://dev.azure.com/example#frag"],
  ["a project path", "https://dev.azure.com/example/PACT"],
  ["an arbitrary path", "https://dev.azure.com/example/PACT/evil"]
];

test("Test connection, readInstance and readStackRanks refuse a bad address before a token or request", async () => {
  for (const [what, organizationUrl] of BAD_ADDRESSES) {
    for (const run of [
      (options) => testConnection(options),
      (options) => readInstance(options),
      (options) => readStackRanks(Object.assign({ workItemIds: [1] }, options))
    ]) {
      const { state, options } = spies();
      await assert.rejects(() => run(Object.assign({
        organizationUrl: organizationUrl,
        project: "PACT",
        tokenProvider: { getToken: async () => { state.az += 1; return "token"; } }
      }, options)), /https|dev\.azure\.com|user name|port|query|path/, what);
      assert.equal(state.az, 0, what + " acquired a token");
      assert.equal(state.fetch, 0, what + " made an outbound request");
    }
  }
});

test("every plan-mapping operation refuses an invalid mapping before a token or request", async () => {
  const plan = { ado: BAD_MAPPING, people: [], projects: [], assignments: [], adoBaselines: {} };
  const operations = [
    (options) => importWorkItem(Object.assign({ id: "12345" }, options)),
    (options) => linkExistingAssignment(Object.assign({ assignmentId: "a1", id: "12345" }, options)),
    (options) => writeBack(Object.assign({ assignmentId: "a1" }, options)),
    (options) => syncPlan(Object.assign({}, options)),
    (options) => projectStackRanks(options)
  ];
  for (const run of operations) {
    const { state, options } = spies();
    await assert.rejects(() => run(Object.assign({
      store: fakeStore(plan),
      tokenProvider: { getToken: async () => { state.az += 1; return "token"; } }
    }, options)), /mapping is not usable.*https/, "an invalid mapping was accepted");
    assert.equal(state.az, 0, "the operation acquired a token");
    assert.equal(state.fetch, 0, "the operation made an outbound request");
  }
});

test("saveMapping refuses an invalid mapping before a token or request", async () => {
  const { state, options } = spies();
  await assert.rejects(() => saveMapping(Object.assign({
    mapping: BAD_MAPPING,
    store: fakeStore({}),
    tokenProvider: { getToken: async () => { state.az += 1; return "token"; } }
  }, options)), /https/, "an invalid mapping was saved");
  assert.equal(state.az, 0, "saveMapping acquired a token");
  assert.equal(state.fetch, 0, "saveMapping made an outbound request");
});
