import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";


const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginSource = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");
const manifestSource = fs.readFileSync(path.join(__dirname, "manifest.toml"), "utf8");

function loadPlugin({ fetchImpl, credentials = {} } = {}) {
  const requests = [];
  const host = Object.freeze({
    http: Object.freeze({
      fetch(req) {
        requests.push(req);
        if (!fetchImpl) {
          throw new Error(`Unexpected HTTP fetch: ${req.url}`);
        }
        return fetchImpl(req);
      },
    }),
    credentials: Object.freeze({
      get(key) {
        return Object.prototype.hasOwnProperty.call(credentials, key)
          ? credentials[key]
          : null;
      },
    }),
  });

  const module = { exports: {} };
  const sandbox = {
    host,
    module,
    exports: module.exports,
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
  };
  vm.runInNewContext(pluginSource, sandbox, { filename: "xcpc-plugin://luogu/index.js" });
  // Mirror QuickJS PluginRuntime::call_function which JSON-roundtrips return values across the host boundary.
  const wrapped = {};
  for (const [key, val] of Object.entries(module.exports)) {
    wrapped[key] =
      typeof val === "function"
        ? (...args) => {
            const out = val(...args);
            return out === undefined ? null : JSON.parse(JSON.stringify(out));
          }
        : val;
  }
  return { plugin: wrapped, requests };
}

function makeLentilleHtml(obj) {
  return `<!doctype html><html><head><title>洛谷</title></head><body><script id="lentille-context" type="application/json">${JSON.stringify(obj)}</script></body></html>`;
}

function makeFeInjectionHtml(obj) {
  const encoded = encodeURIComponent(JSON.stringify(obj));
  return `<!doctype html><html><head><title>洛谷</title></head><body><script>window._feInjection = JSON.parse(decodeURIComponent("${encoded}"));</script></body></html>`;
}

test("manifest.toml conforms to oj_source plugin spec", () => {
  assert.match(manifestSource, /^id\s*=\s*"luogu"/m);
  assert.match(manifestSource, /^version\s*=\s*"1\.0\.1"/m);
  assert.match(manifestSource, /^capabilities\s*=\s*\["oj_source"\]/m);
  assert.match(manifestSource, /^domains\s*=\s*\["www\.luogu\.com\.cn"\]/m);
  assert.match(manifestSource, /^workspace_read\s*=\s*false/m);
  assert.match(manifestSource, /^key\s*=\s*"cookie"/m);
  assert.match(manifestSource, /\[oj\]/);
  assert.match(manifestSource, /slug_prefix\s*=\s*"lg"/);
  assert.match(manifestSource, /\[oj\.web_login\]/);
  assert.match(manifestSource, /lentille-context/);
  assert.match(manifestSource, /\[difficulty\]/);
  assert.match(manifestSource, /kind\s*=\s*"tiers"/);
  assert.match(manifestSource, /value\s*=\s*5[\s\S]*?label\s*=\s*"提高"[\s\S]*?color\s*=\s*"#13c2c2"/);
  assert.match(manifestSource, /value\s*=\s*7[\s\S]*?label\s*=\s*"省选\/NOI-"/);
  assert.match(manifestSource, /value\s*=\s*8[\s\S]*?label\s*=\s*"NOI\/NOI\+\/CTSC"/);
  assert.match(manifestSource, /^\[rating\]/m);
});

test("exports exact oj_source contract without normalizeRating", () => {
  const { plugin } = loadPlugin();
  assert.equal(typeof plugin.verify, "function");
  assert.equal(typeof plugin.syncAccount, "function");
  assert.equal(typeof plugin.syncSummary, "function");
  assert.equal(typeof plugin.syncSubmissions, "function");
  assert.equal(typeof plugin.fetchContests, "function");
  assert.equal(typeof plugin.parseProblemUrl, "function");
  assert.equal(typeof plugin.fetchProblem, "function");
  assert.equal(plugin.normalizeRating, undefined);
});

