/**
 * Find all distinct ways four numbers can equal 24 using +, -, ×, / and parentheses.
 * Ace=1 … King=13; BODMAS is respected via explicit parenthesization.
 */
var Make24Solver = (() => {
  const OPS = [
    { symbol: "+", fn: (a, b) => a + b },
    { symbol: "-", fn: (a, b) => a - b },
    { symbol: "×", fn: (a, b) => a * b },
    {
      symbol: "/",
      fn: (a, b) => (Math.abs(b) < 1e-9 ? null : a / b),
    },
  ];

  const TARGET = 24;
  const EPS = 1e-6;

  function nearly(a, b) {
    return Math.abs(a - b) < EPS;
  }

  function formatNum(n) {
    if (nearly(n, Math.round(n))) return String(Math.round(n));
    const s = n.toFixed(4).replace(/\.?0+$/, "");
    return s;
  }

  function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      for (const p of permutations(rest)) {
        out.push([arr[i], ...p]);
      }
    }
    return out;
  }

  function uniquePerms(nums) {
    const seen = new Set();
    const result = [];
    for (const p of permutations(nums)) {
      const key = p.join(",");
      if (!seen.has(key)) {
        seen.add(key);
        result.push(p);
      }
    }
    return result;
  }

  /**
   * Five binary association patterns for four operands.
   * Returns { value, expr } or null if invalid (e.g. /0).
   */
  function evaluatePatterns(a, b, c, d, op1, op2, op3) {
    const results = [];

    // ((a⊕b)⊕c)⊕d
    {
      const ab = op1.fn(a, b);
      if (ab !== null) {
        const abc = op2.fn(ab, c);
        if (abc !== null) {
          const v = op3.fn(abc, d);
          if (v !== null) {
            results.push({
              value: v,
              expr: `((${formatNum(a)} ${op1.symbol} ${formatNum(b)}) ${op2.symbol} ${formatNum(c)}) ${op3.symbol} ${formatNum(d)}`,
            });
          }
        }
      }
    }

    // (a⊕(b⊕c))⊕d
    {
      const bc = op1.fn(b, c);
      if (bc !== null) {
        const abc = op2.fn(a, bc);
        if (abc !== null) {
          const v = op3.fn(abc, d);
          if (v !== null) {
            results.push({
              value: v,
              expr: `(${formatNum(a)} ${op2.symbol} (${formatNum(b)} ${op1.symbol} ${formatNum(c)})) ${op3.symbol} ${formatNum(d)}`,
            });
          }
        }
      }
    }

    // (a⊕b)⊕(c⊕d)
    {
      const ab = op1.fn(a, b);
      const cd = op2.fn(c, d);
      if (ab !== null && cd !== null) {
        const v = op3.fn(ab, cd);
        if (v !== null) {
          results.push({
            value: v,
            expr: `(${formatNum(a)} ${op1.symbol} ${formatNum(b)}) ${op3.symbol} (${formatNum(c)} ${op2.symbol} ${formatNum(d)})`,
          });
        }
      }
    }

    // a⊕((b⊕c)⊕d)
    {
      const bc = op1.fn(b, c);
      if (bc !== null) {
        const bcd = op2.fn(bc, d);
        if (bcd !== null) {
          const v = op3.fn(a, bcd);
          if (v !== null) {
            results.push({
              value: v,
              expr: `${formatNum(a)} ${op3.symbol} ((${formatNum(b)} ${op1.symbol} ${formatNum(c)}) ${op2.symbol} ${formatNum(d)})`,
            });
          }
        }
      }
    }

    // a⊕(b⊕(c⊕d))
    {
      const cd = op1.fn(c, d);
      if (cd !== null) {
        const bcd = op2.fn(b, cd);
        if (bcd !== null) {
          const v = op3.fn(a, bcd);
          if (v !== null) {
            results.push({
              value: v,
              expr: `${formatNum(a)} ${op3.symbol} (${formatNum(b)} ${op2.symbol} (${formatNum(c)} ${op1.symbol} ${formatNum(d)}))`,
            });
          }
        }
      }
    }

    return results;
  }

  function solve(nums) {
    if (!Array.isArray(nums) || nums.length !== 4) {
      throw new Error("Exactly four numbers are required");
    }

    const solutions = new Set();

    for (const [a, b, c, d] of uniquePerms(nums)) {
      for (const op1 of OPS) {
        for (const op2 of OPS) {
          for (const op3 of OPS) {
            for (const candidate of evaluatePatterns(a, b, c, d, op1, op2, op3)) {
              if (nearly(candidate.value, TARGET)) {
                solutions.add(`${candidate.expr} = 24`);
              }
            }
          }
        }
      }
    }

    return [...solutions].sort();
  }

  function isPossible(nums) {
    return solve(nums).length > 0;
  }

  return { solve, isPossible, TARGET };
})();
