// Horia's own maths engine, from her first draft: parser, symbolic derivative and integral, roots.
const MATH_FUNCS_MAP = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  cot: x => 1 / Math.tan(x),
  sec: x => 1 / Math.cos(x),
  csc: x => 1 / Math.sin(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
  exp: Math.exp, ln: Math.log, log: Math.log, log10: Math.log10,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign
};
const MATH_FUNC_NAMES = new Set(Object.keys(MATH_FUNCS_MAP));

function tokenizeMath(raw) {
  let s = String(raw).trim()
    .replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/π/g, "pi");
  // Convert |expr| to abs(expr) for simple non-nested bars
  if (s.includes("|")) {
    s = s.replace(/\|([^|]+)\|/g, "abs($1)");
  }
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = "";
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
      if (i < s.length && (s[i] === "e" || s[i] === "E") && /[0-9+-]/.test(s[i + 1] || "")) {
        num += s[i++];
        if (s[i] === "+" || s[i] === "-") num += s[i++];
        while (i < s.length && /[0-9]/.test(s[i])) num += s[i++];
      }
      const v = parseFloat(num);
      if (isNaN(v)) throw new Error("رقم غير صالح: " + num);
      tokens.push({ type: "num", val: v });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = "";
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
      tokens.push({ type: "id", val: id.toLowerCase() });
      continue;
    }
    if ("+-*/^(),".includes(ch)) {
      tokens.push({ type: "op", val: ch });
      i++;
      continue;
    }
    throw new Error("رمز غير مدعوم: " + ch);
  }
  // Insert implicit multiplication
  const out = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    out.push(cur);
    if (k + 1 < tokens.length) {
      const nxt = tokens[k + 1];
      const curIsVal = cur.type === "num" || (cur.type === "id" && !MATH_FUNC_NAMES.has(cur.val)) || (cur.type === "op" && cur.val === ")");
      const nxtStartsVal = nxt.type === "num" || nxt.type === "id" || (nxt.type === "op" && nxt.val === "(");
      if (curIsVal && nxtStartsVal) out.push({ type: "op", val: "*" });
    }
  }
  return out;
}

function parseMathAST(raw, varName = "x") {
  const out = tokenizeMath(raw);
  let pos = 0;
  const peek = () => out[pos];
  const consume = () => out[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek() && peek().type === "op" && (peek().val === "+" || peek().val === "-")) {
      const op = consume().val;
      const right = parseTerm();
      left = { type: "bin", op, left, right };
    }
    return left;
  }
  function parseTerm() {
    let left = parseUnary();
    while (peek() && peek().type === "op" && (peek().val === "*" || peek().val === "/")) {
      const op = consume().val;
      const right = parseUnary();
      left = { type: "bin", op, left, right };
    }
    return left;
  }
  function parseUnary() {
    if (peek() && peek().type === "op" && peek().val === "+") { consume(); return parseUnary(); }
    if (peek() && peek().type === "op" && peek().val === "-") { consume(); return { type: "neg", arg: parseUnary() }; }
    return parsePower();
  }
  function parsePower() {
    let base = parsePrimary();
    if (peek() && peek().type === "op" && peek().val === "^") {
      consume();
      const exp = parseUnary();
      return { type: "bin", op: "^", left: base, right: exp };
    }
    return base;
  }
  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error("نهاية غير متوقعة في المعادلة");
    if (t.type === "num") { consume(); return { type: "num", val: t.val }; }
    if (t.type === "op" && t.val === "(") {
      consume();
      const inn = parseExpr();
      if (!peek() || peek().val !== ")") throw new Error("قوس ')' ناقص");
      consume();
      return inn;
    }
    if (t.type === "id") {
      consume();
      if (t.val === "pi") return { type: "const", name: "pi", val: Math.PI };
      if (t.val === "e") return { type: "const", name: "e", val: Math.E };
      if (MATH_FUNC_NAMES.has(t.val)) {
        if (!peek() || peek().val !== "(") throw new Error("مطلوب '(' بعد " + t.val);
        consume();
        const arg = parseExpr();
        if (!peek() || peek().val !== ")") throw new Error("مطلوب ')' بعد " + t.val);
        consume();
        return { type: "fn", name: t.val, arg };
      }
      if (t.val === varName || t.val === "x" || t.val === "t" || t.val === "theta") {
        return { type: "var", name: varName };
      }
      throw new Error("متغير أو دالة غير معروفة: " + t.val);
    }
    throw new Error("رمز غير متوقع: " + t.val);
  }
  const ast = parseExpr();
  if (pos < out.length) throw new Error("نص إضافي غير متوقع في المعادلة");
  return ast;
}