test("syncAccount parses Luogu Elo rating and history", () => {
  const { plugin } = loadPlugin({
    fetchImpl(req) {
      if (req.url === "https://www.luogu.com.cn/user/579642") {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            status: 200,
            data: {
              user: { uid: 579642, name: "Chumeng1" },
              elo: [
                {
                  rating: 1250,
                  time: 1700000000,
                  latest: true,
                  prevDiff: 120,
                  contest: { id: 90052, name: "【LGR-126】月赛" },
                },
                {
                  rating: 1130,
                  time: 1668247200,
                  latest: false,
                  contest: { id: 90051, name: "【LGR-125】月赛" },
                },
              ],
            },
          }),
        };
      }
      throw new Error("Unexpected URL: " + req.url);
    },
  });
  const acc = plugin.syncAccount({ handle: "579642" });
  assert.equal(acc.handle, "579642");
  assert.equal(acc.rating, 1250);
  assert.equal(acc.max_rating, 1250);
  assert.equal(acc.rank, "绿");
  assert.equal(acc.rating_history.length, 2);
  assert.equal(acc.rating_history[0].contest_id, "90051");
  assert.equal(acc.rating_history[1].rating_before, 1130);
  assert.equal(acc.rating_history[1].rating_after, 1250);
});

test("verify handles numeric UID, profile URL, and username search", () => {
  // 1. Numeric UID via content-only JSON
  {
    const { plugin, requests } = loadPlugin({
      fetchImpl(req) {
        assert.equal(req.url, "https://www.luogu.com.cn/user/1");
        assert.equal(req.headers["x-luogu-type"], "content-only");
        assert.equal(req.headers["x-lentille-request"], "content-only");
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            code: 200,
            currentTemplate: "UserShow",
            currentData: { user: { uid: 1, name: "kkksc03" } },
          }),
        };
      },
    });
    const res = plugin.verify({ handle: "1" });
    assert.deepEqual(res, { ok: true, handle: "1" });
    assert.equal(requests.length, 1);
  }

  // 2. Profile URL via lentille-context HTML
  {
    const { plugin } = loadPlugin({
      fetchImpl(req) {
        assert.equal(req.url, "https://www.luogu.com.cn/user/123456");
        return {
          status: 200,
          headers: { "content-type": "text/html" },
          body: makeLentilleHtml({
            status: 200,
            data: { user: { uid: 123456, name: "alice" } },
          }),
        };
      },
    });
    const res = plugin.verify({
      handle: "https://www.luogu.com.cn/user/123456#practice",
    });
    assert.deepEqual(res, { ok: true, handle: "123456" });
  }

  // 3. Username search + _feInjection HTML fallback
  {
    const { plugin, requests } = loadPlugin({
      fetchImpl(req) {
        if (req.url === "https://www.luogu.com.cn/api/user/search?keyword=kkksc03") {
          return {
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              users: [
                null,
                { uid: 999, name: "kkksc03_fan" },
                { uid: 1, name: "kkksc03" },
              ],
            }),
          };
        }
        if (req.url === "https://www.luogu.com.cn/user/1") {
          return {
            status: 200,
            headers: { "content-type": "text/html" },
            body: makeFeInjectionHtml({
              code: 200,
              currentTemplate: "UserShow",
              currentData: { user: { uid: 1, name: "kkksc03" } },
            }),
          };
        }
        throw new Error("Unexpected URL: " + req.url);
      },
    });
    const res = plugin.verify({ handle: "kkksc03" });
    assert.deepEqual(res, { ok: true, handle: "1" });
    assert.equal(requests.length, 2);
  }
});

