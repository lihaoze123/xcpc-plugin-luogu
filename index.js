const LUOGU_ORIGIN = "https://www.luogu.com.cn";
const LUOGU_USER_AGENT = "XCPC-Workstation/0.8";
const LUOGU_MAX_PAGES = 50;

const LUOGU_LANGUAGE_MAP = {
  0: "Auto",
  1: "Pascal",
  2: "C",
  3: "C++98",
  4: "C++11",
  7: "Python 3",
  8: "Java 8",
  11: "C++14",
  12: "C++17",
  14: "Go",
  15: "Rust",
  16: "PHP",
  17: "C# Mono",
  19: "Haskell",
  21: "Kotlin",
  22: "Scala",
  23: "Perl",
  25: "PyPy 3",
  27: "C++14 (GCC 9)",
  28: "C++20",
  29: "C++23",
  30: "Java 21",
  31: "Node.js",
  32: "Ruby",
  33: "Ocaml",
  34: "Julia",
};

const LUOGU_CONTEST_RULE_MAP = {
  1: "OI",
  2: "ICPC",
  3: "乐多",
  4: "IOI",
  5: "CF",
};

function getCookie() {
  if (
    typeof host === "undefined" ||
    !host ||
    !host.credentials ||
    typeof host.credentials.get !== "function"
  ) {
    return null;
  }
  const raw = host.credentials.get("cookie");
  if (typeof raw !== "string") {
    return null;
  }
  const cleaned = raw.trim().replace(/^cookie\s*:\s*/i, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

function hasWebSession() {
  try {
    return Boolean(
      typeof host !== "undefined" &&
        host &&
        host.session &&
        typeof host.session.isLoggedIn === "function" &&
        host.session.isLoggedIn()
    );
  } catch (_) {
    return false;
  }
}

function buildHeaders(cookie, extra) {
  const headers = {
    Accept: "application/json, text/html;q=0.9, */*;q=0.8",
    "User-Agent": LUOGU_USER_AGENT,
    Referer: LUOGU_ORIGIN + "/",
    "x-luogu-type": "content-only",
    "x-lentille-request": "content-only",
  };
  if (cookie) {
    headers.Cookie = cookie;
  }
  if (extra && typeof extra === "object") {
    for (const k of Object.keys(extra)) {
      headers[k] = extra[k];
    }
  }
  return headers;
}

function getResponseHeader(headers, name) {
  if (!headers || typeof headers !== "object") return null;
  const target = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === target) {
      return String(headers[k]);
    }
  }
  return null;
}

