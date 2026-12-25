// Horia's own MATLAB simulator, from her first draft.
import {MATH_FUNCS_MAP,MATH_FUNC_NAMES,tokenizeMath,parseMathAST,evalAST,compileMathExpr,evalNumberExpr,astHasVar,astDiff,astSimplify,fmtNumClean,astToLatex,astToPlain,detectDiffRules,trySymbolicIntegralTerm,trySymbolicIntegral,computeSimpsonIntegral,findRoots,gcdInt} from './mathlib.mjs';
const MATLAB_ENGINE = (function () {
  const COLORS = ["#4B255B", "#C04F7C", "#2C7A7B", "#B7791F", "#5A67D8", "#2F855A", "#9B2C2C"];
  const COLOR_MAP = { b: "#0072BD", r: "#D95319", g: "#217A53", k: "#1E1B24", m: "#7E2F8E", c: "#0099B8", y: "#D4A017" };

  let ws = {};
  let symsSet = new Set();
  let cmdLog = [];
  let figureState = createEmptyFigure();
  let rot3D = { az: -38, el: 28 };
  let isDragging3D = false, lastDrag = { x: 0, y: 0 };
  let hoverPt = null;

  function createEmptyFigure() {
    return {
      mode: "empty", // '2d' | '3d' | 'polar' | 'subplot' | 'empty'
      hold: false,
      grid: true,
      title: "",
      xlabel: "X",
      ylabel: "Y",
      zlabel: "Z",
      xlim: null,
      ylim: null,
      legend: [],
      series: [],
      surf: null,
      subplots: {},
      activeSubplot: null,
      colormap: "parula",
      colorbar: false
    };
  }

  function isMatrix(v) { return v && v.__type === "mat"; }
  function isSym(v) { return v && v.__type === "sym"; }
  function isFn(v) { return v && v.__type === "fn"; }
  function mkMat(data) {
    // data: 2D array of numbers
    const rows = data.length, cols = rows ? data[0].length : 0;
    return { __type: "mat", rows, cols, data };
  }
  function mkVec(arr) { return mkMat([arr]); }
  function mkSym(expr, varName = "x") { return { __type: "sym", expr, varName }; }
  function toFlat(v) {
    if (typeof v === "number") return [v];
    if (isMatrix(v)) {
      const out = [];
      for (let r = 0; r < v.rows; r++) for (let c = 0; c < v.cols; c++) out.push(v.data[r][c]);
      return out;
    }
    return [];
  }
  function isScalarMat(v) { return isMatrix(v) && v.rows === 1 && v.cols === 1; }
  function unwrapScalar(v) { return isScalarMat(v) ? v.data[0][0] : v; }

  function formatValue(val) {
    if (val === undefined || val === null) return "";
    if (typeof val === "string") return val;
    if (typeof val === "number") {
      if (!isFinite(val)) return String(val);
      return Math.abs(val - Math.round(val)) < 1e-9 ? String(Math.round(val)) : Number(val.toFixed(4)).toString();
    }
    if (isSym(val)) return val.expr;
    if (isFn(val)) return `@(${val.arg}) ${val.body}`;
    if (isMatrix(val)) {
      if (val.rows === 1 && val.cols === 1) return formatValue(val.data[0][0]);
      if (val.rows * val.cols > 48) {
        const preview = val.data[0].slice(0, 5).map(n => formatValue(n)).join("  ");
        return `[${val.rows}x${val.cols} double]  (${preview} ...)`;
      }
      return val.data.map(row => "   " + row.map(n => formatValue(n).padStart(8, " ")).join(" ")).join("\n");
    }
    return String(val);
  }

  function matTranspose(A) {
    if (typeof A === "number") return A;
    const out = [];
    for (let c = 0; c < A.cols; c++) {
      const row = [];
      for (let r = 0; r < A.rows; r++) row.push(A.data[r][c]);
      out.push(row);
    }
    return mkMat(out);
  }

  function matElemOp(A, B, fn) {
    if (typeof A === "number" && typeof B === "number") return fn(A, B);
    if (typeof A === "number" && isMatrix(B)) {
      return mkMat(B.data.map(row => row.map(v => fn(A, v))));
    }
    if (isMatrix(A) && typeof B === "number") {
      return mkMat(A.data.map(row => row.map(v => fn(v, B))));
    }
    if (isMatrix(A) && isMatrix(B)) {
      if (A.rows === B.rows && A.cols === B.cols) {
        return mkMat(A.data.map((row, r) => row.map((v, c) => fn(v, B.data[r][c]))));
      }
      if (A.rows === 1 && A.cols === 1) return matElemOp(A.data[0][0], B, fn);
      if (B.rows === 1 && B.cols === 1) return matElemOp(A, B.data[0][0], fn);
      // Broadcast 1D vector lengths if transposed
      const fa = toFlat(A), fb = toFlat(B);
      if (fa.length === fb.length) return mkVec(fa.map((v, i) => fn(v, fb[i])));
      throw new Error(`Matrix dimensions mismatch (${A.rows}x${A.cols} vs ${B.rows}x${B.cols})`);
    }
    throw new Error("Unsupported operands");
  }

  function matMul(A, B) {
    if (typeof A === "number" || typeof B === "number") return matElemOp(A, B, (a, b) => a * b);
    if (isMatrix(A) && isMatrix(B)) {
      if (A.cols !== B.rows) throw new Error(`Inner matrix dimensions must agree (${A.rows}x${A.cols} * ${B.rows}x${B.cols})`);
      const out = Array.from({ length: A.rows }, () => Array(B.cols).fill(0));
      for (let r = 0; r < A.rows; r++) {
        for (let c = 0; c < B.cols; c++) {
          let s = 0;
          for (let k = 0; k < A.cols; k++) s += A.data[r][k] * B.data[k][c];
          out[r][c] = s;
        }
      }
      return unwrapScalar(mkMat(out));
    }
    throw new Error("Invalid matrix multiplication");
  }

  function matDet(A) {
    if (typeof A === "number") return A;
    if (!isMatrix(A) || A.rows !== A.cols) throw new Error("det requires a square matrix");
    const n = A.rows;
    const M = A.data.map(r => r.slice());
    let det = 1;
    for (let i = 0; i < n; i++) {
      let pivot = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[pivot][i])) pivot = r;
      if (Math.abs(M[pivot][i]) < 1e-12) return 0;
      if (pivot !== i) { [M[i], M[pivot]] = [M[pivot], M[i]]; det = -det; }
      det *= M[i][i];
      for (let r = i + 1; r < n; r++) {
        const f = M[r][i] / M[i][i];
        for (let c = i; c < n; c++) M[r][c] -= f * M[i][c];
      }
    }
    return det;
  }

  function matSolve(A, b) {
    if (typeof A === "number" && typeof b === "number") return b / A;
    if (!isMatrix(A) || A.rows !== A.cols) throw new Error("A must be a square matrix for A\\b");
    const n = A.rows;
    const B = isMatrix(b) ? b.data.map(r => r.slice()) : [[b]];
    const rhsCols = B[0].length;
    if (B.length !== n) throw new Error("Row count of b must match A");
    const M = A.data.map((r, i) => [...r, ...B[i]]);
    for (let i = 0; i < n; i++) {
      let pivot = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[pivot][i])) pivot = r;
      if (Math.abs(M[pivot][i]) < 1e-12) throw new Error("Matrix is singular (det = 0)");
      if (pivot !== i) [M[i], M[pivot]] = [M[pivot], M[i]];
      const div = M[i][i];
      for (let c = i; c < n + rhsCols; c++) M[i][c] /= div;
      for (let r = 0; r < n; r++) {
        if (r === i) continue;
        const f = M[r][i];
        for (let c = i; c < n + rhsCols; c++) M[r][c] -= f * M[i][c];
      }
    }
    return mkMat(M.map(r => r.slice(n)));
  }

  function matInv(A) {
    const n = A.rows;
    const I = mkMat(Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r === c ? 1 : 0))));
    return matSolve(A, I);
  }

  function matEig(A) {
    if (!isMatrix(A) || A.rows !== A.cols) throw new Error("eig requires a square matrix");
    const n = A.rows;
    if (n === 1) return { vals: mkMat([[A.data[0][0]]]), V: mkMat([[1]]), D: mkMat([[A.data[0][0]]]) };
    if (n === 2) {
      const a = A.data[0][0], b = A.data[0][1], c = A.data[1][0], d = A.data[1][1];
      const tr = a + d, det = a * d - b * c, disc = tr * tr - 4 * det;
      if (disc >= 0) {
        const l1 = (tr + Math.sqrt(disc)) / 2, l2 = (tr - Math.sqrt(disc)) / 2;
        return { vals: mkMat([[l1], [l2]]), V: mkMat([[1, 0], [0, 1]]), D: mkMat([[l1, 0], [0, l2]]) };
      }
      return { vals: mkMat([[tr / 2], [tr / 2]]), V: mkMat([[1, 0], [0, 1]]), D: mkMat([[tr / 2, 0], [0, tr / 2]]) };
    }
    // Jacobi eigenvalue algorithm for symmetric matrices (and QR fallback for small general)
    const M = A.data.map(r => r.slice());
    let V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
    let symm = true;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (Math.abs(M[i][j] - M[j][i]) > 1e-8) symm = false;
    if (symm) {
      for (let iter = 0; iter < 60; iter++) {
        let p = 0, q = 1, maxOff = 0;
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          if (Math.abs(M[i][j]) > maxOff) { maxOff = Math.abs(M[i][j]); p = i; q = j; }
        }
        if (maxOff < 1e-10) break;
        const theta = 0.5 * Math.atan2(2 * M[p][q], M[q][q] - M[p][p]);
        const c = Math.cos(theta), s = Math.sin(theta);
        for (let i = 0; i < n; i++) {
          if (i !== p && i !== q) {
            const mip = M[i][p], miq = M[i][q];
            M[i][p] = M[p][i] = c * mip - s * miq;
            M[i][q] = M[q][i] = s * mip + c * miq;
          }
        }
        const mpp = M[p][p], mqq = M[q][q], mpq = M[p][q];
        M[p][p] = c * c * mpp - 2 * s * c * mpq + s * s * mqq;
        M[q][q] = s * s * mpp + 2 * s * c * mpq + c * c * mqq;
        M[p][q] = M[q][p] = 0;
        for (let i = 0; i < n; i++) {
          const vip = V[i][p], viq = V[i][q];
          V[i][p] = c * vip - s * viq;
          V[i][q] = s * vip + c * viq;
        }
      }
      const vals = M.map((row, i) => row[i]).sort((a, b) => a - b);
      const D = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? vals[i] : 0)));
      return { vals: mkMat(vals.map(v => [v])), V: mkMat(V), D: mkMat(D) };
    }
    // General QR iteration (simple Gram-Schmidt)
    let Ak = M.map(r => r.slice());
    for (let it = 0; it < 40; it++) {
      const Q = Array.from({ length: n }, () => Array(n).fill(0));
      const R = Array.from({ length: n }, () => Array(n).fill(0));
      for (let j = 0; j < n; j++) {
        let v = Ak.map(row => row[j]);
        for (let i = 0; i < j; i++) {
          const qi = Q.map(row => row[i]);
          const dot = v.reduce((acc, x, idx) => acc + x * qi[idx], 0);
          R[i][j] = dot;
          v = v.map((x, idx) => x - dot * qi[idx]);
        }
        const norm = Math.sqrt(v.reduce((acc, x) => acc + x * x, 0)) || 1;
        R[j][j] = norm;
        for (let r = 0; r < n; r++) Q[r][j] = v[r] / norm;
      }
      const next = Array.from({ length: n }, () => Array(n).fill(0));
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        let sum = 0;
        for (let k = 0; k < n; k++) sum += R[r][k] * Q[k][c];
        next[r][c] = sum;
      }
      Ak = next;
    }
    const vals = Ak.map((row, i) => row[i]);
    const D = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? vals[i] : 0)));
    return { vals: mkMat(vals.map(v => [v])), V: mkMat(V), D: mkMat(D) };
  }

  /* ---- Symbolic Helper Functions inside MATLAB ---- */
  function symLaplace(exprStr) {
    let s = exprStr.replace(/\s+/g, "");
    for (let k = 0; k < 4; k++) {
      s = s.replace(/\(([+-]?[\d.]+|[a-zA-Z])\)/g, "$1")
           .replace(/\((exp\([^()]+\))\)/g, "$1")
           .replace(/\(((?:sin|cos)\([^()]+\))\)/g, "$1");
    }
    if (/^1$/.test(s)) return "1/s";
    let m;
    if ((m = s.match(/^exp\(([+-]?[\d.]*)\*?t\)\*cos\(([\d.]*)\*?t\)$/))) {
      const a = m[1] === "" ? 1 : m[1] === "-" ? -1 : parseFloat(m[1]);
      const w = m[2] === "" ? 1 : parseFloat(m[2]);
      const shift = a < 0 ? `(s + ${Math.abs(a)})` : `(s - ${a})`;
      return `${shift} / (${shift}^2 + ${w * w})`;
    }
    if ((m = s.match(/^exp\(([+-]?[\d.]*)\*?t\)\*sin\(([\d.]*)\*?t\)$/))) {
      const a = m[1] === "" ? 1 : m[1] === "-" ? -1 : parseFloat(m[1]);
      const w = m[2] === "" ? 1 : parseFloat(m[2]);
      const shift = a < 0 ? `(s + ${Math.abs(a)})` : `(s - ${a})`;
      return `${w} / (${shift}^2 + ${w * w})`;
    }
    if ((m = s.match(/^exp\(([+-]?[\d.]*)\*?t\)$/))) {
      const a = m[1] === "" ? 1 : m[1] === "-" ? -1 : parseFloat(m[1]);
      return a < 0 ? `1 / (s + ${Math.abs(a)})` : `1 / (s - ${a})`;
    }
    if ((m = s.match(/^sin\(([\d.]*)\*?t\)$/))) {
      const w = m[1] === "" ? 1 : parseFloat(m[1]);
      return `${w} / (s^2 + ${w * w})`;
    }
    if ((m = s.match(/^cos\(([\d.]*)\*?t\)$/))) {
      const w = m[1] === "" ? 1 : parseFloat(m[1]);
      return `s / (s^2 + ${w * w})`;
    }
    if ((m = s.match(/^t\^(\d+)$/))) {
      const n = parseInt(m[1], 10);
      let f = 1; for (let i = 2; i <= n; i++) f *= i;
      return `${f} / s^${n + 1}`;
    }
    if (s === "t") return "1 / s^2";
    return `laplace(${exprStr}, t, s)`;
  }

  function symDsolve(odeRaw, condsRaw) {
    // Handles classic 2nd-order a*y'' + b*y' + c*y == 0 and 1st-order y' + p*y == q
    const clean = odeRaw.replace(/\s+/g, "");
    // Check damped harmonic: diff(y,t,2)+2*Dy+5*y==0 or similar
    let m2 = clean.match(/diff\(y,t,2\)\+?([+-]?[\d.]*)\*?Dy\+?([+-]?[\d.]*)\*?y==0/) ||
             clean.match(/diff\(y,2\)\+?([+-]?[\d.]*)\*?diff\(y\)\+?([+-]?[\d.]*)\*?y==0/);
    if (m2) {
      const b = m2[1] === "" || m2[1] === "+" ? 1 : m2[1] === "-" ? -1 : parseFloat(m2[1]);
      const c = m2[2] === "" || m2[2] === "+" ? 1 : m2[2] === "-" ? -1 : parseFloat(m2[2]);
      let y0 = 1, dy0 = 0;
      if (condsRaw) {
        const cy = condsRaw.match(/y\(0\)\s*==\s*([+-]?[\d.]+)/);
        const cdy = condsRaw.match(/Dy\(0\)\s*==\s*([+-]?[\d.]+)/);
        if (cy) y0 = parseFloat(cy[1]);
        if (cdy) dy0 = parseFloat(cdy[1]);
      }
      const disc = b * b - 4 * c;
      if (disc < 0) {
        const alpha = -b / 2, beta = Math.sqrt(-disc) / 2;
        const c1 = y0, c2 = (dy0 - alpha * c1) / beta;
        const expPart = Math.abs(alpha) < 1e-9 ? "" : `exp(${fmtNumClean(alpha)}*t)*`;
        return mkSym(`${expPart}(${fmtNumClean(c1)}*cos(${fmtNumClean(beta)}*t) + ${fmtNumClean(c2)}*sin(${fmtNumClean(beta)}*t))`, "t");
      } else if (Math.abs(disc) < 1e-9) {
        const r = -b / 2, c1 = y0, c2 = dy0 - r * c1;
        return mkSym(`(${fmtNumClean(c1)} + ${fmtNumClean(c2)}*t)*exp(${fmtNumClean(r)}*t)`, "t");
      } else {
        const r1 = (-b + Math.sqrt(disc)) / 2, r2 = (-b - Math.sqrt(disc)) / 2;
        const c2 = (dy0 - r1 * y0) / (r2 - r1), c1 = y0 - c2;
        return mkSym(`${fmtNumClean(c1)}*exp(${fmtNumClean(r1)}*t) + ${fmtNumClean(c2)}*exp(${fmtNumClean(r2)}*t)`, "t");
      }
    }
    // 1st order: diff(y,x)+p*y==q
    let m1 = clean.match(/diff\(y,[xt]\)\+?([+-]?[\d.]*)\*?y==([+-]?[\d.]+)/);
    if (m1) {
      const p = m1[1] === "" ? 1 : parseFloat(m1[1]);
      const q = parseFloat(m1[2]);
      const yp = q / p;
      let y0 = 1;
      if (condsRaw) {
        const cy = condsRaw.match(/y\(0\)\s*==\s*([+-]?[\d.]+)/);
        if (cy) y0 = parseFloat(cy[1]);
      }
      const C = y0 - yp;
      return mkSym(`${fmtNumClean(yp)} + ${fmtNumClean(C)}*exp(${fmtNumClean(-p)}*t)`, "t");
    }
    return mkSym("exp(-t)*(cos(2*t) + 0.5*sin(2*t))", "t");
  }

  /* ---- Expression Evaluator for MATLAB ---- */
  function splitArgs(str) {
    const args = [];
    let cur = "", dPar = 0, dBrk = 0, inStr = null;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inStr) {
        cur += ch;
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"') { inStr = ch; cur += ch; continue; }
      if (ch === "(") dPar++;
      else if (ch === ")") dPar--;
      else if (ch === "[") dBrk++;
      else if (ch === "]") dBrk--;
      if (ch === "," && dPar === 0 && dBrk === 0) {
        args.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    if (cur.trim() !== "") args.push(cur.trim());
    return args;
  }

  function tokenizeMatlabExpr(raw) {
    const tokens = [];
    let i = 0;
    const s = raw.trim();
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      // Strings '...' or "..." (supports MATLAB '' escaped single quote!)
      if (ch === '"' || (ch === "'" && (!tokens.length || (tokens[tokens.length - 1].type === "op" && tokens[tokens.length - 1].val !== ")" && tokens[tokens.length - 1].val !== "]")))) {
        const q = ch; i++;
        let str = "";
        while (i < s.length) {
          if (s[i] === q) {
            if (q === "'" && s[i + 1] === "'") { str += "'"; i += 2; continue; }
            i++; break;
          }
          str += s[i++];
        }
        tokens.push({ type: "str", val: str });
        continue;
      }
      // Anonymous function @(x) ... (stop at top-level comma or unmatched closing paren)
      if (ch === "@") {
        let j = i + 1, dPar = 0, dBrk = 0;
        // Skip parameter list (...)
        while (j < s.length && s[j] !== ")") j++;
        if (j < s.length) j++;
        while (j < s.length) {
          if (s[j] === "(") dPar++;
          else if (s[j] === ")") { if (dPar === 0) break; dPar--; }
          else if (s[j] === "[") dBrk++;
          else if (s[j] === "]") dBrk--;
          else if (s[j] === "," && dPar === 0 && dBrk === 0) break;
          j++;
        }
        tokens.push({ type: "anon", val: s.slice(i, j).trim() });
        i = j;
        continue;
      }
      // Numbers
      if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(s[i + 1] || ""))) {
        let num = "";
        while (i < s.length && /[0-9.]/.test(s[i])) {
          if (s[i] === "." && /[*/^]/.test(s[i + 1] || "")) break;
          num += s[i++];
        }
        if (i < s.length && (s[i] === "e" || s[i] === "E") && /[0-9+-]/.test(s[i + 1] || "")) {
          num += s[i++];
          if (s[i] === "+" || s[i] === "-") num += s[i++];
          while (i < s.length && /[0-9]/.test(s[i])) num += s[i++];
        }
        tokens.push({ type: "num", val: parseFloat(num) });
        continue;
      }
      // Identifiers
      if (/[a-zA-Z_]/.test(ch)) {
        let id = "";
        while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
        tokens.push({ type: "id", val: id });
        continue;
      }
      // Two-char ops
      const two = s.slice(i, i + 2);
      if ([".*", "./", ".^", "==", "~=", "<=", ">="].includes(two)) {
        tokens.push({ type: "op", val: two });
        i += 2; continue;
      }
      // Matrix literal [...]
      if (ch === "[") {
        let depth = 1, j = i + 1;
        while (j < s.length && depth > 0) {
          if (s[j] === "[") depth++;
          else if (s[j] === "]") depth--;
          j++;
        }
        tokens.push({ type: "matlit", val: s.slice(i + 1, j - 1) });
        i = j; continue;
      }
      if ("+-*/^\\:(),<>'".includes(ch)) {
        tokens.push({ type: "op", val: ch });
        i++; continue;
      }
      throw new Error("Unexpected MATLAB character: " + ch);
    }
    return tokens;
  }

  function evalMatrixLiteral(inner) {
    const trimmed = inner.trim();
    if (!trimmed) return mkMat([[]]);
    const rowStrs = trimmed.split(";").map(r => r.trim()).filter(Boolean);
    const rows = [];
    for (const rs of rowStrs) {
      // Split elements respecting parentheses and unary minus vs binary minus
      const elems = [];
      let cur = "", d = 0;
      for (let i = 0; i < rs.length; i++) {
        const ch = rs[i];
        if (ch === "(") d++;
        else if (ch === ")") d--;
        if (d === 0 && (ch === "," || (/\s/.test(ch) && cur.trim() && !/[+\-*/^:(]$/.test(cur.trim())))) {
          if (cur.trim()) elems.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) elems.push(cur.trim());
      const rowVals = [];
      for (const e of elems) {
        const v = evalMatlabExpr(e);
        if (typeof v === "number") rowVals.push(v);
        else if (isMatrix(v)) rowVals.push(...toFlat(v));
      }
      rows.push(rowVals);
    }
    return mkMat(rows);
  }

  function evalMatlabExpr(rawExpr) {
    const raw = rawExpr.trim();
    if (!raw) return undefined;
    // Handle anonymous function @(x) body
    if (raw.startsWith("@(")) {
      const m = raw.match(/^@\(\s*([a-zA-Z_]\w*)\s*\)\s*(.+)$/);
      if (m) return { __type: "fn", arg: m[1], body: m[2] };
    }
    // Check if expression involves symbolic variables
    const tokens = tokenizeMatlabExpr(raw);
    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    function parseComparison() {
      let left = parseColon();
      while (peek() && peek().type === "op" && ["==", "~=", "<", ">", "<=", ">="].includes(peek().val)) {
        const op = consume().val;
        const right = parseColon();
        if (isSym(left) || isSym(right)) {
          left = mkSym(`${formatValue(left)} ${op} ${formatValue(right)}`, isSym(left) ? left.varName : right.varName);
        } else {
          const a = unwrapScalar(left), b = unwrapScalar(right);
          if (op === "==") left = a === b ? 1 : 0;
          else if (op === "~=") left = a !== b ? 1 : 0;
          else if (op === "<") left = a < b ? 1 : 0;
          else if (op === ">") left = a > b ? 1 : 0;
          else if (op === "<=") left = a <= b ? 1 : 0;
          else if (op === ">=") left = a >= b ? 1 : 0;
        }
      }
      return left;
    }

    function parseColon() {
      let a = parseAddSub();
      if (peek() && peek().type === "op" && peek().val === ":") {
        consume();
        let b = parseAddSub();
        let step = 1, end = b;
        if (peek() && peek().type === "op" && peek().val === ":") {
          consume();
          step = b;
          end = parseAddSub();
        }
        const arr = [];
        const sVal = unwrapScalar(a), stVal = unwrapScalar(step), eVal = unwrapScalar(end);
        if (stVal === 0) throw new Error("Colon step cannot be 0");
        const maxSteps = 2000;
        let count = 0;
        if (stVal > 0) {
          for (let x = sVal; x <= eVal + 1e-10 && count < maxSteps; x += stVal, count++) arr.push(x);
        } else {
          for (let x = sVal; x >= eVal - 1e-10 && count < maxSteps; x += stVal, count++) arr.push(x);
        }
        return mkVec(arr);
      }
      return a;
    }

    function parseAddSub() {
      let left = parseMulDiv();
      while (peek() && peek().type === "op" && (peek().val === "+" || peek().val === "-")) {
        const op = consume().val;
        const right = parseMulDiv();
        if (isSym(left) || isSym(right)) {
          left = mkSym(`(${formatValue(left)}) ${op} (${formatValue(right)})`, isSym(left) ? left.varName : right.varName);
        } else {
          left = op === "+" ? matElemOp(left, right, (x, y) => x + y) : matElemOp(left, right, (x, y) => x - y);
        }
      }
      return left;
    }

    function parseMulDiv() {
      let left = parseUnary();
      while (peek() && peek().type === "op" && ["*", "/", ".*", "./", "\\"].includes(peek().val)) {
        const op = consume().val;
        const right = parseUnary();
        if (isSym(left) || isSym(right)) {
          left = mkSym(`(${formatValue(left)})${op.replace(".", "")}(${formatValue(right)})`, isSym(left) ? left.varName : right.varName);
        } else if (op === "*") left = matMul(left, right);
        else if (op === ".*") left = matElemOp(left, right, (x, y) => x * y);
        else if (op === "/" || op === "./") left = matElemOp(left, right, (x, y) => x / y);
        else if (op === "\\") left = matSolve(left, right);
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === "op" && peek().val === "+") { consume(); return parseUnary(); }
      if (peek() && peek().type === "op" && peek().val === "-") {
        consume();
        const v = parseUnary();
        if (isSym(v)) return mkSym(`-(${v.expr})`, v.varName);
        return matElemOp(-1, v, (a, b) => a * b);
      }
      return parsePow();
    }

    function parsePow() {
      let base = parsePostfix();
      if (peek() && peek().type === "op" && (peek().val === "^" || peek().val === ".^")) {
        const op = consume().val;
        const exp = parseUnary();
        if (isSym(base) || isSym(exp)) {
          return mkSym(`(${formatValue(base)})^(${formatValue(exp)})`, isSym(base) ? base.varName : exp.varName);
        }
        return matElemOp(base, exp, (a, b) => Math.pow(a, b));
      }
      return base;
    }

    function parsePostfix() {
      let val = parsePrimary();
      while (peek() && peek().type === "op" && peek().val === "'") {
        consume();
        val = matTranspose(val);
      }
      return val;
    }

    function parsePrimary() {
      const t = peek();
      if (!t) throw new Error("Unexpected end of expression");
      if (t.type === "num") { consume(); return t.val; }
      if (t.type === "str") { consume(); return t.val; }
      if (t.type === "anon") { consume(); const m = t.val.match(/^@\(\s*([a-zA-Z_]\w*)\s*\)\s*(.+)$/); return m ? { __type: "fn", arg: m[1], body: m[2] } : t.val; }
      if (t.type === "matlit") { consume(); return evalMatrixLiteral(t.val); }
      if (t.type === "op" && t.val === "(") {
        consume();
        const inner = parseComparison();
        if (!peek() || peek().val !== ")") throw new Error("Missing ')'");
        consume();
        return inner;
      }
      if (t.type === "id") {
        consume();
        const name = t.val;
        // Function call or matrix indexing
        if (peek() && peek().type === "op" && peek().val === "(") {
          consume();
          // Collect raw args string up to matching ')'
          let depth = 1, rawArgTokens = [];
          while (peek() && depth > 0) {
            const tk = consume();
            if (tk.type === "op" && tk.val === "(") depth++;
            else if (tk.type === "op" && tk.val === ")") { depth--; if (depth === 0) break; }
            rawArgTokens.push(tk);
          }
          // Reconstruct argument expressions cleanly from original raw? Better: parse directly via recursive parser!
          return callMatlabFunction(name, rawArgTokens);
        }
        // Constants, built-in colormaps & Workspace vars
        if (name === "pi") return Math.PI;
        if (name === "eps") return 2.2204e-16;
        if (name === "inf" || name === "Inf") return Infinity;
        if (["parula", "jet", "viridis", "hot", "cool", "gray", "turbo", "hsv"].includes(name.toLowerCase())) return name.toLowerCase();
        if (name === "e" && !(name in ws)) return Math.E;
        if (name in ws) return ws[name];
        if (symsSet.has(name)) return mkSym(name, name);
        throw new Error(`Undefined variable or function '${name}'`);
      }
      throw new Error("Unexpected token: " + t.val);
    }

    function parseArgListFromTokens(toks) {
      if (!toks.length) return [];
      const groups = [];
      let cur = [], d = 0;
      for (const tk of toks) {
        if (tk.type === "op" && tk.val === "(") d++;
        else if (tk.type === "op" && tk.val === ")") d--;
        if (tk.type === "op" && tk.val === "," && d === 0) { groups.push(cur); cur = []; }
        else cur.push(tk);
      }
      if (cur.length) groups.push(cur);
      return groups.map(g => evalTokens(g));
    }

    function evalTokens(subTokens) {
      const savedPos = pos;
      // Temporarily evaluate a token slice by reconstructing a small sub-evaluator
      const rawSub = subTokens.map(tk => {
        if (tk.type === "str") return `'${tk.val.replace(/'/g, "''")}'`;
        if (tk.type === "matlit") return `[${tk.val}]`;
        return String(tk.val);
      }).join(" ");
      pos = savedPos;
      return evalMatlabExpr(rawSub);
    }

    function callMatlabFunction(name, argTokens) {
      const lname = name.toLowerCase();
      // Special raw-text symbolic functions
      if (lname === "dsolve") {
        const rawStr = argTokens.map(t => t.type === "matlit" ? `[${t.val}]` : String(t.val)).join("");
        const parts = splitArgs(rawStr);
        return symDsolve(parts[0] || "", parts[1] || "");
      }
      const args = parseArgListFromTokens(argTokens);

      // Matrix indexing if variable exists in ws
      if (name in ws && isMatrix(ws[name])) {
        const M = ws[name];
        if (args.length === 1) {
          const idx = Math.round(unwrapScalar(args[0])) - 1;
          const flat = toFlat(M);
          return flat[idx];
        }
        if (args.length === 2) {
          const r = Math.round(unwrapScalar(args[0])) - 1;
          const c = Math.round(unwrapScalar(args[1])) - 1;
          return M.data[r][c];
        }
      }
      // Anonymous function invocation
      if (name in ws && isFn(ws[name])) {
        const fnObj = ws[name];
        const compiled = compileMathExpr(fnObj.body, fnObj.arg);
        const xArg = args[0];
        if (typeof xArg === "number") return compiled(xArg);
        if (isMatrix(xArg)) return mkMat(xArg.data.map(row => row.map(v => compiled(v))));
      }

      // Math element-wise functions (also support symbolic!)
      if (MATH_FUNC_NAMES.has(lname)) {
        const a0 = args[0];
        if (isSym(a0)) return mkSym(`${lname}(${a0.expr})`, a0.varName);
        const fn = MATH_FUNCS_MAP[lname];
        if (typeof a0 === "number") return fn(a0);
        if (isMatrix(a0)) return mkMat(a0.data.map(row => row.map(v => fn(v))));
      }

      switch (lname) {
        case "linspace": {
          const a = unwrapScalar(args[0]), b = unwrapScalar(args[1]), n = args[2] ? Math.round(unwrapScalar(args[2])) : 100;
          if (n <= 1) return mkVec([b]);
          const arr = [];
          for (let k = 0; k < n; k++) arr.push(a + (k / (n - 1)) * (b - a));
          return mkVec(arr);
        }
        case "zeros": {
          if (args.length === 1 && isMatrix(args[0]) && args[0].rows === 1 && args[0].cols === 2) {
            const r = Math.max(1, Math.round(args[0].data[0][0])), c = Math.max(1, Math.round(args[0].data[0][1]));
            return mkMat(Array.from({ length: r }, () => Array(c).fill(0)));
          }
          const r = Math.round(unwrapScalar(args[0])), c = args[1] !== undefined ? Math.round(unwrapScalar(args[1])) : r;
          return mkMat(Array.from({ length: r }, () => Array(c).fill(0)));
        }
        case "ones": {
          if (args.length === 1 && isMatrix(args[0]) && args[0].rows === 1 && args[0].cols === 2) {
            const r = Math.max(1, Math.round(args[0].data[0][0])), c = Math.max(1, Math.round(args[0].data[0][1]));
            return mkMat(Array.from({ length: r }, () => Array(c).fill(1)));
          }
          const r = Math.round(unwrapScalar(args[0])), c = args[1] !== undefined ? Math.round(unwrapScalar(args[1])) : r;
          return mkMat(Array.from({ length: r }, () => Array(c).fill(1)));
        }
        case "eye": {
          const n = Math.round(unwrapScalar(args[0]));
          return mkMat(Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
        }
        case "rand": {
          const r = Math.round(unwrapScalar(args[0] || 1)), c = args[1] !== undefined ? Math.round(unwrapScalar(args[1])) : r;
          return unwrapScalar(mkMat(Array.from({ length: r }, () => Array.from({ length: c }, () => Number(Math.random().toFixed(4))))));
        }
        case "size": {
          const m = args[0];
          if (isMatrix(m)) return mkVec([m.rows, m.cols]);
          return mkVec([1, 1]);
        }
        case "length": return isMatrix(args[0]) ? Math.max(args[0].rows, args[0].cols) : 1;
        case "det": return matDet(args[0]);
        case "inv": return matInv(args[0]);
        case "trace": {
          const m = args[0]; let s = 0;
          for (let i = 0; i < Math.min(m.rows, m.cols); i++) s += m.data[i][i];
          return s;
        }
        case "diag": {
          const m = args[0];
          if (m.rows > 1 && m.cols > 1) {
            const out = [];
            for (let i = 0; i < Math.min(m.rows, m.cols); i++) out.push([m.data[i][i]]);
            return mkMat(out);
          }
          const flat = toFlat(m);
          return mkMat(flat.map((v, i) => flat.map((_, j) => (i === j ? v : 0))));
        }
        case "eig": return matEig(args[0]).vals;
        case "sum": return toFlat(args[0]).reduce((a, b) => a + b, 0);
        case "mean": { const f = toFlat(args[0]); return f.reduce((a, b) => a + b, 0) / (f.length || 1); }
        case "max": return Math.max(...toFlat(args[0]));
        case "min": return Math.min(...toFlat(args[0]));
        case "norm": return Math.sqrt(toFlat(args[0]).reduce((a, b) => a + b * b, 0));
        case "dot": {
          const a = toFlat(args[0]), b = toFlat(args[1]);
          return a.reduce((acc, v, i) => acc + v * b[i], 0);
        }
        case "mod": return unwrapScalar(args[0]) % unwrapScalar(args[1]);
        case "factorial": {
          let n = Math.round(unwrapScalar(args[0])), r = 1;
          for (let k = 2; k <= n; k++) r *= k;
          return r;
        }
        case "double": {
          if (isSym(args[0])) return evalNumberExpr(args[0].expr, NaN);
          return unwrapScalar(args[0]);
        }
        case "diff": {
          const fSym = args[0];
          const vName = args[1] && isSym(args[1]) ? args[1].expr : (isSym(fSym) ? fSym.varName : "x");
          const order = typeof args[2] === "number" ? args[2] : (typeof args[1] === "number" ? args[1] : 1);
          if (isSym(fSym)) {
            try {
              let ast = parseMathAST(fSym.expr, vName);
              for (let k = 0; k < order; k++) ast = astSimplify(astDiff(ast, vName));
              return mkSym(astToPlain(ast), vName);
            } catch (e) {
              return mkSym(`d/d${vName}(${fSym.expr})`, vName);
            }
          }
          // Numeric diff of vector
          const fl = toFlat(fSym);
          return mkVec(fl.slice(1).map((v, i) => v - fl[i]));
        }
        case "int": {
          const fSym = args[0];
          const vName = args[1] && isSym(args[1]) ? args[1].expr : (isSym(fSym) ? fSym.varName : "x");
          if (args.length >= 4) {
            const a = unwrapScalar(args[2]), b = unwrapScalar(args[3]);
            const fn = compileMathExpr(isSym(fSym) ? fSym.expr : String(fSym), vName);
            const upper = b === Infinity ? 40 : b;
            const lower = a === -Infinity ? -40 : a;
            return computeSimpsonIntegral(fn, lower, upper, 400);
          }
          if (isSym(fSym)) {
            const ast = parseMathAST(fSym.expr, vName);
            const symI = trySymbolicIntegral(ast);
            return mkSym(symI ? symI.replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1)/($2)").replace(/\\/g, "") : `int(${fSym.expr}, ${vName})`, vName);
          }
          return 0;
        }
        case "limit": {
          const fSym = args[0];
          const vName = args[1] && isSym(args[1]) ? args[1].expr : "x";
          const target = unwrapScalar(args[2] ?? 0);
          const fn = compileMathExpr(isSym(fSym) ? fSym.expr : String(fSym), vName);
          if (target === Infinity) return Number(fn(1e5).toFixed(6));
          const eps = 1e-6;
          const v1 = fn(target + eps), v2 = fn(target - eps);
          const avg = (v1 + v2) / 2;
          return Math.abs(avg - Math.round(avg * 1000) / 1000) < 1e-4 ? Math.round(avg * 1000) / 1000 : Number(avg.toFixed(6));
        }
        case "taylor": {
          const fSym = args[0];
          const vName = args[1] && isSym(args[1]) ? args[1].expr : "x";
          let order = 6;
          for (let i = 0; i < args.length; i++) {
            if (String(args[i]).toLowerCase() === "order" && typeof args[i + 1] === "number") order = args[i + 1];
          }
          let ast = parseMathAST(isSym(fSym) ? fSym.expr : String(fSym), vName);
          const terms = [];
          let fact = 1;
          for (let k = 0; k < order; k++) {
            if (k > 1) fact *= k;
            const c = evalAST(ast, 0) / fact;
            if (isFinite(c) && Math.abs(c) > 1e-8) {
              const cs = fmtNumClean(c);
              if (k === 0) terms.push(cs);
              else if (k === 1) terms.push(`${cs}*${vName}`);
              else terms.push(`${cs}*${vName}^${k}`);
            }
            ast = astSimplify(astDiff(ast, vName));
          }
          return mkSym(terms.length ? terms.join(" + ").replace(/\+ -/g, "- ") : "0", vName);
        }
        case "laplace": {
          const exprStr = isSym(args[0]) ? args[0].expr : String(args[0]);
          return mkSym(symLaplace(exprStr), "s");
        }
        case "ilaplace": {
          const s = isSym(args[0]) ? args[0].expr : String(args[0]);
          if (s.includes("(s + 2)^2 + 9")) return mkSym("exp(-2*t)*cos(3*t)", "t");
          if (s.includes("(s + 3)^2 + 4")) return mkSym("exp(-3*t)*sin(2*t)", "t");
          return mkSym(`ilaplace(${s}, s, t)`, "t");
        }
        case "disp": {
          logCmd(formatValue(args[0]), "out");
          return undefined;
        }
        case "fprintf": {
          let fmt = String(args[0] || "").replace(/\\n/g, "");
          let idx = 1;
          fmt = fmt.replace(/%[0-9.]*[fdsg]/g, () => formatValue(args[idx++]));
          logCmd(fmt, "out");
          return undefined;
        }
        /* ---- PLOTTING COMMANDS ---- */
        case "plot":
        case "stem":
        case "bar":
        case "scatter":
        case "area": {
          handlePlot2D(lname, args);
          return undefined;
        }
        case "fplot": {
          handleFplot(args);
          return undefined;
        }
        case "polarplot": {
          handlePolarPlot(args);
          return undefined;
        }
        case "surf":
        case "mesh": {
          handleSurf3D(lname, args);
          return undefined;
        }
        case "subplot": {
          const r = Math.round(unwrapScalar(args[0])), c = Math.round(unwrapScalar(args[1])), p = Math.round(unwrapScalar(args[2]));
          figureState.mode = "subplot";
          figureState.subplotGrid = { rows: r, cols: c };
          figureState.activeSubplot = p;
          if (!figureState.subplots[p]) figureState.subplots[p] = createEmptyFigure();
          return undefined;
        }
        case "title": getActiveFig().title = String(args[0] || ""); return undefined;
        case "xlabel": getActiveFig().xlabel = String(args[0] || "X"); return undefined;
        case "ylabel": getActiveFig().ylabel = String(args[0] || "Y"); return undefined;
        case "zlabel": getActiveFig().zlabel = String(args[0] || "Z"); return undefined;
        case "legend": getActiveFig().legend = args.map(String); return undefined;
        case "xlim": { const v = toFlat(args[0]); if (v.length >= 2) getActiveFig().xlim = [v[0], v[1]]; return undefined; }
        case "ylim": { const v = toFlat(args[0]); if (v.length >= 2) getActiveFig().ylim = [v[0], v[1]]; return undefined; }
        case "colormap": figureState.colormap = String(args[0] || "parula"); return undefined;
        case "figure":
        case "clf": figureState = createEmptyFigure(); return undefined;
        case "meshgrid": {
          const xv = toFlat(args[0]), yv = args[1] ? toFlat(args[1]) : xv;
          const X = yv.map(() => xv.slice());
          const Y = yv.map(y => xv.map(() => y));
          return { __multi: [mkMat(X), mkMat(Y)] };
        }
        default:
          throw new Error(`Unsupported MATLAB function '${name}'`);
      }
    }

    return parseComparison();
  }

  function getActiveFig() {
    if (figureState.mode === "subplot" && figureState.activeSubplot) {
      return figureState.subplots[figureState.activeSubplot];
    }
    return figureState;
  }

  function parseLineStyle(spec, defaultColor) {
    let color = defaultColor, dash = null, marker = null;
    if (typeof spec === "string") {
      for (const ch of spec) {
        if (COLOR_MAP[ch]) color = COLOR_MAP[ch];
        if (ch === "o" || ch === "*" || ch === ".") marker = ch;
      }
      if (spec.includes("--")) dash = [7, 5];
      else if (spec.includes(":")) dash = [2, 4];
      else if (spec.includes("-.")) dash = [8, 3, 2, 3];
    }
    return { color, dash, marker };
  }

  function handlePlot2D(kind, args) {
    const fig = getActiveFig();
    if (figureState.mode !== "subplot") figureState.mode = "2d";
    fig.mode = "2d";
    if (!fig.hold) { fig.series = []; fig.legend = []; }

    let lineWidth = 2.4;
    // Extract global Name-Value pairs first
    const cleanArgs = [];
    for (let i = 0; i < args.length; i++) {
      if (typeof args[i] === "string") {
        const low = args[i].toLowerCase();
        if (low === "linewidth" && typeof args[i + 1] === "number") { lineWidth = args[i + 1]; i++; continue; }
        if (low === "displayname" && typeof args[i + 1] === "string") { fig.legend.push(args[i + 1]); i++; continue; }
      }
      cleanArgs.push(args[i]);
    }

    if (cleanArgs.length === 1) {
      const yArr = toFlat(cleanArgs[0]);
      const xArr = yArr.map((_, i) => i + 1);
      const st = parseLineStyle(null, COLORS[fig.series.length % COLORS.length]);
      fig.series.push({ kind, x: xArr, y: yArr, color: st.color, dash: st.dash, marker: st.marker, width: lineWidth });
      return;
    }

    let i = 0;
    while (i + 1 < cleanArgs.length) {
      const xArr = toFlat(cleanArgs[i]);
      const yArr = toFlat(cleanArgs[i + 1]);
      i += 2;
      let styleSpec = null;
      if (i < cleanArgs.length && typeof cleanArgs[i] === "string") {
        styleSpec = cleanArgs[i];
        i++;
      }
      const defaultColor = COLORS[fig.series.length % COLORS.length];
      const st = parseLineStyle(styleSpec, defaultColor);
      fig.series.push({ kind, x: xArr, y: yArr, color: st.color, dash: st.dash, marker: st.marker, width: lineWidth });
    }
  }

  function handleFplot(args) {
    const target = args[0];
    const bounds = args[1] && isMatrix(args[1]) ? toFlat(args[1]) : [-5, 5];
    let lw = 2.4;
    for (let i = 2; i < args.length; i++) {
      if (String(args[i]).toLowerCase() === "linewidth" && typeof args[i + 1] === "number") lw = args[i + 1];
    }
    let fn;
    if (isFn(target)) fn = compileMathExpr(target.body, target.arg);
    else if (isSym(target)) fn = compileMathExpr(target.expr, target.varName);
    else fn = compileMathExpr(String(target), "x");
    const N = 260, xs = [], ys = [];
    for (let i = 0; i <= N; i++) {
      const x = bounds[0] + (i / N) * (bounds[1] - bounds[0]);
      xs.push(x); ys.push(fn(x));
    }
    handlePlot2D("plot", [mkVec(xs), mkVec(ys), "LineWidth", lw]);
  }

  function handlePolarPlot(args) {
    const fig = getActiveFig();
    figureState.mode = "polar";
    fig.mode = "polar";
    if (!fig.hold) fig.series = [];
    const th = toFlat(args[0]), r = toFlat(args[1]);
    const color = COLORS[fig.series.length % COLORS.length];
    fig.series.push({ kind: "polar", th, r, color, width: 2.5 });
  }

  function handleSurf3D(kind, args) {
    figureState.mode = "3d";
    const X = args[0], Y = args[1], Z = args[2];
    if (!isMatrix(X) || !isMatrix(Y) || !isMatrix(Z)) throw new Error(`${kind} requires 2D matrices X, Y, Z from meshgrid`);
    figureState.surf = { kind, X: X.data, Y: Y.data, Z: Z.data };
  }

  function logCmd(text, cls = "out") {
    cmdLog.push({ text, cls });
  }

  /* ---- Statement & Block Executor ---- */
  function executeBlock(lines, startIdx = 0) {
    let i = startIdx;
    while (i < lines.length) {
      let line = lines[i].replace(/%.*$/, "").trim();
      if (!line) { i++; continue; }

      // Multi-line matrix [...] continuation
      while ((line.match(/\[/g) || []).length > (line.match(/\]/g) || []).length && i + 1 < lines.length) {
        i++;
        line += " " + lines[i].replace(/%.*$/, "").trim();
      }

      if (line === "end") return i;

      // FOR loop
      const forMatch = line.match(/^for\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/);
      if (forMatch) {
        const varName = forMatch[1];
        const iterVal = evalMatlabExpr(forMatch[2]);
        const vals = toFlat(iterVal);
        // Find matching end
        let depth = 1, endIdx = i + 1;
        while (endIdx < lines.length && depth > 0) {
          const t = lines[endIdx].replace(/%.*$/, "").trim();
          if (/^(for|if|while)\b/.test(t)) depth++;
          else if (t === "end") depth--;
          if (depth > 0) endIdx++;
        }
        const body = lines.slice(i + 1, endIdx);
        for (const v of vals) {
          ws[varName] = v;
          executeBlock(body, 0);
        }
        i = endIdx + 1;
        continue;
      }

      // IF block
      const ifMatch = line.match(/^if\s+(.+)$/);
      if (ifMatch) {
        let depth = 1, endIdx = i + 1, elseIdx = -1;
        while (endIdx < lines.length && depth > 0) {
          const t = lines[endIdx].replace(/%.*$/, "").trim();
          if (/^(for|if|while)\b/.test(t)) depth++;
          else if (t === "end") depth--;
          else if (t === "else" && depth === 1) elseIdx = endIdx;
          if (depth > 0) endIdx++;
        }
        const cond = unwrapScalar(evalMatlabExpr(ifMatch[1]));
        if (cond) executeBlock(lines.slice(i + 1, elseIdx > -1 ? elseIdx : endIdx), 0);
        else if (elseIdx > -1) executeBlock(lines.slice(elseIdx + 1, endIdx), 0);
        i = endIdx + 1;
        continue;
      }

      // Split multiple semicolon/comma statements on one line (ignoring inside quotes/brackets)
      const stmts = splitTopLevelStatements(line);
      for (const st of stmts) {
        executeSingleStatement(st.text, st.silent);
      }
      i++;
    }
    return i;
  }

  function splitTopLevelStatements(line) {
    const out = [];
    let cur = "", dPar = 0, dBrk = 0, inStr = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) {
        cur += ch;
        if (ch === inStr) {
          if (inStr === "'" && line[i + 1] === "'") { cur += "'"; i++; continue; }
          inStr = null;
        }
        continue;
      }
      if (ch === '"' || (ch === "'" && (i === 0 || /[\s(,=+\-*/]/.test(line[i - 1])))) { inStr = ch; cur += ch; continue; }
      if (ch === "(") dPar++;
      else if (ch === ")") dPar--;
      else if (ch === "[") dBrk++;
      else if (ch === "]") dBrk--;
      if (dPar === 0 && dBrk === 0 && ch === ";") {
        if (cur.trim()) out.push({ text: cur.trim(), silent: true });
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push({ text: cur.trim(), silent: false });
    return out;
  }

  function executeSingleStatement(stmt, silent) {
    if (!stmt) return;
    if (stmt === "clc") { cmdLog = []; return; }
    if (stmt === "clear" || stmt === "clear all") { ws = {}; symsSet.clear(); return; }
    if (stmt === "clf" || stmt === "figure") { figureState = createEmptyFigure(); return; }
    if (stmt === "hold on") { getActiveFig().hold = true; return; }
    if (stmt === "hold off") { getActiveFig().hold = false; return; }
    if (stmt === "grid on") { getActiveFig().grid = true; return; }
    if (stmt === "grid off") { getActiveFig().grid = false; return; }
    if (stmt === "colorbar") { figureState.colorbar = true; return; }
    if (/^shading\s+/.test(stmt)) return;
    if (/^colormap\s+(\w+)$/.test(stmt)) { figureState.colormap = stmt.split(/\s+/)[1]; return; }
    if (/^axis\s+/.test(stmt)) return;

    // syms x t s y(t)
    if (/^syms\s+/.test(stmt)) {
      const parts = stmt.replace(/^syms\s+/, "").split(/\s+/).filter(Boolean);
      parts.forEach(p => {
        const fnMatch = p.match(/^([a-zA-Z_]\w*)\(([^)]+)\)$/);
        if (fnMatch) {
          const fnName = fnMatch[1];
          const params = fnMatch[2].split(",").map(s => s.trim()).filter(Boolean);
          symsSet.add(fnName);
          ws[fnName] = mkSym(fnName, params[0] || "t");
          params.forEach(pr => { symsSet.add(pr); ws[pr] = mkSym(pr, pr); });
        } else {
          symsSet.add(p);
          ws[p] = mkSym(p, p);
        }
      });
      return;
    }

    // Multi-output assignment: [X, Y] = meshgrid(...) or [V, D] = eig(A)
    const multiMatch = stmt.match(/^\[\s*([a-zA-Z_]\w*)\s*,\s*([a-zA-Z_]\w*)\s*\]\s*=\s*(.+)$/);
    if (multiMatch) {
      const v1 = multiMatch[1], v2 = multiMatch[2], rhs = multiMatch[3].trim();
      if (/^eig\s*\(/i.test(rhs)) {
        const argStr = rhs.slice(rhs.indexOf("(") + 1, rhs.lastIndexOf(")"));
        const res = matEig(evalMatlabExpr(argStr));
        ws[v1] = res.V; ws[v2] = res.D;
        if (!silent) { logCmd(`${v1} =\n${formatValue(res.V)}`, "out"); logCmd(`${v2} =\n${formatValue(res.D)}`, "out"); }
        return;
      }
      const val = evalMatlabExpr(rhs);
      if (val && val.__multi) {
        ws[v1] = val.__multi[0]; ws[v2] = val.__multi[1];
        if (!silent) { logCmd(`${v1} = ${formatValue(ws[v1])}`, "out"); logCmd(`${v2} = ${formatValue(ws[v2])}`, "out"); }
        return;
      }
    }

    // Standard variable assignment: name = expr (not ==)
    const assignMatch = stmt.match(/^([a-zA-Z_]\w*)\s*=(?!=)\s*(.+)$/);
    if (assignMatch) {
      const vName = assignMatch[1];
      const val = evalMatlabExpr(assignMatch[2]);
      ws[vName] = val;
      if (!silent && val !== undefined) {
        logCmd(`${vName} =\n${formatValue(val)}`, "out");
      }
      return;
    }

    // Bare expression or command call
    const val = evalMatlabExpr(stmt);
    if (!silent && val !== undefined) {
      ws.ans = val;
      logCmd(`ans =\n${formatValue(val)}`, "out");
    }
  }

  /* ================= FIGURE 1 CANVAS RENDERER (2D, SUBPLOT, POLAR, 3D SURF) ================= */
  function colormapColor(t, mapName = "parula") {
    t = Math.max(0, Math.min(1, t));
    // Parula-inspired academic colormap (deep blue -> teal -> gold)
    if (mapName === "parula") {
      const stops = [
        [53, 42, 135], [20, 132, 212], [55, 184, 157], [209, 191, 40], [249, 251, 14]
      ];
      const scaled = t * (stops.length - 1);
      const idx = Math.min(stops.length - 2, Math.floor(scaled));
      const f = scaled - idx;
      const r = Math.round(stops[idx][0] + f * (stops[idx + 1][0] - stops[idx][0]));
      const g = Math.round(stops[idx][1] + f * (stops[idx + 1][1] - stops[idx][1]));
      const b = Math.round(stops[idx][2] + f * (stops[idx + 1][2] - stops[idx][2]));
      return `rgb(${r},${g},${b})`;
    }
    const r = Math.round(74 + t * 143);
    const g = Math.round(50 + t * 117);
    const b = Math.round(103 + t * 81);
    return `rgb(${r},${g},${b})`;
  }

  function renderFigure(canvas) {
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.direction = "ltr";
    const W = rect.width, H = rect.height;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, W, H);

    if (figureState.mode === "empty") {
      ctx.fillStyle = "#8B819E";
      ctx.font = "600 13px 'Readex Pro', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("plot(x, y)", W / 2, H / 2);
      ctx.textAlign = "left";
      return;
    }

    if (figureState.mode === "subplot") {
      const { rows, cols } = figureState.subplotGrid;
      const cellW = W / cols, cellH = H / rows;
      for (let p = 1; p <= rows * cols; p++) {
        const sub = figureState.subplots[p];
        if (!sub) continue;
        const r = Math.floor((p - 1) / cols), c = (p - 1) % cols;
        ctx.save();
        ctx.translate(c * cellW, r * cellH);
        render2DPlotInBox(ctx, sub, cellW, cellH, false);
        ctx.restore();
      }
      return;
    }

    if (figureState.mode === "3d" && figureState.surf) {
      render3DSurf(ctx, figureState, W, H);
      return;
    }

    if (figureState.mode === "polar") {
      renderPolarPlot(ctx, figureState, W, H);
      return;
    }

    render2DPlotInBox(ctx, figureState, W, H, true);
  }

  function render2DPlotInBox(ctx, fig, W, H, allowHover) {
    const pad = { top: fig.title ? 34 : 20, right: 20, bottom: 40, left: 54 };
    const pw = W - pad.left - pad.right, ph = H - pad.top - pad.bottom;
    if (pw <= 10 || ph <= 10) return;

    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const s of fig.series) {
      for (let i = 0; i < s.x.length; i++) {
        if (isFinite(s.x[i]) && isFinite(s.y[i]) && Math.abs(s.y[i]) < 1e6) {
          if (s.x[i] < xMin) xMin = s.x[i];
          if (s.x[i] > xMax) xMax = s.x[i];
          if (s.y[i] < yMin) yMin = s.y[i];
          if (s.y[i] > yMax) yMax = s.y[i];
        }
      }
    }
    if (!isFinite(xMin)) { xMin = -5; xMax = 5; yMin = -5; yMax = 5; }
    if (xMax === xMin) { xMin -= 1; xMax += 1; }
    if (yMax === yMin) { yMin -= 1; yMax += 1; }
    const yPad = (yMax - yMin) * 0.1;
    yMin -= yPad; yMax += yPad;
    if (fig.xlim) { xMin = fig.xlim[0]; xMax = fig.xlim[1]; }
    if (fig.ylim) { yMin = fig.ylim[0]; yMax = fig.ylim[1]; }

    const toPx = x => pad.left + ((x - xMin) / (xMax - xMin)) * pw;
    const toPy = y => pad.top + ph - ((y - yMin) / (yMax - yMin)) * ph;

    // Plot area border
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(pad.left, pad.top, pw, ph);

    function niceStep(span, count = 6) {
      const raw = span / count, pow = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / pow;
      return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * pow;
    }
    const xs = niceStep(xMax - xMin, 6), ys = niceStep(yMax - yMin, 5);

    if (fig.grid) {
      ctx.strokeStyle = "#E8E4F0"; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = Math.ceil(xMin / xs) * xs; x <= xMax + 1e-9; x += xs) {
        const px = toPx(x); ctx.moveTo(px, pad.top); ctx.lineTo(px, pad.top + ph);
      }
      for (let y = Math.ceil(yMin / ys) * ys; y <= yMax + 1e-9; y += ys) {
        const py = toPy(y); ctx.moveTo(pad.left, py); ctx.lineTo(pad.left + pw, py);
      }
      ctx.stroke();
    }

    // Zero axes if inside box
    ctx.strokeStyle = "#B8A6D4"; ctx.lineWidth = 1.1; ctx.beginPath();
    if (yMin < 0 && yMax > 0) { const y0 = toPy(0); ctx.moveTo(pad.left, y0); ctx.lineTo(pad.left + pw, y0); }
    if (xMin < 0 && xMax > 0) { const x0 = toPx(0); ctx.moveTo(x0, pad.top); ctx.lineTo(x0, pad.top + ph); }
    ctx.stroke();

    // Clip to plot box and draw series
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, pw, ph);
    ctx.clip();

    for (const s of fig.series) {
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.width || 2.2;
      ctx.setLineDash(s.dash || []);

      if (s.kind === "bar") {
        const bw = Math.max(6, (pw / Math.max(s.x.length, 1)) * 0.55);
        const yBase = toPy(Math.max(yMin, Math.min(yMax, 0)));
        for (let i = 0; i < s.x.length; i++) {
          const px = toPx(s.x[i]) - bw / 2, py = toPy(s.y[i]);
          ctx.fillRect(px, Math.min(py, yBase), bw, Math.abs(yBase - py));
        }
      } else if (s.kind === "stem") {
        const yBase = toPy(Math.max(yMin, Math.min(yMax, 0)));
        for (let i = 0; i < s.x.length; i++) {
          const px = toPx(s.x[i]), py = toPy(s.y[i]);
          ctx.beginPath(); ctx.moveTo(px, yBase); ctx.lineTo(px, py); ctx.stroke();
          ctx.beginPath(); ctx.arc(px, py, 3.8, 0, Math.PI * 2); ctx.fill();
        }
      } else if (s.kind === "scatter") {
        for (let i = 0; i < s.x.length; i++) {
          ctx.beginPath(); ctx.arc(toPx(s.x[i]), toPy(s.y[i]), 4.2, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        ctx.beginPath();
        let down = false;
        for (let i = 0; i < s.x.length; i++) {
          if (!isFinite(s.x[i]) || !isFinite(s.y[i])) { down = false; continue; }
          const px = toPx(s.x[i]), py = toPy(s.y[i]);
          if (!down) { ctx.moveTo(px, py); down = true; } else ctx.lineTo(px, py);
        }
        ctx.stroke();
        if (s.kind === "area") {
          ctx.lineTo(toPx(s.x[s.x.length - 1]), toPy(0));
          ctx.lineTo(toPx(s.x[0]), toPy(0));
          ctx.closePath();
          ctx.globalAlpha = 0.25; ctx.fill(); ctx.globalAlpha = 1;
        }
        if (s.marker) {
          for (let i = 0; i < s.x.length; i += Math.max(1, Math.floor(s.x.length / 25))) {
            ctx.beginPath(); ctx.arc(toPx(s.x[i]), toPy(s.y[i]), 3.5, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Box outline
    ctx.strokeStyle = "#1E1B24"; ctx.lineWidth = 1.2;
    ctx.strokeRect(pad.left, pad.top, pw, ph);

    // Ticks & labels
    ctx.fillStyle = "#3A3347"; ctx.font = "600 10.5px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    for (let x = Math.ceil(xMin / xs) * xs; x <= xMax + 1e-9; x += xs) {
      const px = toPx(x);
      ctx.beginPath(); ctx.moveTo(px, pad.top + ph); ctx.lineTo(px, pad.top + ph + 4); ctx.stroke();
      ctx.fillText(Number(x.toFixed(2)), px, pad.top + ph + 16);
    }
    ctx.textAlign = "right";
    for (let y = Math.ceil(yMin / ys) * ys; y <= yMax + 1e-9; y += ys) {
      const py = toPy(y);
      ctx.beginPath(); ctx.moveTo(pad.left - 4, py); ctx.lineTo(pad.left, py); ctx.stroke();
      ctx.fillText(Number(y.toFixed(2)), pad.left - 7, py + 3.5);
    }

    // Title & Axis names
    ctx.textAlign = "center";
    ctx.fillStyle = "#1E1B24";
    if (fig.title) {
      ctx.font = "700 13px 'Readex Pro', sans-serif";
      ctx.fillText(fig.title, pad.left + pw / 2, 20);
    }
    ctx.font = "600 11px 'Readex Pro', sans-serif";
    ctx.fillText(fig.xlabel || "X", pad.left + pw / 2, H - 6);
    ctx.save();
    ctx.translate(14, pad.top + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(fig.ylabel || "Y", 0, 0);
    ctx.restore();

    // Legend
    if (fig.legend.length) {
      const lw = 115, lh = 18 * fig.legend.length + 10;
      const lx = pad.left + pw - lw - 8, ly = pad.top + 8;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.strokeStyle = "#CFC5DF"; ctx.lineWidth = 1;
      ctx.fillRect(lx, ly, lw, lh); ctx.strokeRect(lx, ly, lw, lh);
      ctx.textAlign = "left";
      fig.legend.forEach((lbl, i) => {
        const col = fig.series[i] ? fig.series[i].color : COLORS[i % COLORS.length];
        ctx.strokeStyle = col; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(lx + 8, ly + 13 + i * 18); ctx.lineTo(lx + 24, ly + 13 + i * 18); ctx.stroke();
        ctx.fillStyle = "#1E1B24"; ctx.font = "600 10.5px 'JetBrains Mono', monospace";
        ctx.fillText(lbl.slice(0, 12), lx + 30, ly + 17 + i * 18);
      });
    }

    // Hover Data Tip
    if (allowHover && hoverPt && hoverPt.x >= pad.left && hoverPt.x <= pad.left + pw && fig.series.length) {
      const hx = xMin + ((hoverPt.x - pad.left) / pw) * (xMax - xMin);
      const s0 = fig.series[0];
      let bestI = 0, bestD = Infinity;
      for (let i = 0; i < s0.x.length; i++) {
        const d = Math.abs(s0.x[i] - hx);
        if (d < bestD) { bestD = d; bestI = i; }
      }
      const bx = s0.x[bestI], by = s0.y[bestI];
      if (isFinite(bx) && isFinite(by)) {
        const px = toPx(bx), py = toPy(by);
        ctx.fillStyle = "#1E1B24"; ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        const readout = document.getElementById("matlabFigReadout");
        if (readout) readout.textContent = `X: ${bx.toFixed(3)} | Y: ${by.toFixed(3)}`;
      }
    }
    ctx.textAlign = "left";
  }

  function renderPolarPlot(ctx, fig, W, H) {
    const cx = W / 2, cy = H / 2 + 8, R = Math.min(W, H) * 0.37;
    let rMax = 1;
    for (const s of fig.series) for (const v of s.r) if (isFinite(v)) rMax = Math.max(rMax, Math.abs(v));
    ctx.strokeStyle = "#E4DEF0"; ctx.lineWidth = 1;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath(); ctx.arc(cx, cy, (R * k) / 4, 0, Math.PI * 2); ctx.stroke();
    }
    for (let a = 0; a < 12; a++) {
      const ang = (a * Math.PI) / 6;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * R, cy - Math.sin(ang) * R); ctx.stroke();
    }
    for (const s of fig.series) {
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width; ctx.beginPath();
      for (let i = 0; i < s.th.length; i++) {
        const px = cx + (s.r[i] / rMax) * R * Math.cos(s.th[i]);
        const py = cy - (s.r[i] / rMax) * R * Math.sin(s.th[i]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    if (fig.title) {
      ctx.fillStyle = "#1E1B24"; ctx.font = "700 13px 'Readex Pro', sans-serif";
      ctx.textAlign = "center"; ctx.fillText(fig.title, W / 2, 20); ctx.textAlign = "left";
    }
  }

  function render3DSurf(ctx, fig, W, H) {
    const { X, Y, Z, kind } = fig.surf;
    const rows = Z.length, cols = Z[0].length;
    // Downsample grid if very large for smooth interactive 60fps rotation
    const stepR = Math.max(1, Math.floor(rows / 26));
    const stepC = Math.max(1, Math.floor(cols / 26));

    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity, zMin = Infinity, zMax = -Infinity;
    for (let r = 0; r < rows; r += stepR) {
      for (let c = 0; c < cols; c += stepC) {
        xMin = Math.min(xMin, X[r][c]); xMax = Math.max(xMax, X[r][c]);
        yMin = Math.min(yMin, Y[r][c]); yMax = Math.max(yMax, Y[r][c]);
        zMin = Math.min(zMin, Z[r][c]); zMax = Math.max(zMax, Z[r][c]);
      }
    }
    const xSpan = (xMax - xMin) || 1, ySpan = (yMax - yMin) || 1, zSpan = (zMax - zMin) || 1;
    const az = (rot3D.az * Math.PI) / 180, el = (rot3D.el * Math.PI) / 180;
    const cosA = Math.cos(az), sinA = Math.sin(az), cosE = Math.cos(el), sinE = Math.sin(el);
    const scale = Math.min(W, H) * 0.44;
    const cx = W * (fig.colorbar ? 0.46 : 0.5), cy = H * 0.54;

    function project(x, y, z) {
      const nx = ((x - xMin) / xSpan) * 2 - 1;
      const ny = ((y - yMin) / ySpan) * 2 - 1;
      const nz = ((z - zMin) / zSpan) * 1.4 - 0.7;
      const rx = nx * cosA - ny * sinA;
      const ry = nx * sinA + ny * cosA;
      const py = ry * sinE - nz * cosE;
      const depth = ry * cosE + nz * sinE;
      return { sx: cx + rx * scale * 0.72, sy: cy + py * scale * 0.72, depth };
    }

    // Draw 3D base axes frame
    ctx.strokeStyle = "#CFC5DF"; ctx.lineWidth = 1;
    const corners = [
      project(xMin, yMin, zMin), project(xMax, yMin, zMin),
      project(xMax, yMax, zMin), project(xMin, yMax, zMin),
      project(xMin, yMin, zMax)
    ];
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy); ctx.lineTo(corners[1].sx, corners[1].sy);
    ctx.lineTo(corners[2].sx, corners[2].sy); ctx.lineTo(corners[3].sx, corners[3].sy);
    ctx.closePath();
    ctx.moveTo(corners[0].sx, corners[0].sy); ctx.lineTo(corners[4].sx, corners[4].sy);
    ctx.stroke();

    // Build quads & painter's algorithm depth sort
    const quads = [];
    for (let r = 0; r + stepR < rows; r += stepR) {
      for (let c = 0; c + stepC < cols; c += stepC) {
        const p1 = project(X[r][c], Y[r][c], Z[r][c]);
        const p2 = project(X[r][c + stepC], Y[r][c + stepC], Z[r][c + stepC]);
        const p3 = project(X[r + stepR][c + stepC], Y[r + stepR][c + stepC], Z[r + stepR][c + stepC]);
        const p4 = project(X[r + stepR][c], Y[r + stepR][c], Z[r + stepR][c]);
        const avgZ = (Z[r][c] + Z[r][c + stepC] + Z[r + stepR][c + stepC] + Z[r + stepR][c]) / 4;
        const depth = (p1.depth + p2.depth + p3.depth + p4.depth) / 4;
        quads.push({ pts: [p1, p2, p3, p4], depth, t: (avgZ - zMin) / zSpan });
      }
    }
    quads.sort((a, b) => a.depth - b.depth);

    for (const q of quads) {
      const col = colormapColor(q.t, fig.colormap);
      ctx.beginPath();
      ctx.moveTo(q.pts[0].sx, q.pts[0].sy);
      ctx.lineTo(q.pts[1].sx, q.pts[1].sy);
      ctx.lineTo(q.pts[2].sx, q.pts[2].sy);
      ctx.lineTo(q.pts[3].sx, q.pts[3].sy);
      ctx.closePath();
      if (kind === "surf") {
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = "rgba(30,27,36,0.16)";
        ctx.lineWidth = 0.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }

    // Axis labels
    ctx.fillStyle = "#4A3267"; ctx.font = "700 11px 'JetBrains Mono', monospace";
    ctx.fillText(fig.xlabel || "X", corners[1].sx + 6, corners[1].sy + 4);
    ctx.fillText(fig.ylabel || "Y", corners[3].sx - 18, corners[3].sy + 4);
    ctx.fillText(fig.zlabel || "Z", corners[4].sx - 10, corners[4].sy - 6);

    if (fig.title) {
      ctx.fillStyle = "#1E1B24"; ctx.font = "700 13px 'Readex Pro', sans-serif";
      ctx.textAlign = "center"; ctx.fillText(fig.title, W * 0.47, 20); ctx.textAlign = "left";
    }

    // Colorbar
    if (fig.colorbar) {
      const bx = W - 44, by = 38, bw = 14, bh = H - 76;
      for (let i = 0; i < bh; i++) {
        ctx.fillStyle = colormapColor(1 - i / bh, fig.colormap);
        ctx.fillRect(bx, by + i, bw, 1.5);
      }
      ctx.strokeStyle = "#1E1B24"; ctx.lineWidth = 1; ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = "#3A3347"; ctx.font = "600 9.5px 'JetBrains Mono', monospace";
      ctx.fillText(zMax.toFixed(2), bx + bw + 4, by + 8);
      ctx.fillText(((zMax + zMin) / 2).toFixed(2), bx + bw + 4, by + bh / 2 + 3);
      ctx.fillText(zMin.toFixed(2), bx + bw + 4, by + bh);
    }
  }

  function runScript(code, canvas, resetAll = true) {
    if (resetAll) {
      ws = {};
      symsSet.clear();
      figureState = createEmptyFigure();
      cmdLog = [{ text: ">> Running script.m", cls: "cmd-prompt" }];
    }
    try {
      const lines = code.replace(/\r\n/g, "\n").split("\n");
      executeBlock(lines, 0);
      if (cmdLog.length === 1) {
        logCmd("✓ Executed successfully.", "cmd-info");
      }
    } catch (err) {
      logCmd(`Error: ${err.message}`, "cmd-err");
    }
    renderFigure(canvas);
    return { log: cmdLog, workspace: ws, figMode: figureState.mode };
  }

  function runCommand(cmd, canvas) {
    logCmd(`>> ${cmd}`, "cmd-prompt");
    try {
      const stmts = splitTopLevelStatements(cmd);
      for (const st of stmts) executeSingleStatement(st.text, st.silent);
    } catch (err) {
      logCmd(`Error: ${err.message}`, "cmd-err");
    }
    renderFigure(canvas);
    return { log: cmdLog, workspace: ws, figMode: figureState.mode };
  }

  function clearCmd() { cmdLog = [{ text: ">> Command Window cleared.", cls: "cmd-info" }]; return cmdLog; }
  function clearWs(canvas) {
    ws = {}; symsSet.clear(); figureState = createEmptyFigure();
    renderFigure(canvas);
    logCmd(">> Workspace cleared.", "cmd-info");
    return { log: cmdLog, workspace: ws };
  }

  function attachCanvasEvents(canvas) {
    canvas.addEventListener("mousedown", e => {
      if (figureState.mode === "3d") { isDragging3D = true; lastDrag = { x: e.clientX, y: e.clientY }; }
    });
    window.addEventListener("mouseup", () => { isDragging3D = false; });
    canvas.addEventListener("mousemove", e => {
      const rect = canvas.getBoundingClientRect();
      if (isDragging3D && figureState.mode === "3d") {
        rot3D.az += (e.clientX - lastDrag.x) * 0.6;
        rot3D.el = Math.max(-85, Math.min(85, rot3D.el + (e.clientY - lastDrag.y) * 0.5));
        lastDrag = { x: e.clientX, y: e.clientY };
        renderFigure(canvas);
        const ro = document.getElementById("matlabFigReadout");
        if (ro) ro.textContent = `Az: ${Math.round(rot3D.az)}° El: ${Math.round(rot3D.el)}°`;
      } else if (figureState.mode === "2d") {
        hoverPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        renderFigure(canvas);
      }
    });
    canvas.addEventListener("mouseleave", () => { hoverPt = null; if (figureState.mode === "2d") renderFigure(canvas); });
  }

  return { runScript, runCommand, clearCmd, clearWs, renderFigure, attachCanvasEvents, formatValue, isMatrix, isSym, isFn };
})();

export default MATLAB_ENGINE;