test("verify returns clear Chinese errors on missing user, login wall, and anti-bot", () => {
  // Missing user (404)
  {
    const { plugin } = loadPlugin({
      fetchImpl() {
        return { status: 404, headers: {}, body: "" };
      },
    });
    const res = plugin.verify({ handle: "99999999" });
    assert.equal(res.ok, false);
    assert.match(res.message, /未找到/);
  }

  // Username not found
  {
    const { plugin } = loadPlugin({
      fetchImpl() {
        return { status: 200, headers: {}, body: JSON.stringify({ users: [null] }) };
      },
    });
    const res = plugin.verify({ handle: "nonexistent_user_xyz" });
    assert.equal(res.ok, false);
    assert.match(res.message, /未找到/);
  }

  // Login wall
  {
    const { plugin } = loadPlugin({
      fetchImpl() {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ code: 403, currentTemplate: "AuthLogin", currentData: {} }),
        };
      },
    });
    const res = plugin.verify({ handle: "1" });
    assert.equal(res.ok, false);
    assert.match(res.message, /登录|Cookie/);
  }

  // Anti-bot challenge
  {
    const { plugin } = loadPlugin({
      fetchImpl() {
        return {
          status: 200,
          headers: {},
          body: '<html><script>document.cookie="C3VK=abcdef; path=/";</script></html>',
        };
      },
    });
    const res = plugin.verify({ handle: "1" });
    assert.equal(res.ok, false);
    assert.match(res.message, /风控|人机验证/);
  }
});

test("syncSummary reads passedProblems verbatim including P/B/CF/AT_/SP/UVA/U/T", () => {
  const { plugin } = loadPlugin({
    fetchImpl(req) {
      assert.equal(req.url, "https://www.luogu.com.cn/user/42");
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          code: 200,
          currentData: {
            user: {
              uid: 42,
              name: "tourist_lg",
              passedProblemCount: 8,
              submittedProblemCount: 15,
            },
            passedProblems: [
              { pid: "P1001", title: "A+B Problem", difficulty: 1 },
              { pid: "B2002", title: "Hello,World!", difficulty: 1 },
              { pid: "CF1A", title: "Theatre Square", difficulty: 2 },
              { pid: "AT_abc300_a", title: "N-choice question", difficulty: 1 },
              { pid: "SP1", title: "TEST", difficulty: 1 },
              { pid: "UVA100", title: "The 3n+1 problem", difficulty: 2 },
              { pid: "U10001", title: "Custom U", difficulty: 0 },
              { pid: "T20002", title: "Team T", difficulty: 0 },
              { pid: "P1001", title: "Duplicate", difficulty: 1 },
            ],
          },
        }),
      };
    },
  });

  const summary = plugin.syncSummary({ handle: "42" });
  assert.equal(summary.handle, "42");
  assert.equal(summary.solved_count, 8);
  assert.equal(summary.submission_count, 15);
  assert.equal(summary.rating, null);
  assert.equal(summary.max_rating, null);
  assert.equal(summary.rank, null);
  assert.deepEqual(summary.solved_problem_keys, [
    "P1001",
    "B2002",
    "CF1A",
    "AT_abc300_a",
    "SP1",
    "UVA100",
    "U10001",
    "T20002",
  ]);
});

test("syncSummary falls back to /user/{uid}/practice when /user/{uid} omits passedProblems", () => {
  const { plugin, requests } = loadPlugin({
    fetchImpl(req) {
      if (req.url === "https://www.luogu.com.cn/user/77") {
        return {
          status: 200,
          headers: {},
          body: makeLentilleHtml({
            status: 200,
            data: {
              user: { uid: 77, name: "bob", passedProblemCount: 2, submittedProblemCount: 5 },
            },
          }),
        };
      }
      if (req.url === "https://www.luogu.com.cn/user/77/practice") {
        return {
          status: 200,
          headers: {},
          body: makeLentilleHtml({
            status: 200,
            data: {
              passedProblems: [{ pid: "P1000" }, { pid: "CF4A" }],
            },
          }),
        };
      }
      throw new Error("Unexpected URL: " + req.url);
    },
  });

  const summary = plugin.syncSummary({ handle: "77" });
  assert.equal(requests.length, 2);
  assert.deepEqual(summary.solved_problem_keys, ["P1000", "CF4A"]);
  assert.equal(summary.solved_count, 2);
});