function evalAST(node, xVal) {
  switch (node.type) {
    case "num": return node.val;
    case "const": return node.val;
    case "var": return xVal;
    case "neg": return -evalAST(node.arg, xVal);
    case "fn": return MATH_FUNCS_MAP[node.name](evalAST(node.arg, xVal));
    case "bin": {
      const a = evalAST(node.left, xVal), b = evalAST(node.right, xVal);
      if (node.op === "+") return a + b;
      if (node.op === "-") return a - b;
      if (node.op === "*") return a * b;
      if (node.op === "/") return a / b;
      if (node.op === "^") return Math.pow(a, b);
    }
  }
  return NaN;
}

function compileMathExpr(raw, varName = "x") {
  if (!raw || !String(raw).trim()) return null;
  const ast = parseMathAST(raw, varName);
  return x => evalAST(ast, x);
}

function evalNumberExpr(raw, fallback = 0) {
  try {
    const fn = compileMathExpr(String(raw));
    if (!fn) return fallback;
    const v = fn(0);
    return isFinite(v) ? v : fallback;
  } catch (e) {
    return fallback;
  }
}

/* ================= SYMBOLIC DIFFERENTIATOR & SIMPLIFIER ================= */
function astHasVar(node) {
  if (!node) return false;
  if (node.type === "var") return true;
  if (node.type === "neg" || node.type === "fn") return astHasVar(node.arg);
  if (node.type === "bin") return astHasVar(node.left) || astHasVar(node.right);
  return false;
}

function astDiff(node, v = "x") {
  const N = n => ({ type: "num", val: n });
  const B = (op, left, right) => ({ type: "bin", op, left, right });
  const F = (name, arg) => ({ type: "fn", name, arg });
  switch (node.type) {
    case "num":
    case "const":
      return N(0);
    case "var":
      return N(1);
    case "neg":
      return { type: "neg", arg: astDiff(node.arg, v) };
    case "bin": {
      const u = node.left, w = node.right;
      const du = astDiff(u, v), dw = astDiff(w, v);
      if (node.op === "+") return B("+", du, dw);
      if (node.op === "-") return B("-", du, dw);
      if (node.op === "*") return B("+", B("*", du, w), B("*", u, dw));
      if (node.op === "/") return B("/", B("-", B("*", du, w), B("*", u, dw)), B("^", w, N(2)));
      if (node.op === "^") {
        const uHas = astHasVar(u), wHas = astHasVar(w);
        if (!uHas && !wHas) return N(0);
        if (uHas && !wHas) return B("*", B("*", w, B("^", u, B("-", w, N(1)))), du);
        if (!uHas && wHas) {
          if (u.type === "const" && u.name === "e") return B("*", node, dw);
          return B("*", B("*", node, F("ln", u)), dw);
        }
        // General u(x)^w(x)
        return B("*", node, B("+", B("*", dw, F("ln", u)), B("*", w, B("/", du, u))));
      }
    }
    case "fn": {
      const u = node.arg, du = astDiff(u, v);
      switch (node.name) {
        case "sin": return B("*", F("cos", u), du);
        case "cos": return B("*", { type: "neg", arg: F("sin", u) }, du);
        case "tan": return B("/", du, B("^", F("cos", u), N(2)));
        case "cot": return B("/", { type: "neg", arg: du }, B("^", F("sin", u), N(2)));
        case "sec": return B("*", B("*", F("sec", u), F("tan", u)), du);
        case "csc": return B("*", { type: "neg", arg: B("*", F("csc", u), F("cot", u)) }, du);
        case "exp": return B("*", F("exp", u), du);
        case "ln":
        case "log": return B("/", du, u);
        case "log10": return B("/", du, B("*", u, F("ln", N(10))));
        case "sqrt": return B("/", du, B("*", N(2), F("sqrt", u)));
        case "sinh": return B("*", F("cosh", u), du);
        case "cosh": return B("*", F("sinh", u), du);
        case "tanh": return B("/", du, B("^", F("cosh", u), N(2)));
        case "asin": return B("/", du, F("sqrt", B("-", N(1), B("^", u, N(2)))));
        case "acos": return B("/", { type: "neg", arg: du }, F("sqrt", B("-", N(1), B("^", u, N(2)))));
        case "atan": return B("/", du, B("+", N(1), B("^", u, N(2))));
        case "abs": return B("*", B("/", u, F("abs", u)), du);
        default: return N(0);
      }
    }
  }
  return N(0);
}