function isLoginPageHtml(body) {
  if (typeof body !== "string") return false;
  return (
    /\/auth\/login/i.test(body) &&
    (/<title[^>]*>[^<]*(?:登录|Login)[^<]*<\/title>/i.test(body) ||
      /currentTemplate["']?\s*[:=]\s*["']AuthLogin["']/i.test(body) ||
      /name=["']username["']/i.test(body))
  );
}

function isAntiBotHtml(body) {
  if (typeof body !== "string") return false;
  return (
    /C3VK=/i.test(body) ||
    /aliyun_waf/i.test(body) ||
    /Just a moment\.\.\./i.test(body) ||
    /安全验证|人机验证|访问频率过高/i.test(body)
  );
}

function extractEmbeddedJson(body) {
  if (typeof body !== "string") return null;
  const trimmed = body.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch (_) {
      // Fall through to HTML script extraction
    }
  }

  // Lentille SSR embedded JSON: <script id="lentille-context" type="application/json">...</script>
  const lentilleMatch = body.match(
    /<script\b[^>]*\bid=["']lentille-context["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (lentilleMatch && lentilleMatch[1]) {
    try {
      return JSON.parse(lentilleMatch[1].trim());
    } catch (_) {
      // Fall through to legacy _feInjection
    }
  }

  // Legacy Luogu FE injection: window._feInjection = JSON.parse(decodeURIComponent("..."))
  const feMatch = body.match(
    /window\._feInjection\s*=\s*JSON\.parse\(\s*decodeURIComponent\(\s*["']([^"']+)["']\s*\)\s*\)/
  );
  if (feMatch && feMatch[1]) {
    try {
      return JSON.parse(decodeURIComponent(feMatch[1]));
    } catch (_) {
      return null;
    }
  }

  return null;
}

function makeAuthError(hasCookie, contextLabel) {
  if (hasCookie) {
    return new Error(
      "洛谷 Cookie 已失效或无权限" +
        (contextLabel ? "（" + contextLabel + "）" : "") +
        "，请重新从浏览器复制最新 Cookie"
    );
  }
  return new Error(
    "洛谷需要登录后才能访问" +
      (contextLabel ? "（" + contextLabel + "）" : "") +
      "，请在插件设置中配置 Cookie"
  );
}

function fetchLuoguPage(url, options) {
  const opts = options || {};
  const cookie = opts.cookie !== undefined ? opts.cookie : getCookie();
  const hasCookie = Boolean(cookie) || hasWebSession();
  const contextLabel = opts.contextLabel || "";

  const res = host.http.fetch({
    url,
    method: "GET",
    headers: buildHeaders(cookie, opts.headers),
  });

  const status = Number(res && res.status ? res.status : 0);
  const body = typeof (res && res.body) === "string" ? res.body : "";
  const location = getResponseHeader(res && res.headers, "location");

  if (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) {
    if (location && /\/auth\/login/i.test(location)) {
      throw makeAuthError(hasCookie, contextLabel);
    }
  }

  if (status === 401 || status === 403) {
    if (!hasCookie && isAntiBotHtml(body)) {
      throw new Error("洛谷触发风控拦截，请稍后重试或配置 Cookie");
    }
    throw makeAuthError(hasCookie, contextLabel);
  }

  if (status === 404) {
    return { notFound: true, status: 404, payload: null, data: null };
  }

  if (status === 429) {
    throw new Error("洛谷请求过于频繁，请稍后重试");
  }

  if (status < 200 || status >= 300) {
    throw new Error("洛谷服务返回 HTTP " + status);
  }

  if (isAntiBotHtml(body)) {
    throw new Error("洛谷触发风控或人机验证，请稍后重试或配置有效 Cookie");
  }

  const payload = extractEmbeddedJson(body);
  if (!payload || typeof payload !== "object") {
    if (isLoginPageHtml(body)) {
      throw makeAuthError(hasCookie, contextLabel);
    }
    throw new Error("无法解析洛谷页面数据，页面结构可能已变更或被风控拦截");
  }

  const innerCode =
    typeof payload.code === "number"
      ? payload.code
      : typeof payload.status === "number"
        ? payload.status
        : 200;
  const template = String(payload.currentTemplate || payload.template || "");

  if (
    innerCode === 401 ||
    innerCode === 403 ||
    template === "AuthLogin" ||
    /\/auth\/login/i.test(String(payload.redirect || ""))
  ) {
    throw makeAuthError(hasCookie, contextLabel);
  }

  if (innerCode === 404) {
    return { notFound: true, status: 404, payload, data: null };
  }

  if (innerCode >= 400) {
    const errData = payload.currentData || payload.data || payload;
    const msg =
      (errData && (errData.errorMessage || errData.message)) ||
      payload.errorMessage ||
      payload.message ||
      "HTTP " + innerCode;
    throw new Error("洛谷返回错误：" + msg);
  }

  const data =
    payload.currentData && typeof payload.currentData === "object"
      ? payload.currentData
      : payload.data && typeof payload.data === "object"
        ? payload.data
        : payload;

  return { notFound: false, status: innerCode, payload, data };
}

function parseProfileUrlUid(raw) {
  const m = String(raw || "")
    .trim()
    .match(/^https?:\/\/(?:www\.)?luogu\.com\.cn\/user\/(\d+)(?:[/?#].*)?$/i);
  return m ? m[1] : null;
}

function resolveUid(rawHandle, cookie) {
  const trimmed = String(rawHandle || "").trim();
  if (!trimmed) {
    throw new Error("请输入洛谷 UID、用户名或主页链接");
  }

  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }

  const fromUrl = parseProfileUrlUid(trimmed);
  if (fromUrl) {
    return fromUrl;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    throw new Error("无效的洛谷主页链接，请使用 https://www.luogu.com.cn/user/<UID> 格式");
  }

  const searchUrl =
    LUOGU_ORIGIN + "/api/user/search?keyword=" + encodeURIComponent(trimmed);
  const res = fetchLuoguPage(searchUrl, {
    cookie,
    contextLabel: "搜索用户",
  });
  const users =
    res.data && Array.isArray(res.data.users)
      ? res.data.users.filter((u) => u && u.uid != null)
      : [];

  if (users.length === 0) {
    throw new Error("未找到名为「" + trimmed + "」的洛谷用户");
  }

  const lower = trimmed.toLowerCase();
  const exact = users.find(
    (u) => typeof u.name === "string" && u.name.trim().toLowerCase() === lower
  );
  if (exact) {
    return String(exact.uid);
  }

  if (users.length === 1) {
    return String(users[0].uid);
  }

  throw new Error(
    "未精确匹配到用户名「" + trimmed + "」，请直接输入数字 UID 或主页链接"
  );
}

function normalizeDifficulty(raw) {
  if (raw == null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return Math.round(num);
}

function mapVerdict(status) {
  if (typeof status === "string") {
    const upper = status.trim().toUpperCase();
    if (
      upper === "AC" ||
      upper === "WA" ||
      upper === "TLE" ||
      upper === "MLE" ||
      upper === "RE" ||
      upper === "CE" ||
      upper === "PE"
    ) {
      return upper;
    }
    if (upper === "ACCEPTED") return "AC";
    if (upper === "WRONG ANSWER") return "WA";
    if (upper === "TIME LIMIT EXCEEDED") return "TLE";
    if (upper === "MEMORY LIMIT EXCEEDED") return "MLE";
    if (upper === "RUNTIME ERROR") return "RE";
    if (upper === "COMPILE ERROR" || upper === "COMPILATION ERROR") return "CE";
  }

  const code = Number(status);
  switch (code) {
    case 12:
      return "AC";
    case 6:
    case 14:
      return "WA";
    case 5:
      return "TLE";
    case 4:
      return "MLE";
    case 7:
      return "RE";
    case 2:
      return "CE";
    default:
      return "OTHER";
  }
}

function isPendingStatus(status) {
  if (status == null) return true;
  const code = Number(status);
  return code === 0 || code === 1;
}

function mapLanguage(lang) {
  if (lang == null || lang === "") return null;
  if (typeof lang === "string") {
    const trimmed = lang.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const code = Number(trimmed);
      return LUOGU_LANGUAGE_MAP[code] || trimmed;
    }
    return trimmed;
  }
  const code = Number(lang);
  if (Number.isFinite(code)) {
    return LUOGU_LANGUAGE_MAP[code] || String(code);
  }
  return null;
}

function extractTags(rawTags, tagLookup) {
  if (!Array.isArray(rawTags)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawTags) {
    let label = null;
    if (typeof item === "string") {
      label = item.trim();
    } else if (item && typeof item === "object" && typeof item.name === "string") {
      label = item.name.trim();
    } else if (typeof item === "number" && tagLookup && tagLookup[item]) {
      label = String(tagLookup[item]).trim();
    }
    if (label && !seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

function buildTagLookup(data) {
  const map = {};
  if (!data || typeof data !== "object") return map;
  const sources = [data.tags, data.tagList];
  for (const src of sources) {
    if (Array.isArray(src)) {
      for (const t of src) {
        if (t && t.id != null && typeof t.name === "string") {
          map[t.id] = t.name;
        }
      }
    } else if (src && typeof src === "object") {
      for (const k of Object.keys(src)) {
        const v = src[k];
        if (typeof v === "string") {
          map[k] = v;
        } else if (v && typeof v.name === "string") {
          map[k] = v.name;
        }
      }
    }
  }
  return map;
}

function verify(ctx) {
  const raw = String((ctx && ctx.handle) || "").trim();
  if (!raw) {
    return { ok: false, message: "请输入洛谷 UID、用户名或主页链接" };
  }
  try {
    const cookie = getCookie();
    const uid = resolveUid(raw, cookie);
    const res = fetchLuoguPage(LUOGU_ORIGIN + "/user/" + encodeURIComponent(uid), {
      cookie,
      contextLabel: "校验账号",
    });
    if (res.notFound || !res.data || !res.data.user) {
      return { ok: false, message: "未找到 UID 为 " + uid + " 的洛谷用户" };
    }
    const normalizedUid = String(
      res.data.user.uid != null ? res.data.user.uid : uid
    );
    return { ok: true, handle: normalizedUid };
  } catch (e) {
    return { ok: false, message: String(e && e.message ? e.message : e) };
  }
}

function luoguEloRank(rating) {
  if (rating == null || !Number.isFinite(Number(rating))) return null;
  const r = Number(rating);
  if (r >= 2000) return "红";
  if (r >= 1600) return "橙";
  if (r >= 1200) return "绿";
  if (r >= 1000) return "蓝";
  return "灰";
}

function parseLuoguElo(rawElo) {
  if (!Array.isArray(rawElo) || rawElo.length === 0) {
    return { rating: null, max_rating: null, rank: null, rating_history: [] };
  }
  const items = rawElo
    .filter((item) => item && typeof item === "object" && Number.isFinite(Number(item.rating)))
    .map((item) => {
      const contest = item.contest && typeof item.contest === "object" ? item.contest : {};
      const at = Number(item.time || contest.endTime || contest.startTime || 0);
      const ratingAfter = Math.round(Number(item.rating));
      const ratingBefore =
        item.previous != null && Number.isFinite(Number(item.previous))
          ? Math.round(Number(item.previous))
          : item.prevDiff != null && Number.isFinite(Number(item.prevDiff))
            ? ratingAfter - Math.round(Number(item.prevDiff))
            : null;
      return {
        contest_id: contest.id != null ? String(contest.id) : String(at),
        contest_name: String(contest.name || (contest.id != null ? "Contest #" + contest.id : "Luogu Rated")),
        rank: null,
        rating_before: ratingBefore,
        rating_after: ratingAfter,
        at: Number.isFinite(at) ? Math.floor(at) : 0,
        latest: Boolean(item.latest),
      };
    })
    .sort((a, b) => a.at - b.at);

  if (items.length === 0) {
    return { rating: null, max_rating: null, rank: null, rating_history: [] };
  }

  let latestItem = null;
  let maxRating = null;
  const rating_history = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const prevRating =
      it.rating_before != null
        ? it.rating_before
        : i > 0
          ? items[i - 1].rating_after
          : it.rating_after;
    rating_history.push({
      contest_id: it.contest_id,
      contest_name: it.contest_name,
      rank: it.rank,
      rating_before: prevRating,
      rating_after: it.rating_after,
      at: it.at,
    });
    if (it.latest) latestItem = it;
    if (maxRating == null || it.rating_after > maxRating) {
      maxRating = it.rating_after;
    }
  }

  const currentRating = latestItem
    ? latestItem.rating_after
    : items[items.length - 1].rating_after;

  return {
    rating: currentRating,
    max_rating: maxRating,
    rank: luoguEloRank(currentRating),
    rating_history,
  };
}

function syncAccount(ctx) {
  const cookie = getCookie();
  const uid = resolveUid((ctx && ctx.handle) || "", cookie);
  const res = fetchLuoguPage(LUOGU_ORIGIN + "/user/" + encodeURIComponent(uid), {
    cookie,
    contextLabel: "同步等级分",
  });
  if (res.notFound || !res.data || !res.data.user) {
    throw new Error("未找到 UID 为 " + uid + " 的洛谷用户");
  }
  const user = res.data.user;
  const elo = parseLuoguElo(res.data.elo);
  return {
    handle: String(user.uid != null ? user.uid : uid),
    rating: elo.rating,
    max_rating: elo.max_rating,
    rank: elo.rank,
    rating_history: elo.rating_history,
  };
}

function syncSummary(ctx) {
  const cookie = getCookie();
  const uid = resolveUid((ctx && ctx.handle) || "", cookie);
  const res = fetchLuoguPage(LUOGU_ORIGIN + "/user/" + encodeURIComponent(uid), {
    cookie,
    contextLabel: "同步过题概览",
  });
  if (res.notFound || !res.data || !res.data.user) {
    throw new Error("未找到 UID 为 " + uid + " 的洛谷用户");
  }

  const user = res.data.user;
  let passedProblems = Array.isArray(res.data.passedProblems)
    ? res.data.passedProblems
    : Array.isArray(res.data.passed)
      ? res.data.passed
      : null;

  // Fallback to /user/{uid}/practice when Lentille /user/{uid} omits passedProblems.
  if (passedProblems === null) {
    try {
      const practiceRes = fetchLuoguPage(
        LUOGU_ORIGIN + "/user/" + encodeURIComponent(uid) + "/practice",
        { cookie, contextLabel: "同步过题列表" }
      );
      if (practiceRes.data) {
        if (Array.isArray(practiceRes.data.passedProblems)) {
          passedProblems = practiceRes.data.passedProblems;
        } else if (Array.isArray(practiceRes.data.passed)) {
          passedProblems = practiceRes.data.passed;
        }
      }
    } catch (_) {
      passedProblems = [];
    }
  }

  const solved_problem_keys = [];
  const seen = new Set();
  if (Array.isArray(passedProblems)) {
    for (const p of passedProblems) {
      const pid =
        typeof p === "string"
          ? p.trim()
          : p && p.pid != null
            ? String(p.pid).trim()
            : "";
      if (pid && !seen.has(pid)) {
        seen.add(pid);
        solved_problem_keys.push(pid);
      }
    }
  }

  const reportedPassed = Number(user.passedProblemCount);
  const solved_count =
    Number.isFinite(reportedPassed) && reportedPassed >= 0
      ? Math.max(Math.floor(reportedPassed), solved_problem_keys.length)
      : solved_problem_keys.length;

  const reportedSubmitted = Number(user.submittedProblemCount);
  const submission_count =
    user.submittedProblemCount != null &&
    Number.isFinite(reportedSubmitted) &&
    reportedSubmitted >= 0
      ? Math.floor(reportedSubmitted)
      : null;

  const elo = parseLuoguElo(res.data.elo);

  return {
    handle: String(user.uid != null ? user.uid : uid),
    solved_count,
    submission_count,
    rating: elo.rating,
    max_rating: elo.max_rating,
    rank: elo.rank,
    solved_problem_keys,
  };
}

function fetchPracticePassedSubmissions(uid, cookie, excludePids) {
  try {
    const res = fetchLuoguPage(
      LUOGU_ORIGIN + "/user/" + encodeURIComponent(uid) + "/practice",
      { cookie, contextLabel: "同步过题记录" }
    );
    const list =
      res.data && Array.isArray(res.data.passed)
        ? res.data.passed
        : res.data && Array.isArray(res.data.passedProblems)
          ? res.data.passedProblems
          : [];
    const out = [];
    const seen = new Set();
    for (const p of list) {
      if (!p || typeof p !== "object") continue;
      const pid = p.pid != null ? String(p.pid).trim() : "";
      if (!pid || seen.has(pid)) continue;
      if (excludePids && excludePids.has(pid)) continue;
      seen.add(pid);
      const title =
        (typeof p.title === "string" && p.title.trim()) ||
        (typeof p.name === "string" && p.name.trim()) ||
        pid;
      out.push({
        submission_id: "practice:" + pid,
        handle: uid,
        contest_id: null,
        problem_index: null,
        problem_key: pid,
        problem_title: title,
        problem_url: LUOGU_ORIGIN + "/problem/" + encodeURIComponent(pid),
        raw_rating: normalizeDifficulty(p.difficulty),
        normalized_rating: null,
        tags: [],
        verdict: "AC",
        language: null,
        submitted_at: 0,
      });
    }
    return out;
  } catch (_) {
    return [];
  }
}

function syncSubmissions(ctx, cursor) {
  const nextCursorFallback =
    cursor != null && String(cursor) !== "" ? String(cursor) : null;
  const cookie = getCookie();
  if (!cookie && !hasWebSession()) {
    // Without cookie, fall back to public /user/{uid}/practice passed list so
    // submissions list & native 7-tier difficulty distribution work out of the box.
    try {
      const uid = resolveUid((ctx && ctx.handle) || "", null);
      const practiceSubs = fetchPracticePassedSubmissions(uid, null, null);
      return {
        submissions: practiceSubs,
        next_cursor: nextCursorFallback,
      };
    } catch (_) {
      return {
        submissions: [],
        next_cursor: nextCursorFallback,
      };
    }
  }

  const uid = resolveUid((ctx && ctx.handle) || "", cookie);
  const lastSeenId =
    cursor != null && String(cursor) !== "" && Number.isFinite(Number(cursor))
      ? Number(cursor)
      : 0;

  let maxId = lastSeenId;
  let minPendingId = null;
  const submissions = [];
  const seenIds = new Set();

  for (let page = 1; page <= LUOGU_MAX_PAGES; page++) {
    const url =
      LUOGU_ORIGIN +
      "/record/list?user=" +
      encodeURIComponent(uid) +
      "&page=" +
      page;
    const res = fetchLuoguPage(url, {
      cookie,
      contextLabel: "拉取提交记录",
    });

    const recordsObj = res.data && res.data.records;
    const rows = Array.isArray(recordsObj)
      ? recordsObj
      : recordsObj && Array.isArray(recordsObj.result)
        ? recordsObj.result
        : [];
    const perPage =
      recordsObj && Number(recordsObj.perPage) > 0
        ? Number(recordsObj.perPage)
        : 20;
    const totalCount =
      recordsObj && recordsObj.count != null && Number.isFinite(Number(recordsObj.count))
        ? Number(recordsObj.count)
        : null;

    if (rows.length === 0) {
      break;
    }

    const tagLookup = buildTagLookup(res.data);
    let reachedCursor = false;

    for (const row of rows) {
      if (!row || row.id == null) continue;
      const id = Number(row.id);
      if (!Number.isFinite(id)) continue;

      if (lastSeenId > 0 && id <= lastSeenId) {
        reachedCursor = true;
        continue;
      }
      if (seenIds.has(id)) {
        continue;
      }
      seenIds.add(id);

      if (isPendingStatus(row.status)) {
        if (minPendingId == null || id < minPendingId) {
          minPendingId = id;
        }
      } else if (id > maxId) {
        maxId = id;
      }

      const prob = row.problem || {};
      const pid = String(prob.pid || id).trim();
      const contestId =
        row.contest && row.contest.id != null ? String(row.contest.id) : null;

      submissions.push({
        submission_id: String(id),
        handle: uid,
        contest_id: contestId,
        problem_index: null,
        problem_key: pid,
        problem_title: String(prob.title || prob.name || pid),
        problem_url: LUOGU_ORIGIN + "/problem/" + encodeURIComponent(pid),
        raw_rating: normalizeDifficulty(prob.difficulty),
        normalized_rating: null,
        tags: extractTags(prob.tags, tagLookup),
        verdict: mapVerdict(row.status),
        language: mapLanguage(row.language),
        submitted_at: Number(row.submitTime || 0),
      });
    }

    if (
      reachedCursor ||
      rows.length < perPage ||
      (totalCount !== null && page * perPage >= totalCount)
    ) {
      break;
    }
  }

  const safeMaxId =
    minPendingId != null
      ? Math.max(lastSeenId, Math.min(maxId, minPendingId - 1))
      : maxId;

  return {
    submissions,
    next_cursor: safeMaxId > 0 ? String(safeMaxId) : nextCursorFallback,
  };
}

function fetchContests(_ctx) {
  const cookie = getCookie();
  const res = fetchLuoguPage(LUOGU_ORIGIN + "/contest/list?page=1", {
    cookie,
    contextLabel: "拉取近期比赛",
  });

  const contestsObj = res.data && res.data.contests;
  const rows = Array.isArray(contestsObj)
    ? contestsObj
    : contestsObj && Array.isArray(contestsObj.result)
      ? contestsObj.result
      : [];

  const nowSec = Math.floor(Date.now() / 1000);
  const contests = [];

  for (const row of rows) {
    if (!row || row.id == null) continue;
    const startTime = Number(row.startTime || 0);
    const endTime = Number(row.endTime || 0);
    if (endTime > 0 && endTime < nowSec) {
      continue;
    }
    const contestId = String(row.id);
    const durationSec = endTime > startTime ? endTime - startTime : 0;
    const ruleType = row.ruleType != null ? Number(row.ruleType) : null;
    const format =
      ruleType != null && LUOGU_CONTEST_RULE_MAP[ruleType]
        ? LUOGU_CONTEST_RULE_MAP[ruleType]
        : null;

    contests.push({
      contest_id: contestId,
      name: String(row.name || contestId),
      start_time: startTime,
      duration_sec: durationSec,
      format,
      url: LUOGU_ORIGIN + "/contest/" + contestId,
    });
  }

  contests.sort((a, b) => a.start_time - b.start_time);
  return contests;
}

function parseProblemUrl(rawUrl) {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  const m = trimmed.match(
    /^https?:\/\/(?:www\.)?luogu\.com\.cn\/problem\/([A-Za-z0-9_]+)(?:\?([^#]*))?(?:#.*)?$/i
  );
  if (!m) {
    return null;
  }
  const problem_id = m[1];
  let contest_id = null;
  if (m[2]) {
    const cidMatch = m[2].match(/(?:^|&)contestId=(\d+)(?:&|$)/i);
    if (cidMatch) {
      contest_id = cidMatch[1];
    }
  }
  return {
    platform: "luogu",
    problem_id,
    contest_id,
    problem_index: null,
    url: trimmed,
  };
}

function buildStatementMarkdown(prob) {
  const content = prob && prob.content && typeof prob.content === "object"
    ? prob.content
    : prob || {};

  const background = String(content.background || prob.background || "").trim();
  const description = String(content.description || prob.description || "").trim();
  const inputFormat = String(
    content.formatI || content.inputFormat || prob.inputFormat || ""
  ).trim();
  const outputFormat = String(
    content.formatO || content.outputFormat || prob.outputFormat || ""
  ).trim();
  const hint = String(content.hint || prob.hint || "").trim();

  const sections = [];
  if (background) {
    sections.push("## 题目背景\n\n" + background);
  }
  if (description) {
    sections.push("## 题目描述\n\n" + description);
  }
  if (inputFormat) {
    sections.push("## 输入格式\n\n" + inputFormat);
  }
  if (outputFormat) {
    sections.push("## 输出格式\n\n" + outputFormat);
  }
  if (hint) {
    sections.push("## 说明/提示\n\n" + hint);
  }

  return sections.length > 0 ? sections.join("\n\n") : null;
}

function extractSamples(rawSamples) {
  if (!Array.isArray(rawSamples)) return [];
  const samples = [];
  for (const s of rawSamples) {
    if (Array.isArray(s) && s.length >= 2) {
      samples.push({
        input: String(s[0] != null ? s[0] : ""),
        output: String(s[1] != null ? s[1] : ""),
      });
    } else if (s && typeof s === "object" && ("input" in s || "output" in s)) {
      samples.push({
        input: String(s.input != null ? s.input : ""),
        output: String(s.output != null ? s.output : ""),
      });
    }
  }
  return samples;
}

function fetchProblem(_ctx, id) {
  const rawId = String(id || "").trim();
  if (!rawId) {
    return null;
  }
  const parsed = parseProblemUrl(rawId);
  const pid = parsed ? parsed.problem_id : rawId;
  const url = LUOGU_ORIGIN + "/problem/" + encodeURIComponent(pid);

  const cookie = getCookie();
  const res = fetchLuoguPage(url, {
    cookie,
    contextLabel: "拉取题面",
  });
  if (res.notFound || !res.data || !res.data.problem) {
    return null;
  }

  const prob = res.data.problem;
  const problemId = String(prob.pid || pid).trim();
  const content = prob.content && typeof prob.content === "object" ? prob.content : {};
  const title = String(prob.title || prob.name || content.name || problemId).trim();
  const tagLookup = buildTagLookup(res.data);

  return {
    problem_id: problemId,
    title,
    url: LUOGU_ORIGIN + "/problem/" + encodeURIComponent(problemId),
    raw_rating: normalizeDifficulty(prob.difficulty),
    normalized_rating: null,
    tags: extractTags(prob.tags, tagLookup),
    statement_md: buildStatementMarkdown(prob),
    samples: extractSamples(prob.samples),
  };
}

module.exports = {
  verify,
  syncAccount,
  syncSummary,
  syncSubmissions,
  fetchContests,
  parseProblemUrl,
  fetchProblem,
};