test("syncSubmissions falls back to public /practice without cookie and degrades cleanly on error", () => {
  // Network error still degrades cleanly to empty list without throwing
  {
    const { plugin } = loadPlugin();
    const batch = plugin.syncSubmissions({ handle: "1" }, "180000100");
    assert.deepEqual(batch, { submissions: [], next_cursor: "180000100" });
  }

  // Public /user/{uid}/practice populates AC submissions with native difficulty
  {
    const { plugin, requests } = loadPlugin({
      fetchImpl(req) {
        if (req.url === "https://www.luogu.com.cn/user/42/practice") {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              status: 200,
              data: {
                passed: [
                  { pid: "P1001", name: "A+B Problem", difficulty: 1 },
                  { pid: "P3372", name: "线段树 1", difficulty: 4 },
                  { pid: "P9999", name: "暂无评定题", difficulty: 0 },
                ],
              },
            }),
          };
        }
        throw new Error("Unexpected URL: " + req.url);
      },
    });
    const batch = plugin.syncSubmissions({ handle: "42" }, null);
    assert.equal(requests.length, 1);
    assert.equal(batch.next_cursor, null);
    assert.equal(batch.submissions.length, 3);
    assert.equal(batch.submissions[0].submission_id, "practice:P1001");
    assert.equal(batch.submissions[0].raw_rating, 1);
    assert.equal(batch.submissions[0].verdict, "AC");
    assert.equal(batch.submissions[0].submitted_at, 0);
    assert.equal(batch.submissions[1].raw_rating, 4);
    assert.equal(batch.submissions[2].raw_rating, null);
  }
});

test("syncSubmissions paginates incrementally with cookie and updates cursor", () => {
  const { plugin, requests } = loadPlugin({
    credentials: { cookie: "Cookie: __client_id=abc; _uid=42" },
    fetchImpl(req) {
      assert.equal(req.headers.Cookie, "__client_id=abc; _uid=42");
      if (req.url === "https://www.luogu.com.cn/record/list?user=42&page=1") {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            currentData: {
              records: {
                perPage: 2,
                count: 4,
                result: [
                  {
                    id: 105,
                    status: 12,
                    submitTime: 1700000500,
                    language: 28,
                    problem: { pid: "P3372", title: "线段树 1", difficulty: 4, tags: ["线段树"] },
                  },
                  {
                    id: 104,
                    status: 6,
                    submitTime: 1700000400,
                    language: 12,
                    contest: { id: 9001 },
                    problem: { pid: "AT_abc300_a", title: "N-choice", difficulty: 0, tags: [] },
                  },
                ],
              },
            },
          }),
        };
      }
      if (req.url === "https://www.luogu.com.cn/record/list?user=42&page=2") {
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            currentData: {
              records: {
                perPage: 2,
                count: 4,
                result: [
                  {
                    id: 103,
                    status: 5,
                    submitTime: 1700000300,
                    language: 7,
                    problem: { pid: "CF1A", title: "Theatre Square", difficulty: 2 },
                  },
                  {
                    id: 102, // <= cursor 102, should stop pagination
                    status: 12,
                    submitTime: 1700000200,
                    language: 28,
                    problem: { pid: "P1001", title: "A+B", difficulty: 1 },
                  },
                ],
              },
            },
          }),
        };
      }
      throw new Error("Unexpected URL: " + req.url);
    },
  });

  const batch = plugin.syncSubmissions({ handle: "42" }, "102");
  assert.equal(requests.length, 2);
  assert.equal(batch.next_cursor, "105");
  assert.equal(batch.submissions.length, 3);

  assert.deepEqual(batch.submissions[0], {
    submission_id: "105",
    handle: "42",
    contest_id: null,
    problem_index: null,
    problem_key: "P3372",
    problem_title: "线段树 1",
    problem_url: "https://www.luogu.com.cn/problem/P3372",
    raw_rating: 4,
    normalized_rating: null,
    tags: ["线段树"],
    verdict: "AC",
    language: "C++20",
    submitted_at: 1700000500,
  });

  assert.equal(batch.submissions[1].problem_key, "AT_abc300_a");
  assert.equal(batch.submissions[1].contest_id, "9001");
  assert.equal(batch.submissions[1].raw_rating, null);
  assert.equal(batch.submissions[1].verdict, "WA");
  assert.equal(batch.submissions[1].language, "C++17");

  assert.equal(batch.submissions[2].problem_key, "CF1A");
  assert.equal(batch.submissions[2].verdict, "TLE");
  assert.equal(batch.submissions[2].language, "Python 3");
});