function astSimplify(node) {
  if (!node) return node;
  if (node.type === "num" || node.type === "const" || node.type === "var") return node;
  if (node.type === "neg") {
    const a = astSimplify(node.arg);
    if (a.type === "num") return { type: "num", val: -a.val };
    if (a.type === "neg") return a.arg;
    return { type: "neg", arg: a };
  }
  if (node.type === "fn") {
    const a = astSimplify(node.arg);
    return { type: "fn", name: node.name, arg: a };
  }
  if (node.type === "bin") {
    const l = astSimplify(node.left), r = astSimplify(node.right);
    const lNum = l.type === "num", rNum = r.type === "num";
    if (lNum && rNum) {
      if (node.op === "+") return { type: "num", val: l.val + r.val };
      if (node.op === "-") return { type: "num", val: l.val - r.val };
      if (node.op === "*") return { type: "num", val: l.val * r.val };
      if (node.op === "/" && r.val !== 0 && Number.isInteger(l.val / r.val)) return { type: "num", val: l.val / r.val };
      if (node.op === "^" && Number.isInteger(Math.pow(l.val, r.val))) return { type: "num", val: Math.pow(l.val, r.val) };
    }
    if (node.op === "+") {
      if (lNum && l.val === 0) return r;
      if (rNum && r.val === 0) return l;
      if (r.type === "neg") return astSimplify({ type: "bin", op: "-", left: l, right: r.arg });
    }
    if (node.op === "-") {
      if (rNum && r.val === 0) return l;
      if (lNum && l.val === 0) return astSimplify({ type: "neg", arg: r });
      if (r.type === "neg") return astSimplify({ type: "bin", op: "+", left: l, right: r.arg });
    }
    if (node.op === "*") {
      if ((lNum && l.val === 0) || (rNum && r.val === 0)) return { type: "num", val: 0 };
      if (lNum && l.val === 1) return r;
      if (rNum && r.val === 1) return l;
      if (lNum && l.val === -1) return astSimplify({ type: "neg", arg: r });
      if (rNum && r.val === -1) return astSimplify({ type: "neg", arg: l });
      if (rNum && !lNum) return astSimplify({ type: "bin", op: "*", left: r, right: l });
      // Combine c1 * (c2 * expr)
      if (lNum && r.type === "bin" && r.op === "*" && r.left.type === "num") {
        return astSimplify({ type: "bin", op: "*", left: { type: "num", val: l.val * r.left.val }, right: r.right });
      }
      if (r.type === "neg") return astSimplify({ type: "neg", arg: { type: "bin", op: "*", left: l, right: r.arg } });
      if (l.type === "neg") return astSimplify({ type: "neg", arg: { type: "bin", op: "*", left: l.arg, right: r } });
    }
    if (node.op === "/") {
      if (lNum && l.val === 0) return { type: "num", val: 0 };
      if (rNum && r.val === 1) return l;
      if (rNum && r.val === -1) return astSimplify({ type: "neg", arg: l });
    }
    if (node.op === "^") {
      if (rNum && r.val === 0) return { type: "num", val: 1 };
      if (rNum && r.val === 1) return l;
      if (lNum && (l.val === 0 || l.val === 1)) return l;
    }
    return { type: "bin", op: node.op, left: l, right: r };
  }
  return node;
}

function fmtNumClean(v) {
  if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
  return Number(v.toFixed(4)).toString();
}

