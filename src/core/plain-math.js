// WhatsApp can't show LaTeX, so formulas in AI and web answers are written with
// ordinary signs: \frac{1}{2}mv^{2} becomes 1/2mv².
const SIGNS = {
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "~",
  propto: "∝",
  infty: "∞",
  to: "→",
  rightarrow: "→",
  longrightarrow: "→",
  Rightarrow: "⇒",
  implies: "⇒",
  leftarrow: "←",
  leftrightarrow: "↔",
  rightleftharpoons: "⇌",
  uparrow: "↑",
  downarrow: "↓",
  degree: "°",
  circ: "°",
  angle: "∠",
  triangle: "△",
  perp: "⊥",
  parallel: "∥",
  therefore: "∴",
  because: "∵",
  sum: "Σ",
  prod: "Π",
  int: "∫",
  partial: "∂",
  nabla: "∇",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  cup: "∪",
  cap: "∩",
  forall: "∀",
  exists: "∃",
  ldots: "…",
  cdots: "…",
  dots: "…",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ε",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  phi: "φ",
  varphi: "φ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Omega: "Ω",
  quad: " ",
  qquad: " ",
  left: "",
  right: "",
  displaystyle: "",
  sin: "sin",
  cos: "cos",
  tan: "tan",
  log: "log",
  ln: "ln",
  lim: "lim",
};
const RAISED = Object.fromEntries(
  [..."0123456789+-=()ni"].map((sign, i) => [
    sign,
    [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"][i],
  ]),
);
const LOWERED = Object.fromEntries(
  [..."0123456789+-=()"].map((sign, i) => [sign, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎"][i]]),
);
const small = (signs, mark) => (_, group, single) => {
  const value = (group ?? single).trim();
  return [...value].every((sign) => signs[sign])
    ? [...value].map((sign) => signs[sign]).join("")
    : value.length > 1
      ? `${mark}(${value})`
      : mark + value;
};
const part = (value) =>
  /^[\p{L}\p{N}.²³√]+$/u.test(value.trim())
    ? value.trim()
    : `(${value.trim()})`;

// Commands such as \frac and \times, which mean nothing outside a formula.
function commands(text) {
  text = text.replace(
    /\\(?:text|mathrm|mathbf|mathit|mathsf|operatorname|ce|vec|bar|hat|overline)\s*\{([^{}]*)\}/g,
    "$1",
  );
  // Inner fractions and roots first.
  for (let depth = 0; depth < 4 && /\\(?:[dt]?frac|sqrt)/.test(text); depth++)
    text = text
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, value) => `√${part(value)}`)
      .replace(
        /\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
        (_, top, bottom) => `${part(top)}/${part(bottom)}`,
      )
      .replace(/([\^_])\{([^{}\\]*)\}/g, (all, mark, value) =>
        mark === "^"
          ? small(RAISED, "^")(all, value)
          : small(LOWERED, "_")(all, value),
      );
  return text
    .replace(/\^\s*\\circ|\^\{\\circ\}/g, "°")
    .replace(/\\([A-Za-z]+)/g, (all, name) =>
      Object.hasOwn(SIGNS, name) ? SIGNS[name] : all,
    );
}
const formula = (text) =>
  commands(text)
    .replace(/\^(?:\{([^{}]*)\}|([\w+-]))/g, small(RAISED, "^"))
    .replace(/_(?:\{([^{}]*)\}|(\w))/g, small(LOWERED, "_"))
    .replace(/\\\\/g, "\n")
    .replace(/\\[,;:! ]/g, " ")
    .replace(/[{}]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();

export function plainMath(text) {
  // Code keeps its backslashes and dollar signs.
  return String(text)
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((piece, i) =>
      i % 2
        ? piece
        : commands(
            piece
              .replace(/\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)/g, (_, a, b) =>
                formula(a ?? b),
              )
              .replace(/\$\$([\s\S]*?)\$\$/g, (_, value) => formula(value))
              // "$5 and $6" are prices, not a formula.
              .replace(/\$([^$\n]*[\\^_{][^$\n]*)\$/g, (_, value) =>
                formula(value),
              ),
          ),
    )
    .join("");
}