test("syncSubmissions throws clear error when cookie is expired (401/403/login redirect)", () => {
  // HTTP 401
  {
    const { plugin } = loadPlugin({
      credentials: { cookie: "__client_id=expired; _uid=42" },
      fetchImpl() {
        return { status: 401, headers: {}, body: "" };
      },
    });
    assert.throws(
      () => plugin.syncSubmissions({ handle: "42" }, null),
      /Cookie 已失效/
    );
  }

  // HTTP 403
  {
    const { plugin } = loadPlugin({
      credentials: { cookie: "__client_id=expired; _uid=42" },
      fetchImpl() {
        return { status: 403, headers: {}, body: "" };
      },
    });
    assert.throws(
      () => plugin.syncSubmissions({ handle: "42" }, null),
      /Cookie 已失效/
    );
  }

  // 302 redirect to /auth/login
  {
    const { plugin } = loadPlugin({
      credentials: { cookie: "__client_id=expired; _uid=42" },
      fetchImpl() {
        return {
          status: 302,
          headers: { Location: "https://www.luogu.com.cn/auth/login" },
          body: "",
        };
      },
    });
    assert.throws(
      () => plugin.syncSubmissions({ handle: "42" }, null),
      /Cookie 已失效/
    );
  }

  // 200 HTML login page after followed redirect
  {
    const { plugin } = loadPlugin({
      credentials: { cookie: "__client_id=expired; _uid=42" },
      fetchImpl() {
        return {
          status: 200,
          headers: {},
          body: '<html><head><title>用户登录 - 洛谷</title></head><body><form action="/auth/login"><input name="username"></form></body></html>',
        };
      },
    });
    assert.throws(
      () => plugin.syncSubmissions({ handle: "42" }, null),
      /Cookie 已失效/
    );
  }
});

test("fetchContests returns upcoming and ongoing contests sorted by start_time", () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const { plugin } = loadPlugin({
    fetchImpl(req) {
      assert.equal(req.url, "https://www.luogu.com.cn/contest/list?page=1");
      return {
        status: 200,
        headers: {},
        body: JSON.stringify({
          code: 200,
          currentData: {
            contests: {
              result: [
                {
                  id: 100,
                  name: "已结束比赛",
                  startTime: nowSec - 7200,
                  endTime: nowSec - 3600,
                  ruleType: 1,
                },
                {
                  id: 102,
                  name: "LGR-200 Div.2",
                  startTime: nowSec + 86400,
                  endTime: nowSec + 86400 + 14400,
                  ruleType: 4,
                },
                {
                  id: 101,
                  name: "正在进行的 ICPC 模拟赛",
                  startTime: nowSec - 1800,
                  endTime: nowSec + 5400,
                  ruleType: 2,
                },
              ],
            },
          },
        }),
      };
    },
  });

  const contests = plugin.fetchContests({});
  assert.equal(contests.length, 2);
  assert.deepEqual(contests[0], {
    contest_id: "101",
    name: "正在进行的 ICPC 模拟赛",
    start_time: nowSec - 1800,
    duration_sec: 7200,
    format: "ICPC",
    url: "https://www.luogu.com.cn/contest/101",
  });
  assert.deepEqual(contests[1], {
    contest_id: "102",
    name: "LGR-200 Div.2",
    start_time: nowSec + 86400,
    duration_sec: 14400,
    format: "IOI",
    url: "https://www.luogu.com.cn/contest/102",
  });
});