function astToLatex(node, parentPrec = 0) {
  if (!node) return "";
  switch (node.type) {
    case "num": return fmtNumClean(node.val);
    case "const": return node.name === "pi" ? "\\pi" : "e";
    case "var": return node.name;
    case "neg": {
      const inner = astToLatex(node.arg, 3);
      return `-${inner}`;
    }
    case "fn": {
      const arg = astToLatex(node.arg, 0);
      if (node.name === "sqrt") return `\\sqrt{${arg}}`;
      if (node.name === "exp") return `e^{${arg}}`;
      if (node.name === "abs") return `|${arg}|`;
      return `\\${node.name}(${arg})`;
    }
    case "bin": {
      if (node.op === "/") {
        return `\\frac{${astToLatex(node.left, 0)}}{${astToLatex(node.right, 0)}}`;
      }
      const precMap = { "+": 1, "-": 1, "*": 2, "^": 4 };
      const prec = precMap[node.op] || 1;
      let l = astToLatex(node.left, prec);
      let r = astToLatex(node.right, node.op === "-" ? prec + 1 : prec);
      let s = "";
      if (node.op === "^") {
        if (node.left.type === "bin" || node.left.type === "neg") l = `(${l})`;
        s = `${l}^{${astToLatex(node.right, 0)}}`;
      } else if (node.op === "*") {
        const omitDot = (node.left.type === "num" && node.right.type !== "num") ||
          (node.left.type === "var" && node.right.type === "fn");
        s = omitDot ? `${l}${r}` : `${l} \\cdot ${r}`;
      } else {
        s = `${l} ${node.op} ${r}`;
      }
      return prec < parentPrec ? `(${s})` : s;
    }
  }
  return "";
}

function astToPlain(node, parentPrec = 0) {
  if (!node) return "";
  switch (node.type) {
    case "num": return fmtNumClean(node.val);
    case "const": return node.name;
    case "var": return node.name;
    case "neg": return `-(${astToPlain(node.arg, 3)})`.replace(/^-\(([a-z0-9.]+)\)$/i, "-$1");
    case "fn": return `${node.name}(${astToPlain(node.arg, 0)})`;
    case "bin": {
      const precMap = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 4 };
      const prec = precMap[node.op] || 1;
      let l = astToPlain(node.left, prec);
      let r = astToPlain(node.right, (node.op === "-" || node.op === "/") ? prec + 1 : prec);
      const s = `${l}${node.op === "+" || node.op === "-" ? " " + node.op + " " : node.op}${r}`;
      return prec < parentPrec ? `(${s})` : s;
    }
  }
  return "";
}

// Detect which differentiation rules apply (for educational feedback!)
function detectDiffRules(node, isAr) {
  const rules = new Set();
  function walk(n) {
    if (!n) return;
    if (n.type === "bin") {
      if (n.op === "^" && astHasVar(n.left) && !astHasVar(n.right)) rules.add(isAr ? "قاعدة القوة (Power Rule)" : "Power Rule");
      if (n.op === "*" && astHasVar(n.left) && astHasVar(n.right)) rules.add(isAr ? "قاعدة حاصل الضرب (Product Rule)" : "Product Rule");
      if (n.op === "/" && astHasVar(n.left) && astHasVar(n.right)) rules.add(isAr ? "قاعدة القسمة (Quotient Rule)" : "Quotient Rule");
      if (n.op === "+" || n.op === "-") rules.add(isAr ? "الجمع والطرح (Sum/Difference)" : "Sum/Difference Rule");
      walk(n.left); walk(n.right);
    } else if (n.type === "fn") {
      if (["sin", "cos", "tan", "sec", "csc", "cot"].includes(n.name)) rules.add(isAr ? "مشتقات الدوال المثلثية" : "Trig Derivatives");
      if (["exp", "ln", "log"].includes(n.name)) rules.add(isAr ? "الدوال الأسية واللوغاريتمية" : "Exp & Log Rules");
      if (n.arg.type !== "var") rules.add(isAr ? "قاعدة السلسلة (Chain Rule)" : "Chain Rule");
      walk(n.arg);
    } else if (n.type === "neg") {
      walk(n.arg);
    }
  }
  walk(node);
  return Array.from(rules);
}