test("parseProblemUrl handles standard, RemoteJudge, and contestId URLs", () => {
  const { plugin } = loadPlugin();

  assert.deepEqual(
    plugin.parseProblemUrl("https://www.luogu.com.cn/problem/P1001"),
    {
      platform: "luogu",
      problem_id: "P1001",
      contest_id: null,
      problem_index: null,
      url: "https://www.luogu.com.cn/problem/P1001",
    }
  );

  assert.deepEqual(
    plugin.parseProblemUrl("https://www.luogu.com.cn/problem/AT_abc300_a?contestId=12345"),
    {
      platform: "luogu",
      problem_id: "AT_abc300_a",
      contest_id: "12345",
      problem_index: null,
      url: "https://www.luogu.com.cn/problem/AT_abc300_a?contestId=12345",
    }
  );

  assert.deepEqual(
    plugin.parseProblemUrl("https://luogu.com.cn/problem/CF1A#submit"),
    {
      platform: "luogu",
      problem_id: "CF1A",
      contest_id: null,
      problem_index: null,
      url: "https://luogu.com.cn/problem/CF1A#submit",
    }
  );

  assert.equal(plugin.parseProblemUrl("https://codeforces.com/problemset/problem/1/A"), null);
  assert.equal(plugin.parseProblemUrl("not a url"), null);
});

test("fetchProblem parses normal difficulty, difficulty 0 -> null, markdown, and samples", () => {
  // 1. Lentille format with difficulty 5 and tag lookup
  {
    const { plugin } = loadPlugin({
      fetchImpl(req) {
        assert.equal(req.url, "https://www.luogu.com.cn/problem/P3372");
        return {
          status: 200,
          headers: {},
          body: makeLentilleHtml({
            status: 200,
            data: {
              tags: [
                { id: 42, name: "线段树" },
                { id: 53, name: "树状数组" },
              ],
              problem: {
                pid: "P3372",
                title: "【模板】线段树 1",
                difficulty: 5,
                tags: [42, 53],
                content: {
                  name: "【模板】线段树 1",
                  background: "经典数据结构模板题。",
                  description: "已知一个数列，你需要进行下面两种操作。",
                  formatI: "第一行包含两个整数 $n, m$。",
                  formatO: "输出包含若干行整数。",
                  hint: "对于 $100\\%$ 的数据，$1 \\le n, m \\le 10^5$。",
                },
                samples: [
                  ["5 5\n1 5 4 2 3\n", "11\n8\n"],
                ],
              },
            },
          }),
        };
      },
    });

    const detail = plugin.fetchProblem({}, "P3372");
    assert.equal(detail.problem_id, "P3372");
    assert.equal(detail.title, "【模板】线段树 1");
    assert.equal(detail.url, "https://www.luogu.com.cn/problem/P3372");
    assert.equal(detail.raw_rating, 5);
    assert.equal(detail.normalized_rating, null);
    assert.deepEqual(detail.tags, ["线段树", "树状数组"]);
    assert.deepEqual(detail.samples, [{ input: "5 5\n1 5 4 2 3\n", output: "11\n8\n" }]);
    assert.match(detail.statement_md, /## 题目背景/);
    assert.match(detail.statement_md, /## 题目描述/);
    assert.match(detail.statement_md, /## 输入格式/);
    assert.match(detail.statement_md, /## 输出格式/);
    assert.match(detail.statement_md, /## 说明\/提示/);
  }

  // 2. Legacy _feInjection with difficulty 0 -> raw_rating: null
  {
    const { plugin } = loadPlugin({
      fetchImpl(req) {
        assert.equal(req.url, "https://www.luogu.com.cn/problem/U99999");
        return {
          status: 200,
          headers: {},
          body: makeFeInjectionHtml({
            code: 200,
            currentData: {
              problem: {
                pid: "U99999",
                title: "未评定题目",
                difficulty: 0,
                tags: [],
                description: "求 $a + b$。",
                inputFormat: "两个整数。",
                outputFormat: "一个整数。",
                samples: [["1 2", "3"]],
              },
            },
          }),
        };
      },
    });

    const detail = plugin.fetchProblem({}, "https://www.luogu.com.cn/problem/U99999");
    assert.equal(detail.problem_id, "U99999");
    assert.equal(detail.raw_rating, null);
    assert.equal(detail.normalized_rating, null);
    assert.deepEqual(detail.samples, [{ input: "1 2", output: "3" }]);
  }

  // 3. 404 returns null
  {
    const { plugin } = loadPlugin({
      fetchImpl() {
        return { status: 404, headers: {}, body: "" };
      },
    });
    assert.equal(plugin.fetchProblem({}, "P9999999"), null);
  }
});