// Symbolic antiderivative for common polynomial/trig/exp sums
function trySymbolicIntegralTerm(node) {
  const s = astSimplify(node);
  if (!astHasVar(s)) return `${astToLatex(s)}x`;
  if (s.type === "var") return `\\frac{x^2}{2}`;
  if (s.type === "neg") return `-${trySymbolicIntegralTerm(s.arg)}`;
  if (s.type === "bin" && s.op === "*") {
    if (!astHasVar(s.left)) {
      const inner = trySymbolicIntegralTerm(s.right);
      if (inner) return `${astToLatex(s.left)} \\cdot (${inner})`;
    }
  }
  if (s.type === "bin" && s.op === "^" && s.left.type === "var" && s.right.type === "num") {
    const p = s.right.val;
    if (Math.abs(p + 1) < 1e-9) return `\\ln|x|`;
    return `\\frac{x^{${fmtNumClean(p + 1)}}}{${fmtNumClean(p + 1)}}`;
  }
  if (s.type === "bin" && s.op === "/" && s.left.type === "num" && s.right.type === "var") {
    return `${fmtNumClean(s.left.val)}\\ln|x|`;
  }
  if (s.type === "fn" && s.arg.type === "var") {
    if (s.name === "sin") return `-\\cos(x)`;
    if (s.name === "cos") return `\\sin(x)`;
    if (s.name === "exp") return `e^x`;
    if (s.name === "sinh") return `\\cosh(x)`;
    if (s.name === "cosh") return `\\sinh(x)`;
    if (s.name === "sqrt") return `\\frac{2}{3}x^{3/2}`;
  }
  if (s.type === "fn" && s.arg.type === "bin" && s.arg.op === "*" && s.arg.left.type === "num" && s.arg.right.type === "var") {
    const k = fmtNumClean(s.arg.left.val);
    if (s.name === "sin") return `-\\frac{\\cos(${k}x)}{${k}}`;
    if (s.name === "cos") return `\\frac{\\sin(${k}x)}{${k}}`;
    if (s.name === "exp") return `\\frac{e^{${k}x}}{${k}}`;
  }
  return null;
}

function trySymbolicIntegral(ast) {
  function splitAdd(n) {
    if (n.type === "bin" && n.op === "+") return [...splitAdd(n.left), ...splitAdd(n.right)];
    if (n.type === "bin" && n.op === "-") return [...splitAdd(n.left), ...splitAdd({ type: "neg", arg: n.right })];
    return [n];
  }
  const terms = splitAdd(astSimplify(ast));
  const parts = [];
  for (const t of terms) {
    const res = trySymbolicIntegralTerm(t);
    if (!res) return null;
    parts.push(res);
  }
  let combined = parts[0];
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].startsWith("-")) combined += " - " + parts[i].slice(1);
    else combined += " + " + parts[i];
  }
  return combined + " + C";
}

function computeSimpsonIntegral(fn, a, b, n = 300) {
  if (!fn || !isFinite(a) || !isFinite(b) || a === b) return 0;
  if (n % 2 === 1) n++;
  const h = (b - a) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const y = fn(a + i * h);
    if (!isFinite(y) || Math.abs(y) > 1e6) return NaN;
    sum += (i === 0 || i === n ? 1 : (i % 2 === 1 ? 4 : 2)) * y;
  }
  return (h / 3) * sum;
}

function findRoots(fn, xMin, xMax) {
  if (!fn) return [];
  const roots = [];
  const steps = 420;
  const dx = (xMax - xMin) / steps;
  let prevX = xMin, prevY = fn(prevX);
  for (let i = 1; i <= steps; i++) {
    const cx = xMin + i * dx, cy = fn(cx);
    if (isFinite(prevY) && isFinite(cy) && Math.abs(prevY) < 60 && Math.abs(cy) < 60) {
      if (Math.abs(prevY) < 1e-10) {
        if (!roots.length || Math.abs(prevX - roots[roots.length - 1]) > dx * 0.5) roots.push(prevX);
      } else if (prevY * cy < 0) {
        let lo = prevX, hi = cx, fLo = prevY;
        for (let it = 0; it < 20; it++) {
          const mid = (lo + hi) / 2, fMid = fn(mid);
          if (!isFinite(fMid)) break;
          if (fLo * fMid <= 0) hi = mid; else { lo = mid; fLo = fMid; }
        }
        const r = (lo + hi) / 2;
        if (Math.abs(fn(r)) < 0.25 && (!roots.length || Math.abs(r - roots[roots.length - 1]) > dx * 0.5)) {
          roots.push(r);
        }
      }
    }
    prevX = cx; prevY = cy;
  }
  return roots.slice(0, 10);
}

/* ================= SMART PI-FRACTION FORMATTER ================= */
function gcdInt(a, b) {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b) { const t = a % b; a = b; b = t; }
  return a || 1;
}

export {MATH_FUNCS_MAP,MATH_FUNC_NAMES,tokenizeMath,parseMathAST,evalAST,compileMathExpr,evalNumberExpr,astHasVar,astDiff,astSimplify,fmtNumClean,astToLatex,astToPlain,detectDiffRules,trySymbolicIntegralTerm,trySymbolicIntegral,computeSimpsonIntegral,findRoots,gcdInt};
